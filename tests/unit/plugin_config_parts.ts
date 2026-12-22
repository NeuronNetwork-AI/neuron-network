export const base = { rpcUrl: "http://127.0.0.1:8899", feePayerKeypair: "fee.json", agents: {} };
export const refusal = (run: () => unknown) => {
  try {
    run();
    return "accepted";
  } catch (e) {
    return (e as Error).message;
  }
};
