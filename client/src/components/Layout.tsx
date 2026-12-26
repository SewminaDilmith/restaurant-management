import { NavLink, Outlet } from 'react-router-dom'
import { useAuth } from '../auth.tsx'
import type { Role } from '../types.ts'

// Menu links, and which roles can see them. Admins see everything.
const LINKS: { to: string; label: string; roles: Role[] }[] = [
  { to: '/cashier', label: 'Cashier', roles: ['CASHIER'] },
  { to: '/tables', label: 'Tables', roles: ['CASHIER'] },
  { to: '/kitchen', label: 'Kitchen', roles: ['KITCHEN'] },
  { to: '/menu', label: 'Menu', roles: ['CASHIER', 'KITCHEN'] },
  { to: '/summary', label: 'Summary', roles: ['CASHIER'] },
  { to: '/admin/staff', label: 'Staff', roles: [] },
]

// Top bar shown on every page after login. <Outlet /> is where the page goes.
export function Layout() {
  const { staff, logout } = useAuth()
  if (!staff) return null

  const links = LINKS.filter((link) => staff.role === 'ADMIN' || link.roles.includes(staff.role))

  return (
    <>
      <header className="topbar">
        <strong>🍽️ Restaurant</strong>
        <nav>
          {links.map((link) => (
            <NavLink key={link.to} to={link.to}>
              {link.label}
            </NavLink>
          ))}
        </nav>
        <span className="who">
          {staff.name ?? staff.email} · {staff.role.toLowerCase()}
        </span>
        <button onClick={logout}>Log out</button>
      </header>
      <main className="page">
        <Outlet />
      </main>
    </>
  )
}
