import { Heading } from "../frame/Heading.tsx";
import { PROGRAM, ACCOUNTS } from "./sections.ts";

export function Program() {
  return (
    <>
      <Heading section={PROGRAM} />
      <Heading section={ACCOUNTS} />
      <ul>
        <li>
          <strong>Model</strong> (owned by the program): a 96-byte header (magic <code>NMDL</code>,
          state, blob length, number of parts, authority, fingerprint, sealing progress), the
          addresses of its later parts (none for a one-part model), then the blob or its first part.
        </li>
        <li>
          <strong>Part</strong> (owned by the program), for a model bigger than one account: a
          48-byte header (magic <code>NMPT</code>, index, where it starts in the blob, length, the
          model&apos;s address), then its bytes. Parts are cut only between whole matrices and
          tables, so no read ever crosses two accounts.
        </li>
        <li>
          <strong>Session</strong> (owned by the program): the session&apos;s authority (32 bytes),
          then position, tokens, sampling settings, the residual vector between layers, and the int8
          key/value cache, layer by layer (keys stored transposed). A 256-token session is 144,256
          bytes for stories260K, 997,120 for stories15M.
        </li>
        <li>
          <strong>Cache part</strong> (owned by the program), for a long session: a 48-byte header
          (magic <code>NSKV</code>, index, the session&apos;s address), then the cache of a few
          layers. Part <em>j</em> lives at{" "}
          <code>
            create_with_seed(session, &quot;kv<em>j</em>&quot;, program)
          </code>
          , so only the session&apos;s own key can make it. SmolLM2&apos;s 2,048-position session is
          an 8 KB account and 8 parts of 5.7 MB.
        </li>
      </ul>
    </>
  );
}
