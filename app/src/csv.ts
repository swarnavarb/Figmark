/**
 * One cell of a spreadsheet file, quoted, with anything that opens like a
 * formula defused. Names and item titles are typed by other people: a buyer
 * called `=HYPERLINK(...)` must not run when the seller opens the file. A
 * plain number is left alone, so a loss of -250 still adds up.
 */
export function csvCell(value: unknown): string {
  return `"${plainCell(value).replace(/"/g, '""')}"`;
}

/** The same without the quoting, for a table a spreadsheet opens. */
export function plainCell(value: unknown): string {
  const text = String(value ?? '');
  return /^[=+\-@\t\r]/.test(text) && !/^-?\d+(\.\d+)?$/.test(text) ? `'${text}` : text;
}
