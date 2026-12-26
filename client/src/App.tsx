import { useEffect, useState } from 'react'
import './App.css'

type Health = { server: string; database: string }

function App() {
  const [health, setHealth] = useState<Health | null>(null)
  const [error, setError] = useState(false)

  useEffect(() => {
    fetch('/api/health')
      .then((res) => res.json())
      .then((data: Health) => setHealth(data))
      .catch(() => setError(true))
  }, [])

  return (
    <main className="health">
      <h1>Restaurant Management</h1>
      {error && <p>❌ Cannot reach the server</p>}
      {!error && !health && <p>Checking…</p>}
      {health && (
        <ul>
          <li>{health.server === 'ok' ? '✅' : '❌'} Server running</li>
          <li>{health.database === 'ok' ? '✅' : '❌'} Database connected</li>
        </ul>
      )}
    </main>
  )
}

export default App
