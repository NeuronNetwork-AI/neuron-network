import { MachineLink } from "./link.ts";
import { MachineProgram } from "./program.ts";
import { Server } from "./server.ts";

const USAGE = "node packages/private-question/machine-link/run.ts SITE PROGRAM [its options]";
const say = (line: string): void => console.error(line);

async function run(site: string, command: string, args: readonly string[]): Promise<void> {
  const leaving = new AbortController();
  const program = await MachineProgram.start(command, args);
  console.log(JSON.stringify(program.listed));
  for (const name of ["SIGTERM", "SIGINT"]) process.once(name, () => leaving.abort());
  void program.left.then(() => {
    if (!leaving.signal.aborted) process.exitCode = 1;
    leaving.abort();
  });
  const server = new Server(site.replace(/\/+$/, ""), leaving.signal);
  try {
    await new MachineLink({ program, server, signal: leaving.signal, say }).run();
  } finally {
    leaving.abort();
    await program.leave();
  }
}

const [site, command, ...args] = process.argv.slice(2);
if (site === undefined || command === undefined) {
  console.error(USAGE);
  process.exitCode = 2;
} else {
  await run(site, command, args);
}
