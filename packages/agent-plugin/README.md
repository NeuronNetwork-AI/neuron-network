# Neuron Network plugin for Neuron Agent

Makes an AI assistant on Neuron Agent accountable on Solana. It pays for tools from an on-chain allowance that its owner controls, and leaves a receipt on chain for every model and tool call, which anyone can check later. Prompts and answers stay private: a receipt holds salted hashes of them.

The rules are the [allowance program's](../../programs/neuron_allowance/README.md), and what a receipt proves is in [neuron_receipts](../../programs/neuron_receipts/README.md).

## Turn it on

You need Neuron Agent (`~/neuron-agent`, branch `neuron`).

1. Build the plugin from the repo root: `npm run build:plugin`.
2. For each assistant, its owner creates an allowance and a receipt log with the same `agent_id = sha256("neuron:" + <agent id>)`, sets the session key as `agent` and `authority`, and funds the vault with USDC.
3. Write `~/.neuron/network.json`, or point `NEURON_NETWORK_CONFIG` at a file. Every setting and its default is in [src/config.ts](src/config.ts).

   ```json
   {
     "rpcUrl": "https://devnet.helius-rpc.com/?api-key=${HELIUS_API_KEY}",
     "feePayerKeypair": "~/.neuron/keys/relayer.json",
     "agents": {
       "my-agent": { "owner": "<owner wallet>", "sessionKeypair": "~/.neuron/keys/my-agent.json" }
     },
     "tools": {
       "web_search": { "price": "0.02", "payTo": "<tool provider wallet>" }
     }
   }
   ```

4. Register the plugin with the gateway and restart it. Name the entry file, because Node.js can't import a folder by its path:

   ```bash
   neuron gateway config set pluginPackages '["/path/to/neuron-network/packages/agent-plugin/index.cjs"]'
   # or: NEURON_PLUGIN_PACKAGES=/path/to/neuron-network/packages/agent-plugin/index.cjs
   ```

Use a private RPC, not the public one. Keep its key in the environment: `${NAME}` is filled in inside `rpcUrl` and `rpcHeaders`, and the plugin takes the key out of every log line and message.

## Must not

- **Publish anything but `NNNNNNNN.receipts.json`** from `~/.neuron/receipts/<agent>/`. The other files there hold the salts that open the receipts.
- **Run a paid tool when the payment went wrong.** Any doubt about money blocks the tool.
- **Charge twice.** A payment that lands late, or whose tool then asks for the owner's approval, becomes a credit for the next identical call. The credit lasts 24 hours and is kept in memory, so after a restart the same call pays again. If the tool fails for another reason, the payment stands.
- **Send a prompt or an answer anywhere.** Receipts hold salted hashes of them, never the text.

## What may surprise you

- When the allowance can't be read, the last known state is used for five minutes (`maxStalenessMs`). After that, or if it was never read, every tool is blocked, because the owner may have pressed Pause.
- An assistant without a receipt log, or with a log or an allowance that belongs to another key, doesn't start. An RPC that can't be reached at the start gives a warning and nothing more.
- Session keys need no SOL. `feePayerKeypair` pays the fees, and the deposit for a payee's token account the first time it is paid.
- A payment is written to disk before it is sent, so its receipt survives a crash.
- Session keys are files that the settings name.
- Receipts that couldn't be posted are kept in `pending-*.json` beside the others.

## Next

- Session keys in Neuron Agent's encrypted store.
- Paying for the model calls themselves.
- A command that creates an assistant's allowance and receipt log.
- Posting the receipts in `pending-*.json` again.
