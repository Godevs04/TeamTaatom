const { sendEmail } = require('./brevoService');
const { categoryTheme, categoryLabel } = require('./brandCampaignHelpers');
const logger = require('./logger');

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function bodyToHtml(body, muted) {
  return escapeHtml(body)
    .split(/\n+/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map(
      (p) =>
        `<p style="margin:0 0 14px;font-size:15px;line-height:1.7;color:${muted};">${p}</p>`
    )
    .join('');
}

function headlineStyle(theme) {
  if (theme.headlineFont === 'serif') {
    return `font-family:Georgia,'Iowan Old Style','Palatino Linotype',Palatino,serif;font-weight:400;letter-spacing:-0.02em;`;
  }
  return `font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;font-weight:600;letter-spacing:-0.03em;`;
}

function logoRow(theme, light = false) {
  const color = light ? theme.ink : theme.accent;
  return `<span style="font-size:12px;font-weight:700;letter-spacing:0.18em;text-transform:uppercase;color:${color};">Taatom</span>`;
}

function ctaBlock(campaign, theme) {
  if (!campaign.ctaLabel || !campaign.ctaUrl) return '';
  return `<a href="${escapeHtml(campaign.ctaUrl)}" style="display:inline-block;margin-top:8px;padding:13px 26px;background:${theme.ctaBg};color:${theme.ctaText};text-decoration:none;font-size:14px;font-weight:600;letter-spacing:0.02em;border-radius:2px;">${escapeHtml(campaign.ctaLabel)}</a>`;
}

function avatarSignoff(campaign, theme) {
  if (campaign.avatarImageUrl) {
    return `<table role="presentation" cellspacing="0" cellpadding="0" style="margin:28px 0 4px;"><tr>
      <td style="padding-right:12px;vertical-align:middle;">
        <img src="${escapeHtml(campaign.avatarImageUrl)}" alt="" width="44" height="44" style="display:block;width:44px;height:44px;border-radius:50%;object-fit:cover;border:0;" />
      </td>
      <td style="vertical-align:middle;font-size:13px;line-height:1.45;color:${theme.muted};">
        Warm regards,<br/><strong style="color:${theme.ink};">The Taatom team</strong>
      </td>
    </tr></table>`;
  }
  return `<p style="margin:24px 0 0;font-size:13px;color:${theme.muted};">— The Taatom team</p>`;
}

function heroInset(campaign, theme, radius = 4) {
  if (!campaign.heroImageUrl) return '';
  return `<tr><td style="padding:0 32px 8px;">
    <img src="${escapeHtml(campaign.heroImageUrl)}" alt="" width="496" style="display:block;width:100%;max-width:496px;height:auto;border:0;border-radius:${radius}px;" />
  </td></tr>`;
}

function heroFull(campaign) {
  if (!campaign.heroImageUrl) return '';
  return `<tr><td style="padding:0;line-height:0;font-size:0;">
    <img src="${escapeHtml(campaign.heroImageUrl)}" alt="" width="560" style="display:block;width:100%;max-width:560px;height:auto;border:0;" />
  </td></tr>`;
}

/** Letter: cream card on dark shell, gold rule — birthdays / personal notes */
function layoutLetter(campaign, userName, theme) {
  const greeting = userName ? `Dear ${escapeHtml(userName)},` : 'Hello,';
  return `
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:${theme.shell};padding:40px 16px;">
    <tr><td align="center">
      <table role="presentation" width="520" cellspacing="0" cellpadding="0" style="max-width:520px;width:100%;background:${theme.paper};">
        <tr><td style="padding:36px 36px 0;">
          ${logoRow(theme)}
          <div style="margin:18px 0 0;height:1px;background:${theme.rule};width:48px;"></div>
        </td></tr>
        ${heroInset(campaign, theme, 2)}
        <tr><td style="padding:28px 36px 40px;">
          <p style="margin:0 0 8px;font-size:11px;font-weight:600;letter-spacing:0.14em;text-transform:uppercase;color:${theme.accent};">${escapeHtml(theme.label)}</p>
          <h1 style="margin:0 0 22px;font-size:30px;line-height:1.2;color:${theme.ink};${headlineStyle(theme)}">${escapeHtml(campaign.headline)}</h1>
          <p style="margin:0 0 18px;font-size:15px;line-height:1.7;color:${theme.muted};font-style:italic;">${greeting}</p>
          ${bodyToHtml(campaign.body, theme.muted)}
          ${avatarSignoff(campaign, theme)}
          <div style="margin-top:28px;">${ctaBlock(campaign, theme)}</div>
        </td></tr>
        <tr><td style="padding:16px 36px 28px;border-top:1px solid ${theme.rule}55;">
          <p style="margin:0;font-size:11px;line-height:1.5;color:${theme.muted};">Sent with care from Taatom · Manage email in Settings → Notifications</p>
        </td></tr>
      </table>
    </td></tr>
  </table>`;
}

/** Editorial: left accent bar, warm paper — celebrations */
function layoutEditorial(campaign, userName, theme) {
  const greeting = userName ? `Hi ${escapeHtml(userName)},` : 'Hello,';
  return `
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:${theme.shell};padding:36px 16px;">
    <tr><td align="center">
      <table role="presentation" width="560" cellspacing="0" cellpadding="0" style="max-width:560px;width:100%;background:${theme.paper};border-left:4px solid ${theme.rule};">
        <tr><td style="padding:28px 32px 12px;">
          <table role="presentation" width="100%"><tr>
            <td>${logoRow(theme)}</td>
            <td align="right" style="font-size:11px;letter-spacing:0.12em;text-transform:uppercase;color:${theme.muted};">${escapeHtml(theme.label)}</td>
          </tr></table>
        </td></tr>
        ${heroInset(campaign, theme, 0)}
        <tr><td style="padding:24px 32px 36px;">
          <h1 style="margin:0 0 16px;font-size:28px;line-height:1.22;color:${theme.ink};${headlineStyle(theme)}">${escapeHtml(campaign.headline)}</h1>
          <p style="margin:0 0 16px;font-size:15px;color:${theme.muted};">${greeting}</p>
          ${bodyToHtml(campaign.body, theme.muted)}
          ${avatarSignoff(campaign, theme)}
          <div style="margin-top:24px;">${ctaBlock(campaign, theme)}</div>
        </td></tr>
      </table>
    </td></tr>
  </table>`;
}

/** Product: Mongo-style green accent header — brand marketing */
function layoutProduct(campaign, userName, theme) {
  const greeting = userName ? `Hi ${escapeHtml(userName)},` : 'Hello,';
  return `
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:${theme.shell};padding:36px 16px;">
    <tr><td align="center">
      <table role="presentation" width="560" cellspacing="0" cellpadding="0" style="max-width:560px;width:100%;background:${theme.paper};">
        <tr><td style="padding:20px 28px;background:${theme.ink};">
          <span style="font-size:13px;font-weight:700;letter-spacing:0.04em;color:#FFFFFF;">Taatom</span>
          <span style="margin-left:12px;font-size:11px;color:#A8B5BC;letter-spacing:0.06em;">${escapeHtml(theme.label)}</span>
        </td></tr>
        <tr><td style="height:3px;background:${theme.accent};font-size:0;line-height:0;">&nbsp;</td></tr>
        ${heroFull(campaign)}
        <tr><td style="padding:32px 28px 36px;">
          <h1 style="margin:0 0 14px;font-size:26px;line-height:1.25;color:${theme.ink};${headlineStyle(theme)}">${escapeHtml(campaign.headline)}</h1>
          <p style="margin:0 0 16px;font-size:15px;color:${theme.muted};">${greeting}</p>
          ${bodyToHtml(campaign.body, theme.muted)}
          ${avatarSignoff(campaign, theme)}
          <div style="margin-top:26px;">${ctaBlock(campaign, theme)}</div>
        </td></tr>
        <tr><td style="padding:18px 28px;background:${theme.shell};">
          <p style="margin:0;font-size:11px;color:${theme.muted};">You’re receiving this as a Taatom member. Preferences: Settings → Notifications</p>
        </td></tr>
      </table>
    </td></tr>
  </table>`;
}

/** Noir: dark canvas, gold hairline — new year */
function layoutNoir(campaign, userName, theme) {
  const greeting = userName ? `${escapeHtml(userName)},` : '';
  return `
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:${theme.shell};padding:48px 16px;">
    <tr><td align="center">
      <table role="presentation" width="520" cellspacing="0" cellpadding="0" style="max-width:520px;width:100%;background:${theme.paper};border:1px solid #2A2622;">
        <tr><td style="padding:32px 32px 0;" align="center">
          ${logoRow(theme, true)}
          <div style="margin:20px auto 0;height:1px;width:64px;background:${theme.rule};"></div>
        </td></tr>
        ${
          campaign.heroImageUrl
            ? `<tr><td style="padding:28px 32px 0;">
                <img src="${escapeHtml(campaign.heroImageUrl)}" alt="" width="456" style="display:block;width:100%;max-width:456px;height:auto;border:0;border-radius:2px;opacity:0.95;" />
              </td></tr>`
            : ''
        }
        <tr><td style="padding:28px 32px 40px;" align="center">
          <p style="margin:0 0 10px;font-size:11px;letter-spacing:0.2em;text-transform:uppercase;color:${theme.accent};">${escapeHtml(theme.label)}</p>
          <h1 style="margin:0 0 18px;font-size:32px;line-height:1.2;color:${theme.ink};${headlineStyle(theme)}">${escapeHtml(campaign.headline)}</h1>
          ${greeting ? `<p style="margin:0 0 14px;font-size:14px;color:${theme.muted};">${greeting}</p>` : ''}
          <div style="text-align:left;max-width:420px;margin:0 auto;">${bodyToHtml(campaign.body, theme.muted)}</div>
          ${avatarSignoff(campaign, { ...theme, ink: theme.ink, muted: theme.muted })}
          <div style="margin-top:28px;">${ctaBlock(campaign, theme)}</div>
        </td></tr>
      </table>
    </td></tr>
  </table>`;
}

/** Signal: clean SaaS with teal underline — milestones */
function layoutSignal(campaign, userName, theme) {
  const greeting = userName ? `Hi ${escapeHtml(userName)},` : 'Hello,';
  return `
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:${theme.shell};padding:36px 16px;">
    <tr><td align="center">
      <table role="presentation" width="560" cellspacing="0" cellpadding="0" style="max-width:560px;width:100%;background:${theme.paper};">
        <tr><td style="padding:28px 32px 8px;">
          ${logoRow(theme)}
          <p style="margin:14px 0 0;font-size:12px;font-weight:600;color:${theme.accent};">${escapeHtml(theme.label)}</p>
          <div style="margin:10px 0 0;height:2px;width:40px;background:${theme.rule};"></div>
        </td></tr>
        ${heroInset(campaign, theme, 6)}
        <tr><td style="padding:20px 32px 36px;">
          <h1 style="margin:0 0 14px;font-size:26px;line-height:1.25;color:${theme.ink};${headlineStyle(theme)}">${escapeHtml(campaign.headline)}</h1>
          <p style="margin:0 0 14px;font-size:15px;color:${theme.muted};">${greeting}</p>
          ${bodyToHtml(campaign.body, theme.muted)}
          ${avatarSignoff(campaign, theme)}
          <div style="margin-top:24px;">${ctaBlock(campaign, theme)}</div>
        </td></tr>
        <tr><td style="padding:16px 32px;border-top:1px solid #E2E8F0;">
          <p style="margin:0;font-size:11px;color:${theme.muted};">Taatom account notice · Settings → Notifications</p>
        </td></tr>
      </table>
    </td></tr>
  </table>`;
}

/** Minimal: sparse announcement */
function layoutMinimal(campaign, userName, theme) {
  const greeting = userName ? `Hi ${escapeHtml(userName)},` : 'Hello,';
  return `
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:${theme.shell};padding:40px 16px;">
    <tr><td align="center">
      <table role="presentation" width="520" cellspacing="0" cellpadding="0" style="max-width:520px;width:100%;background:${theme.paper};">
        <tr><td style="padding:32px 32px 8px;">${logoRow(theme)}</td></tr>
        ${heroInset(campaign, theme, 0)}
        <tr><td style="padding:20px 32px 36px;">
          <h1 style="margin:0 0 16px;font-size:24px;line-height:1.3;color:${theme.ink};${headlineStyle(theme)}">${escapeHtml(campaign.headline)}</h1>
          <p style="margin:0 0 14px;font-size:15px;color:${theme.muted};">${greeting}</p>
          ${bodyToHtml(campaign.body, theme.muted)}
          ${avatarSignoff(campaign, theme)}
          <div style="margin-top:24px;">${ctaBlock(campaign, theme)}</div>
        </td></tr>
      </table>
    </td></tr>
  </table>`;
}

/**
 * Category-specific professional HTML (email-client safe tables).
 */
function buildBrandCampaignHtml(campaign, userName = '') {
  const theme = categoryTheme(campaign.category);
  const layout = theme.layout || 'minimal';
  let inner;
  switch (layout) {
    case 'letter':
      inner = layoutLetter(campaign, userName, theme);
      break;
    case 'editorial':
      inner = layoutEditorial(campaign, userName, theme);
      break;
    case 'product':
      inner = layoutProduct(campaign, userName, theme);
      break;
    case 'noir':
      inner = layoutNoir(campaign, userName, theme);
      break;
    case 'signal':
      inner = layoutSignal(campaign, userName, theme);
      break;
    default:
      inner = layoutMinimal(campaign, userName, theme);
  }

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(campaign.emailSubject || campaign.headline)}</title>
</head>
<body style="margin:0;padding:0;background:${theme.shell};font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;">
${inner}
</body>
</html>`;
}

function buildPlainText(campaign, userName = '') {
  const lines = [
    userName ? `Hi ${userName},` : 'Hello,',
    '',
    campaign.headline,
    '',
    campaign.body,
    '',
    campaign.ctaLabel && campaign.ctaUrl ? `${campaign.ctaLabel}: ${campaign.ctaUrl}` : '',
    '',
    '— The Taatom team',
  ].filter((l, i, arr) => !(l === '' && arr[i - 1] === ''));
  return lines.join('\n');
}

async function sendBrandCampaignEmail(userEmail, userName, campaign) {
  const subject =
    (campaign.emailSubject && String(campaign.emailSubject).trim()) ||
    campaign.headline ||
    campaign.title ||
    'A note from Taatom';
  const html = buildBrandCampaignHtml(campaign, userName);
  const text = buildPlainText(campaign, userName);
  return sendEmail(userEmail, subject, html, text, 'Taatom');
}

async function sendBrandCampaignBulk(users, campaign, { concurrency = 20 } = {}) {
  let sent = 0;
  let failed = 0;
  const list = Array.isArray(users) ? users : [];
  let index = 0;

  async function worker() {
    while (index < list.length) {
      const i = index++;
      const user = list[i];
      const email = user?.email;
      if (!email) {
        failed += 1;
        continue;
      }
      const allowEmail = user?.settings?.notifications?.emailNotifications !== false;
      if (!allowEmail) {
        continue;
      }
      try {
        await sendBrandCampaignEmail(email, user.fullName || user.username || '', campaign);
        sent += 1;
      } catch (err) {
        failed += 1;
        logger.warn('[brandCampaign] email failed:', email, err?.message || err);
      }
    }
  }

  const workers = Array.from({ length: Math.min(concurrency, Math.max(1, list.length)) }, () =>
    worker()
  );
  await Promise.all(workers);
  return { sent, failed, queued: list.length };
}

module.exports = {
  buildBrandCampaignHtml,
  buildPlainText,
  sendBrandCampaignEmail,
  sendBrandCampaignBulk,
  categoryLabel,
};
