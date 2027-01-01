import { z } from "zod";
import { refusal, ServerFailed } from "../contract/index.ts";

const Address = z.string().meta({ description: "An account on the chain, in base58" });

const OfferedModel = z.strictObject({
  id: z.string().meta({ description: "Its name in the Terminal, or its address when the Terminal doesn't offer it" }),
  name: z.string().meta({ description: "Its name on the team's list, or one made from its address" }),
  line: z.string().meta({ description: "What the model is, in one line, or nothing when the team's list doesn't say" }),
  address: Address,
  chat: z.boolean().meta({ description: "Whether the Terminal offers it" }),
  hosts: z.number().nullable().meta({ description: "How many machines asked for its work lately, or null when they couldn't be counted" }),
  bytes: z.number().nullable().meta({ description: "The size of its file as the chain says it, or null when that isn't known" }),
});

export const ModelList = z
  .strictObject({
    window: z.number().nullable().meta({ description: "Within how many seconds a machine asked for work to be counted" }),
    models: z.array(OfferedModel),
  })
  .meta({ title: "Every model live on the chain" });

export type ModelList = z.infer<typeof ModelList>;

export const UploadProgress = z
  .strictObject({
    genesis: z.string().meta({ description: "The chain's first blockhash, which each piece is signed for" }),
    model: Address,
    length: z.number().meta({ description: "How many bytes the whole file has" }),
    have: z.number().meta({ description: "How many of them the node has, which is where the next piece goes" }),
    status: z.string().meta({ description: "How far the node is with the model, such as 'no file' or 'live'" }),
    why: z.string().nullable().meta({ description: "Why the node can't use the file" }),
    fromSlot: z.number().meta({ description: "The slot the model goes live at" }),
  })
  .meta({ title: "How much of a model's file the node has" });

export const ListAnswers = {
  200: ModelList,
  404: refusal(["closed"]),
  429: refusal(["rate"]),
  500: ServerFailed,
  502: refusal(["node"]),
};

export const UploadAnswers = {
  200: UploadProgress,
  403: refusal(["follows"]),
  404: refusal(["lane", "none"]),
  409: refusal(["refused"]),
  429: refusal(["rate"]),
  500: ServerFailed,
  502: refusal(["down"]),
  503: refusal(["busy"]),
};

export const PieceAnswers = {
  ...UploadAnswers,
  400: refusal(["query", "piece", "file"]),
  403: refusal(["follows", "signature"]),
  408: refusal(["slow"]),
  409: refusal(["refused", "at", "taken"]).extend({ have: z.number().optional().meta({ description: "With 'at': where the next piece goes" }) }),
  413: refusal(["size"]),
  507: refusal(["disk"]),
};

export const UploadedModel = z.object({ model: Address });
export const PiecePlace = z.object({ at: z.unknown().optional().meta({ type: "string", description: "The byte the piece starts at, which the node must have reached" }) });
export const PieceHeaders = z.object({
  "x-neuron-sha256": z.string().optional().meta({ description: "The SHA-256 of the piece, in hex" }),
  "x-neuron-signature": z.string().optional().meta({ description: "The signature of the key that adds models, in base64" }),
  "x-neuron-sender": z.string().optional().meta({ description: "Without a signature: the sender's own name, 32 to 128 letters, digits, - or _. The file is that sender's until 10 minutes after its last piece" }),
});
export const PieceBytes = z.unknown().meta({ type: "string", format: "binary", description: "The next 1 to 8,388,608 bytes of the file, with a Content-Length" });
