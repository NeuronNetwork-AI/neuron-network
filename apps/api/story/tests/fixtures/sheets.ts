import { loadCast } from "../../cast.ts";
import { found } from "../../../../../tests/shared/found.ts";

type Sheet = ReturnType<typeof sheet>;
type Given = [lines?: string[], likes?: string[]];

export const castFile = loadCast();
export const sheet = (id: string, lines: string[] = [], likes: string[] = []) => ({ ...found(castFile.characters.find((c) => c.id === id)), lines, likes });
export const cast = (lily: Given, ben: Given, max: Given): [Sheet, Sheet, Sheet] => [sheet("lily", ...lily), sheet("ben", ...ben), sheet("max", ...max)];
