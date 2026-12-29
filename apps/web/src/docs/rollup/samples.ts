export const SOL_INFER_SYSCALL = `sol_infer_matmul_i8(a, b, out, dims, flags) -> 0
  dims = [m, k, n]   three little-endian u32
  a    = m×k int8, row-major
  b    = k×n int8, row-major
  out  = m×n int32 (little-endian), out[i][j] = Σ a[i][t]·b[t][j]
  flags must be 0`;

export const NODE_COMMANDS = `neuron-node --config apps/chain/node/dev.toml          # run (the default command)
neuron-node replay --data-dir <dir>                # re-execute from genesis, check every block
neuron-node info --config <file>                   # genesis blockhash and state root
neuron-node init-settlement --config <file> --admin <upgrade-authority keypair>`;

export const BLOCKHASH = `blockhash = sha256("neuron-block-v2" ‖ previousBlockhash ‖ slot (u64 LE)
                   ‖ blockTime (i64 LE) ‖ stateRoot ‖ txRoot)`;
