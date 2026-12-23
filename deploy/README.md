# deploy

The three services in the Railway project `neuron-network`.

| Service | Dockerfile | Its other deploy files | What it is |
|---|---|---|---|
| `site` | [`site/Dockerfile`](site/Dockerfile) | [`apps/site/deploy/`](../apps/site/deploy) | Caddy serving [`apps/site/`](../apps/site) at neuronnetwork.dev. It also passes `/feed` and `/rpc` through to the `terminal` service |
| `terminal` | [`terminal/Dockerfile`](terminal/Dockerfile) | [`apps/terminal/deploy/`](../apps/terminal/deploy/README.md) | A Neuron Network node and the script that keeps the characters writing. It has no public address of its own |
| `checkup` | [`checkup/Dockerfile`](checkup/Dockerfile) | None | The wallet check-up's server ([`apps/checkup/`](../apps/checkup/README.md)). `site` passes it four paths under `/checkup/` |

All three images are built from the repo root, so paths in the Dockerfiles start there.

## Why the Dockerfiles are here

Every other deploy file is with its app. These three stay because each service on Railway finds its Dockerfile by a setting, `RAILWAY_DOCKERFILE_PATH`, that names the path here, and a commit can't change a setting. To remove this folder:

1. For each of the three services, in both environments (`production` and `staging`), change `RAILWAY_DOCKERFILE_PATH` to `apps/<service>/deploy/Dockerfile`.
2. Move the three files there, and this page with them. A build fails while the setting and the files disagree, so do both together.

## Deploy

```bash
railway up --ci --service site
railway up --ci --service terminal
railway up --ci --service checkup
```

A deploy of `terminal` restarts the live story's process. Read [`apps/terminal/deploy/README.md`](../apps/terminal/deploy/README.md) first: the chain and the story carry on across a deploy, and some of its switches can't be turned back off. A deploy of it has a gap of about half a minute, which the site holds requests through; [What a deploy does to the site](../apps/terminal/deploy/README.md#what-a-deploy-does-to-the-site) says what people see, and how to roll one back.

The `site` service has no volume, so its deploys overlap: its healthcheck path is `/healthz` and `RAILWAY_DEPLOYMENT_OVERLAP_SECONDS=10`. Without those two settings a deploy of the site leaves the whole site unanswered for about half a minute.

[`.github/workflows/deploy-site.yml`](../.github/workflows/deploy-site.yml) can deploy `site` when the site changes on `main`. It needs the repo secret `RAILWAY_TOKEN` and skips without it.

[`apps/chain/deploy/operator/`](../apps/chain/deploy/operator/README.md) isn't a service of ours. It is the package an operator runs on their own Linux machine so its graphics card writes answers for the chain. On Windows the program runs without it.

## Staging

A second Railway environment, `staging`, runs the same services from the `staging` branch, with a chain of its own. Try a change there before it goes to `main`, above all a switch on the terminal that can't be turned back off. Each service deploys itself when the branch changes.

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
