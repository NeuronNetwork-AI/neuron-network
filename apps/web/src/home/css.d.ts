declare module "react" {
  interface CSSProperties {
    [property: `--${string}`]: string | undefined;
  }
}

export {};
