import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const STATUS_PATH = path.join(ROOT, 'public', 'status.json');
const FAILURES_PATH = path.join(ROOT, 'scripts', 'failure-counts.json');

const HISTORY_DAYS = 60;
const OUTAGE_THRESHOLD = 2; // 2 consecutive checks before opening an incident
const MAX_INCIDENTS = 20;

const CHECKS = [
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

async function readJson(filePath, fallback) {
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

async function checkService(check) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  const start = Date.now();

  try {
    const res = await fetch(check.url, {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent': 'SecondViewing-StatusCheck/3.0',
        Accept: check.expectedType === 'json' ? 'application/json' : '*/*',
      },
    });
    const latencyMs = Date.now() - start;

    if (res.status >= 500) {
      return { state: 'outage', latencyMs };
    }

    if (check.acceptAuthError && (res.status === 401 || res.status === 403)) {
      return {
        state: latencyMs > check.degradedAfterMs ? 'degraded' : 'operational',
        latencyMs,
      };
    }

    if (res.status < 200 || res.status >= 400) {
      return { state: 'degraded', latencyMs };
    }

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

function worstState(a, b) {
  const rank = { unknown: -1, operational: 0, degraded: 1, outage: 2 };
  return rank[a] >= rank[b] ? a : b;
}

function formatDateTime(date) {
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

function calcUptime(history) {
  const tracked = history.filter((s) => s !== 'unknown');
  if (tracked.length === 0) return '—';
  const operational = tracked.filter((s) => s === 'operational').length;
  const degraded = tracked.filter((s) => s === 'degraded').length;
  const score = (operational + degraded * 0.5) / tracked.length;
  return `${(score * 100).toFixed(score === 1 ? 1 : 2)}%`;
}

async function sendAlertEmail(subject, textBody) {
  const token = process.env.FASTMAIL_API_TOKEN;
  if (!token) return;

  const to = process.env.ALERT_EMAIL_TO || 'support@secondviewing.com';
  const preferredFrom = process.env.ALERT_EMAIL_FROM || 'status@secondviewing.com';

  try {
    const sessionRes = await fetch('https://api.fastmail.com/jmap/session', {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
      },
    });
    if (!sessionRes.ok) return;

    const session = await sessionRes.json();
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

    const prepData = await prepRes.json();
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

async function main() {
  const now = new Date();
  const todayKey = now.toISOString().slice(0, 10);

  const prev = await readJson(STATUS_PATH, null);
  const prevDay = prev?.updatedAtISO?.slice(0, 10);
  let incidents = Array.isArray(prev?.incidents) ? [...prev.incidents] : [];
  const failures = await readJson(FAILURES_PATH, {});

  const services = await Promise.all(
    CHECKS.map(async (check) => {
      const { state, latencyMs } = await checkService(check);
      const prevService = prev?.services?.find((s) => s.id === check.id);
      let history = Array.isArray(prevService?.history)
        ? prevService.history.slice(-HISTORY_DAYS)
        : [];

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
          await sendAlertEmail(
            `[Outage] ${check.name} — Second Viewing Status`,
            `An outage affecting ${check.name} was detected after ${OUTAGE_THRESHOLD} consecutive failed checks.\n\nTime: ${timestamp}\nStatus page: https://status.secondviewing.com`,
          );
        }
      } else {
        failures[check.id] = 0;
        if (openAutoIncident && state === 'operational') {
          openAutoIncident.status = 'resolved';
          openAutoIncident.summary = `Resolved: ${check.name} has recovered and is operating normally.`;
          await sendAlertEmail(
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

  incidents = incidents.slice(0, MAX_INCIDENTS);

  const snapshot = {
    updatedAt: formatDateTime(now),
    updatedAtISO: now.toISOString(),
    services,
    incidents,
  };

  await fs.mkdir(path.dirname(STATUS_PATH), { recursive: true });
  await fs.writeFile(STATUS_PATH, JSON.stringify(snapshot, null, 2) + '\n', 'utf8');
  await fs.writeFile(FAILURES_PATH, JSON.stringify(failures, null, 2) + '\n', 'utf8');
  console.log(`Updated status snapshot at ${snapshot.updatedAtISO}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
