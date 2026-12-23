export type InsightCategory = 'saved' | 'checkout' | 'customers' | 'places' | 'leads' | 'loyalty' | 'reminders' | 'trending' | 'market' | 'tags' | 'funnel' | 'pricing' | 'bundles' | 'returns' | 'timing' | 'packing' | 'lots' | 'forecast' | 'profit';

/**
 * Which Data section each view now lives under. The Insights tab became five
 * sections (Overview, Customers, Items, Operations, Money); every view it had
 * is still here, filed under the job it helps with, and an old link to
 * `?tab=insights&view=…` lands in the right one.
 */
export const INSIGHT_HOME: Record<InsightCategory, 'customers' | 'itemdata' | 'operations' | 'profit'> = {
  saved: 'customers', checkout: 'customers', customers: 'customers', places: 'customers', leads: 'customers', loyalty: 'customers', reminders: 'customers',
  trending: 'itemdata', market: 'itemdata', tags: 'itemdata', funnel: 'itemdata', pricing: 'itemdata', bundles: 'itemdata',
  returns: 'itemdata', timing: 'itemdata',
  packing: 'operations', lots: 'operations', forecast: 'operations',
  profit: 'profit',
};

export const isInsightCategory = (value: string | null): value is InsightCategory =>
  value !== null && Object.prototype.hasOwnProperty.call(INSIGHT_HOME, value);
