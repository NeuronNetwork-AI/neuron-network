import { SHOW_READER_HEADING } from "./earlyHeading.ts";
import { OWN_HEADING, READER_HEADING } from "./headingText.ts";
import type { Reader } from "./useReader.ts";

function isOwnHeading({ link, me, expectedAddress }: Reader): boolean {
  if (link.kind !== "theirs") return true;
  return (me ? me.address : expectedAddress) === link.address;
}

export function ProfileHeading({ reader }: { readonly reader: Reader }) {
  const text = isOwnHeading(reader) ? OWN_HEADING : READER_HEADING;
  const drawn = reader.link.kind === "unread" ? "before-reading" : "read";
  return (
    <header className="profile__head">
      <p className="hud">Profile</p>
      <h1 key={`title-${drawn}`} suppressHydrationWarning>
        {text.title}
      </h1>
      <p key={`lead-${drawn}`} className="lead" suppressHydrationWarning>
        {text.beforeStory}
        <a href="/story/">live story</a>
        {text.afterStory}
      </p>
      <script dangerouslySetInnerHTML={{ __html: SHOW_READER_HEADING }} />
    </header>
  );
}
