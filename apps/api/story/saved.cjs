"use strict";

const fs = require("fs");
const path = require("path");

const STATE_VERSION = 1;

function openState({ file, model, log = (m) => console.error(m) }) {
  const load = () => {
    if (!file) return null;
    try {
      const s = JSON.parse(fs.readFileSync(file, "utf8"));
      return s.version === STATE_VERSION && s.model === model ? s : null;
    } catch (_) {
      return null;
    }
  };

  const save = (story) => {
    if (!file) return;
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(`${file}.tmp`, JSON.stringify({ version: STATE_VERSION, model, ...story }));
      fs.renameSync(`${file}.tmp`, file);
    } catch (e) {
      log(`couldn't save the story to ${file}: ${e.message}`);
    }
  };

  return { load, save };
}

module.exports = { openState };
