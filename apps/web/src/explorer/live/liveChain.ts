import type { Directory } from "../programs/labels.ts";
import type { CastMember, LiveInfo } from "./parseInfo.ts";

export type LiveChain = Omit<LiveInfo, "lane" | "keys"> & {
  readonly shared: boolean;
  readonly lane: boolean;
  readonly keysFrom: number | undefined;
  readonly keys: LiveInfo["keys"];
  readonly bySession: ReadonlyMap<string, CastMember>;
  readonly bySigner: ReadonlyMap<string, CastMember>;
};

function nameShared(info: LiveInfo, lane: boolean, directory: Directory): void {
  if (info.session === undefined) return;
  directory.name(info.session, lane ? "The story's conversation" : "The story session");
  info.cacheParts.forEach((part, i) => directory.name(part, `The story's memory, part ${i + 1}`));
}

function nameAccounts(info: LiveInfo, directory: Directory): void {
  directory.learnLlm(info.program);
  directory.name(info.model, "Language model");
  info.parts.forEach((part, i) => directory.name(part, `Language model, part ${i + 2}`));
  if (info.session === undefined) {
    for (const { name, session } of info.cast) {
      if (session !== undefined) directory.name(session, `${name}'s session`);
    }
  }
}

function withSession(member: CastMember): (readonly [string, CastMember])[] {
  return member.session === undefined ? [] : [[member.session, member]];
}

export function liveChain(info: LiveInfo, directory: Directory): LiveChain {
  const shared = Boolean(info.session);
  const lane = info.lane || info.turns.some((turn) => turn.answerSlot !== undefined);
  const bySigner = new Map(
    info.cast.flatMap((member) => (member.signer ? [[member.signer, member] as const] : [])),
  );
  const bySession = new Map(shared ? [] : info.cast.flatMap(withSession));
  nameAccounts(info, directory);
  nameShared(info, lane, directory);
  for (const [signer, member] of bySigner) directory.name(signer, `${member.name}'s key`);
  if (info.keys !== "none" && info.keys.steps) {
    directory.name(info.keys.steps, "Pays for the model's Steps");
  }
  const keysFrom = info.keys === "none" ? undefined : info.keys.from;
  return { ...info, shared, lane, keysFrom, bySession, bySigner };
}
