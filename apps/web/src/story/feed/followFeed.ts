import type { Server } from "../../server/Server.ts";
import { newLink } from "./link.ts";
import { connect } from "./liveFeed.ts";
import type { Room } from "./room.ts";

export function followFeed(room: Room, server: Server): () => void {
  const link = newLink(room, server);
  connect(link);
  return () => {
    link.timers.stop();
    link.source?.close();
  };
}
