import { useServices } from "../page/services.ts";
import { useBrowserValue } from "./useBrowserValue.ts";

export function PublicNote({ hidden }: { readonly hidden: boolean }) {
  const { server } = useServices();
  const address = useBrowserValue(() => server.address, "");
  return (
    <p className="fine" hidden={hidden}>
      Everything on a profile is public. Each change is signed by the wallet and kept in{" "}
      <a href={`${address}/feed/profiles`}>a log anyone can read and check</a>.
    </p>
  );
}
