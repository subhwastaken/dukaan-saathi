// Dukaan Saathi — Crafted Isometric Spot Asset (anatomy-asset kit, light theme)
// Object: Kirana Voice Counter Terminal — Stitched Indian Bahi-Khata ledger, upright
// bevelled Kirana Voice Soundbox with lifted royal-indigo rotary knob, pulsing sky-blue
// acoustic rings, blinking warm-saffron live LED, angled UPI QR payment standee, and
// counter brass coins + curled receipt slip on a bevelled frosted-porcelain counter tray.
//
// Ground: #FAFBFD (pearl-white for light frosted-glass cards) | Ink harmony: #13121E
// Accents: Royal Indigo #4F46E5 · Electric Sky-Blue #2563EB · Warm Saffron #F97316
// Materials: Architectural Brass #B08D57 · Cool Slate #475569

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as k from "../../.agents/skills/anatomy-asset/kit/iso-kit.mjs";
import * as a from "../../.agents/skills/anatomy-asset/kit/asset.mjs";
import * as G from "../../.agents/skills/anatomy-asset/kit/lathe.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT_DIR = join(HERE, "..", "public", "assets");
mkdirSync(OUT_DIR, { recursive: true });

// ---------- palette & canvas ----------
const PAPER = "#FAFBFD";
const INK = "#13121E";
const BRAND = "#4F46E5";      // Royal Indigo (knob cap, QR accent bar, clasp stud)
const RING = "#2563EB";       // Electric Sky-Blue (pulsing acoustic wave rings, ink)
const SAFFRON = "#F97316";    // Warm Saffron (Khata ribbon bookmark, live status LED)
const BRASS = "#B08D57";      // Warm architectural brass (Khata clasp, corners, coins)
const SLATE = "#475569";      // Cool slate damping feet

const W = 320;
const H = 320;
const PAD = 14;
const AZIMUTH = 50;
const ELEVATION = 33;
const SCREW = 0.52;
const DEG = Math.PI / 180;

// ---------- world coordinates ----------
const TRAY = { x: -48, y: -42, w: 96, d: 86, r: 6.5 };
const TRAY_Z = -6.2;
const FOOT_Z = -11.5;

// Left side: Stitched Indian Bahi-Khata ledger (x: -42..-8, y: -31..24)
const LEDGER = { x: -42, y: -31, w: 34, d: 55, r: 2.2 };
const PAGES = { x: -39.2, y: -28.8, w: 29.2, d: 50.6, r: 1.0 };

// Right side: Upright Kirana Voice Soundbox (x: 6..40, y: -30..20)
const BOX = { x: 6, y: -30, w: 34, d: 50, r: 4.5 };
const BOX_Z = 2.0;
const BOX_H = 34.0;
const BOX_TOP = BOX_Z + BOX_H;

// Angled UPI QR payment standee mounted at back of Soundbox top deck
const QR_W = 22.4;
const QR_H = 24.0;
const QR_HDR = 4.4;
const QR_T = 2.6;
const QR_TILT = 16 * DEG;
const QR_ORIGIN = [11.8, -21.8, BOX_TOP + 2.0];

// ---------- helpers ----------
let P = null;
let solidCount = 0;

const at = (p) => k.iso(p, P);
const S = (paths, style) => {
  solidCount += 1;
  return k.solidSvg(paths, style);
};
const L = (d, style) => k.lineSvg(d, style);
const D = (pts, style) => k.dotsSvg(pts, style);
const depth = ([x, y, z = 0]) => k.depthOf([x, y, z], P);
const byDepth = (items, key = (i) => i) =>
  [...items].sort((p, q) => depth(key(p)) - depth(key(q)));

const ac = (name) => (svg) => `<g class="ac-${name}">${svg}</g>`;
const brand = ac("brand");
const ringInk = ac("ring");
const saffron = ac("saffron");
const saffronInk = ac("saffronink");
const brass = ac("brass");
const rubber = ac("rubber");

const halo = (plan, z, blur = 5, h = 0.2) =>
  `<path class="iso-halo" d="${k.haloOf(plan, z, h, P)}" style="filter:blur(${blur}px)"/>`;

const screws = (pts, z, r = 1.35) =>
  L(pts.map(([x, y]) => k.ring(x, y, r, z, P, 14)).join(""), { tone: "lo" }) +
  D(pts.map(([x, y]) => at([x, y, z])), { size: SCREW });

// Closed rounded rectangles on vertical faces (y = const front, x = const right cheek)
const fp = (face, c, u, z) => at(face === "y" ? [u, c, z] : [c, u, z]);
function faceRect(face, c, u0, u1, z0, z1, r = 0.5, steps = 3) {
  const poly = k.roundedPlan({ x: u0, y: z0, w: u1 - u0, d: z1 - z0, r }, steps);
  return k.pathOf(poly.map(([u, v]) => fp(face, c, u, v)), true);
}

// Frame for tilted UPI QR standee: a = forward normal, u = +x width, v = tilted up
function qrFrame() {
  const ct = Math.cos(QR_TILT);
  const st = Math.sin(QR_TILT);
  return G.frameOf(QR_ORIGIN, [0, ct, st], [1, 0, 0], [0, -st, ct]);
}

function qrPoint(F, u, v, s = 0) {
  return [
    F.o[0] + F.a[0] * s + F.u[0] * u + F.v[0] * v,
    F.o[1] + F.a[1] * s + F.u[1] * u + F.v[1] * v,
    F.o[2] + F.a[2] * s + F.u[2] * u + F.v[2] * v,
  ];
}

function qrFaceRect(F, u0, u1, v0, v1, s = 0) {
  return k.pathOf(
    [
      qrPoint(F, u0, v0, s),
      qrPoint(F, u1, v0, s),
      qrPoint(F, u1, v1, s),
      qrPoint(F, u0, v1, s),
    ].map(at),
    true
  );
}

// ---------- 1. Bevelled frosted-porcelain counter tray ----------
function buildTray() {
  const out = [
    `<path class="iso-halo" d="${k.haloOf(k.insetPlan(TRAY, -3.2), FOOT_Z, 4, P)}"/>`,
  ];

  // Four cool-slate vibration-damping feet with machined collars (visible grounding stance)
  for (const [x, y] of byDepth(k.corners(TRAY, 8.2))) {
    out.push(rubber(S(k.cylinder(x, y, 5.0, FOOT_Z, 2.0, P, 18), { tone: "lo" })));
    out.push(S(k.cylinder(x, y, 3.6, FOOT_Z + 2.0, TRAY_Z - FOOT_Z - 2.0, P, 16), { tone: "mid" }));
  }

  // Main bevelled porcelain counter tray slab + perimeter waist seam
  out.push(
    S(k.slabOf(TRAY, TRAY_Z, -TRAY_Z, P, 6, 1.4), {
      tone: "mid",
      inner: L(k.sideSeam(TRAY, TRAY_Z + 2.2, P, 6), { tone: "faint" }),
    })
  );

  // Subtle recessed finger-grip pill notches on visible right & front tray edges
  out.push(
    L(
      faceRect("x", TRAY.x + TRAY.w, -10, 12, TRAY_Z + 2.0, TRAY_Z + 4.2, 0.9, 3) +
        faceRect("y", TRAY.y + TRAY.d, -8, 12, TRAY_Z + 2.0, TRAY_Z + 4.2, 0.9, 3),
      { tone: "lo" }
    )
  );

  // Inset top perimeter groove + four corner screws
  out.push(L(k.planOutline(k.insetPlan(TRAY, 3.6), 0, P, 5), { tone: "faint" }));
  out.push(screws(k.corners(TRAY, 7.2), 0));

  // Front-left engraved counter nameplate
  const plate = { x: -41, y: 33.4, w: 28, d: 6.2, r: 1.0 };
  out.push(S(k.slabOf(plate, 0, 0.9, P, 3), { tone: "lo", crease: "none" }));
  out.push(L(k.planOutline(k.insetPlan(plate, 1.2), 0.9, P, 2), { tone: "faint" }));
  out.push(
    L(
      [
        k.lineOnTop([plate.x + 5.2, plate.y + 2.2], [plate.x + 20.6, plate.y + 2.2], 0.9, P),
        k.lineOnTop([plate.x + 5.2, plate.y + 4.0], [plate.x + 15.2, plate.y + 4.0], 0.9, P),
      ].join(""),
      { tone: "lo", free: true }
    )
  );
  out.push(
    brass(
      D(
        [
          at([plate.x + 2.6, plate.y + 3.1, 0.9]),
          at([plate.x + plate.w - 2.6, plate.y + 3.1, 0.9]),
        ],
        { size: 0.65, tone: "hi" }
      )
    )
  );

  return out.join("");
}

// ---------- 2. Left: Stitched Indian Bahi-Khata ledger ----------
function buildKhataLedger() {
  const out = [];
  out.push(halo(k.insetPlan(LEDGER, -0.8), 0, 3.5));

  // Bottom hardcover board
  out.push(S(k.slabOf(LEDGER, 0, 1.8, P, 4, 0.4), { tone: "mid" }));

  // Layered ledger page block with 5 horizontal page-edge seams
  const pageSeams = [3.2, 4.6, 6.0, 7.4, 8.8]
    .map((z) => L(k.sideSeam(PAGES, z, P, 3), { tone: "faint" }))
    .join("");
  out.push(S(k.slabOf(PAGES, 1.8, 8.8, P, 3), { tone: "hi", crease: "lo", inner: pageSeams }));

  // Warm saffron (#F97316) silk ribbon bookmark with swallowtail notch, drifting gently
  const rx = -26.8;
  const ry0 = 20.6;
  const ry1 = 30.4;
  const rw = 4.6;
  const ribbonPoly = [
    [rx, ry0],
    [rx + rw, ry0],
    [rx + rw, ry1],
    [rx + rw / 2, ry1 - 2.2],
    [rx, ry1],
  ];
  out.push(
    saffron(
      a.amSlide(
        S(k.extrude(ribbonPoly, 5.2, 0.85, P, { convex: false }), {
          tone: "hi",
          crease: "none",
        }),
        [0, 1.8, 0],
        P,
        { period: 5600 }
      )
    )
  );

  // Top hardcover board
  const topZ = 10.6;
  const coverH = 2.0;
  const coverTop = topZ + coverH;
  out.push(S(k.slabOf(LEDGER, topZ, coverH, P, 4, 0.7), { tone: "hi", crease: "lo" }));

  // Full-length spine hinge crease running edge-to-edge on top board
  const hingeX = LEDGER.x + 6.4;
  out.push(
    L(
      k.lineOnTop([hingeX, LEDGER.y], [hingeX, LEDGER.y + LEDGER.d], coverTop, P),
      { tone: "lo" }
    )
  );

  // Stitched Bahi-Khata border (closed dashed loop, zero loose ends)
  out.push(
    L(k.planOutline(k.insetPlan(LEDGER, 3.0), coverTop, P, 3), {
      tone: "lo",
      dashed: true,
    })
  );

  // Brass corner protectors on the two outer right corners of the cover
  const cornerCaps = [
    { x: LEDGER.x + LEDGER.w - 4.4, y: LEDGER.y, w: 4.4, d: 4.4, r: 0.8 },
    { x: LEDGER.x + LEDGER.w - 4.4, y: LEDGER.y + LEDGER.d - 4.4, w: 4.4, d: 4.4, r: 0.8 },
  ];
  for (const cap of byDepth(cornerCaps, (c) => [c.x + c.w / 2, c.y + c.d / 2])) {
    out.push(brass(S(k.slabOf(cap, coverTop, 0.45, P, 2), { tone: "mid", crease: "none" })));
    out.push(brass(D([at([cap.x + 2.2, cap.y + 2.2, coverTop + 0.45])], { size: 0.42, tone: "hi" })));
  }

  // Four raised spine bands along the left binding edge (sorted far to near)
  for (const ry of byDepth([-20, -7, 6, 19].map((y) => [LEDGER.x + 3.0, y])).map(([, y]) => y)) {
    const band = { x: LEDGER.x, y: ry - 1.6, w: 6.2, d: 3.2, r: 0.5 };
    out.push(S(k.slabOf(band, coverTop, 0.95, P, 2, 0.2), { tone: "hi", crease: "none" }));
    out.push(brass(D([at([band.x + 4.4, ry, coverTop + 0.95])], { size: 0.4, tone: "hi" })));
  }

  // Stitched cover title plaque
  const coverPlate = { x: -31.8, y: -14.0, w: 18.4, d: 16.0, r: 1.4 };
  out.push(S(k.slabOf(coverPlate, coverTop, 0.9, P, 3, 0.25), { tone: "hi", crease: "none" }));
  out.push(L(k.planOutline(k.insetPlan(coverPlate, 1.6), coverTop + 0.9, P, 2), { tone: "faint" }));
  out.push(
    L(
      [
        k.lineOnTop([coverPlate.x + 3.4, coverPlate.y + 4.8], [coverPlate.x + 15.0, coverPlate.y + 4.8], coverTop + 0.9, P),
        k.lineOnTop([coverPlate.x + 3.4, coverPlate.y + 7.9], [coverPlate.x + 12.8, coverPlate.y + 7.9], coverTop + 0.9, P),
        k.lineOnTop([coverPlate.x + 3.4, coverPlate.y + 11.0], [coverPlate.x + 10.4, coverPlate.y + 11.0], coverTop + 0.9, P),
      ].join(""),
      { tone: "mid", free: true }
    )
  );
  out.push(
    brass(
      D(
        k.corners(coverPlate, 2.3).map(([x, y]) => at([x, y, coverTop + 0.9])),
        { size: 0.38, tone: "hi" }
      )
    )
  );

  // Brass + royal-indigo clasp locking the fore-edge of the Bahi-Khata (positioned in clear view)
  const claspY = 3.2;
  const claspEdge = { x: LEDGER.x + LEDGER.w - 0.6, y: claspY, w: 3.0, d: 9.0, r: 0.7 };
  out.push(brass(S(k.slabOf(claspEdge, 3.0, coverTop - 3.0, P, 2, 0.3), { tone: "hi" })));
  const claspTongue = { x: LEDGER.x + LEDGER.w - 5.2, y: claspY, w: 7.6, d: 9.0, r: 0.9 };
  out.push(brass(S(k.slabOf(claspTongue, coverTop, 0.9, P, 2, 0.25), { tone: "hi", crease: "none" })));
  out.push(
    brand(
      S(k.cylinder(LEDGER.x + LEDGER.w - 2.4, claspY + 4.5, 1.55, coverTop + 0.9, 0.9, P, 18, 0.2), {
        tone: "hi",
      })
    )
  );
  out.push(D([at([LEDGER.x + LEDGER.w - 2.4, claspY + 4.5, coverTop + 1.8])], { size: 0.42, tone: "hi" }));

  return out.join("");
}

// ---------- 3. Right: Upright Kirana Voice Soundbox + Angled UPI QR Standee ----------
function buildSoundbox() {
  const out = [];
  out.push(halo(k.insetPlan(BOX, -1.0), 0, 4.5));

  // Four cool-slate vibration-damping pads under Soundbox
  for (const [x, y] of byDepth(k.corners(BOX, 6))) {
    out.push(rubber(S(k.cylinder(x, y, 2.8, 0, BOX_Z, P, 16), { tone: "lo" })));
  }

  // Main bevelled chassis with architectural perimeter seams
  const chassisSeams =
    L(k.sideSeam(BOX, BOX_Z + 6.5, P, 6), { tone: "faint" }) +
    L(k.sideSeam(BOX, BOX_TOP - 5.0, P, 6), { tone: "faint" });
  out.push(
    S(k.slabOf(BOX, BOX_Z, BOX_H, P, 6, 1.6), {
      tone: "hi",
      crease: "lo",
      inner: chassisSeams,
    })
  );

  // Visible +x right-cheek details: 4 acoustic vent slots + USB-C port recess
  const rightX = BOX.x + BOX.w;
  const ventSlots = [0, 1, 2, 3]
    .map((i) => faceRect("x", rightX, -18 + i * 4.2, -16.2 + i * 4.2, 14.5, 25.5, 0.6, 2))
    .join("");
  out.push(L(ventSlots, { tone: "lo" }));
  // Side USB-C port recess & power toggle bezel near bottom-front of right cheek
  out.push(L(faceRect("x", rightX, 4.5, 11.5, 7.2, 10.0, 0.9, 3), { tone: "mid" }));
  out.push(L(faceRect("x", rightX, 6.2, 9.8, 8.1, 9.1, 0.4, 2), { tone: "hi" }));

  // Visible +y front-face details: upper audio badge bar + lower receipt feed bezel
  const frontY = BOX.y + BOX.d;
  out.push(L(faceRect("y", frontY, 12.5, 33.5, 20.5, 26.5, 1.2, 3), { tone: "lo" }));
  out.push(L(faceRect("y", frontY, 15.0, 31.0, 22.8, 24.2, 0.5, 2), { tone: "mid" }));
  out.push(
    D(
      [at([14.2, frontY, 23.5]), at([31.8, frontY, 23.5])],
      { size: 0.45, tone: "mid" }
    )
  );
  // Subtle lower front indicator slot bezel
  out.push(L(faceRect("y", frontY, 12.0, 27.0, 7.8, 10.2, 0.8, 2), { tone: "lo" }));

  // Recessed top deck groove & corner screws
  const deck = k.insetPlan(BOX, 3.0);
  out.push(L(k.planOutline(deck, BOX_TOP, P, 5), { tone: "lo" }));
  out.push(D(k.corners(BOX, 5.0).map(([x, y]) => at([x, y, BOX_TOP])), { size: 0.42, tone: "mid" }));

  // --- Back of top deck: Angled UPI QR payment standee ---
  const cradle = { x: 10.4, y: -25.6, w: 25.2, d: 5.8, r: 1.0 };
  out.push(S(k.slabOf(cradle, BOX_TOP, 2.4, P, 3, 0.4), { tone: "mid" }));

  const QF = qrFrame();
  const bodyH = QR_H - QR_HDR;
  const qrBodyPoly = k.roundedPlan({ x: 0, y: 0, w: QR_W, d: bodyH, r: 1.0 }, 3);
  out.push(S(G.prismOf(QF, qrBodyPoly, -QR_T, 0, P), { tone: "hi", crease: "lo" }));

  // Crisp UPI QR finder squares & data modules on tilted front face (s = 0)
  const qrFrameLine = qrFaceRect(QF, 2.0, QR_W - 2.0, 1.8, bodyH - 1.6, 0);
  const findersOuter = [
    qrFaceRect(QF, 3.4, 8.2, 12.2, 17.0, 0),   // top-left finder
    qrFaceRect(QF, 14.2, 19.0, 12.2, 17.0, 0), // top-right finder
    qrFaceRect(QF, 3.4, 8.2, 3.0, 7.8, 0),     // bottom-left finder
  ].join("");
  const findersInner = [
    qrFaceRect(QF, 4.7, 6.9, 13.5, 15.7, 0),
    qrFaceRect(QF, 15.5, 17.7, 13.5, 15.7, 0),
    qrFaceRect(QF, 4.7, 6.9, 4.3, 6.5, 0),
  ].join("");
  const modules = [
    qrFaceRect(QF, 10.0, 12.4, 14.4, 16.6, 0),
    qrFaceRect(QF, 10.0, 12.4, 9.4, 11.8, 0),
    qrFaceRect(QF, 14.2, 16.8, 7.6, 10.2, 0),
    qrFaceRect(QF, 16.4, 19.0, 3.0, 5.6, 0),
    qrFaceRect(QF, 10.2, 13.0, 3.4, 6.0, 0),
  ].join("");
  out.push(L(qrFrameLine, { tone: "faint" }));
  out.push(L(findersOuter, { tone: "hi" }));
  out.push(L(findersInner + modules, { tone: "mid" }));
  out.push(
    D(
      [
        at(qrPoint(QF, 5.8, 14.6, 0)),
        at(qrPoint(QF, 16.6, 14.6, 0)),
        at(qrPoint(QF, 5.8, 5.4, 0)),
        at(qrPoint(QF, 11.2, 10.6, 0)),
        at(qrPoint(QF, 15.5, 8.9, 0)),
      ],
      { size: 0.62, tone: "hi" }
    )
  );

  // Royal-indigo (#4F46E5) top accent header bar flush atop tilted QR card
  const qrHdrPoly = k.roundedPlan({ x: 0, y: bodyH, w: QR_W, d: QR_HDR, r: 1.0 }, 3);
  out.push(brand(S(G.prismOf(QF, qrHdrPoly, -QR_T - 0.1, 0.25, P), { tone: "hi" })));
  // Subtle micro-dot alignment accents on the indigo header bar
  out.push(
    D(
      [
        at(qrPoint(QF, 4.0, bodyH + QR_HDR / 2, 0.25)),
        at(qrPoint(QF, QR_W - 4.0, bodyH + QR_HDR / 2, 0.25)),
      ],
      { size: 0.45, tone: "hi" }
    )
  );

  // --- Middle of top deck: Concentric precision-perforated speaker grille ---
  const spkX = 24.8;
  const spkY = -3.0;
  // Outer pulsing electric sky-blue acoustic wave ring flush on top deck
  out.push(
    ringInk(
      a.amPulse(
        L(k.ring(spkX, spkY, 11.7, BOX_TOP + 0.08, P, 36), { tone: "mid" }),
        { min: 0.18, period: 2600, delay: 650 }
      )
    )
  );
  // Machined bevelled speaker housing ring
  out.push(S(k.cylinder(spkX, spkY, 10.6, BOX_TOP, 1.4, P, 36, 0.45), { tone: "mid" }));
  out.push(L(k.ring(spkX, spkY, 9.2, BOX_TOP + 1.4, P, 32), { tone: "lo" }));

  // Concentric precision perforation dot matrix (center + 3 rings = 37 holes)
  const grilleDots = [at([spkX, spkY, BOX_TOP + 1.4])];
  for (const [rad, count] of [[2.7, 6], [5.3, 12], [7.8, 18]]) {
    for (let i = 0; i < count; i++) {
      const ang = (i / count) * Math.PI * 2;
      grilleDots.push(
        at([spkX + Math.cos(ang) * rad, spkY + Math.sin(ang) * rad, BOX_TOP + 1.4])
      );
    }
  }
  out.push(D(grilleDots, { size: 0.56, tone: "hi" }));

  // Primary electric sky-blue (#2563EB) pulsing acoustic wave ring around grille rim
  out.push(
    ringInk(
      a.amPulse(
        L(k.ring(spkX, spkY, 9.9, BOX_TOP + 1.5, P, 36), { tone: "lit" }),
        { min: 0.35, period: 2600 }
      )
    )
  );

  // --- Front of top deck: Lifted rotary volume knob, replay key & blinking saffron LED ---
  const knobX = 15.2;
  const knobY = 11.6;
  const ledX = 32.0;
  const ledY = 12.2;
  const btnX = 24.4;
  const btnY = 12.4;

  // Printed index scale arc + rooted ticks strictly inside top deck groove (0 loose ends)
  const scaleR = 4.8;
  const arcFrom = -2.35;
  const arcSpan = 4.7;
  const arcPts = [];
  for (let i = 0; i <= 28; i++) {
    const t = arcFrom + (i / 28) * arcSpan;
    arcPts.push([knobX + Math.sin(t) * scaleR, knobY - Math.cos(t) * scaleR]);
  }
  const minorTicks = [];
  const majorTicks = [];
  for (let i = 0; i <= 8; i++) {
    const t = arcFrom + (i / 8) * arcSpan;
    const big = i % 4 === 0;
    const len = big ? 1.25 : 0.8;
    const p0 = [knobX + Math.sin(t) * scaleR, knobY - Math.cos(t) * scaleR];
    const p1 = [knobX + Math.sin(t) * (scaleR + len), knobY - Math.cos(t) * (scaleR + len)];
    (big ? majorTicks : minorTicks).push(k.lineOnTop(p0, p1, BOX_TOP, P));
  }
  out.push(L(k.onTop(arcPts, BOX_TOP, P), { tone: "faint" }));
  out.push(L(minorTicks.join(""), { tone: "lo" }), L(majorTicks.join(""), { tone: "mid" }));

  // Sort the three front controls strictly by depth
  const controls = [
    {
      key: [knobX, knobY],
      svg: (() => {
        const g = [];
        // Base skirt collar
        g.push(S(k.cylinder(knobX, knobY, 4.3, BOX_TOP, 1.0, P, 24, 0.3), { tone: "lo" }));
        // Clean exposed machined shaft lifting the cap slightly off the deck
        g.push(S(k.cylinder(knobX, knobY, 1.65, BOX_TOP + 1.0, 2.8, P, 18), { tone: "mid" }));
        // Soft shadow ring cast by lifted cap onto skirt
        g.push(halo({ x: knobX - 3.6, y: knobY - 3.6, w: 7.2, d: 7.2, r: 3.6 }, BOX_TOP + 1.0, 2.5));
        // Lifted royal-indigo (#4F46E5) knurled rotary cap
        const capZ = BOX_TOP + 3.2;
        const capH = 4.2;
        g.push(
          brand(
            [
              S(k.cylinder(knobX, knobY, 4.0, capZ, 0.85, P, 24, 0.25), { tone: "hi" }),
              S(k.cylinder(knobX, knobY, 3.65, capZ + 0.85, capH, P, 26, 0.45), {
                tone: "hi",
                lit: true,
                inner:
                  L(k.knurl(knobX, knobY, 3.65, capZ + 0.85, capZ + 0.85 + capH - 0.9, 26, P, 0.15), {
                    tone: "lo",
                  }) +
                  L(k.sideArc(knobX, knobY, 3.65, capZ + 0.85 + capH - 0.9, P, 24), {
                    tone: "faint",
                  }),
              }),
              L(k.ring(knobX, knobY, 2.4, capZ + 0.85 + capH, P, 22), { tone: "faint" }),
              L(
                k.lineOnTop(
                  [knobX, knobY],
                  [knobX + 1.7, knobY + 1.6],
                  capZ + 0.85 + capH,
                  P
                ),
                { tone: "hi" }
              ),
              D([at([knobX, knobY, capZ + 0.85 + capH])], { size: 0.48, tone: "hi" }),
            ].join("")
          )
        );
        return g.join("");
      })(),
    },
    {
      key: [btnX, btnY],
      svg: (() => {
        const bezel = { x: btnX - 2.4, y: btnY - 2.4, w: 4.8, d: 4.8, r: 1.0 };
        const cap = { x: btnX - 1.8, y: btnY - 1.8, w: 3.6, d: 3.6, r: 0.8 };
        return (
          S(k.slabOf(bezel, BOX_TOP, 0.6, P, 2), { tone: "lo", crease: "none" }) +
          S(k.slabOf(cap, BOX_TOP + 0.6, 1.3, P, 2, 0.25), { tone: "hi" }) +
          D([at([btnX, btnY, BOX_TOP + 1.9])], { size: 0.45, tone: "mid" })
        );
      })(),
    },
    {
      key: [ledX, ledY],
      svg: (() => {
        const g = [];
        // Static machined collar + warm saffron lens dome
        g.push(S(k.cylinder(ledX, ledY, 2.2, BOX_TOP, 0.85, P, 18, 0.2), { tone: "lo" }));
        g.push(
          saffron(
            S(k.cylinder(ledX, ledY, 1.45, BOX_TOP + 0.85, 0.95, P, 16, 0.25), {
              tone: "hi",
              crease: "none",
            })
          )
        );
        // Blinking live saffron ink beacon (ring + saturated core dot)
        g.push(
          saffronInk(
            a.amBlink(
              L(k.ring(ledX, ledY, 2.7, BOX_TOP + 0.1, P, 20), { tone: "lit" }) +
                D([at([ledX, ledY, BOX_TOP + 1.8])], { size: 1.05, tone: "lit" }),
              { period: 2800, min: 0.15 }
            )
          )
        );
        return g.join("");
      })(),
    },
  ];
  for (const ctrl of byDepth(controls, (c) => c.key)) out.push(ctrl.svg);

  return out.join("");
}

// ---------- 4. Counter Craft Vignette: Receipt Slip Curl + Brass Rupee Coins ----------
function buildCounterVignette() {
  const out = [];

  // Two-piece printed thermal receipt slip with gentle front curl + brass coin stack & coin
  const items = [
    {
      key: [13.5, 31.5],
      svg: (() => {
        const g = [];
        const basePaper = { x: 6.5, y: 24.5, w: 14.2, d: 9.8, r: 0.4 };
        g.push(halo(k.insetPlan(basePaper, -0.4), 0, 2.2));
        g.push(S(k.slabOf(basePaper, 0, 0.65, P, 2), { tone: "hi", crease: "none" }));
        // Royal-indigo receipt header rule + 2 itemized transaction lines
        g.push(
          brand(
            L(
              k.lineOnTop([basePaper.x + 2.2, basePaper.y + 2.2], [basePaper.x + 11.8, basePaper.y + 2.2], 0.65, P),
              { tone: "mid", free: true }
            )
          )
        );
        g.push(
          L(
            [
              k.lineOnTop([basePaper.x + 2.2, basePaper.y + 4.8], [basePaper.x + 10.6, basePaper.y + 4.8], 0.65, P),
              k.lineOnTop([basePaper.x + 2.2, basePaper.y + 7.2], [basePaper.x + 8.4, basePaper.y + 7.2], 0.65, P),
            ].join(""),
            { tone: "lo", free: true }
          )
        );
        // Gently curled front lip tilted 16° upward via prismOf, meeting basePaper flush at y = 34.3
        const curlAng = 18 * DEG;
        const cc = Math.cos(curlAng);
        const sc = Math.sin(curlAng);
        const CF = G.frameOf([basePaper.x, basePaper.y + basePaper.d, 0], [0, -sc, cc], [1, 0, 0], [0, cc, sc]);
        const curlPoly = k.roundedPlan({ x: 0, y: 0, w: basePaper.w, d: 4.2, r: 0.3 }, 2);
        g.push(S(G.prismOf(CF, curlPoly, 0, 0.65, P), { tone: "hi", crease: "none" }));
        return g.join("");
      })(),
    },
    {
      key: [28.0, 29.0],
      svg: (() => {
        // Stack of 3 milled brass rupee coins with royal-indigo center mint dot
        const cx = 28.0;
        const cy = 29.0;
        const r = 4.2;
        const h = 3.3;
        const seams = [1.1, 2.2].map((z) => k.sideArc(cx, cy, r, z, P, 22)).join("");
        return (
          halo({ x: cx - r, y: cy - r, w: r * 2, d: r * 2, r }, 0, 2.5) +
          brass(
            S(k.cylinder(cx, cy, r, 0, h, P, 28, 0.3), {
              tone: "hi",
              crease: "lo",
              inner: L(seams, { tone: "lo" }),
            })
          ) +
          brass(L(k.ring(cx, cy, r - 1.1, h, P, 22), { tone: "mid" })) +
          brand(D([at([cx, cy, h])], { size: 0.72, tone: "hi" }))
        );
      })(),
    },
    {
      key: [35.4, 33.4],
      svg: (() => {
        // Single offset brass rupee coin resting cleanly clear of tray corner screw
        const cx = 35.4;
        const cy = 33.4;
        const r = 3.8;
        const h = 1.15;
        return (
          brass(S(k.cylinder(cx, cy, r, 0, h, P, 26, 0.25), { tone: "hi", crease: "lo" })) +
          brass(L(k.ring(cx, cy, r - 1.0, h, P, 20), { tone: "mid" })) +
          brass(D([at([cx, cy, h])], { size: 0.52, tone: "hi" }))
        );
      })(),
    },
  ];

  for (const item of byDepth(items, (it) => it.key)) out.push(item.svg);
  return out.join("");
}

// ---------- lossless path minifier (from anatomy-asset feature-spots) ----------
const num = (t) => {
  const v = (t / 10).toString();
  return v.replace(/^(-?)0\./, "$1.");
};
function minifyD(d) {
  if (!/^[MLZ0-9 .\-]+$/.test(d)) return d;
  const tokens = d.match(/[MLZ]|-?\d*\.?\d+/g);
  let out = "";
  let cx = 0, cy = 0, sx = 0, sy = 0, first = true, prev = "";
  for (let i = 0; i < tokens.length; ) {
    const c = tokens[i++];
    if (c === "Z") { out += "z"; cx = sx; cy = sy; prev = "z"; continue; }
    const x = Math.round(parseFloat(tokens[i++]) * 10);
    const y = Math.round(parseFloat(tokens[i++]) * 10);
    const dx = first ? x : x - cx;
    const dy = first ? y : y - cy;
    const cmd = c === "M" ? (first ? "M" : "m") : "l";
    const pair = num(dx) + (dy < 0 ? "" : " ") + num(dy);
    out += (cmd === prev && cmd === "l" ? (dx < 0 ? "" : " ") : cmd) + pair;
    prev = cmd;
    first = false;
    cx = x; cy = y;
    if (c === "M") { sx = x; sy = y; }
  }
  return out;
}
const minify = (svg) => svg.replace(/ d="([^"]*)"/g, (_, d) => ` d="${minifyD(d)}"`);

// ---------- ink-harmonized crisp pearl-light overrides via OKLCH tokens ----------
// Derived from groundTokens(PAPER, { theme: "light", tint: 0.72 }) and #13121E hue
// so four-tone architectural faces stay crisp and never muddy on white/frosted-glass cards.
function buildHarmonyCss(scope) {
  const [, , inkHue] = a.hexToOklch(INK);
  const base = a.groundTokens(PAPER, { theme: "light", tint: 0.72 });
  const tone = (L, C) => a.oklchToHex([L, C, inkHue]);
  const tokens = {
    paper: base.paper,
    face: "#ffffff",
    top: "#ffffff",
    "shade-0": tone(0.875, 0.022),
    "shade-1": tone(0.912, 0.017),
    "shade-2": tone(0.946, 0.013),
    "shade-3": tone(0.972, 0.008),
    "lit-top": "#ffffff",
    "lit-shade": tone(0.935, 0.014),
    hi: INK,
    mid: tone(0.49, 0.036),
    lo: tone(0.68, 0.030),
    faint: tone(0.835, 0.022),
    lit: INK,
    dot: tone(0.26, 0.034),
    halo: tone(0.56, 0.048),
  };
  const decl = Object.entries(tokens)
    .map(([kName, val]) => `--anatomy-${kName}:${val}`)
    .join(";");
  return `${scope}.iso{${decl};--anatomy-halo-opacity:.22}`;
}

// ---------- fit & assemble ----------
function points() {
  const QF = qrFrame();
  return [
    ...k.boxCorners(k.insetPlan(TRAY, -3.2), FOOT_Z, 0),
    ...k.boxCorners(LEDGER, 0, 14),
    ...k.boxCorners(BOX, 0, BOX_TOP + 10),
    qrPoint(QF, 0, QR_H, -QR_T),
    qrPoint(QF, QR_W, QR_H, -QR_T),
    qrPoint(QF, 0, QR_H, 0.25),
    qrPoint(QF, QR_W, QR_H, 0.25),
  ];
}

P = k.fitProjection(points(), W, H, { pad: PAD, azimuth: AZIMUTH, elevation: ELEVATION });

// Strict painter's order (far-to-near, bottom-to-top):
// 1. Counter Tray -> 2. Khata Ledger (left, x < 0) -> 3. Soundbox (right, x > 0, y <= 20) -> 4. Front Receipt & Coins (y >= 24.5)
const body = minify(
  buildTray() + buildKhataLedger() + buildSoundbox() + buildCounterVignette()
);

const ID = "kirana-soundbox";
const svg = a.assetSvg({
  width: W,
  height: H,
  label:
    "An isometric light pearl-porcelain Kirana Voice Counter Terminal: a stitched Indian Bahi-Khata ledger with brass clasp and warm-saffron bookmark beside an upright bevelled Kirana Voice Soundbox featuring an angled royal-indigo UPI QR standee, concentric speaker grille with pulsing sky-blue acoustic wave rings, lifted knurled royal-indigo rotary volume knob, blinking warm-saffron status LED, curled receipt slip, and stacked brass coins.",
  body,
  paper: PAPER,
  theme: "light",
  tint: 0.72,
  accents: {
    brand: BRAND,
    ring: { hex: RING, mode: "ink" },
    saffron: SAFFRON,
    saffronink: { hex: SAFFRON, mode: "ink" },
    brass: BRASS,
    rubber: SLATE,
  },
  css: buildHarmonyCss(`#${ID}`),
  weight: 0.55,
  id: ID,
});

const outPath = join(OUT_DIR, "kirana-soundbox.svg");
writeFileSync(outPath, svg);
console.log(
  `wrote ${outPath} (${(svg.length / 1024).toFixed(1)} KB, ${solidCount} solids)`
);
