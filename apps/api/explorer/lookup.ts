export const MAX_CALLS = 25;

export type Call = [method: string, params: unknown];
export type ReadAnswer = { json: string } | { error: unknown };
export type Ask = (calls: Call[]) => Promise<(ReadAnswer | undefined)[]>;
