const fs = require("fs");
const path = require("path");

const STANDING_FILE = "lane-operators.json";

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

function writerRow(key, standing, chances) {
  return { key, written: standing.written, late: standing.late, wrong: standing.wrong, out: standing.wrong >= chances };
}

function byMostWritten(a, b) {
  return b.written - a.written || a.key.localeCompare(b.key);
}

function writers(dataDir, keys, chances) {
  const standing = readStanding(dataDir);
  const none = { written: 0, late: 0, wrong: 0 };
  return keys.map((key) => writerRow(key, standing[key] || none, chances)).sort(byMostWritten);
}

module.exports = { writers, STANDING_FILE };
