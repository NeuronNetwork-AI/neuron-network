"use strict";

function gateSettings() {
  return {};
}

class Access {
  constructor() {}
  of(kind, id, fallback) {
    return fallback;
  }
}

module.exports = { gateSettings, Access };
