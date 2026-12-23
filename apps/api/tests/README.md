# Tests of the whole server

Tests that start [server.ts](../server.ts), or check that its image and the site's addresses hold what it needs. A test of one feature stays in that feature's own `tests/`.

`server-run.ts` starts the server with stand-ins for the chain and the model, from `stand-ins/`. `preload.ts` there hands the server those in place of the two client packages, for the files `replaced.ts` names. The server's code may load the clients only through those files, and `doors.test.ts` checks it. Those tests need nothing built, and see each step of a start, a failure and a stop: `start-up.test.ts` and `connected.test.ts`.

`driver-start.ts` starts the server on a chain of its own. Those tests need a built `neuron-node`, `neuron-llm`, the model's program and the weights, and are skipped without them. `npm run api:test` runs everything here.
