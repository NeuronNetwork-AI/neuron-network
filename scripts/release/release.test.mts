import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import type { TestContext } from "node:test";
import { PLATFORMS } from "./downloads.mts";
import { digestOf, FakeGitHub } from "./fake-gh.mts";
import { addDownload, finish } from "./release.mts";

const TAG = "v0.2.0";
const RUN = "https://github.com/a/b/actions/runs/7";
const LINUX = "neuron-node-v0.2.0-linux-x86_64.tar.gz";
const MAC = "neuron-node-v0.2.0-macos-arm64.tar.gz";
const WINDOWS = "neuron-node-v0.2.0-windows-x86_64.zip";
const COMING = (names: string) => `<!-- downloads -->\n**Still being built:** ${names}. Each download is added below as soon as it is ready.\n<!-- /downloads -->\n\nWhat's changed`;

function built(t: TestContext, name: string, program = "program"): string {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "neuron-release-"));
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  fs.writeFileSync(path.join(folder, name), program);
  fs.writeFileSync(path.join(folder, `${name}.sha256`), `${program}'s sum`);
  return folder;
}

const namesOn = (github: FakeGitHub) => github.release?.assets.map(({ name }) => name);

test("the first download built makes the release, which says what is still coming", (t) => {
  const github = new FakeGitHub();

  addDownload(github.gh, TAG, built(t, LINUX));

  assert.deepEqual(namesOn(github), [LINUX, `${LINUX}.sha256`]);
  assert.equal(github.release?.body, COMING("Mac (Apple chips), Windows"));
});

test("each later download is added, and the last one clears the note", (t) => {
  const github = new FakeGitHub();
  const bodies = [LINUX, WINDOWS, MAC].map((name) => {
    addDownload(github.gh, TAG, built(t, name));
    return github.release?.body;
  });

  assert.deepEqual(bodies, [COMING("Mac (Apple chips), Windows"), COMING("Mac (Apple chips)"), "What's changed"]);
  assert.deepEqual(finish(github.gh, TAG, RUN), []);
  assert.deepEqual(github.tickets, []);
});

test("two downloads ready at the same moment both get on the one release", (t) => {
  const github = new FakeGitHub();
  github.beforeCreate = () => {
    github.beforeCreate = () => {};
    addDownload(github.gh, TAG, built(t, WINDOWS));
  };

  addDownload(github.gh, TAG, built(t, LINUX));

  assert.deepEqual(namesOn(github), [WINDOWS, `${WINDOWS}.sha256`, LINUX, `${LINUX}.sha256`]);
});

test("a second build of a download that is already there changes nothing", (t) => {
  const github = new FakeGitHub();
  addDownload(github.gh, TAG, built(t, MAC, "first"));

  const added = addDownload(github.gh, TAG, built(t, MAC, "second"));

  assert.deepEqual(added, []);
  assert.deepEqual(github.release?.assets.map(({ digest }) => digest), [digestOf("first"), digestOf("first's sum")]);
});

test("a half-added download is completed by the same build, and refused from another", (t) => {
  const github = new FakeGitHub();
  github.release = { body: "", assets: [{ name: MAC, digest: digestOf("first") }] };

  assert.throws(() => addDownload(github.gh, TAG, built(t, MAC, "second")), /from another build/);
  assert.deepEqual(addDownload(github.gh, TAG, built(t, MAC, "first")), [`${MAC}.sha256`]);
});

test("a download that never got built is said on the release and in one ticket", (t) => {
  const github = new FakeGitHub();
  addDownload(github.gh, TAG, built(t, LINUX));
  addDownload(github.gh, TAG, built(t, WINDOWS));

  finish(github.gh, TAG, RUN);
  const missing = finish(github.gh, TAG, RUN);

  assert.deepEqual(missing.map(({ said }) => said), ["Mac (Apple chips)"]);
  assert.equal(github.release?.body, "<!-- downloads -->\n**Not ready yet:** Mac (Apple chips). It will be added below once it is built.\n<!-- /downloads -->\n\nWhat's changed");
  assert.deepEqual(github.tickets.map(({ title }) => title), ["v0.2.0 is missing a download: Mac (Apple chips)"]);
  assert.match(github.tickets[0]?.body ?? "", /actions\/runs\/7/);
});

test("when nothing got built there is no release, and the ticket names all three", () => {
  const github = new FakeGitHub();

  finish(github.gh, TAG, RUN);

  assert.equal(github.release, null);
  assert.deepEqual(github.tickets.map(({ title }) => title), ["v0.2.0 is missing a download: Linux, Mac (Apple chips), Windows"]);
});

test("a download without its sha256 file still counts as missing", () => {
  const github = new FakeGitHub();
  github.release = { body: "", assets: [LINUX, `${LINUX}.sha256`, WINDOWS, `${WINDOWS}.sha256`, MAC].map((name) => ({ name, digest: null })) };

  assert.deepEqual(finish(github.gh, TAG, RUN).map(({ name }) => name), ["macos-arm64"]);
});

test("a release that can't be read is not taken for a missing one", (t) => {
  const asked: string[] = [];
  const failing = (args: readonly string[]) => {
    asked.push(args[0] ?? "");
    throw new Error("gh api failed: HTTP 503");
  };

  assert.throws(() => addDownload(failing, TAG, built(t, LINUX)), /HTTP 503/);
  assert.deepEqual(asked, ["api"]);
});

test("the release workflow builds the three platforms the script waits for", () => {
  const workflow = fs.readFileSync(path.join(import.meta.dirname, "../../.github/workflows/release.yml"), "utf8");
  const names = [...workflow.matchAll(/^ {6}name: (\S+)$/gm)].map(([, name]) => name);

  assert.deepEqual([...new Set(names)].sort(), PLATFORMS.map(({ name }) => name).sort());
});
