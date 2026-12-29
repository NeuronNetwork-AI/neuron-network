import type { Feature } from "../contract/index.ts";
import type { Allowed } from "../http/index.ts";
import { askerRoutes } from "./asker-routes.ts";
import { Door } from "./door.ts";
import { machineRoutes } from "./machine-routes.ts";
import type { PrivateRoom } from "./private-room.ts";

export type PrivateParts = { allowed: Allowed; room: PrivateRoom | null };

export function privateQuestionRoutes(parts: PrivateParts): Feature {
  const door = new Door(parts);
  return async (app) => {
    app.register(askerRoutes(door));
    app.register(machineRoutes(door));
  };
}
