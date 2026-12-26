// Shows an amount in Sri Lankan rupees, e.g. "Rs. 1,250.00".
export function formatLKR(amount: string | number) {
  const value = Number(amount).toLocaleString('en-LK', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
  return `Rs. ${value}`
}
