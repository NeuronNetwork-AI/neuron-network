export type Field = {
  readonly name: string;
  readonly type: string;
  readonly docs: string;
};

export type Account = {
  readonly name: string;
  readonly docs: string;
  readonly writable: boolean;
  readonly signer: boolean;
  readonly optional: boolean;
  readonly hasFixedAddress: boolean;
  readonly hasPda: boolean;
};

export type Instruction = {
  readonly name: string;
  readonly docs: string;
  readonly args: readonly Field[];
  readonly accounts: readonly Account[];
};

export type TypeDefinition = {
  readonly name: string;
  readonly docs: string;
  readonly fields: readonly Field[];
};

export type ProgramError = {
  readonly code: number;
  readonly name: string;
  readonly message: string;
};

export type Idl = {
  readonly address: string;
  readonly instructions: readonly Instruction[];
  readonly accountNames: readonly string[];
  readonly eventNames: readonly string[];
  readonly types: readonly TypeDefinition[];
  readonly errors: readonly ProgramError[];
};
