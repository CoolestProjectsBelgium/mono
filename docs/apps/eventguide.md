# Event guide app

## Purpose

Nuxt 4 SPA for Coolest Projects Belgium attendees on event day: browse all projects in a sorted list or on an interactive floor-plan map. Ports the legacy `projectview_list` + `projectview_map` from [coolestproject-backend/website](https://github.com/CoolestProjectsBelgium/coolestproject-backend/tree/2024/website).

## Stack

- Nuxt 4, Vue 3, TypeScript (SPA: `ssr: false`)
- Tailwind CSS — same design tokens as registration/voting (`primary` `#00AEA9`, shared shell components)
- Pinia for caching project data between list ↔ map navigation
- Leaflet (`L.CRS.Simple`) for the venue floor plan
- Vitest (`@nuxt/test-utils`)
- Fonts (Inter, League Spartan) are self-hosted from the `@fontsource` packages, imported in `assets/css/main.css` and bundled by Vite, so the app makes no request to Google Fonts

## Entrypoints

| Path / command | Role |
|----------------|------|
| `apps/eventguide/pages/index.vue` | Project list (current event) |
| `apps/eventguide/pages/map.vue` | Interactive map (current event) |
| `apps/eventguide/pages/event/[eventId]/index.vue` | Project list for a specific event |
| `apps/eventguide/pages/event/[eventId]/map.vue` | Map for a specific event |
| `apps/eventguide/composables/useEventguideProjects.ts` | Fetches project data from API |
| `apps/eventguide/composables/useFloorplanMap.ts` | SVG table bounds + map layer helpers |
| `npm run start:dev --workspace=apps/eventguide` | Dev server (port 3002 in Dev Container) |
| `npm run test --workspace=apps/eventguide` | Vitest suite |

Local URL (via proxy): `https://eventguide.coolestprojects.localhost:8443`

## Talks to

- `apps/api` — `EventguideController` at `/eventguide/*` (public, no auth):
  - `GET /eventguide/projects` — current active event (via `InfoInterceptor`)
  - `GET /eventguide/events/:eventId/projects` — explicit event (including past events)
  - `GET /eventguide/floorplans/:filename` — processed floor plan SVG from `UPLOAD_ROOT/floorplans/`
  - `GET /eventguide/attachments/:attachmentId/thumbnail` — confirmed project photo (served when the attachment is confirmed; falls back to the original file if the thumbnail is missing on disk)
- API base: `NUXT_PUBLIC_API_BASE_URL` (default `https://api.coolestprojects.localhost:8443`). On `https://eventguide.coolestprojects.localhost:8443` dev, Nitro proxies `/eventguide/**` → port 3001. **Never hardcode `localhost`/`127.0.0.1` as the API origin in browser code** — `resolveApiBase()` (`utils/api-base.ts`) always resolves to the full `NUXT_PUBLIC_API_BASE_URL` domain, or same-origin on the app's own proxy host; it must not special-case a bare `localhost` hostname.
- Does not import `@coolestprojects/database` directly

## Key flows

### Event selection

- `/` and `/map` use the API active event (date window in `InfoInterceptor`).
- `/event/:eventId` and `/event/:eventId/map` load a specific event by ID (for archives or staff testing).

### Project list

Fetches `EventguideProjectsResponse` (`event` metadata + `projects[]`). The API returns **only projects with a table assignment** (`tableNumber` parsed from `EventTable.name`); unassigned projects are omitted from both list and map payloads. Projects are sorted by table number. Accordion rows show language badge, photo-consent icon, participants, description, and optional thumbnail (`object-contain`). “Show on map” opens a modal highlighting the table on the SVG floor plan.

### Map view

Leaflet loads the active floor plan from `GET /eventguide/floorplans/:filename` (path returned as `event.floorplanPath`, e.g. `eventguide/floorplans/cp2025_zaal.svg`). The API also returns `event.floorplanVersion` (file mtime) so the map can append `?v=` and avoid stale browser caches after an admin re-upload overwrites the same filename.

Staff upload Visio SVG exports via Admin → **Floor plans**; the AdminJS handler proxies to `POST /admin/floorplans` on the API, which auto-processes into `table_XX` groups and stores under `UPLOAD_ROOT/floorplans/` on the **API server** (not the admin host). Clickable table polygons are measured from each `table_XX` group's geometry in SVG viewBox units (text labels are ignored; Visio `width`/`height` in inches is not used for hit-testing).

### Project deep links

`?project=<id>` on a list or map page opens one project. Presentation slides use it in their QR codes (see [api.md](api.md#slide-qr-codes-and-event-guide-links)), so a visitor scanning one lands on that project:

- **List** (`/event/<eventId>?project=<id>`, also `/?project=<id>`): the project's entry is expanded and scrolled into view (`ProjectList`'s `focusProjectId`).
- **Map** (`/event/<eventId>/map?project=<id>`): once the floor plan is drawn, the map zooms to the project's table and opens its details (`ProjectMap`'s `focusProjectId`, applied once).

On Level27 the guide is static files, so only generated pages exist (`/`, `/map`). `public/.htaccess` hands every other path to the SPA shell (`200.html`), which resolves `/event/<id>` and the deep links in the browser. Real files are served as is, and missing `/_nuxt/` files stay 404.

`parseProjectQuery` (`utils/project-query.ts`) accepts only a positive integer. An unknown or unlisted project, such as one without a table, is ignored and the page opens as usual.

### Photo consent

`agreedToPhoto` is `true` only when every registered participant (owner + co-participants) has a `QuestionUser` row for the `"Agree to Photo"` question. The consent icon reflects that flag. A **confirmed** project photo may still be shown in the list or map detail sheet when `agreedToPhoto` is `false`; unconfirmed uploads are never exposed.

### Map project detail

Tapping a table polygon (or a search result) opens `ProjectDetailSheet` — a bottom sheet on mobile and a centered dialog on desktop — with a large `object-contain` photo, language badge, consent icon, participants, and description. Leaflet popups are not used.

## Out of scope / unknowns

- Staff planning grid, presentation modes, QR codes, `projects.json` export
- UI copy is English for v1 (no `@nuxtjs/i18n` yet)
- SMS public voting links in map popups

## Status

Status: deep
