import { useCallback, useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { api } from '../api.ts'
import { useAuth } from '../auth.tsx'
import { dayRange, formatTime, todayString } from '../time.ts'
import type { Reservation, RestaurantTable } from '../types.ts'

const STATUS_LABEL = { FREE: '🟢 Free', RESERVED: '🟡 Reserved', OCCUPIED: '🔴 Occupied' }

export function TablesPage() {
  const { staff } = useAuth()
  const [tables, setTables] = useState<RestaurantTable[]>([])
  const [reservations, setReservations] = useState<Reservation[]>([])
  const [date, setDate] = useState(todayString())
  const [error, setError] = useState<string | null>(null)
  // Adding 1 to this number makes the effect below load fresh data.
  const [refreshKey, setRefreshKey] = useState(0)
  const reload = useCallback(() => setRefreshKey((k) => k + 1), [])

  useEffect(() => {
    const { from, to } = dayRange(date)
    Promise.all([
      api<RestaurantTable[]>('/api/tables'),
      api<Reservation[]>(`/api/reservations?from=${from}&to=${to}`),
    ])
      .then(([t, r]) => {
        setTables(t)
        setReservations(r)
      })
      .catch((err: Error) => setError(err.message))
  }, [date, refreshKey])

  // Reload every minute, because "Reserved" changes as time passes.
  useEffect(() => {
    const timer = setInterval(reload, 60_000)
    return () => clearInterval(timer)
  }, [reload])

  // Run an action (seat, free, cancel...), then refresh everything.
  async function act(url: string, body?: object) {
    setError(null)
    try {
      await api(url, { method: 'POST', body: body ? JSON.stringify(body) : undefined })
      reload()
    } catch (err) {
      setError((err as Error).message)
    }
  }

  return (
    <>
      <h2>Tables</h2>
      {error && <p className="error">{error}</p>}

      <div className="table-grid">
        {tables
          .filter((t) => t.isActive)
          .map((table) => (
            <div key={table.id} className={`table-card ${table.status.toLowerCase()}`}>
              <div className="table-number">Table {table.number}</div>
              <div className="muted">{table.seats} seats</div>
              <div>{STATUS_LABEL[table.status]}</div>
              {table.upcoming && (
                <div className="muted">
                  {table.upcoming.customerName} at {formatTime(table.upcoming.startsAt)}
                </div>
              )}
              {table.status === 'FREE' && (
                <button onClick={() => act(`/api/tables/${table.id}/seat`)}>Seat walk-in</button>
              )}
              {table.status === 'RESERVED' && table.upcoming && (
                <button onClick={() => act(`/api/reservations/${table.upcoming!.id}/seat`)}>
                  Guest arrived
                </button>
              )}
              {table.status === 'OCCUPIED' && (
                <button onClick={() => act(`/api/tables/${table.id}/free`)}>Set free</button>
              )}
            </div>
          ))}
      </div>

      <h3>Reservations</h3>
      <div className="row">
        <label>
          Day: <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </label>
      </div>
      <ReservationList reservations={reservations} onAction={act} />

      <h3>New booking</h3>
      <BookingForm onBooked={reload} />

      {staff?.role === 'ADMIN' && <ManageTables tables={tables} onChanged={reload} />}
    </>
  )
}

function ReservationList({
  reservations,
  onAction,
}: {
  reservations: Reservation[]
  onAction: (url: string) => void
}) {
  if (reservations.length === 0) return <p className="muted">No bookings for this day.</p>

  return (
    <table>
      <thead>
        <tr>
          <th>Time</th>
          <th>Name</th>
          <th>Phone</th>
          <th>People</th>
          <th>Table</th>
          <th>Status</th>
          <th></th>
        </tr>
      </thead>
      <tbody>
        {reservations.map((r) => (
          <tr key={r.id} className={r.status === 'BOOKED' ? '' : 'inactive'}>
            <td>{formatTime(r.startsAt)}</td>
            <td>{r.customerName}</td>
            <td>{r.phone}</td>
            <td>{r.partySize}</td>
            <td>{r.table?.number}</td>
            <td>{r.status.replace('_', ' ').toLowerCase()}</td>
            <td>
              {r.status === 'BOOKED' && (
                <>
                  <button onClick={() => onAction(`/api/reservations/${r.id}/seat`)}>Arrived</button>{' '}
                  <button onClick={() => onAction(`/api/reservations/${r.id}/no-show`)}>No-show</button>{' '}
                  <button onClick={() => onAction(`/api/reservations/${r.id}/cancel`)}>Cancel</button>
                </>
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

// Two steps: 1) time + party size → find free tables, 2) pick a table + guest details → book.
function BookingForm({ onBooked }: { onBooked: () => void }) {
  const [when, setWhen] = useState('')
  const [partySize, setPartySize] = useState('2')
  const [options, setOptions] = useState<RestaurantTable[] | null>(null)
  const [tableId, setTableId] = useState('')
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<string | null>(null)

  async function findTables(event: FormEvent) {
    event.preventDefault()
    setError(null)
    setDone(null)
    try {
      // <input type="datetime-local"> gives local time; toISOString turns it into UTC.
      const startsAt = new Date(when).toISOString()
      const free = await api<RestaurantTable[]>(
        `/api/tables/available?startsAt=${startsAt}&partySize=${partySize}`,
      )
      setOptions(free)
      setTableId(free[0] ? String(free[0].id) : '')
    } catch (err) {
      setError((err as Error).message)
    }
  }

  async function book(event: FormEvent) {
    event.preventDefault()
    setError(null)
    try {
      const reservation = await api<Reservation>('/api/reservations', {
        method: 'POST',
        body: JSON.stringify({
          tableId: Number(tableId),
          customerName: name,
          phone,
          partySize: Number(partySize),
          startsAt: new Date(when).toISOString(),
        }),
      })
      setDone(`Booked table ${reservation.table?.number} for ${name} at ${formatTime(reservation.startsAt)}`)
      setOptions(null)
      setName('')
      setPhone('')
      onBooked()
    } catch (err) {
      setError((err as Error).message)
    }
  }

  return (
    <>
      <form className="row" onSubmit={findTables}>
        <input type="datetime-local" value={when} onChange={(e) => { setWhen(e.target.value); setOptions(null) }} required />
        <input
          className="tiny"
          type="number"
          min="1"
          value={partySize}
          onChange={(e) => { setPartySize(e.target.value); setOptions(null) }}
          title="People"
        />
        <span className="muted">people</span>
        <button type="submit">Find tables</button>
      </form>

      {options && options.length === 0 && <p className="error">No free table fits that time and party size.</p>}

      {options && options.length > 0 && (
        <form className="row" onSubmit={book}>
          <select value={tableId} onChange={(e) => setTableId(e.target.value)}>
            {options.map((t) => (
              <option key={t.id} value={t.id}>
                Table {t.number} ({t.seats} seats)
              </option>
            ))}
          </select>
          <input placeholder="Customer name" value={name} onChange={(e) => setName(e.target.value)} required />
          <input placeholder="Phone" value={phone} onChange={(e) => setPhone(e.target.value)} required />
          <button type="submit">Book</button>
        </form>
      )}

      {error && <p className="error">{error}</p>}
      {done && <p className="success">{done}</p>}
    </>
  )
}

// Admin only: add tables, change seats, switch tables on/off.
function ManageTables({ tables, onChanged }: { tables: RestaurantTable[]; onChanged: () => void }) {
  const [number, setNumber] = useState('')
  const [seats, setSeats] = useState('4')
  const [error, setError] = useState<string | null>(null)

  async function send(url: string, method: string, body: object) {
    setError(null)
    try {
      await api(url, { method, body: JSON.stringify(body) })
      onChanged()
      return true
    } catch (err) {
      setError((err as Error).message)
      return false
    }
  }

  async function add(event: FormEvent) {
    event.preventDefault()
    if (await send('/api/tables', 'POST', { number: Number(number), seats: Number(seats) })) setNumber('')
  }

  return (
    <>
      <h3>Manage tables (admin)</h3>
      <form className="row" onSubmit={add}>
        <input className="tiny" type="number" min="1" placeholder="No." value={number} onChange={(e) => setNumber(e.target.value)} required />
        <input className="tiny" type="number" min="1" placeholder="Seats" value={seats} onChange={(e) => setSeats(e.target.value)} required />
        <button type="submit">Add table</button>
      </form>
      {error && <p className="error">{error}</p>}
      <table>
        <thead>
          <tr>
            <th>Table</th>
            <th>Seats</th>
            <th>On / off</th>
          </tr>
        </thead>
        <tbody>
          {tables.map((t) => (
            <tr key={`${t.id}-${t.seats}`} className={t.isActive ? '' : 'inactive'}>
              <td>{t.number}</td>
              <td>
                <select
                  defaultValue={t.seats}
                  onChange={(e) => send(`/api/tables/${t.id}`, 'PATCH', { seats: Number(e.target.value) })}
                >
                  {Array.from({ length: 30 }, (_, i) => i + 1).map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
              </td>
              <td>
                <button onClick={() => send(`/api/tables/${t.id}`, 'PATCH', { isActive: !t.isActive })}>
                  {t.isActive ? 'Turn off' : 'Turn on'}
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  )
}
