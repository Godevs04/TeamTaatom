const DEFAULT_LOGO =
  'https://res.cloudinary.com/dcvdqhqzc/image/upload/v1756537440/bokj2vfio8cenbo6wfea.png';

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function logoUrl() {
  return process.env.LOGO_IMAGE || DEFAULT_LOGO;
}

function paragraph(text) {
  return `<p style="margin:0 0 16px;font-size:15px;line-height:1.7;color:#222222;">${text}</p>`;
}

function sectionHeading(text) {
  return `<p style="margin:22px 0 10px;font-size:14px;font-weight:700;color:#1f3a5f;">${escapeHtml(text)}</p>`;
}

function detailTable(rows) {
  const body = (rows || [])
    .map(
      ([label, value]) => `
        <tr>
          <td style="padding:10px 12px;border-bottom:1px solid #e6e6e6;width:38%;font-size:14px;color:#555555;vertical-align:top;font-family:Arial,Helvetica,sans-serif;">${escapeHtml(label)}</td>
          <td style="padding:10px 12px;border-bottom:1px solid #e6e6e6;font-size:14px;color:#111111;vertical-align:top;font-family:Arial,Helvetica,sans-serif;">${escapeHtml(value)}</td>
        </tr>`
    )
    .join('');

  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #e6e6e6;border-collapse:collapse;margin:4px 0 20px;">${body}</table>`;
}

function codePanel(code, note) {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:4px 0 20px;border:1px solid #d5dbe3;background:#f7f8fa;">
    <tr>
      <td align="center" style="padding:18px 16px;font-family:Arial,Helvetica,sans-serif;">
        <div style="font-size:12px;letter-spacing:0.08em;text-transform:uppercase;color:#555555;margin-bottom:8px;">Verification code</div>
        <div style="font-family:Consolas,Monaco,monospace;font-size:28px;letter-spacing:6px;color:#111111;font-weight:700;">${escapeHtml(code)}</div>
        <div style="font-size:13px;color:#555555;margin-top:8px;">${escapeHtml(note)}</div>
      </td>
    </tr>
  </table>`;
}

function bulletList(items) {
  const rows = (items || [])
    .map(
      (item) =>
        `<tr><td style="padding:0 0 8px;font-size:14px;line-height:1.6;color:#222222;font-family:Arial,Helvetica,sans-serif;">${escapeHtml(item)}</td></tr>`
    )
    .join('');
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 16px;">${rows}</table>`;
}

function actionLink(href, label) {
  if (!href) return '';
  return `<p style="margin:8px 0 20px;"><a href="${escapeHtml(href)}" style="display:inline-block;padding:10px 16px;background:#1f3a5f;color:#ffffff;text-decoration:none;font-family:Arial,Helvetica,sans-serif;font-size:14px;font-weight:700;">${escapeHtml(label)}</a></p>`;
}

function renderEmailLayout({ preheader, heading, bodyHtml, brand = 'Taatom' }) {
  const year = new Date().getFullYear();
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(heading)}</title>
</head>
<body style="margin:0;padding:0;background:#f3f3f3;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(preheader || heading)}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f3f3f3;">
    <tr>
      <td align="center" style="padding:24px 12px;">
        <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;background:#ffffff;border:1px solid #e2e2e2;">
          <tr>
            <td style="padding:18px 28px;border-bottom:3px solid #1f3a5f;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                <tr>
                  <td width="40" style="vertical-align:middle;">
                    <img src="${escapeHtml(logoUrl())}" alt="Taatom" width="40" height="40" style="display:block;width:40px;height:40px;border:0;" />
                  </td>
                  <td style="vertical-align:middle;padding-left:12px;font-family:Arial,Helvetica,sans-serif;font-size:18px;font-weight:700;color:#1f3a5f;">${escapeHtml(brand)}</td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:28px;font-family:Arial,Helvetica,sans-serif;color:#222222;">
              <h1 style="margin:0 0 18px;font-size:20px;line-height:1.4;font-weight:700;color:#1f3a5f;">${escapeHtml(heading)}</h1>
              ${bodyHtml}
            </td>
          </tr>
          <tr>
            <td style="padding:16px 28px 22px;border-top:1px solid #e6e6e6;font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:1.6;color:#666666;">
              This is an automated service message from Taatom. Please do not reply to this email.<br />
              For assistance, write to <a href="mailto:contact@taatom.com" style="color:#1f3a5f;text-decoration:none;">contact@taatom.com</a>.<br />
              &copy; ${year} Taatom. All rights reserved.
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

module.exports = {
  escapeHtml,
  paragraph,
  sectionHeading,
  detailTable,
  codePanel,
  bulletList,
  actionLink,
  renderEmailLayout,
};
