"use strict";

const { sendJson, clientOf } = require("../http/index.cjs");
const { passUpload, UPLOAD } = require("./models.cjs");

const TOO_MANY = { error: "rate", message: "Too many requests; try again in a few seconds" };
const NOT_OPEN = { error: "closed", message: "The terminal isn't open right now." };
const NO_LANE = { error: "lane", message: "This chain doesn't have the model lane." };
const NODE_SILENT = { error: "node", message: "The node didn't answer; try again in a moment." };

const serves = ({ path, matching }, url) => url === path || (matching !== undefined && matching.test(url));

function modelsRoutes({ allowed, nodeUrl, lane, list }) {
  const offered = (req, res) => {
    if (!list) return sendJson(res, 404, NOT_OPEN);
    if (!allowed(clientOf(req), 2)) return sendJson(res, 429, TOO_MANY);
    return list().then((models) => sendJson(res, 200, models), () => sendJson(res, 502, NODE_SILENT));
  };

  // A model's file, from the key that adds models. A piece is checked against a signature.
  const upload = (req, res) => {
    if (!lane) return sendJson(res, 404, NO_LANE);
    if (!allowed(clientOf(req), 5)) return sendJson(res, 429, TOO_MANY);
    return passUpload(req, res, nodeUrl());
  };

  const routes = [
    { method: "GET", path: "/feed/models", answer: offered },
    { method: "GET", matching: UPLOAD, answer: upload },
    { method: "POST", matching: UPLOAD, answer: upload },
  ];
  const find = (method, url) => routes.find((r) => r.method === method && serves(r, url));

  return {
    takes: (method, url) => find(method, url) !== undefined,
    answer: (req, res, url) => find(req.method, url).answer(req, res, url),
  };
}

module.exports = { modelsRoutes };
