import { joined } from "../state/numbers.ts";

export function aboutCharacter(persona: string | null, likes: readonly string[]): string {
  const untold = likes.filter((like) => !persona?.includes(like));
  const about = persona ?? "Continues the story between lines.";
  return untold.length > 0 ? `${about} Likes ${joined(untold)}.` : about;
}
