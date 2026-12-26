import { useCallback, useEffect, useState } from 'react'
import { api } from '../api.ts'
import { Bills } from '../components/Bills.tsx'
import { LowStockBanner } from '../components/LowStockBanner.tsx'
import { useLiveUpdates } from '../live.ts'
import { formatLKR } from '../money.ts'
import { minutesAgo } from '../time.ts'
import { CATEGORIES, isOrderable, orderPlace, orderTotal } from '../types.ts'
import type { Bill, MenuItem, Order, RestaurantTable } from '../types.ts'

type CartLine = { menuItemId: number; name: string; price: string; quantity: number; note: string }

export function CashierPage() {
  const [menu, setMenu] = useState<MenuItem[]>([])
  const [tables, setTables] = useState<RestaurantTable[]>([])
  const [orders, setOrders] = useState<Order[]>([])
  const [bills, setBills] = useState<Bill[]>([])
  const [error, setError] = useState<string | null>(null)
  const [refreshKey, setRefreshKey] = useState(0)
  const reload = useCallback(() => setRefreshKey((k) => k + 1), [])

  useEffect(() => {
    Promise.all([
      api<MenuItem[]>('/api/menu'),
      api<RestaurantTable[]>('/api/tables'),
      api<Order[]>('/api/orders?status=SENT,COOKING,READY,SERVED'),
      api<Bill[]>('/api/payments/bills'),
    ])
      .then(([m, t, o, b]) => {
        setMenu(m)
        setTables(t)
        setOrders(o)
        setBills(b)
      })
      .catch((err: Error) => setError(err.message))
  }, [refreshKey])

  // Reload as soon as the kitchen moves an order or stock changes.
  useLiveUpdates(['orders', 'menu'], reload)

  return (
    <>
      <h2>New order</h2>
      <LowStockBanner items={menu} />
      {error && <p className="error">{error}</p>}
      <NewOrder menu={menu} tables={tables} onSent={reload} />

      <h3>Open orders</h3>
      <OpenOrders orders={orders} onChanged={reload} onError={setError} />

      <h3>Bills</h3>
      <Bills bills={bills} onPaid={reload} />
    </>
  )
}

function NewOrder({
  menu,
  tables,
  onSent,
}: {
  menu: MenuItem[]
  tables: RestaurantTable[]
  onSent: () => void
}) {
  const [target, setTarget] = useState('') // '' = not chosen, 'takeaway', or a table id
  const [cart, setCart] = useState<CartLine[]>([])
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<string | null>(null)

  const seatedTables = tables.filter((t) => t.isActive && t.isOccupied)

  function add(item: MenuItem) {
    setDone(null)
    setCart((current) => {
      const existing = current.find((l) => l.menuItemId === item.id)
      if (existing) {
        return current.map((l) =>
          l.menuItemId === item.id ? { ...l, quantity: Math.min(l.quantity + 1, item.stock) } : l,
        )
      }
      return [...current, { menuItemId: item.id, name: item.name, price: item.price, quantity: 1, note: '' }]
    })
  }

  function change(menuItemId: number, changes: Partial<CartLine>) {
    setCart((current) =>
      current
        .map((l) => (l.menuItemId === menuItemId ? { ...l, ...changes } : l))
        .filter((l) => l.quantity > 0),
    )
  }

  async function send() {
    setError(null)
    try {
      const order = await api<Order>('/api/orders', {
        method: 'POST',
        body: JSON.stringify({
          tableId: target === 'takeaway' ? null : Number(target),
          items: cart.map((l) => ({ menuItemId: l.menuItemId, quantity: l.quantity, note: l.note || undefined })),
        }),
      })
      setDone(`Order #${order.id} sent to the kitchen (${orderPlace(order)})`)
      setCart([])
      onSent()
    } catch (err) {
      setError((err as Error).message)
    }
  }

  // Same cents-based maths as orderTotal(), using today's menu prices.
  const total = cart.reduce((sum, l) => sum + Math.round(Number(l.price) * 100) * l.quantity, 0) / 100

  return (
    <div className="order-layout">
      <div>
        <div className="row">
          <select value={target} onChange={(e) => setTarget(e.target.value)}>
            <option value="">Choose table…</option>
            {seatedTables.map((t) => (
              <option key={t.id} value={t.id}>
                Table {t.number}
              </option>
            ))}
            <option value="takeaway">Takeaway</option>
          </select>
          {seatedTables.length === 0 && <span className="muted">No seated tables: seat guests on the Tables page.</span>}
        </div>

        {CATEGORIES.map((category) => {
          const items = menu.filter((m) => m.category === category && m.isAvailable)
          if (items.length === 0) return null
          return (
            <div key={category}>
              <h4>{category.charAt(0) + category.slice(1).toLowerCase()}</h4>
              <div className="menu-grid">
                {items.map((item) => {
                  const inCart = cart.find((l) => l.menuItemId === item.id)?.quantity ?? 0
                  const canAdd = isOrderable(item) && inCart < item.stock
                  return (
                    <button key={item.id} className="menu-button" disabled={!canAdd} onClick={() => add(item)}>
                      <strong>{item.name}</strong>
                      <span>{formatLKR(item.price)}</span>
                      <span className="muted">{item.stock === 0 ? 'Sold out' : `${item.stock} left`}</span>
                    </button>
                  )
                })}
              </div>
            </div>
          )
        })}
      </div>

      <aside className="cart">
        <h4>Cart</h4>
        {cart.length === 0 && <p className="muted">Tap items to add them.</p>}
        {cart.map((line) => (
          <div key={line.menuItemId} className="cart-line">
            <div className="row">
              <strong>{line.name}</strong>
              <span className="num">{formatLKR(Number(line.price) * line.quantity)}</span>
            </div>
            <div className="row">
              <button onClick={() => change(line.menuItemId, { quantity: line.quantity - 1 })}>–</button>
              <span>{line.quantity}</span>
              <button
                onClick={() => {
                  const item = menu.find((m) => m.id === line.menuItemId)
                  if (item && line.quantity < item.stock) change(line.menuItemId, { quantity: line.quantity + 1 })
                }}
              >
                +
              </button>
              <input
                placeholder="Note, e.g. no onions"
                maxLength={200}
                value={line.note}
                onChange={(e) => change(line.menuItemId, { note: e.target.value })}
              />
            </div>
          </div>
        ))}
        {cart.length > 0 && (
          <>
            <p>
              <strong>Total: {formatLKR(total)}</strong>
            </p>
            <button className="primary" disabled={!target} onClick={send}>
              {target ? 'Send to kitchen' : 'Choose a table first'}
            </button>
          </>
        )}
        {error && <p className="error">{error}</p>}
        {done && <p className="success">{done}</p>}
      </aside>
    </div>
  )
}

function OpenOrders({
  orders,
  onChanged,
  onError,
}: {
  orders: Order[]
  onChanged: () => void
  onError: (message: string) => void
}) {
  async function post(url: string, body: object) {
    try {
      await api(url, { method: 'POST', body: JSON.stringify(body) })
      onChanged()
    } catch (err) {
      onError((err as Error).message)
    }
  }

  function cancel(order: Order) {
    if (order.status === 'SENT') {
      if (confirm(`Cancel order #${order.id}? Stock will be returned.`)) post(`/api/orders/${order.id}/cancel`, {})
      return
    }
    // Cooking has started: the customer is still charged, so a reason is required.
    const reason = prompt(
      `Order #${order.id} is already ${order.status.toLowerCase()}.\n` +
        'It will still be charged and stock is not returned.\nReason for cancelling:',
    )
    if (reason !== null) post(`/api/orders/${order.id}/cancel`, { reason })
  }

  if (orders.length === 0) return <p className="muted">No open orders.</p>

  return (
    <div className="order-cards">
      {orders.map((order) => (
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
                {line.quantity}× {line.menuItem.name}
                {line.note && <em className="note"> – {line.note}</em>}
              </li>
            ))}
          </ul>
          <div className="row">
            <strong>{formatLKR(orderTotal(order))}</strong>
            {order.status === 'READY' && (
              <button className="primary" onClick={() => post(`/api/orders/${order.id}/status`, { status: 'SERVED' })}>
                Served
              </button>
            )}
            {['SENT', 'COOKING', 'READY'].includes(order.status) && (
              <button onClick={() => cancel(order)}>Cancel</button>
            )}
          </div>
        </div>
      ))}
    </div>
  )
}
