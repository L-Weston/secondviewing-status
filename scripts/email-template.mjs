const STATUS_PAGE_URL = 'https://status.secondviewing.com';
const EMAIL_ASSET_BASE = `${STATUS_PAGE_URL}/email`;
const LOGO_URL = `${STATUS_PAGE_URL}/logo-icon.png`;

const FONT_STACK =
  "-apple-system,BlinkMacSystemFont,'SF Pro Text','SF Pro Display','Helvetica Neue',Helvetica,Arial,sans-serif";

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

const THEMES = {
  outage: {
    pillText: 'Outage',
    pillBg: '#FFF1F0',
    pillColor: '#C62828',
    dotColor: '#FF3B30',
    image: `${EMAIL_ASSET_BASE}/alert-outage.jpg`,
    imageAlt: 'Minimal ink doodle of a dog checking a film reel',
    badgeLabel: 'Down',
  },
  resolved: {
    pillText: 'Resolved',
    pillBg: '#EAF9EE',
    pillColor: '#1E7E34',
    dotColor: '#34C759',
    image: `${EMAIL_ASSET_BASE}/alert-resolved.jpg`,
    imageAlt: 'Minimal ink doodle of a smiling dog with a green checkmark',
    badgeLabel: 'Operational',
  },
  update: {
    pillText: 'Update',
    pillBg: '#FFF6E6',
    pillColor: '#B25E00',
    dotColor: '#FF9500',
    image: `${EMAIL_ASSET_BASE}/alert-update.jpg`,
    imageAlt: 'Minimal ink doodle of a dog with a film strip',
    badgeLabel: 'Update',
  },
};

function renderGroupedList(heading, items, variant) {
  if (!items || items.length === 0) return '';
  const isOutage = variant === 'outage';
  const dotColor = isOutage ? '#FF3B30' : '#34C759';
  const pillBg = isOutage ? '#FFF1F0' : '#EAF9EE';
  const pillColor = isOutage ? '#C62828' : '#1E7E34';
  const pillText = isOutage ? 'Down' : 'Operational';

  const rows = items
    .map((item, idx) => {
      const borderTop = idx === 0 ? '' : 'border-top:1px solid #EFEFF4;';
      const detailLine = item.detail
        ? `<div style="margin-top:2px;font-family:${FONT_STACK};font-size:13px;line-height:1.4;color:#6E6E73;">${escapeHtml(item.detail)}</div>`
        : '';

      return `
        <tr>
          <td style="${borderTop}padding:13px 16px;background-color:#FFFFFF;">
            <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%">
              <tr>
                <td valign="top" width="18" style="padding-top:6px;">
                  <span style="display:inline-block;width:8px;height:8px;border-radius:999px;background-color:${dotColor};font-size:0;line-height:0;">&nbsp;</span>
                </td>
                <td valign="middle" style="font-family:${FONT_STACK};font-size:14px;font-weight:600;color:#1D1D1F;line-height:1.35;">
                  ${escapeHtml(item.name)}
                  ${detailLine}
                </td>
                <td valign="middle" align="right" width="96" style="padding-left:12px;">
                  <span style="display:inline-block;background-color:${pillBg};color:${pillColor};border-radius:980px;padding:3px 10px;font-family:${FONT_STACK};font-size:12px;font-weight:600;white-space:nowrap;">${pillText}</span>
                </td>
              </tr>
            </table>
          </td>
        </tr>`;
    })
    .join('\n');

  return `
    <div style="margin-top:22px;">
      <div style="margin:0 0 8px 2px;font-family:${FONT_STACK};font-size:12px;font-weight:600;letter-spacing:0.01em;color:#6E6E73;">
        ${escapeHtml(heading)} &middot; ${items.length}
      </div>
      <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="border:1px solid #E8E8ED;border-radius:12px;border-collapse:separate;border-spacing:0;overflow:hidden;">
        ${rows}
      </table>
    </div>`;
}

/**
 * Build a combined, email-safe Apple-UI status alert email with a subtle playful spot doodle.
 *
 * @param {object} options
 * @param {Array<{id: string, name: string, detail?: string}>} options.outages
 * @param {Array<{id: string, name: string, detail?: string}>} options.resolved
 * @param {string} options.timestamp Formatted UTC timestamp string
 * @param {number} [options.outageThreshold=2]
 * @param {boolean} [options.isTest=false]
 * @param {Record<string, string>} [options.imageOverrides] Optional local/custom URLs for previews
 */
export function buildAlertEmail({
  outages = [],
  resolved = [],
  timestamp,
  outageThreshold = 2,
  isTest = false,
  imageOverrides = {},
}) {
  const hasOutages = outages.length > 0;
  const hasResolved = resolved.length > 0;
  const kind = hasOutages && hasResolved ? 'update' : hasOutages ? 'outage' : 'resolved';
  const theme = THEMES[kind];
  const spotImage = imageOverrides[kind] || theme.image;
  const logoImage = imageOverrides.logo || LOGO_URL;

  const testPrefix = isTest ? '[TEST] ' : '';
  let subject;
  let headline;
  let intro;
  let preheader;

  if (kind === 'outage') {
    if (outages.length === 1) {
      subject = `${testPrefix}[Outage] ${outages[0].name} — Second Viewing Status`;
      headline = `${outages[0].name} is down`;
      intro = `We noticed a hiccup after ${outageThreshold} consecutive failed checks. We’re keeping an eye on it automatically.`;
      preheader = `${outages[0].name} outage detected on Second Viewing.`;
    } else {
      subject = `${testPrefix}[Outage] ${outages.length} services affected — Second Viewing Status`;
      headline = `${outages.length} services are down`;
      intro = `These failed ${outageThreshold} consecutive checks during the same run, so we grouped them into one email.`;
      preheader = `${outages.length} Second Viewing services reported an outage.`;
    }
  } else if (kind === 'resolved') {
    if (resolved.length === 1) {
      subject = `${testPrefix}[Resolved] ${resolved[0].name} — Second Viewing Status`;
      headline = `${resolved[0].name} is back up`;
      intro = `Everything checked out green and is running smoothly again.`;
      preheader = `${resolved[0].name} has recovered on Second Viewing.`;
    } else {
      subject = `${testPrefix}[Resolved] ${resolved.length} services recovered — Second Viewing Status`;
      headline = `${resolved.length} services are back up`;
      intro = `All services below have recovered and are operating normally again.`;
      preheader = `${resolved.length} Second Viewing services have recovered.`;
    }
  } else {
    subject = `${testPrefix}[Update] ${outages.length} down, ${resolved.length} back up — Second Viewing Status`;
    headline = `Status update`;
    intro = `A few services changed state during the latest check. Here’s the summary in one place.`;
    preheader = `${outages.length} outage(s) and ${resolved.length} recovery update(s) on Second Viewing.`;
  }

  const testNote = isTest
    ? `<tr>
        <td style="padding:10px 28px;background-color:#F5F5F7;border-bottom:1px solid #E8E8ED;font-family:${FONT_STACK};font-size:12px;font-weight:500;color:#6E6E73;text-align:center;">
          Test preview &mdash; all systems are actually fine.
        </td>
      </tr>`
    : '';

  const outageSection = renderGroupedList('Affected services', outages, 'outage');
  const resolvedSection = renderGroupedList('Recovered services', resolved, 'resolved');

  const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1" />
    <meta name="x-apple-disable-message-reformatting" />
    <meta name="color-scheme" content="light" />
    <meta name="supported-color-schemes" content="light" />
    <title>${escapeHtml(subject)}</title>
  </head>
  <body style="margin:0;padding:0;background-color:#F5F5F7;color:#1D1D1F;-webkit-font-smoothing:antialiased;">
    <!-- Preheader -->
    <div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all;">
      ${escapeHtml(preheader)}&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;
    </div>

    <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="background-color:#F5F5F7;">
      <tr>
        <td align="center" style="padding:36px 16px 40px 16px;">

          <!-- Top brand bar -->
          <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="max-width:540px;margin-bottom:14px;">
            <tr>
              <td align="left" valign="middle">
                <table role="presentation" cellpadding="0" cellspacing="0" border="0">
                  <tr>
                    <td valign="middle" style="padding-right:8px;">
                      <img src="${escapeHtml(logoImage)}" alt="Second Viewing" width="20" height="20" style="display:block;width:20px;height:20px;border:0;border-radius:5px;" />
                    </td>
                    <td valign="middle" style="font-family:${FONT_STACK};font-size:14px;font-weight:600;letter-spacing:-0.01em;color:#1D1D1F;">
                      Second Viewing <span style="font-weight:400;color:#6E6E73;">Status</span>
                    </td>
                  </tr>
                </table>
              </td>
              <td align="right" valign="middle" style="font-family:${FONT_STACK};font-size:12px;color:#86868B;white-space:nowrap;">
                ${escapeHtml(timestamp)}
              </td>
            </tr>
          </table>

          <!-- Main card -->
          <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="max-width:540px;border-collapse:separate;border-spacing:0;">
            <tr>
              <td style="background-color:#FFFFFF;border:1px solid #E8E8ED;border-radius:18px;overflow:hidden;">
                <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%">
                  ${testNote}

                  <tr>
                    <td style="padding:28px 28px 26px 28px;">
                      <!-- Header: text + subtle spot doodle -->
                      <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%">
                        <tr>
                          <td valign="top" style="padding-right:16px;">
                            <span style="display:inline-block;background-color:${theme.pillBg};color:${theme.pillColor};border-radius:980px;padding:4px 10px;font-family:${FONT_STACK};font-size:12px;font-weight:600;letter-spacing:0.01em;">
                              <span style="display:inline-block;width:7px;height:7px;border-radius:999px;background-color:${theme.dotColor};margin-right:5px;vertical-align:middle;"></span>
                              ${escapeHtml(theme.pillText)}
                            </span>

                            <h1 style="margin:14px 0 8px 0;font-family:${FONT_STACK};font-size:24px;line-height:1.2;font-weight:600;letter-spacing:-0.025em;color:#1D1D1F;">
                              ${escapeHtml(headline)}
                            </h1>

                            <p style="margin:0;font-family:${FONT_STACK};font-size:15px;line-height:1.5;color:#6E6E73;">
                              ${escapeHtml(intro)}
                            </p>
                          </td>
                          <td valign="top" align="right" width="84" style="padding-top:2px;">
                            <img
                              src="${escapeHtml(spotImage)}"
                              alt="${escapeHtml(theme.imageAlt)}"
                              width="78"
                              height="78"
                              style="display:block;width:78px;height:78px;border:0;border-radius:14px;outline:none;text-decoration:none;"
                            />
                          </td>
                        </tr>
                      </table>

                      <!-- Service lists -->
                      ${outageSection}
                      ${resolvedSection}

                      <!-- Action button -->
                      <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin-top:24px;">
                        <tr>
                          <td style="border-radius:980px;background-color:#0071E3;">
                            <a
                              href="${STATUS_PAGE_URL}"
                              target="_blank"
                              style="display:inline-block;padding:11px 22px;font-family:${FONT_STACK};font-size:14px;font-weight:500;letter-spacing:-0.01em;color:#FFFFFF;text-decoration:none;"
                            >
                              View live status
                            </a>
                          </td>
                        </tr>
                      </table>

                      <!-- Details divider -->
                      <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin-top:24px;border-top:1px solid #EFEFF4;">
                        <tr>
                          <td style="padding-top:14px;font-family:${FONT_STACK};font-size:12px;line-height:1.55;color:#86868B;">
                            Checked at ${escapeHtml(timestamp)} &middot; <a href="${STATUS_PAGE_URL}" style="color:#0071E3;text-decoration:none;">status.secondviewing.com</a>
                          </td>
                        </tr>
                      </table>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
          </table>

          <!-- Footer -->
          <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="max-width:540px;margin-top:16px;">
            <tr>
              <td align="center" style="font-family:${FONT_STACK};font-size:12px;line-height:1.5;color:#86868B;">
                Automated alert from Second Viewing Status. Multiple changes in the same check are grouped into one message.
              </td>
            </tr>
          </table>

        </td>
      </tr>
    </table>
  </body>
</html>`;

  const lines = [
    isTest ? '[TEST PREVIEW — all systems are actually fine]' : null,
    `Second Viewing Status — ${theme.pillText}`,
    headline,
    '',
    intro,
  ].filter((line) => line !== null);

  if (hasOutages) {
    lines.push('', `AFFECTED SERVICES (${outages.length}):`);
    for (const item of outages) {
      lines.push(`- [Down] ${item.name}${item.detail ? ` — ${item.detail}` : ''}`);
    }
  }

  if (hasResolved) {
    lines.push('', `RECOVERED SERVICES (${resolved.length}):`);
    for (const item of resolved) {
      lines.push(`- [Operational] ${item.name}${item.detail ? ` — ${item.detail}` : ''}`);
    }
  }

  lines.push('', `Checked at: ${timestamp}`, `Status page: ${STATUS_PAGE_URL}`);

  return {
    kind,
    subject,
    html,
    text: lines.join('\n'),
  };
}
