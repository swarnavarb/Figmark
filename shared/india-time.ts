/**
 * Days and months as India's calendar has them.
 *
 * The servers run on UTC, five and a half hours behind: anything that turns a
 * moment into a day there - "stays open until 4 Aug", a month's takings - is a
 * day early for everything between midnight and half past five.
 */
const IST_MS = 330 * 60_000;

/** The date in India, as `2026-08-04`. */
export function indiaDay(at: string | number | Date): string {
  return new Date(new Date(at).getTime() + IST_MS).toISOString().slice(0, 10);
}

/** The month in India, as `2026-08`. */
export const indiaMonth = (at: string | number | Date): string => indiaDay(at).slice(0, 7);

/** Midnight in India at the start of a date like `2026-08-04`, as a time. */
export const startOfIndiaDay = (day: string): number => Date.parse(`${day}T00:00:00Z`) - IST_MS;

/** `4 Aug`, or `4 Aug 2026` with the year. */
export function indiaDate(at: string | number | Date, withYear = false): string {
  return new Date(at).toLocaleDateString('en-IN', {
    day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata', ...(withYear ? { year: 'numeric' as const } : {}),
  });
}
