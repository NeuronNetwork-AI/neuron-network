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
import { tokenIn } from "./tokens.ts";

const WRONG_SECRET_CALLS = 5;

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

  readonly isOpen = async (): Promise<void> => void this.#open;

  readonly takesToken = async ({ raw }: FastifyRequest): Promise<void> => {
    const { till } = this;
    await this.withSecret(raw, async () => {
      if (!(await till.takes(tokenIn(raw.headers.authorization)))) throw new PrivateRefusal("token");
    });
  };

  costs(calls: number): (request: FastifyRequest) => Promise<void> {
    return async ({ raw }) => {
      await this.isOpen();
      this.#spend(raw, calls);
    };
  }

  async withSecret<Answer>(from: IncomingMessage, answer: () => Promise<Answer>): Promise<Answer> {
    try {
      return await answer();
    } catch (error) {
      if (error instanceof PrivateRefusal) this.#spend(from, WRONG_SECRET_CALLS);
      throw error;
    }
  }

  readonly refuse = (error: unknown, _request: FastifyRequest, reply: FastifyReply): FastifyReply => {
    const { status, code, message } = refusalFor(error);
    return reply.code(status).send({ error: code, message });
  };

  get #open(): PrivateDesk {
    if (this.#desk === null) throw new PrivateRefusal("closed");
    return this.#desk;
  }

  #spend(from: IncomingMessage, calls: number): void {
    if (!this.#allowed(clientOf(from), calls)) throw new PrivateRefusal("rate");
  }
}
