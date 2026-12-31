export const HEADING = "Neuron Network: an operator's report";
const MESSAGE_MAX = 4096;

export function bodyOf(message: unknown): unknown {
  if (typeof message !== "string" || message.length > MESSAGE_MAX || !message.startsWith(`${HEADING}\n`)) return null;
  try {
    const text = message.slice(HEADING.length + 1);
    const read: unknown = JSON.parse(text);
    const saysMoreThanIsRead = JSON.stringify(read) !== text;
    return saysMoreThanIsRead ? null : read;
  } catch {
    return null;
  }
}
