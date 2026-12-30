export type Platform = { readonly name: string; readonly said: string };
export type Asset = { readonly name: string; readonly digest: string | null };

export const PLATFORMS: readonly Platform[] = [
  { name: "linux-x86_64", said: "Linux" },
  { name: "macos-arm64", said: "Mac (Apple chips)" },
  { name: "windows-x86_64", said: "Windows" },
];

const START = "<!-- downloads -->";
const END = "<!-- /downloads -->";

const listed = (platforms: readonly Platform[]) => platforms.map(({ said }) => said).join(", ");

export const stillComing = (platforms: readonly Platform[]) =>
  `**Still being built:** ${listed(platforms)}. Each download is added below as soon as it is ready.`;

export const notBuilt = (platforms: readonly Platform[]) =>
  `**Not ready yet:** ${listed(platforms)}. It will be added below once it is built.`;

export function missingFrom(tag: string, assets: readonly Asset[]): Platform[] {
  const names = new Set(assets.map(({ name }) => name));
  const isThere = ({ name }: Platform) =>
    [".tar.gz", ".zip"].some((ending) => {
      const download = `neuron-node-${tag}-${name}${ending}`;
      return names.has(download) && names.has(`${download}.sha256`);
    });
  return PLATFORMS.filter((platform) => !isThere(platform));
}

export function filesToAdd(ours: readonly Asset[], there: readonly Asset[]): string[] {
  const digests = new Map(there.map(({ name, digest }) => [name, digest]));
  const missing = ours.filter(({ name }) => !digests.has(name));
  if (missing.length === 0) return [];
  const other = ours.find(({ name, digest }) => digests.has(name) && digests.get(name) !== digest);
  if (other) throw new Error(`The release has ${other.name} from another build, without the file that goes with it. Delete it there, then run this again.`);
  return missing.map(({ name }) => name);
}

export function withNews(body: string, news: string | null): string {
  const from = body.indexOf(START);
  const to = body.indexOf(END);
  const hasNews = from >= 0 && to > from;
  const rest = hasNews ? body.slice(0, from) + body.slice(to + END.length).trimStart() : body;
  return news === null ? rest : `${START}\n${news}\n${END}\n\n${rest}`;
}
