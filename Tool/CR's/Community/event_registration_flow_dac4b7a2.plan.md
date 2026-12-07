---
name: Event registration flow
overview: "Align event registration with the product flowchart: multi-step Register → review → Join Competition for individual/group/both, allow inviting any TAATOM user with community auto-join or admin approval, defer team registration until the captain finalizes, and keep invite cancel/replace captain-owned until the event starts."
todos:
  - id: backend-invite-community
    content: Allow non-member invites; acceptTeamInvite community auto-join / pending approval; pendingCommunityApprovalIds + follow accept/reject hook
    status: in_progress
  - id: backend-join-competition
    content: Stop auto-register on roster complete; add POST join-competition + serialize canJoinCompetition
    status: pending
  - id: backend-cancel-gates
    content: Captain-only cancel/replace; startsAt/registrationClosed on cancel; swagger + communityFeatures tests
    status: pending
  - id: ui-registration-wizard
    content: "Mobile + web Register wizard: both chooser, individual review+agree, group name/invite/roster, Join Competition"
    status: pending
  - id: ui-invite-search-cancel
    content: Global user search for invites; per-invite cancel + replace; disable after start; sync notification deep links
    status: pending
isProject: false
---

# Event registration flow (Individual / Group / Both)

## Current vs desired

Most APIs already exist in [`backend/src/controllers/communityController.js`](backend/src/controllers/communityController.js) (`registerForEvent`, `createEventTeam`, `acceptTeamInvite`, `cancelTeamInvite`, `replaceTeamInvites`) and are wired in mobile/web CommunityHub. Gaps vs your flowchart:

| Spec | Today |
|---|---|
| Register opens a review / chooser flow, then **Join Competition** | One-tap Register / Create team |
| Invite **any TAATOM user** | Invitees must already be community members (`searchCommunityMembers`) |
| On accept: public auto-joins community; private/followers wait for admin | Accept requires existing membership |
| Captain taps **Join Competition** after roster + approvals | Team auto-registers when last invite is accepted |
| Cancel invite anytime before start (sender only); then replace | Cancel/replace APIs exist (admins can manage too); cancel has no `startsAt` gate; UI is **bulk cancel only** on the events **list** card |
| Competition details + agreement before join | No review / agreement step |
| Team manage + Join Competition on detail / entries screen | Forming status text only on detail; Cancel / Fresh invites / Withdraw / Join Competition missing there |

Defaults used in this plan: agreement is a **UI checkbox only** (not persisted); cancel/replace invites are **captain-only** (community admins keep `withdraw`); ship **mobile + web**.

```mermaid
flowchart TD
  Register[Register] --> ModeCheck{participationMode}
  ModeCheck -->|both| Chooser[Choose Individual or Group]
  ModeCheck -->|individual| IndivFlow[Show username + details + agree]
  ModeCheck -->|group| GroupFlow[Name + invite members]
  Chooser --> IndivFlow
  Chooser --> GroupFlow
  IndivFlow --> JoinIndiv[Join Competition]
  JoinIndiv --> RegAPI[POST register]
  GroupFlow --> CreateTeam[POST create team]
  CreateTeam --> Accepts[Members accept invites]
  Accepts --> CommCheck{Community access}
  CommCheck -->|public or already member| OnRoster[On team roster]
  CommCheck -->|private or followers| PendingFollow[Pending ConnectFollow]
  PendingFollow -->|admin approves| OnRoster
  OnRoster --> Ready{Roster full and no pending}
  Ready -->|yes| JoinGroup[Captain Join Competition]
  JoinGroup --> Finalize[POST join-competition]
```

## Backend

### 1. Invite any TAATOM user + community gate on accept

In `createEventTeam` / `replaceTeamInvites` ([`communityController.js`](backend/src/controllers/communityController.js) ~3144 and ~3588): remove the “must already be a community member” check; keep “must be a real user”, not self, not on another team / solo reg for this event.

Extend [`CommunityEventTeam`](backend/src/models/CommunityEventTeam.js) with `pendingCommunityApprovalIds: [ObjectId]` (users who accepted the invite but are waiting on community follow approval).

Rewrite `acceptTeamInvite`:
- Always allow accept while registration is open (existing `isEventRegistrationClosed` guard stays).
- If already a member (`assertCommunityMember`): move invitee `pendingInviteIds` → `memberIds` (current behavior).
- Else if page `type === 'public'`: create/activate `ConnectFollow`, then add to `memberIds`.
- Else (`private` or `followers`): create/restore pending `ConnectFollow`, move invitee to `pendingCommunityApprovalIds`, notify page owner (reuse connect follow-request copy + deep links). Do **not** add to `memberIds` yet.

Hook [`acceptFollowRequest` / reject](backend/src/controllers/connectController.js) (~1497+): when a pending follow for a page is accepted/rejected, find teams with that user in `pendingCommunityApprovalIds` for that page; on accept → `memberIds` + recompute completeness; on reject → drop pending + expire invite notification.

**Do not** auto-create `CommunityEventRegistration` when the roster becomes complete (remove that block in `acceptTeamInvite` ~3291–3365). Completeness only means the team is ready for the captain to finalize.

### 2. Explicit team “Join Competition”

Add `POST /api/v1/connect/event-teams/:teamId/join-competition` (captain only; registration still open):
- Require `computeTeamComplete(team)`, empty `pendingInviteIds` and `pendingCommunityApprovalIds`, status not `withdrawn`.
- Create team `CommunityEventRegistration` (reuse private-event host-approval path if `event.visibility === 'private'`).
- Mark team `status: 'active'`, add members to event chats, return registration payload.

Expose on serialized team / event: `canJoinCompetition`, `pendingCommunityApprovalIds` (or counts), invite pending flags so UI can enable/disable the button.

### 3. Invite cancel / replace rules

- `cancelTeamInvite`: add `isEventRegistrationClosed` / `registrationOpen` gate (same message as other reg endpoints). Restrict actor to **captain only** (update `canManageTeamInvites` usage or a captain-only helper for cancel/replace). Keep per-user cancel (`body.userId`) and cancel-all.
- `replaceTeamInvites`: same captain-only + existing start gate; allow non-member invitees (same as create).
- After start: create / accept / cancel / replace / join-competition all blocked.

### 4. Tests + docs

Update [`backend/src/__tests__/communityFeatures.test.js`](backend/src/__tests__/communityFeatures.test.js) and swagger in [`communitySwaggerDocs.js`](backend/src/routes/communitySwaggerDocs.js) / route in [`connectRoutes.js`](backend/src/routes/connectRoutes.js) for join-competition, non-member invites, community-approval pending, and captain-only cancel.

## Mobile + Web UI

Primary surfaces: [`frontend/components/connect/CommunityHub.tsx`](frontend/components/connect/CommunityHub.tsx), [`web/components/connect/community-hub.tsx`](web/components/connect/community-hub.tsx), APIs in [`frontend/services/community.ts`](frontend/services/community.ts) and [`web/lib/community-api.ts`](web/lib/community-api.ts).

### Registration wizard (opened by Register)

Replace one-tap register/create with a modal/sheet:

1. **Both** only: first step chooses Individual vs Group.
2. **Individual**: show signed-in username; competition details from existing fields (title, description, schedule/timezone, mode, team size if relevant, allowed media / entry quota); agreement checkbox; **Join Competition** enabled only when agreed → calls existing `registerForEvent`.
3. **Group**: group name + invite picker. Switch search from `searchCommunityMembers` to global user search ([`searchUsers`](frontend/services/profile.ts) / web equivalent), excluding self. Create team via existing API. After create, same sheet (or event detail) shows roster: accepted / invite pending / community approval pending; per-invite **Cancel** (captain); **Fresh invites** / add replacement after cancel. **Join Competition** disabled until `canJoinCompetition`; then call new finalize endpoint.

Mirror Register / Create team / roster management / **Join Competition** on both the **events list card** and the **entries/detail** panel (today cancel/fresh/withdraw only exist on the list card). Prefer **per-invitee cancel** (`cancelEventTeamInvite(teamId, { userId })`) with optional cancel-all; keep Fresh invites for replacements. When `registrationClosed`, hide Register and disable invite cancel/replace/join.

### Notifications

Keep team-invite push + in-app copy/deep links in sync. Extend cancel / community-join-request paths so invitees and captains see coherent status (pending community approval vs cancelled). No new notification types unless existing follow-request / team-invite metadata cannot carry `teamId` / `eventId`.

## Out of scope

- New event fields for “prizes” / formal rules (show description + schedule + entry rules that already exist).
- Changing global `followPage` so all `followers` pages require approval (only the team-invite accept path treats `followers` like private).
- Host join-request approval after start (separate from this flowchart).
