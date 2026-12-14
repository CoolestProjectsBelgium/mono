# Security policy

Coolest Projects Belgium is run by volunteers of [CoderDojo Belgium](https://www.coderdojobelgium.be). The applications in this repository process personal data of **children and their parents**: names, birth dates, contact details, photos and project information. Reports that help protect that data are very welcome, and we ask that you handle them with matching care.

## Reporting a vulnerability

**Do not open a public GitHub issue, pull request or discussion for a security problem.**

Report it privately in one of these ways:

1. **Preferred:** use [**Report a vulnerability**](https://github.com/CoolestProjectsBelgium/mono/security/advisories/new) on this repository's Security tab. Only the maintainers can see the report, and we can discuss it and prepare the fix with you there.
2. If you don't have a GitHub account, email **info@coderdojobelgium.be** with the subject line `SECURITY: <short summary>`.

Please include:

- the affected application and URL (see [Scope](#scope)), or the file and commit in this repository;
- what an attacker could do, and what access they need (none, a participant account, a jury or admin account);
- steps to reproduce, or a proof of concept;
- whether you accessed, changed or kept any personal data while testing (see [Testing rules](#testing-rules));
- how you would like to be credited, if at all.

Write in English, Dutch or French.

## What to expect

We are a volunteer team, so we give realistic targets rather than guarantees:

| Step | Target |
|------|--------|
| Acknowledge your report | within 5 working days |
| First assessment (confirmed or not, severity) | within 14 days |
| Fix for a critical or high issue on the live sites | as fast as we can, usually within 30 days |
| Keep you informed | at least every 14 days until it is resolved |

We will tell you when the fix is live. We ask you to keep the issue private until then, or for 90 days after your report, whichever comes first. If we need longer, we will explain why and agree a date with you.

We are happy to credit you in the release notes or the fixing pull request, unless you prefer to stay anonymous. We cannot offer a bug bounty.

## Scope

**In scope**

| Target | Address |
|--------|---------|
| Registration site | `registration.coolestprojects.be` |
| Jury voting app | `voting.coolestprojects.be` |
| Event guide | `eventguide.coolestprojects.be` |
| Admin panel | `admin.coolestprojects.be` |
| API | `api.coolestprojects.be` |
| Test environment | the `-dev` variants of the hosts above, e.g. `registration-dev.coolestprojects.be` |
| Source code | this repository: the apps in `apps/`, `packages/database`, the deploy tooling in `build_tools/` and the GitHub Actions workflows |

Prefer the test environment for anything beyond a simple check: it runs the same code without the real participants' data.

**Out of scope**

- Denial of service, load or stress testing, and rate-limit findings without a security impact.
- Social engineering or phishing of organisers, volunteers, participants or parents.
- Physical attacks, including on the Raspberry Pi displays at the event venue.
- Third-party services and websites we don't run from this repository, such as the hosting provider's control panel, email providers and the CoderDojo Belgium website.
- The **Dev Container** setup in `.devcontainer/`. Its certificates and private keys, including the local CA, are deliberately committed for local development only and are never used in the test or production environments. Never add that CA to your system or browser trust store.
- Reports produced only by automated scanners, without a demonstrated impact.
- Missing security headers or cookie flags without a working exploit.
- Known issues already documented in [docs/security-assessment-2026-09.md](docs/security-assessment-2026-09.md) and [docs/dependency-vulnerabilities.md](docs/dependency-vulnerabilities.md), unless you show they are more serious than described there.

## Testing rules

To protect the children and families whose data is in these systems:

- **Use only accounts you created yourself**, ideally on the test environment. Never log in as, or try to reach the data of, a real participant, parent, juror or organiser.
- If you come across personal data of someone else anyway, **stop**, do not copy, keep or share it, and mention it in your report.
- Do not change or delete data that isn't yours, and do not register fake participants on the live registration site: event places are limited.
- Do not run automated scanners at high volume against the live sites, and stop testing the live sites during an event day.
- Do not try to access the hosting servers, the database or the presentation displays directly.

## Safe harbor

If you act in good faith and follow this policy, we consider your research authorised. We will not take legal action against you or report you to the authorities for it, and we will say so if anyone else asks. This does not cover access to personal data beyond what you need to show the problem, or any harm to the people in our systems.

## Supported versions

Only what is deployed is supported. There are no released versions.

| Branch | Deployed to | Supported |
|--------|-------------|-----------|
| `production` | the live sites | yes |
| `test-env` | the `-dev` test environment | yes |
| `main` | not deployed; next release | fixes land here first |
| anything else, including archived legacy repositories | — | no |

## For maintainers

- Reports made with **Report a vulnerability** arrive as draft [security advisories](https://github.com/CoolestProjectsBelgium/mono/security/advisories). For a report that came by email, create the advisory yourself. Triage in the advisory, and prepare the fix in its private fork.
- Fix on `main`, then promote to `test-env` and `production` as for any release. Credit the reporter if they agreed.
- If personal data may have been exposed, involve the CoderDojo Belgium board right away. A personal data breach may have to be reported to the Belgian Data Protection Authority within 72 hours (GDPR article 33).
- Dependency advisories are tracked in [docs/dependency-vulnerabilities.md](docs/dependency-vulnerabilities.md). CI fails on critical `npm audit` findings, and Dependabot proposes updates.
