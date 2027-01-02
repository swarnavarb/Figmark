/**
 * One cell of a spreadsheet file, quoted, with anything that opens like a
 * formula defused. Names and item titles are typed by other people: a buyer
 * called `=HYPERLINK(...)` must not run when the seller opens the file. A
 * plain number is left alone, so a loss of -250 still adds up.
 */
export function csvCell(value: unknown): string {
  return `"${plainCell(value).replace(/"/g, '""')}"`;
}

/** A whole sheet as a file to download. It opens with the mark that tells Excel the letters are UTF-8; without it "Pokémon" and every Hindi name open garbled. */
export function csvFile(rows: readonly (readonly unknown[])[]): Blob {
  return new Blob([`\uFEFF${rows.map((row) => row.map(csvCell).join(',')).join('\r\n')}\r\n`], { type: 'text/csv;charset=utf-8' });
}

/**
 * The text of a spreadsheet file somebody chose. Excel on Windows saves a plain
 * CSV in the computer's own alphabet and "Unicode text" in UTF-16: either read
 * as UTF-8 turns "Pokémon" into "Pok\uFFFDmon".
 */
export async function sheetText(file: Blob): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const as = (encoding: string, fatal = false) => new TextDecoder(encoding, { fatal }).decode(bytes);
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return as('utf-16le');
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return as('utf-16be');
  try {
    return as('utf-8', true);
  } catch {
    return as('windows-1252');
  }
}

/** The same without the quoting, for a table a spreadsheet opens. */
export function plainCell(value: unknown): string {
  const text = String(value ?? '');
  return /^[=+\-@\t\r]/.test(text) && !/^-?\d+(\.\d+)?$/.test(text) ? `'${text}` : text;
}
