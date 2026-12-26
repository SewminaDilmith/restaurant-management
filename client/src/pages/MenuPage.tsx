import { useCallback, useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { api } from '../api.ts'
import { useLiveUpdates } from '../live.ts'
import { useAuth } from '../auth.tsx'
import { LowStockBanner } from '../components/LowStockBanner.tsx'
import { StockBadge } from '../components/StockBadge.tsx'
import { formatLKR } from '../money.ts'
import { CATEGORIES, isOrderable } from '../types.ts'
import type { Category, MenuItem } from '../types.ts'

// Admins can edit the menu; everyone else sees a read-only list.
export function MenuPage() {
  const { staff } = useAuth()
  const [items, setItems] = useState<MenuItem[]>([])
  const [error, setError] = useState<string | null>(null)
  const [refreshKey, setRefreshKey] = useState(0)
  const reload = useCallback(() => setRefreshKey((k) => k + 1), [])

  useEffect(() => {
    api<MenuItem[]>('/api/menu').then(setItems).catch((err: Error) => setError(err.message))
  }, [refreshKey])

  // Stock changes with every order, so keep the list (and low-stock banner) live.
  useLiveUpdates(['menu'], reload)

  // Put a changed item back into the list (or add a new one).
  function saveItem(item: MenuItem) {
    setItems((current) =>
      current.some((i) => i.id === item.id)
        ? current.map((i) => (i.id === item.id ? item : i))
        : [...current, item],
    )
  }

  const isAdmin = staff?.role === 'ADMIN'

  return (
    <>
      <h2>Menu</h2>
      <LowStockBanner items={items} />
      {error && <p className="error">{error}</p>}

      {isAdmin && <AddItemForm onAdded={saveItem} />}

      {CATEGORIES.map((category) => {
        const inCategory = items.filter((i) => i.category === category)
        if (inCategory.length === 0) return null
        return (
          <section key={category}>
            <h3>{category.charAt(0) + category.slice(1).toLowerCase()}</h3>
            {isAdmin ? (
              <AdminTable items={inCategory} onSaved={saveItem} />
            ) : (
              <ReadOnlyTable items={inCategory} />
            )}
          </section>
        )
      })}
    </>
  )
}

function ReadOnlyTable({ items }: { items: MenuItem[] }) {
  return (
    <table>
      <tbody>
        {items.map((item) => (
          <tr key={item.id} className={isOrderable(item) ? '' : 'inactive'}>
            <td>
              {item.name}
              {item.description && <div className="muted">{item.description}</div>}
            </td>
            <td className="num">{formatLKR(item.price)}</td>
            <td>
              <StockBadge item={item} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function AdminTable({ items, onSaved }: { items: MenuItem[]; onSaved: (item: MenuItem) => void }) {
  return (
    <table>
      <thead>
        <tr>
          <th>Name</th>
          <th>Price (Rs.)</th>
          <th>Stock</th>
          <th>Warn at</th>
          <th>Status</th>
          <th>Restock</th>
          <th>On / off</th>
        </tr>
      </thead>
      <tbody>
        {/* The key includes updatedAt, so after every save React rebuilds
            the row and its inputs start again from the saved values. */}
        {items.map((item) => (
          <AdminRow key={`${item.id}-${item.updatedAt}`} item={item} onSaved={onSaved} />
        ))}
      </tbody>
    </table>
  )
}

// One editable row. Edits stay local until "Save" is clicked.
function AdminRow({ item, onSaved }: { item: MenuItem; onSaved: (item: MenuItem) => void }) {
  const [price, setPrice] = useState(item.price)
  const [stock, setStock] = useState(String(item.stock))
  const [lowStockAt, setLowStockAt] = useState(String(item.lowStockAt))
  const [restock, setRestock] = useState('')
  const [error, setError] = useState<string | null>(null)

  const changed =
    price !== item.price || stock !== String(item.stock) || lowStockAt !== String(item.lowStockAt)

  async function send(url: string, method: string, body: object) {
    setError(null)
    try {
      onSaved(await api<MenuItem>(url, { method, body: JSON.stringify(body) }))
      return true
    } catch (err) {
      setError((err as Error).message)
      return false
    }
  }

  function save() {
    send(`/api/menu/${item.id}`, 'PATCH', {
      price,
      stock: Number(stock),
      lowStockAt: Number(lowStockAt),
    })
  }

  async function addStock() {
    if (await send(`/api/menu/${item.id}/restock`, 'POST', { amount: Number(restock) })) {
      setRestock('')
    }
  }

  return (
    <tr className={item.isAvailable ? '' : 'inactive'}>
      <td>
        {item.name}
        {error && <div className="error">{error}</div>}
      </td>
      <td>
        <input className="small" value={price} onChange={(e) => setPrice(e.target.value)} />
      </td>
      <td>
        <input className="tiny" type="number" min="0" value={stock} onChange={(e) => setStock(e.target.value)} />
      </td>
      <td>
        <input
          className="tiny"
          type="number"
          min="0"
          value={lowStockAt}
          onChange={(e) => setLowStockAt(e.target.value)}
        />
        {changed && <button onClick={save}>Save</button>}
      </td>
      <td>
        <StockBadge item={item} />
      </td>
      <td>
        <input
          className="tiny"
          type="number"
          min="1"
          placeholder="+"
          value={restock}
          onChange={(e) => setRestock(e.target.value)}
        />
        <button onClick={addStock} disabled={!restock}>
          Add
        </button>
      </td>
      <td>
        <button onClick={() => send(`/api/menu/${item.id}`, 'PATCH', { isAvailable: !item.isAvailable })}>
          {item.isAvailable ? 'Turn off' : 'Turn on'}
        </button>
      </td>
    </tr>
  )
}

function AddItemForm({ onAdded }: { onAdded: (item: MenuItem) => void }) {
  const [name, setName] = useState('')
  const [category, setCategory] = useState<Category>('MAIN')
  const [price, setPrice] = useState('')
  const [stock, setStock] = useState('')
  const [error, setError] = useState<string | null>(null)

  async function add(event: FormEvent) {
    event.preventDefault()
    setError(null)
    try {
      const item = await api<MenuItem>('/api/menu', {
        method: 'POST',
        body: JSON.stringify({ name, category, price, stock: Number(stock || 0) }),
      })
      onAdded(item)
      setName('')
      setPrice('')
      setStock('')
    } catch (err) {
      setError((err as Error).message)
    }
  }

  return (
    <>
      <form className="row" onSubmit={add}>
        <input placeholder="Item name" value={name} onChange={(e) => setName(e.target.value)} required />
        <select value={category} onChange={(e) => setCategory(e.target.value as Category)}>
          {CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <input className="small" placeholder="Price (Rs.)" value={price} onChange={(e) => setPrice(e.target.value)} required />
        <input className="small" type="number" min="0" placeholder="Stock" value={stock} onChange={(e) => setStock(e.target.value)} />
        <button type="submit">Add item</button>
      </form>
      {error && <p className="error">{error}</p>}
    </>
  )
}
