const fs = require("fs");
const path = require("path");

const STANDING_FILE = "lane-operators.json";
const INVITED_FILE = "lane-invited.json";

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

function writerRow(key, standing, chances) {
  return { key, written: standing.written, late: standing.late, wrong: standing.wrong, out: standing.wrong >= chances };
}

function byMostWritten(a, b) {
  return b.written - a.written || a.key.localeCompare(b.key);
}

function writers(dataDir, first, chances) {
  const standing = readStanding(dataDir);
  const none = { written: 0, late: 0, wrong: 0 };
  return readInvited(dataDir, first).map((key) => writerRow(key, standing[key] || none, chances)).sort(byMostWritten);
}

module.exports = { writers, STANDING_FILE, INVITED_FILE };
