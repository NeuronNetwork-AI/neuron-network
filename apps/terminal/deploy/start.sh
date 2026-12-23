# Starts the terminal (apps/terminal/server.cjs, with these arguments) on the node built for AVX2 when
# this machine has it, otherwise on the plain build (see the Dockerfile).
if [ -x apps/chain/target/release/neuron-node-avx2 ] && grep -qw avx2 /proc/cpuinfo 2>/dev/null; then
  export NEURON_NODE_BIN="$PWD/apps/chain/target/release/neuron-node-avx2"
fi
echo "node: ${NEURON_NODE_BIN:-$PWD/apps/chain/target/release/neuron-node}"
exec node apps/terminal/server.cjs "$@"
