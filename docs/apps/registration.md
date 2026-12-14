# Registration app

## Purpose

Nuxt 4 SPA for participant registration, magic-link login, project management, participant invites, and attachment uploads for Coolest Projects events.

## Stack

- Nuxt 4 (SPA, `ssr: false`), Vue 3, TypeScript, Pinia, Tailwind CSS, `@nuxtjs/i18n`
- Vitest for unit/component tests
- `npm run dev` → Nuxt dev server; API at `API_BASE_URL` (default `https://api.coolestprojects.localhost:8443`)
- Fonts (Inter, League Spartan) are self-hosted from the `@fontsource` packages, imported in `assets/css/main.css` and bundled by Vite, so the app makes no request to Google Fonts

## Entrypoints

| Path / command | Role |
|----------------|------|
| `apps/registration/` | Nuxt app root |
| `npm run dev --workspace=apps/registration` | Dev server (port 3004 in Dev Container) |
| `npm run test --workspace=apps/registration` | Vitest suite |
| `npm run seed:postal-codes --workspace=apps/registration` | Regenerate `data/be-postal-codes.json` from [zipcode-belgium](https://github.com/jief/zipcode-belgium) |
| `npm run seed:dojos --workspace=apps/registration` | Regenerate `apps/api/src/seeder/be-dojos.json` from map marker titles on [coderdojobelgium.be/nl/dojos](https://coderdojobelgium.be/nl/dojos); `npm run seed-db --workspace=apps/api` loads it into `Affiliation` |

Local URL (via proxy): `https://registration.coolestprojects.localhost:8443`

Header home link is the Coolest Projects Belgium mark (`public/logo-coolest-projects-belgium.png`): 48px tall below `lg` (1024px), 80px from `lg` up. Below `lg`, nav links live in a hamburger overlay panel (logo + language switcher stay in the bar); from `lg` up the horizontal link row is shown. Tab icons are the CoderDojo Belgium pack (`favicon.ico`, 16×16, 32×32, apple-touch) in `public/`.

## Talks to

- `apps/api` at `https://api.coolestprojects.localhost:8443` — `RegistrationController`, `LoginController`, `ProjectinfoController`, `UserinfoController`, `ParticipantController`, `AppController` (`/settings`, catalogs); cross-origin with `credentials: 'include'` (API `CORS_ORIGINS`)
- API base: `API_BASE_URL` (default `https://api.coolestprojects.localhost:8443`). **Never hardcode `localhost`/`127.0.0.1` as the API origin in browser code** — `resolveApiBase()` (`utils/api-base.ts`) just trims a trailing slash from the configured base; it must not special-case a bare `localhost` hostname.
- Auth: magic-link JWT → signed httpOnly `jwt` cookie (`jwt-cookiecombo`); CSRF via `GET /csrf-token` + `x-csrf-token` on mutating requests. Client `localStorage` (`cp-auth`) is a UI session flag; `auth-verify` clears it only when `GET /userinfo` returns **401**.
- Affiliation: three radios on `UserForm` (through a CoderDojo, through another organisation, or taking part individually). Dojo names come from `GET /dojos` (`Affiliation` rows for the current event, without the `Dojo` prefix). Refresh the seed snapshot with `npm run seed:dojos`, then re-run `npm run seed-db --workspace=apps/api` (or edit Affiliations in admin). Stored on `User`/`Registration` as `via_type` + `via` (`via_type` null = not applicable).
- Attachments: multipart `POST /projectinfo/attachments`, list `GET /projectinfo/attachments`, delete `DELETE /projectinfo/attachments/:id`. Photo count cap is `GET /settings` `maxAttachments` (API default 5, matching the 3–5 photos in the rules); the upload page shows a minimum of 3 and falls back to that same max default if the field is missing.
- Participant invites: `POST /projectinfo/participant` returns `{ project_code }`; unused vouchers listed on `GET /projectinfo` as `pending` participants with `token`

## Key flows

1. **Landing / rules** — `GET /settings` drives event status (`no_event`, registration open/closed)
2. **Registration** — catalogs (`/tshirts`, `/questions`, `/approvals`, `/dojos`) + `POST /registration`; optional affiliation (`via_type` + `via`) for CoderDojo, another organisation, or taking part individually. Dojo and postal-code pickers are comboboxes (`useComboboxListbox`). Options select on `mousedown` with `preventDefault()` — the same approach as Headless UI and Downshift — so focus never leaves the input; a touch tap arrives as the synthesized `mousedown`, which the browser emits only after it has ruled the gesture out as a scroll. Do not select on `pointerup`/`touchend` and do not `preventDefault()` those: that suppresses the compatibility mouse events and breaks the reliable path. Blur does not close the list (iOS blurs the input before the tap resolves); it stays open until a pick, Escape, or a press outside (`pointerdown` + `touchend` on the document). Both fields read the typed value from the `input` event target rather than the `v-model` ref: Android keyboards hold an IME composition open for a whole word and Vue does not sync `v-model` until it ends ([vuejs/core#5580](https://github.com/vuejs/core/issues/5580)), which otherwise searched an empty string and kept the list shut. Mobile fields (`gsm`, `gsm_guardian`) accept spaces and separators (`0470 12 34 56`, `+32 470 12 34 56`) and are stored compact so they fit `STRING(13)`.
3. **Login** — `POST /login/mailToken` → `POST /login` with JWT from email link → `/project` (or `/no_project` if the user has none). Registration confirmation links use a one-shot `registrationID` JWT; after the first successful activate the pending registration row is deleted. Reusing that link returns API **409** and the login page shows “already confirmed” with the magic-link form (no session). Login links use a separate `userID` JWT from welcome mail or `POST /login/mailToken`. A link from the admin's **Log in as user** action also carries `impersonatedBy`: `POST /login` then returns it, the auth store keeps it (persisted with the session in `cp-auth`), and `ImpersonationBanner` (in both layouts) shows a banner naming the staff member, with a log-out button. A normal login replaces it; logging out or session expiry hides it.
4. **Project** — flat `OwnProjectDto` on `GET/POST/PATCH /projectinfo`; owner CRUD + participant invite list (copy invite link/token, change owner; no remove from the list); owner can transfer ownership via `POST /projectinfo/change-owner/:newOwnerId`; `DELETE /projectinfo` soft-deletes the project when no registered co-participants remain. If `GET /projectinfo/attachments` is empty, the page shows a red reminder to upload photos before `projectClosedDate`.
5. **Upload** — owner-only `/upload`; images only (JPEG/PNG/WebP/HEIC→JPEG); client normalize + XHR multipart upload with progress; list/preview/delete via `GET/DELETE /projectinfo/attachments`. Owners can delete unconfirmed photos (`confirmed` false or null); admin-confirmed files stay locked.
6. **Join via token (logged-in)** — `/token` or invite URL `/registration?token=<voucher>` calls `POST /participant` (`assignParticipant`); success → `/project`; reject if user already has a project or token invalid/used (no registration form, no email)
7. **Admin mode** — at start-up the `admin-session` plugin calls `GET /admin/session` (`useAdminSession`). When the browser also has a staff (AdminJS) session, `AdminModeBanner` (in `app.vue`) says so: registrations submitted here are activated at once without a confirmation mail. The success page then says the account is active (from the `POST /registration` response, kept in the success flash as `activated`) and offers to register another participant instead of the "check your email" text.
8. **Profile** — `/user` loads `GET /userinfo` and saves with `PATCH /userinfo` via the shared `UserForm` (`lock-email`); the email field is disabled because it is the login identity, and the API ignores email changes. GSM validation strips spaces/separators before the Belgian mobile check, same as registration.

## Out of scope / unknowns

- Attachment rename; video upload (UI and API video thumbnail path not supported)

## Status

Status: deep
