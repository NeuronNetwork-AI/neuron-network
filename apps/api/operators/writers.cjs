const fs = require("fs");
const path = require("path");

const STANDING_FILE = "lane-operators.json";
const INVITED_FILE = "lane-invited.json";
const REQUESTS_FILE = "lane-requests.json";
const CARDS_FILE = "lane-cards.json";
const REQUEST_KEEP_SECS = 14 * 24 * 60 * 60;

function standingPath(dataDir) {
  return path.join(dataDir, STANDING_FILE);
}

function readStanding(dataDir) {
  try {
    return JSON.parse(fs.readFileSync(standingPath(dataDir), "utf8"));
  } catch (e) {
    if (e.code === "ENOENT") return {};
    throw e;
  }
}

function readCards(dataDir) {
  try {
    const kept = JSON.parse(fs.readFileSync(path.join(dataDir, CARDS_FILE), "utf8"));
    return kept && typeof kept === "object" && !Array.isArray(kept) ? kept : {};
  } catch {
    return {};
  }
}

function readInvited(dataDir, first) {
  const file = path.join(dataDir, INVITED_FILE);
  try {
    const kept = JSON.parse(fs.readFileSync(file, "utf8"));
    const keys = Array.isArray(kept) ? kept : kept && kept.keys;
    if (!Array.isArray(keys) || !keys.every((k) => typeof k === "string")) throw new Error("it doesn't list keys");
    return keys;
  } catch (e) {
    if (e.code === "ENOENT") return first;
    console.error(`${file} can't be read (${e.message}): the Operators page lists the keys the driver started with`);
    return first;
  }
}

function readRequests(dataDir, now) {
  const file = path.join(dataDir, REQUESTS_FILE);
  try {
    const kept = JSON.parse(fs.readFileSync(file, "utf8"));
    if (!kept || typeof kept !== "object" || Array.isArray(kept)) throw new Error("it isn't a list of requests");
    return Object.keys(kept).filter((key) => now - kept[key] <= REQUEST_KEEP_SECS);
  } catch (e) {
    if (e.code === "ENOENT") return [];
    console.error(`${file} can't be read (${e.message}): nobody is shown as waiting`);
    return [];
  }
}

/** Whether the machine at `key` is let in, waiting to be, or not known. A key the node lists is
 *  let in whether or not its request is still kept. */
function joinStatus(dataDir, first, key, now = Date.now() / 1000) {
  if (readInvited(dataDir, first).includes(key)) return "invited";
  return readRequests(dataDir, now).includes(key) ? "waiting" : "unknown";
}

function shownCards(kept) {
  const said = typeof kept === "number" ? { cards: kept } : kept ?? {};
  const cards = Number.isInteger(said.cards) && said.cards > 0 ? said.cards : 0;
  const hasMemory = cards > 0 && Number.isSafeInteger(said.cardBytes) && said.cardBytes > 0;
  return hasMemory ? { cards, cardBytes: said.cardBytes, shared: said.shared === true } : { cards };
}

function writerRow(key, standing, chances, cards) {
  return { key, written: standing.written, late: standing.late, wrong: standing.wrong, out: standing.wrong >= chances, ...shownCards(cards) };
}

function byMostWritten(a, b) {
  return b.written - a.written || a.key.localeCompare(b.key);
}

function writers(dataDir, first, chances) {
  const standing = readStanding(dataDir);
  const cards = readCards(dataDir);
  const none = { written: 0, late: 0, wrong: 0 };
  return readInvited(dataDir, first).map((key) => writerRow(key, standing[key] || none, chances, cards[key])).sort(byMostWritten);
}

module.exports = { writers, joinStatus, readInvited, readRequests, readStanding, STANDING_FILE, INVITED_FILE, REQUESTS_FILE, CARDS_FILE, REQUEST_KEEP_SECS };
