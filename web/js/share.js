// Puts a copy into a link, and reads it back out. The link holds six numbers and a name, and
// nothing about my games. It goes after the #, which browsers never send to the server.
//
//   #1~120,-35,0,48,-200,15~Trisha     version ~ dials x 100 ~ name

import { DIALS } from "./copy.js";

export const LONGEST_NAME = 20;
const VERSION = "1";
const LARGEST_DIAL = 6; // at 6, a dial already makes its moves about 400 times likelier

export function makeLink(page, { name, dials }) {
  const numbers = dials.map((dial) => Math.round(clamp(dial) * 100));
  return `${page}#${VERSION}~${numbers.join(",")}~${encodeName(cleanName(name))}`;
}

// encodeURIComponent leaves these alone, but ~ is my separator, and chat apps often cut a
// link short at a bracket or quote.
const encodeName = (name) => encodeURIComponent(name)
  .replace(/[~!'()*]/g, (mark) => `%${mark.charCodeAt(0).toString(16).toUpperCase()}`);

// Returns { name, dials }, or null if the link doesn't hold a proper copy. Anyone can write
// anything in a link, so nothing here is trusted until it has been checked.
export function readLink(hash) {
  const parts = hash.replace(/^#/, "").split("~");
  if (parts.length !== 3 || parts[0] !== VERSION) return null;

  const numbers = parts[1].split(",");
  if (numbers.length !== DIALS.length) return null;
  if (!numbers.every((text) => /^-?\d{1,3}$/.test(text))) return null;
  const dials = numbers.map((text) => Number(text) / 100);
  if (dials.some((dial) => Math.abs(dial) > LARGEST_DIAL)) return null;

  try {
    const name = decodeURIComponent(parts[2]);
    if ([...name].length > LONGEST_NAME) return null;
    return { name: cleanName(name), dials };
  } catch {
    return null; // broken % codes
  }
}

// Removes invisible characters, such as the ones that flip text backwards, and extra spaces.
// [...text] counts an accented letter or emoji as one character instead of cutting it in half.
export function cleanName(text) {
  const visible = text.replace(/\s+/gu, " ").replace(/\p{C}/gu, "").trim();
  return [...visible].slice(0, LONGEST_NAME).join("").trim() || "A friend";
}

const clamp = (dial) => Math.min(LARGEST_DIAL, Math.max(-LARGEST_DIAL, dial));
