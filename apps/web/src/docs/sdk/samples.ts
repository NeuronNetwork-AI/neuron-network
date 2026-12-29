export const VERIFY_PAYMENT = `import { BN } from "@coral-xyz/anchor";
import { allowanceProgram, receiptsProgram, cpiEventsOf, batchFromFile, proveReceipt } from "./packages/sdk/src";

const spent = (await cpiEventsOf(connection, allowanceProgram(provider), paymentSignature))
  .find((e) => e.name.toLowerCase() === "spent");
const memo = Buffer.from(spent.data.memo);              // = the payment receipt's leaf

const batch = batchFromFile(batchFile);                  // rejects a file that doesn't match its root
const index = batch.leaves.findIndex((leaf) => leaf.equals(memo));
const proof = proveReceipt(batch, batchFile.batchIndex, index);

await receiptsProgram(provider).methods
  .verifyReceipt(new BN(proof.batchIndex), [...memo], index, proof.proof.map((p) => [...p]))
  .accountsPartial({ log: receiptLogAddress })
  .simulate();                                            // free; throws InvalidProof if forged`;
