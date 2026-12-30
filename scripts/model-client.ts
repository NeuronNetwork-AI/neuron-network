import * as path from "path";
import { pathToFileURL } from "url";
import type { ModelClient } from "./model-client-type";

const esmImport = new Function("url", "return import(url)") as (
  url: string
) => Promise<ModelClient>;
const FILE = path.join(__dirname, "../packages/model-client/index.ts");

export const loadModelClient = (): Promise<ModelClient> =>
  esmImport(pathToFileURL(FILE).href);
