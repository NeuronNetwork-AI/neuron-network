import { Heading } from "../frame/Heading.tsx";
import { PRIVATE_RPC } from "./sections.ts";

export function PrivateRpc() {
  return (
    <>
      <Heading section={PRIVATE_RPC} />
      <ul>
        <li>
          <strong>Keep the key out of the file.</strong> <code>{"${ENV_VAR}"}</code> is expanded in{" "}
          <code>rpcUrl</code> and <code>rpcHeaders</code>, so the config can be committed. A missing
          variable stops the assistant at startup with an error that names the variable, never a
          value.
        </li>
        <li>
          <strong>Never leaked.</strong> web3.js errors quote the full URL, so the plugin scrubs
          credentials from every log line and every message shown to the assistant.
        </li>
        <li>
          <strong>No WebSocket needed.</strong> Payments are confirmed by polling, so an HTTP-only
          endpoint works.
        </li>
      </ul>
    </>
  );
}
