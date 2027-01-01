export type Computer = "windows" | "mac" | "linux";

export type ComputerSetup = {
  readonly noun: string;
  readonly shell: string;
  readonly archive: string;
  readonly check: string;
  readonly unpack: string;
  readonly program: string;
  readonly writeDir: string;
  readonly writeKey: string;
  readonly checkDir: string;
  readonly card: string;
  readonly build: readonly string[];
  readonly built: string;
  readonly background: string;
};

export const COMPUTER_NAMES: readonly { readonly value: Computer; readonly label: string }[] = [
  { value: "windows", label: "Windows" },
  { value: "mac", label: "Mac" },
  { value: "linux", label: "Linux" },
];
