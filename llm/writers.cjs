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
  try {
    return JSON.parse(fs.readFileSync(path.join(dataDir, INVITED_FILE), "utf8"));
  } catch (e) {
    if (e.code === "ENOENT") return first;
    throw e;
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
