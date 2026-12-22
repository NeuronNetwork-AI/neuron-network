import { Keypair } from "@solana/web3.js";
import { expect } from "chai";
import { mkdtempSync, rmSync, writeFileSync } from "fs";
import { homedir, tmpdir } from "os";
import { join } from "path";
import { expandEnv, expandHome, loadConfig, own, readKeypair, resolveRpc, rpcRedactor, validateConfig } from "../../plugins/agent/src/config";

const WALLET = "11111111111111111111111111111111";
const base = { rpcUrl: "http://127.0.0.1:8899", feePayerKeypair: "fee.json", agents: {} };
const priced = (price: unknown) => ({ ...base, tools: { search: { price, payTo: WALLET } } });
const refusal = (run: () => unknown) => {
  try {
    run();
    return "accepted";
  } catch (e) {
    return (e as Error).message;
  }
};

describe("plugin config: validation", () => {
  for (const notAnObject of [null, "{}", 7]) {
    it(`refuses ${JSON.stringify(notAnObject)} as a config`, () => {
      expect(refusal(() => validateConfig(notAnObject))).to.equal("Neuron config must be a JSON object");
    });
  }

  it("names every missing part of an empty object at once", () => {
    const message = refusal(() => validateConfig({}));

    expect(message).to.include("rpcUrl must be an http(s) URL");
    expect(message).to.include("feePayerKeypair is required");
    expect(message).to.include("agents must be an object");
  });

  for (const price of ["0", "0.00", "-1", "1e3", ".5", "", 0.02]) {
    it(`refuses the tool price ${JSON.stringify(price)}`, () => {
      expect(refusal(() => validateConfig(priced(price)))).to.include("tools.search.price must be a decimal string greater than zero");
    });
  }

  it("accepts the smallest price of one millionth", () => {
    expect(validateConfig(priced("0.000001")).tools!.search.price).to.equal("0.000001");
  });

  it("refuses an agent whose owner is not a wallet address and who has no session key", () => {
    const message = refusal(() => validateConfig({ ...base, agents: { bot: { owner: "abc!" } } }));

    expect(message).to.include("agents.bot.owner must be a public key");
    expect(message).to.include("agents.bot.sessionKeypair is required");
  });

  it("accepts batch limits exactly at both ends", () => {
    const low = validateConfig({ ...base, batch: { maxReceipts: 1, maxDelayMs: 100 } });
    const high = validateConfig({ ...base, batch: { maxReceipts: 1024, maxDelayMs: 3_600_000 } });

    expect([low.batch!.maxReceipts, high.batch!.maxReceipts]).to.deep.equal([1, 1024]);
  });

  for (const [batch, error] of [
    [{ maxReceipts: 0 }, "batch.maxReceipts must be an integer 1..1024"],
    [{ maxReceipts: 1025 }, "batch.maxReceipts must be an integer 1..1024"],
    [{ maxReceipts: 1.5 }, "batch.maxReceipts must be an integer 1..1024"],
    [{ maxDelayMs: 99 }, "batch.maxDelayMs must be 100..3600000"],
    [{ maxDelayMs: 3_600_001 }, "batch.maxDelayMs must be 100..3600000"],
  ] as const) {
    it(`refuses the batch setting ${JSON.stringify(batch)}`, () => {
      expect(refusal(() => validateConfig({ ...base, batch }))).to.include(error);
    });
  }

  it("accepts a cache time of zero, which means always fetch", () => {
    expect(validateConfig({ ...base, allowanceCacheMs: 0 }).allowanceCacheMs).to.equal(0);
  });

  for (const key of ["allowanceCacheMs", "allowanceFetchTimeoutMs", "maxStalenessMs", "confirmTimeoutMs"]) {
    it(`refuses a negative ${key}`, () => {
      expect(refusal(() => validateConfig({ ...base, [key]: -1 }))).to.include(`${key} must be an integer 0..3600000`);
    });
  }

  it("refuses a header that is not text and a program id that is not an address", () => {
    const message = refusal(() => validateConfig({ ...base, rpcHeaders: { auth: 5 }, programs: { receipts: "nope" } }));

    expect(message).to.include("rpcHeaders.auth must be a string");
    expect(message).to.include("programs.receipts must be a public key");
  });
});

describe("plugin config: environment, home folder and RPC address", () => {
  afterEach(() => delete process.env.NEURON_EMPTY_VAR);

  it("treats a variable set to nothing as not set", () => {
    process.env.NEURON_EMPTY_VAR = "";

    expect(refusal(() => expandEnv("key=${NEURON_EMPTY_VAR}", "rpcUrl"))).to.equal("rpcUrl uses ${NEURON_EMPTY_VAR}, but NEURON_EMPTY_VAR is not set");
  });

  it("expands only a leading home shorthand", () => {
    expect(expandHome("~")).to.equal(homedir());
    expect(expandHome("~/keys/a.json")).to.equal(join(homedir(), "keys/a.json"));
    expect(expandHome("/tmp/~/a.json")).to.equal("/tmp/~/a.json");
    expect(expandHome("~someone/a.json")).to.equal("~someone/a.json");
  });

  it("refuses an RPC address that is not http", () => {
    expect(refusal(() => resolveRpc({ rpcUrl: "ws://127.0.0.1:8900" }))).to.equal("rpcUrl must be http(s)");
  });

  it("refuses an RPC address that is not a URL without repeating it", () => {
    expect(refusal(() => resolveRpc({ rpcUrl: "http://[secret-key" }))).to.equal("rpcUrl is not a valid URL");
  });

  it("scrubs a password that is percent-encoded in the address once it is decoded", () => {
    const redact = rpcRedactor({ url: "https://me:p%40ssw0rd@rpc.example.com/", headers: {} });

    expect(redact("login failed for p@ssw0rd")).to.equal("login failed for ***");
  });

  it("does not find a priced tool on an empty price list or among inherited names", () => {
    expect(own(undefined, "search")).to.equal(undefined);
    expect(own({ search: 1 }, "hasOwnProperty")).to.equal(undefined);
    expect(own({ search: 1 }, "search")).to.equal(1);
  });
});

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
