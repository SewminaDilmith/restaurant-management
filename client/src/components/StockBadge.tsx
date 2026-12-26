import { isLowStock } from '../types.ts'
import type { MenuItem } from '../types.ts'

// Small coloured label showing whether an item can be sold.
export function StockBadge({ item }: { item: MenuItem }) {
  if (!item.isAvailable) return <span className="badge off">Off</span>
  if (item.stock === 0) return <span className="badge soldout">Sold out</span>
  if (isLowStock(item)) return <span className="badge low">Low · {item.stock}</span>
  return <span className="badge ok">{item.stock} left</span>
}
