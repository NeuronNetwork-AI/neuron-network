import type { ReactNode } from "react";
import { Command } from "./Command.tsx";
import { onOwnChain, writeCommand } from "./hostingRules.ts";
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
      <h3>Write answers</h3>
      {children}
      <Command text={writeCommand(onOwnChain(write, address), pick.picked)} />
      <h3>Check the chain</h3>
      <Command text={onOwnChain(follow, address)} />
    </>
  );
}
