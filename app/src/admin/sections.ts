import type { IconName } from '../components/Icon';
import type { OverviewQueues } from '@shared/overview';

/**
 * Every screen in the console, grouped the way an operator's day runs: what is
 * happening, who is here, what is waiting, the money, and the marketplace's
 * own machinery. The sidebar, the phone's menu and the dashboard's shortcuts
 * all read this one list.
 */

export type Tab =
  | 'overview' | 'users' | 'stores' | 'disputes' | 'approvals' | 'payments' | 'reports'
  | 'devices' | 'photos' | 'routes' | 'challenge' | 'settings' | 'learn' | 'audit' | 'pricing' | 'pro' | 'fees' | 'cancels' | 'limits' | 'coach' | 'dna' | 'photodna' | 'scan' | 'places';

export interface Section {
  tab: Tab;
  label: string;
  icon: IconName;
  /** The queue whose count the menu shows beside it, if any. */
  queue?: keyof OverviewQueues;
}

export const GROUPS: { title: string | null; sections: Section[] }[] = [
  { title: null, sections: [{ tab: 'overview', label: 'Dashboard', icon: 'home' }] },
  {
    title: 'People',
    sections: [
      { tab: 'users', label: 'People and stores', icon: 'users', queue: 'warningsOpen' },
      { tab: 'stores', label: 'Service stores', icon: 'box', queue: 'storesPending' },
    ],
  },
  {
    title: 'Cases',
    sections: [
      { tab: 'disputes', label: 'Disputes', icon: 'forum', queue: 'disputesOpen' },
      { tab: 'approvals', label: 'Approvals', icon: 'check', queue: 'actionsPending' },
      { tab: 'limits', label: 'Warning limits', icon: 'bell' },
      { tab: 'reports', label: 'Reports', icon: 'megaphone', queue: 'reportsOpen' },
      { tab: 'dna', label: 'Product DNA', icon: 'dna', queue: 'dnaReportsOpen' },
      { tab: 'photodna', label: 'Photo DNA checks', icon: 'image', queue: 'photoDnaDoubts' },
    ],
  },
  {
    title: 'Money',
    sections: [
      { tab: 'payments', label: 'Earnings & payments', icon: 'bank' },
      { tab: 'places', label: 'Where orders come from', icon: 'truck' },
      { tab: 'pricing', label: 'Fees: Sell, FF & Artists', icon: 'tag' },
      { tab: 'fees', label: 'Platform fees owed', icon: 'lock' },
      { tab: 'cancels', label: 'Cancellations', icon: 'close' },
      { tab: 'pro', label: 'Pro & vouchers', icon: 'spark' },
    ],
  },
  {
    title: 'Platform',
    sections: [
      { tab: 'devices', label: 'Installs & devices', icon: 'phone' },
      { tab: 'photos', label: 'Stored photos', icon: 'image' },
      { tab: 'scan', label: 'Photo learning', icon: 'camera' },
      { tab: 'routes', label: 'Routes', icon: 'truck' },
      { tab: 'challenge', label: 'Weekly challenge', icon: 'trophy' },
      { tab: 'coach', label: 'Shop coach results', icon: 'spark' },
      { tab: 'learn', label: 'Learn page', icon: 'bookmark' },
      { tab: 'settings', label: 'Settings', icon: 'filter' },
      { tab: 'audit', label: 'Audit trail', icon: 'lock' },
    ],
  },
];

export const SECTIONS: Record<Tab, Section> = Object.fromEntries(
  GROUPS.flatMap((group) => group.sections).map((section) => [section.tab, section]),
) as Record<Tab, Section>;

export const isTab = (value: string): value is Tab => value in SECTIONS;
