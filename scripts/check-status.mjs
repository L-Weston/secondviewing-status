import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildAlertEmail } from './email-template.mjs';
import { sendAlertEmail } from './send-alert-email.mjs';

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

async function main() {
  const now = new Date();
  const todayKey = now.toISOString().slice(0, 10);
  const timestamp = formatDateTime(now);

  const prev = await readJson(STATUS_PATH, null);
  const prevDay = prev?.updatedAtISO?.slice(0, 10);
  let incidents = Array.isArray(prev?.incidents) ? [...prev.incidents] : [];
  const failures = await readJson(FAILURES_PATH, {});

  const openedOutages = [];
  const resolvedServices = [];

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
          incidents.unshift({
            id: `${autoPrefix}${now.getTime()}`,
            title: `${check.name} Outage`,
            date: timestamp,
            status: 'investigating',
            summary: `We detected a temporary disruption affecting ${check.name}. Our systems are monitoring recovery automatically.`,
            affectedServices: [check.id],
          });
          openedOutages.push({
            id: check.id,
            name: check.name,
            detail: check.description,
          });
        }
      } else {
        failures[check.id] = 0;
        if (openAutoIncident && state === 'operational') {
          openAutoIncident.status = 'resolved';
          openAutoIncident.summary = `Resolved: ${check.name} has recovered and is operating normally.`;
          resolvedServices.push({
            id: check.id,
            name: check.name,
            detail: latencyMs !== null
              ? `Recovered and responding normally (${latencyMs} ms).`
              : 'Recovered and operating normally.',
          });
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

  // Send a single combined alert email if any outages opened or resolved in this run.
  if (openedOutages.length > 0 || resolvedServices.length > 0) {
    const email = buildAlertEmail({
      outages: openedOutages,
      resolved: resolvedServices,
      timestamp,
      outageThreshold: OUTAGE_THRESHOLD,
    });
    await sendAlertEmail({
      subject: email.subject,
      html: email.html,
      text: email.text,
    });
  }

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
