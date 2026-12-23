export const NETWORK_CONFIG = `{
  "rpcUrl": "https://mainnet.helius-rpc.com/?api-key=\${HELIUS_API_KEY}",
  "feePayerKeypair": "~/.neuron/keys/relayer.json",
  "agents": {
    "my-agent": { "owner": "<owner wallet>", "sessionKeypair": "~/.neuron/keys/my-agent.json" }
  },
  "tools": {
    "web_search": { "price": "0.02", "payTo": "<tool provider wallet>" }
  }
}`;

export const REGISTER_PLUGIN = `neuron gateway config set pluginPackages '["/path/to/neuron-network/packages/agent-plugin/index.cjs"]'
# or: NEURON_PLUGIN_PACKAGES=/path/to/neuron-network/packages/agent-plugin/index.cjs`;
