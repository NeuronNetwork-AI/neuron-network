export const DEPLOY_PROGRAM = `BUILD=1 sh packages/model/scripts/deploy.sh devnet                                     # build, then deploy or upgrade, checked
SO=<file> YES=1 RPC_URL=<rpc> sh packages/model/scripts/deploy.sh mainnet-beta         # a given file, on mainnet
node packages/model/scripts/run-chain.cjs --cluster mainnet-beta --url <rpc> --greedy --priority 20000   # lock the model, then a verified story`;

export const UPLOAD_AND_RUN_STORY = `BUILD=1 sh packages/model/scripts/deploy.sh devnet                          # keys in ~/.config/neuron
node packages/model/scripts/run-chain.cjs --cluster devnet --greedy        # upload once, then a verified story`;

export const RUN_COMMANDS = `npm run model:fetch             # weights (sha256-checked)
npm run model -- float          # float reference: llama2.c's output, word for word
npm run model -- int --kernel packed --temp 0.8 --min-p 0.1 --seed 7
npm run model:build-programs    # neuron_llm.so and neuron_llm_rollup.so
npm run model:test              # host tests, then the model on the real SVM
npm run model:eval              # the scorecard: every model, measured the same way
npm run model:live -- --model stories15M  # stories15M (v1) on a throwaway node
node packages/model/scripts/story-check.cjs        # SmolLM2 at genesis, a scripted story checked against the host`;
