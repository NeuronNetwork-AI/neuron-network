import { useServices } from "../page/services.ts";
import { SiteFrame } from "../page/SiteFrame.tsx";
import { counted } from "../words/counted.ts";
import { ModelCard } from "./ModelCard.tsx";
import { useModelList } from "./useModelList.ts";
import type { ModelListState } from "./useModelList.ts";
import "./models.css";

function noteFor(list: ModelListState, isLocal: boolean): string | null {
  switch (list.kind) {
    case "loading":
      return "Loading the models…";
    case "listed":
      return list.models.length === 0 ? "No model is running on the chain right now." : null;
    case "not-listed":
      return "The models aren't listed right now.";
    case "unreachable":
      return isLocal
        ? "Nothing answers at 127.0.0.1:4174. Start the terminal with readers' terminals open."
        : "The list didn't load. This page tries again every half minute.";
  }
}

export function ModelsPage() {
  const { server } = useServices();
  const list = useModelList();
  const note = noteFor(list, server.isLocal);
  const models = list.kind === "listed" ? list.models : [];
  const minutes = list.kind === "listed" ? list.countedOverMinutes : null;
  return (
    <SiteFrame menuPage="models">
      <main className="page" id="main">
        <header className="mods__head">
          <h1>Models on the network</h1>
          <p className="lead">
            Each model is stored on the chain. Its answers are written by machines that operators
            lend to the network, or by our own node when none of them does. A new graphics card
            helps most on a model that few machines host. In the terminal, our larger models are for
            wallets that hold NEURON.
          </p>
          <p className="caption" hidden={models.length === 0}>
            {counted(models.length, "model")}
          </p>
        </header>
        <p className="mods__note" role="status" aria-live="polite" hidden={note === null}>
          {list.kind === "loading" ? <span className="wait">{note}</span> : note}
        </p>
        <ul className="mods__list" hidden={models.length === 0}>
          {models.map((model) => (
            <ModelCard key={model.id} model={model} />
          ))}
        </ul>
        <p className="mods__fine">
          A machine counts for a model when it asked this node for work for it in the last{" "}
          <span>{minutes ?? "few"}</span> minutes. This page doesn&apos;t show which machines they
          are. The <a href="/operators/">Operators</a> page explains how to lend yours.
        </p>
      </main>
    </SiteFrame>
  );
}
