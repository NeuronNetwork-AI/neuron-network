import type { Feature } from "../contract/index.ts";
import type { Allowed } from "../http/index.ts";
import { askerRoutes } from "./asker-routes.ts";
import { Door } from "./door.ts";
import { forwardedRoutes } from "./forwarded-routes.ts";
import { machineRoutes } from "./machine-routes.ts";
import type { PrivateDesk } from "./open.ts";
import { tokenRoutes } from "./token-routes.ts";

export type PrivateParts = { allowed: Allowed; desk: PrivateDesk | null };

export function privateQuestionRoutes(parts: PrivateParts): Feature {
  const door = new Door(parts);
  return async (app) => {
    app.register(tokenRoutes(door));
    app.register(askerRoutes(door));
    app.register(forwardedRoutes(door));
    app.register(machineRoutes(door));
  };
}
