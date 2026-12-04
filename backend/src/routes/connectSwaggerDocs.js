/**
 * Swagger/OpenAPI path docs for Connect / Community discovery & create.
 * Mounted under /api/v1/connect (see connectRoutes.js).
 * Scanned by swagger-jsdoc via ./src/routes/*.js.
 */

/**
 * @swagger
 * tags:
 *   - name: Connect
 *     description: |
 *       Community discovery and hosting. Platform and user communities share one list.
 *       Users may host up to **3** non-archived communities; host or SuperAdmin delete
 *       (archive) frees a slot so create is allowed again.
 */

/**
 * @swagger
 * /api/v1/connect/create:
 *   post:
 *     summary: Create a community
 *     description: |
 *       Creates a community (Connect page) owned by the authenticated user.
 *       **Limit:** max **3** active (non-archived) communities per user.
 *       When a community is deleted/archived by the host or SuperAdmin, a slot frees
 *       and create is allowed again.
 *       Multipart form: name, type, category, bio, features (JSON), optional images.
 *     tags: [Connect]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         multipart/form-data:
 *           schema:
 *             type: object
 *             required: [name]
 *             properties:
 *               name:
 *                 type: string
 *                 minLength: 3
 *                 maxLength: 50
 *               type:
 *                 type: string
 *                 enum: [public, followers, private]
 *                 default: public
 *               category:
 *                 type: string
 *                 enum: [connect, community]
 *                 default: community
 *                 description: Prefer community (pages and communities are unified)
 *               bio:
 *                 type: string
 *                 maxLength: 300
 *               features:
 *                 type: string
 *                 description: JSON string { website, groupChat, subscription }
 *               subscriptionPrice:
 *                 type: number
 *               subscriptionCurrency:
 *                 type: string
 *               country:
 *                 type: string
 *               payoutInfo:
 *                 type: string
 *                 description: JSON string of bank/payout fields
 *               profileImage:
 *                 type: string
 *                 format: binary
 *               bannerImage:
 *                 type: string
 *                 format: binary
 *     responses:
 *       201:
 *         description: |
 *           Community created. Body includes page, ownedCount, maxCommunities (3), canCreate.
 *       400:
 *         description: Validation failed
 *       403:
 *         description: BUSINESS_LIMIT_EXCEEDED — already hosting 3 active communities
 */

/**
 * @swagger
 * /api/v1/connect/my-pages:
 *   get:
 *     summary: List communities I host
 *     description: |
 *       Returns non-archived communities owned by the current user, plus quota fields
 *       for the create (+) button: ownedCount, maxCommunities (3), canCreate.
 *     tags: [Connect]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: |
 *           pages[], ownedCount, maxCommunities, canCreate
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 message:
 *                   type: string
 *                 pages:
 *                   type: array
 *                   items:
 *                     type: object
 *                 ownedCount:
 *                   type: integer
 *                   example: 2
 *                 maxCommunities:
 *                   type: integer
 *                   example: 3
 *                 canCreate:
 *                   type: boolean
 *                   example: true
 */

/**
 * @swagger
 * /api/v1/connect/communities:
 *   get:
 *     summary: Unified Community feed
 *     description: |
 *       Lists **all** active communities (platform + user). There is no separate
 *       Pages vs Communities split — both appear here with the same community options.
 *       Authenticated viewers: ranked own → following → recent.
 *     tags: [Connect]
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
 *           maximum: 100
 *     responses:
 *       200:
 *         description: pages[] with isFollowing, isOwn + pagination
 */

/**
 * @swagger
 * /api/v1/connect/connect-pages:
 *   get:
 *     summary: Unified Community feed (legacy path)
 *     description: |
 *       Same payload as GET /api/v1/connect/communities (platform + user communities).
 *       Kept for older clients.
 *     tags: [Connect]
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
 *     responses:
 *       200:
 *         description: pages[] + pagination
 */

/**
 * @swagger
 * /api/v1/connect/page/{pageId}:
 *   delete:
 *     summary: Delete (archive) my community
 *     description: |
 *       Owner soft-deletes the community (status=archived). Frees one of the user's
 *       3 create slots so the create (+) button can enable again.
 *       Cancels all open events on the community so they leave the global Events feed.
 *       Related Connect chats for the community are archived/removed so they no longer
 *       appear in member Chats lists.
 *     tags: [Connect]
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
 *         description: Community archived
 *       403:
 *         description: Only the owner can delete
 *       404:
 *         description: Community not found
 */
