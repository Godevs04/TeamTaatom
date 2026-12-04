/**
 * Swagger docs for SuperAdmin Community moderation (merged platform + user).
 * Scanned by swagger-jsdoc via ./src/routes/*.js.
 */

/**
 * @swagger
 * tags:
 *   - name: SuperAdmin
 *     description: SuperAdmin — includes Community moderation (delete-only create disabled)
 */

/**
 * @swagger
 * /api/v1/superadmin/community-pages:
 *   get:
 *     summary: List all communities (platform + user)
 *     description: |
 *       Merged Community admin list. Filter with `origin=all|platform|user` and `status`.
 *       Admin does **not** create communities from this panel — only moderate/delete.
 *     tags: [SuperAdmin]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: page
 *         schema:
 *           type: integer
 *           default: 1
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           default: 20
 *       - in: query
 *         name: status
 *         schema:
 *           type: string
 *           enum: [all, active, archived, suspended]
 *           default: all
 *       - in: query
 *         name: origin
 *         schema:
 *           type: string
 *           enum: [all, platform, user]
 *           default: all
 *         description: platform = isAdminPage true; user = user-created
 *       - in: query
 *         name: search
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: pages[] + pagination
 *   post:
 *     summary: Create community (disabled)
 *     description: |
 *       **Disabled.** Admin cannot create communities. Users create from the Taatom app
 *       (max 3 per person). Returns BUSINESS_INVALID_OPERATION.
 *     tags: [SuperAdmin]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       400:
 *         description: BUSINESS_INVALID_OPERATION — creation disabled
 */

/**
 * @swagger
 * /api/v1/superadmin/community-pages/{pageId}:
 *   delete:
 *     summary: Delete community with reason
 *     description: |
 *       Soft-archives any community (platform or user). **reason** is required.
 *       Notifies host + co-admins (`community_admin_removed` in-app + push).
 *       Open events on the community are cancelled with the same reason.
 *       Related Connect chats (community rooms, event / team / DM chats tied to the page)
 *       are archived or removed so deleted communities no longer appear in member Chats.
 *     tags: [SuperAdmin]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: pageId
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [reason]
 *             properties:
 *               reason:
 *                 type: string
 *                 minLength: 1
 *                 maxLength: 1000
 *                 description: Shown to host and co-admins in notification + chat
 *     responses:
 *       200:
 *         description: Community deleted; recipientsNotified, eventsCancelled
 *       400:
 *         description: Missing reason
 *       404:
 *         description: Community not found
 */

/**
 * @swagger
 * /api/v1/superadmin/community-pages/{pageId}/events:
 *   get:
 *     summary: List events on a community (moderation)
 *     tags: [SuperAdmin]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: pageId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: events[] including adminCancelReason when cancelled by admin
 *   post:
 *     summary: Create event (disabled)
 *     description: |
 *       **Disabled.** Admin cannot create events. Events are created from the Taatom app.
 *     tags: [SuperAdmin]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: pageId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       400:
 *         description: BUSINESS_INVALID_OPERATION — creation disabled
 */

/**
 * @swagger
 * /api/v1/superadmin/community-pages/{pageId}/events/{eventId}:
 *   patch:
 *     summary: Moderate community event
 *     description: |
 *       Cancel requires **reason** — notifies event hosts + community co-admins
 *       (`community_event_admin_cancelled`) and posts system messages to event + community chats.
 *       Other fields (e.g. registrationOpen, restore to published) do not require reason.
 *     tags: [SuperAdmin]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: pageId
 *         required: true
 *         schema:
 *           type: string
 *       - in: path
 *         name: eventId
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               status:
 *                 type: string
 *                 enum: [draft, published, cancelled]
 *               reason:
 *                 type: string
 *                 maxLength: 1000
 *                 description: Required when status=cancelled
 *               registrationOpen:
 *                 type: boolean
 *     responses:
 *       200:
 *         description: Event updated / cancelled
 *       400:
 *         description: Missing reason when cancelling
 *       404:
 *         description: Community or event not found
 */
