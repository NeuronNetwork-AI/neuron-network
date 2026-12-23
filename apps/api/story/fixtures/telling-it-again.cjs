"use strict";

const fs = require("fs");
const path = require("path");
const { ask, keypair, told, world } = require("./world.cjs");

const BEGAN = Date.parse("2026-12-06T00:49:41.000Z");
const TURN_MS = 11 * 60_000;
const MIA = { wallet: keypair().publicKey.toBase58(), by: "Ann", name: "Mia", trait: "shy", type: "cat", love: "the moon", about: "a shy cat who loves the moon" };
const WELCOME = ["arrives", "speaks", "answered"];

function readersCharacters() {
  const noted = [];
  let step = null;
  let arrived = false;
  let said = 0;
  let tries = 0;
  const goOn = () => {
    [step, tries] = [step + 1, 0];
    if (step === WELCOME.length) [step, arrived] = [null, true];
  };
  const guests = {
    announce: () => {},
    turn: (chapter) => (step === null ? null : { guest: MIA, step: WELCOME[step], again: chapter > 2 }),
    playing: () => (arrived ? [{ guest: MIA }] : []),
    wrote: ({ n, who, line }) => {
      noted.push(["wrote", n, who, line]);
      if (who === MIA.name) said += 1;
      goOn();
    },
    passed: () => {
      noted.push(["passed"]);
      if (++tries === 2) goOn();
    },
    noteLine: (wallet, { n, who, line }) => {
      noted.push(["line", wallet, n, who, line]);
      if (who === MIA.name) said += 1;
    },
    saidOf: () => said,
    staying: () => (arrived ? { guest: MIA } : null),
    listing: () => (arrived ? [{ name: MIA.name, about: MIA.about, by: MIA.by, wallet: MIA.wallet, lines: said, playing: true }] : []),
    toJSON: () => ({ arrived }),
  };
  return { noted, sendMia: () => { step = 0; }, profiles: { guests, info: () => ({ waiting: 0 }), noteAsk: (entry) => noted.push(["ask", entry]) } };
}

async function tellIt(dir, timers) {
  timers.enable({ apis: ["Date"], now: BEGAN });
  const readers = readersCharacters();
  const dealt = [];
  const picks = { addLine: (entry, hash) => dealt.push([entry.type, entry.n, hash]), info: () => ({ size: 10, sheets: 0, picks: 0, wallets: 0 }), toJSON: () => ({ open: [] }) };
  const w = world();
  const events = [];
  const said = [];
  const runs = [];
  let stopping = false;
  const start = async (more) => {
    const { story, feed, said: words } = await told(dir, w, { profiles: readers.profiles, picks, soFar: true, pauseMs: TURN_MS, sleep: async (ms) => timers.tick(ms), stopping: () => stopping, ...more });
    const ended = () => {
      events.push(...feed.recorded);
      said.push(...words);
      runs.push({ hello: story.hello(), info: story.info(), chapterAt: story.chapterAt, turnMs: story.turnMs });
    };
    return { story, ended };
  };

  const first = await start({ turns: 99 });
  ask(first.story, "max");
  ask(first.story, "narrator");
  const stopped = new Promise((stop) => {
    w.reply = (question, k) => {
      if (k === 2) return '"What is it? What does Max say?"';
      if (k === 4) return 'Ben said, "You are a great picker-up! Let us find a cozy place. I have some';
      if (k === 6) w.breaks = 1;
      if (k === 7) readers.sendMia();
      if (k >= 12 && k <= 14) return "Nobody speaks";
      if (k === 18) {
        ask(first.story, "lily");
        first.story.leaveTurn();
        first.story.save();
        [stopping, w.breaks] = [true, 1];
        setImmediate(stop);
        return "";
      }
      return null;
    };
  });
  first.story.run();
  await stopped;
  first.ended();
  const stoppedAt = fs.readFileSync(path.join(dir, "state.json"), "utf8");

  stopping = false;
  w.breaks = 0;
  w.reply = (question, k) => (k === 22 ? "They lived happily ever after." : null);
  w.chain = w.boot(false);
  const second = await start({ turns: 18 });
  await second.story.run();
  second.ended();

  w.keepsChain = false;
  w.chains = 2;
  w.chain = w.boot(true);
  const third = await start({ turns: 23, seasonTurns: 3, kept: false });
  await third.story.run();
  third.ended();
  return { events, said, runs, asked: w.asked, noted: readers.noted, dealt, stoppedAt };
}

module.exports = { tellIt };
