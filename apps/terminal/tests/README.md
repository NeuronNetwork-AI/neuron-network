# Tests of the whole server

Tests that start [server.cjs](../server.cjs), call how it connects its features, or check that its image and the site's addresses hold what it needs. A test of one feature stays in that feature's folder.

`driver-start.cjs` starts the server on a chain of its own. Those tests need a built `neuron-node`, `neuron-llm`, the model's program and the weights, and are skipped without them. `npm run terminal:test` runs everything here.
