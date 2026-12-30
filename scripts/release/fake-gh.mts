import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { Asset } from "./downloads.mts";
import type { Gh } from "./release.mts";

type Release = { body: string; assets: Asset[] };

export const digestOf = (text: string) => `sha256:${crypto.createHash("sha256").update(text).digest("hex")}`;

export class FakeGitHub {
  release: Release | null = null;
  readonly tickets: { title: string; body: string }[] = [];
  beforeCreate = () => {};

  readonly gh: Gh = (args, input = "") => {
    const [noun, verb, tag = "", ...rest] = args;
    if (noun === "api") return this.#read();
    if (noun === "issue") return this.#issue(verb === "create", args);
    if (verb === "create") return this.#create(tag);
    if (verb === "edit") return this.#edit(input);
    return this.#upload(rest);
  };

  #read(): string {
    if (!this.release) throw new Error("gh api failed: Not Found (HTTP 404)");
    return JSON.stringify(this.release);
  }

  #create(tag: string): string {
    this.beforeCreate();
    if (this.release) throw new Error(`a release with the same tag name already exists: ${tag}`);
    this.release = { body: "What's changed", assets: [] };
    return "";
  }

  #edit(body: string): string {
    if (this.release) this.release.body = body;
    return "";
  }

  #upload(files: string[]): string {
    for (const file of files) this.release?.assets.push({ name: path.basename(file), digest: digestOf(fs.readFileSync(file, "utf8")) });
    return "";
  }

  #issue(isNew: boolean, args: readonly string[]): string {
    const valueOf = (flag: string) => args[args.indexOf(flag) + 1] ?? "";
    if (isNew) this.tickets.push({ title: valueOf("--title"), body: valueOf("--body") });
    return isNew ? "" : JSON.stringify(this.tickets);
  }
}
