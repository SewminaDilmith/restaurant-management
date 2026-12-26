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
