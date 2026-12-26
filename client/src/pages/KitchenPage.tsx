import { useCallback, useEffect, useState } from 'react'
import { api } from '../api.ts'
import { dayRange, minutesAgo, todayString } from '../time.ts'
import { orderPlace } from '../types.ts'
import type { Order, OrderStatus } from '../types.ts'

const RECENT_CANCEL_MIN = 30

export function KitchenPage() {
  const [orders, setOrders] = useState<Order[]>([])
  const [cancelled, setCancelled] = useState<Order[]>([])
  const [error, setError] = useState<string | null>(null)
  const [refreshKey, setRefreshKey] = useState(0)
  const reload = useCallback(() => setRefreshKey((k) => k + 1), [])

  useEffect(() => {
    // "from" filters by when the order was created, so ask for all of today's
    // cancelled orders and keep only the ones cancelled in the last 30 minutes.
    const { from } = dayRange(todayString())
    const since = Date.now() - RECENT_CANCEL_MIN * 60_000
    Promise.all([
      api<Order[]>('/api/orders?status=SENT,COOKING'),
      api<Order[]>(`/api/orders?status=CANCELLED&from=${encodeURIComponent(from)}`),
    ])
      .then(([open, stopped]) => {
        setOrders(open)
        setCancelled(stopped.filter((o) => o.cancelledAt && new Date(o.cancelledAt).getTime() >= since))
        setError(null)
      })
      .catch((err: Error) => setError(err.message))
  }, [refreshKey])

  // Check for new orders every 10 seconds (step 6 will make this instant).
  useEffect(() => {
    const timer = setInterval(reload, 10_000)
    return () => clearInterval(timer)
  }, [reload])

  async function move(order: Order, status: OrderStatus) {
    try {
      await api(`/api/orders/${order.id}/status`, { method: 'POST', body: JSON.stringify({ status }) })
    } catch (err) {
      setError((err as Error).message)
    }
    reload()
  }

  // Oldest first, so the kitchen cooks in order.
  const queue = [...orders].sort((a, b) => a.createdAt.localeCompare(b.createdAt))

  return (
    <>
      <h2>Kitchen</h2>
      {error && <p className="error">{error}</p>}

      {cancelled.length > 0 && (
        <div className="order-cards">
          {cancelled.map((order) => (
            <div key={order.id} className="order-card status-cancelled">
              <strong>
                CANCELLED – stop · #{order.id} · {orderPlace(order)}
              </strong>
              <ul>
                {order.items.map((line) => (
                  <li key={line.id}>
                    {line.quantity}× {line.menuItem.name}
                  </li>
                ))}
              </ul>
              {order.cancelReason && <div className="muted">Reason: {order.cancelReason}</div>}
            </div>
          ))}
        </div>
      )}

      {queue.length === 0 && <p className="muted">No orders waiting. 🎉</p>}
      <div className="order-cards">
        {queue.map((order) => (
          <div key={order.id} className={`order-card status-${order.status.toLowerCase()}`}>
            <div className="row">
              <strong>
                #{order.id} · {orderPlace(order)}
              </strong>
              <span className="badge">{order.status.toLowerCase()}</span>
            </div>
            <div className="muted">{minutesAgo(order.createdAt)}</div>
            <ul>
              {order.items.map((line) => (
                <li key={line.id}>
                  <strong>{line.quantity}×</strong> {line.menuItem.name}
                  {line.note && <div className="note">⚠ {line.note}</div>}
                </li>
              ))}
            </ul>
            {order.status === 'SENT' && (
              <button className="primary" onClick={() => move(order, 'COOKING')}>
                Start cooking
              </button>
            )}
            {order.status === 'COOKING' && (
              <button className="primary" onClick={() => move(order, 'READY')}>
                Ready
              </button>
            )}
          </div>
        ))}
      </div>
    </>
  )
}
