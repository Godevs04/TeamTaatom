/**
 * Swagger/OpenAPI path docs for Community Groups & Events.
 * Mounted under /api/v1/connect (see connectRoutes.js).
 * This file is scanned by swagger-jsdoc via ./src/routes/*.js.
 */

/**
 * @swagger
 * tags:
 *   - name: Community
 *     description: |
 *       Community Groups & Events — unified with Connect communities (no Pages split).
 *       Competitions support entry quotas and standings; teams must be complete to compete.
 */

/**
 * @swagger
 * /api/v1/connect/page/{pageId}/members/search:
 *   get:
 *     summary: Find community members
 *     description: Search followers and staff of a community page by name or username.
 *     tags: [Community]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: pageId
 *         required: true
 *         schema:
 *           type: string
 *         description: Connect page ID
 *       - in: query
 *         name: q
 *         schema:
 *           type: string
 *         description: Search query (username or full name)
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           default: 20
 *           maximum: 50
 *     responses:
 *       200:
 *         description: Matching members with communityRole
 *       403:
 *         description: Not a community member (private pages)
 *       404:
 *         description: Community not found
 */

/**
 * @swagger
 * /api/v1/connect/page/{pageId}/roles:
 *   get:
 *     summary: List community roles
 *     description: Returns owner, current user's role, and unlimited admin/moderator staff.
 *     tags: [Community]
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
 *         description: owner, myRole, staff[]
 *   post:
 *     summary: Assign community role
 *     description: Owner or admins assign admin or moderator (unlimited). User must be an active member.
 *     tags: [Community]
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
 *             required: [userId, role]
 *             properties:
 *               userId:
 *                 type: string
 *               role:
 *                 type: string
 *                 enum: [admin, moderator]
 *     responses:
 *       200:
 *         description: Role assigned
 *       403:
 *         description: Only owner/admins can assign roles
 */

/**
 * @swagger
 * /api/v1/connect/page/{pageId}/roles/{userId}:
 *   delete:
 *     summary: Revoke community role
 *     tags: [Community]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: pageId
 *         required: true
 *         schema:
 *           type: string
 *       - in: path
 *         name: userId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Role revoked
 *       403:
 *         description: Only owner/admins can revoke roles
 */

/**
 * @swagger
 * /api/v1/connect/page/{pageId}/group-chats:
 *   get:
 *     summary: List community group chats
 *     description: |
 *       Lists multi-chat rooms for a community. Lazily migrates legacy page chatRoomId
 *       into a default **General** chat when present. Community chat types are hidden from the main inbox.
 *     tags: [Community]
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
 *         description: groupChats[] with isMember, joinRequestPending, canManage, isDefault
 *   post:
 *     summary: Create community group chat
 *     description: Owner/admins create a named chat with privacy public | request | invite.
 *     tags: [Community]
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
 *             required: [name]
 *             properties:
 *               name:
 *                 type: string
 *                 maxLength: 80
 *               description:
 *                 type: string
 *               privacy:
 *                 type: string
 *                 enum: [public, request, invite]
 *                 default: public
 *               requireJoinProof:
 *                 type: boolean
 *                 description: Only for privacy=request
 *               proofPrompt:
 *                 type: string
 *     responses:
 *       201:
 *         description: Group chat created (includes chatId)
 *       403:
 *         description: Only owner/admins can create
 */

/**
 * @swagger
 * /api/v1/connect/group-chats/{groupChatId}/join:
 *   post:
 *     summary: Join a community group chat
 *     description: |
 *       - **public** — instant join
 *       - **request** — creates pending join request (optional proof)
 *       - **invite** — rejected unless invited
 *     tags: [Community]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: groupChatId
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               proofText:
 *                 type: string
 *               proofFileUrl:
 *                 type: string
 *     responses:
 *       200:
 *         description: Joined or join request pending
 *       403:
 *         description: Invite-only or not a community member
 */

/**
 * @swagger
 * /api/v1/connect/group-chats/{groupChatId}/invite:
 *   post:
 *     summary: Invite a member to an invite-only group chat
 *     tags: [Community]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: groupChatId
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [userId]
 *             properties:
 *               userId:
 *                 type: string
 *     responses:
 *       200:
 *         description: Invitee added to chat
 */

/**
 * @swagger
 * /api/v1/connect/group-chats/{groupChatId}/join-requests:
 *   get:
 *     summary: List pending group chat join requests
 *     tags: [Community]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: groupChatId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Pending requests with user + proof
 *       403:
 *         description: Not allowed to moderate
 */

/**
 * @swagger
 * /api/v1/connect/group-join-requests/{requestId}/review:
 *   post:
 *     summary: Accept or reject a group chat join request
 *     tags: [Community]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: requestId
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [action]
 *             properties:
 *               action:
 *                 type: string
 *                 enum: [accept, reject]
 *     responses:
 *       200:
 *         description: Request reviewed (accept adds user to chat + notifies)
 */

/**
 * @swagger
 * /api/v1/connect/events:
 *   get:
 *     summary: Global events feed
 *     description: |
 *       Returns published **public** events across communities, plus any event the
 *       authenticated user has joined (registered, waitlisted, or on a team) even if
 *       visibility is members/private.
 *       `scope=active` (default): upcoming, running, or ended less than 48h ago — startsAt ascending.
 *       `scope=completed`: ended 48h+ ago (completion = endsAt, or startsAt when no end) — newest first.
 *     tags: [Community]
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
 *           maximum: 50
 *       - in: query
 *         name: scope
 *         schema:
 *           type: string
 *           enum: [active, completed]
 *           default: active
 *     responses:
 *       200:
 *         description: |
 *           events[] (with page name/image, isRegistered, competition, isCompleted, isArchived,
 *           completedAt, archivesAt) + scope + pagination
 */

/**
 * @swagger
 * /api/v1/connect/page/{pageId}/events:
 *   get:
 *     summary: List community events
 *     description: |
 *       `scope=active` (default) lists upcoming, running, and recently ended (< 48h) events.
 *       `scope=completed` lists events that ended 48h+ ago, newest first. Completed events stay
 *       readable via get event / entries / leaderboard / showcase; register and team creation
 *       return 400 "This event has ended".
 *     tags: [Community]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: pageId
 *         required: true
 *         schema:
 *           type: string
 *       - in: query
 *         name: scope
 *         schema:
 *           type: string
 *           enum: [active, completed]
 *           default: active
 *       - in: query
 *         name: page
 *         schema:
 *           type: integer
 *           default: 1
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           default: 30
 *           maximum: 50
 *     responses:
 *       200:
 *         description: events[] with isRegistered, canManage, isCompleted, isArchived, completedAt, archivesAt
 *   post:
 *     summary: Create community event
 *     description: |
 *       Creates event-wide chat + announcement channel. Hosts = creator, page owner, and hostIds.
 *       Hosts are **not** auto-registered — they must call register (or create/join a team) to compete
 *       and appear on the points table / standings.
 *       Optional competition entry settings: allowedEntryMedia, entryQuotaMode (total | per_type),
 *       maxEntriesTotal / maxEntriesByType, teamSize, templateKey.
 *       Teams must be **complete** before they count as registered or can submit competition entries.
 *       `participationMode=both` means each user picks **individual XOR team** (not both at once).
 *     tags: [Community]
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
 *             required: [title, startsAt, endsAt]
 *             properties:
 *               title:
 *                 type: string
 *               description:
 *                 type: string
 *               startsAt:
 *                 type: string
 *                 format: date-time
 *               endsAt:
 *                 type: string
 *                 format: date-time
 *               location:
 *                 type: object
 *               coverImage:
 *                 type: string
 *               maxParticipants:
 *                 type: integer
 *                 nullable: true
 *               teamSize:
 *                 type: integer
 *                 minimum: 2
 *                 maximum: 50
 *                 nullable: true
 *                 description: Required roster size for group/both modes
 *               visibility:
 *                 type: string
 *                 enum: [public, members, private]
 *                 default: members
 *               participationMode:
 *                 type: string
 *                 enum: [individual, group, both]
 *                 default: individual
 *               allowedEntryMedia:
 *                 oneOf:
 *                   - type: string
 *                     enum: [post, short, long_video, all]
 *                   - type: array
 *                     items:
 *                       type: string
 *                       enum: [post, short, long_video]
 *                 description: Competition entry media types (multi-select)
 *               entryQuotaMode:
 *                 type: string
 *                 enum: [total, per_type]
 *                 default: total
 *                 description: total = shared cap; per_type = cap per media kind
 *               maxEntriesTotal:
 *                 type: integer
 *                 minimum: 1
 *                 maximum: 20
 *                 default: 1
 *               maxEntriesByType:
 *                 type: object
 *                 properties:
 *                   post:
 *                     type: integer
 *                     minimum: 1
 *                     maximum: 20
 *                   short:
 *                     type: integer
 *                     minimum: 1
 *                     maximum: 20
 *                   long_video:
 *                     type: integer
 *                     minimum: 1
 *                     maximum: 20
 *               templateKey:
 *                 type: string
 *                 enum: [best_short, photo_dump, long_story, open_media, team_challenge]
 *               hostIds:
 *                 type: array
 *                 items:
 *                   type: string
 *               registrationOpen:
 *                 type: boolean
 *                 default: true
 *     responses:
 *       201:
 *         description: Event created with chatId and announcementChatId
 */

/**
 * @swagger
 * /api/v1/connect/events/{eventId}:
 *   get:
 *     summary: Get event detail
 *     tags: [Community]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: eventId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Event with registration/competition summary
 *   patch:
 *     summary: Update event
 *     tags: [Community]
 *     security:
 *       - bearerAuth: []
 *     parameters:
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
 *               title:
 *                 type: string
 *               description:
 *                 type: string
 *               startsAt:
 *                 type: string
 *                 format: date-time
 *               endsAt:
 *                 type: string
 *                 format: date-time
 *                 nullable: true
 *               location:
 *                 type: object
 *               coverImage:
 *                 type: string
 *               maxParticipants:
 *                 type: integer
 *                 nullable: true
 *               visibility:
 *                 type: string
 *                 enum: [public, members, private]
 *               participationMode:
 *                 type: string
 *                 enum: [individual, group, both]
 *               registrationOpen:
 *                 type: boolean
 *               status:
 *                 type: string
 *                 enum: [draft, published, cancelled, completed]
 *               hostIds:
 *                 type: array
 *                 items:
 *                   type: string
 *     responses:
 *       200:
 *         description: Event updated
 */

/**
 * @swagger
 * /api/v1/connect/events/{eventId}/register:
 *   post:
 *     summary: Register for an event (individual)
 *     description: |
 *       Solo registration. Adds user to event chat + announcement channel when active.
 *       **Registration window:** open until `startsAt`; from the start time register, create team,
 *       accept team invite, and fresh invites return 400 "Registration is closed — the event has
 *       started". Competition uploads open at `startsAt` and require a registration made before
 *       then (active individual registration or a complete team) — uploading never auto-registers.
 *       Events expose `registrationClosed` (boolean).
 *       Team-only (`group`) events must use create team instead.
 *       On `both` events: individual XOR team — blocked if the user is captain, member, or
 *       has a pending invite on any non-withdrawn team for this event.
 *       Hosts are not auto-joined; they register via this endpoint (or via team) to compete.
 *     tags: [Community]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: eventId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       201:
 *         description: Registered (or waitlisted / join-request pending)
 *       200:
 *         description: Already registered / waitlisted / pending
 *       400:
 *         description: Registration closed, full, team-required, or both-mode path conflict
 */

/**
 * @swagger
 * /api/v1/connect/events/{eventId}/teams:
 *   post:
 *     summary: Create event team
 *     description: |
 *       Captain creates a named team and invites memberIds. **name** is required.
 *       Invite count must fill open slots (expectedSize − 1 captain), matching event.teamSize
 *       when set. Invitees must be existing Taatom users (need not be community members yet).
 *       Team stays `forming` until the full roster accepts (and any private/followers community
 *       approvals land). Captain then calls `/event-teams/{teamId}/join-competition` to register.
 *       On `both` events: blocked if the captain (or any invitee) already has an individual
 *       registration / pending join request, or is already on another team.
 *       Pending invites can later be cancelled or replaced (old invites expire) by the **captain
 *       only** via `/event-teams/{teamId}/invites*` while registration is still open.
 *     tags: [Community]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: eventId
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [name, memberIds]
 *             properties:
 *               name:
 *                 type: string
 *                 description: Required team display name
 *               expectedSize:
 *                 type: integer
 *                 minimum: 2
 *                 maximum: 50
 *                 description: Roster size including captain; defaults to event.teamSize when set
 *               memberIds:
 *                 type: array
 *                 items:
 *                   type: string
 *                 description: Invitees excluding captain (must equal expectedSize − 1)
 *     responses:
 *       201:
 *         description: Team created (team chat created; invites notified)
 *       400:
 *         description: Validation error, registration closed, or both-mode path conflict
 */

/**
 * @swagger
 * /api/v1/connect/event-teams/{teamId}/accept:
 *   post:
 *     summary: Accept event team invite
 *     description: |
 *       Invitee accepts. Public communities auto-join; private/followers create a pending
 *       Connect follow and keep the user in `pendingCommunityApprovalIds` until the page owner
 *       approves. Existing members join the roster immediately. Does **not** create a team
 *       registration — the captain must call join-competition once the roster is ready.
 *     tags: [Community]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: teamId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Invite accepted (or accepted pending community approval)
 *       400:
 *         description: No pending invite / registration closed / team withdrawn
 */

/**
 * @swagger
 * /api/v1/connect/event-teams/{teamId}/decline:
 *   post:
 *     summary: Decline event team invite
 *     description: |
 *       Invitee removes themselves from pendingInviteIds. Pending invite notification is marked declined.
 *       Team returns to / stays forming. Frees the user to register individually on `both` events.
 *     tags: [Community]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: teamId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Invite declined; returns serialized myTeam
 *       400:
 *         description: No pending invite
 */

/**
 * @swagger
 * /api/v1/connect/event-teams/{teamId}/invites/cancel:
 *   post:
 *     summary: Cancel pending team invite(s)
 *     description: |
 *       **Captain only** (the user who sent the invite). Cancels one invite (`userId`) or all
 *       pending invites / community-approval waits (omit userId). Expires invite notifications
 *       and notifies cancelled invitees. Blocked once registration closes (event started) or
 *       the team roster is already complete.
 *     tags: [Community]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: teamId
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: false
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               userId:
 *                 type: string
 *                 description: Cancel this invitee only; omit to cancel all pending
 *     responses:
 *       200:
 *         description: Invite cancelled; team + cancelledUserIds
 *       400:
 *         description: Team complete, registration closed, no pending invites, or user not pending
 *       403:
 *         description: Not the team captain
 */

/**
 * @swagger
 * /api/v1/connect/event-teams/{teamId}/invites:
 *   post:
 *     summary: Replace pending team invites (fresh set)
 *     description: |
 *       **Captain only.** Replaces all pending invites with a new memberIds list. Count must
 *       equal open slots (expectedSize − current members − pending community approvals).
 *       Old pending invite notifications expire; new invitees are notified. Registration must
 *       still be open. Invitees must be existing Taatom users and not already on another team /
 *       solo registration.
 *     tags: [Community]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: teamId
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [memberIds]
 *             properties:
 *               memberIds:
 *                 type: array
 *                 items:
 *                   type: string
 *                 description: Fresh invitees (must equal open roster slots)
 *     responses:
 *       200:
 *         description: Invites updated; team, expiredUserIds, inviteIds
 *       400:
 *         description: Wrong invite count, registration closed, or invitee conflict
 *       403:
 *         description: Not the team captain
 */

/**
 * @swagger
 * /api/v1/connect/event-teams/{teamId}/join-competition:
 *   post:
 *     summary: Join competition as a complete team
 *     description: |
 *       **Captain only.** Finalizes group registration after the full roster has accepted and
 *       any community follow approvals have landed (`canJoinCompetition`). Creates the team
 *       `CommunityEventRegistration` (or a pending host join request for private events).
 *       Blocked once the event has started / registration is closed.
 *     tags: [Community]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: teamId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       201:
 *         description: Group joined the competition
 *       200:
 *         description: Already registered / pending host approval
 *       400:
 *         description: Roster incomplete, community approvals pending, or registration closed
 *       403:
 *         description: Not the team captain
 */

/**
 * @swagger
 * /api/v1/connect/event-teams/{teamId}/withdraw:
 *   post:
 *     summary: Withdraw a forming team
 *     description: |
 *       Captain or community admin. Marks team `withdrawn`, clears pending invites, expires
 *       invite notifications. Use while forming / before a team registration exists so members
 *       can switch to individual on `both` events or create a new team.
 *       If the team is already registered, leave the event registration instead.
 *     tags: [Community]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: teamId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Team withdrawn; includes participationPaths for the event
 *       400:
 *         description: Team already registered — leave event instead
 *       403:
 *         description: Not captain / community admin
 */

/**
 * @swagger
 * /api/v1/connect/event-teams/{teamId}/leave:
 *   post:
 *     summary: Leave a forming team (non-captain)
 *     description: |
 *       Non-captain member or pending invitee leaves a forming team. Captains must withdraw
 *       the team instead. Not allowed once the team is complete / registered — leave the
 *       event registration instead. Frees the user for individual registration on `both` events.
 *     tags: [Community]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: teamId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Left team
 *       400:
 *         description: Captain tried to leave, team complete, or not on team
 */

/**
 * @swagger
 * /api/v1/connect/events/{eventId}/host-dm:
 *   post:
 *     summary: Open event-scoped DM with a host
 *     description: Creates or returns a community_event_dm chat (not shown in main inbox).
 *     tags: [Community]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: eventId
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [hostUserId]
 *             properties:
 *               hostUserId:
 *                 type: string
 *     responses:
 *       200:
 *         description: chatId for host DM
 */

/**
 * @swagger
 * /api/v1/connect/events/{eventId}/competition:
 *   post:
 *     summary: Create or enable event competition
 *     description: |
 *       Host/community staff configure ranking. Choose `scoringSystem`:
 *       - **legacy** — `rankBy` (likes|views) + `rankMode` (engagement|judges). Hybrid ranking
 *         is removed from product UI (do not rely on hybrid for new clients).
 *       - **points_table** — standings-style place points across views / likes / creative /
 *         custom columns (Competitors, Likes, Views, Pts, entry thumbs).
 *       Entry quotas may also live on the event (`entryQuotaMode`, `maxEntriesTotal` /
 *       `maxEntriesByType`). Incomplete teams are not eligible and do not appear as registered.
 *       Ties: higher engagement raw, then submission id (stable).
 *     tags: [Community]
 *     security:
 *       - bearerAuth: []
 *     parameters:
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
 *               enabled:
 *                 type: boolean
 *               rankBy:
 *                 type: string
 *                 enum: [likes, views]
 *               rankMode:
 *                 type: string
 *                 enum: [engagement, judges]
 *                 description: Hybrid removed from product; prefer engagement or judges
 *               judgeWeight:
 *                 type: number
 *                 minimum: 0
 *                 maximum: 100
 *               scoringSystem:
 *                 type: string
 *                 enum: [legacy, points_table, quiz]
 *                 default: legacy
 *                 description: |
 *                   Use `quiz` when allowedMedia is quiz-only (correct answers + fastest time).
 *                   Others-only media forces rankMode=judges and judgeScoreMode=free.
 *               judgeScoreMode:
 *                 type: string
 *                 enum: [scale_1_10, free]
 *                 default: scale_1_10
 *                 description: free = any number ≥ 0 (Others / live judge scoring)
 *               rulesEnabled:
 *                 type: boolean
 *               rulesText:
 *                 type: string
 *                 maxLength: 4000
 *               prizesEnabled:
 *                 type: boolean
 *                 description: Display-only prize purse (no payouts in v1)
 *               prizeCurrency:
 *                 type: string
 *                 example: INR
 *               prizePlaces:
 *                 type: array
 *                 description: After create, places cannot shrink and amounts can only increase
 *                 items:
 *                   type: object
 *                   properties:
 *                     place:
 *                       type: integer
 *                     amount:
 *                       type: number
 *               entryQuotaMode:
 *                 type: string
 *                 enum: [total, per_type]
 *               maxEntriesTotal:
 *                 type: integer
 *                 minimum: 1
 *                 maximum: 20
 *               maxEntriesByType:
 *                 type: object
 *                 properties:
 *                   post:
 *                     type: integer
 *                   short:
 *                     type: integer
 *                   long_video:
 *                     type: integer
 *                   other:
 *                     type: integer
 *                   quiz:
 *                     type: integer
 *               pointsConfig:
 *                 type: object
 *                 description: Required axes when scoringSystem=points_table (at least one enabled)
 *                 properties:
 *                   places:
 *                     type: integer
 *                     minimum: 3
 *                     maximum: 20
 *                     default: 3
 *                   placePoints:
 *                     type: array
 *                     items:
 *                       type: number
 *                     example: [30, 20, 10]
 *                   views:
 *                     type: object
 *                     properties:
 *                       enabled:
 *                         type: boolean
 *                       method:
 *                         type: string
 *                         enum: [absolute, ratio]
 *                   likes:
 *                     type: object
 *                     properties:
 *                       enabled:
 *                         type: boolean
 *                       method:
 *                         type: string
 *                         enum: [absolute, ratio]
 *                   creative:
 *                     type: object
 *                     properties:
 *                       enabled:
 *                         type: boolean
 *                   customColumns:
 *                     type: array
 *                     description: Host-defined columns (max 8). Ranked by host-entered absolute score into placePoints.
 *                     maxItems: 8
 *                     items:
 *                       type: object
 *                       required: [label]
 *                       properties:
 *                         id:
 *                           type: string
 *                           description: Stable id (server generates if omitted)
 *                         label:
 *                           type: string
 *                           maxLength: 40
 *                           example: Wins
 *                         enabled:
 *                           type: boolean
 *                           default: true
 *               allowedMedia:
 *                 oneOf:
 *                   - type: string
 *                     enum: [post, short, long_video, other, quiz, both, all]
 *                   - type: array
 *                     items:
 *                       type: string
 *                       enum: [post, short, long_video]
 *               rulesText:
 *                 type: string
 *               submissionsOpen:
 *                 type: boolean
 *               startsAt:
 *                 type: string
 *                 format: date-time
 *                 nullable: true
 *               endsAt:
 *                 type: string
 *                 format: date-time
 *                 nullable: true
 *               frozen:
 *                 type: boolean
 *     responses:
 *       200:
 *         description: Competition upserted
 *   patch:
 *     summary: Update event competition settings
 *     description: Same body as POST — includes scoringSystem and pointsConfig.
 *     tags: [Community]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: eventId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Competition updated
 */

/**
 * @swagger
 * /api/v1/connect/events/{eventId}/competition/submissions:
 *   post:
 *     summary: Submit competition entry (disabled — new upload only)
 *     description: |
 *       **Deprecated / always rejected.** Attaching an existing post/short/video is not allowed.
 *       Entries must be freshly uploaded with `eventId` so likes/views start at zero
 *       (upload from Event entries on app/web). Response is always 400 BUSINESS_INVALID_OPERATION.
 *     tags: [Community]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: eventId
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: false
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               postId:
 *                 type: string
 *                 description: Ignored — existing media cannot be reused
 *     responses:
 *       400:
 *         description: Always — must upload new media for this event
 */

/**
 * @swagger
 * /api/v1/connect/events/{eventId}/competition/submissions/{submissionId}:
 *   delete:
 *     summary: Host removes a competition submission
 *     description: Marks removed_by_host. Participant may upload a new post/short as a new submission (counts do not carry over).
 *     tags: [Community]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: eventId
 *         required: true
 *         schema:
 *           type: string
 *       - in: path
 *         name: submissionId
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               reason:
 *                 type: string
 *     responses:
 *       200:
 *         description: Submission removed; entrant notified
 */

/**
 * @swagger
 * /api/v1/connect/events/{eventId}/competition/eligibility:
 *   get:
 *     summary: Pre-check whether the viewer can start a new competition entry
 *     description: |
 *       Read-only (claims no seat). Applies the same rules as the upload endpoints:
 *       schedule/competition window, community membership, complete team roster,
 *       capacity, allowed media, and entry quota (team quota is shared by all members).
 *       Clients call this **before** opening the media picker so users at the limit are
 *       stopped at step one. The same object is returned as `myEligibility` on
 *       `GET /competition/entries`.
 *     tags: [Community]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: eventId
 *         required: true
 *         schema:
 *           type: string
 *       - in: query
 *         name: kind
 *         description: When set, top-level ok/reason reflect this entry kind only.
 *         schema:
 *           type: string
 *           enum: [post, short, long_video, other]
 *     responses:
 *       200:
 *         description: |
 *           { ok, reason, mode, quota, used, usedByKind, allowedMedia,
 *             kinds: { post|short|long_video|other: { ok, reason } } }
 */

/**
 * @swagger
 * /api/v1/connect/events/{eventId}/competition/entries:
 *   get:
 *     summary: Consolidated event entries gallery
 *     description: |
 *       Lists all active competition submissions (posts / shorts / long videos) with signed
 *       media previews for this event. Visible to event hosts, community staff, active
 *       registrants, and forming/active team members. Newest first. Use for the shared
 *       “Event entries” gallery so joined users and hosts can browse everyone’s media.
 *     tags: [Community]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: eventId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: |
 *           entries[] with submissionId, mode, post preview, user/team, isMine, createdAt;
 *           plus competition summary and total count
 *       403:
 *         description: Caller has not joined the event (and is not host/staff)
 */

/**
 * @swagger
 * /api/v1/connect/events/{eventId}/competition/leaderboard:
 *   get:
 *     summary: Competition leaderboard / standings
 *     description: |
 *       **legacy** — sorts by rankBy (likes|views) + rankMode (engagement|judges).
 *       **points_table** — standings table (Competitors, likes, views, creative/custom Pts,
 *       entry thumbnails). Place points per enabled axis, then rank by totalPoints.
 *       Includes roster rows for complete teams / individuals when they join (even before
 *       a submission — empty standings show “Awaiting entry”).
 *       Individuals come from **active** registrations only (hosts appear only after they
 *       self-register — create-time host auto-join was removed).
 *       Incomplete teams are excluded. Team events aggregate members' metrics/points.
 *       Auto-freezes when competition endsAt has passed.
 *     tags: [Community]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: eventId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: |
 *           competition, leaderboard[] (metric, likes, views, judgeScore, viewPoints,
 *           likePoints, creativePoints, totalPoints, creativeScore, entries/thumbs),
 *           scoringSystem, pointsConfig, rankBy, rankMode, judgeWeight, frozen
 */

/**
 * @swagger
 * /api/v1/connect/events/{eventId}/register:
 *   delete:
 *     summary: Leave event / leave waitlist
 *     description: Cancels active or waitlisted registration. Leaving an active seat FIFO-promotes the oldest waitlisted member.
 *     tags: [Community]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: eventId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Left event; may have promoted waitlist
 */

/**
 * @swagger
 * /api/v1/connect/events/{eventId}/competition/submissions/{submissionId}/creative-score:
 *   put:
 *     summary: Host sets creative score for points table
 *     description: |
 *       Event hosts / community managers set a 0–100 creative score on an active submission.
 *       Used when `scoringSystem=points_table` and `pointsConfig.creative.enabled`.
 *       Allowed after freeze; republish showcase to refresh winners.
 *     tags: [Community]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: eventId
 *         required: true
 *         schema:
 *           type: string
 *       - in: path
 *         name: submissionId
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [score]
 *             properties:
 *               score:
 *                 type: number
 *                 minimum: 0
 *                 maximum: 100
 *     responses:
 *       200:
 *         description: Creative score saved
 */

/**
 * @swagger
 * /api/v1/connect/events/{eventId}/competition/submissions/{submissionId}/custom-score:
 *   put:
 *     summary: Host sets a custom column score for points table
 *     description: |
 *       Event hosts / community managers set an absolute score (0–99999) for a custom column
 *       on an active submission. Used when `scoringSystem=points_table` and the column is
 *       enabled in `pointsConfig.customColumns`. Allowed after freeze; republish showcase
 *       to refresh winners. Ties use engagement then submission id.
 *     tags: [Community]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: eventId
 *         required: true
 *         schema:
 *           type: string
 *       - in: path
 *         name: submissionId
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [columnId, score]
 *             properties:
 *               columnId:
 *                 type: string
 *               score:
 *                 type: number
 *                 minimum: 0
 *                 maximum: 99999
 *     responses:
 *       200:
 *         description: Custom column score saved
 */

/**
 * @swagger
 * /api/v1/connect/events/{eventId}/competition/submissions/{submissionId}/score:
 *   put:
 *     summary: Judge scores a competition submission
 *     description: |
 *       Hosts and competition judgeIds may score. Classic competitions use 1–10.
 *       When judgeScoreMode=free (Others-only), any number from 0–1000000 is allowed and
 *       may be updated live while the competition is running.
 *     tags: [Community]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: eventId
 *         required: true
 *         schema:
 *           type: string
 *       - in: path
 *         name: submissionId
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [score]
 *             properties:
 *               score:
 *                 type: number
 *                 minimum: 0
 *                 maximum: 1000000
 *     responses:
 *       200:
 *         description: Score saved
 */

/**
 * @swagger
 * /api/v1/connect/events/{eventId}/quiz/questions:
 *   get:
 *     summary: List quiz questions for an event
 *     description: Hosts receive correctKey; participants do not.
 *     tags: [Community]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: eventId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Quiz questions
 *   put:
 *     summary: Replace quiz questions (before event start)
 *     tags: [Community]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: eventId
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [questions]
 *             properties:
 *               questions:
 *                 type: array
 *                 items:
 *                   type: object
 *                   required: [prompt, options, correctKey]
 *                   properties:
 *                     prompt:
 *                       type: string
 *                     imageUrl:
 *                       type: string
 *                       description: Optional. Uploaded storage key or legacy https URL; omit or leave empty for a text-only question.
 *                     imageKey:
 *                       type: string
 *                       description: Preferred storage key from quiz image upload.
 *                     options:
 *                       type: array
 *                       items:
 *                         type: object
 *                         properties:
 *                           key:
 *                             type: string
 *                           text:
 *                             type: string
 *                     correctKey:
 *                       type: string
 *     responses:
 *       200:
 *         description: Questions saved
 */

/**
 * @swagger
 * /api/v1/connect/events/{eventId}/readiness:
 *   get:
 *     summary: Host-only setup problems that would leave participants stuck
 *     description: |
 *       Returns `issues` (scoring not set up / switched off for a quiz, nobody joined). Empty for
 *       non-hosts. The event host and community managers can always judge, so judges are not checked.
 *     tags: [Community]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: eventId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Readiness issues for the caller
 */

/**
 * @swagger
 * /api/v1/connect/events/{eventId}/polls/current:
 *   get:
 *     summary: Live poll for an event (live, or the latest closed)
 *     description: Returns poll with per-option votes/percent, caller's vote, canHost, canVote and eventLive. Expired polls are closed lazily and the result is posted once to the event chats.
 *     tags: [Community]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: eventId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: OK
 */

/**
 * @swagger
 * /api/v1/connect/events/{eventId}/polls:
 *   post:
 *     summary: Host starts a live poll
 *     description: Host only. One live poll per event; question up to 140 chars, 2-4 options, optional durationSec (60/180/300/600). Posts a chat card and notifies registrants.
 *     tags: [Community]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: eventId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: OK
 */

/**
 * @swagger
 * /api/v1/connect/events/{eventId}/polls/image:
 *   post:
 *     summary: Upload an option image for a poll
 *     description: Host only. Multipart field `image`; returns storageKey and signedUrl.
 *     tags: [Community]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: eventId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: OK
 */

/**
 * @swagger
 * /api/v1/connect/events/{eventId}/polls/{pollId}/vote:
 *   post:
 *     summary: Vote (or change vote) on a live poll
 *     description: One vote per user; sending a different optionKey moves the vote.
 *     tags: [Community]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: eventId
 *         required: true
 *         schema:
 *           type: string
 *       - in: path
 *         name: pollId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: OK
 */

/**
 * @swagger
 * /api/v1/connect/events/{eventId}/polls/{pollId}/close:
 *   post:
 *     summary: Host ends a live poll
 *     description: Closes the poll and posts the result to the event chats once.
 *     tags: [Community]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: eventId
 *         required: true
 *         schema:
 *           type: string
 *       - in: path
 *         name: pollId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: OK
 */

/**
 * @swagger
 * /api/v1/connect/events/{eventId}/quiz/status:
 *   get:
 *     summary: Quiz readiness (scheduled / preparing / on_hold / live)
 *     description: |
 *       A quiz with no questions gets a 10-minute grace after startsAt ("preparing"), then goes
 *       "on_hold" until the host adds questions and releases it. Hosts also get `hostAction`
 *       (`upload_questions` | `release`).
 *     tags: [Community]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: eventId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Availability for the caller
 */

/**
 * @swagger
 * /api/v1/connect/events/{eventId}/quiz/release:
 *   post:
 *     summary: Host releases a held quiz
 *     description: |
 *       Host only. Requires saved questions and an on_hold quiz. Extends endsAt by the hold duration
 *       and notifies active registrants. Idempotent if already live.
 *     tags: [Community]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: eventId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Quiz released
 *       400:
 *         description: No questions yet, or quiz is not on hold
 */

/**
 * @swagger
 * /api/v1/connect/events/{eventId}/quiz/start:
 *   post:
 *     summary: Start or resume a quiz attempt
 *     description: |
 *       Registered participants may start anytime after startsAt and before endsAt.
 *       Returns questions without correctKey, shuffled per participant.
 *       The same attempt keeps that order if the quiz is resumed.
 *     tags: [Community]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: eventId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Quiz started (or already completed)
 */

/**
 * @swagger
 * /api/v1/connect/events/{eventId}/quiz/submit:
 *   post:
 *     summary: Submit quiz answers and finalize score
 *     description: |
 *       Scoring — correct=1, incorrect=0. Leaderboard ranks by correctCount then
 *       shortest durationMs.
 *     tags: [Community]
 *     security:
 *       - bearerAuth: []
 *     parameters:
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
 *               answers:
 *                 type: array
 *                 items:
 *                   type: object
 *                   properties:
 *                     questionId:
 *                       type: string
 *                     selectedKey:
 *                       type: string
 *     responses:
 *       200:
 *         description: Quiz submitted
 */

/**
 * @swagger
 * /api/v1/connect/events/{eventId}/competition/showcase:
 *   get:
 *     summary: Get published winner showcase
 *     tags: [Community]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: eventId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: |
 *           showcase with ranked entries (post + user populated). Points-table entries
 *           include viewPoints, likePoints, creativePoints, totalPoints.
 *   post:
 *     summary: Publish winner showcase from current leaderboard
 *     description: |
 *       Freezes competition if needed and stores top N entries (metric + optional
 *       points breakdown). Notifies active registrants.
 *     tags: [Community]
 *     security:
 *       - bearerAuth: []
 *     parameters:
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
 *               limit:
 *                 type: integer
 *                 default: 5
 *                 minimum: 1
 *                 maximum: 20
 *     responses:
 *       200:
 *         description: Showcase published
 */

module.exports = {};
