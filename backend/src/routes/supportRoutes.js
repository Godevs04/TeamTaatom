const express = require('express');
const router = express.Router();
const { sendEmail } = require('../utils/brevoService');
const logger = require('../utils/logger');
const {
  escapeHtml,
  paragraph,
  sectionHeading,
  detailTable,
  renderEmailLayout,
} = require('../utils/emailTemplate');

/**
 * POST /api/v1/support/contact
 * Send a contact email from web/app to contact@taatom.com
 */
router.post('/contact', async (req, res) => {
  try {
    const { fullName, email, subject, message } = req.body || {};

    const trimmedEmail = typeof email === 'string' ? email.trim() : '';
    const trimmedSubject = typeof subject === 'string' ? subject.trim() : '';
    const trimmedMessage = typeof message === 'string' ? message.trim() : '';
    const trimmedName = typeof fullName === 'string' ? fullName.trim() : '';

    if (!trimmedEmail || !trimmedSubject || trimmedMessage.length < 10) {
      return res.status(400).json({
        success: false,
        error: 'Invalid payload',
      });
    }

    const safeName = trimmedName.slice(0, 120);
    const safeEmail = trimmedEmail.slice(0, 200);
    const safeSubject = trimmedSubject.slice(0, 200);
    const safeMessage = trimmedMessage.slice(0, 4000);

    const html = renderEmailLayout({
      preheader: `New contact message: ${safeSubject}`,
      heading: 'New contact message',
      bodyHtml: [
        paragraph('A user submitted a message from the Taatom contact form.'),
        detailTable([
          ['Name', safeName || 'Not provided'],
          ['From email', safeEmail],
          ['Subject', safeSubject],
        ]),
        sectionHeading('Message'),
        `<p style="margin:0 0 16px;font-size:15px;line-height:1.7;color:#222222;white-space:pre-line;">${escapeHtml(safeMessage)}</p>`,
        paragraph(`Reply directly to ${escapeHtml(safeEmail)} from the support inbox.`),
      ].join(''),
    });

    await sendEmail('contact@taatom.com', `Contact: ${safeSubject}`, html, safeMessage, 'Taatom Contact');

    return res.status(200).json({ success: true });
  } catch (error) {
    logger.error('❌ Error sending contact email:', error);
    return res.status(500).json({
      success: false,
      error: 'Failed to send message',
    });
  }
});

module.exports = router;

