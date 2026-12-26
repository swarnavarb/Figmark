/** An amount in paise the way every note and message writes it: ₹1,20,000, with paise only when there are any. */
export function rupees(minor: number): string {
  const whole = Math.round(minor);
  const places = whole % 100 === 0 ? 0 : 2;
  return `₹${(whole / 100).toLocaleString('en-IN', { minimumFractionDigits: places, maximumFractionDigits: places })}`;
}

/** To the nearest rupee: for estimates and advice, where paise would claim a precision nobody has. */
export function wholeRupees(minor: number): string {
  return `₹${Math.round(minor / 100).toLocaleString('en-IN')}`;
}

/** An amount in any currency, without its small change. */
export function wholeMoney(minor: number, currency: string): string {
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency, maximumFractionDigits: 0 }).format(minor / 100);
}
