import { CONTRACT_ADDRESS } from "./contractAddress.ts";
import { useCopyAnswer } from "./CopyButton.tsx";

const COPY_ANSWER = { refused: "Select the address to copy it", shownMs: 2_000 };

export function ContractAddress() {
  const { answer, copy } = useCopyAnswer(COPY_ANSWER);
  return (
    <p className="contract">
      <span role="status">{answer ?? "NEURON contract address"}</span>
      <button type="button" title="Copy this address" onClick={() => copy(CONTRACT_ADDRESS)}>
        <code>{CONTRACT_ADDRESS}</code>
      </button>
    </p>
  );
}
