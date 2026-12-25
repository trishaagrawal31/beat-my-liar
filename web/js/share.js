// Puts a copy into a link, and reads it back out. The link holds six numbers and a name, and
// nothing about my games. It goes after the #, which browsers never send to the server.
//
//   #1.120.-35.0.48.-200.15.Trisha     version . dials x 100 . name
//
// Dots, dashes, letters and digits are the characters chat apps leave alone.

import { DIALS } from "./copy.js";

export const LONGEST_NAME = 20;
const NO_NAME = "Mystery Liar";
const VERSION = "1";
const LARGEST_DIAL = 6; // at 6, a dial already makes its moves about 400 times likelier

export function makeLink(page, { name, dials }) {
  const numbers = dials.map((dial) => Math.round(clamp(dial) * 100));
  return `${page}#${[VERSION, ...numbers, encodeName(cleanName(name))].join(".")}`;
}

// encodeURIComponent leaves a few marks as they are, and a chat app may think one at the
// end of a link isn't part of it.
const encodeName = (name) => encodeURIComponent(name)
  .replace(/[.~!'()*]/g, (mark) => `%${mark.charCodeAt(0).toString(16).toUpperCase()}`);

// Returns { name, dials }, or null if the link doesn't hold a proper copy. Anyone can write
// anything in a link, so nothing here is trusted until it has been checked.
export function readLink(hash) {
  const parts = hash.replace(/^#/, "").split(".");
  if (parts.shift() !== VERSION) return null;

  const numbers = parts.splice(0, DIALS.length);
  if (numbers.length !== DIALS.length) return null;
  if (!numbers.every((text) => /^-?\d{1,3}$/.test(text))) return null;
  const dials = numbers.map((text) => Number(text) / 100);
  if (dials.some((dial) => Math.abs(dial) > LARGEST_DIAL)) return null;

  try {
    // "Look: <link>." can leave a stray mark on the end. A real name has its marks encoded.
    const name = decodeURIComponent(parts.join(".").replace(/[.,;:!?)\]}>'"]+$/, ""));
    if ([...name].length > LONGEST_NAME) return null;
    return { name: cleanName(name), dials };
  } catch {
    return null; // broken % codes
  }
}

// Removes characters you can't see, such as the ones that flip text backwards, piles of
// accents, and extra spaces. [...text] counts an emoji as one character, not two halves.
export function cleanName(text) {
  const visible = text
    .replace(/\s+/gu, " ")
    .replace(/\p{C}|\p{Default_Ignorable_Code_Point}|\u2800/gu, "")
    .replace(/(\p{M}{2})\p{M}+/gu, "$1")
    .trim();
  return [...visible].slice(0, LONGEST_NAME).join("").trim() || NO_NAME;
}

const clamp = (dial) => Math.min(LARGEST_DIAL, Math.max(-LARGEST_DIAL, dial));
