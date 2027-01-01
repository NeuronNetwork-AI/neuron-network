export function ManualFacts() {
  return (
    <ul className="facts">
      <li>
        <b>Your models.</b> A machine that writes answers downloads and hosts the models picked
        above, and no others. One that checks the chain downloads those models and the ones the
        chain started with, and runs their answers again. For the others it keeps only a small
        outline and takes their answers as they were recorded. A model the chain adds later waits
        until you choose it: stop the machine and start it with a new <code>--models</code>. The
        machine test shows the memory each model needs and whether it fits this machine.
      </li>
      <li>
        <b>Checking the chain.</b> The first start downloads the chain&apos;s programs and the
        newest snapshot, a few hundred megabytes, and the models picked, each checked against the
        chain&apos;s genesis file. It then runs every new block again and keeps its copy in its{" "}
        <code>--data-dir</code>, about 2 GB at most beside the models. <code>--chain-id 1</code> is
        the chain&apos;s number on Solana: the node compares its copy with our checkpoints there,
        read from Solana itself, and stops if they don&apos;t match.
      </li>
      <li>
        <b>Rule changes.</b> The chain has had the model lane since 2026-12-18.{" "}
        <code>--accept-upgrades</code> takes on the rule changes the chain schedules. Without it,
        the node stops at the first one and says that it differs.
      </li>
      <li>
        <b>Stopping and updating.</b> Press Ctrl-C to stop either one. To update, get the new
        version and start it with the same command, and it will continue with the same copy and key.
      </li>
    </ul>
  );
}
