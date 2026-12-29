# deploy

The three services in the Railway project `neuron-network`.

| Service | Dockerfile | Its other deploy files | What it is |
|---|---|---|---|
| `site` | [`site/Dockerfile`](site/Dockerfile) | [`apps/site/deploy/`](../apps/site/deploy) | Caddy serving neuronnetwork.dev. The image builds the pages from [`apps/web/`](../apps/web/README.md), with the pictures and data in [`apps/site/`](../apps/site). It also passes `/feed`, `/rpc` and `/sync` through to the `terminal` service |
| `terminal` | [`terminal/Dockerfile`](terminal/Dockerfile) | [`apps/api/deploy/`](../apps/api/deploy/README.md) | The API server and its Neuron Network node, which tell the story. It has no public address of its own |
| `checkup` | [`checkup/Dockerfile`](checkup/Dockerfile) | None | The wallet check-up's server ([`apps/checkup/`](../apps/checkup/README.md)). `site` passes it four paths under `/checkup/` |

All three images are built from the repo root, so paths in the Dockerfiles start there.

## Why the Dockerfiles are here

Each service on Railway finds its Dockerfile by a setting, `RAILWAY_DOCKERFILE_PATH`, and a commit can't change a setting. Every other deploy file is with its app. To remove this folder:

1. In both environments (`production` and `staging`), change `RAILWAY_DOCKERFILE_PATH` to `apps/site/deploy/Dockerfile` for `site`, `apps/api/deploy/Dockerfile` for `terminal` and `apps/checkup/deploy/Dockerfile` for `checkup`.
2. Move the three files there, and this page with them. A build fails while the setting and the files disagree, so do both together.

## The site's image

Its first stage installs and builds `apps/web`, which needs `apps/site` for pictures and data and `packages/sdk/idl` for the programs reference. Only the built pages go into the second stage. Two mistakes stop the build, so the running site stays up: a page that can't be built, and a Caddyfile that Caddy can't load.

To go back to the pages in `apps/site`, revert the commit that changed `deploy/site/Dockerfile` and deploy `site` again. Nothing is stored in this service, so nothing is lost.

## Deploy

```bash
railway up --ci --service site
railway up --ci --service terminal
railway up --ci --service checkup
```

**Before you deploy `terminal`, read [What can't be undone](../apps/api/deploy/README.md#what-cant-be-undone).** Some of its switches can't be turned back off, and some changes delete the chain. The same guide says [what people see during the gap](../apps/api/deploy/README.md#what-a-deploy-does-to-the-site), about half a minute, and [how to go back a version](../apps/api/deploy/README.md#go-back-a-version).

The `site` service needs its healthcheck path set to `/healthz`, and `RAILWAY_DEPLOYMENT_OVERLAP_SECONDS=10`. Without both, a deploy leaves the whole site unanswered for about half a minute.

[`.github/workflows/deploy-site.yml`](../.github/workflows/deploy-site.yml) can deploy `site` when the site changes on `main`. It needs the repo secret `RAILWAY_TOKEN` and skips without it.

The operator package, [`apps/chain/deploy/operator/`](../apps/chain/deploy/operator/README.md), is what an operator runs on their own Linux machine so its graphics card writes answers for the chain. On Windows the program runs without it.

## Staging

A second Railway environment, `staging`, runs the same services from the `staging` branch, with a chain of its own. Try a change there before it goes to `main`, above all a switch that can't be turned back off. Each service deploys itself when the branch changes, so set a new setting there before you push.

| Service | Variables in `staging` |
|---|---|
| `site` | `SITE_STAGING=1`, so search engines leave the pages out |
| `terminal` | `SITE_URL` set to the staging site's address, `ARCHIVE_MAX_BYTES=5000000000`, and the reader switches the live service has. A volume of its own at `/data` |
| `checkup` | A Helius key of its own, and `CHECKUP_DAILY_SCANS=200` |

Staging never reports to Solana. Its `terminal` has no `SETTLEMENT_*`, `STORY_PAGES` or `PAGES_*` variables, and no key from the live service. Keys stay in Railway's variables, never in the repo.

To try a change on staging, merge it into `staging`:

```bash
git checkout staging
git merge --ff-only <branch>
git push origin staging
```
