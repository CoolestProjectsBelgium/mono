# Documentation hub

Source of truth for Coolest Projects monorepo architecture and per-package orientation.

**Agents:** start at [AGENTS.md](../AGENTS.md), then open the page for the area you are editing.

## Cross-cutting

- [gebruikers/](gebruikers/README.md) — gebruikershandleiding in het Nederlands per persona (deelnemers, ouders, jury, bezoekers, organisatoren)
- [architecture.md](architecture.md) — monorepo map, dependencies, key flows
- [local-setup.md](local-setup.md) — Dev Container and local URLs
- [build-tools.md](build-tools.md) — Level27 publish CLI (`build_tools/`)
- [email-templates/](email-templates/README.md) — canonical copy for core participant emails (en/nl/fr)
- [unused-code.md](unused-code.md) — unused-code audit punch list
- [../SECURITY.md](../SECURITY.md) — security policy: how to report a vulnerability, scope, testing rules
- [dependency-vulnerabilities.md](dependency-vulnerabilities.md) — dependency audit: open advisories, accepted risks and hardening steps
- [dependency-pins.md](dependency-pins.md) — **read before upgrading dependencies**: what is pinned or held back and why (e.g. no Recharts 3 or Redux 5 in admin components)

## Apps

| App | Doc | Status |
|-----|-----|--------|
| API | [apps/api.md](apps/api.md) | deep |
| Admin | [apps/admin.md](apps/admin.md) | deep |
| Voting | [apps/voting.md](apps/voting.md) | deep |
| Registration | [apps/registration.md](apps/registration.md) | deep |
| Event guide | [apps/eventguide.md](apps/eventguide.md) | deep |
| CDJ web INT gallery | [apps/cdj-web-int.md](apps/cdj-web-int.md) | stub |
| Presentation | [apps/presentation.md](apps/presentation.md) | deep |

## Packages

| Package | Doc | Status |
|---------|-----|--------|
| Database | [packages/database.md](packages/database.md) | deep |
