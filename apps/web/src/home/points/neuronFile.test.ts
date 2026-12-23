import { describe, expect, it } from "vite-plus/test";
import { NeuronFile } from "./neuronFile.ts";

const header = (count: number) => [0x4e, 0x52, 0x4e, 0x32, count, 0, 0, 0];
const point = (first: number) => [first, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
const bytes = (...values: number[]) => new Uint8Array(values);

describe("reading the neuron's points file", () => {
  it("counts only whole points, however the download is cut", () => {
    const file = new NeuronFile(100, null);
    const whole = [...header(3), ...point(20), ...point(40), ...point(60)];

    file.take(bytes(...whole.slice(0, 5)));
    expect(file.got).toBe(0);
    file.take(bytes(...whole.slice(5, 27)));
    expect(file.got).toBe(1);
    file.take(bytes(...whole.slice(27)));

    expect([file.total, file.got]).toEqual([3, 3]);
    expect([file.bytes[0], file.bytes[12], file.bytes[24]]).toEqual([20, 40, 60]);
  });

  it("keeps half of the cloud for a small screen", () => {
    const file = new NeuronFile(100, 50);

    file.take(bytes(...header(4), ...point(20), ...point(40), ...point(60)));

    expect([file.total, file.cell, file.got, file.bytes.length]).toEqual([4, 2, 2, 24]);
  });

  it("refuses a file that is not a neuron", () => {
    const file = new NeuronFile(100, null);

    expect(() => file.take(bytes(0x3c, 0x68, 0x74, 0x6d, 1, 0, 0, 0))).toThrow("not a neuron file");
  });
});
