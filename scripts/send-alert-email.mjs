/**
 * Send a multipart (HTML + plain text) email through Fastmail JMAP.
 *
 * Uses `onSuccessUpdateEmail` to move the message out of Drafts into Sent
 * (and clear `$draft`) so Fastmail does not leave a duplicate Draft copy.
 */
export async function sendAlertEmail({ subject, html, text, throwOnError = false }) {
  const token = process.env.FASTMAIL_API_TOKEN;
  if (!token) {
    const msg = 'FASTMAIL_API_TOKEN is not set; skipping alert email.';
    if (throwOnError) throw new Error(msg);
    console.log(msg);
    return { sent: false, reason: 'missing_token' };
  }

  const to = process.env.ALERT_EMAIL_TO || 'support@secondviewing.com';
  const preferredFrom = process.env.ALERT_EMAIL_FROM || 'status@secondviewing.com';

  try {
    const sessionRes = await fetch('https://api.fastmail.com/jmap/session', {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
      },
    });
    if (!sessionRes.ok) {
      throw new Error(`Fastmail session request failed (${sessionRes.status})`);
    }

    const session = await sessionRes.json();
    const apiUrl = session.apiUrl;
    const accountId = session.primaryAccounts?.['urn:ietf:params:jmap:mail'];
    if (!apiUrl || !accountId) {
      throw new Error('Fastmail JMAP session missing apiUrl or mail accountId');
    }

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
    if (!prepRes.ok) {
      throw new Error(`Fastmail JMAP prep request failed (${prepRes.status})`);
    }

    const prepData = await prepRes.json();
    const mailboxes = prepData.methodResponses?.find((r) => r[0] === 'Mailbox/get')?.[1]?.list || [];
    const identities = prepData.methodResponses?.find((r) => r[0] === 'Identity/get')?.[1]?.list || [];
    const draftsBox = mailboxes.find((m) => m.role === 'drafts') || mailboxes[0];
    const sentBox = mailboxes.find((m) => m.role === 'sent');
    const identity =
      identities.find((i) => i.email?.toLowerCase() === preferredFrom.toLowerCase()) ||
      identities[0];

    if (!draftsBox?.id || !identity?.id || !identity?.email) {
      throw new Error('Fastmail account missing drafts mailbox or sender identity');
    }

    const submissionExtra = sentBox?.id
      ? {
          onSuccessUpdateEmail: {
            '#sub': {
              [`mailboxIds/${draftsBox.id}`]: null,
              [`mailboxIds/${sentBox.id}`]: true,
              'keywords/$draft': null,
              'keywords/$seen': true,
            },
          },
        }
      : { onSuccessDestroyEmail: ['#sub'] };

    const sendRes = await fetch(apiUrl, {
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
                  keywords: { $draft: true },
                  from: [{ name: 'Second Viewing Status', email: identity.email }],
                  to: [{ email: to }],
                  subject,
                  bodyValues: {
                    textBody: { value: text, charset: 'utf-8' },
                    htmlBody: { value: html, charset: 'utf-8' },
                  },
                  textBody: [{ partId: 'textBody', type: 'text/plain' }],
                  htmlBody: [{ partId: 'htmlBody', type: 'text/html' }],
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
              ...submissionExtra,
            },
            's1',
          ],
        ],
      }),
    });

    if (!sendRes.ok) {
      throw new Error(`Fastmail JMAP send request failed (${sendRes.status})`);
    }

    const sendData = await sendRes.json();
    const emailResp = sendData.methodResponses?.find((r) => r[2] === 'e1');
    const subResp = sendData.methodResponses?.find((r) => r[2] === 's1');

    if (emailResp?.[0] === 'error' || emailResp?.[1]?.notCreated?.alert) {
      throw new Error(`Email/set failed: ${JSON.stringify(emailResp?.[1])}`);
    }
    if (subResp?.[0] === 'error' || subResp?.[1]?.notCreated?.sub) {
      throw new Error(`EmailSubmission/set failed: ${JSON.stringify(subResp?.[1])}`);
    }

    console.log(`Sent alert email "${subject}" to ${to}`);
    return { sent: true, to, from: identity.email, subject };
  } catch (err) {
    console.error('Failed to send alert email:', err?.message || err);
    if (throwOnError) throw err;
    return { sent: false, reason: err?.message || 'unknown_error' };
  }
}
