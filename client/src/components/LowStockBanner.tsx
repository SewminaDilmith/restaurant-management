import { isLowStock } from '../types.ts'
import type { MenuItem } from '../types.ts'

// Yellow warning listing items that are running low.
export function LowStockBanner({ items }: { items: MenuItem[] }) {
  const low = items.filter(isLowStock)
  if (low.length === 0) return null

  return (
    <div className="banner warning">
      ⚠️ {low.length} item{low.length > 1 ? 's' : ''} running low:{' '}
      {low.map((item) => `${item.name} (${item.stock} left)`).join(', ')}
    </div>
  )
}
