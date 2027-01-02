import { useEffect, useState } from 'react';
import {
  ArrowUpRight,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  HelpCircle,
  ChevronDown,
  Menu,
  X,
} from 'lucide-react';
import {
  INITIAL_STATUS,
  STATE_META,
  getOverallState,
  type IncidentEntry,
  type ServiceState,
  type ServiceStatus,
} from './data/status';

function OverallIcon({ state }: { state: ServiceState }) {
  if (state === 'outage') {
    return <XCircle className="h-6 w-6 shrink-0 text-[#ff3b30] dark:text-[#ff453a]" />;
  }
  if (state === 'degraded') {
    return <AlertTriangle className="h-6 w-6 shrink-0 text-[#ff9500] dark:text-[#ff9f0a]" />;
  }
  if (state === 'unknown') {
    return <HelpCircle className="h-6 w-6 shrink-0 text-[#aeaeb2] dark:text-[#636366]" />;
  }
  return <CheckCircle2 className="h-6 w-6 shrink-0 text-[#34c759] dark:text-[#30d158]" />;
}

const OVERALL_COPY: Record<ServiceState, { title: string; subtitle: string }> = {
  operational: {
    title: 'All Systems Operational',
    subtitle: 'Every Second Viewing service is running normally.',
  },
  degraded: {
    title: 'Partial Service Degradation',
    subtitle: 'Some features may be slower than usual while we investigate.',
  },
  outage: {
    title: 'Service Disruption',
    subtitle: 'One or more services are currently unavailable. We’re working on a fix.',
  },
  unknown: {
    title: 'Checking Systems',
    subtitle: 'Status data is being collected automatically every 5 minutes.',
  },
};

function formatLocalTimestamp(iso?: string, fallback?: string): string {
  if (!iso) return fallback ?? '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return fallback ?? '';
  return date.toLocaleString(undefined, {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
  });
}

const INCIDENT_STATUS_META: Record<
  IncidentEntry['status'],
  { label: string; dotClass: string; pillClass: string }
> = {
  resolved: {
    label: 'Resolved',
    dotClass: 'bg-[#34c759] dark:bg-[#30d158]',
    pillClass: 'bg-[#34c759]/12 text-[#1d7a36] dark:bg-[#30d158]/16 dark:text-[#30d158]',
  },
  monitoring: {
    label: 'Monitoring',
    dotClass: 'bg-[#ff9500] dark:bg-[#ff9f0a]',
    pillClass: 'bg-[#ff9500]/12 text-[#9c5700] dark:bg-[#ff9f0a]/16 dark:text-[#ff9f0a]',
  },
  investigating: {
    label: 'Investigating',
    dotClass: 'bg-[#ff3b30] dark:bg-[#ff453a]',
    pillClass: 'bg-[#ff3b30]/12 text-[#c41e14] dark:bg-[#ff453a]/16 dark:text-[#ff453a]',
  },
  scheduled: {
    label: 'Scheduled',
    dotClass: 'bg-[#0071e3] dark:bg-[#2997ff]',
    pillClass: 'bg-[#0071e3]/12 text-[#005bb5] dark:bg-[#2997ff]/16 dark:text-[#2997ff]',
  },
};

function parseIncidentDate(inc: IncidentEntry): Date | null {
  const autoMatch = inc.id.match(/-(\d{13})$/);
  if (autoMatch) {
    const ms = Number(autoMatch[1]);
    if (Number.isFinite(ms)) {
      const fromId = new Date(ms);
      if (!Number.isNaN(fromId.getTime())) return fromId;
    }
  }
  const normalized = inc.date.replace(' at ', ' ');
  const parsed = new Date(normalized);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function splitIncidentDate(inc: IncidentEntry): { day: string; time: string } {
  const parsed = parseIncidentDate(inc);
  if (parsed) {
    return {
      day: parsed.toLocaleDateString(undefined, {
        month: 'long',
        day: 'numeric',
        year: 'numeric',
      }),
      time: parsed.toLocaleTimeString(undefined, {
        hour: 'numeric',
        minute: '2-digit',
        timeZoneName: 'short',
      }),
    };
  }
  const parts = inc.date.split(' at ');
  if (parts.length === 2) {
    return { day: parts[0], time: parts[1] };
  }
  return { day: inc.date, time: '' };
}

interface GroupedIncident {
  id: string;
  day: string;
  time: string;
  title: string;
  status: IncidentEntry['status'];
  summary: string;
  serviceNames: string[];
}

function groupIncidents(
  incidents: IncidentEntry[],
  services: ServiceStatus[],
): { day: string; events: GroupedIncident[] }[] {
  const serviceMap = new Map(services.map((s) => [s.id, s.name]));
  const eventMap = new Map<string, GroupedIncident>();
  const eventOrder: string[] = [];

  for (const inc of incidents) {
    const { day, time } = splitIncidentDate(inc);
    const key = `${inc.date}__${inc.status}`;
    const names = inc.affectedServices.map((id) => serviceMap.get(id) ?? id);

    const existing = eventMap.get(key);
    if (existing) {
      for (const n of names) {
        if (!existing.serviceNames.includes(n)) {
          existing.serviceNames.push(n);
        }
      }
      const count = existing.serviceNames.length;
      existing.title =
        inc.status === 'resolved'
          ? `Temporary outage (${count} services)`
          : `Service disruption (${count} services)`;
      existing.summary =
        inc.status === 'resolved'
          ? `All ${count} affected services have recovered and are operating normally.`
          : `${count} services experienced a temporary disruption simultaneously.`;
    } else {
      eventOrder.push(key);
      eventMap.set(key, {
        id: inc.id,
        day,
        time,
        title: inc.title,
        status: inc.status,
        summary: inc.summary,
        serviceNames: [...names],
      });
    }
  }

  const dayMap = new Map<string, GroupedIncident[]>();
  const dayOrder: string[] = [];

  for (const key of eventOrder) {
    const event = eventMap.get(key)!;
    if (!dayMap.has(event.day)) {
      dayOrder.push(event.day);
      dayMap.set(event.day, []);
    }
    dayMap.get(event.day)!.push(event);
  }

  return dayOrder.map((day) => ({ day, events: dayMap.get(day)! }));
}

function formatHistoryDate(totalDays: number, index: number, referenceIso?: string): string {
  const base = referenceIso ? new Date(referenceIso) : new Date();
  const safeBase = Number.isNaN(base.getTime()) ? new Date() : base;
  const daysAgo = totalDays - 1 - index;
  const date = new Date(Date.UTC(safeBase.getUTCFullYear(), safeBase.getUTCMonth(), safeBase.getUTCDate() - daysAgo));
  return date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

function UptimeHistoryBar({
  history,
  uptimePercent,
  latencyMs,
  updatedAtISO,
}: {
  history: ServiceState[];
  uptimePercent: string;
  latencyMs?: number | null;
  updatedAtISO?: string;
}) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);

  const activeIdx = hoveredIdx ?? selectedIdx;
  const activeState = activeIdx !== null ? history[activeIdx] : null;
  const activeMeta = activeState ? STATE_META[activeState] : null;
  const activeDate =
    activeIdx !== null ? formatHistoryDate(history.length, activeIdx, updatedAtISO) : null;
  const isToday = activeIdx !== null && activeIdx === history.length - 1;

  return (
    <div className="mt-4">
      <div
        className="flex items-end gap-[2px] sm:gap-[3px]"
        role="group"
        aria-label="60-day uptime history"
        onMouseLeave={() => setHoveredIdx(null)}
      >
        {history.map((day, idx) => {
          const isActive = activeIdx === idx;
          const isDimmed = activeIdx !== null && !isActive;
          const dateLabel = formatHistoryDate(history.length, idx, updatedAtISO);
          const dayMeta = STATE_META[day];

          return (
            <button
              key={idx}
              type="button"
              onMouseEnter={() => setHoveredIdx(idx)}
              onFocus={() => setHoveredIdx(idx)}
              onBlur={() => setHoveredIdx(null)}
              onClick={() => setSelectedIdx((prev) => (prev === idx ? null : idx))}
              aria-label={`${dateLabel}: ${dayMeta.label}`}
              aria-pressed={selectedIdx === idx}
              className={`h-7 flex-1 cursor-pointer rounded-[2px] transition-all duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-1 ${
                day === 'outage'
                  ? 'bg-[#ff3b30] dark:bg-[#ff453a]'
                  : day === 'degraded'
                    ? 'bg-[#ff9500] dark:bg-[#ff9f0a]'
                    : day === 'unknown'
                      ? 'bg-[#e5e5ea] dark:bg-[#2c2c2e]'
                      : 'bg-[#34c759]/85 dark:bg-[#30d158]/85'
              } ${isActive ? 'scale-y-115 opacity-100' : isDimmed ? 'opacity-40' : 'opacity-100'}`}
            />
          );
        })}
      </div>

      {/* Selected / hovered day detail bar */}
      <div className="mt-2 flex min-h-[20px] items-center justify-between gap-3 text-[12px] text-[var(--text-secondary)]">
        {activeIdx !== null && activeMeta && activeDate ? (
          <div className="flex w-full items-center justify-between gap-2 rounded-lg bg-[var(--bg-subtle)] px-2.5 py-1">
            <span className="font-medium text-[var(--text-primary)]">
              {activeDate}
              {isToday ? ' (Today)' : ''}
            </span>
            <span className={`inline-flex items-center gap-1.5 font-medium ${activeMeta.textClass}`}>
              <span className={`h-1.5 w-1.5 rounded-full ${activeMeta.dotClass}`} aria-hidden="true" />
              {activeMeta.label}
              {isToday && typeof latencyMs === 'number' ? ` · ${latencyMs} ms` : ''}
            </span>
          </div>
        ) : (
          <>
            <span>60 days ago</span>
            <span className="font-medium text-[var(--text-primary)]">
              {uptimePercent} uptime
              {typeof latencyMs === 'number' ? ` · ${latencyMs} ms` : ''}
            </span>
            <span>Today</span>
          </>
        )}
      </div>
    </div>
  );
}

export function App() {
  const [status, setStatus] = useState(INITIAL_STATUS);
  const [feedError, setFeedError] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [incidentsOpen, setIncidentsOpen] = useState(true);
  const [menuOpen, setMenuOpen] = useState(false);

  // Poll live status feed every 60s (defaults to static /status.json on GitHub Pages)
  useEffect(() => {
    const apiUrl = (import.meta.env.VITE_STATUS_API_URL as string | undefined) || '/status.json';

    let cancelled = false;
    const loadStatus = async () => {
      try {
        const res = await fetch(apiUrl, { cache: 'no-store' });
        if (!res.ok) {
          if (!cancelled) setFeedError(true);
          return;
        }
        const data = await res.json();
        if (!cancelled && Array.isArray(data?.services)) {
          setStatus(data);
          setFeedError(false);
        }
      } catch {
        if (!cancelled) setFeedError(true);
      }
    };

    loadStatus();
    const interval = window.setInterval(loadStatus, 60_000);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [menuOpen]);

  const updatedAtISO = (status as { updatedAtISO?: string }).updatedAtISO;
  const isStale = Boolean(
    updatedAtISO &&
      !Number.isNaN(new Date(updatedAtISO).getTime()) &&
      Date.now() - new Date(updatedAtISO).getTime() > 30 * 60_000,
  );
  const overallState = getOverallState(status.services);
  const overallCopy = OVERALL_COPY[overallState];
  const incidentDays = groupIncidents(status.incidents, status.services);
  const incidentEventCount = incidentDays.reduce((acc, d) => acc + d.events.length, 0);

  return (
    <div className="flex min-h-screen flex-col bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      {/* Minimal Header — non-sticky on desktop */}
      <header className="sticky top-0 z-40 h-13 border-b border-[var(--border-soft)] bg-white/85 backdrop-blur-xl sm:h-14 lg:static lg:bg-[var(--bg-canvas)] lg:backdrop-blur-none dark:bg-[#000000]/85 lg:dark:bg-[var(--bg-canvas)]">
        <div className="mx-auto flex h-full max-w-6xl items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-2">
            <img
              src="/logo-icon.png"
              alt="Second Viewing"
              className="h-6 w-6 shrink-0 object-contain"
            />
            <span className="truncate text-[14px] font-semibold tracking-[-0.015em] text-[var(--text-primary)] sm:text-[15px]">
              Second Viewing
            </span>
            <span
              className="hidden h-3.5 w-px shrink-0 bg-[var(--border-hairline)] sm:block"
              aria-hidden="true"
            />
            <span className="hidden shrink-0 text-[13px] font-medium text-[var(--text-secondary)] sm:inline sm:text-[14px]">
              Status
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <a
              href="https://secondviewing.com"
              className="hidden h-9 shrink-0 cursor-pointer items-center gap-1 rounded-full px-3 text-[13px] font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] sm:inline-flex"
            >
              <span>secondviewing.com</span>
              <ArrowUpRight className="h-3.5 w-3.5" />
            </a>

            <button
              type="button"
              onClick={() => setMenuOpen(true)}
              className="inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-subtle)] active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
              aria-label="Open menu"
              title="Menu"
            >
              <Menu className="h-[18px] w-[18px]" />
            </button>
          </div>
        </div>
      </header>

      {/* Slide-out Side Navigation Panel (mobile + desktop, from right) */}
      <div
        className={`fixed inset-0 z-50 ${
          menuOpen ? 'pointer-events-auto' : 'pointer-events-none'
        }`}
        role="dialog"
        aria-modal="true"
        aria-hidden={!menuOpen}
        aria-label="Second Viewing navigation"
      >
        <div
          className={`fixed inset-0 bg-black/40 backdrop-blur-[2px] transition-opacity duration-300 ease-out ${
            menuOpen ? 'opacity-100' : 'opacity-0'
          }`}
          onClick={() => setMenuOpen(false)}
        />

        <aside
          className={`fixed inset-y-0 right-0 flex w-[min(300px,84vw)] flex-col border-l border-[var(--border-soft)] bg-[var(--bg-canvas)] shadow-2xl transition-transform duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] will-change-transform ${
            menuOpen ? 'translate-x-0' : 'translate-x-full'
          }`}
        >
          <div className="flex h-13 shrink-0 items-center justify-between border-b border-[var(--border-soft)] px-4 sm:h-14">
            <div className="flex items-center gap-2">
              <img
                src="/logo-icon.png"
                alt="Second Viewing"
                className="h-5 w-5 object-contain"
              />
              <span className="text-[14px] font-semibold text-[var(--text-primary)]">
                Second Viewing
              </span>
            </div>
            <button
              type="button"
              onClick={() => setMenuOpen(false)}
              tabIndex={menuOpen ? 0 : -1}
              className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
              aria-label="Close menu"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <nav className="flex-1 overflow-y-auto px-3 py-5" aria-label="Site links">
            <p className="px-3 text-[11px] font-semibold tracking-[0.04em] text-[var(--text-secondary)] uppercase">
              Pages
            </p>
            <ul className="mt-2 space-y-1">
              <li>
                <a
                  href="https://secondviewing.com"
                  tabIndex={menuOpen ? 0 : -1}
                  className="flex cursor-pointer items-center justify-between rounded-xl px-3 py-2.5 text-[15px] font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-subtle)]"
                >
                  <span>Second Viewing</span>
                  <ArrowUpRight className="h-4 w-4 text-[var(--text-secondary)]" />
                </a>
              </li>
              <li>
                <a
                  href="https://updates.secondviewing.com"
                  tabIndex={menuOpen ? 0 : -1}
                  className="flex cursor-pointer items-center justify-between rounded-xl px-3 py-2.5 text-[15px] font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-subtle)]"
                >
                  <span>Updates &amp; Release Notes</span>
                  <ArrowUpRight className="h-4 w-4 text-[var(--text-secondary)]" />
                </a>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => setMenuOpen(false)}
                  tabIndex={menuOpen ? 0 : -1}
                  className="flex w-full cursor-pointer items-center justify-between rounded-xl bg-[var(--bg-subtle)] px-3 py-2.5 text-left text-[15px] font-semibold text-[var(--text-primary)]"
                >
                  <span>System Status</span>
                  <span className="h-2 w-2 rounded-full bg-[#34c759] dark:bg-[#30d158]" />
                </button>
              </li>
            </ul>

            <div className="mt-7 border-t border-[var(--border-soft)] pt-5">
              <p className="px-3 text-[11px] font-semibold tracking-[0.04em] text-[var(--text-secondary)] uppercase">
                Legal
              </p>
              <ul className="mt-2 space-y-1">
                <li>
                  <a
                    href="https://secondviewing.com/privacy"
                    tabIndex={menuOpen ? 0 : -1}
                    className="block cursor-pointer rounded-xl px-3 py-2 text-[14px] text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                  >
                    Privacy Policy
                  </a>
                </li>
                <li>
                  <a
                    href="https://secondviewing.com/terms"
                    tabIndex={menuOpen ? 0 : -1}
                    className="block cursor-pointer rounded-xl px-3 py-2 text-[14px] text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                  >
                    Terms of Use
                  </a>
                </li>
              </ul>
            </div>
          </nav>

          <div className="border-t border-[var(--border-soft)] px-5 py-4 text-[12px] text-[var(--text-secondary)]">
            Last updated {formatLocalTimestamp((status as { updatedAtISO?: string }).updatedAtISO, status.updatedAt)}
          </div>
        </aside>
      </div>

      <main className="mx-auto w-full max-w-6xl flex-1 px-5 pt-8 pb-14 sm:px-6 sm:pt-12 sm:pb-16 lg:px-8">
        {/* Overall Status Summary */}
        <section className="pb-8 sm:pb-10">
          <p className="text-[13px] font-medium text-[var(--text-secondary)]">
            Updated {formatLocalTimestamp((status as { updatedAtISO?: string }).updatedAtISO, status.updatedAt)}
          </p>
          <div className="mt-2.5 flex items-center gap-3">
            <OverallIcon state={overallState} />
            <h1 className="text-[26px] leading-[1.15] font-semibold tracking-[-0.03em] text-[var(--text-primary)] sm:text-[36px]">
              {overallCopy.title}
            </h1>
          </div>
          <p className="mt-2 text-[15px] leading-[1.5] text-[var(--text-secondary)] sm:text-[17px]">
            {overallCopy.subtitle}
          </p>
          {(feedError || isStale) && (
            <div
              role="status"
              className="mt-4 inline-flex items-center gap-2 rounded-xl border border-[#ff9500]/30 bg-[#ff9500]/10 px-3.5 py-2 text-[13px] font-medium text-[#9c5700] dark:border-[#ff9f0a]/30 dark:bg-[#ff9f0a]/10 dark:text-[#ff9f0a]"
            >
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>
                {feedError
                  ? 'Unable to reach the live status feed. Displayed statuses may be out of date.'
                  : 'Status data has not updated in over 30 minutes and may be out of date.'}
              </span>
            </div>
          )}
        </section>

        {/* Services List — calm hairline rows, no heavy boxes */}
        <section aria-label="Services">
          <div className="divide-y divide-[var(--border-soft)] border-t border-b border-[var(--border-soft)]">
            {status.services.map((service) => {
              const meta = STATE_META[service.state];
              const isExpanded = expandedId === service.id;

              return (
                <div key={service.id}>
                  <button
                    type="button"
                    onClick={() => setExpandedId(isExpanded ? null : service.id)}
                    className="group flex w-full cursor-pointer items-center justify-between gap-4 py-4 text-left transition-colors hover:opacity-80 active:opacity-65 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] sm:py-5"
                    aria-expanded={isExpanded}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span
                        className={`h-2.5 w-2.5 shrink-0 rounded-full ${meta.dotClass}`}
                        aria-hidden="true"
                      />
                      <span className="truncate text-[15px] font-medium text-[var(--text-primary)] sm:text-[16px]">
                        {service.name}
                      </span>
                    </div>

                    <div className="flex shrink-0 items-center gap-2.5">
                      <span className={`text-[13px] font-medium sm:text-[14px] ${meta.textClass}`}>
                        {meta.label}
                      </span>
                      <ChevronDown
                        className={`h-4 w-4 text-[var(--text-secondary)] transition-transform duration-200 ${
                          isExpanded ? 'rotate-180' : ''
                        }`}
                      />
                    </div>
                  </button>

                  {isExpanded && (
                    <div className="pb-5 pl-5.5 sm:pb-6">
                      <p className="text-[14px] leading-[1.5] text-[var(--text-secondary)] sm:text-[15px]">
                        {service.description}
                      </p>

                      {/* 60-day uptime bar */}
                      <UptimeHistoryBar
                        history={service.history}
                        uptimePercent={service.uptimePercent}
                        latencyMs={service.latencyMs}
                        updatedAtISO={(status as { updatedAtISO?: string }).updatedAtISO}
                      />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>

        {/* Recent Incidents — collapsible */}
        <section className="mt-10 sm:mt-12" aria-label="Recent Incidents">
          <div className="border-b border-[var(--border-soft)]">
            <button
              type="button"
              onClick={() => setIncidentsOpen((prev) => !prev)}
              className="flex w-full cursor-pointer items-center justify-between gap-4 py-4 text-left transition-colors hover:opacity-80 active:opacity-65 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
              aria-expanded={incidentsOpen}
            >
              <div className="flex items-center gap-2.5">
                <h2 className="text-[17px] font-semibold tracking-[-0.015em] text-[var(--text-primary)] sm:text-[19px]">
                  Recent Incidents
                </h2>
                {incidentEventCount > 0 && (
                  <span className="rounded-full bg-[var(--bg-subtle)] px-2 py-0.5 text-[12px] font-medium text-[var(--text-secondary)]">
                    {incidentEventCount}
                  </span>
                )}
              </div>
              <ChevronDown
                className={`h-4 w-4 text-[var(--text-secondary)] transition-transform duration-200 ${
                  incidentsOpen ? 'rotate-180' : ''
                }`}
              />
            </button>

            {incidentsOpen && (
              <div className="pb-6">
                {incidentDays.length === 0 ? (
                  <p className="text-[15px] text-[var(--text-secondary)]">
                    No incidents reported in the last 60 days.
                  </p>
                ) : (
                  <div className="space-y-6 pt-1">
                    {incidentDays.map((group) => (
                      <div key={group.day}>
                        <p className="mb-2.5 text-[12px] font-semibold tracking-[0.02em] text-[var(--text-secondary)] uppercase">
                          {group.day}
                        </p>
                        <ul className="divide-y divide-[var(--border-soft)] overflow-hidden rounded-2xl border border-[var(--border-soft)] bg-[var(--bg-card)]">
                          {group.events.map((event) => {
                            const statusMeta = INCIDENT_STATUS_META[event.status];
                            return (
                              <li key={event.id} className="px-4 py-4 sm:px-5">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div className="flex flex-wrap items-center gap-2.5">
                                    <span
                                      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[12px] font-semibold ${statusMeta.pillClass}`}
                                    >
                                      <span
                                        className={`h-1.5 w-1.5 rounded-full ${statusMeta.dotClass}`}
                                        aria-hidden="true"
                                      />
                                      {statusMeta.label}
                                    </span>
                                    <h3 className="text-[15px] font-semibold tracking-[-0.01em] text-[var(--text-primary)]">
                                      {event.title}
                                    </h3>
                                  </div>
                                  {event.time && (
                                    <span className="text-[12px] font-medium text-[var(--text-secondary)]">
                                      {event.time}
                                    </span>
                                  )}
                                </div>

                                <p className="mt-2 text-[14px] leading-[1.5] text-[var(--text-secondary)]">
                                  {event.summary}
                                </p>

                                {event.serviceNames.length > 0 && (
                                  <div className="mt-3 flex flex-wrap gap-1.5">
                                    {event.serviceNames.map((name) => (
                                      <span
                                        key={name}
                                        className="rounded-full bg-[var(--bg-subtle)] px-2.5 py-0.5 text-[12px] font-medium text-[var(--text-secondary)]"
                                      >
                                        {name}
                                      </span>
                                    ))}
                                  </div>
                                )}
                              </li>
                            );
                          })}
                        </ul>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </section>
      </main>

      {/* Minimal Footer matching updates.secondviewing.com */}
      <footer className="border-t border-[var(--border-soft)] bg-[var(--bg-subtle)]">
        <div className="mx-auto flex max-w-6xl flex-col items-center gap-3 px-5 py-7 text-center text-[12px] text-[var(--text-secondary)] sm:flex-row sm:justify-between sm:px-6 sm:py-6 sm:text-left lg:px-8">
          <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 sm:order-2">
            <a
              href="https://secondviewing.com"
              className="cursor-pointer py-1 transition-colors hover:text-[var(--text-primary)]"
            >
              Second Viewing
            </a>
            <span className="h-3 w-px bg-[var(--border-hairline)]" aria-hidden="true" />
            <a
              href="https://updates.secondviewing.com"
              className="cursor-pointer py-1 transition-colors hover:text-[var(--text-primary)]"
            >
              Updates
            </a>
            <span className="h-3 w-px bg-[var(--border-hairline)]" aria-hidden="true" />
            <a
              href="https://secondviewing.com/privacy"
              className="cursor-pointer py-1 transition-colors hover:text-[var(--text-primary)]"
            >
              Privacy
            </a>
            <span className="h-3 w-px bg-[var(--border-hairline)]" aria-hidden="true" />
            <a
              href="https://secondviewing.com/terms"
              className="cursor-pointer py-1 transition-colors hover:text-[var(--text-primary)]"
            >
              Terms
            </a>
          </div>
          <p className="sm:order-1">© 2026 Second Viewing</p>
        </div>
      </footer>
    </div>
  );
}

export default App;
