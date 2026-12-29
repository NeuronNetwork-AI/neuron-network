import type { Server } from "../../server/Server.ts";
import type { Room } from "./room.ts";
import { Timers } from "../../timers/Timers.ts";

export type Link = {
  readonly room: Room;
  readonly server: Server;
  readonly timers: Timers;
  source: EventSource | null;
  run: string | null;
  lastId: number;
  isOpened: boolean;
  isReplaying: boolean;
  replays: number;
};

export function newLink(room: Room, server: Server): Link {
  const fresh = { source: null, run: null, lastId: 0, isOpened: false };
  return { room, server, timers: new Timers(), ...fresh, isReplaying: false, replays: 0 };
}
