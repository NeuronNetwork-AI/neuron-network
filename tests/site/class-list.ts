type ClassList = { contains: (name: string) => boolean; add: (name: string) => void; remove: (name: string) => void; toggle: (name: string, on?: boolean) => void };

export function classListOf(node: { className: string }): ClassList {
  const names = () => node.className.split(/\s+/).filter(Boolean);
  const without = (name: string) => names().filter((n) => n !== name);
  const add = (name: string) => { node.className = [...without(name), name].join(" "); };
  const remove = (name: string) => { node.className = without(name).join(" "); };
  const contains = (name: string) => names().includes(name);
  const toggle = (name: string, on = !contains(name)) => (on ? add(name) : remove(name));
  return { contains, add, remove, toggle };
}
