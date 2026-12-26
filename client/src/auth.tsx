import { createContext, useContext, useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { api } from './api.ts'
import type { Staff } from './types.ts'

type AuthState = {
  staff: Staff | null
  loading: boolean
  setStaff: (staff: Staff | null) => void
  logout: () => Promise<void>
}

const AuthContext = createContext<AuthState | null>(null)

// Keeps track of who is logged in, and shares it with every page.
export function AuthProvider({ children }: { children: ReactNode }) {
  const [staff, setStaff] = useState<Staff | null>(null)
  const [loading, setLoading] = useState(true)

  // On first load, ask the server if we already have a login cookie.
  useEffect(() => {
    api<Staff>('/api/auth/me')
      .then(setStaff)
      .catch(() => setStaff(null))
      .finally(() => setLoading(false))
  }, [])

  async function logout() {
    await api('/api/auth/logout', { method: 'POST' })
    setStaff(null)
  }

  return (
    <AuthContext.Provider value={{ staff, loading, setStaff, logout }}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const value = useContext(AuthContext)
  if (!value) throw new Error('useAuth must be used inside AuthProvider')
  return value
}
