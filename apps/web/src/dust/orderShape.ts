import type { Shape } from "./shape.ts";
import type { MadeShape, ShapeOrder, ShapeRequest } from "./shapeOrder.ts";

type Deliver = (shape: Shape) => void;

type ShapeWorker = {
  postMessage(request: ShapeRequest): void;
  onmessage: ((event: MessageEvent<MadeShape>) => void) | null;
};

export function createShapeOrders(openWorker: () => ShapeWorker) {
  const waiting = new Map<number, Deliver>();
  let worker: ShapeWorker | null = null;
  let id = 0;
  const open = (): ShapeWorker => {
    const opened = openWorker();
    opened.onmessage = ({ data }) => {
      waiting.get(data.id)?.(data.shape);
      waiting.delete(data.id);
    };
    return opened;
  };
  return (order: ShapeOrder, count: number, deliver: Deliver): void => {
    worker ??= open();
    id += 1;
    waiting.set(id, deliver);
    worker.postMessage({ id, order, count });
  };
}

export const orderShape = createShapeOrders(
  () => new Worker(new URL("./shapeWorker.ts", import.meta.url), { type: "module" }),
);
