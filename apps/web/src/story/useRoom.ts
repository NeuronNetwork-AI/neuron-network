import { useEffect, useState } from "react";
import { useServices } from "../page/services.ts";
import { followFeed } from "./feed/followFeed.ts";
import { Room } from "./feed/room.ts";
import { adoptWallet } from "./takePart/walletSteps.ts";

export function useRoom(): Room {
  const { server, wallet } = useServices();
  const [room] = useState(() => new Room(server, wallet));
  useEffect(() => followFeed(room, server), [room, server]);
  useEffect(() => {
    const adopt = () => adoptWallet(room.bar, wallet.current());
    const stop = wallet.subscribe(() => void setTimeout(adopt, 0));
    void wallet.resume().then(adopt);
    return stop;
  }, [room, wallet]);
  return room;
}
