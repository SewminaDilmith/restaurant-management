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

export type TableStatus = 'FREE' | 'RESERVED' | 'OCCUPIED'

export type ReservationStatus = 'BOOKED' | 'SEATED' | 'CANCELLED' | 'NO_SHOW'

export type Reservation = {
  id: number
  tableId: number
  customerName: string
  phone: string
  partySize: number
  startsAt: string
  durationMin: number
  status: ReservationStatus
  table?: { number: number; seats: number }
}

export type RestaurantTable = {
  id: number
  number: number
  seats: number
  isOccupied: boolean
  isActive: boolean
  status: TableStatus
  upcoming: Reservation | null
}

export type OrderStatus = 'SENT' | 'COOKING' | 'READY' | 'SERVED' | 'PAID' | 'CANCELLED'

export type OrderItem = {
  id: number
  menuItemId: number
  quantity: number
  priceAtOrder: string
  note: string | null
  menuItem: { name: string }
}

export type Order = {
  id: number
  tableId: number | null
  status: OrderStatus
  createdAt: string
  chargeable: boolean
  cancelReason: string | null
  cancelledAt: string | null
  table: { number: number } | null
  createdBy: { name: string | null; email: string }
  items: OrderItem[]
}

// "Table 3" or "Takeaway"
export function orderPlace(order: Order) {
  return order.table ? `Table ${order.table.number}` : 'Takeaway'
}

// Adds up in cents (whole numbers), so 0.1 + 0.2 problems can't happen.
export function orderTotal(order: Pick<Order, 'items'>) {
  const cents = order.items.reduce(
    (sum, line) => sum + Math.round(Number(line.priceAtOrder) * 100) * line.quantity,
    0,
  )
  return cents / 100
}

export type PaymentMethod = 'CASH' | 'CARD'

// A bill waiting to be paid: a whole table, or one takeaway order.
export type Bill = {
  tableId: number | null
  tableNumber: number | null
  orderId: number | null
  orders: Omit<Order, 'createdBy'>[]
  total: string
  inKitchen: number // orders still SENT/COOKING/READY: must be finished first
}

export type Payment = {
  id: number
  tableId: number | null
  method: PaymentMethod
  total: string
  cashGiven: string | null
  change: string | null
  createdAt: string
  table: { number: number } | null
  takenBy: { name: string | null; email: string }
  orders: Omit<Order, 'createdBy'>[]
}

export type DayClose = {
  id: number
  day: string
  totalSales: string
  billCount: number
  cashExpected: string
  cashCounted: string
  difference: string // counted - expected; negative = short
  closedAt: string
  closedBy: { name: string | null; email: string }
}

export type DaySummary = {
  day: string
  totals: {
    sales: string
    bills: number
    averageBill: string
    cash: string
    card: string
    orders: number
    cancelledCharged: number
    cancelledFree: number
  }
  byHour: { hour: number; sales: number }[]
  topItems: { name: string; quantity: number; sales: number }[]
  byCashier: { name: string; bills: number; sales: string }[]
  lowStock: { name: string; stock: number }[]
  openOrders: number
  closed: DayClose | null
}
