import { buildAlertEmail } from './email-template.mjs';
import { sendAlertEmail } from './send-alert-email.mjs';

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

const SAMPLE_SCENARIOS = {
  outage: {
    outages: [
      {
        id: 'discovery',
        name: 'Discovery',
        detail: 'Recent releases, trending films, and popular TV shows.',
      },
      {
        id: 'search',
        name: 'Film & Show Search',
        detail: 'Searching films, TV shows, people, and members.',
      },
      {
        id: 'diary',
        name: 'Diary, Ratings & Lists',
        detail: 'Logging watches, writing reviews, rating seasons, and managing lists.',
      },
    ],
    resolved: [],
  },
  resolved: {
    outages: [],
    resolved: [
      {
        id: 'discovery',
        name: 'Discovery',
        detail: 'Recovered and responding normally (214 ms).',
      },
      {
        id: 'search',
        name: 'Film & Show Search',
        detail: 'Recovered and responding normally (132 ms).',
      },
      {
        id: 'diary',
        name: 'Diary, Ratings & Lists',
        detail: 'Recovered and responding normally (128 ms).',
      },
    ],
  },
  update: {
    outages: [
      {
        id: 'games',
        name: 'Daily Games',
        detail: 'Daily movie games including Out of Focus and Plot in 5.',
      },
    ],
    resolved: [
      {
        id: 'accounts',
        name: 'Accounts & Sign-In',
        detail: 'Recovered and responding normally (301 ms).',
      },
      {
        id: 'discovery',
        name: 'Discovery',
        detail: 'Recovered and responding normally (229 ms).',
      },
    ],
  },
};

async function main() {
  const rawArg = (process.argv[2] || 'all').toLowerCase();
  const keys =
    rawArg === 'all'
      ? ['outage', 'resolved', 'update']
      : SAMPLE_SCENARIOS[rawArg]
        ? [rawArg]
        : null;

  if (!keys) {
    console.error(`Unknown scenario "${rawArg}". Use: outage, resolved, update, or all.`);
    process.exit(1);
  }

  const timestamp = formatDateTime(new Date());

  for (const key of keys) {
    const email = buildAlertEmail({
      ...SAMPLE_SCENARIOS[key],
      timestamp,
      isTest: true,
    });
    await sendAlertEmail({
      subject: email.subject,
      html: email.html,
      text: email.text,
      throwOnError: true,
    });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
