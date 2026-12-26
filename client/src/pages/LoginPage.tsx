import { useCallback, useEffect, useState } from 'react'
import { Navigate } from 'react-router-dom'
import { api } from '../api.ts'
import { useAuth } from '../auth.tsx'
import { GoogleButton } from '../components/GoogleButton.tsx'
import type { Staff } from '../types.ts'

export function LoginPage() {
  const { staff, setStaff } = useAuth()
  const [clientId, setClientId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    api<{ googleClientId: string }>('/api/auth/config')
      .then((data) => setClientId(data.googleClientId))
      .catch(() => setError('Cannot reach the server'))
  }, [])

  // useCallback keeps the same function between renders,
  // so the Google button isn't set up again every time.
  const handleCredential = useCallback(
    async (credential: string) => {
      setError(null)
      try {
        const loggedIn = await api<Staff>('/api/auth/google', {
          method: 'POST',
          body: JSON.stringify({ credential }),
        })
        setStaff(loggedIn)
      } catch (err) {
        setError((err as Error).message)
      }
    },
    [setStaff],
  )

  if (staff) return <Navigate to="/" replace />

  return (
    <main className="login">
      <h1>Restaurant Management</h1>
      <p>Staff sign-in</p>
      {clientId && (
        <GoogleButton clientId={clientId} onCredential={handleCredential} onError={setError} />
      )}
      {error && <p className="error">{error}</p>}
    </main>
  )
}
