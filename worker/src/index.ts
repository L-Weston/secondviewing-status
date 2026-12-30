export interface Env {
  STATUS_KV: KVNamespace;
  /** Secret set via `wrangler secret put FASTMAIL_API_TOKEN` */
  FASTMAIL_API_TOKEN?: string;
  /** Optional override; defaults to support@secondviewing.com */
  ALERT_EMAIL_TO?: string;
  /** Optional verified Fastmail sender address */
  ALERT_EMAIL_FROM?: string;
}

type ServiceState = 'operational' | 'degraded' | 'outage' | 'unknown';

interface ServiceCheckConfig {
  id: string;
  name: string;
  description: string;
  url: string;
  degradedAfterMs: number;
  expectedType?: 'html' | 'json' | 'image';
  /** Accept 401/403 as healthy (for auth-protected endpoints that still prove the service is up) */
  acceptAuthError?: boolean;
  /** Optional substring that must appear in the response body */
  mustContain?: string;
}

interface ServiceRecord {
  id: string;
  name: string;
  description: string;
  state: ServiceState;
  latencyMs: number | null;
  uptimePercent: string;
  history: ServiceState[];
}

interface StatusSnapshot {
  updatedAt: string;
  updatedAtISO: string;
  services: ServiceRecord[];
  incidents: Array<{
    id: string;
    title: string;
    date: string;
    status: 'resolved' | 'monitoring' | 'investigating' | 'scheduled';
    summary: string;
    affectedServices: string[];
  }>;
}

const HISTORY_DAYS = 60;
const STATUS_KEY = 'current_status_v2';
const INCIDENTS_KEY = 'incidents_v1';
const FAILURES_KEY = 'failure_counts_v1';
const OUTAGE_THRESHOLD = 2; // 2 consecutive checks (~10 min) before opening an incident
const MAX_INCIDENTS = 20;

/**
 * Real, independent endpoint checks.
 * Internal URLs, headers, and error details are NEVER exposed in the public JSON response.
 */
const CHECKS: ServiceCheckConfig[] = [
  {
    id: 'website',
    name: 'Website',
    description: 'Browsing films, shows, profiles, and public lists on secondviewing.com.',
    url: 'https://secondviewing.com/',
    degradedAfterMs: 3000,
    expectedType: 'html',
    mustContain: 'Second Viewing',
  },
  {
    id: 'accounts',
    name: 'Accounts & Sign-In',
    description: 'Sign-in, email verification codes, passkeys, and two-factor protection.',
    url: 'https://secondviewing.com/api/auth/heartbeat',
    degradedAfterMs: 2500,
    acceptAuthError: true,
  },
  {
    id: 'search',
    name: 'Film & Show Search',
    description: 'Searching films, TV shows, people, and members.',
    url: 'https://secondviewing.com/api/search?q=inception',
    degradedAfterMs: 3500,
    expectedType: 'json',
  },
  {
    id: 'diary',
    name: 'Diary, Ratings & Lists',
    description: 'Logging watches, writing reviews, rating seasons, and managing lists.',
    url: 'https://secondviewing.com/api/community-activity',
    degradedAfterMs: 3000,
    expectedType: 'json',
    acceptAuthError: true,
  },
  {
    id: 'discovery',
    name: 'Discovery',
    description: 'Recent releases, trending films, and popular TV shows.',
    url: 'https://secondviewing.com/api/discover-sections?v=2',
    degradedAfterMs: 4500,
    expectedType: 'json',
    acceptAuthError: true,
  },
  {
    id: 'media',
    name: 'Images & Posters',
    description: 'Loading film posters, custom artwork, and member profile photos.',
    url: 'https://secondviewing.com/logo-icon.png',
    degradedAfterMs: 2000,
    expectedType: 'image',
  },
  {
    id: 'games',
    name: 'Daily Games',
    description: 'Daily movie games including Out of Focus and Plot in 5.',
    url: 'https://secondviewing.com/api/games/status/daily',
    degradedAfterMs: 2500,
    acceptAuthError: true,
  },
  {
    id: 'updates',
    name: 'Updates & Release Notes',
    description: 'Viewing release notes, new features, and fixes on updates.secondviewing.com.',
    url: 'https://updates.secondviewing.com/',
    degradedAfterMs: 3000,
    expectedType: 'html',
    mustContain: 'Second Viewing Updates',
  },
];

async function checkService(
  check: ServiceCheckConfig,
): Promise<{ state: ServiceState; latencyMs: number | null }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  const start = Date.now();

  try {
    const res = await fetch(check.url, {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent': 'SecondViewing-StatusCheck/2.0',
        Accept: check.expectedType === 'json' ? 'application/json' : '*/*',
      },
    });
    const latencyMs = Date.now() - start;

    // 5xx is always an outage
    if (res.status >= 500) {
      return { state: 'outage', latencyMs };
    }

    // Auth-protected routes returning 401/403 prove the service is alive and enforcing auth
    if (check.acceptAuthError && (res.status === 401 || res.status === 403)) {
      return {
        state: latencyMs > check.degradedAfterMs ? 'degraded' : 'operational',
        latencyMs,
      };
    }

    // Other 4xx responses indicate degraded/misconfigured route
    if (res.status < 200 || res.status >= 400) {
      return { state: 'degraded', latencyMs };
    }

    // Content-type and body sanity checks
    const contentType = res.headers.get('content-type') || '';
    if (check.expectedType === 'image' && !contentType.startsWith('image/')) {
      return { state: 'degraded', latencyMs };
    }
    if (check.expectedType === 'json' && !contentType.includes('json')) {
      return { state: 'degraded', latencyMs };
    }
    if (check.mustContain) {
      const text = await res.text();
      if (!text.includes(check.mustContain)) {
        return { state: 'degraded', latencyMs };
      }
    }

    return {
      state: latencyMs > check.degradedAfterMs ? 'degraded' : 'operational',
      latencyMs,
    };
  } catch {
    return { state: 'outage', latencyMs: null };
  } finally {
    clearTimeout(timer);
  }
}

function worstState(a: ServiceState, b: ServiceState): ServiceState {
  const rank: Record<ServiceState, number> = {
    unknown: -1,
    operational: 0,
    degraded: 1,
    outage: 2,
  };
  return rank[a] >= rank[b] ? a : b;
}

function formatDateTime(date: Date): string {
  return date.toLocaleString('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'UTC',
    timeZoneName: 'short',
  });
}

function calcUptime(history: ServiceState[]): string {
  const tracked = history.filter((s) => s !== 'unknown');
  if (tracked.length === 0) return '100.0%';
  const operational = tracked.filter((s) => s === 'operational').length;
  const degraded = tracked.filter((s) => s === 'degraded').length;
  const score = (operational + degraded * 0.5) / tracked.length;
  return `${(score * 100).toFixed(score === 1 ? 1 : 2)}%`;
}

async function sendAlertEmail(
  env: Env,
  subject: string,
  textBody: string,
): Promise<void> {
  const token = env.FASTMAIL_API_TOKEN;
  if (!token) return;

  const to = env.ALERT_EMAIL_TO || 'support@secondviewing.com';
  const preferredFrom = env.ALERT_EMAIL_FROM || 'status@secondviewing.com';

  try {
    const sessionRes = await fetch('https://api.fastmail.com/jmap/session', {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
      },
    });
    if (!sessionRes.ok) return;

    const session = (await sessionRes.json()) as {
      apiUrl: string;
      primaryAccounts?: Record<string, string>;
    };
    const apiUrl = session.apiUrl;
    const accountId = session.primaryAccounts?.['urn:ietf:params:jmap:mail'];
    if (!apiUrl || !accountId) return;

    const prepRes = await fetch(apiUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        using: [
          'urn:ietf:params:jmap:core',
          'urn:ietf:params:jmap:mail',
          'urn:ietf:params:jmap:submission',
        ],
        methodCalls: [
          ['Mailbox/get', { accountId, properties: ['id', 'role'] }, 'm1'],
          ['Identity/get', { accountId, properties: ['id', 'email', 'name'] }, 'i1'],
        ],
      }),
    });
    if (!prepRes.ok) return;

    const prepData = (await prepRes.json()) as {
      methodResponses?: Array<[string, { list?: Array<{ id: string; role?: string; email?: string; name?: string }> }, string]>;
    };
    const mailboxes = prepData.methodResponses?.find((r) => r[0] === 'Mailbox/get')?.[1]?.list || [];
    const identities = prepData.methodResponses?.find((r) => r[0] === 'Identity/get')?.[1]?.list || [];
    const draftsBox = mailboxes.find((m) => m.role === 'drafts') || mailboxes[0];
    const identity =
      identities.find((i) => i.email?.toLowerCase() === preferredFrom.toLowerCase()) ||
      identities[0];

    if (!draftsBox?.id || !identity?.id || !identity?.email) return;

    await fetch(apiUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        using: [
          'urn:ietf:params:jmap:core',
          'urn:ietf:params:jmap:mail',
          'urn:ietf:params:jmap:submission',
        ],
        methodCalls: [
          [
            'Email/set',
            {
              accountId,
              create: {
                alert: {
                  mailboxIds: { [draftsBox.id]: true },
                  from: [{ name: 'Second Viewing Status', email: identity.email }],
                  to: [{ email: to }],
                  subject,
                  bodyValues: {
                    body: { value: textBody, charset: 'utf-8' },
                  },
                  textBody: [{ partId: 'body', type: 'text/plain' }],
                },
              },
            },
            'e1',
          ],
          [
            'EmailSubmission/set',
            {
              accountId,
              create: {
                sub: {
                  identityId: identity.id,
                  emailId: '#alert',
                },
              },
            },
            's1',
          ],
        ],
      }),
    });
  } catch {
    // Never let an email notification failure interrupt status checks
  }
}

async function runChecks(env: Env): Promise<StatusSnapshot> {
  const now = new Date();
  const todayKey = now.toISOString().slice(0, 10);

  const prevRaw = await env.STATUS_KV.get(STATUS_KEY);
  const prev: StatusSnapshot | null = prevRaw ? JSON.parse(prevRaw) : null;
  const prevDay = prev?.updatedAtISO?.slice(0, 10);

  const incidentsRaw = await env.STATUS_KV.get(INCIDENTS_KEY);
  let incidents: StatusSnapshot['incidents'] = incidentsRaw ? JSON.parse(incidentsRaw) : [];

  const failuresRaw = await env.STATUS_KV.get(FAILURES_KEY);
  const failures: Record<string, number> = failuresRaw ? JSON.parse(failuresRaw) : {};
  let incidentsChanged = false;

  const services: ServiceRecord[] = await Promise.all(
    CHECKS.map(async (check) => {
      const { state, latencyMs } = await checkService(check);
      const prevService = prev?.services.find((s) => s.id === check.id);
      let history: ServiceState[] = prevService?.history?.slice(-HISTORY_DAYS) ?? [];

      if (history.length === 0) {
        history = Array.from({ length: HISTORY_DAYS }, () => 'unknown');
        history[history.length - 1] = state;
      } else if (prevDay === todayKey) {
        history[history.length - 1] = worstState(history[history.length - 1], state);
      } else {
        history.push(state);
        if (history.length > HISTORY_DAYS) {
          history = history.slice(-HISTORY_DAYS);
        }
      }

      // Hybrid auto-incident detection (never touches manual incidents)
      const autoPrefix = `auto-${check.id}-`;
      const openAutoIncident = incidents.find(
        (inc) => inc.id.startsWith(autoPrefix) && inc.status !== 'resolved',
      );

      if (state === 'outage') {
        failures[check.id] = (failures[check.id] ?? 0) + 1;
        if (failures[check.id] >= OUTAGE_THRESHOLD && !openAutoIncident) {
          const timestamp = formatDateTime(now);
          incidents.unshift({
            id: `${autoPrefix}${now.getTime()}`,
            title: `${check.name} Outage`,
            date: timestamp,
            status: 'investigating',
            summary: `We detected a temporary disruption affecting ${check.name}. Our systems are monitoring recovery automatically.`,
            affectedServices: [check.id],
          });
          incidentsChanged = true;
          await sendAlertEmail(
            env,
            `[Outage] ${check.name} — Second Viewing Status`,
            `An outage affecting ${check.name} was detected after ${OUTAGE_THRESHOLD} consecutive failed checks.\n\nTime: ${timestamp}\nStatus page: https://status.secondviewing.com`,
          );
        }
      } else {
        failures[check.id] = 0;
        if (openAutoIncident && state === 'operational') {
          openAutoIncident.status = 'resolved';
          openAutoIncident.summary = `Resolved: ${check.name} has recovered and is operating normally.`;
          incidentsChanged = true;
          await sendAlertEmail(
            env,
            `[Resolved] ${check.name} — Second Viewing Status`,
            `${check.name} has recovered and is operating normally again.\n\nTime: ${formatDateTime(now)}\nStatus page: https://status.secondviewing.com`,
          );
        }
      }

      return {
        id: check.id,
        name: check.name,
        description: check.description,
        state,
        latencyMs,
        uptimePercent: calcUptime(history),
        history,
      };
    }),
  );

  if (incidentsChanged) {
    incidents = incidents.slice(0, MAX_INCIDENTS);
    await env.STATUS_KV.put(INCIDENTS_KEY, JSON.stringify(incidents));
  }
  await env.STATUS_KV.put(FAILURES_KEY, JSON.stringify(failures));

  const snapshot: StatusSnapshot = {
    updatedAt: formatDateTime(now),
    updatedAtISO: now.toISOString(),
    services,
    incidents,
  };

  await env.STATUS_KV.put(STATUS_KEY, JSON.stringify(snapshot));
  return snapshot;
}

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Cache-Control': 'public, max-age=60',
  'Content-Type': 'application/json; charset=utf-8',
};

export default {
  async scheduled(_event: ScheduledEvent, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(runChecks(env));
  },

  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const url = new URL(request.url);
    if (url.pathname === '/status.json' || url.pathname === '/') {
      const cached = await env.STATUS_KV.get(STATUS_KEY);
      if (cached) {
        try {
          const parsed = JSON.parse(cached) as StatusSnapshot;
          const byId = new Map(CHECKS.map((c) => [c.id, c]));
          parsed.services = parsed.services.map((s) => {
            const cfg = byId.get(s.id);
            return cfg ? { ...s, name: cfg.name, description: cfg.description } : s;
          });
          return new Response(JSON.stringify(parsed), { status: 200, headers: CORS_HEADERS });
        } catch {
          return new Response(cached, { status: 200, headers: CORS_HEADERS });
        }
      }
      const snapshot = await runChecks(env);
      return new Response(JSON.stringify(snapshot), { status: 200, headers: CORS_HEADERS });
    }

    return new Response(JSON.stringify({ error: 'Not found' }), {
      status: 404,
      headers: CORS_HEADERS,
    });
  },
};
