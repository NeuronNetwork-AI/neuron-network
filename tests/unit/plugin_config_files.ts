import { Keypair } from "@solana/web3.js";
import { expect } from "chai";
import { mkdtempSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { loadConfig, readKeypair } from "../../packages/agent-plugin/src/config";
import { base, refusal } from "./plugin_config_parts";

describe("plugin config: files", () => {
  let dir: string;
  const written = (name: string, content: string) => {
    writeFileSync(join(dir, name), content);
    return join(dir, name);
  };
  const HOME = process.env.HOME;
  const FROM_ENV = process.env.NEURON_NETWORK_CONFIG;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "neuron-config-"));
    delete process.env.NEURON_NETWORK_CONFIG;
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
    process.env.HOME = HOME;
    if (FROM_ENV === undefined) delete process.env.NEURON_NETWORK_CONFIG;
    else process.env.NEURON_NETWORK_CONFIG = FROM_ENV;
  });

  it("is off when no path is given and there is no default file", () => {
    process.env.HOME = dir;

    expect(loadConfig()).to.equal(null);
  });

  it("reports a named config file that is missing instead of turning itself off", () => {
    const missing = join(dir, "none.json");

    expect(refusal(() => loadConfig(missing))).to.equal(`can't read Neuron config ${missing}: ENOENT`);
  });

  it("reports a config file cut off mid-line as invalid JSON", () => {
    const cut = written("cut.json", '{"rpcUrl":"http://');

    expect(refusal(() => loadConfig(cut))).to.equal(`can't read Neuron config ${cut}: invalid JSON`);
  });

  it("prefers the path it is given over the one in the environment", () => {
    process.env.NEURON_NETWORK_CONFIG = written("env.json", JSON.stringify({ ...base, currencySymbol: "E" }));
    const given = written("given.json", JSON.stringify({ ...base, currencySymbol: "G" }));

    expect([loadConfig()!.currencySymbol, loadConfig(given)!.currencySymbol]).to.deep.equal(["E", "G"]);
  });

  it("reads a key file in the Solana command line format", () => {
    const key = Keypair.generate();
    const path = written("key.json", JSON.stringify(Array.from(key.secretKey)));

    expect(readKeypair(path).publicKey.toBase58()).to.equal(key.publicKey.toBase58());
  });

  it("does not quote any of a damaged key file in its error", () => {
    const path = written("key.json", "[17,201,33,");

    expect(refusal(() => readKeypair(path))).to.equal(`${path} is not valid JSON`);
  });

  it("says which key file is missing", () => {
    const path = join(dir, "none.json");

    expect(refusal(() => readKeypair(path))).to.equal(`can't read keypair file ${path} (ENOENT)`);
  });

  for (const [what, content] of [
    ["63 bytes", JSON.stringify(Array(63).fill(1))],
    ["a byte of 256", JSON.stringify([...Array(63).fill(1), 256])],
    ["a byte that is not whole", JSON.stringify([...Array(63).fill(1), 1.5])],
    ["an object", "{}"],
  ]) {
    it(`refuses a key file holding ${what}`, () => {
      const path = written("key.json", content);

      expect(refusal(() => readKeypair(path))).to.equal(`${path} is not a Solana keypair file`);
    });
  }
});
