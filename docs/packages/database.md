# Database package

## Purpose

Shared Sequelize-TypeScript models for Coolest Projects. Consumed by `apps/api` (NestJS) and `apps/admin` (AdminJS). Single source of truth for the MySQL schema shape.

## Stack

- `sequelize-typescript`, `bcrypt` (password hashing)
- TypeScript, compiled to `dist/`
- Peer usage: `@nestjs/sequelize`, `@adminjs/sequelize`

## Entrypoints

| Path / command | Role |
|----------------|------|
| `packages/database/src/models/` | Model definitions |
| `packages/database/src/index.ts` | Public barrel exports |
| `npm run build --workspace=packages/database` | Compile (required before API/admin dev) |

Build output: `packages/database/dist/`.

## Talks to

- MySQL (via consumer apps' Sequelize connections)
- Not imported by frontends (`voting`, static sites)

## Model map

Most domain models extend `BaseEventModel` (adds `eventId` FK to `Event`). `Event` and `Account` are top-level.

| Model | Extends | Role |
|-------|---------|------|
| `Event` | `Model` | Event config, dates, limits, floorplan |
| `Account` | — | Admin/staff accounts (AdminJS auth) |
| `User` | `BaseEventModel` | Participant user (`postalcode`, `municipality_name`, `tshirtId`, `via` / `via_type` affiliation, profile fields) |
| `Registration` | `BaseEventModel` | Registration record (`via` / `via_type` copied to User on activate) |
| `Project` | `BaseEventModel` | Submitted project (`name` 100, `description` 4000, `type` 100, `internalInformation` 2000 — same public field lengths as `Registration.project_*`; `deletedAt` soft-delete) |
| `UserProject` | `BaseEventModel` | User↔project link, voucher, owner flag (`deletedAt` soft-delete) |
| `Question` | `BaseEventModel` | Registration question |
| `QuestionTranslation` | — | Question i18n |
| `QuestionRegistration` | — | Question answers on registration |
| `QuestionUser` | — | Question answers per user |
| `Tshirt` | `BaseEventModel` | T-shirt option |
| `TshirtGroup` | `BaseEventModel` | T-shirt grouping |
| `TshirtTranslation` | — | T-shirt i18n |
| `TshirtGroupTranslation` | — | Group i18n |
| `Vote` | `BaseEventModel` | Cast vote |
| `VoteCategory` | `BaseEventModel` | Voting category |
| `Attachment` | `BaseEventModel` | Project file attachment |
| `Certificate` | `BaseEventModel` | Certificate record |
| `Award` | `BaseEventModel` | Award |
| `Message` | `BaseEventModel` | Messages |
| `EmailTemplate` | `BaseEventModel` | Email templates |
| `EventTable` | `BaseEventModel` | Event table/seating |
| `Affiliation` | `BaseEventModel` | CoderDojo catalog (`name` without the `Dojo` prefix); served as `GET /dojos` |
| `Log` | `Model` | AdminJS audit trail (`@adminjs/logger`): action, resource, account, record, JSON `difference` |
| `PresentationSlide` | `BaseEventModel` | Admin-authored slide config (Handlebars `body`, `dataSource`/`cardinality`, `order`, `time`) |
| `PresentationCheckin` | — | Last-seen heartbeat per presentation device, keyed by `(accountId, ipAddress)`; upserted by `POST /presentation/heartbeat` |

Exports are listed in `packages/database/src/index.ts`.

## Key flows

### Event scoping

`BaseEventModel.eventId` scopes most records to an `Event`. AdminJS filters resources by `currentAdmin.eventId`.

### Registration data

`User` + `Registration` + `QuestionRegistration` / `QuestionUser` + optional `Tshirt` selections. Optional affiliation is `via_type` (`dojo` \| `other` \| null) plus `via` (dojo name without the `Dojo` prefix, or free-text organisation). Null `via_type` is the not-applicable choice. Known dojo names live in `Affiliation` for the event; registration and profile updates reject unknown dojo names.

### Project + voting

`Project` ← `UserProject` (voucher GUID, `isOwner`) → `Vote` in `VoteCategory`. Soft-deleted projects (`Project.deletedAt`) and memberships (`UserProject.deletedAt`) are excluded from active registration, join, and voting paths.

### Admin access

`Account` model used by AdminJS with role-based resource access in `apps/admin`.

### Schema changes (models + views)

| Change | Developer edits | Applied on |
|--------|-----------------|------------|
| Table/column | `packages/database/src/models/*.ts` | API boot when `DB_SYNC_ALTER=true` (Level27 test + prod) or `DB_SYNCHRONIZE=true` (Dev Container) |
| Drop a table / delete its files | Remove the model, then add an idempotent `build_tools/db-migrations/*.cjs` (see [build-tools.md](../build-tools.md)) | `node apply-views.cjs` during **api** deploy (before restart) |
| SQL view | `apps/admin/src/components/admin/SQL-data/*` + AdminJS column defs in `apps/admin/src/index.ts` | `node apply-views.cjs` during **api** deploy (before restart) |

Level27 uses `NODE_ENV=production`; schema flags are explicit (`DB_SYNC_ALTER`, `DB_SYNCHRONIZE`), not tied to `NODE_ENV`.

Deploy does not overwrite remote `.env`. Add `DB_SYNC_ALTER=true` to existing api-dev and api-prod `.env` once. See [build-tools.md](../build-tools.md).

### TypeScript class fields

`packages/database/tsconfig.json` sets `useDefineForClassFields: false` (ES2022 would otherwise default to `true`). Emitting real instance fields shadows sequelize-typescript getters — association access like `question.translations[0]` then returns `undefined` and catalog endpoints 500. Prefer `declare` on model properties when adding fields.

### Tests

`npm test --workspace=packages/database` builds the package and runs `test/*.test.cjs` with Node's built-in test runner against `dist/` (what `api` and `admin` actually import). No database is needed: the tests register every exported model on an unconnected Sequelize instance to catch broken decorators/associations, and cover `Account` password hashing, `User` field validation and `Registration.overdue`.

## Out of scope / unknowns

- Hand-written Umzug migration files for routine column adds (use `DB_SYNC_ALTER` instead)
- Model validation rules beyond Sequelize column definitions
- Indexes and performance tuning

## Status

Status: deep
