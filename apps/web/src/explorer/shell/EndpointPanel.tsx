import type { Actions } from "../session/actions.ts";
import type { Network } from "../session/board.ts";
import { PRESETS } from "./presets.ts";
import { useEndpointForm } from "./useEndpointForm.ts";

type PanelProps = {
  readonly network: Network | null;
  readonly isOpen: boolean;
  readonly actions: Actions;
};

export function EndpointPanel({ network, isOpen, actions }: PanelProps) {
  const form = useEndpointForm(network, actions);
  return (
    <div className="endpoint-panel wrap" id="endpoint-panel" hidden={!isOpen}>
      <form className="endpoint-form" onSubmit={form.submit}>
        <label>
          Network
          <select name="preset" ref={form.preset} onChange={form.change}>
            {PRESETS.map(([value, words]) => (
              <option key={value} value={value}>
                {words}
              </option>
            ))}
          </select>
        </label>
        <label hidden={!form.isCustom}>
          RPC address{" "}
          <input name="url" type="url" placeholder="https://…" autoComplete="off" ref={form.url} />
        </label>
        <label>
          Access token <span className="muted">(optional, kept for this tab only)</span>
          <input
            name="token"
            type="password"
            autoComplete="off"
            placeholder="rpc_auth_token"
            ref={form.token}
          />
        </label>
        <button className="btn btn--secondary btn--small" type="submit">
          Connect
        </button>
      </form>
    </div>
  );
}
