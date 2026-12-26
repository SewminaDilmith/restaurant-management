// Date helpers. The server stores UTC; these show and pick times in local time.

// "7:30 PM"
export function formatTime(iso: string) {
  return new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
}

// Today's date as "2026-12-26", for <input type="date">.
export function todayString() {
  const now = new Date()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${now.getFullYear()}-${month}-${day}`
}

// Start and end of a local day, as UTC text the server understands.
export function dayRange(date: string) {
  const start = new Date(`${date}T00:00`)
  const end = new Date(start)
  end.setDate(end.getDate() + 1)
  return { from: start.toISOString(), to: end.toISOString() }
}

// "just now", "5 min ago"
export function minutesAgo(iso: string) {
  const minutes = Math.floor((Date.now() - new Date(iso).getTime()) / 60_000)
  return minutes < 1 ? 'just now' : `${minutes} min ago`
}
