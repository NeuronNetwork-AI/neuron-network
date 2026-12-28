# Profile

Keeps readers' signed profiles, and shows what their characters did in the story.

A profile is a wallet and the one character it may send into the story. The page readers see is [apps/site/profile](../../site/profile). How to switch it on is in the [deploy guide](../deploy/README.md#readers-characters-and-profiles).

## What may surprise you

- An entry of the log proves by itself that the wallet chose that profile, so the message, the signature and the address are all kept.
- A character's name goes into the model's prompt, onto a public page and onto the chain for good. So only the name is typed, in letters only, and the rest is picked from lists. A name belongs to one character in the story at a time.
- With ten or more waiting, a friend no longer answers a new character, so the line moves faster. When the story is full, the character there longest leaves.
- A wallet with no profile gets an ordinary answer and not a 404, because a browser writes a 404 into its console as an error.
- A shared page sends a person on with a script and not a redirect, because a link preview would follow a redirect past the picture.
- A second process draws the pictures, because the drawing library is native code and could take the story down with it.
- Tests draw real pictures only with the typeface: `NEURON_FETCH_FONTS=1 sh packages/model/scripts/fetch.sh`.

## Must not

- Count a profile the log refused.
- Send a display name to the model. Only the character's name goes there.
- Put a reader's or the model's words into the page without escaping them.
- Change the message, a field of the log or a field of what is saved. Older entries would become unreadable.
