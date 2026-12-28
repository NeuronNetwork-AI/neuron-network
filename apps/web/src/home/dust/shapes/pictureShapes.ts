import { lerp3 } from "../../math/vec3.ts";
import { spread } from "../random.ts";
import type { Random } from "../random.ts";
import { BONE, PINK, shapeOf, VIOLET } from "../shape.ts";
import type { MakeShape } from "../shape.ts";

export type Picture = {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8ClampedArray;
};

const MOST_TRIES = 24;

function brightSpot({ width, height, data }: Picture, random: Random) {
  let spot = { x: 0, y: 0, brightness: 0 };
  for (let tries = 0; tries < MOST_TRIES; tries += 1) {
    const x = Math.floor(random() * width);
    const y = Math.floor(random() * height);
    const pixel = (y * width + x) * 4;
    const brightness = Math.max(data[pixel] ?? 0, data[pixel + 1] ?? 0, data[pixel + 2] ?? 0) / 255;
    spot = { x, y, brightness };
    if (random() < brightness) return spot;
  }
  return { ...spot, brightness: 0 };
}

export function pictureShape(picture: Picture): MakeShape {
  const { width, height } = picture;
  return (count) =>
    shapeOf(count, 41, (random) => {
      const { x, y, brightness } = brightSpot(picture, random);
      const [across, down] = [(x + random()) / width, (y + random()) / height];
      return {
        at: [2 * across - 1, ((1 - 2 * down) * height) / width, spread(random) * 0.012],
        signal: 2 * across - 1,
        order: across,
        color: lerp3(lerp3(VIOLET, PINK, brightness), BONE, brightness * 0.4),
        light: brightness * (0.6 + 0.8 * random()),
      };
    });
}

const LETTER = 200;

export function writtenPicture(text: string, font: string): Picture | null {
  const canvas = document.createElement("canvas");
  const pen = canvas.getContext("2d");
  if (!pen) return null;
  pen.font = `700 ${LETTER}px ${font}`;
  canvas.width = Math.ceil(pen.measureText(text).width) + LETTER / 2;
  canvas.height = LETTER * 1.4;
  pen.font = `700 ${LETTER}px ${font}`;
  pen.fillStyle = "#fff";
  pen.textAlign = "center";
  pen.textBaseline = "middle";
  pen.fillText(text, canvas.width / 2, canvas.height / 2);
  return pen.getImageData(0, 0, canvas.width, canvas.height);
}
