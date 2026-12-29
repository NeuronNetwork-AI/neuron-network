# Apps

What runs or ships on its own: the website's pages ([web](web/README.md)), the pictures, data and web server settings they use ([site](site/README.md)), the server behind it ([api](api/README.md)), Neuron Network itself ([chain](chain/README.md)) the wallet check-up's server ([checkup](checkup/README.md)) and the browser extension that checks the private page ([extension](extension/README.md)).

Code that several apps, tests or other people's programs build on goes in [packages/](../packages/README.md) instead.

- Everything in `site/` except `site/deploy/` is published on neuronnetwork.dev, so put nothing private there. The site's tests are in [tests/site](../tests/site) for that reason.
- An app's deploy files are in its own `deploy/` folder, but the three Dockerfiles Railway builds are in [deploy/](../deploy/README.md), which says why.
