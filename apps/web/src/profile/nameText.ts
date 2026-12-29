export const NAME_HELP = "2 to 20 letters or numbers. Your wallet signs the change, which is free.";
export const APPROVE = "Approve the message in your wallet. It's free and moves no funds.";

export function tidyName(typed: string): string {
  return typed.trim().replace(/\s+/g, " ");
}

export function alreadyNamed(name: string): string {
  return name ? `${name} is your name already.` : "Type a name first.";
}

export function savedAs(name: string | null): string {
  return name
    ? `Saved. Your profile's name is ${name}.`
    : "Saved. Your profile shows your wallet address again.";
}
