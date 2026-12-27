import { useCallback, useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { api } from '../api.ts'
import { useAuth } from '../auth.tsx'
import { useLiveUpdates } from '../live.ts'
import { formatLKR } from '../money.ts'
import { dayRange, formatTime, todayString } from '../time.ts'
import type { DayClose, DaySummary } from '../types.ts'

const BLUE = '#2563eb'
const GREEN = '#10b981'

// "1 PM" style labels for the hour chart.
function hourLabel(hour: number) {
  const suffix = hour < 12 ? 'AM' : 'PM'
  return `${hour % 12 === 0 ? 12 : hour % 12} ${suffix}`
}

const money = (value: unknown) => formatLKR(Number(value))

export function SummaryPage() {
  const [day, setDay] = useState(todayString())
  const [summary, setSummary] = useState<DaySummary | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [refreshKey, setRefreshKey] = useState(0)
  const reload = useCallback(() => setRefreshKey((k) => k + 1), [])

  useEffect(() => {
    const { from, to } = dayRange(day)
    const query = new URLSearchParams({ day, from, to })
    api<DaySummary>(`/api/summary?${query}`)
      .then((s) => {
        setSummary(s)
        setError(null)
      })
      .catch((err: Error) => setError(err.message))
  }, [day, refreshKey])

  // New payments and orders show up straight away.
  useLiveUpdates(['orders'], reload)

  return (
    <>
      <div className="row page-title">
        <h2>Summary</h2>
        <input type="date" value={day} max={todayString()} onChange={(e) => e.target.value && setDay(e.target.value)} />
      </div>
      {error && <p className="error">{error}</p>}
      {summary && summary.day === day && <SummaryView summary={summary} onClosed={reload} />}
    </>
  )
}

function SummaryView({ summary, onClosed }: { summary: DaySummary; onClosed: () => void }) {
  const { totals } = summary

  // Show the usual opening hours (8 AM–10 PM), stretched if there were sales outside them.
  const sold = summary.byHour.filter((h) => h.sales > 0).map((h) => h.hour)
  const first = Math.min(8, ...sold)
  const last = Math.max(22, ...sold)
  const hours = summary.byHour.slice(first, last + 1).map((h) => ({ ...h, label: hourLabel(h.hour) }))

  const methods = [
    { name: 'Cash', value: Number(totals.cash) },
    { name: 'Card', value: Number(totals.card) },
  ].filter((m) => m.value > 0)

  return (
    <>
      <div className="stat-grid">
        <Stat label="Sales" value={formatLKR(totals.sales)} />
        <Stat label="Bills" value={String(totals.bills)} />
        <Stat label="Average bill" value={formatLKR(totals.averageBill)} />
        <Stat label="Cash" value={formatLKR(totals.cash)} />
        <Stat label="Card" value={formatLKR(totals.card)} />
        <Stat label="Orders" value={String(totals.orders)} />
        <Stat
          label="Cancelled"
          value={`${totals.cancelledCharged + totals.cancelledFree}`}
          note={`${totals.cancelledCharged} charged · ${totals.cancelledFree} not charged`}
        />
      </div>

      {totals.bills === 0 ? (
        <p className="muted">No payments on this day yet.</p>
      ) : (
        <div className="chart-grid">
          <section className="chart-card wide">
            <h3>Sales by hour</h3>
            <ResponsiveContainer width="100%" height={240}>
              <BarChart data={hours}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="label" fontSize={12} />
                <YAxis fontSize={12} width={60} />
                <Tooltip formatter={money} />
                <Bar dataKey="sales" name="Sales" fill={BLUE} radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </section>

          <section className="chart-card">
            <h3>Top items</h3>
            <ResponsiveContainer width="100%" height={240}>
              <BarChart data={summary.topItems} layout="vertical" margin={{ left: 20 }}>
                <XAxis type="number" allowDecimals={false} fontSize={12} />
                <YAxis type="category" dataKey="name" width={130} fontSize={12} />
                <Tooltip formatter={(value, name, entry) => [`${value} sold · ${money(entry.payload.sales)}`, name]} />
                <Bar dataKey="quantity" name="Quantity" fill={GREEN} radius={[0, 4, 4, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </section>

          <section className="chart-card">
            <h3>Cash vs card</h3>
            <ResponsiveContainer width="100%" height={240}>
              <PieChart>
                <Pie data={methods} dataKey="value" nameKey="name" innerRadius={55} outerRadius={90} label={({ name }) => name}>
                  {methods.map((m) => (
                    <Cell key={m.name} fill={m.name === 'Cash' ? GREEN : BLUE} />
                  ))}
                </Pie>
                <Tooltip formatter={money} />
              </PieChart>
            </ResponsiveContainer>
          </section>
        </div>
      )}

      <div className="chart-grid">
        <section className="chart-card">
          <h3>Payments by cashier</h3>
          {summary.byCashier.length === 0 && <p className="muted">None yet.</p>}
          <ul className="bill-lines">
            {summary.byCashier.map((c) => (
              <li key={c.name}>
                <span>
                  {c.name} · {c.bills} bill{c.bills > 1 ? 's' : ''}
                </span>
                <span className="num">{formatLKR(c.sales)}</span>
              </li>
            ))}
          </ul>
        </section>

        <section className="chart-card">
          <h3>Low stock now</h3>
          {summary.lowStock.length === 0 && <p className="muted">All items well stocked.</p>}
          <ul className="bill-lines">
            {summary.lowStock.map((item) => (
              <li key={item.name}>
                <span>{item.name}</span>
                <span className={item.stock === 0 ? 'error' : ''}>{item.stock === 0 ? 'Sold out' : `${item.stock} left`}</span>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <h3>Close the day</h3>
      {summary.closed ? (
        <ClosedInfo close={summary.closed} onReopened={onClosed} />
      ) : (
        <CloseDayForm summary={summary} onClosed={onClosed} />
      )}
    </>
  )
}

function Stat({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="stat">
      <div className="muted">{label}</div>
      <div className="stat-value">{value}</div>
      {note && <div className="muted small">{note}</div>}
    </div>
  )
}

function ClosedInfo({ close, onReopened }: { close: DayClose; onReopened: () => void }) {
  const { staff: me } = useAuth()
  const [error, setError] = useState<string | null>(null)
  const diff = Number(close.difference)

  // Admins only: undo a close made by mistake.
  async function reopen() {
    if (!window.confirm(`Reopen ${close.day}? Orders and payments will be allowed again, and the day must be closed again later.`)) return
    setError(null)
    try {
      await api('/api/summary/reopen', { method: 'POST', body: JSON.stringify({ day: close.day }) })
      onReopened()
    } catch (err) {
      setError((err as Error).message)
    }
  }

  return (
    <div className="chart-card">
      <p>
        ✅ Closed by {close.closedBy.name ?? close.closedBy.email} at {formatTime(close.closedAt)}
      </p>
      <ul className="bill-lines">
        <li>
          <span>Cash expected (recorded payments)</span>
          <span className="num">{formatLKR(close.cashExpected)}</span>
        </li>
        <li>
          <span>Cash counted in the drawer</span>
          <span className="num">{formatLKR(close.cashCounted)}</span>
        </li>
        <li>
          <strong>Difference</strong>
          <strong className={diff === 0 ? 'success' : 'error'}>
            {diff === 0 ? 'Exact' : `${formatLKR(Math.abs(diff))} ${diff < 0 ? 'short' : 'over'}`}
          </strong>
        </li>
      </ul>
      {me?.role === 'ADMIN' && (
        <p>
          <button onClick={reopen}>Reopen day</button>
          {error && <span className="error"> {error}</span>}
        </p>
      )}
    </div>
  )
}

function CloseDayForm({ summary, onClosed }: { summary: DaySummary; onClosed: () => void }) {
  const [cashCounted, setCashCounted] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  if (summary.openOrders > 0) {
    return (
      <p className="muted">
        {summary.openOrders} order(s) from this day are still open or unpaid. Finish them before closing.
      </p>
    )
  }

  async function close(e: FormEvent) {
    e.preventDefault()
    setError(null)
    setSaving(true)
    try {
      const { from, to } = dayRange(summary.day)
      await api('/api/summary/close', {
        method: 'POST',
        body: JSON.stringify({ day: summary.day, from, to, cashCounted }),
      })
      onClosed()
    } catch (err) {
      setError((err as Error).message)
      setSaving(false)
    }
  }

  // The expected cash is shown only after closing, so the count isn't influenced by it.
  return (
    <form className="row" onSubmit={close}>
      <input
        inputMode="decimal"
        placeholder="Cash counted in drawer, e.g. 12500"
        value={cashCounted}
        onChange={(e) => setCashCounted(e.target.value)}
        required
      />
      <button className="primary" disabled={saving}>
        Close day
      </button>
      {error && <span className="error">{error}</span>}
    </form>
  )
}
