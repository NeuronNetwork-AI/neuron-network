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
