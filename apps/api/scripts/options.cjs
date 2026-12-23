"use strict";

const os = require("os");
const path = require("path");

function option(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i < 0 ? fallback : process.argv[i + 1] ?? fallback;
}

const fileOption = (name, fallback) => path.resolve(option(name, path.join(os.homedir(), fallback)).replace(/^~(?=\/)/, os.homedir()));

module.exports = { option, fileOption };
