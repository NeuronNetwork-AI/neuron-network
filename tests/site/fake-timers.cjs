function fakeTimers() {
  const waiting = [];
  const intervals = [];
  let last = 0;
  const setTimeout = (fn, ms = 0) => {
    last += 1;
    waiting.push({ id: last, fn, ms });
    return last;
  };
  const takeWhere = (wanted) => {
    const at = waiting.findIndex(wanted);
    return at < 0 ? null : waiting.splice(at, 1)[0];
  };
  const settle = async (upTo = 0) => {
    await new Promise(setImmediate);
    const due = takeWhere((timer) => timer.ms <= upTo);
    if (!due) return;
    due.fn();
    await settle(upTo);
  };
  const globals = {
    setTimeout,
    clearTimeout: (id) => takeWhere((timer) => timer.id === id),
    setInterval: (fn, ms) => intervals.push({ fn, ms }),
    clearInterval: (id) => intervals.splice(id - 1, 1),
    requestAnimationFrame: (fn) => setTimeout(fn),
  };
  return { globals, intervals, settle };
}

module.exports = { fakeTimers };
