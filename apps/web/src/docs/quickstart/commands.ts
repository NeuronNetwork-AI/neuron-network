export const BUILD_AND_TEST = `git clone https://github.com/NeuronNetwork-AI/neuron-network.git
cd neuron-network
npm install
anchor build        # programs, IDLs and TypeScript types
anchor test         # local validator: programs, SDK and plugin tests`;

export const TEST_CHAIN = `npm run chain:build-programs    # the sol_infer demo program
npm run chain:test              # sequencer and node: blocks, sol_infer, RPC, replay, security
npm run chain:smoke             # real @solana/web3.js, spl-token and Anchor against a live node`;

export const RUN_NODE = `npm run chain:node`;

export const SOLANA_TOOLS = `solana -u http://127.0.0.1:8999 cluster-version
solana -u http://127.0.0.1:8999 airdrop 1
solana -u http://127.0.0.1:8999 transfer <address> 0.1 --allow-unfunded-recipient`;

export const CONNECT = `import { Connection } from "@solana/web3.js";
const connection = new Connection("http://127.0.0.1:8999", "confirmed");
console.log(await connection.getSlot());`;

export const PREVIEW_SITE = `npm run site        # http://localhost:4173 (docs at /docs/)`;
