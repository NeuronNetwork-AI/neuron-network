import { useEffect, useState } from "react";
import type { Picture } from "../../dust/shapes/picture.ts";

function readPixels(image: HTMLImageElement): Picture | null {
  const canvas = document.createElement("canvas");
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const pen = canvas.getContext("2d");
  if (!pen) return null;
  pen.drawImage(image, 0, 0);
  return pen.getImageData(0, 0, canvas.width, canvas.height);
}

const PICTURE = new URL("./model-260k.webp", import.meta.url).href;

export function useModelPicture(isWanted: boolean): Picture | null {
  const [picture, setPicture] = useState<Picture | null>(null);
  useEffect(() => {
    if (!isWanted) return undefined;
    const image = new Image();
    image.onload = () => setPicture(readPixels(image));
    image.src = PICTURE;
    return () => {
      image.onload = null;
    };
  }, [isWanted]);
  return picture;
}
