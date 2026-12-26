export type Role = 'ADMIN' | 'CASHIER' | 'KITCHEN'

export const ROLES: Role[] = ['ADMIN', 'CASHIER', 'KITCHEN']

export type Staff = {
  id: number
  email: string
  name: string | null
  role: Role
  active: boolean
  createdAt: string
}

export type Category = 'STARTER' | 'MAIN' | 'DESSERT' | 'DRINK'

export const CATEGORIES: Category[] = ['STARTER', 'MAIN', 'DESSERT', 'DRINK']

export type MenuItem = {
  id: number
  name: string
  description: string | null
  category: Category
  price: string // Decimal comes from the server as exact text, e.g. "1250" or "499.5"
  stock: number
  lowStockAt: number
  isAvailable: boolean
  updatedAt: string
}

// Can the cashier sell it right now?
export function isOrderable(item: MenuItem) {
  return item.isAvailable && item.stock > 0
}

export function isLowStock(item: MenuItem) {
  return item.isAvailable && item.stock > 0 && item.stock <= item.lowStockAt
}
