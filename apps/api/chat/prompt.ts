const SMOLLM_SYSTEM = "You are a helpful AI assistant named SmolLM, trained by Hugging Face. Keep your answers short and clear.";
const QWEN_SYSTEM = "You are Qwen, created by Alibaba Cloud. You are a helpful assistant. Keep your answers short and clear.";

export type ChatFormat = { chat_first?: string | null; chat_reply?: string | null };

export const systemFor = (model: string): string => (/^qwen/i.test(model) ? QWEN_SYSTEM : SMOLLM_SYSTEM);

export const systemText = ({ chat_first }: ChatFormat, system: string): string => `${chat_first ?? "system\n"}${system}`;

export const turnText = ({ chat_reply }: ChatFormat, text: string): string => `<|im_end|>\n<|im_start|>user\n${text}<|im_end|>\n<|im_start|>assistant\n${chat_reply ?? ""}`;
