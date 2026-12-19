const logger = require('./logger');
const { sendEmail } = require('./brevoService');
const { formatDuration } = require('./maintenanceWindow');
const {
  escapeHtml,
  paragraph,
  sectionHeading,
  detailTable,
  bulletList,
  renderEmailLayout,
} = require('./emailTemplate');

function displayName(userName) {
  const name = String(userName || '').trim();
  return name || 'Customer';
}

function normalizeWindow(scheduledDate, scheduledTime, duration, reason) {
  if (scheduledDate && typeof scheduledDate === 'object') {
    return {
      startDate: scheduledDate.startDate,
      startTime: scheduledDate.startTime,
      endDate: scheduledDate.endDate,
      endTime: scheduledDate.endTime,
      duration: scheduledDate.duration,
      reason: scheduledDate.reason,
    };
  }

  return {
    startDate: scheduledDate,
    startTime: scheduledTime,
    endDate: scheduledDate,
    endTime: '',
    duration,
    reason,
  };
}

const sendDowntimeNotificationEmail = async (
  userEmail,
  userName,
  scheduledDate,
  scheduledTime,
  duration,
  reason
) => {
  try {
    const window = normalizeWindow(scheduledDate, scheduledTime, duration, reason);
    const name = displayName(userName);
    const startLabel = [window.startDate, window.startTime].filter(Boolean).join(', ');
    const endLabel = [window.endDate, window.endTime].filter(Boolean).join(', ');
    const subject = 'Scheduled Maintenance: Taatom services';
    const bodyHtml = [
      paragraph(`Dear ${escapeHtml(name)},`),
      paragraph(
        'This is to inform you that Taatom will undergo scheduled maintenance. The mobile app and website will be unavailable during the window below.'
      ),
      sectionHeading('Maintenance details'),
      detailTable([
        ['Start', startLabel],
        ['End', endLabel],
        ['Duration', formatDuration(window.duration)],
        ['Reason', window.reason || 'Scheduled service update'],
      ]),
      sectionHeading('Services affected'),
      bulletList([
        'Taatom mobile app',
        'Taatom website',
        'Sign-in, posting, chat, and Connect',
      ]),
      paragraph(
        'Please complete any pending activity before the maintenance window begins. No action is required on your account. Your photos, posts, and personal data will remain safe.'
      ),
      paragraph(
        'We regret the inconvenience and request you to plan accordingly. Service will be restored at the end of the maintenance window. If the window is extended, we will inform you separately.'
      ),
      paragraph('Yours sincerely,<br />Team Taatom'),
    ].join('');

    const html = renderEmailLayout({
      preheader: `Taatom maintenance from ${startLabel} to ${endLabel}.`,
      heading: 'Scheduled maintenance notice',
      bodyHtml,
    });

    const text = [
      `Dear ${name},`,
      '',
      'This is to inform you that Taatom will undergo scheduled maintenance. The mobile app and website will be unavailable during the window below.',
      '',
      `Start: ${startLabel}`,
      `End: ${endLabel}`,
      `Duration: ${formatDuration(window.duration)}`,
      `Reason: ${window.reason || 'Scheduled service update'}`,
      '',
      'Services affected: Taatom mobile app, Taatom website, sign-in, posting, chat, and Connect.',
      '',
      'Please complete any pending activity before the maintenance window begins. Your photos, posts, and personal data will remain safe.',
      '',
      'We regret the inconvenience. If the window is extended, we will inform you separately.',
      '',
      'Yours sincerely,',
      'Team Taatom',
      '',
      'For assistance, write to contact@taatom.com.',
    ].join('\n');

    const info = await sendEmail(userEmail, subject, html, text, 'Taatom');
    logger.info('Downtime notification email sent to', userEmail);
    return { success: true, messageId: info.messageId };
  } catch (error) {
    logger.error('Error sending downtime notification email:', error);
    return { success: false, error: error.message };
  }
};

const sendMaintenanceCompletedEmail = async (userEmail, userName) => {
  try {
    const name = displayName(userName);
    const subject = 'Maintenance Complete: Taatom services restored';
    const bodyHtml = [
      paragraph(`Dear ${escapeHtml(name)},`),
      paragraph(
        'Scheduled maintenance on Taatom has been completed. The mobile app and website are available again.'
      ),
      paragraph(
        'You may sign in and continue using Taatom as usual. Your photos, posts, and account data remain unchanged.'
      ),
      paragraph(
        'If you notice any issue, write to contact@taatom.com.'
      ),
      paragraph('We regret the inconvenience caused during the maintenance window.'),
      paragraph('Yours sincerely,<br />Team Taatom'),
    ].join('');

    const html = renderEmailLayout({
      preheader: 'Taatom maintenance is complete and services are available again.',
      heading: 'Maintenance complete',
      bodyHtml,
    });

    const text = [
      `Dear ${name},`,
      '',
      'Scheduled maintenance on Taatom has been completed. The mobile app and website are available again.',
      '',
      'You may sign in and continue using Taatom as usual. Your photos, posts, and account data remain unchanged.',
      '',
      'If you notice any issue, write to contact@taatom.com.',
      '',
      'We regret the inconvenience caused during the maintenance window.',
      '',
      'Yours sincerely,',
      'Team Taatom',
    ].join('\n');

    const info = await sendEmail(userEmail, subject, html, text, 'Taatom');
    logger.info('Maintenance completion email sent to', userEmail);
    return { success: true, messageId: info.messageId };
  } catch (error) {
    logger.error('Error sending maintenance completion email:', error);
    return { success: false, error: error.message };
  }
};

module.exports = {
  sendDowntimeNotificationEmail,
  sendMaintenanceCompletedEmail,
};
