# Pinned and held-back dependencies

Read this page before upgrading a dependency. Each package listed here is pinned or held back on purpose: a normal upgrade breaks something, and often the build and tests won't catch it. Every entry says why it is held back, where the pin lives, and when to revisit it.

Dependabot is configured to match: `.github/dependabot.yml` ignores the updates that would break these, with a comment that points here.

## Summary

| Package | Held at | Where | Breaks if upgraded | Revisit when |
|---------|---------|-------|--------------------|--------------|
| `recharts` | 2.x (2.15.4) | `apps/admin/package.json` | Admin dashboard and voting pages crash in the browser | AdminJS ships Redux 5 (AdminJS 8) |
| Anything that needs Redux 5, Redux Toolkit 2, react-redux 9, React 19 or React Router 7 in admin custom components | not installed | — | Same kind of browser crash | AdminJS upgrades those globals |
| `http-cookie-agent` | 8.0.0 | root `package.json` `overrides` | Admin does not start (crash at boot) | A fixed 8.x is released, or `axios-cookiejar-support` moves to 9 |
| `@nestjs/common`, `@nestjs/core` | ^12.6.3 via `overrides` | root `package.json` `overrides` | `npm install` fails with ERESOLVE (`nestjs-command` allows only up to 11) | `nestjs-command` is replaced, or it allows NestJS 12 |
| `tinymce` | 6.x | `.github/dependabot.yml` ignore | AdminJS's design system only accepts TinyMCE 5–6 | See [dependency-vulnerabilities.md](dependency-vulnerabilities.md#tinymce--accepted-risk) |
| `eslint-plugin-react` | 7.x, shimmed | `apps/admin/eslint.config.mjs` | Lint crashes under ESLint 10 without `fixupConfigRules` | The plugin supports ESLint 10; then remove the shim |

## AdminJS custom components use AdminJS libraries

This is the limitation most likely to bite again, because the build, lint and tests all pass and the failure only shows in the browser.

AdminJS 7 bundles our custom components (`apps/admin/src/components/**/*.tsx`) with Rollup and does **not** include these imports in our bundle. It swaps them for the copies AdminJS already loads on the page:

| Import in our code | Becomes | Version provided |
|--------------------|---------|------------------|
| `react` / `react-dom` | `React` / `ReactDOM` | 18.3 |
| `redux` | `Redux` | 4.2 |
| `react-redux` | `ReactRedux` | 8.1 |
| `react-router` / `react-router-dom` | `ReactRouter` / `ReactRouterDOM` | 6.30 |
| `prop-types`, `react-feather`, `adminjs`, `@adminjs/design-system`, `@adminjs/design-system/styled-components` | AdminJS globals | the AdminJS versions |

The list is `AssetBundler.DEFAULT_GLOBALS` in `node_modules/adminjs/lib/backend/bundler/utils/asset-bundler.js`. The versions are the ones in `package-lock.json` under `adminjs`.

So any library we use in a custom component runs against **those** versions, whatever its own `package.json` asks for. If it needs a newer one, it fails at runtime with an error from inside `components.bundle.js`.

**What happened (December 2026):** #47 upgraded `recharts` to 3. Recharts 3 uses Redux Toolkit 2, which calls `redux.isAction`, a Redux 5 function. Our bundle got AdminJS's Redux 4, and every page with a chart failed with `TypeError: Kt.isAction is not a function`. #55 went back to recharts 2.15.4.

**Before adding or upgrading a library used in admin `.tsx` components:**

1. Check its dependencies and peer dependencies (`npm view <pkg>@<version> dependencies peerDependencies`) against the table above. Redux Toolkit 2, Redux 5, react-redux 9, React 19 and React Router 7 are all incompatible.
2. Build the bundle the way the deploy does, and open the pages that use it in a browser with the console open:
   - Dev server: restart admin (see [local-setup.md](local-setup.md)), wait for `Finish bundling`, then open the pages.
   - Deploy bundle: pack the admin app with `build_tools/lib/pack.mjs` (see [build-tools.md](build-tools.md)) and inspect `frontend/assets/components.bundle.js`.
3. Import Recharts from `recharts/es6/...`, never from the package root. Otherwise Rollup pulls in the CommonJS build and that crashes too (see [apps/admin.md](apps/admin.md)).

## Overrides and the deploy

The root `package.json` `overrides` apply in the monorepo, and the deploy copies them into each staged app (`readRootOverrides` in `build_tools/lib/pack.mjs`). That matters because the deploy installs each app without the monorepo lockfile: without the overrides, it would get the newest versions in range, including broken releases. See [build-tools.md](build-tools.md#apps).

So a pin that must also hold on Level27 goes in the root `overrides`, not only in an app's `package.json`.

- **`http-cookie-agent` 8.0.0.** 8.0.1 (2026-12-12) has an ESM build that imports files without extensions. `axios-cookiejar-support` 7 (used by `apps/admin/src/api/nest-api-client.ts`) then fails at boot with `does not provide an export named 'HttpCookieAgent'`. Lift the pin when a fixed 8.x is out, after checking that admin starts from a packed build.
- **`@nestjs/common` / `@nestjs/core` ^12.6.3.** `nestjs-command` 3.1.5 is unmaintained and declares NestJS 6–11 as peers. It works with 12; the override lets npm install it and keeps a single NestJS copy in the tree. Keep the override in step when NestJS moves.

## Adding an entry

When you pin or hold back a dependency:

1. Put the pin where it actually applies (root `overrides` if it must reach the deploy).
2. Add a Dependabot `ignore` if Dependabot would otherwise keep proposing the update, with a comment linking here.
3. Add a row to the summary table, plus a section if the reason needs more than a sentence.
4. Remove the entry when the pin is lifted.
