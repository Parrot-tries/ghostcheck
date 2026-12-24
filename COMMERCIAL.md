# GHOSTCHECK commercial setup and maintainer support

GHOSTCHECK is MIT-licensed open source. You can clone it, run it, modify it and deploy it without paying for a license. The paid plans below are optional services from the maintainer for teams that want a private deployment, CI wiring and a named person to contact when something needs attention.

The source stays MIT under every plan. Paid work does not add license gates, seat checks, telemetry or code that phones home.

GHOSTCHECK is a local-first, single-user product. None of these plans turns it into a hosted multi-tenant service.

## Plans

| Plan | Price | Best for | What you get |
| --- | --- | --- | --- |
| Community | $0 | Developers evaluating or self-hosting | Full source, web dashboard and JSON API, CLI, GitHub Action wrapper, all 10 deterministic rules, JSON and SARIF reports, review workflow, patch export, scan comparison, retention and cleanup, docs and public issue tracker |
| Commercial setup | $490 one-time | A team that needs GHOSTCHECK running on its own machine or private host | Build and deployment on one workstation, private server or CI runner; data directory, access and backup configuration; GitHub Action wired into one repository; two repositories scanned with a findings walkthrough; written handover notes; 30 days of email support |
| Maintainer support | $99/month | A team already running GHOSTCHECK | Priority email support, dependency and runtime upgrade reviews, triage of up to two scan reports per month, one configuration or rule-tuning review per month; cancel any month |

Prices are in USD. Hosting, server, storage and other provider bills are paid by you directly to those providers and are not included.

## Commercial setup scope

Before payment we agree on a short written scope. A typical setup covers:

1. **Scoping call (30 minutes).** Confirm the machine or host, operating system, Node.js 24+ availability, where the data directory will live, who needs access, and which repository will get the CI gate.
2. **Build and private deployment.** Build packages, CLI and web app from the checkout. Run the server bound to loopback (`127.0.0.1:3100`), either directly with Node.js 24+ or with the included `Dockerfile` / `docker-compose.yml` where Docker is available. If more than one person needs access, put an authenticating TLS reverse proxy in front of the loopback port and follow the proxy profile in `docs/DEPLOYMENT.md`.
3. **Data and operations configuration.** Set `GHOSTCHECK_DATA_DIR` to an explicit writable location, verify `/api/health`, document backup/restore steps for the SQLite database and snapshot data, and agree retention settings using the scan config and `ghostcheck cleanup` (including a dry run before deleting anything).
4. **CI integration.** Add the GitHub Action wrapper or the equivalent CLI step to one repository, choose the `fail-on` severity with you, run it once against the repository, and confirm the report artifact is downloadable.
5. **Real scans and walkthrough.** Scan two of your repositories (local directory, or ZIP upload where Git history is not needed), review findings with you, confirm the evidence and confidence basis are useful, export a JSON or SARIF report, and review how accepted automatic corrections become a unified patch.
6. **Handover.** Written notes covering the deployment layout, environment variables, build and upgrade commands, backup and cleanup routine, security boundaries and known limitations.

## Maintainer support scope

The monthly plan includes:

- Priority email replies within two business days.
- Review of dependency, Node.js and Next.js upgrades before you apply them.
- Triage of up to two scan reports per month where you share the report or error summary, with a determination of whether the cause is an instruction file, repository evidence, rule configuration or GHOSTCHECK itself.
- One configuration or rule-tuning review per month: for example ignore patterns, disabled rules, severity overrides or scan limits in `.ghostcheck.json`.
- A monthly note on relevant fixes or release changes.

## Not included

- Custom rule development, GitHub App or OAuth integration, semantic/LLM analysis, SSO, roles or multi-tenant billing. These can be quoted separately or may not fit this build's architecture.
- Operating a public-facing service. GHOSTCHECK has no authentication; exposing it directly to the internet is outside the supported scope.
- A 24/7 on-call rotation or a response-time guarantee shorter than two business days.
- Fixing bugs in the repositories being scanned, or work on your hosting provider's outage.
- Emergency work outside the agreed scope.

## How to start

Email **sugatbhattarai15@gmail.com** with the subject `GHOSTCHECK commercial` and include:

- The plan you want (setup or monthly support).
- Your operating system and preferred host: workstation, private server, CI runner or Docker.
- The repository or repositories you want to scan, if you are comfortable sharing their names.
- Any deadline or constraints.

You will get a reply within two business days with a short scope and an invoice. Monthly support is invoiced by email; this repository and its GitHub Pages site do not process card payments.

## Current verification status

Read [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md), [SECURITY.md](SECURITY.md) and [ROADMAP.md](ROADMAP.md) before buying.

- The local product, build, unit tests, browser tests and CLI are verified from the repository workspace on Windows with Node.js 26 and documented for Node.js 24+.
- The GitHub Action wrapper and CI workflow are added to the repository and verified by the workflow runs linked from the README.
- The `Dockerfile` and `docker-compose.yml` are packaged in the repository but were not built or run in the authoring workspace because Docker was unavailable there. A setup engagement validates the Docker path on your host if you choose it, or uses the documented Node.js path and states the difference in writing.
- There is no hosted multi-tenant service, authentication layer, GitHub OAuth flow or semantic analysis in this build.

## License

The software remains under the [MIT License](LICENSE). These services are separate from the license and do not restrict your rights to the code.
