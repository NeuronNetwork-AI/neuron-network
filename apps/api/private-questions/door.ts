import type { FastifyReply, FastifyRequest } from "fastify";
import type { IncomingMessage } from "node:http";
import { isTooLong, isUnreadable } from "../contract/index.ts";
import { clientOf } from "../http/index.ts";
import type { Arrived, Gateway } from "../../../packages/private-question/ways/index.ts";
import type { Allowed } from "../http/index.ts";
import { PrivateQuestionError } from "../../../packages/private-question/tokens/index.ts";
import type { Till } from "../../../packages/private-question/tokens/index.ts";
import type { PrivateDesk } from "./open.ts";
import type { PrivateRoom } from "./private-room.ts";
import { PrivateRefusal } from "./refusals.ts";
import { tokensIn } from "./tokens.ts";

function refusalFor(error: unknown): PrivateRefusal {
  if (error instanceof PrivateRefusal) return error;
  if (isTooLong(error)) return new PrivateRefusal("size");
  if (isUnreadable(error) || error instanceof PrivateQuestionError) return new PrivateRefusal("body");
  throw error;
}

export class Door {
  readonly #allowed: Allowed;
  readonly #desk: PrivateDesk | null;

  constructor({ allowed, desk }: { allowed: Allowed; desk: PrivateDesk | null }) {
    this.#allowed = allowed;
    this.#desk = desk;
  }

  get room(): PrivateRoom {
    return this.#open.room;
  }

  get till(): Till {
    return this.#open.till;
  }

  get gateway(): Gateway {
    return this.#open.gateway;
  }

  async arrived(sealed: Buffer<ArrayBuffer>): Promise<Arrived> {
    return this.gateway.receive(new Uint8Array(sealed)).catch(() => {
      throw new PrivateRefusal("way-in");
    });
  }

  readonly opensLock = async ({ raw }: FastifyRequest): Promise<void> => this.#spend(this.#open.limits.checks, raw, 1);

  readonly isOpen = async (): Promise<void> => void this.#open;

  readonly takesTokens = async ({ raw }: FastifyRequest): Promise<void> => {
    const { till, limits } = this.#open;
    const tokens = tokensIn(raw.headers.authorization);
    this.#spend(limits.checks, raw, tokens.length);
    for (const token of tokens) if (!(await till.takes(token))) throw new PrivateRefusal("token");
  };

  readonly signsTokens = async ({ raw }: FastifyRequest): Promise<void> => this.#spend(this.#open.limits.purses, raw, 1);

  costs(calls: number): (request: FastifyRequest) => Promise<void> {
    return async ({ raw }) => {
      await this.isOpen();
      this.#spend(this.#allowed, raw, calls);
    };
  }

  readonly refuse = (error: unknown, _request: FastifyRequest, reply: FastifyReply): FastifyReply => {
    const { status, code, message } = refusalFor(error);
    return reply.code(status).send({ error: code, message });
  };

  get #open(): PrivateDesk {
    if (this.#desk === null) throw new PrivateRefusal("closed");
    return this.#desk;
  }

  #spend(allowed: Allowed, from: IncomingMessage, calls: number): void {
    if (!allowed(clientOf(from), calls)) throw new PrivateRefusal("rate");
  }
}
