# Voting app

## Purpose

Nuxt 4 SPA for Coolest Projects Belgium jury voting. Jurors log in, pick project languages to review, score one random unrated project at a time (with skip), and see a finished screen when no projects remain for the current language filter.

Converted from the legacy [coolestproject-voting](https://github.com/CoolestProjectsBelgium/coolestproject-voting) Nuxt 2 app; same flow, Nuxt 4 + Tailwind (registration-style shell), backed by the monorepo API.

## Stack

- Nuxt 4, Vue 3, TypeScript (SPA: `ssr: false`)
- Tailwind CSS — same design tokens as registration (`primary` `#00AEA9`, `AppHeader` / `AppFooter` shell)
- Pinia with persisted state (`language`, `project`, `auth`, `votingSession` stores)
- Vitest (`@nuxt/test-utils`)
- Fonts (Inter, League Spartan) are self-hosted from the `@fontsource` packages, imported in `assets/css/main.css` and bundled by Vite, so the app makes no request to Google Fonts

## Entrypoints

| Path / command | Role |
|----------------|------|
| `apps/voting/pages/login.vue` | Jury username/password login |
| `apps/voting/pages/language.vue` | Project language filter (`nl`, `fr`, `en`) |
| `apps/voting/pages/index.vue` | Score / skip current project |
| `apps/voting/pages/finished.vue` | All projects voted for current filter |
| `apps/voting/composables/useAuth.ts` | Login session (Pinia JWT) |
| `apps/voting/components/VotingTimerBar.vue` | Sticky voting countdown (upcoming / open / closed) |
| `apps/voting/components/VotingMessageBanner.vue` | Staff broadcast messages from SSE |
| `apps/voting/composables/useVotingSse.ts` | Fetch-based SSE client (Bearer auth) |
| `apps/voting/nuxt.config.ts` | Nuxt configuration |
| `npm run dev --workspace=apps/voting` | Dev server (port 3005 in Dev Container) |

Local URL (via proxy): `https://voting.coolestprojects.localhost:8443`

## Talks to

- `apps/api` — `VotingController` at **root paths** (no `/voting` prefix):
  - `POST /auth/login` — body `{ username, password }` → `{ jwt }`
  - `GET /auth/user` — Bearer JWT → `{ id, email, eventId, votingStartDate, votingEndDate }`
  - `POST /auth/logout`
  - `GET /languages` → `[{ id, text }]`
  - `GET /projects?languages=<json>&skipProject=<json>` → project DTO or `{ message: 'finished' }`
  - `POST /projects/:projectId` — body `[{ id, value }]`
  - `GET /sse` — Server-Sent Events stream (Bearer JWT); see [SSE](#sse) below
- CSRF: `GET /csrf-token` + `x-csrf-token` on mutating requests; `credentials: 'include'`
- API base: `NUXT_PUBLIC_API_BASE_URL` (default `https://api.coolestprojects.localhost:8443`). On `https://voting.coolestprojects.localhost:8443` dev, the app calls the API same-origin (TLS proxy + Nitro server routes forward `/csrf-token`, `/auth`, `/languages`, `/projects`, `/sse` → port 3001). **Never hardcode `localhost`/`127.0.0.1` as the API origin in browser code** — `resolveApiBase()` (`utils/api-base.ts`) always resolves to the full `NUXT_PUBLIC_API_BASE_URL` domain, or same-origin on the app's own proxy host; it must not special-case a bare `localhost` hostname.
- Does not import `packages/database` directly

## Key flows

### Login

Jury account (`account_type: 'jury'`) posts credentials to `POST /auth/login`. JWT is stored in Pinia (`auth` store, persisted). Global middleware redirects unauthenticated users to `/login`.

Seeded dev login: `jury` / `jury` (see `apps/api` seeder). Six test projects are linked to event tables (`en`, `nl`, `fr`); select languages on `/language` before voting.

### Language filter

`GET /languages` lists `nl` / `fr` / `en`. Selection is persisted; changing languages clears the in-progress project so the next fetch uses the new filter.

### Vote loop

`GET /projects` returns the next random unrated project for the active event (fewest votes first). Skip sends `skipProject` with the current `project_id`. Submit posts category scores, then loads the next project. `{ message: 'finished' }` redirects to `/finished`.

Current project is persisted in Pinia so a browser refresh does not fetch a different project mid-review.

### Voting timer and SSE

After login, `GET /auth/user` hydrates `votingStartDate` / `votingEndDate` into the `votingSession` store. A sticky **VotingTimerBar** below the header shows three phases:

- **Upcoming** — countdown until `votingStartDate`
- **Open** — countdown until `votingEndDate`; score submission enabled
- **Closed** — submit form hidden; inline notice on the vote page

The app opens `GET /sse` via a fetch-based client (`useVotingSse`) because `EventSource` cannot send `Authorization: Bearer`. SSE event types (see `apps/api/src/dto/votingevent.dto.ts`):

| `type` | Payload | UI effect |
|--------|---------|-----------|
| `timer` | `startDate`, `endDate` (ISO) | Updates countdown bar |
| `message` | `message` (string) | Dismissible `VotingMessageBanner` |

Staff can publish events with `POST /` on the API (admin cookie). AdminJS exposes start/stop controls and a message composer on
the Voting overview page; these use the scoped `/admin/voting/*` routes and publish the same SSE event types.

## Out of scope / unknowns

- PWA / offline install
- Awards assignment UI
- Production `CORS_ORIGINS` for `voting-dev` / `voting-prod` hostnames (Level27 infra; not in this repo's compose)

## Status

Status: deep
