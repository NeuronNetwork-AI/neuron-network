import { expect, test } from "vite-plus/test";
import { createShapeOrders } from "./orderShape.ts";
import type { Shape } from "./shape.ts";
import type { MadeShape, ShapeRequest } from "./shapeOrder.ts";

class FakeWorker {
  readonly asked: ShapeRequest[] = [];
  onmessage: ((event: MessageEvent<MadeShape>) => void) | null = null;
  postMessage(request: ShapeRequest): void {
    this.asked.push(request);
  }
  answer(id: number, shape: Shape): void {
    this.onmessage?.(new MessageEvent("message", { data: { id, shape } }));
  }
}

const shapeAt = (x: number): Shape => ({
  place: new Float32Array([x]),
  face: new Float32Array(1),
  ink: new Float32Array(1),
});

function ordering() {
  const opened: FakeWorker[] = [];
  const order = createShapeOrders(() => {
    const worker = new FakeWorker();
    opened.push(worker);
    return worker;
  });
  return { opened, order };
}

test("no worker is opened before a shape is wanted, and one makes them all", () => {
  const { opened, order } = ordering();
  expect(opened).toHaveLength(0);

  order("neuron", 512, () => {});
  order("chain", 1024, () => {});

  expect(opened).toHaveLength(1);
  expect(opened[0]?.asked).toEqual([
    { id: 1, order: "neuron", count: 512 },
    { id: 2, order: "chain", count: 1024 },
  ]);
});

test("each shape goes to whoever ordered it, once, in whatever order they arrive", () => {
  const { opened, order } = ordering();
  const delivered: string[] = [];
  order("neuron", 512, ({ place }) => delivered.push(`neuron ${place[0]}`));
  order("chain", 512, ({ place }) => delivered.push(`chain ${place[0]}`));

  opened[0]?.answer(2, shapeAt(20));
  opened[0]?.answer(1, shapeAt(10));
  opened[0]?.answer(1, shapeAt(10));

  expect(delivered).toEqual(["chain 20", "neuron 10"]);
});
