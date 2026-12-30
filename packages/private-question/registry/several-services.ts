import { PrivateQuestionError } from "../errors.ts";
import type { Service } from "./service.ts";

export function differentServices(services: readonly Service[]): readonly Service[] {
  if (new Set(services.map(({ name }) => name)).size < 2) throw new PrivateQuestionError("too-few-services");
  return services;
}

export const whatCameBack = <Value>(settled: readonly PromiseSettledResult<Value>[]): Value[] => settled.flatMap((one) => (one.status === "fulfilled" ? [one.value] : []));
