"use strict";

const { storyRoutes } = require("./routes.cjs");
const { openFeed } = require("./feed.cjs");
const { openState } = require("./saved.cjs");
const { openAsks } = require("./asks-log.cjs");
const { openPages } = require("./posting.cjs");
const { parseMessage } = require("./asks.cjs");
const { loadCast, updateLikes, storyPersona, storyIntro, chapterOpening, chatSystem, chapterAsk, turnAsk, readerAsk, guestArrives, guestSays, guestAnswered, guestTalks, chatLine, isEcho } = require("./characters.cjs");
const { ZERO, PROGRAM_ID, Pages, hostOf, finish, headerBytes, textHash, nextHead, readEntries, seek, cutPage, pageOfRange, recordPda, parseRecord, parseText, decodeIx } = require("./pages.cjs");

module.exports = {
  storyRoutes, openFeed, openState, openAsks, openPages, parseMessage, hostOf,
  loadCast, updateLikes, storyPersona, storyIntro, chapterOpening, chatSystem, chapterAsk, turnAsk, readerAsk, guestArrives, guestSays, guestAnswered, guestTalks, chatLine, isEcho,
  pages: { ZERO, PROGRAM_ID, Pages, hostOf, finish, headerBytes, textHash, nextHead, readEntries, seek, cutPage, pageOfRange, recordPda, parseRecord, parseText, decodeIx },
};
