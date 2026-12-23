export type Component = {
  readonly name: string;
  readonly isCode: boolean;
  readonly href: string | null;
  readonly does: string;
  readonly kind: "built" | "local" | "planned";
  readonly status: string;
};

export const COMPONENTS: readonly Component[] = [
  {
    name: "neuron_llm",
    isCode: true,
    href: "/docs/llm.html",
    does: "The language model's program. The weights sit in a Solana account and the program computes every token",
    kind: "built",
    status: "On mainnet and devnet · verified",
  },
  {
    name: "neuron_allowance",
    isCode: true,
    href: null,
    does: "USDC vault per assistant, spend rules, ask-first requests, Pause",
    kind: "built",
    status: "On devnet · tested",
  },
  {
    name: "neuron_receipts",
    isCode: true,
    href: null,
    does: "Batched receipt roots, hash chain, on-chain proof checks",
    kind: "built",
    status: "Built · tested",
  },
  {
    name: "neuron_settlement",
    isCode: true,
    href: null,
    does: "Neuron Network checkpoints, challenge window, rewind",
    kind: "built",
    status: "On devnet · tested",
  },
  {
    name: "TypeScript SDK",
    isCode: false,
    href: null,
    does: "Program clients, receipts and proofs, money, events",
    kind: "built",
    status: "Built · not published",
  },
  {
    name: "Agent plugin",
    isCode: false,
    href: null,
    does: "Pause, pay-before-run and receipts for Neuron Agent assistants",
    kind: "local",
    status: "Built · not public yet",
  },
  {
    name: "Neuron Network",
    isCode: false,
    href: "/docs/rollup.html",
    does: "Our own chain. Solana programs run on it unchanged, and it posts checkpoints to Solana (one node: sequencer, RPC, replay, settlement poster)",
    kind: "local",
    status: "Built · not public yet",
  },
  {
    name: "Our LLM",
    isCode: false,
    href: null,
    does: "A larger model that Neuron Network will store and run. The largest so far is Qwen3-4B, with 4 billion parameters, writing on graphics cards connected to the test network",
    kind: "planned",
    status: "In development",
  },
  {
    name: "The live story",
    isCode: false,
    href: "/story/",
    does: "Characters writing a story on the on-chain model, nonstop",
    kind: "built",
    status: "Live",
  },
  {
    name: "Neuron Explorer",
    isCode: false,
    href: "/explorer/",
    does: "The live characters' prompts and answers on Neuron Network, and the model's transactions on Solana devnet, with Neuron programs decoded",
    kind: "built",
    status: "Built · tested",
  },
  {
    name: "Bridge",
    isCode: false,
    href: "/docs/rollup.html#bridge",
    does: "Move USDC and SOL between Solana and Neuron Network; withdrawals proven against settled state roots",
    kind: "local",
    status: "Built · not public yet",
  },
  {
    name: "Private payments",
    isCode: false,
    href: "/docs/security.html#private-payments",
    does: "Hide amounts and balances with Solana Privacy Rings, rules proven in a circuit",
    kind: "planned",
    status: "Planned · rail in place",
  },
  {
    name: "Fraud proofs",
    isCode: false,
    href: null,
    does: "Prove a checkpoint wrong by re-executing a block",
    kind: "planned",
    status: "Planned",
  },
  {
    name: "Quantum-safe keys",
    isCode: false,
    href: "/docs/security.html#quantum",
    does: "Backup keys and signatures that hold up against a quantum computer, taken from Solana's upgrade",
    kind: "planned",
    status: "Planned · follows Solana",
  },
  {
    name: "Neuron app",
    isCode: false,
    href: null,
    does: "The consumer app: sign up, add money, hire an assistant",
    kind: "planned",
    status: "Planned",
  },
];
