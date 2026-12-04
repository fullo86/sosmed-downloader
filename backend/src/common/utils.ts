import { BadRequestException } from "@nestjs/common";
export function username(raw: string) {
  const clean = raw.trim().replace(/^@/, "");
  const match =
    /^(?:(?:https?:\/\/)?(?:www\.)?instagram\.com\/)?([a-z0-9_][a-z0-9._]{0,29})(?:\/reels)?\/?(?:\?[^#]*)?$/i.exec(
      clean,
    );
  if (
    !match ||
    match[1].endsWith(".") ||
    /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(match[1])
  )
    throw new BadRequestException(
      "Username atau URL profil Instagram tidak valid.",
    );
  return match[1].toLowerCase();
}
export function reelId(raw: string) {
  try {
    const url = new URL(raw);
    if (
      !["https:", "http:"].includes(url.protocol) ||
      !["instagram.com", "www.instagram.com"].includes(url.hostname.toLowerCase()) ||
      url.username || url.password || url.port
    ) return undefined;
    return /^\/(?:[A-Za-z0-9_][A-Za-z0-9._]{0,29}\/)?reels?\/([A-Za-z0-9_-]{1,64})\/?$/.exec(url.pathname)?.[1];
  } catch {
    return undefined;
  }
}
export const reelUrl = (id: string) =>
  "https://www.instagram.com/reel/" + id + "/";
export interface Reel {
  id: string;
  url: string;
  title: string;
  thumbnail: string;
  date: string;
  duration: number | null;
  metadataStatus?: "unrequested" | "ready" | "failed";
}
export interface Progress {
  id: string;
  status: "queued" | "downloading" | "done" | "failed" | "skipped";
  percent: number;
  speed: string;
  message: string;
}
export const pause = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));
export const jitter = () => 2000 + Math.floor(Math.random() * 3001);
