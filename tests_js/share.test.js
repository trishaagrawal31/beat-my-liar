// The link: what goes in must come out, and nothing odd may get through.

import assert from "node:assert/strict";
import test from "node:test";
import { cleanName, makeLink, readLink } from "../web/js/share.js";

const PAGE = "https://example.com/game/";
const DIALS = [1.2, -0.35, 0, 0.48, -2, 5.999];
const hashOf = (link) => link.slice(link.indexOf("#"));
const roundTrip = (name, dials = DIALS) => readLink(hashOf(makeLink(PAGE, { name, dials })));

test("a copy survives the trip through a link", () => {
  for (const name of ["Trisha", "Zoë & co", "a~b#c%d", "李小龙", "👩‍🚀 Ann"]) {
    const { dials } = roundTrip(name);
    dials.forEach((dial, i) => assert.ok(Math.abs(dial - DIALS[i]) <= 0.005 + 1e-9));
  }
  assert.equal(roundTrip("Zoë & co").name, "Zoë & co");
  assert.equal(roundTrip("李小龙").name, "李小龙");
});

test("the link holds six numbers and a name, and nothing else", () => {
  assert.equal(makeLink(PAGE, { name: "Trisha", dials: DIALS }),
    `${PAGE}#1.120.-35.0.48.-200.600.Trisha`);
});

test("huge dials are cut to 6, and names to 20 characters", () => {
  assert.deepEqual(roundTrip("x", [99, -99, 0, 0, 0, 0]).dials.slice(0, 2), [6, -6]);
  assert.equal([...roundTrip("é".repeat(50)).name].length, 20);
  assert.equal([...roundTrip("🎲".repeat(50)).name].length, 20);
});

test("names lose invisible characters and never end up empty", () => {
  assert.equal(cleanName("  Ann \n\t Lee  "), "Ann Lee");
  assert.equal(cleanName("\u202Eevil\u0000\u200B"), "evil");
  for (const empty of ["", "   ", "\u200B", "\u3164", "\u2800"]) assert.equal(cleanName(empty), "Mystery Liar");
});

test("chat apps can't break a link: only safe characters, and a stray mark on the end is dropped", () => {
  const link = makeLink(PAGE, { name: "Mr. (Bob) ~*'!", dials: DIALS });
  assert.match(hashOf(link), /^#[\w.%-]+$/);
  assert.equal(readLink(hashOf(link)).name, "Mr. (Bob) ~*'!");
  for (const mark of [".", ",", ")", "!", "?\"", ").", ">"]) {
    assert.equal(readLink(`#1.0.0.0.0.0.0.Trisha${mark}`).name, "Trisha");
  }
});

test("anything that isn't a proper copy is refused", () => {
  const bad = [
    "", "#", "#hello", "#1.1.2.3.Ann", "#2.0.0.0.0.0.0.Ann", "#1.0.0.0.0.0.601.Ann",
    "#1.0.0.0.0.0.9999.Ann", "#1.0.0.0.0.0.NaN.Ann", "#1.0.0.0.0.0.1e2.Ann", "#1.0.0.0.0.0..Ann",
    "#1.0.0.0.0.0.+5.Ann", "#1.0.0.0.0.0.0.%E0%A4%A", "#1.0.0.0.0.0", "#1.0.0.0.0.0.0." + "x".repeat(21),
  ];
  for (const hash of bad) assert.equal(readLink(hash), null, hash);
  // HTML in a name stays as text, and names are cleaned on the way in as well as out.
  assert.equal(readLink("#1.0.0.0.0.0.0.%3Cimg%20src%3Dx%20a").name, "<img src=x a");
  assert.equal(readLink("#1.0.0.0.0.0.0.%E2%80%AEevil").name, "evil");
});
