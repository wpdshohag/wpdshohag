"use client";

import { useQuery } from "@tanstack/react-query";
import { api, ApiError } from "./api";
import { useSession } from "./session";

/** The picture of the open shop stays on this device until logout (offline/store.ts), so a receipt printed without internet has it too. */
const KEY = "dokanos.logo";
type Kept = { id: string; image: string };
const kept = (): Kept | null => { try { return JSON.parse(localStorage.getItem(KEY) ?? "null"); } catch { return null; } };

/** A changed logo has a new ID, so a picture this device already has is never asked for again. */
async function loadLogo(id: string): Promise<string> {
  const copy = kept();
  if (copy?.id === id) return copy.image;
  const { data } = await api<{ data: Kept }>("GET", "shop/logo");
  try { localStorage.setItem(KEY, JSON.stringify(data)); } catch { /* A full device shows the logo while there is internet. */ }
  return data.image;
}

/** The open shop's own logo as a data address. Nothing while it loads, or when the shop has none. */
export function useShopLogo(): string | null {
  const { shop } = useSession();
  const id = shop.logo ?? null;
  return useQuery({ queryKey: ["logo", id], enabled: id !== null, staleTime: Infinity, retry: false, queryFn: () => loadLogo(id!) }).data ?? null;
}

const SIDE = 512;
const MOST_BYTES = 300 * 1024;
const unreadable = () => new ApiError(0, "logo_unreadable", "The picture could not be read");

/** Makes a picture from the phone small enough to load on a slow line. Drawing it anew also leaves out where it was taken. */
export async function shrinkLogo(file: File): Promise<string> {
  const picture = await createImageBitmap(file).catch(() => { throw unreadable(); });
  for (const side of [SIDE, SIDE / 2]) {
    const scale = Math.min(1, side / Math.max(picture.width, picture.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(picture.width * scale));
    canvas.height = Math.max(1, Math.round(picture.height * scale));
    const pen = canvas.getContext("2d")!;
    pen.imageSmoothingQuality = "high";
    pen.drawImage(picture, 0, 0, canvas.width, canvas.height);
    const { data } = pen.getImageData(0, 0, canvas.width, canvas.height);
    let clear = false;
    for (let i = 3; i < data.length && !clear; i += 4) clear = data[i] < 250;
    // A photo is far smaller as JPEG. Only a logo with a see-through ground needs PNG.
    const image = canvas.toDataURL(clear ? "image/png" : "image/jpeg", 0.88).split(",")[1] ?? "";
    if (image && image.length * 0.75 <= MOST_BYTES) return image;
  }
  throw unreadable();
}
