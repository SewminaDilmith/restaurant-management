import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { api } from '../api.ts'
import { useAuth } from '../auth.tsx'
import { ROLES } from '../types.ts'
import type { Role, Staff } from '../types.ts'

// Admin page: add staff by Google email, change roles, turn access on/off.
export function StaffPage() {
  const { staff: me } = useAuth()
  const [list, setList] = useState<Staff[]>([])
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<Role>('CASHIER')
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    api<Staff[]>('/api/staff').then(setList).catch((err: Error) => setError(err.message))
  }, [])

  async function addStaff(event: FormEvent) {
    event.preventDefault()
    setError(null)
    try {
      const created = await api<Staff>('/api/staff', {
        method: 'POST',
        body: JSON.stringify({ email, role }),
      })
      setList([...list, created])
      setEmail('')
    } catch (err) {
      setError((err as Error).message)
    }
  }

  async function updateStaff(id: number, changes: Partial<Pick<Staff, 'role' | 'active'>>) {
    setError(null)
    try {
      const updated = await api<Staff>(`/api/staff/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(changes),
      })
      setList(list.map((s) => (s.id === id ? updated : s)))
    } catch (err) {
      setError((err as Error).message)
    }
  }

  return (
    <>
      <h2>Staff</h2>

      <form className="row" onSubmit={addStaff}>
        <input
          type="email"
          placeholder="Google email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
        />
        <select value={role} onChange={(e) => setRole(e.target.value as Role)}>
          {ROLES.map((r) => (
            <option key={r} value={r}>
              {r}
            </option>
          ))}
        </select>
        <button type="submit">Add</button>
      </form>

      {error && <p className="error">{error}</p>}

      <table>
        <thead>
          <tr>
            <th>Email</th>
            <th>Name</th>
            <th>Role</th>
            <th>Access</th>
          </tr>
        </thead>
        <tbody>
          {list.map((s) => {
            const isMe = s.id === me?.id
            return (
              <tr key={s.id} className={s.active ? '' : 'inactive'}>
                <td>{s.email}</td>
                <td>{s.name ?? '—'}</td>
                <td>
                  <select
                    value={s.role}
                    disabled={isMe}
                    onChange={(e) => updateStaff(s.id, { role: e.target.value as Role })}
                  >
                    {ROLES.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                </td>
                <td>
                  <button disabled={isMe} onClick={() => updateStaff(s.id, { active: !s.active })}>
                    {s.active ? 'Disable' : 'Enable'}
                  </button>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </>
  )
}
