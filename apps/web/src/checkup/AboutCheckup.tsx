export function AboutCheckup() {
  return (
    <section className="about" aria-label="About the check-up">
      <div>
        <h2>How it finds fakes</h2>
        <ul className="facts">
          <li>
            Wallets show an address by its first and last four characters. Scammers make addresses
            that start or end like one you&apos;ve paid, and send you a tiny amount from them so
            they show up in your history. If you copy the wrong one next time, your payment goes to
            them.
          </li>
          <li>
            An address is listed as a fake when it sent you a tiny amount in a transaction you
            didn&apos;t sign, and its first four characters, its last four, or both match an address
            you&apos;ve really paid or been paid by.
          </li>
          <li>
            A tiny amount is at most 0.0001 SOL, zero of any token, or at most a cent of USDC or
            USDT.
          </li>
          <li>
            In 1,055 busy wallets we sampled on 2026-12-16, 15% had been sent a fake within about a
            day of activity. Many of those wallets were bots, so the share for your wallet may
            differ.
          </li>
        </ul>
      </div>
      <div>
        <h2>What it doesn&apos;t check</h2>
        <ul className="facts">
          <li>It doesn&apos;t read transactions older than the last 500.</li>
          <li>
            It can&apos;t find fake addresses that never sent you anything, such as one pasted into
            a chat.
          </li>
          <li>
            It doesn&apos;t show permissions kept by other programs, such as a marketplace listing
            or staking.
          </li>
          <li>
            It doesn&apos;t flag tokens whose creator can move them out of any wallet, which is how
            some new tokens are made.
          </li>
          <li>
            It can&apos;t stop a transaction while you are signing it, because only your wallet can
            do that.
          </li>
        </ul>
      </div>
    </section>
  );
}
