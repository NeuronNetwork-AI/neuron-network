import { createCanvas, GlobalFonts, loadImage } from "@napi-rs/canvas";
import type { Canvas, Image, SKRSContext2D } from "@napi-rs/canvas";
import fs from "node:fs";
import { COLOURS, HEIGHT, WIDTH } from "./look.ts";
import type { Moment } from "./moment.ts";
import type { PictureFiles } from "./picture-files.ts";
import { wrap, wrapEvenly } from "./wrapping.ts";

const PAD_X = 72;
const PAD_Y = 54;
const GAP = 24;
const MARK_HEIGHT = 38;
const FOOT_SIZE = 18;
const FOOT_FONT = `400 ${FOOT_SIZE}px "JetBrains Mono"`;
const SPEAKER_SIZE = 22;
const SPEAKER_GAP = 21;
const LINE_MAX_WIDTH = 975;
const LINE_HEIGHT = 1.12;
const BASELINE = 0.86;
const LETTER_SPACING = -0.025;
const SIZE_MAX = 72;
const SIZE_MIN = 33;
const SIZE_STEP = 3;
const TEXT_TOP = PAD_Y + MARK_HEIGHT + GAP;
const TEXT_BOTTOM = HEIGHT - PAD_Y - FOOT_SIZE - GAP;
const LINES_HEIGHT = TEXT_BOTTOM - TEXT_TOP - SPEAKER_SIZE - SPEAKER_GAP;

type FittedLines = { lines: string[]; size: number };

function drawSmoke(ctx: SKRSContext2D, smoke: Image): void {
  const width = (smoke.width / smoke.height) * HEIGHT;
  ctx.drawImage(smoke, WIDTH - width, 0, width, HEIGHT);
  ctx.save();
  ctx.translate(WIDTH, HEIGHT);
  ctx.scale(WIDTH * 0.7, HEIGHT * 0.9);
  const fade = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
  fade.addColorStop(0, COLOURS.clearGround);
  fade.addColorStop(0.7, COLOURS.ground);
  fade.addColorStop(1, COLOURS.ground);
  ctx.fillStyle = fade;
  ctx.fillRect(-2, -2, 4, 4);
  ctx.restore();
}

function drawMark(ctx: SKRSContext2D, mark: Image): void {
  const width = (mark.width / mark.height) * MARK_HEIGHT;
  ctx.drawImage(mark, PAD_X, PAD_Y, width, MARK_HEIGHT);
  ctx.textBaseline = "middle";
  ctx.fillStyle = COLOURS.bone;
  ctx.font = "700 24px Satoshi";
  ctx.letterSpacing = "-0.24px";
  ctx.fillText("Neuron Network", PAD_X + width + 12, PAD_Y + MARK_HEIGHT / 2 + 1);
  ctx.letterSpacing = "0px";
}

function drawLiveLabel(ctx: SKRSContext2D): void {
  const label = "live story";
  const middle = PAD_Y + MARK_HEIGHT / 2;
  ctx.font = FOOT_FONT;
  ctx.fillStyle = COLOURS.live;
  const left = WIDTH - PAD_X - ctx.measureText(label).width;
  ctx.fillText(label, left, middle + 1);
  const drawDot = (radius: number, opacity: number): void => {
    ctx.globalAlpha = opacity;
    ctx.beginPath();
    ctx.arc(left - 9 - 9, middle, radius, 0, Math.PI * 2);
    ctx.fill();
  };
  drawDot(9, 0.18);
  drawDot(4.5, 1);
}

function drawSiteAddress(ctx: SKRSContext2D): void {
  const address = "neuronnetwork.dev/story";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = COLOURS.secondary;
  ctx.fillText(address, WIDTH - PAD_X - ctx.measureText(address).width, HEIGHT - PAD_Y);
}

function drawGround(mark: Image, smoke: Image): Canvas {
  const ground = createCanvas(WIDTH, HEIGHT);
  const ctx = ground.getContext("2d");
  ctx.fillStyle = COLOURS.ground;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  drawSmoke(ctx, smoke);
  drawMark(ctx, mark);
  drawLiveLabel(ctx);
  drawSiteAddress(ctx);
  return ground;
}

function setLineFont(ctx: SKRSContext2D, { who }: Moment, size: number): void {
  ctx.font = `${who ? "700" : "italic 500"} ${size}px Satoshi`;
  ctx.letterSpacing = `${(LETTER_SPACING * size).toFixed(2)}px`;
}

function cutShort(ctx: SKRSContext2D, text: string, mostLines: number): string[] {
  const lines = wrap(ctx, text, LINE_MAX_WIDTH).slice(0, mostLines);
  let last = lines.pop() ?? "";
  while (last && ctx.measureText(`${last}…`).width > LINE_MAX_WIDTH) last = last.replace(/\s*\S+$/, "");
  return [...lines, `${last}…`];
}

function fitLines(ctx: SKRSContext2D, moment: Moment): FittedLines {
  for (let size = SIZE_MAX; size >= SIZE_MIN; size -= SIZE_STEP) {
    setLineFont(ctx, moment, size);
    const lines = wrapEvenly(ctx, moment.line, LINE_MAX_WIDTH);
    if (lines.length * size * LINE_HEIGHT <= LINES_HEIGHT) return { lines, size };
  }
  return { lines: cutShort(ctx, moment.line, Math.floor(LINES_HEIGHT / (SIZE_MIN * LINE_HEIGHT))), size: SIZE_MIN };
}

function drawSpeaker(ctx: SKRSContext2D, { name, about, who }: Moment, top: number): void {
  const [speaker, colour, introduction] = who ? [name, COLOURS.bone, `, ${about}`] : ["Narrator", COLOURS.narrator, `, bringing in ${name}, ${about}`];
  ctx.letterSpacing = "0px";
  ctx.textBaseline = "top";
  ctx.font = `400 ${SPEAKER_SIZE}px "JetBrains Mono"`;
  ctx.fillStyle = colour;
  ctx.fillText(speaker, PAD_X, top);
  ctx.fillStyle = COLOURS.secondary;
  ctx.fillText(introduction, PAD_X + ctx.measureText(speaker).width, top);
}

function drawLines(ctx: SKRSContext2D, moment: Moment, { lines, size, top }: FittedLines & { top: number }): void {
  setLineFont(ctx, moment, size);
  ctx.fillStyle = moment.who ? COLOURS.bone : COLOURS.narration;
  ctx.textBaseline = "alphabetic";
  for (const [i, line] of lines.entries()) ctx.fillText(line, PAD_X, top + i * size * LINE_HEIGHT + size * BASELINE);
}

function drawFoot(ctx: SKRSContext2D): void {
  ctx.letterSpacing = "0px";
  ctx.font = FOOT_FONT;
  ctx.fillStyle = COLOURS.secondary;
  ctx.fillText("A reader's character. Every word is chosen on chain.", PAD_X, HEIGHT - PAD_Y);
}

export async function openPainter(files: PictureFiles): Promise<(moment: Moment) => Buffer> {
  for (const [name, file] of Object.entries(files)) if (!fs.existsSync(file)) throw new Error(`no ${name} file: ${file}`);
  GlobalFonts.registerFromPath(files.bold, "Satoshi");
  GlobalFonts.registerFromPath(files.medium, "Satoshi");
  GlobalFonts.registerFromPath(files.mono, "JetBrains Mono");
  const [mark, smoke] = await Promise.all([loadImage(files.mark), loadImage(files.smoke)]);
  const ground = drawGround(mark, smoke);

  return (moment) => {
    const canvas = createCanvas(WIDTH, HEIGHT);
    const ctx = canvas.getContext("2d");
    ctx.drawImage(ground, 0, 0);
    const fitted = fitLines(ctx, moment);
    const height = SPEAKER_SIZE + SPEAKER_GAP + fitted.lines.length * fitted.size * LINE_HEIGHT;
    const top = TEXT_TOP + (TEXT_BOTTOM - TEXT_TOP - height) / 2;
    drawSpeaker(ctx, moment, top);
    drawLines(ctx, moment, { ...fitted, top: top + SPEAKER_SIZE + SPEAKER_GAP });
    drawFoot(ctx);
    return canvas.toBuffer("image/png");
  };
}
