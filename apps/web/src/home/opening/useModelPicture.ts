import { useEffect, useState } from "react";
import { siteFile } from "../environment.ts";
import type { Picture } from "../dust/shapes/pictureShapes.ts";

function readPixels(image: HTMLImageElement): Picture | null {
  const canvas = document.createElement("canvas");
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const pen = canvas.getContext("2d");
  if (!pen) return null;
  pen.drawImage(image, 0, 0);
  return pen.getImageData(0, 0, canvas.width, canvas.height);
}

export function useModelPicture(): Picture | null {
  const [picture, setPicture] = useState<Picture | null>(null);
  useEffect(() => {
    const image = new Image();
    image.onload = () => setPicture(readPixels(image));
    image.src = siteFile("brand/model-260k.png").href;
    return () => {
      image.onload = null;
    };
  }, []);
  return picture;
}
