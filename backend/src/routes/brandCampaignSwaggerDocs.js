/**
 * @swagger
 * tags:
 *   - name: BrandCampaigns
 *     description: Celebration / brand marketing campaigns (email + in-app popup). Separate from downtime mail.
 */

/**
 * @swagger
 * /api/v1/brand-campaigns/active:
 *   get:
 *     summary: Active in-app popup campaign for the current user
 *     description: |
 *       Returns the newest **active** campaign with `channels.popup`, within startsAt/endsAt,
 *       matching the user's audience filters, that the user has not dismissed.
 *       Email-only campaigns are never returned here.
 *     tags: [BrandCampaigns]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: campaign object or null
 */

/**
 * @swagger
 * /api/v1/brand-campaigns/{id}/dismiss:
 *   post:
 *     summary: Dismiss a brand campaign popup
 *     tags: [BrandCampaigns]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Dismissed (idempotent)
 */

/**
 * @swagger
 * /api/v1/superadmin/brand-campaigns:
 *   get:
 *     summary: List brand campaigns
 *     tags: [SuperAdmin]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: campaigns[] + pagination
 *   post:
 *     summary: Create brand campaign draft
 *     description: |
 *       Categories: celebration | birthday | brand | new_year | milestone | custom.
 *       Channels: email and/or popup (at least one). Audience mode all | filter
 *       (isVerified, countries, userIds). Optional hero/avatar images, CTA, schedule window.
 *     tags: [SuperAdmin]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       201:
 *         description: Campaign created
 */

/**
 * @swagger
 * /api/v1/superadmin/brand-campaigns/preview-audience:
 *   post:
 *     summary: Count users matching audience filters
 *     tags: [SuperAdmin]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: count
 */

/**
 * @swagger
 * /api/v1/superadmin/brand-campaigns/upload-image:
 *   post:
 *     summary: Upload hero or avatar image for a campaign
 *     tags: [SuperAdmin]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       content:
 *         multipart/form-data:
 *           schema:
 *             type: object
 *             properties:
 *               image:
 *                 type: string
 *                 format: binary
 *     responses:
 *       200:
 *         description: storageKey + url
 */

/**
 * @swagger
 * /api/v1/superadmin/brand-campaigns/{id}/publish:
 *   post:
 *     summary: Publish campaign
 *     description: |
 *       Sets status active. If channels.email, fans out Brevo emails (respects
 *       settings.notifications.emailNotifications). Popup becomes available via
 *       GET /brand-campaigns/active for eligible users until endsAt or dismiss.
 *     tags: [SuperAdmin]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Published; email send may continue asynchronously
 */

/**
 * @swagger
 * /api/v1/superadmin/brand-campaigns/{id}/cancel:
 *   post:
 *     summary: Cancel an active campaign (stops popups)
 *     tags: [SuperAdmin]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Cancelled
 */
