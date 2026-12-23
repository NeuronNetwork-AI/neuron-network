import { fork } from "node:child_process";
import path from "node:path";
import type { Moment } from "./moment.ts";

const SCRIPT = path.join(import.meta.dirname, "draw.ts");

export type DrawJob = { id: number; moment: Moment };
export type Drawn = { id: number; png: string } | { id: number; error: string; cannotStart: boolean };
export type Drawer = { isReady: () => boolean; draw: (job: DrawJob) => void; stop: () => void };
export type DrawerNews = { onDrawn: (drawn: Drawn) => void; onGone: () => void };
export type StartDrawer = (news: DrawerNews) => Drawer;

export const drawerWith = (fonts: string): StartDrawer => ({ onDrawn, onGone }) => {
  const child = fork(SCRIPT, [fonts], { stdio: ["ignore", "ignore", "inherit", "ipc"] });
  child.unref();
  child.channel?.unref();
  child.on("message", (drawn) => onDrawn(drawn as Drawn));
  child.on("exit", onGone);
  child.on("error", onGone);
  return { isReady: () => child.connected, draw: (job) => void child.send(job), stop: () => void child.kill("SIGKILL") };
};
