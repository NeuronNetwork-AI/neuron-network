import { strangersSent } from "./fakeCardWords.ts";

export function CleanCard({ strangers }: { readonly strangers: number }) {
  return (
    <section className="card cu__card">
      <h2 className="cu__h">How to stay clear of poisoning</h2>
      <p>
        Scammers send tiny amounts from addresses that start and end like ones you pay, hoping
        you&apos;ll copy theirs from your history next time. Copy addresses from a saved contact or
        from where you first got them, and check more than the first and last few characters.
      </p>
      {strangers > 0 && (
        <p className="cu__fine">{strangersSent(strangers, "address", "addresses")}</p>
      )}
    </section>
  );
}
