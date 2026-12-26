import { CATEGORY_SPECS } from './category-specs.js';

/** One item read from a pasted or uploaded sheet. */
export interface ImportRow {
  title: string;
  price: string;
  category: string;
  quantity: string;
  description: string;
  tags: string;
  /** What was in the sheet but could not be used, said to the seller before anything is made. */
  notes: string[];
}

/** Cells as copied from a sheet are split by tabs; a file is split by commas, or semicolons in some regions. */
function delimiterOf(text: string): string {
  const head = text.slice(0, text.search(/\r?\n|$/));
  if (head.includes('\t')) return '\t';
  return !head.includes(',') && head.includes(';') ? ';' : ',';
}

/** Every record of the sheet, with "quoted, fields" - and the line breaks in them - kept whole. */
export function sheetCells(text: string): string[][] {
  const split = delimiterOf(text);
  const records: string[][] = [];
  let record: string[] = [];
  let cell = '';
  let quoted = false;
  const endCell = () => { record.push(cell.trim()); cell = ''; };
  const endRecord = () => { endCell(); if (record.some(Boolean)) records.push(record); record = []; };
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i]!;
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') { cell += '"'; i += 1; }
      else if (char === '"') quoted = false;
      else cell += char;
    } else if (char === '"' && !cell.trim()) { quoted = true; cell = ''; }
    else if (char === split) endCell();
    else if (char === '\n') endRecord();
    else if (char !== '\r') cell += char;
  }
  endRecord();
  return records;
}

/** "₹1,450", "Rs. 1450" and "1450.50" as a plain amount; null for anything that is not a price. */
function priceIn(raw: string): string | null {
  const plain = raw.replace(/^(₹|rs\.?|inr)\s*/i, '').replace(/[,\s]/g, '').replace(/\/-$/, '');
  return /^\d+(\.\d{1,2})?$/.test(plain) && Number(plain) > 0 ? plain : null;
}

/** The category meant, whatever its capitals and with or without its "s". */
function categoryIn(raw: string): string | null {
  const plain = (name: string) => name.trim().toLowerCase().replace(/s$/, '');
  return CATEGORY_SPECS.find((spec) => plain(spec.name) === plain(raw))?.name ?? null;
}

const quoteOf = (raw: string) => `"${raw.length > 24 ? `${raw.slice(0, 24)}…` : raw}"`;

/** The rows of a pasted or uploaded sheet: a header naming the columns, then one item a line. */
export function readSheet(text: string): { rows: ImportRow[]; untitled: number; problem: string | null } {
  const [first, ...items] = sheetCells(text.replace(/^\uFEFF/, ''));
  if (!first) return { rows: [], untitled: 0, problem: null };
  if (items.length === 0) return { rows: [], untitled: 0, problem: 'Add at least one item under the header row.' };
  const head = first.map((name) => name.toLowerCase());
  const at = (names: string[]) => head.findIndex((name) => names.includes(name));
  const cols = {
    title: at(['title', 'name', 'item']), price: at(['price', 'price (₹)', 'price (inr)', 'mrp']),
    category: at(['category']), quantity: at(['quantity', 'qty', 'stock']),
    description: at(['description', 'details']), tags: at(['tags']),
  };
  if (cols.title < 0) return { rows: [], untitled: 0, problem: 'The first row needs a "title" column.' };
  const rows = items.map((cells): ImportRow => {
    const pick = (index: number) => (index >= 0 ? cells[index] ?? '' : '');
    const notes: string[] = [];
    const read = (raw: string, value: string | null, what: string) => {
      if (raw && value === null) notes.push(`${what} ${quoteOf(raw)} not used`);
      return value ?? '';
    };
    const [price, category, quantity] = [pick(cols.price), pick(cols.category), pick(cols.quantity)];
    return {
      title: pick(cols.title),
      price: read(price, priceIn(price), 'price'),
      category: read(category, categoryIn(category), 'category'),
      quantity: read(quantity, /^[\d,]+$/.test(quantity) && Number(quantity.replace(/,/g, '')) > 0 ? String(Number(quantity.replace(/,/g, ''))) : null, 'quantity'),
      description: pick(cols.description),
      tags: pick(cols.tags),
      notes,
    };
  });
  const titled = rows.filter((row) => row.title);
  return { rows: titled, untitled: rows.length - titled.length, problem: titled.length === 0 ? 'No row has a title.' : null };
}
