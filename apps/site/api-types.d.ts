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
    "/feed/models": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** The models live on the chain, with their machines and file sizes. Costs 2 calls */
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
                            /** @description Within how many seconds a machine asked for work to be counted */
                            window: number | null;
                            models: {
                                /** @description Its name in the Terminal, or its address when the Terminal doesn't offer it */
                                id: string;
                                /** @description Its name on the team's list, or one made from its address */
                                name: string;
                                /** @description What the model is, in one line, or nothing when the team's list doesn't say */
                                line: string;
                                /** @description An account on the chain, in base58 */
                                address: string;
                                /** @description Whether the Terminal offers it */
                                chat: boolean;
                                /** @description How many machines asked for its work lately, or null when they couldn't be counted */
                                hosts: number | null;
                                /** @description The size of its file as the chain says it, or null when that isn't known */
                                bytes: number | null;
                            }[];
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
                /** @description Default Response */
                502: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            /**
                             * @description What went wrong, for the page
                             * @enum {string}
                             */
                            error: "node";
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
    "/sync/upload/{model}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** How much of an announced model's file the node has. Costs 5 calls */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    /** @description An account on the chain, in base58 */
                    model: string;
                };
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
                            /** @description The chain's first blockhash, which each piece is signed for */
                            genesis: string;
                            /** @description An account on the chain, in base58 */
                            model: string;
                            /** @description How many bytes the whole file has */
                            length: number;
                            /** @description How many of them the node has, which is where the next piece goes */
                            have: number;
                            /** @description How far the node is with the model, such as 'no file' or 'live' */
                            status: string;
                            /** @description Why the node can't use the file */
                            why: string | null;
                            /** @description The slot the model goes live at */
                            fromSlot: number;
                        };
                    };
                };
                /** @description Default Response */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            /**
                             * @description What went wrong, for the page
                             * @enum {string}
                             */
                            error: "follows";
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
                            error: "lane" | "none";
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
                            error: "refused";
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
                /** @description Default Response */
                502: {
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
                            error: "busy";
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
        /** The next piece of an announced model's file, signed by the key that adds models or sent under a sender's name. Costs 5 calls */
        post: {
            parameters: {
                query?: {
                    /** @description The byte the piece starts at, which the node must have reached */
                    at?: string;
                };
                header?: {
                    /** @description The SHA-256 of the piece, in hex */
                    "x-neuron-sha256"?: string;
                    /** @description The signature of the key that adds models, in base64 */
                    "x-neuron-signature"?: string;
                    /** @description Without a signature: the sender's own name, 32 to 128 letters, digits, - or _. The file is that sender's until 10 minutes after its last piece */
                    "x-neuron-sender"?: string;
                };
                path: {
                    /** @description An account on the chain, in base58 */
                    model: string;
                };
                cookie?: never;
            };
            /** @description The next 1 to 8,388,608 bytes of the file, with a Content-Length */
            requestBody: {
                content: {
                    "application/octet-stream": string;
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
                            /** @description The chain's first blockhash, which each piece is signed for */
                            genesis: string;
                            /** @description An account on the chain, in base58 */
                            model: string;
                            /** @description How many bytes the whole file has */
                            length: number;
                            /** @description How many of them the node has, which is where the next piece goes */
                            have: number;
                            /** @description How far the node is with the model, such as 'no file' or 'live' */
                            status: string;
                            /** @description Why the node can't use the file */
                            why: string | null;
                            /** @description The slot the model goes live at */
                            fromSlot: number;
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
                            error: "query" | "piece" | "file";
                            /** @description What to tell the reader */
                            message: string;
                            /** @description Seconds until it is worth trying again */
                            retryIn?: number;
                        };
                    };
                };
                /** @description Default Response */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            /**
                             * @description What went wrong, for the page
                             * @enum {string}
                             */
                            error: "follows" | "signature";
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
                            error: "lane" | "none";
                            /** @description What to tell the reader */
                            message: string;
                            /** @description Seconds until it is worth trying again */
                            retryIn?: number;
                        };
                    };
                };
                /** @description Default Response */
                408: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            /**
                             * @description What went wrong, for the page
                             * @enum {string}
                             */
                            error: "slow";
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
                            error: "refused" | "at" | "taken";
                            /** @description What to tell the reader */
                            message: string;
                            /** @description Seconds until it is worth trying again */
                            retryIn?: number;
                            /** @description With 'at': where the next piece goes */
                            have?: number;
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
                /** @description Default Response */
                502: {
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
                            error: "busy";
                            /** @description What to tell the reader */
                            message: string;
                            /** @description Seconds until it is worth trying again */
                            retryIn?: number;
                        };
                    };
                };
                /** @description Default Response */
                507: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            /**
                             * @description What went wrong, for the page
                             * @enum {string}
                             */
                            error: "disk";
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
    "/feed/operators": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Operators' reports of the last 30 days, each day's once it is over. Older days are cut from the start, so a place in the log read on one day may not fit on the next: begin again at 0 */
        get: {
            parameters: {
                query?: {
                    /** @description The byte to start at, as X-Operators-Next gave it */
                    from?: string;
                };
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Whole lines, one JSON object each. X-Operators-Next is where the next read starts, and X-Operators-Size is the log's length */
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
        /** An operator's signed report for a day */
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
                        /** @description The report as it was signed */
                        message: string;
                        /** @description The key's signature of the message, in base64 */
                        signature: string;
                    } & {
                        [key: string]: unknown;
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
                            /** @enum {boolean} */
                            ok: true;
                            /** @description The report's name */
                            id: string;
                            /** @description Whether the report's block is ours, or null when we don't hold that block */
                            agrees: boolean | null;
                            /** @description Checkers on the list */
                            operators: number;
                            /** @description Checkers on the list that reported today or yesterday */
                            active: number;
                            /** @description Reports from checkers on the list */
                            reports: number;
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
                            error: "body" | "report" | "chain" | "stale" | "signature" | "ahead" | "day";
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
                            error: "rate" | "hour" | "full";
                            /** @description What to tell the reader */
                            message: string;
                            /** @description Seconds until it is worth trying again */
                            retryIn?: number;
                        };
                    };
                };
                /** @description Something went wrong here. The answer is empty */
                500: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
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
                            error: "log" | "down";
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
    "/feed/operators/list": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Every machine that checks the chain, writes answers or is joining */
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
                            count: number;
                            /** @description Checkers on the list that reported today or yesterday */
                            active: number;
                            /** @description Reports from checkers on the list */
                            reports: number;
                            /** @description A time, such as 2026-12-11T12:04:00.000Z */
                            at: string;
                            list: {
                                /** @description The machine's address */
                                key: string;
                                /** @description A day in UTC, such as 2026-12-11 */
                                first: string;
                                /** @description A day in UTC, such as 2026-12-11 */
                                last: string;
                                active: boolean;
                                reports: number;
                                /** @description A block's number */
                                slot: number;
                                /** @description A block's number */
                                from: number;
                                checked: number;
                                /** @description Whether the report's block is ours, or null when we don't hold that block */
                                agrees: boolean | null;
                                disagrees: number | null;
                                disagreed: number;
                                fault: {
                                    /** @enum {string} */
                                    reason: "model-file" | "model-refused" | "no-card" | "engine";
                                    /** @description The model's address */
                                    model: string;
                                } | null;
                                verdict: ({
                                    /** @description A block's number */
                                    slot: number;
                                    /** @enum {string} */
                                    kind: "shared" | "alone";
                                } | {
                                    /** @description A block's number */
                                    slot: number;
                                    /** @enum {string} */
                                    kind: "odd";
                                    agree: number;
                                }) | null;
                                /** @description The blocks where only it differs, and how many take it off the list */
                                odd: {
                                    at: number[];
                                    after: number;
                                };
                                /** @description The newest block it has read from Solana */
                                solana: number | null;
                                answers: ({
                                    checked: boolean;
                                    from: number | null;
                                } | {
                                    /**
                                     * @description Which answers it runs again
                                     * @enum {string}
                                     */
                                    mode: "all" | "picked" | "none";
                                    from: number | null;
                                    seen: number;
                                    run: number;
                                    /** @description Answers it took as recorded, for want of room */
                                    taken: number;
                                    /** @description The models of those answers */
                                    recorded: string[];
                                }) | null;
                                software: string;
                                /** @description The network runs a newer version */
                                old: boolean;
                                /** @description Whether a wallet linked it before today (UTC), or null where machines aren't linked here */
                                linked: boolean | null;
                            }[];
                            /** @description Machines that write answers, or null where nobody can lend one */
                            writers: {
                                /** @description The machine's address */
                                key: string;
                                written: number;
                                late: number;
                                wrong: number;
                                /** @description It gave too many wrong answers */
                                out: boolean;
                                cards: number;
                                cardBytes?: number;
                                shared?: boolean;
                                /** @description It was working just before this server restarted */
                                reconnecting: boolean;
                                /** @description The version of neuron-node it says it runs, or null when it hasn't said */
                                software: string | null;
                                /** @description The network runs a newer version */
                                old: boolean;
                                /** @description The models it writes with: those its cards last passed their check with, as the machine says */
                                models: string[];
                            }[] | null;
                            pending: ({
                                /** @description The machine's address */
                                key: string;
                                /** @enum {string} */
                                job: "writes";
                                since: string | null;
                                /** @enum {string} */
                                step: "linked" | "asked";
                            } | {
                                /** @description The machine's address */
                                key: string;
                                /** @enum {string} */
                                job: "checks";
                                /** @description A day in UTC, such as 2026-12-11 */
                                since: string;
                            })[];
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
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/feed/operators/cards": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Which graphics cards and drivers passed the card check with which model, as operators' machines say */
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
                            cards: {
                                /** @description The operating system, such as linux */
                                system: string;
                                /** @description The card, or the cards one copy of the model is split over */
                                cards: {
                                    name: string;
                                    driver: string;
                                }[];
                                /** @description The model's address */
                                model: string;
                                /** @description Machines where it passed */
                                passed: number;
                                /** @description Machines where it didn't */
                                failed: number;
                                /** @description The network doesn't use this card with this driver */
                                refused: boolean;
                            }[];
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
                            error: "lend";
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
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/feed/operators/status": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Whether a machine that asked to join is let in */
        get: {
            parameters: {
                query?: {
                    /** @description The machine's address */
                    key?: string;
                };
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
                            /** @enum {string} */
                            state: "invited" | "waiting" | "unknown";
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
                            error: "key";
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
                            error: "lane";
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
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/feed/operators/link": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** The words a wallet signs to link a machine to it */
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
                        /** @description The wallet that will sign */
                        wallet: string;
                        /** @description The machine's address */
                        machine: string;
                    } & {
                        [key: string]: unknown;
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
                            /** @description The text, for a wallet that signs messages */
                            sign: string;
                            /** The same words as Sign In With Solana fields */
                            signIn: {
                                /** @description The site that asks */
                                domain: string;
                                /** @description The wallet that signs */
                                address: string;
                                /** @description What signing does, in words */
                                statement: string;
                                /** @description The site's address */
                                uri: string;
                                /** @enum {string} */
                                version: "1";
                                /** @description Made for this message, and good for one use */
                                nonce: string;
                                /** @description A time, such as 2026-12-29T14:05:09.120Z */
                                issuedAt: string;
                                /** @description A time, such as 2026-12-29T14:05:09.120Z */
                                expirationTime: string;
                                /** @description The chain the words are for, by its first block's hash */
                                resources: string[];
                            };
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
                            error: "body" | "address";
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
                            error: "lend";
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
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/feed/operators/mine": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** The machines of the wallet that signed in, and where each stands */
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
                        /** @description What the sign-in gave */
                        pass: string;
                    } & {
                        [key: string]: unknown;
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
                            machines: {
                                /** @description The machine's address */
                                key: string;
                                /** @enum {string} */
                                status: "waiting for its card check" | "waiting for the gate" | "not checked yet" | "trial" | "working" | "paused by the gate" | "out" | "removed" | "blocked" | "checking the chain";
                                written: number;
                                wrong: number;
                                /** @description The version of neuron-node it says it runs, or null when it hasn't said */
                                software: string | null;
                                /** @description The network runs a newer version */
                                old: boolean;
                            }[];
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
                            error: "body";
                            /** @description What to tell the reader */
                            message: string;
                            /** @description Seconds until it is worth trying again */
                            retryIn?: number;
                        };
                    };
                };
                /** @description Default Response */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            /**
                             * @description What went wrong, for the page
                             * @enum {string}
                             */
                            error: "sign-in";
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
                            error: "lend";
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
                            error: "read" | "server";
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
    "/feed/operators/sign-in": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** A wallet's sign-in to see its machines, in two steps */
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
                        /** @description The message as it was given */
                        message: string;
                        /** @description The wallet's signature of the message, in base64 */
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
                            /** @description The text, for a wallet that signs messages */
                            sign: string;
                            /** The same words as Sign In With Solana fields */
                            signIn: {
                                /** @description The site that asks */
                                domain: string;
                                /** @description The wallet that signs */
                                address: string;
                                /** @description What signing does, in words */
                                statement: string;
                                /** @description The site's address */
                                uri: string;
                                /** @enum {string} */
                                version: "1";
                                /** @description Made for this message, and good for one use */
                                nonce: string;
                                /** @description A time, such as 2026-12-29T14:05:09.120Z */
                                issuedAt: string;
                                /** @description A time, such as 2026-12-29T14:05:09.120Z */
                                expirationTime: string;
                                /** @description The chain the words are for, by its first block's hash */
                                resources: string[];
                            };
                        } | {
                            /** @description What to send to see the wallet's machines */
                            pass: string;
                            /** @description The wallet that signed in */
                            wallet: string;
                            /** @description When the pass runs out, in milliseconds since 1970 */
                            until: number;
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
                            error: "body" | "wallet" | "message" | "site" | "action" | "chain" | "stale" | "signature" | "again";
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
                            error: "lend";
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
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/feed/operators/sign-out": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Ends every sign-in of the wallet that holds this pass */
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
                        /** @description What the sign-in gave */
                        pass: string;
                    } & {
                        [key: string]: unknown;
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
                            /** @enum {boolean} */
                            signedOut: true;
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
                            error: "body";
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
                            error: "lend";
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
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/sync": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** The chain's description, for a node that follows it */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description What the chain's node answered, passed on. It can also answer with statuses and errors of its own */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/octet-stream": unknown;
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
                            error: "closed" | "none";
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
                            error: "rate" | "busy";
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
                502: {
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
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/sync/genesis.json": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** The chain's opening state */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description What the chain's node answered, passed on. It can also answer with statuses and errors of its own */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/octet-stream": unknown;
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
                            error: "closed" | "none";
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
                            error: "rate" | "busy";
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
                502: {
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
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/sync/file/{kind}/{name}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** A program or a model of the chain */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    kind: string;
                    name: string;
                };
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description What the chain's node answered, passed on. It can also answer with statuses and errors of its own */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/octet-stream": unknown;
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
                            error: "closed" | "none";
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
                            error: "rate" | "busy";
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
                502: {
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
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/sync/check/{model}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** What a model's check should answer */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    model: string;
                };
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description What the chain's node answered, passed on. It can also answer with statuses and errors of its own */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/octet-stream": unknown;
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
                            error: "closed" | "none";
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
                            error: "rate" | "busy";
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
                502: {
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
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/sync/snapshot/{slot}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** The chain's state at a block */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    slot: string;
                };
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description What the chain's node answered, passed on. It can also answer with statuses and errors of its own */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/octet-stream": unknown;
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
                            error: "closed" | "none";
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
                            error: "rate" | "busy";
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
                502: {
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
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/sync/blocks": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Blocks after a slot, held open until there is one */
        get: {
            parameters: {
                query?: {
                    /** @description Blocks after this slot */
                    after?: string;
                    /** @description How many blocks at most */
                    limit?: string;
                    /** @description Milliseconds to wait for one */
                    wait?: string;
                };
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description What the chain's node answered, passed on. It can also answer with statuses and errors of its own */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/octet-stream": unknown;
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
                            error: "closed" | "none";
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
                            error: "rate" | "busy";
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
                502: {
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
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/sync/work/take": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** A machine's call to the node: take */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description What the chain's node answered, passed on. It can also answer with statuses and errors of its own */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": unknown;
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
                            error: "lane";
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
                /** @description Default Response */
                502: {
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
    "/sync/work/words": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** A machine's call to the node: words */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description What the chain's node answered, passed on. It can also answer with statuses and errors of its own */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": unknown;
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
                            error: "lane";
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
                /** @description Default Response */
                502: {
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
    "/sync/work/answers": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** A machine's call to the node: answers */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description What the chain's node answered, passed on. It can also answer with statuses and errors of its own */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": unknown;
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
                            error: "lane";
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
                /** @description Default Response */
                502: {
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
    "/sync/work/checked": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** A machine's call to the node: checked */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description What the chain's node answered, passed on. It can also answer with statuses and errors of its own */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": unknown;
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
                            error: "lane";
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
                /** @description Default Response */
                502: {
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
    "/sync/work/cards": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** A machine's call to the node: cards */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description What the chain's node answered, passed on. It can also answer with statuses and errors of its own */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": unknown;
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
                            error: "lane";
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
                /** @description Default Response */
                502: {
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
    "/sync/work/invite": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** A machine's call to the node: invite */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description What the chain's node answered, passed on. It can also answer with statuses and errors of its own */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": unknown;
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
                            error: "lane";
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
                /** @description Default Response */
                502: {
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
    "/sync/work/join": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** A machine's call to the node: join */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description What the chain's node answered, passed on. It can also answer with statuses and errors of its own */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": unknown;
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
                            error: "lane";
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
                /** @description Default Response */
                502: {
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
    "/sync/work/requests": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** A machine's call to the node: requests */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description What the chain's node answered, passed on. It can also answer with statuses and errors of its own */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": unknown;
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
                            error: "lane";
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
                /** @description Default Response */
                502: {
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
    "/sync/work/link": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** A machine's call to the node: link */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description What the chain's node answered, passed on. It can also answer with statuses and errors of its own */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": unknown;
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
                            error: "lane";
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
                /** @description Default Response */
                502: {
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
    "/sync/work/unblock": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** A machine's call to the node: unblock */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description What the chain's node answered, passed on. It can also answer with statuses and errors of its own */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": unknown;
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
                            error: "lane";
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
                /** @description Default Response */
                502: {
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
    "/feed/ask": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** The log of readers' signed questions and their answers */
        get: {
            parameters: {
                query?: {
                    /** @description The byte to start at, as X-Asks-Next gave it */
                    from?: string;
                };
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Whole lines, one JSON object each. X-Asks-Next is where the next read starts, and X-Asks-Size is the log's length */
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
        /** A reader's question, in two steps */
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
                        /** @description The id or the name of who the question is for */
                        to: string;
                        /** @description The question, 3 to 100 characters */
                        text: string;
                    } | {
                        /** @description The message as it was given */
                        message: string;
                        /** @description The wallet's signature of the message, in base64 */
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
                            sign: string;
                        } | {
                            /** @enum {boolean} */
                            ok: true;
                            id: string;
                            /** @description The id of who will answer */
                            to: string;
                            /** @description Questions waiting before this one */
                            ahead: number;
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
                            error: "body" | "wallet" | "to" | "text" | "blocked" | "message" | "chain" | "stale" | "signature" | "again";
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
                            error: "busy" | "wait" | "rate" | "full";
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
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/feed/story": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** The record of the story: every line and passed turn */
        get: {
            parameters: {
                query?: {
                    /** @description The byte to start at, as X-Story-Next gave it */
                    from?: string;
                };
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Whole lines, one JSON object each. X-Story-Next is where the next read starts, and X-Story-Size is the log's length */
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
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/feed/pages": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** The pages of the story posted to Solana from here */
        get: {
            parameters: {
                query?: {
                    /** @description The byte to start at, as X-Pages-Next gave it */
                    from?: string;
                };
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Whole lines, one JSON object each. X-Pages-Next is where the next read starts, and X-Pages-Size is the log's length */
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
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/feed": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** The live story */
        get: {
            parameters: {
                query?: {
                    /** @description The id of the last event seen, for a page that can't send Last-Event-ID */
                    last?: string;
                };
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Server-Sent Events, one JSON object each: who tells the story, the recent events, then each new one as it happens. The stream stays open */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "text/event-stream": string;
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
    "/feed/profiles": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** The log of signed profiles, and of what their characters said */
        get: {
            parameters: {
                query?: {
                    /** @description The byte to start at, as X-Profiles-Next gave it */
                    from?: string;
                };
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Whole lines, one JSON object each. X-Profiles-Next is where the next read starts, and X-Profiles-Size is the log's length */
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
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/feed/profile": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** A wallet's profile */
        get: {
            parameters: {
                query: {
                    /** @description A Solana wallet address */
                    wallet: string;
                };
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
                            /** @description A Solana wallet address */
                            wallet: string;
                            /** @description The reader's display name, or null for none */
                            name: string | null;
                            /** @description When the wallet first signed a profile */
                            since: string | null;
                            character: {
                                name: string;
                                trait: string;
                                type: string;
                                love: string;
                                /** @description The character as a few words */
                                about: string;
                            } | null;
                            /** @description Characters of the wallet's that were welcomed */
                            visits: number;
                            /** @description Lines its characters said */
                            said: number;
                            lines: {
                                /** @description The line's turn in the story */
                                n: number;
                                /** @description Who said it, or null for the narrator */
                                who: string | null;
                                line: string;
                                /** @description When its visit ended, or its chapter began */
                                at: string | null;
                            }[];
                            questions: {
                                asked: number;
                                answered: number;
                                recent: {
                                    id: string;
                                    to: string;
                                    text: string;
                                    at: string;
                                    /** @description The turn that answered it */
                                    n?: number;
                                    /** @description The answer */
                                    line?: string;
                                }[];
                            };
                            /** @description Sheets of picks sent, and the lines marked good or not good in them */
                            picks: {
                                sheets: number;
                                marked: number;
                            };
                            /** @description The link to the latest visit, and the words a post of it starts with */
                            share?: {
                                path: string;
                                text: string;
                            };
                            /** @description Where the character is, or null without one */
                            visit: {
                                /**
                                 * @description In line, in the story, or neither
                                 * @enum {string}
                                 */
                                state: "waiting" | "now" | "idle";
                                /**
                                 * @description Its welcome is over, and it stays in the story
                                 * @enum {boolean}
                                 */
                                staying?: true;
                                /** @description Characters ahead of it in line */
                                ahead?: number;
                                /** @description Seconds until its turn, or null when that isn't known yet */
                                wait?: number | null;
                                /** @description The latest lines said by it and to it */
                                lines?: {
                                    /** @description The line's turn in the story */
                                    n: number;
                                    /** @description Who said it, or null for the narrator */
                                    who: string | null;
                                    line: string;
                                }[];
                                /** @description The character that was in the story last */
                                was?: string;
                                /** @description Seconds until it can come back */
                                again?: number;
                            } | null;
                        } | {
                            /** @enum {boolean} */
                            none: true;
                            message: string;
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
                            error: "wallet";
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
        /** A reader's profile, in two steps */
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
                        /** @description The reader's display name, or null for none */
                        name?: string | null;
                        character: {
                            /** @description 2 to 12 letters */
                            name: string;
                            /** @enum {string} */
                            trait: "kind" | "shy" | "clever" | "silly" | "sleepy" | "bold" | "happy";
                            /** @enum {string} */
                            type: "girl" | "boy" | "dog" | "cat" | "robot" | "dragon" | "bear";
                            /** @description One of the things the live feed says a character may love */
                            love: string;
                        };
                        /** @description Whether to send the character into the story */
                        visit?: boolean;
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
                            sign: string;
                        } | {
                            /** @enum {boolean} */
                            ok: true;
                            id: string;
                            /** The wallet's profile */
                            profile: {
                                /** @description A Solana wallet address */
                                wallet: string;
                                /** @description The reader's display name, or null for none */
                                name: string | null;
                                /** @description When the wallet first signed a profile */
                                since: string | null;
                                character: {
                                    name: string;
                                    trait: string;
                                    type: string;
                                    love: string;
                                    /** @description The character as a few words */
                                    about: string;
                                } | null;
                                /** @description Characters of the wallet's that were welcomed */
                                visits: number;
                                /** @description Lines its characters said */
                                said: number;
                                lines: {
                                    /** @description The line's turn in the story */
                                    n: number;
                                    /** @description Who said it, or null for the narrator */
                                    who: string | null;
                                    line: string;
                                    /** @description When its visit ended, or its chapter began */
                                    at: string | null;
                                }[];
                                questions: {
                                    asked: number;
                                    answered: number;
                                    recent: {
                                        id: string;
                                        to: string;
                                        text: string;
                                        at: string;
                                        /** @description The turn that answered it */
                                        n?: number;
                                        /** @description The answer */
                                        line?: string;
                                    }[];
                                };
                                /** @description Sheets of picks sent, and the lines marked good or not good in them */
                                picks: {
                                    sheets: number;
                                    marked: number;
                                };
                                /** @description The link to the latest visit, and the words a post of it starts with */
                                share?: {
                                    path: string;
                                    text: string;
                                };
                                /** @description Where the character is, or null without one */
                                visit: {
                                    /**
                                     * @description In line, in the story, or neither
                                     * @enum {string}
                                     */
                                    state: "waiting" | "now" | "idle";
                                    /**
                                     * @description Its welcome is over, and it stays in the story
                                     * @enum {boolean}
                                     */
                                    staying?: true;
                                    /** @description Characters ahead of it in line */
                                    ahead?: number;
                                    /** @description Seconds until its turn, or null when that isn't known yet */
                                    wait?: number | null;
                                    /** @description The latest lines said by it and to it */
                                    lines?: {
                                        /** @description The line's turn in the story */
                                        n: number;
                                        /** @description Who said it, or null for the narrator */
                                        who: string | null;
                                        line: string;
                                    }[];
                                    /** @description The character that was in the story last */
                                    was?: string;
                                    /** @description Seconds until it can come back */
                                    again?: number;
                                } | null;
                            };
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
                            error: "body" | "wallet" | "display" | "name" | "blocked" | "taken" | "sheet" | "same" | "message" | "chain" | "stale" | "signature" | "again";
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
                            error: "rate" | "busy" | "in" | "wait" | "full";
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
    "/feed/share/{wallet}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** The page that shares a wallet's latest visit */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    /** @description A Solana wallet address */
                    wallet: string;
                };
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description A page whose head a link preview reads, and which sends a person on to the reader's profile */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "text/html": string;
                    };
                };
                /** @description To the story, while characters are off */
                302: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The address names no visit */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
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
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/feed/share/{wallet}/{n}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** The page that shares one visit */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    /** @description A Solana wallet address */
                    wallet: string;
                    /** @description The turn of any line of the visit */
                    n: string;
                };
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description A page whose head a link preview reads, and which sends a person on to the reader's profile */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "text/html": string;
                    };
                };
                /** @description To the story, while characters are off */
                302: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description The address names no visit */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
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
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/feed/card/{wallet}/{n}.png": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** The picture of one visit */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    /** @description A Solana wallet address */
                    wallet: string;
                    /** @description The turn of any line of the visit */
                    n: string;
                };
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description The picture of the visit, 1200 by 630 */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "image/png": string;
                    };
                };
                /** @description There is no such visit, or it can't be drawn right now */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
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
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/feed/holder": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** A holder's sign-in, in two steps */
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
                        /** @description The message as it was given */
                        message: string;
                        /** @description The wallet's signature of the message, in base64 */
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
                            /** @description The text, for a wallet that signs messages */
                            sign: string;
                            /** The same words as Sign In With Solana fields */
                            signIn: {
                                /** @description The site that asks */
                                domain: string;
                                /** @description The wallet that signs */
                                address: string;
                                /** @description What signing does, in words */
                                statement: string;
                                /** @description The site's address */
                                uri: string;
                                /** @enum {string} */
                                version: "1";
                                /** @description Made for this message, and good for one use */
                                nonce: string;
                                /** @description A time, such as 2026-12-29T14:05:09.120Z */
                                issuedAt: string;
                                /** @description A time, such as 2026-12-29T14:05:09.120Z */
                                expirationTime: string;
                                /** @description The chain the words are for, by its first block's hash */
                                resources: string[];
                            };
                        } | {
                            /** @description What to send with each message to a gated model */
                            pass: string;
                            /** @description A Solana wallet address */
                            wallet: string;
                            /** @description When the pass runs out, in milliseconds since 1970 */
                            until: number;
                            /** @description The minimum in dollars that applies to the wallet, or null while none does */
                            minUsd: number | null;
                        } | {
                            /** @enum {boolean} */
                            none: true;
                            /** @description What the wallet holds and what is needed, for the reader */
                            message: string;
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
                            error: "body" | "wallet" | "message" | "site" | "action" | "chain" | "stale" | "signature" | "again";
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
                            error: "lookup" | "busy" | "price";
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
    "/feed/chat": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** How busy the terminal is, and which models readers can choose */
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
                            /** @description Conversations open now */
                            open: number;
                            /** @description Messages waiting in line */
                            waiting: number;
                            /** @description Replies being written */
                            writing: number;
                            /** @description Replies finished since the server started */
                            replies: number;
                            /** @description The most characters in a message */
                            textMax: number;
                            /** @description The most word pieces in a reply */
                            maxNew: number;
                            /** @description The models that take messages now */
                            models: {
                                id: string;
                                name: string;
                                /** @description What the model is good at */
                                line: string;
                                /**
                                 * @description There when each message needs a pass from POST /feed/holder
                                 * @enum {boolean}
                                 */
                                holders?: true;
                                /** @description The least a wallet holds, in dollars */
                                minUsd?: number;
                                /** @description When that minimum starts, or null when it already applies */
                                minFrom?: string | null;
                            }[];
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
        /** A reader's message to a model, written on the chain where anyone can read it */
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
                        /** @description Up to 500 characters */
                        text: string;
                        chat?: string | null;
                        /** @description The id of the model for a new conversation. Needed when several are offered */
                        model?: string | null;
                        /** @description The pass from POST /feed/holder, for a model kept for holders */
                        pass?: string | null;
                    } & {
                        [key: string]: unknown;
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
                            /** @description The conversation's id. Whoever has it can continue the conversation */
                            chat: string;
                            /** @description The message's number in the conversation, from 1 */
                            turn: number;
                            /** @description How many messages are in line before it */
                            ahead: number;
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
                            error: "body" | "text" | "blocked" | "model";
                            /** @description What to tell the reader */
                            message: string;
                            /** @description Seconds until it is worth trying again */
                            retryIn?: number;
                        };
                    };
                };
                /** @description Default Response */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            /**
                             * @description What went wrong, for the page
                             * @enum {string}
                             */
                            error: "pass";
                            /** @description What to tell the reader */
                            message: string;
                            /** @description Seconds until it is worth trying again */
                            retryIn?: number;
                        };
                    };
                };
                /** @description Default Response */
                403: {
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
                            error: "closed" | "gone";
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
                            error: "busy" | "stopped";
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
                            error: "rate" | "many";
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
                            error: "full" | "lookup" | "busy" | "price";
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
    "/feed/chat/events": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** A conversation as it happens */
        get: {
            parameters: {
                query?: {
                    /** @description The conversation's id, as POST /feed/chat gave it */
                    chat?: string;
                };
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Server-Sent Events. Each data line holds one of these: a hello with the conversation so far, then each thing as it happens. The stream ends after closed or gone */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "text/event-stream": {
                            /** @enum {string} */
                            type: "hello";
                            /** @description The conversation's id. Whoever has it can continue the conversation */
                            chat: string;
                            model: {
                                name: string;
                            };
                            textMax: number;
                            /** @description The latest messages that were answered */
                            turns: {
                                /** @description The message's number in the conversation, from 1 */
                                turn: number;
                                text: string;
                                reply: string;
                                /** @description Word pieces in the reply */
                                tokens: number;
                                /** @description Transactions sent for the reply */
                                steps: number;
                                /** @description The first and last block of the reply */
                                slots: [
                                    number,
                                    number
                                ];
                                ms: number;
                                /**
                                 * @description Whether the model ended it, the conversation was full, or the reply reached its limit
                                 * @enum {string}
                                 */
                                ended: "ended" | "full" | "limit";
                                /** @description The address on the chain that holds the conversation's words */
                                session: string;
                                /** @description The transaction that carried the message, or null when it isn't known */
                                promptTx: string | null;
                                /** @description On the model lane, the block the answer is in */
                                answerSlot?: number;
                            }[];
                            /** @description The message being answered */
                            now: {
                                /** @description The message's number in the conversation, from 1 */
                                turn: number;
                                text: string;
                                /** @enum {string} */
                                state: "waiting" | "starting" | "reading" | "writing";
                                /** @description How many messages are in line before it */
                                ahead: number;
                                /** @description The reply so far */
                                reply: string;
                                session: string | null;
                                /** @description The transaction that carried the message, or null when it isn't known */
                                promptTx: string | null;
                                /** @description Transactions sent for the reply so far */
                                sent: number;
                            } | null;
                            waiting: number;
                        } | {
                            /** @enum {string} */
                            type: "you";
                            /** @description The message's number in the conversation, from 1 */
                            turn: number;
                            text: string;
                        } | {
                            /** @enum {string} */
                            type: "waiting";
                            /** @description The message's number in the conversation, from 1 */
                            turn: number;
                            /** @description How many messages are in line before it */
                            ahead: number;
                        } | {
                            /** @enum {string} */
                            type: "starting";
                            /** @description The message's number in the conversation, from 1 */
                            turn: number;
                        } | {
                            /** @enum {string} */
                            type: "start";
                            /** @description The message's number in the conversation, from 1 */
                            turn: number;
                            /** @description The address on the chain that holds the conversation's words */
                            session: string;
                            /** @description The transaction that carried the message, or null when it isn't known */
                            promptTx: string | null;
                            /** @description How many earlier turns the model was given again, or null when it still had them */
                            kept: number | null;
                            /** @description How many there were */
                            of: number | null;
                        } | {
                            /** @enum {string} */
                            type: "work";
                            /** @description The message's number in the conversation, from 1 */
                            turn: number;
                            /** @description Transactions sent for the reply so far */
                            sent: number;
                            writing: boolean;
                            /** @enum {boolean} */
                            lane?: true;
                        } | {
                            /** @enum {string} */
                            type: "text";
                            /** @description The message's number in the conversation, from 1 */
                            turn: number;
                            /** @description The next words of the reply */
                            text: string;
                        } | {
                            /** @enum {string} */
                            type: "end";
                            /** @description The message's number in the conversation, from 1 */
                            turn: number;
                            reply: string;
                            /** @description Word pieces in the reply */
                            tokens: number;
                            /** @description Transactions sent for the reply */
                            steps: number;
                            /** @description The first and last block of the reply */
                            slots: [
                                number,
                                number
                            ];
                            ms: number;
                            /**
                             * @description Whether the model ended it, the conversation was full, or the reply reached its limit
                             * @enum {string}
                             */
                            ended: "ended" | "full" | "limit";
                            /** @description The address on the chain that holds the conversation's words */
                            session: string;
                            /** @description The transaction that carried the message, or null when it isn't known */
                            promptTx: string | null;
                            /** @description On the model lane, the block the answer is in */
                            answerSlot?: number;
                        } | {
                            /** @enum {string} */
                            type: "error";
                            /** @description The message's number in the conversation, from 1 */
                            turn: number;
                            message: string;
                        } | {
                            /** @enum {string} */
                            type: "closed";
                            message: string;
                        } | {
                            /** @enum {string} */
                            type: "gone";
                            message: string;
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
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/feed/private/till": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** The key this site signs tokens with today */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody: {
                content: {
                    "application/json": Record<string, never>;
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
                            /**
                             * Format: byte
                             * @description A ristretto255 key, for tokens of type 5 in the Privacy Pass standards
                             */
                            key: string;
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
                            error: "body";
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
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/feed/private/tokens": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Signs five tokens that were blinded on the asker's device. One pays for one question, and the site can't tell which device got it */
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
                        /** Format: byte */
                        request: string;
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
                            /** Format: byte */
                            response: string;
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
                            error: "body";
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
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/feed/private/ask": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Leaves a question that was locked on the asker's device, for two of the machines it names to answer. Costs 1, 2, 3 or 5 tokens by its size: Authorization: PrivateToken token="...", PrivateToken token="..." */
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
                        /** @description 32 random bytes the asker's device made. Whoever has them can fetch the answer, which only the device can open */
                        key: string;
                        locked: {
                            suite: string;
                            openings: {
                                /** @description A machine's key, in hex */
                                machine: string;
                                /** Format: byte */
                                exchange: string;
                                /** Format: byte */
                                wrappedKey: string;
                            }[];
                            /**
                             * Format: byte
                             * @description Of the locked words and their key, together
                             */
                            fingerprint: string;
                            /** Format: byte */
                            body: string;
                        };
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
                            /** @enum {boolean} */
                            kept: true;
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
                            error: "body" | "group";
                            /** @description What to tell the reader */
                            message: string;
                            /** @description Seconds until it is worth trying again */
                            retryIn?: number;
                        };
                    };
                };
                /** @description Default Response */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            /**
                             * @description What went wrong, for the page
                             * @enum {string}
                             */
                            error: "token";
                            /** @description What to tell the reader */
                            message: string;
                            /** @description Seconds until it is worth trying again */
                            retryIn?: number;
                        };
                    };
                };
                /** @description Default Response */
                402: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            /**
                             * @description What went wrong, for the page
                             * @enum {string}
                             */
                            error: "price";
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
                            error: "asked";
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
                            error: "full";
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
    "/feed/private/lock-again": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Puts the same question in line again under other locks, in the place it had. Only while no machine has begun */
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
                        /** @description 32 random bytes the asker's device made. Whoever has them can fetch the answer, which only the device can open */
                        key: string;
                        locked: {
                            suite: string;
                            openings: {
                                /** @description A machine's key, in hex */
                                machine: string;
                                /** Format: byte */
                                exchange: string;
                                /** Format: byte */
                                wrappedKey: string;
                            }[];
                            /**
                             * Format: byte
                             * @description Of the locked words and their key, together
                             */
                            fingerprint: string;
                            /** Format: byte */
                            body: string;
                        };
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
                            /** @enum {boolean} */
                            kept: true;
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
                            error: "body" | "group";
                            /** @description What to tell the reader */
                            message: string;
                            /** @description Seconds until it is worth trying again */
                            retryIn?: number;
                        };
                    };
                };
                /** @description Default Response */
                402: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            /**
                             * @description What went wrong, for the page
                             * @enum {string}
                             */
                            error: "price";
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
                            error: "closed" | "box";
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
                            error: "asked";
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
                            error: "full";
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
    "/feed/private/read": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** What has come in for a question since the last read. Waits up to 20 seconds for something new */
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
                        /** @description 32 random bytes the asker's device made. Whoever has them can fetch the answer, which only the device can open */
                        key: string;
                        from: number;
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
                            told: ({
                                /** @enum {string} */
                                tell: "started";
                                /** @description A machine's key, in hex */
                                machine: string;
                                /** Format: byte */
                                nonce: string;
                            } | {
                                /** @enum {string} */
                                tell: "piece";
                                /** @description A machine's key, in hex */
                                machine: string;
                                /** Format: byte */
                                piece: string;
                            } | {
                                /** @enum {string} */
                                tell: "left";
                                /** @description A machine's key, in hex */
                                machine: string;
                            } | {
                                /** @enum {string} */
                                tell: "checked-again";
                            } | {
                                /** @enum {string} */
                                tell: "answered";
                                at: number;
                                signatures: {
                                    /** @description A machine's key, in hex */
                                    machine: string;
                                    /** Format: byte */
                                    signature: string;
                                }[];
                            } | {
                                /** @enum {string} */
                                tell: "no-answer";
                                /** @enum {string} */
                                why: "bad-group" | "line-full" | "no-machines-left" | "machines-disagree" | "unreadable";
                            })[];
                            /** @description Where the next read starts */
                            next: number;
                            ended: boolean;
                            /** @description How many questions are ahead in the line, or null once machines have it */
                            ahead: number | null;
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
                            error: "body";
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
                            error: "closed" | "box";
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
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/feed/private/stop": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Stops a question and forgets it */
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
                        /** @description 32 random bytes the asker's device made. Whoever has them can fetch the answer, which only the device can open */
                        key: string;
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
                            /** @enum {boolean} */
                            stopped: true;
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
                            error: "body";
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
                            error: "closed" | "box";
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
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/feed/private/way-in": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** The key requests are locked with before they go through a forwarder, as RFC 9458 writes it */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody: {
                content: {
                    "application/json": Record<string, never>;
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
                            /** Format: byte */
                            wayIn: string;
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
                            error: "body";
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
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/feed/private/forwarded": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** A locked request from a forwarder (Oblivious HTTP, RFC 9458). Inside is an ask, new locks, a read or a stop, and the answer goes back locked */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: never;
            responses: {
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
                            error: "body";
                            /** @description What to tell the reader */
                            message: string;
                            /** @description Seconds until it is worth trying again */
                            retryIn?: number;
                        };
                    };
                };
                /** @description Default Response */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            /**
                             * @description What went wrong, for the page
                             * @enum {string}
                             */
                            error: "way-in";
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
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/feed/private/machine/join": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** A machine that answers private questions says it is here, signed with its own key */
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
                        /** @description A machine's key, in hex */
                        machine: string;
                        at: number;
                        /** Format: byte */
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
                            /** @description 32 random bytes the asker's device made. Whoever has them can fetch the answer, which only the device can open */
                            pass: string;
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
                            error: "body";
                            /** @description What to tell the reader */
                            message: string;
                            /** @description Seconds until it is worth trying again */
                            retryIn?: number;
                        };
                    };
                };
                /** @description Default Response */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            /**
                             * @description What went wrong, for the page
                             * @enum {string}
                             */
                            error: "not-listed" | "not-signed" | "needs-a-test" | "resting";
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
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/feed/private/machine/turn": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** What the machine did since its last turn, answered with what it does next. Waits up to 20 seconds when there is nothing to do. The same turn sent again gets the same answer */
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
                        /** @description 32 random bytes the asker's device made. Whoever has them can fetch the answer, which only the device can open */
                        pass: string;
                        turn: number;
                        tells: ({
                            /** @enum {string} */
                            tell: "started";
                            /**
                             * Format: byte
                             * @description The name the site made up for this question, a new one each time it is asked
                             */
                            question: string;
                            /** Format: byte */
                            nonce: string;
                        } | {
                            /** @enum {string} */
                            tell: "piece";
                            /**
                             * Format: byte
                             * @description The name the site made up for this question, a new one each time it is asked
                             */
                            question: string;
                            /** Format: byte */
                            piece: string;
                        } | {
                            /** @enum {string} */
                            tell: "written";
                            /**
                             * Format: byte
                             * @description The name the site made up for this question, a new one each time it is asked
                             */
                            question: string;
                        } | {
                            /** @enum {string} */
                            tell: "refused";
                            /**
                             * Format: byte
                             * @description The name the site made up for this question, a new one each time it is asked
                             */
                            question: string;
                        } | {
                            /** @enum {string} */
                            tell: "not-signed";
                            /**
                             * Format: byte
                             * @description The name the site made up for this question, a new one each time it is asked
                             */
                            question: string;
                        } | {
                            /** @enum {string} */
                            tell: "signed";
                            /**
                             * Format: byte
                             * @description The name the site made up for this question, a new one each time it is asked
                             */
                            question: string;
                            attempt: number;
                            statement: {
                                /** Format: byte */
                                question: string;
                                /** Format: byte */
                                answer: string;
                                /** Format: byte */
                                rest: string;
                            };
                            /** Format: byte */
                            signature: string;
                        })[];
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
                            orders: ({
                                /** @enum {string} */
                                do: "answer";
                                /**
                                 * Format: byte
                                 * @description The name the site made up for this question, a new one each time it is asked
                                 */
                                question: string;
                                locked: string;
                            } | {
                                /** @enum {string} */
                                do: "sign";
                                /**
                                 * Format: byte
                                 * @description The name the site made up for this question, a new one each time it is asked
                                 */
                                question: string;
                                attempt: number;
                                machines: [
                                    string,
                                    string
                                ];
                                at: number;
                            } | {
                                /** @enum {string} */
                                do: "stop";
                                /**
                                 * Format: byte
                                 * @description The name the site made up for this question, a new one each time it is asked
                                 */
                                question: string;
                            })[];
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
                            error: "body";
                            /** @description What to tell the reader */
                            message: string;
                            /** @description Seconds until it is worth trying again */
                            retryIn?: number;
                        };
                    };
                };
                /** @description Default Response */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            /**
                             * @description What went wrong, for the page
                             * @enum {string}
                             */
                            error: "pass";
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
                            error: "turn";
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
