import { deviceStorage } from "../../page/deviceStorage.ts";

const KEY = "nn-entered";

const session = deviceStorage(() => sessionStorage);

export const rememberEntered = (): void => session.write(KEY, "1");

export const forgetEntered = (): void => session.remove(KEY);
