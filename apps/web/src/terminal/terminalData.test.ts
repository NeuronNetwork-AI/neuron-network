import { expect, test } from "vite-plus/test";
import { parseChatEvent } from "./conversation/parseEvent.ts";
import { added, changeTurn, NEW_CONVERSATION } from "./conversation/conversation.ts";
import { newTurn, working } from "./conversation/turn.ts";
import { recall } from "./composer/history.ts";
import { usablePass } from "../wallet/pass.ts";
import { parseRecents } from "./memory/recents.ts";
import { parseTyped } from "./memory/typed.ts";

const SAVED =
  '[{"id":"c9","title":"Hi","model":"qwen","name":"Qwen","at":5,"turns":[' +
  '{"turn":1,"text":"Hi","reply":"Hello.","tokens":2,"steps":1,"ms":900,"ended":"limit",' +
  '"session":"S1","promptTx":"T1","answerSlot":7,"slots":[3,4]}]}]';

test("a conversation saved by the old page is read back whole", () => {
  expect(parseRecents(SAVED)).toEqual([
    {
      id: "c9",
      title: "Hi",
      model: "qwen",
      name: "Qwen",
      at: 5,
      turns: [
        {
          turn: 1,
          text: "Hi",
          reply: "Hello.",
          tokens: 2,
          steps: 1,
          ms: 900,
          ended: "limit",
          session: "S1",
          promptTx: "T1",
          answerSlot: 7,
          slots: [3, 4],
        },
      ],
    },
  ]);
});

test.for(["{broken", "null", '{"id":"c1"}', '[null,7,"x",{"id":1}]', null])(
  "saved conversations that read %s are an empty list",
  (saved) => {
    expect(parseRecents(saved)).toEqual([]);
  },
);

test("one broken conversation or turn doesn't lose the others", () => {
  const saved =
    '[{"id":"a"},{"id":"b","title":"B","turns":[null,{"turn":2,"text":"ok"},{"turn":"x"}]}]';

  const [kept, ...others] = parseRecents(saved);

  expect(others).toEqual([]);
  expect(kept?.turns.map((turn) => turn.text)).toEqual(["ok"]);
});

test("only the last 50 typed lines that are text are recalled", () => {
  const saved = JSON.stringify([7, ...Array.from({ length: 60 }, (_, index) => `line ${index}`)]);

  const typed = parseTyped(saved);

  expect(typed).toHaveLength(50);
  expect(typed[0]).toBe("line 10");
});

test("a pass is used only while it has more than a minute left", () => {
  const saved = '{"pass":"p","wallet":"w","until":100000}';

  expect(usablePass(saved, 39_999)?.pass).toBe("p");
  expect(usablePass(saved, 40_000)).toBeNull();
  expect(usablePass("{broken", 0)).toBeNull();
});

test.for([
  "",
  "{",
  "[]",
  '{"type":7}',
  '{"type":"constructor"}',
  '{"type":"you","turn":"1","text":"x"}',
  '{"type":"text","turn":1,"text":5}',
])("the event %s is not heard", (data) => {
  expect(parseChatEvent(data)).toBeNull();
});

test("the arrows walk back through what was typed and leave a half-written line alone", () => {
  const typed = ["one", "two"];

  expect(recall({ typed, back: -1 }, "", "older")).toEqual({ back: 1, draft: "two" });
  expect(recall({ typed, back: 1 }, "two", "older")).toEqual({ back: 0, draft: "one" });
  expect(recall({ typed, back: 1 }, "two", "newer")).toEqual({ back: -1, draft: "" });
  expect(recall({ typed, back: -1 }, "half", "older")).toBeNull();
});

test("a new word changes only the line it belongs to, so the others aren't drawn again", () => {
  const line = (text: string) => ({ kind: "turn", turn: newTurn(text, "Qwen") }) as const;
  const two = added(added(NEW_CONVERSATION, line("first")), line("second"));
  const [first, second] = two.panes[0]?.entries ?? [];

  const after = changeTurn(two, second?.key, (turn) => working(turn, "Writing"));

  expect(after.panes[0]?.entries[0]).toBe(first);
  expect(after.panes[0]?.entries[1]).not.toBe(second);
});
