import { useLayoutEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { readUrl } from "../../server/readUrl.ts";
import type { Actions } from "../session/actions.ts";
import type { Network } from "../session/board.ts";
import { formValues } from "./presets.ts";

function useFields(network: Network | null) {
  const preset = useRef<HTMLSelectElement>(null);
  const url = useRef<HTMLInputElement>(null);
  const token = useRef<HTMLInputElement>(null);
  const values = formValues(network);
  const kept = network?.token ?? "";
  const form = network?.form ?? 0;
  useLayoutEffect(() => {
    if (preset.current) preset.current.value = values.preset;
    if (url.current) url.current.value = values.url;
    if (token.current) token.current.value = kept;
  }, [form, values.preset, values.url, kept]);
  return { preset, url, token, form, isCustom: values.isCustom };
}

export function useEndpointForm(network: Network | null, actions: Actions) {
  const fields = useFields(network);
  const { preset, url, token, form } = fields;
  const [chosen, setChosen] = useState({ form: -1, isCustom: false });
  const isCustom = chosen.form === form ? chosen.isCustom : fields.isCustom;
  const change = () => setChosen({ form, isCustom: preset.current?.value === "custom" });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const picked = preset.current?.value ?? "";
    const address = picked === "custom" ? (url.current?.value.trim() ?? "") : picked;
    if (!readUrl(address)) return url.current?.focus();
    actions.connectTo(address, token.current?.value.trim() ?? "");
  };
  return { preset, url, token, isCustom, change, submit };
}
