function classListOf(node) {
  const names = () => node.className.split(/\s+/).filter(Boolean);
  const without = (name) => names().filter((n) => n !== name);
  const add = (name) => { node.className = [...without(name), name].join(" "); };
  const remove = (name) => { node.className = without(name).join(" "); };
  const contains = (name) => names().includes(name);
  const toggle = (name, on = !contains(name)) => (on ? add(name) : remove(name));
  return { contains, add, remove, toggle };
}

module.exports = { classListOf };
