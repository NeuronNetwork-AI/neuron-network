# Tests of the whole server

Tests that start [server.ts](../server.ts), or check how its features, its image and the site's addresses fit together. A test of one feature stays in that feature's own `tests/`.

There are two ways to start the server here:

- `server-run.ts` uses stand-ins for the chain and the model, so it needs nothing built. The stand-ins replace only the files named in `stand-ins/replaced.ts`, so the server's code may load the two client packages only through those.
- `driver-start.ts` starts a real chain. Its tests are skipped, not failed, until `neuron-node`, `neuron-llm`, the model's program and the weights are there.
