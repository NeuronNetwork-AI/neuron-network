export interface paths {
    "/feed/picks": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** The log of readers' signed picks */
        get: {
            parameters: {
                query?: {
                    /** @description The byte to start at, as X-Picks-Next gave it */
                    from?: string;
                };
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Whole lines, one JSON object each. X-Picks-Next is where the next read starts, and X-Picks-Size is the log's length */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/x-ndjson": string;
                    };
                };
                /** @description Default Response */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            /**
                             * @description What went wrong, for the page
                             * @enum {string}
                             */
                            error: "none";
                            /** @description What to tell the reader */
                            message: string;
                            /** @description Seconds until it is worth trying again */
                            retryIn?: number;
                        };
                    };
                };
                /** @description Default Response */
                416: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            /**
                             * @description What went wrong, for the page
                             * @enum {string}
                             */
                            error: "range";
                            /** @description What to tell the reader */
                            message: string;
                            /** @description Seconds until it is worth trying again */
                            retryIn?: number;
                        };
                    };
                };
                /** @description Default Response */
                429: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            /**
                             * @description What went wrong, for the page
                             * @enum {string}
                             */
                            error: "rate";
                            /** @description What to tell the reader */
                            message: string;
                            /** @description Seconds until it is worth trying again */
                            retryIn?: number;
                        };
                    };
                };
                /** @description Default Response */
                500: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            /**
                             * @description What went wrong, for the page
                             * @enum {string}
                             */
                            error: "server";
                            /** @description What to tell the reader */
                            message: string;
                            /** @description Seconds until it is worth trying again */
                            retryIn?: number;
                        };
                    };
                };
            };
        };
        put?: never;
        /** A reader's picks, in three steps */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody: {
                content: {
                    "application/json": {
                        [key: string]: unknown;
                    } | {
                        /** @description A Solana wallet address */
                        wallet: string;
                    } | {
                        /** @description A Solana wallet address */
                        wallet: string;
                        /** @description The sheet these lines were dealt as */
                        sheet: string;
                        picks: ("good" | "not good" | "not sure")[];
                    } | {
                        /** @description The message as it was given */
                        message: string;
                        /** @description The wallet's signature of the message */
                        signature: string;
                    };
                };
            };
            responses: {
                /** @description Default Response */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            /** @description The sheet these lines were dealt as */
                            sheet: string;
                            /** @description When the sheet can no longer be sent */
                            expires: string;
                            lines: {
                                /** @description The line's turn in the story */
                                n: number;
                                chapter: number;
                                who: string;
                                name: string;
                                kind: string;
                                question: string;
                                line: string;
                                /** @description The model's exact words, when they say more than the line */
                                exact?: string;
                                /** @description The lines of the chapter just before this one */
                                before: {
                                    who: string;
                                    name: string;
                                    kind: string;
                                    line: string;
                                }[];
                            }[];
                        } | {
                            sign: string;
                        } | {
                            /** @enum {boolean} */
                            ok: true;
                            id: string;
                            /** @description How many lines a sheet has */
                            size: number;
                            /** @description Sheets sent so far */
                            sheets: number;
                            /** @description Lines marked good or not good so far */
                            picks: number;
                            /** @description Wallets that have sent picks */
                            wallets: number;
                        };
                    };
                };
                /** @description Default Response */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            /**
                             * @description What went wrong, for the page
                             * @enum {string}
                             */
                            error: "body" | "wallet" | "picks" | "empty" | "message" | "chain" | "stale" | "signature" | "again";
                            /** @description What to tell the reader */
                            message: string;
                            /** @description Seconds until it is worth trying again */
                            retryIn?: number;
                        };
                    };
                };
                /** @description Default Response */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            /**
                             * @description What went wrong, for the page
                             * @enum {string}
                             */
                            error: "closed";
                            /** @description What to tell the reader */
                            message: string;
                            /** @description Seconds until it is worth trying again */
                            retryIn?: number;
                        };
                    };
                };
                /** @description Default Response */
                409: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            /**
                             * @description What went wrong, for the page
                             * @enum {string}
                             */
                            error: "none" | "sheet";
                            /** @description What to tell the reader */
                            message: string;
                            /** @description Seconds until it is worth trying again */
                            retryIn?: number;
                        };
                    };
                };
                /** @description Default Response */
                413: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            /**
                             * @description What went wrong, for the page
                             * @enum {string}
                             */
                            error: "size";
                            /** @description What to tell the reader */
                            message: string;
                            /** @description Seconds until it is worth trying again */
                            retryIn?: number;
                        };
                    };
                };
                /** @description Default Response */
                429: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            /**
                             * @description What went wrong, for the page
                             * @enum {string}
                             */
                            error: "rate" | "day" | "full";
                            /** @description What to tell the reader */
                            message: string;
                            /** @description Seconds until it is worth trying again */
                            retryIn?: number;
                        };
                    };
                };
                /** @description Default Response */
                500: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            /**
                             * @description What went wrong, for the page
                             * @enum {string}
                             */
                            error: "server";
                            /** @description What to tell the reader */
                            message: string;
                            /** @description Seconds until it is worth trying again */
                            retryIn?: number;
                        };
                    };
                };
                /** @description Default Response */
                503: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            /**
                             * @description What went wrong, for the page
                             * @enum {string}
                             */
                            error: "down";
                            /** @description What to tell the reader */
                            message: string;
                            /** @description Seconds until it is worth trying again */
                            retryIn?: number;
                        };
                    };
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/rpc": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Lookups on the chain, passed on to its node. Each costs a call, or a fifth of one when the answer is remembered */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody: {
                content: {
                    "application/json": {
                        jsonrpc?: string;
                        /** @description The call's own id, given back as it came, or null */
                        id?: unknown;
                        /** @description A lookup, such as getAccountInfo, getBlock or getTransaction. Anything else is answered with the error -32601 */
                        method: string;
                        /** @description What the lookup takes, as Solana's JSON-RPC names it */
                        params?: unknown;
                    } | {
                        jsonrpc?: string;
                        /** @description The call's own id, given back as it came, or null */
                        id?: unknown;
                        /** @description A lookup, such as getAccountInfo, getBlock or getTransaction. Anything else is answered with the error -32601 */
                        method: string;
                        /** @description What the lookup takes, as Solana's JSON-RPC names it */
                        params?: unknown;
                    }[];
                };
            };
            responses: {
                /** @description Default Response */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": ({
                            /** @enum {string} */
                            jsonrpc: "2.0";
                            /** @description The call's own id, given back as it came, or null */
                            id: unknown;
                            /** @description The node's answer, as it gave it */
                            result: unknown;
                        } | {
                            /** @enum {string} */
                            jsonrpc: "2.0";
                            /** @description The call's own id, given back as it came, or null */
                            id: unknown;
                            /** @description The node's own error, -32601 for a call that isn't a lookup, or -32603 when the node left the call out */
                            error: {
                                code: number;
                                message: string;
                                data?: unknown;
                            };
                        }) | ({
                            /** @enum {string} */
                            jsonrpc: "2.0";
                            /** @description The call's own id, given back as it came, or null */
                            id: unknown;
                            /** @description The node's answer, as it gave it */
                            result: unknown;
                        } | {
                            /** @enum {string} */
                            jsonrpc: "2.0";
                            /** @description The call's own id, given back as it came, or null */
                            id: unknown;
                            /** @description The node's own error, -32601 for a call that isn't a lookup, or -32603 when the node left the call out */
                            error: {
                                code: number;
                                message: string;
                                data?: unknown;
                            };
                        })[];
                    };
                };
                /** @description Default Response */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            /** @enum {string} */
                            jsonrpc: "2.0";
                            /** @description The call's own id, given back as it came, or null */
                            id: unknown;
                            error: {
                                /** @enum {number} */
                                code: -32700 | -32600;
                                message: string;
                            };
                        };
                    };
                };
                /** @description Default Response */
                413: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            /** @enum {string} */
                            jsonrpc: "2.0";
                            /** @description The call's own id, given back as it came, or null */
                            id: unknown;
                            error: {
                                /** @enum {number} */
                                code: -32600;
                                message: string;
                            };
                        };
                    };
                };
                /** @description Default Response */
                429: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            /** @enum {string} */
                            jsonrpc: "2.0";
                            /** @description The call's own id, given back as it came, or null */
                            id: unknown;
                            error: {
                                /** @enum {number} */
                                code: 429;
                                message: string;
                            };
                        };
                    };
                };
                /** @description Default Response */
                500: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            /**
                             * @description What went wrong, for the page
                             * @enum {string}
                             */
                            error: "server";
                            /** @description What to tell the reader */
                            message: string;
                            /** @description Seconds until it is worth trying again */
                            retryIn?: number;
                        };
                    };
                };
                /** @description Default Response */
                502: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            /** @enum {string} */
                            jsonrpc: "2.0";
                            /** @description The call's own id, given back as it came, or null */
                            id: unknown;
                            error: {
                                /** @enum {number} */
                                code: -32000;
                                message: string;
                            };
                        };
                    };
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/rpc/info": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** What runs here: the program, the model, each character's session and the latest lines. Any method gets the same answer */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Default Response */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            /** @description Which chain this is, counted from 1 */
                            chain: number;
                            genesis?: {
                                blockhash: string;
                                stateRoot: string;
                                time: number;
                            };
                            settlement?: {
                                chainId: number;
                                everyBlocks: number;
                            } | null;
                            /** @description An account's address on this chain */
                            program: string;
                            /** @description An account's address on this chain */
                            model: string;
                            modelName: string;
                            /** @description The accounts that hold the rest of a big model */
                            parts: string[];
                            /** @description The model's fingerprint */
                            sha256: string;
                            /** @description The story's session or conversation, or null before its first line */
                            session?: string | null;
                            /**
                             * @description There where models can be added to the chain
                             * @enum {boolean}
                             */
                            lane?: true;
                            cacheParts?: string[];
                            /** @description The line being written */
                            now?: {
                                n: number;
                                who: string;
                                kind: string;
                            } | null;
                            turnsOnChain: number;
                            cast: {
                                id: string;
                                name: string;
                                handle: string;
                                /** @description The session the character speaks in, or null before there is one */
                                session: string | null;
                                signer?: string | null;
                                /** @description Lines said since the server started */
                                lines: number;
                                linesOnChain: number;
                            }[];
                            keys?: {
                                /** @description An account's address on this chain */
                                program: string;
                                /** @enum {string} */
                                scheme: "ML-DSA-44";
                                from: number;
                                /** @description An account's address on this chain */
                                story: string;
                                /** @description An account's address on this chain */
                                steps: string;
                            } | null;
                            asks?: {
                                max: number;
                                waiting: number;
                            } | null;
                            /** @description The story's record */
                            record?: {
                                bytes: number;
                                /** @description The hash of the last entry */
                                head: string | null;
                            } | null;
                            /** @description The story's pages on Solana */
                            pages?: {
                                program: string;
                                record: string;
                                id: number;
                                posted: number;
                                last: {
                                    page: number;
                                    entries: [
                                        number,
                                        number
                                    ];
                                    turns: [
                                        number,
                                        number
                                    ];
                                    lines: number;
                                    bytes: number;
                                    at: string;
                                } | null;
                                problem: string | null;
                            } | null;
                            picks?: {
                                size: number;
                                sheets: number;
                                picks: number;
                                wallets: number;
                                record: {
                                    bytes: number;
                                    /** @description The hash of the last entry */
                                    head: string | null;
                                } | null;
                            } | null;
                            guests?: {
                                profiles: number;
                                waiting: number;
                                staying: number;
                                sent: number;
                                pictures: boolean;
                                record: {
                                    bytes: number;
                                    /** @description The hash of the last entry */
                                    head: string | null;
                                } | null;
                            } | null;
                            operators?: {
                                operators: number;
                                active: number;
                                reports: number;
                                record: {
                                    bytes: number;
                                    /** @description The hash of the last entry */
                                    head: string | null;
                                } | null;
                            } | null;
                            /** @description The latest lines, newest first */
                            turns: {
                                n: number;
                                who: string;
                                name: string;
                                line: string;
                                tokens: number;
                                stepTxs: number;
                                /** @description The first and last block that wrote the line */
                                slots: [
                                    number,
                                    number
                                ];
                                /** @description The block the line is in, where readers' models can be added */
                                answerSlot?: number;
                                /** @description An account's address on this chain */
                                session: string;
                                promptTx: string | null;
                                /** @description The reader's question it answers */
                                ask?: {
                                    id: string;
                                    by: string;
                                    text: string;
                                };
                            }[];
                        };
                    };
                };
                /** @description Default Response */
                500: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            /**
                             * @description What went wrong, for the page
                             * @enum {string}
                             */
                            error: "server";
                            /** @description What to tell the reader */
                            message: string;
                            /** @description Seconds until it is worth trying again */
                            retryIn?: number;
                        };
                    };
                };
            };
        };
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
}
export type webhooks = Record<string, never>;
export interface components {
    schemas: never;
    responses: never;
    parameters: never;
    requestBodies: never;
    headers: never;
    pathItems: never;
}
export type $defs = Record<string, never>;
export type operations = Record<string, never>;
