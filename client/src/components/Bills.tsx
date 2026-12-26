import { useState } from 'react'
import { api } from '../api.ts'
import { formatLKR } from '../money.ts'
import { formatTime } from '../time.ts'
import type { Bill, Payment, PaymentMethod } from '../types.ts'

// Payments are only recorded: cash is counted by the cashier, cards go through
// the restaurant's own card machine. No real money passes through this app.

// "2000" or "2000.50" -> cents, anything else -> null (same rule as the server).
function toCents(text: string) {
  return /^\d{1,8}(\.\d{1,2})?$/.test(text.trim()) ? Math.round(Number(text) * 100) : null
}

function billName(bill: Bill) {
  return bill.tableNumber !== null ? `Table ${bill.tableNumber}` : `Takeaway #${bill.orderId}`
}

export function Bills({ bills, onPaid }: { bills: Bill[]; onPaid: () => void }) {
  const [open, setOpen] = useState<string | null>(null) // which bill's pay panel is showing
  const [receipt, setReceipt] = useState<Payment | null>(null)

  if (receipt) {
    return <Receipt payment={receipt} onDone={() => setReceipt(null)} />
  }
  if (bills.length === 0) return <p className="muted">No bills waiting.</p>

  return (
    <div className="order-cards">
      {bills.map((bill) => {
        const key = billName(bill)
        return (
          <div key={key} className="order-card">
            <div className="row">
              <strong>{key}</strong>
              <strong>{formatLKR(bill.total)}</strong>
            </div>
            {open === key ? (
              <PayPanel
                bill={bill}
                onCancel={() => setOpen(null)}
                onPaid={(payment) => {
                  setOpen(null)
                  setReceipt(payment)
                  onPaid()
                }}
              />
            ) : (
              <>
                <div className="muted">
                  {bill.orders.length} order{bill.orders.length > 1 ? 's' : ''}
                  {bill.inKitchen > 0 && ` · ${bill.inKitchen} still in the kitchen`}
                </div>
                <button className="primary" disabled={bill.inKitchen > 0} onClick={() => setOpen(key)}>
                  {bill.inKitchen > 0 ? 'Serve or cancel open orders first' : 'Pay'}
                </button>
              </>
            )}
          </div>
        )
      })}
    </div>
  )
}

function BillLines({ orders }: { orders: Bill['orders'] }) {
  return (
    <ul className="bill-lines">
      {orders.flatMap((order) =>
        order.items.map((line) => (
          <li key={line.id}>
            <span>
              {line.quantity}× {line.menuItem.name}
              {order.status === 'CANCELLED' && <em className="muted"> (cancelled – charged)</em>}
            </span>
            <span className="num">{formatLKR(Number(line.priceAtOrder) * line.quantity)}</span>
          </li>
        )),
      )}
    </ul>
  )
}

function PayPanel({
  bill,
  onCancel,
  onPaid,
}: {
  bill: Bill
  onCancel: () => void
  onPaid: (payment: Payment) => void
}) {
  const [method, setMethod] = useState<PaymentMethod>('CASH')
  const [cashGiven, setCashGiven] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const totalCents = Math.round(Number(bill.total) * 100)
  const givenCents = toCents(cashGiven)
  const enoughCash = givenCents !== null && givenCents >= totalCents
  const canPay = !saving && (method === 'CARD' || enoughCash)

  async function pay() {
    setError(null)
    setSaving(true) // stops a double click from sending two payments
    try {
      const payment = await api<Payment>('/api/payments', {
        method: 'POST',
        body: JSON.stringify({
          ...(bill.tableId !== null ? { tableId: bill.tableId } : { orderId: bill.orderId }),
          method,
          cashGiven: method === 'CASH' ? cashGiven : undefined,
        }),
      })
      onPaid(payment)
    } catch (err) {
      setError((err as Error).message)
      setSaving(false)
    }
  }

  return (
    <div>
      <BillLines orders={bill.orders} />
      <div className="row">
        <label>
          <input type="radio" checked={method === 'CASH'} onChange={() => setMethod('CASH')} /> Cash
        </label>
        <label>
          <input type="radio" checked={method === 'CARD'} onChange={() => setMethod('CARD')} /> Card (counter machine)
        </label>
      </div>
      {method === 'CASH' && (
        <div className="row">
          <input
            inputMode="decimal"
            placeholder="Cash received, e.g. 2000"
            value={cashGiven}
            onChange={(e) => setCashGiven(e.target.value)}
          />
          {givenCents !== null && (
            <span className={enoughCash ? 'success' : 'error'}>
              {enoughCash ? `Change: ${formatLKR((givenCents - totalCents) / 100)}` : 'Not enough'}
            </span>
          )}
        </div>
      )}
      {error && <p className="error">{error}</p>}
      <div className="row">
        <button className="primary" disabled={!canPay} onClick={pay}>
          Confirm {formatLKR(bill.total)}
        </button>
        <button onClick={onCancel}>Back</button>
      </div>
    </div>
  )
}

function Receipt({ payment, onDone }: { payment: Payment; onDone: () => void }) {
  return (
    <div className="receipt">
      <h3>Receipt #{payment.id}</h3>
      <div className="muted">
        {payment.table ? `Table ${payment.table.number}` : 'Takeaway'} · {formatTime(payment.createdAt)} · served by{' '}
        {payment.takenBy.name ?? payment.takenBy.email}
      </div>
      <BillLines orders={payment.orders} />
      <ul className="bill-lines totals">
        <li>
          <strong>Total</strong>
          <strong className="num">{formatLKR(payment.total)}</strong>
        </li>
        <li>
          <span>Paid by</span>
          <span>{payment.method === 'CASH' ? 'Cash' : 'Card'}</span>
        </li>
        {payment.method === 'CASH' && (
          <>
            <li>
              <span>Cash received</span>
              <span className="num">{formatLKR(payment.cashGiven ?? 0)}</span>
            </li>
            <li>
              <span>Change</span>
              <span className="num">{formatLKR(payment.change ?? 0)}</span>
            </li>
          </>
        )}
      </ul>
      <div className="row no-print">
        <button onClick={() => window.print()}>Print</button>
        <button className="primary" onClick={onDone}>
          Done
        </button>
      </div>
    </div>
  )
}
