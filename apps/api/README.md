# API server

The server behind the live site, one folder for each feature. Each folder's README starts with its one job.

[server.ts](server.ts) starts the features and connects them, and holds no rule of its own. How the live server is built, set up and deployed is in the [deploy guide](deploy/README.md). Its Dockerfile is in [the root's deploy/](../../deploy/README.md).

## Starting and stopping

- The order matters: settings, the saved story, the model, the chain with its keys, then the story, picks, profiles and operators' reports, then readers' terminals, and last the web server and the story's turns.
- A start that fails says why and ends with code 1. Only picks and operators' reports are left out instead, with a message, when their log can't be opened.
- A stop (`SIGTERM`) ends the turn being written, tells every open page, saves the story, and waits for the chain. The server listens for it before the node starts, so its own stop runs before the node's.
- Without a kept chain, a new chain can come while the server runs. Picks, profiles and reports then move to it.

## Add or change a feature

1. Work in the feature's folder. Its page is in `apps/site/`, under the same name.
2. Use another feature only through its index file, `index.ts`. `tests/doors.test.ts` fails when a file reaches further in, `server.ts` included.
3. Before you move code, pin what it does now: a test for each route with its cost and its answer when closed, and one for each limit. `operators/tests/routes.test.ts` shows how.
4. Keep tests, and the helpers only tests use, in the `tests/` folder beside the code. `npm run api:test` finds them, and `node --test 'apps/api/<feature>/**/*.test.ts'` runs one feature's.
5. Pass in what a feature needs. Only [settings](settings/README.md) reads the environment.
