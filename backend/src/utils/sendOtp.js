const logger = require('./logger');
const { sendEmail } = require('./brevoService');
const {
  escapeHtml,
  paragraph,
  sectionHeading,
  detailTable,
  codePanel,
  bulletList,
  actionLink,
  renderEmailLayout,
} = require('./emailTemplate');

function displayName(fullName) {
  const name = String(fullName || '').trim();
  return name || 'Customer';
}

function formatWhen(date = new Date()) {
  return date.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
    timeZoneName: 'short',
  });
}

const sendOTPEmail = async (email, resetLink, fullName) => {
  try {
    const name = displayName(fullName);
    const subject = 'Taatom account verification code';
    const bodyHtml = [
      paragraph(`Dear ${escapeHtml(name)},`),
      paragraph(
        'Use the verification code below to complete your Taatom account registration.'
      ),
      codePanel(resetLink, 'This code expires in 10 minutes.'),
      sectionHeading('Security notice'),
      bulletList([
        'Do not share this code with anyone.',
        'Taatom will never ask for this code by phone, email, or chat.',
        'If you did not request this code, you may ignore this email.',
      ]),
      paragraph('Yours sincerely,<br />Team Taatom'),
    ].join('');

    const html = renderEmailLayout({
      preheader: 'Your Taatom verification code is inside this email.',
      heading: 'Account verification',
      bodyHtml,
    });

    const text = [
      `Dear ${name},`,
      '',
      'Use the verification code below to complete your Taatom account registration.',
      '',
      `Verification code: ${resetLink}`,
      'This code expires in 10 minutes.',
      '',
      'Do not share this code with anyone. Taatom will never ask for this code by phone, email, or chat.',
      'If you did not request this code, you may ignore this email.',
      '',
      'Yours sincerely,',
      'Team Taatom',
    ].join('\n');

    const info = await sendEmail(email, subject, html, text, 'Taatom App');
    logger.info('OTP email sent successfully:', info.messageId);
    return { success: true, messageId: info.messageId };
  } catch (error) {
    logger.error('Error sending OTP email:', error);
    throw new Error('Failed to send OTP email');
  }
};

const sendWelcomeEmail = async (email, fullName) => {
  try {
    const name = displayName(fullName);
    const subject = 'Welcome to Taatom';
    const bodyHtml = [
      paragraph(`Dear ${escapeHtml(name)},`),
      paragraph(
        'Your Taatom account has been verified. You may now sign in and use the app and website.'
      ),
      sectionHeading('You can now'),
      bulletList([
        'Share photos with a location and caption.',
        'Explore posts from other users.',
        'Follow people and use Connect.',
        'View the places you have posted on your map.',
      ]),
      paragraph(
        'If you need help getting started, write to contact@taatom.com.'
      ),
      paragraph('Yours sincerely,<br />Team Taatom'),
    ].join('');

    const html = renderEmailLayout({
      preheader: 'Your Taatom account is verified.',
      heading: 'Account verified',
      bodyHtml,
    });

    const text = [
      `Dear ${name},`,
      '',
      'Your Taatom account has been verified. You may now sign in and use the app and website.',
      '',
      'You can share photos, explore posts, follow people, use Connect, and view posted places on your map.',
      '',
      'If you need help getting started, write to contact@taatom.com.',
      '',
      'Yours sincerely,',
      'Team Taatom',
    ].join('\n');

    const info = await sendEmail(email, subject, html, text, 'Taatom App');
    logger.info('Welcome email sent successfully:', info.messageId);
    return { success: true, messageId: info.messageId };
  } catch (error) {
    logger.error('Error sending welcome email:', error);
    return { success: false, error: error.message };
  }
};

const sendForgotPasswordMail = async (email, token, fullName) => {
  try {
    const name = displayName(fullName);
    const subject = 'Taatom password reset code';
    const bodyHtml = [
      paragraph(`Dear ${escapeHtml(name)},`),
      paragraph(
        'We received a request to reset the password for your Taatom account. Use the code below to complete the reset.'
      ),
      codePanel(token, 'This code expires in 30 minutes.'),
      sectionHeading('How to use this code'),
      bulletList([
        'Open the Taatom app or website.',
        'Go to Reset Password.',
        'Enter your email address and this code.',
        'Set a new password.',
      ]),
      sectionHeading('Security notice'),
      bulletList([
        'Do not share this code with anyone.',
        'Taatom will never ask for this code by phone, email, or chat.',
        'If you did not request a password reset, ignore this email and write to contact@taatom.com.',
      ]),
      paragraph('Yours sincerely,<br />Team Taatom'),
    ].join('');

    const html = renderEmailLayout({
      preheader: 'Your Taatom password reset code is inside this email.',
      heading: 'Password reset request',
      bodyHtml,
    });

    const text = [
      `Dear ${name},`,
      '',
      'We received a request to reset the password for your Taatom account. Use the code below to complete the reset.',
      '',
      `Password reset code: ${token}`,
      'This code expires in 30 minutes.',
      '',
      'Open Taatom, go to Reset Password, enter your email and this code, then set a new password.',
      '',
      'Do not share this code with anyone. If you did not request a password reset, ignore this email and write to contact@taatom.com.',
      '',
      'Yours sincerely,',
      'Team Taatom',
    ].join('\n');

    const info = await sendEmail(email, subject, html, text, 'Taatom App');
    logger.info('Password reset email sent successfully:', info.messageId);
    return { success: true, messageId: info.messageId };
  } catch (error) {
    logger.error('Error sending password reset email:', error);
    return { success: false, error: error.message };
  }
};

const sendPasswordResetConfirmationEmail = async (email, fullName) => {
  try {
    const name = displayName(fullName);
    const subject = 'Your Taatom password has been changed';
    const bodyHtml = [
      paragraph(`Dear ${escapeHtml(name)},`),
      paragraph(
        'The password for your Taatom account was changed successfully. You may sign in with the new password.'
      ),
      paragraph(
        'If you did not make this change, write to contact@taatom.com immediately so the account can be secured.'
      ),
      paragraph('Yours sincerely,<br />Team Taatom'),
    ].join('');

    const html = renderEmailLayout({
      preheader: 'The password for your Taatom account was changed.',
      heading: 'Password changed',
      bodyHtml,
    });

    const text = [
      `Dear ${name},`,
      '',
      'The password for your Taatom account was changed successfully. You may sign in with the new password.',
      '',
      'If you did not make this change, write to contact@taatom.com immediately so the account can be secured.',
      '',
      'Yours sincerely,',
      'Team Taatom',
    ].join('\n');

    const info = await sendEmail(email, subject, html, text, 'Taatom App');
    logger.info('Password reset confirmation email sent:', info.messageId);
    return { success: true, messageId: info.messageId };
  } catch (error) {
    logger.error('Error sending password reset confirmation email:', error);
    return { success: false, error: error.message };
  }
};

const sendLoginNotificationEmail = async (email, fullName, device, location) => {
  try {
    const name = displayName(fullName);
    const deviceLabel = String(device || '').trim() || 'Unavailable';
    const locationLabel =
      location && String(location).trim() ? String(location).trim() : 'Unavailable';
    const signedInAt = formatWhen();
    const subject = 'New sign-in on your Taatom account';
    const bodyHtml = [
      paragraph(`Dear ${escapeHtml(name)},`),
      paragraph(
        'Your Taatom account was signed in from a new device or location. The details are below.'
      ),
      detailTable([
        ['Device', deviceLabel],
        ['Location', locationLabel],
        ['Time', signedInAt],
      ]),
      paragraph(
        'If this was you, no further action is required. If you did not sign in, change your password and write to contact@taatom.com immediately.'
      ),
      paragraph('Yours sincerely,<br />Team Taatom'),
    ].join('');

    const html = renderEmailLayout({
      preheader: 'A new sign-in was recorded on your Taatom account.',
      heading: 'New sign-in detected',
      bodyHtml,
    });

    const text = [
      `Dear ${name},`,
      '',
      'Your Taatom account was signed in from a new device or location.',
      '',
      `Device: ${deviceLabel}`,
      `Location: ${locationLabel}`,
      `Time: ${signedInAt}`,
      '',
      'If this was you, no further action is required. If you did not sign in, change your password and write to contact@taatom.com immediately.',
      '',
      'Yours sincerely,',
      'Team Taatom',
    ].join('\n');

    const info = await sendEmail(email, subject, html, text, 'Taatom App');
    logger.info('Login notification email sent:', info.messageId);
    return { success: true, messageId: info.messageId };
  } catch (error) {
    logger.error('Error sending login notification email:', error);
    return { success: false, error: error.message };
  }
};

const sendSuperAdmin2FAEmail = async (email, otpCode, fullName = 'SuperAdmin') => {
  try {
    const name = displayName(fullName);
    const subject = 'Taatom SuperAdmin verification code';
    const bodyHtml = [
      paragraph(`Dear ${escapeHtml(name)},`),
      paragraph(
        'Use the verification code below to complete your SuperAdmin sign-in.'
      ),
      codePanel(otpCode, 'This code expires in 5 minutes.'),
      sectionHeading('Security notice'),
      bulletList([
        'Do not share this code with anyone.',
        'This code is valid for 5 minutes only.',
        'If you did not request this sign-in, write to contact@taatom.com immediately.',
      ]),
      paragraph('Yours sincerely,<br />Team Taatom'),
    ].join('');

    const html = renderEmailLayout({
      preheader: 'Your SuperAdmin verification code is inside this email.',
      heading: 'SuperAdmin verification',
      bodyHtml,
      brand: 'Taatom SuperAdmin',
    });

    const text = [
      `Dear ${name},`,
      '',
      'Use the verification code below to complete your SuperAdmin sign-in.',
      '',
      `Verification code: ${otpCode}`,
      'This code expires in 5 minutes.',
      '',
      'Do not share this code with anyone. If you did not request this sign-in, write to contact@taatom.com immediately.',
      '',
      'Yours sincerely,',
      'Team Taatom',
    ].join('\n');

    const info = await sendEmail(email, subject, html, text, 'Taatom SuperAdmin');
    logger.info('SuperAdmin 2FA email sent successfully:', info.messageId);
    return { success: true, messageId: info.messageId };
  } catch (error) {
    logger.error('Error sending SuperAdmin 2FA email:', error);
    throw new Error('Failed to send 2FA email');
  }
};

const sendSuperAdminLoginAlertEmail = async (
  email,
  fullName,
  device,
  location,
  ipAddress
) => {
  try {
    const name = displayName(fullName);
    const deviceLabel = String(device || '').trim() || 'Unavailable';
    const locationLabel =
      location && String(location).trim()
        ? String(location).trim()
        : 'Unknown or local network';
    const ipLabel = String(ipAddress || '').trim() || 'Unavailable';
    const signedInAt = new Date().toLocaleString('en-GB', {
      timeZone: 'UTC',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      timeZoneName: 'short',
    });
    const dashboardBase = (
      process.env.SUPERADMIN_URL ||
      (process.env.NODE_ENV === 'production' ? '' : 'http://localhost:5001')
    ).replace(/\/$/, '');
    const dashboardUrl = dashboardBase ? `${dashboardBase}/dashboard` : '';

    const subject = 'Taatom SuperAdmin sign-in alert';
    const bodyHtml = [
      paragraph(`Dear ${escapeHtml(name)},`),
      paragraph(
        'Your SuperAdmin account was accessed. The sign-in details are below.'
      ),
      detailTable([
        ['Name', name],
        ['Email', email],
        ['Device', deviceLabel],
        ['Location', locationLabel],
        ['IP address', ipLabel],
        ['Time', signedInAt],
        ['Security', 'Two-factor authentication verified'],
      ]),
      paragraph(
        'If you did not perform this sign-in, change your password immediately and contact the system administrator.'
      ),
      actionLink(dashboardUrl, 'Open dashboard'),
      paragraph('Yours sincerely,<br />Team Taatom'),
    ].join('');

    const html = renderEmailLayout({
      preheader: 'A SuperAdmin sign-in was recorded on the Taatom dashboard.',
      heading: 'SuperAdmin sign-in alert',
      bodyHtml,
      brand: 'Taatom SuperAdmin',
    });

    const text = [
      `Dear ${name},`,
      '',
      'Your SuperAdmin account was accessed.',
      '',
      `Name: ${name}`,
      `Email: ${email}`,
      `Device: ${deviceLabel}`,
      `Location: ${locationLabel}`,
      `IP address: ${ipLabel}`,
      `Time: ${signedInAt}`,
      'Security: Two-factor authentication verified',
      '',
      'If you did not perform this sign-in, change your password immediately and contact the system administrator.',
      dashboardUrl ? `Dashboard: ${dashboardUrl}` : '',
      '',
      'Yours sincerely,',
      'Team Taatom',
    ]
      .filter((line, index, lines) => !(line === '' && lines[index - 1] === ''))
      .join('\n');

    const info = await sendEmail(email, subject, html, text, 'Taatom SuperAdmin');
    logger.info('SuperAdmin login alert email sent successfully:', info.messageId);
    return { success: true, messageId: info.messageId };
  } catch (error) {
    logger.error('Error sending SuperAdmin login alert email:', error);
    throw new Error('Failed to send login alert email');
  }
};

module.exports = {
  sendOTPEmail,
  sendWelcomeEmail,
  sendForgotPasswordMail,
  sendPasswordResetConfirmationEmail,
  sendLoginNotificationEmail,
  sendSuperAdmin2FAEmail,
  sendSuperAdminLoginAlertEmail,
};
