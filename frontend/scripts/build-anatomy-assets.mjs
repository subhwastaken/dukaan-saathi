// Dukaan Saathi — Crafted Isometric Spot Asset (anatomy-asset kit)
// Object: Kirana Voice Soundbox + Stitched Khata Ledger on a bevelled counter tray.
// Ground: #F7FAFF (luminous light pearl-glass) | Accents: Royal Indigo #4F46E5 + Electric Blue #2563EB + Warm Saffron #F97316.

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as k from "../../.agents/skills/anatomy-asset/kit/iso-kit.mjs";
import * as a from "../../.agents/skills/anatomy-asset/kit/asset.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT_DIR = join(HERE, "..", "public", "assets");
mkdirSync(OUT_DIR, { recursive: true });

const PAPER = "#F7FAFF";
const BRAND = "#4F46E5";
const RING = "#2563EB";
const SAFFRON = "#F97316";
const RUBBER = "#94A3B8";
const W = 320;
const H = 320;
const PAD = 18;
const AZIMUTH = 52;
const ELEVATION = 34;
const SCREW = 0.55;

const TRAY = { x: -46, y: -42, w: 92, d: 84, r: 6 };
const TRAY_Z = -6;
const FOOT_Z = -10;

// Left side: Stitched Khata Ledger lying on tray
const LEDGER = { x: -38, y: -28, w: 34, d: 52, r: 2.2 };
const PAGES = { x: -35.5, y: -26, w: 30, d: 48, r: 1.2 };

// Right side: Upright Indian Kirana Voice Soundbox + QR top card
const BOX = { x: 4, y: -26, w: 34, d: 48, r: 4.5 };
const BOX_H = 38;
const QR_CARD = { x: 10, y: -24, w: 22, d: 3.5, r: 0.8 };

let P = null;
const at = (p) => k.iso(p, P);
const S = (paths, style) => k.solidSvg(paths, style);
const L = (d, style) => k.lineSvg(d, style);
const D = (pts, style) => k.dotsSvg(pts, style);
const depth = ([x, y, z = 0]) => k.depthOf([x, y, z], P);
const byDepth = (items, key = (i) => i) =>
  [...items].sort((p, q) => depth(key(p)) - depth(key(q)));
const brand = (svg) => `<g class="ac-brand">${svg}</g>`;
const ring = (svg) => `<g class="ac-ring">${svg}</g>`;
const saffron = (svg) => `<g class="ac-saffron">${svg}</g>`;
const rubber = (svg) => `<g class="ac-rubber">${svg}</g>`;
const screws = (pts, z, ring = 1.3) =>
  L(pts.map(([x, y]) => k.ring(x, y, ring, z, P, 14)).join(""), { tone: "lo" }) +
  D(pts.map(([x, y]) => at([x, y, z])), { size: SCREW });

function buildTray() {
  const out = [
    `<path class="iso-halo" d="${k.haloOf(k.insetPlan(TRAY, -3), FOOT_Z, 4, P)}"/>`,
  ];
  for (const [x, y] of byDepth(k.corners(TRAY, 11))) {
    out.push(rubber(S(k.cylinder(x, y, 4.6, FOOT_Z, 1.3, P, 16), { tone: "lo" })));
    out.push(S(k.cylinder(x, y, 3.4, FOOT_Z + 1.3, TRAY_Z - FOOT_Z - 1.3, P, 14), { tone: "mid" }));
  }
  out.push(
    S(k.slabOf(TRAY, TRAY_Z, -TRAY_Z, P, 5, 1.2), {
      tone: "mid",
      inner: L(k.sideSeam(TRAY, TRAY_Z + 2, P, 5), { tone: "faint" }),
    })
  );
  out.push(L(k.planOutline(k.insetPlan(TRAY, 3.6), 0, P, 4), { tone: "faint" }));
  out.push(screws(k.corners(TRAY, 7.5), 0));

  // Front engraved counter nameplate
  const plate = { x: -40, y: 31.5, w: 26, d: 6.2, r: 1 };
  out.push(S(k.slabOf(plate, 0, 0.9, P, 3), { tone: "lo", crease: "none" }));
  out.push(
    L(
      [
        k.lineOnTop([plate.x + 5, plate.y + 2.2], [plate.x + 19, plate.y + 2.2], 0.9, P),
        k.lineOnTop([plate.x + 5, plate.y + 4.0], [plate.x + 14, plate.y + 4.0], 0.9, P),
      ].join(""),
      { tone: "lo", free: true }
    )
  );
  out.push(
    D(
      [
        at([plate.x + 2.5, plate.y + 3.1, 0.9]),
        at([plate.x + plate.w - 2.5, plate.y + 3.1, 0.9]),
      ],
      { size: SCREW }
    )
  );
  return out.join("");
}

function buildKhataLedger() {
  const out = [];
  // Bottom hardcover board
  out.push(S(k.slabOf(LEDGER, 0, 1.6, P, 4), { tone: "lo" }));
  // Stacked ledger paper block with horizontal page-edge seams
  const pageSeams = [3.2, 5.0, 6.8, 8.6]
    .map((z) => L(k.sideSeam(PAGES, z, P, 3), { tone: "faint" }))
    .join("");
  out.push(S(k.slabOf(PAGES, 1.6, 8.4, P, 3), { tone: "hi", inner: pageSeams }));

  // Warm saffron ribbon bookmark emerging gently from front edge
  const ribbon = { x: -24, y: 20, w: 4.2, d: 8.5, r: 0.6 };
  out.push(
    saffron(
      a.amSlide(
        S(k.slabOf(ribbon, 5.2, 0.9, P, 2), { tone: "lit", crease: "none" }),
        [0, 1.8, 0],
        P,
        { period: 5500 }
      )
    )
  );

  // Top hardcover board + stitched border groove + spine ribs
  const topZ = 10.0;
  out.push(S(k.slabOf(LEDGER, topZ, 1.8, P, 4, 0.7), { tone: "mid" }));
  out.push(L(k.planOutline(k.insetPlan(LEDGER, 3.2), topZ + 1.8, P, 3), { tone: "faint" }));

  // Spine raised bands along the left edge
  for (const ry of [-18, -6, 6, 18]) {
    const band = { x: LEDGER.x, y: ry - 1.5, w: 5.2, d: 3.0, r: 0.5 };
    out.push(S(k.slabOf(band, topZ + 1.8, 0.9, P, 2), { tone: "hi", crease: "none" }));
  }

  // Ledger title plaque on cover
  const coverPlate = { x: -29, y: -12, w: 18, d: 14, r: 1.2 };
  out.push(S(k.slabOf(coverPlate, topZ + 1.8, 0.8, P, 2), { tone: "hi", crease: "none" }));
  out.push(
    L(
      [
        k.lineOnTop([coverPlate.x + 3.5, coverPlate.y + 4.5], [coverPlate.x + 14.5, coverPlate.y + 4.5], topZ + 2.6, P),
        k.lineOnTop([coverPlate.x + 3.5, coverPlate.y + 7.2], [coverPlate.x + 12.0, coverPlate.y + 7.2], topZ + 2.6, P),
        k.lineOnTop([coverPlate.x + 3.5, coverPlate.y + 9.8], [coverPlate.x + 10.0, coverPlate.y + 9.8], topZ + 2.6, P),
      ].join(""),
      { tone: "lo", free: true }
    )
  );

  // Right clasp latch locking the Khata
  const clasp = { x: LEDGER.x + LEDGER.w - 2.5, y: -4.5, w: 4.5, d: 9.0, r: 1.0 };
  out.push(S(k.slabOf(clasp, 4.5, 7.6, P, 2), { tone: "hi" }));
  out.push(D([at([clasp.x + 2.2, clasp.y + 4.5, 12.1])], { size: 0.9 }));

  return out.join("");
}

function buildSoundbox() {
  const out = [];
  // Four rubber vibration-damping pads under Soundbox
  for (const [x, y] of byDepth(k.corners(BOX, 6))) {
    out.push(rubber(S(k.cylinder(x, y, 2.8, 0, 1.8, P, 14), { tone: "lo" })));
  }

  // Main bevelled Soundbox housing (height 38)
  const housingZ = 1.8;
  const sideSeams =
    L(k.sideSeam(BOX, housingZ + 6, P, 4), { tone: "faint" }) +
    L(k.sideSeam(BOX, housingZ + BOX_H - 5, P, 4), { tone: "faint" });
  out.push(
    S(k.slabOf(BOX, housingZ, BOX_H, P, 5, 1.6), {
      tone: "hi",
      inner: sideSeams,
    })
  );

  // Recessed top deck & acoustic speaker grille
  const topZ = housingZ + BOX_H;
  const deck = k.insetPlan(BOX, 3.2);
  out.push(L(k.planOutline(deck, topZ, P, 4), { tone: "lo" }));

  // Acoustic speaker grille ring + precision perforation dot matrix
  const spkX = BOX.x + BOX.w * 0.52;
  const spkY = BOX.y + BOX.d * 0.56;
  out.push(S(k.cylinder(spkX, spkY, 12.2, topZ, 1.2, P, 28), { tone: "mid" }));
  out.push(L(k.ring(spkX, spkY, 10.6, topZ + 1.2, P, 28), { tone: "lo" }));

  // Speaker grille holes (concentric precision dots)
  const grilleDots = [at([spkX, spkY, topZ + 1.2])];
  for (const [rad, count] of [[3.5, 6], [6.8, 12], [9.4, 16]]) {
    for (let i = 0; i < count; i++) {
      const ang = (i / count) * Math.PI * 2;
      grilleDots.push(at([spkX + Math.cos(ang) * rad, spkY + Math.sin(ang) * rad, topZ + 1.2]));
    }
  }
  out.push(D(grilleDots, { size: 0.65 }));

  // Royal-blue pulsing acoustic ring around speaker hub (signature motion!)
  out.push(
    ring(
      a.amPulse(
        L(k.ring(spkX, spkY, 11.4, topZ + 1.35, P, 32), { tone: "lit" }),
        { min: 0.4, period: 2600 }
      )
    )
  );

  // Volume rotary knob (knurled cylinder in royal indigo) on front-left corner of top deck
  const knobX = BOX.x + 7.5;
  const knobY = BOX.y + BOX.d - 8.5;
  out.push(S(k.cylinder(knobX, knobY, 4.2, topZ, 1.2, P, 20), { tone: "lo" }));
  out.push(
    brand(
      S(k.cylinder(knobX, knobY, 3.2, topZ + 1.2, 4.0, P, 20), { tone: "lit" })
    )
  );
  out.push(
    L(k.lineOnTop([knobX, knobY], [knobX + 2.2, knobY + 1.2], topZ + 5.2, P), {
      tone: "hi",
      free: true,
    })
  );

  // Blinking warm saffron status LED beside knob
  const ledX = BOX.x + 15.5;
  const ledY = BOX.y + BOX.d - 7.5;
  out.push(S(k.cylinder(ledX, ledY, 1.8, topZ, 0.7, P, 14), { tone: "lo" }));
  out.push(
    saffron(
      a.amBlink(
        S(k.cylinder(ledX, ledY, 1.2, topZ + 0.7, 0.9, P, 12), { tone: "lit", crease: "none" }),
        { period: 3000, min: 0.25 }
      )
    )
  );

  // Upright acrylic UPI QR Standee card slotted into back of Soundbox
  const slot = { x: QR_CARD.x - 1.2, y: QR_CARD.y - 0.8, w: QR_CARD.w + 2.4, d: QR_CARD.d + 1.6, r: 0.8 };
  out.push(S(k.slabOf(slot, topZ, 2.2, P, 2), { tone: "lo" }));
  out.push(S(k.slabOf(QR_CARD, topZ + 2.2, 22, P, 2, 0.6), { tone: "hi" }));

  // Brand blue header strip along top edge of QR card
  const qrHeader = { x: QR_CARD.x, y: QR_CARD.y, w: QR_CARD.w, d: QR_CARD.d, r: 0.6 };
  out.push(brand(S(k.slabOf(qrHeader, topZ + 20.5, 3.7, P, 2), { tone: "lit" })));

  // Precision QR finder squares drawn on front face of the acrylic standee (y = QR_CARD.y + QR_CARD.d)
  const faceY = QR_CARD.y + QR_CARD.d;
  const qFace = (x0, x1, z0, z1) =>
    k.pathOf(
      [
        [x0, faceY, z0],
        [x1, faceY, z0],
        [x1, faceY, z1],
        [x0, faceY, z1],
      ].map(at),
      true
    );
  const qrLines = [
    qFace(QR_CARD.x + 3, QR_CARD.x + 8, topZ + 13, topZ + 18),
    qFace(QR_CARD.x + 14, QR_CARD.x + 19, topZ + 13, topZ + 18),
    qFace(QR_CARD.x + 3, QR_CARD.x + 8, topZ + 5.5, topZ + 10.5),
    qFace(QR_CARD.x + 11, QR_CARD.x + 14.5, topZ + 8.5, topZ + 11.5),
    qFace(QR_CARD.x + 15.5, QR_CARD.x + 19, topZ + 5.5, topZ + 9.0),
  ].join("");
  out.push(L(qrLines, { tone: "lo" }));

  return out.join("");
}

function points() {
  return [
    ...k.boxCorners(k.insetPlan(TRAY, -3), FOOT_Z, 0),
    ...k.boxCorners(LEDGER, 0, 14),
    ...k.boxCorners(BOX, 0, BOX_H + 2),
    ...k.boxCorners(QR_CARD, BOX_H, BOX_H + 28),
  ];
}

P = k.fitProjection(points(), W, H, { pad: PAD, azimuth: AZIMUTH, elevation: ELEVATION });

// Paint strictly back-to-front: tray -> Khata ledger (left/back) -> Soundbox (right/front)
const body = buildTray() + buildKhataLedger() + buildSoundbox();

const svg = a.assetSvg({
  width: W,
  height: H,
  label:
    "An isometric light pearl-glass Indian Kirana Voice Soundbox with a royal-indigo UPI QR standee, pulsing royal-blue acoustic ring, and warm saffron LED beside a stitched Khata ledger on a bevelled counter tray.",
  body,
  paper: PAPER,
  theme: "light",
  tint: 0.75,
  accents: {
    brand: BRAND,
    ring: { hex: RING, mode: "ink" },
    saffron: SAFFRON,
    rubber: RUBBER,
  },
  weight: 0.6,
  id: "kirana-soundbox",
});

const outPath = join(OUT_DIR, "kirana-soundbox.svg");
writeFileSync(outPath, svg);
console.log(`wrote ${outPath} (${(svg.length / 1024).toFixed(1)} KB)`);
