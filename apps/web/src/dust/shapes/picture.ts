export type Picture = {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8ClampedArray;
};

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
