import type { LoadFile } from "../environment.ts";
import { NeuronFile } from "./neuronFile.ts";
import type { PointsState } from "./neuronFile.ts";
import { readPoints } from "./readPoints.ts";
import type { Reading } from "./readPoints.ts";

export const POINTS_IN_FILE = 73124;
export const FIRST_POINTS = 3000;
const HALF = POINTS_IN_FILE >> 1;
const TRIES = 3;
const PAUSE_MS = 1_500;

export type Points = PointsState & {
  readonly ended: boolean;
  readonly failed: boolean;
};

export type PointsDownload = {
  readonly points: () => Points;
  readonly follow: (follower: (points: Points) => void) => () => void;
  readonly start: () => () => void;
};

type DownloadParts = {
  readonly load: LoadFile;
  readonly isSmall: boolean;
};

async function tryToRead(reading: Reading, signal: AbortSignal): Promise<boolean> {
  try {
    await readPoints(reading, signal);
    return true;
  } catch {
    return false;
  }
}

async function readWithRetries(reading: Reading, signal: AbortSignal): Promise<void> {
  for (let tries = 0; tries < TRIES; tries++) {
    if (tries) await new Promise((resume) => setTimeout(resume, PAUSE_MS * tries));
    if (signal.aborted || (await tryToRead(reading, signal))) return;
  }
}

function createFollowers(points: () => Points) {
  const followers = new Set<(points: Points) => void>();
  return {
    tell: () => followers.forEach((follower) => follower(points())),
    follow: (follower: (points: Points) => void) => {
      followers.add(follower);
      follower(points());
      return () => void followers.delete(follower);
    },
  };
}

export function createPointsDownload({ load, isSmall }: DownloadParts): PointsDownload {
  const halfPoints = isSmall ? HALF : null;
  const file = new NeuronFile(POINTS_IN_FILE, halfPoints);
  let ended = false;
  let failed = false;
  const points = (): Points => {
    const { total, cell, got, bytes } = file;
    return { total, cell, got, bytes, ended, failed };
  };
  const { follow, tell } = createFollowers(points);

  async function download(signal: AbortSignal): Promise<void> {
    await readWithRetries({ load, file, halfPoints, tell }, signal);
    if (signal.aborted) return;
    failed = file.got < FIRST_POINTS;
    ended = true;
    tell();
  }

  return {
    points,
    follow,
    start: () => {
      const stop = new AbortController();
      if (!ended) void download(stop.signal);
      return () => stop.abort();
    },
  };
}
