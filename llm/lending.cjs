"use strict";

const LINKS_FILE = "lane-links.json";
const GATE_HEADING = "Neuron Network: the gate says which wallets may lend";
const TRIAL_ANSWERS = 100;
const STATUSES = ["waiting for its card check", "waiting for the gate", "trial", "working", "paused by the gate", "out", "removed"];

function linkMessage() {
  return "";
}

function readLinks() {
  return new Map();
}

function signedGate() {
  return { body: "", signature: "", key: "" };
}

function machineRows() {
  return [];
}

class Lending {
  constructor() {}

  linkedWallets() {
    return [];
  }

  async passing() {
    return new Set();
  }

  async push() {
    return false;
  }

  prepareLink() {
    return { message: "", at: 0 };
  }

  async mine() {
    return [];
  }
}

module.exports = { Lending, linkMessage, readLinks, signedGate, machineRows, LINKS_FILE, GATE_HEADING, TRIAL_ANSWERS, STATUSES };
