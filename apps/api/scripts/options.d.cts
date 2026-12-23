export declare function option(name: string): string | undefined;
export declare function option<Fallback>(name: string, fallback: Fallback): string | Fallback;
export declare function fileOption(name: string, fallback: string): string;
