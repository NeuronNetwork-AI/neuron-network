"use strict";

const { storyRoutes } = require("./routes.cjs");
const { openFeed } = require("./feed.cjs");
const { openState } = require("./saved.cjs");
const { openStory } = require("./telling.cjs");
const { parseMessage } = require("./asks.cjs");
const { loadCast, updateLikes, storyPersona, storyIntro, chapterOpening, isEcho } = require("./characters.cjs");
const { ZERO, PROGRAM_ID, Pages, hostOf, finish, headerBytes, textHash, nextHead, readEntries, seek, cutPage, pageOfRange, recordPda, parseRecord, parseText, decodeIx } = require("./pages.cjs");

module.exports = {
  storyRoutes, openFeed, openState, openStory, parseMessage, hostOf,
  loadCast, updateLikes, storyPersona, storyIntro, chapterOpening, isEcho,
  pages: { ZERO, PROGRAM_ID, Pages, hostOf, finish, headerBytes, textHash, nextHead, readEntries, seek, cutPage, pageOfRange, recordPda, parseRecord, parseText, decodeIx },
};
