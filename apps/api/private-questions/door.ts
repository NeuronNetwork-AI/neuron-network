import type { FastifyReply, FastifyRequest } from "fastify";
import type { IncomingMessage } from "node:http";
import { isTooLong, isUnreadable } from "../contract/index.ts";
import { clientOf } from "../http/index.ts";
import type { Allowed } from "../http/index.ts";
import type { PrivateRoom } from "./private-room.ts";
import { PrivateRefusal } from "./refusals.ts";

const WRONG_KEY_CALLS = 5;

function refusalFor(error: unknown): PrivateRefusal {
  if (error instanceof PrivateRefusal) return error;
  if (isTooLong(error)) return new PrivateRefusal("size");
  if (isUnreadable(error)) return new PrivateRefusal("body");
  throw error;
}

export class Door {
  readonly #allowed: Allowed;
  readonly #room: PrivateRoom | null;

  constructor({ allowed, room }: { allowed: Allowed; room: PrivateRoom | null }) {
    this.#allowed = allowed;
    this.#room = room;
  }

  get room(): PrivateRoom {
    if (this.#room === null) throw new PrivateRefusal("closed");
    return this.#room;
  }

  readonly isOpen = async (): Promise<void> => void this.room;

  costs(calls: number): (request: FastifyRequest) => Promise<void> {
    return async ({ raw }) => {
      await this.isOpen();
      this.#spend(raw, calls);
    };
  }

  async withKey<Answer>(from: IncomingMessage, answer: () => Promise<Answer>): Promise<Answer> {
    try {
      return await answer();
    } catch (error) {
      if (error instanceof PrivateRefusal) this.#spend(from, WRONG_KEY_CALLS);
      throw error;
    }
  }

  readonly refuse = (error: unknown, _request: FastifyRequest, reply: FastifyReply): FastifyReply => {
    const { status, code, message } = refusalFor(error);
    return reply.code(status).send({ error: code, message });
  };

  #spend(from: IncomingMessage, calls: number): void {
    if (!this.#allowed(clientOf(from), calls)) throw new PrivateRefusal("rate");
  }
}
