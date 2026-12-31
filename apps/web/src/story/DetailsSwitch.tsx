import { useEffect, useRef } from "react";
import { deviceStorage } from "../page/deviceStorage.ts";
import type { Follower } from "./log/Follower.ts";

const KEY = "terminal-details";
const storage = deviceStorage(() => localStorage);

function show(follower: Follower, isOn: boolean): void {
  follower.beforeGrowing();
  document.body.classList.toggle("show-details", isOn);
  follower.afterGrowing();
  storage.write(KEY, isOn ? "1" : "0");
}

export function DetailsSwitch({ follower }: { readonly follower: Follower }) {
  const box = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const isSaved = storage.read(KEY) === "1";
    if (box.current) box.current.checked = isSaved;
    show(follower, isSaved);
  }, [follower]);
  return (
    <label className="switch">
      <input type="checkbox" ref={box} onChange={(event) => show(follower, event.target.checked)} />
      <span className="switch__track" aria-hidden="true" />
      <span>How each line was made</span>
    </label>
  );
}
