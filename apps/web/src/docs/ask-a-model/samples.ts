export const INSTALL_PACKAGE = `npm install /path/to/neuron-network/packages/lane-client`;

export const AIRDROP = `solana -u http://127.0.0.1:8999 airdrop 1 <wallet address>`;

export const FIRST_QUESTION_SCRIPT = `const { Keypair, Connection, LAMPORTS_PER_SOL } = require("@solana/web3.js");
const { NeuronLane, Tokenizer } = require("@neuron-network/lane");

const RPC = process.env.NEURON_RPC || "http://127.0.0.1:8999";

async function main() {
  const wallet = Keypair.generate();
  const connection = new Connection(RPC, "confirmed");
  await connection.confirmTransaction(await connection.requestAirdrop(wallet.publicKey, LAMPORTS_PER_SOL), "confirmed");

  const lane = new NeuronLane({ rpc: RPC, wallet, tokenizer: Tokenizer.fromFile(process.env.NEURON_TOKENIZER) });
  const [model] = await lane.models();
  const conversation = await lane.open(model.address);
  const answer = await conversation.ask("Once upon a time", { maxNew: 40, onText: (piece) => process.stdout.write(piece) });
  console.log(\`\\nconversation \${answer.conversation}, written in block \${answer.slot}\`);

  const ended = await conversation.end();
  console.log(\`\${ended.returnedLamports} lamports came back to the wallet\`);
  lane.close();
}

main().then(() => process.exit(0), (e) => {
  console.error(e.message);
  process.exit(1);
});`;
