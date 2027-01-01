import { memoryNeed, sizeText } from "./hostingRules.ts";
import type { ModelPick } from "./useModelPick.ts";

export function ModelPicker({ models, picked, note, toggle }: ModelPick) {
  return (
    <fieldset className="pick" hidden={models.length < 2}>
      <legend>Models to host</legend>
      <p className="pick__lede">
        The commands below write answers with the ones picked, and check the chain with them.
      </p>
      <div className="pick__list">
        {models.map(({ address, name, bytes }) => (
          <label key={address}>
            <input
              type="checkbox"
              value={address}
              checked={picked.includes(address)}
              onChange={() => toggle(address)}
            />
            <span className="pick__name">{name}</span>
            {bytes !== null && (
              <>
                <span className="pick__size">{`${sizeText(bytes)} download`}</span>
                <span className="pick__memory">{memoryNeed(bytes)}</span>
              </>
            )}
          </label>
        ))}
      </div>
      <p className="pick__note" role="status">
        {note}
      </p>
    </fieldset>
  );
}
