import type { ReactNode } from "react";
import { Command } from "./Command.tsx";
import { onOwnChain, testCommand, withModels } from "./hostingRules.ts";
import type { ModelPick } from "./useModelPick.ts";
import { useServerAddress } from "./useServerAddress.ts";

export type RunCommandsProps = {
  readonly pick: ModelPick;
  readonly write: string;
  readonly follow: string;
  readonly children: ReactNode;
};

export function RunCommands({ pick, write, follow, children }: RunCommandsProps) {
  const address = useServerAddress();
  return (
    <>
      <h3>Test your machine</h3>
      <p>
        It shows your graphics cards with their memory, your memory and whether the machine is
        sealed, then which models it can write answers with and check the chain with. Add{" "}
        <code>--job write</code> or <code>--job check</code> to see only the ones it can run for
        that job.
      </p>
      <Command text={testCommand(onOwnChain(write, address))} />
      <h3>Write answers</h3>
      {children}
      <Command text={withModels(onOwnChain(write, address), pick.picked)} />
      <h3>Check the chain</h3>
      <Command text={withModels(onOwnChain(follow, address), pick.picked)} />
    </>
  );
}
