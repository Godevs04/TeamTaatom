---
name: Event points table
overview: "Add a host-selectable competition scoring mode: classic ranking (today) or a configurable multi-axis points table (views + likes + host creative scores) with editable place points and absolute/ratio ranking per axis—shipped with swagger, app, and web parity per community-events rules."
todos:
  - id: model-api
    content: Add scoringSystem/pointsConfig + creativeScore; upsert validation; creative-score route; shared scorer in leaderboard/showcase
    status: pending
  - id: swagger
    content: Document competition points config, leaderboard breakdown, creative-score, showcase fields in communitySwaggerDocs
    status: pending
  - id: clients
    content: Update app/web community API types + setCompetitionCreativeScore helper
    status: pending
  - id: app-ui
    content: Manage Event points-table editor + leaderboard/showcase/creative score UX in CommunityHub.tsx
    status: pending
  - id: web-ui
    content: Parity in community-hub.tsx (points table + hybrid + creative score)
    status: pending
  - id: verify
    content: Lint/tsc on touched files; sanity check legacy vs points_table paths
    status: pending
isProject: false
---

# Host-configurable event points table

## Locked decisions
- **Creative points**: host manually enters a numeric creative score per entry; that axis is ranked into the place-points table (same as views/likes).
- **Final ranking**: host chooses **`scoringSystem: legacy | points_table`**. Legacy keeps today’s `rankBy` / `rankMode` / judges. Points table ranks by **sum** of awarded place points across enabled axes.
- **No new notification type** for creative-score edits (host-only). Showcase publish keeps existing `community_event_showcase_published` copy/deep link.

## Product behavior

```mermaid
flowchart TD
  Host[Host Manage Event] --> Mode{scoringSystem}
  Mode -->|legacy| Classic[likes/views/judges/hybrid as today]
  Mode -->|points_table| Axes[Enabled axes]
  Axes --> Views[Views: absolute or ratio]
  Axes --> Likes[Likes: absolute or ratio]
  Axes --> Creative[Creative: host score then absolute rank]
  Views --> PlacePts[Map rank 1..N to placePoints]
  Likes --> PlacePts
  Creative --> PlacePts
  PlacePts --> Total[totalPoints = sum]
  Total --> Board[Leaderboard + Showcase]
```

**Example** (places = 3, points = 30/20/10, views absolute, likes ratio):

| Entrant | Views | Likes | View pts | Like pts | Total |
|---------|-------|-------|----------|----------|-------|
| A 10k/500 | #1 | #3 ratio | 30 | 10 | 40 |
| B 1k/500 | #3 | #2 | 10 | 20 | 30 |
| C 6k/6k | #2 | #1 | 20 | 30 | 50 |

- **Absolute**: rank by raw views or likes descending.
- **Ratio** (likes axis): rank by `likes / max(views, 1)`; (views axis ratio rarely used but allowed as `views / max(likes, 1)` for symmetry).
- Host sets **N places** (3–20) and editable **placePoints[N]** (defaults `[30,20,10]` padded/truncated).
- Ties: stable sort by engagement raw then submission id (document in swagger).

## Backend

### Model — [`CommunityEventCompetition.js`](backend/src/models/CommunityEventCompetition.js)
Add:
- `scoringSystem`: `legacy` | `points_table` (default `legacy`)
- `pointsConfig`:
  - `places` (3–20, default 3)
  - `placePoints: [Number]`
  - `views: { enabled, method: absolute|ratio }`
  - `likes: { enabled, method: absolute|ratio }`
  - `creative: { enabled }` (method always absolute by host score)

### Creative score storage
Add optional `creativeScore: Number | null` (min 0, max 100) on [`CommunityEventSubmission.js`](backend/src/models/CommunityEventSubmission.js) (host-set, not judge 1–10).

New endpoint (host/manager only):
- `PUT /api/v1/connect/events/:eventId/competition/submissions/:submissionId/creative-score` body `{ score }`
- Allowed even after freeze (same as judge score); republish showcase to refresh winners.

### Shared scorer
Extract `computeLeaderboardRows(competition, submissions, posts, likes, creativeScores)` used by both `getCompetitionLeaderboard` and `publishCompetitionShowcase` in [`communityController.js`](backend/src/controllers/communityController.js) so points logic is not duplicated.

When `scoringSystem === 'points_table'`:
1. Compute per-axis ranks for enabled axes.
2. Award `placePoints[rank-1]` (0 if outside N).
3. `metric = totalPoints`; attach breakdown `{ viewPoints, likePoints, creativePoints, totalPoints, views, likes, creativeScore }`.
4. Showcase entries store `metric` + breakdown fields.

When `legacy`: unchanged path.

### Upsert validation
[`upsertCompetition`](backend/src/controllers/communityController.js): accept/sanitize `scoringSystem` + `pointsConfig` (places length match, points ≥ 0, at least one axis enabled if points_table).

### Routes + swagger
- Wire creative-score route in [`connectRoutes.js`](backend/src/routes/connectRoutes.js) **before** param collisions are fine next to existing score route.
- Document in [`communitySwaggerDocs.js`](backend/src/routes/communitySwaggerDocs.js): competition body fields, leaderboard response breakdown, creative-score PUT, showcase entry shape.

## App + web parity

### Types / API clients
- [`frontend/services/community.ts`](frontend/services/community.ts) + [`web/lib/community-api.ts`](web/lib/community-api.ts): types for `scoringSystem`, `pointsConfig`, leaderboard breakdown; `setCompetitionCreativeScore(...)`.

### Manage Event UI
[`CommunityHub.tsx`](frontend/components/connect/CommunityHub.tsx) + [`community-hub.tsx`](web/components/connect/community-hub.tsx):
- Segment: **Classic** | **Points table**
- Points table editor: places stepper, editable point rows, axis toggles, method pickers (absolute/ratio) for views/likes, creative toggle
- Presets chip: “Top 3 · 30/20/10” and “Top 5 · 50/30/20/10/5”
- Save via existing `upsertEventCompetition`

### Leaderboard / competition modal
- Show total + compact breakdown (V/L/C pts) when points_table.
- Host action: set creative score (number pad / alert) next to existing judge star when creative axis enabled.
- Showcase cards show total points when published under points_table.

### Web Manage parity
Add hybrid + points-table controls so web matches app (web currently lags on hybrid).

## Checklist (community-events rule)
1. Models → controller → routes → swagger
2. No new push type; showcase notif unchanged
3. App + web hubs + both API clients
4. Lint/tsc clean on touched files
5. Cover: host vs member (only host sets config/creative), app vs web, freeze then creative update then republish, empty axes validation, places outside N get 0 pts

## Out of scope (v1)
- PDF sports W-D-L / cricket-football rules (inspiration only for table/awards UX)
- Per-axis different place-point tables (one shared placePoints array)
- Auto creative scoring from AI