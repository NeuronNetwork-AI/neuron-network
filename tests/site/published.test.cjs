"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const lines = fs.readFileSync(path.join(__dirname, "../../deploy/site/Dockerfile"), "utf8").split("\n");

test("the site's image takes out the deploy folder after it copies the site", () => {
  const copied = lines.lastIndexOf("COPY apps/site/ /srv/");
  assert.notEqual(copied, -1);
  assert.ok(lines.indexOf("RUN rm -r /srv/deploy") > copied);
});
