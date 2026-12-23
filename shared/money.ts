/** An amount in paise as whole rupees, the way every note and message writes it: ₹1,20,000. */
export function rupees(minor: number): string {
  return `₹${Math.round(minor / 100).toLocaleString('en-IN')}`;
}

/** An amount in any currency, without its small change. */
export function wholeMoney(minor: number, currency: string): string {
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency, maximumFractionDigits: 0 }).format(minor / 100);
}
