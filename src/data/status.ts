export type ServiceState = 'operational' | 'degraded' | 'outage' | 'unknown';

export interface ServiceStatus {
  id: string;
  name: string;
  description: string;
  state: ServiceState;
  latencyMs?: number | null;
  uptimePercent: string;
  /** 60 daily status buckets, oldest -> newest */
  history: ServiceState[];
}

export interface IncidentEntry {
  id: string;
  title: string;
  date: string;
  status: 'resolved' | 'monitoring' | 'investigating' | 'scheduled';
  summary: string;
  affectedServices: string[];
}

export interface StatusPayload {
  updatedAt: string;
  services: ServiceStatus[];
  incidents: IncidentEntry[];
}

const allUnknown = (days = 60): ServiceState[] =>
  Array.from({ length: days }, () => 'unknown');

export const STATE_META: Record<
  ServiceState,
  {
    label: string;
    dotClass: string;
    textClass: string;
  }
> = {
  operational: {
    label: 'Operational',
    dotClass: 'bg-[#34c759] dark:bg-[#30d158]',
    textClass: 'text-[#1d7a36] dark:text-[#30d158]',
  },
  degraded: {
    label: 'Degraded',
    dotClass: 'bg-[#ff9500] dark:bg-[#ff9f0a]',
    textClass: 'text-[#9c5700] dark:text-[#ff9f0a]',
  },
  outage: {
    label: 'Outage',
    dotClass: 'bg-[#ff3b30] dark:bg-[#ff453a]',
    textClass: 'text-[#c41e14] dark:text-[#ff453a]',
  },
  unknown: {
    label: 'No data',
    dotClass: 'bg-[#aeaeb2] dark:bg-[#636366]',
    textClass: 'text-[var(--text-secondary)]',
  },
};

export const INITIAL_STATUS: StatusPayload = {
  updatedAt: 'Checking…',
  services: [
    {
      id: 'website',
      name: 'Website',
      description: 'Browsing films, shows, profiles, and public lists on secondviewing.com.',
      state: 'unknown',
      uptimePercent: '—',
      history: allUnknown(),
    },
    {
      id: 'accounts',
      name: 'Accounts & Sign-In',
      description: 'Sign-in, email verification codes, passkeys, and two-factor protection.',
      state: 'unknown',
      uptimePercent: '—',
      history: allUnknown(),
    },
    {
      id: 'search',
      name: 'Film & Show Search',
      description: 'Searching films, TV shows, people, and members.',
      state: 'unknown',
      uptimePercent: '—',
      history: allUnknown(),
    },
    {
      id: 'diary',
      name: 'Diary, Ratings & Lists',
      description: 'Logging watches, writing reviews, rating seasons, and managing lists.',
      state: 'unknown',
      uptimePercent: '—',
      history: allUnknown(),
    },
    {
      id: 'discovery',
      name: 'Discovery',
      description: 'Recent releases, trending films, and popular TV shows.',
      state: 'unknown',
      uptimePercent: '—',
      history: allUnknown(),
    },
    {
      id: 'media',
      name: 'Images & Posters',
      description: 'Loading film posters, custom artwork, and member profile photos.',
      state: 'unknown',
      uptimePercent: '—',
      history: allUnknown(),
    },
    {
      id: 'games',
      name: 'Daily Games',
      description: 'Daily movie games including Out of Focus and Plot in 5.',
      state: 'unknown',
      uptimePercent: '—',
      history: allUnknown(),
    },
    {
      id: 'updates',
      name: 'Updates & Release Notes',
      description: 'Viewing release notes, new features, and fixes on updates.secondviewing.com.',
      state: 'unknown',
      uptimePercent: '—',
      history: allUnknown(),
    },
  ],
  incidents: [],
};

/**
 * Computes the overall system state from individual services.
 */
export function getOverallState(services: ServiceStatus[]): ServiceState {
  if (services.some((s) => s.state === 'outage')) return 'outage';
  if (services.some((s) => s.state === 'degraded')) return 'degraded';
  if (services.length === 0 || services.every((s) => s.state === 'unknown')) return 'unknown';
  return 'operational';
}
