import { openPage } from "../page/openPage.tsx";
import { PrivatePage } from "./PrivatePage.tsx";
import { readTrial } from "./trial.ts";

const trial = readTrial(import.meta.env["VITE_PRIVATE_TRIAL"]);

export const page = openPage(<PrivatePage trial={trial} />);
