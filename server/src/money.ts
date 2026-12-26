// Money helpers. We add money up in cents (whole numbers), so 0.1 + 0.2 style
// rounding errors can't happen, and turn it back into "1234.50" text at the end.

export const fromCents = (cents: number) => (cents / 100).toFixed(2);

// A Decimal from the database (or any number-like value) -> cents.
export const centsOf = (value: unknown) => Math.round(Number(value) * 100);

// What a person typed: "1500" or "1500.50" (or a number) -> cents. Anything else -> null.
export function toCents(value: unknown) {
  const text = String(value ?? "").trim();
  if (!/^\d{1,8}(\.\d{1,2})?$/.test(text)) return null;
  return Math.round(Number(text) * 100);
}
