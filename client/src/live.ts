import { useEffect } from 'react'

export type LiveTopic = 'orders' | 'menu'

const RECONNECT_MS = 3_000
const SAFETY_RELOAD_MS = 60_000

// Calls onChange whenever the server says one of `topics` changed.
// - Reconnects by itself if the connection drops (server restart, Wi-Fi blip),
//   and reloads once after reconnecting in case a message was missed.
// - Also reloads every 60 seconds as a safety net.
// Pass a stable onChange (e.g. from useCallback), or it reconnects on every render.
export function useLiveUpdates(topics: LiveTopic[], onChange: () => void) {
  const topicKey = topics.join(',')

  useEffect(() => {
    const wanted = topicKey.split(',')
    const url = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`
    let socket: WebSocket | null = null
    let retryTimer: ReturnType<typeof setTimeout> | undefined
    let stopped = false
    let hadConnection = false

    function connect() {
      socket = new WebSocket(url)
      socket.onopen = () => {
        if (hadConnection) onChange() // catch up on anything missed while offline
        hadConnection = true
      }
      socket.onmessage = (event) => {
        const { type } = JSON.parse(event.data) as { type: LiveTopic }
        if (wanted.includes(type)) onChange()
      }
      socket.onclose = () => {
        if (!stopped) retryTimer = setTimeout(connect, RECONNECT_MS)
      }
    }

    connect()
    const safetyTimer = setInterval(onChange, SAFETY_RELOAD_MS)

    // Runs when the page closes: stop everything so nothing reconnects.
    return () => {
      stopped = true
      clearTimeout(retryTimer)
      clearInterval(safetyTimer)
      socket?.close()
    }
  }, [topicKey, onChange])
}
