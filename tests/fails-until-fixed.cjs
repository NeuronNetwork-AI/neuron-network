"use strict";

async function failedCheck(body, args) {
  try {
    await body(...args);
    return null;
  } catch (error) {
    if (error.name !== "AssertionError") throw error;
    return error;
  }
}

function failsUntilFixed(bug, body) {
  return async (...args) => {
    const failure = await failedCheck(body, args);
    if (!failure) throw new Error(`fixed: "${bug}". Take failsUntilFixed off this test so it holds the right behaviour from now on.`);
  };
}

module.exports = { failsUntilFixed };
