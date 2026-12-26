import type { ReactNode } from 'react'
import { Navigate } from 'react-router-dom'
import { useAuth } from '../auth.tsx'
import type { Role } from '../types.ts'

// Only shows the page if the user is logged in with an allowed role.
// Admins are always allowed. (The server checks again: this only hides pages.)
export function RequireRole({ roles, children }: { roles: Role[]; children: ReactNode }) {
  const { staff, loading } = useAuth()

  if (loading) return <p className="page">Loading…</p>
  if (!staff) return <Navigate to="/login" replace />
  if (staff.role !== 'ADMIN' && !roles.includes(staff.role)) {
    return <p className="page">You don't have access to this page.</p>
  }
  return children
}
