import { deviceStorage } from "../../page/deviceStorage.ts";

const KEY = "nn-characters";

export function showCharacters(takesThem: boolean, shouldRemember: boolean): void {
  document.documentElement.classList.toggle("no-characters", !takesThem);
  if (!shouldRemember) return;
  const device = deviceStorage(() => localStorage);
  if (takesThem) device.remove(KEY);
  else device.write(KEY, "off");
}
