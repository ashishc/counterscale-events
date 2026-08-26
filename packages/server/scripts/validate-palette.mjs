/**
 * Data-visualisation palette validator.
 *
 * app/lib/theme.ts has long referred to "the validator documented in that file",
 * which did not exist in the repo -- so the palette could not be re-checked and was
 * effectively frozen. This is that tool.
 *
 * It answers the questions that decide whether a set of series colours is usable:
 *
 *   1. CONTRAST VS SURFACE. A mark must be distinguishable from the background it
 *      is drawn on. Thin strokes and small marks need >= 3:1 (WCAG 1.4.11
 *      non-text contrast); anything less disappears on a glance.
 *   2. SEPARATION IN NORMAL VISION. Adjacent series must not read as the same
 *      colour. Measured as CIEDE2000 between every pair.
 *   3. SEPARATION UNDER COLOUR-VISION DEFICIENCY. ~8% of men are red-green
 *      deficient. Each pair is re-measured after simulating protanopia,
 *      deuteranopia and tritanopia; a palette that only separates for
 *      normal vision is not a palette, it is a guess.
 *
 * Usage:
 *   node scripts/validate-palette.mjs --surface "#0e1116" "#818cf8" "#34d399" "#fbbf24"
 *   node scripts/validate-palette.mjs --surface "#ffffff" --min-contrast 3 <hexes...>
 */

// ---------------------------------------------------------------- colour space

function hexToRgb(hex) {
    const h = hex.replace("#", "");
    return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
}

/** sRGB 0-255 -> linear 0-1 */
function linearize(c) {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

function relativeLuminance(hex) {
    const [r, g, b] = hexToRgb(hex).map(linearize);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio between two colours. */
function contrastRatio(a, b) {
    const la = relativeLuminance(a);
    const lb = relativeLuminance(b);
    const [hi, lo] = la > lb ? [la, lb] : [lb, la];
    return (hi + 0.05) / (lo + 0.05);
}

function rgbToXyz([r, g, b]) {
    const [rl, gl, bl] = [r, g, b].map(linearize);
    return [
        rl * 0.4124564 + gl * 0.3575761 + bl * 0.1804375,
        rl * 0.2126729 + gl * 0.7151522 + bl * 0.072175,
        rl * 0.0193339 + gl * 0.119192 + bl * 0.9503041,
    ];
}

function xyzToLab([x, y, z]) {
    // D65 reference white
    const ref = [0.95047, 1.0, 1.08883];
    const f = ([v, i]) => {
        const t = v / ref[i];
        return t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116;
    };
    const [fx, fy, fz] = [
        [x, 0],
        [y, 1],
        [z, 2],
    ].map(f);
    return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

const labOf = (hex) => xyzToLab(rgbToXyz(hexToRgb(hex)));

/** CIEDE2000 perceptual difference. Below ~10 reads as "the same colour". */
function deltaE2000(hexA, hexB) {
    const [L1, a1, b1] = labOf(hexA);
    const [L2, a2, b2] = labOf(hexB);

    const C1 = Math.hypot(a1, b1);
    const C2 = Math.hypot(a2, b2);
    const Cb = (C1 + C2) / 2;

    const G =
        0.5 * (1 - Math.sqrt(Math.pow(Cb, 7) / (Math.pow(Cb, 7) + 25 ** 7)));
    const ap1 = a1 * (1 + G);
    const ap2 = a2 * (1 + G);

    const Cp1 = Math.hypot(ap1, b1);
    const Cp2 = Math.hypot(ap2, b2);

    const deg = (rad) => ((rad * 180) / Math.PI + 360) % 360;
    const hp1 = Cp1 === 0 ? 0 : deg(Math.atan2(b1, ap1));
    const hp2 = Cp2 === 0 ? 0 : deg(Math.atan2(b2, ap2));

    const dL = L2 - L1;
    const dC = Cp2 - Cp1;

    let dh;
    if (Cp1 * Cp2 === 0) dh = 0;
    else if (Math.abs(hp2 - hp1) <= 180) dh = hp2 - hp1;
    else dh = hp2 - hp1 > 180 ? hp2 - hp1 - 360 : hp2 - hp1 + 360;
    const dH = 2 * Math.sqrt(Cp1 * Cp2) * Math.sin((dh * Math.PI) / 360);

    const Lb = (L1 + L2) / 2;
    const Cpb = (Cp1 + Cp2) / 2;

    let hpb;
    if (Cp1 * Cp2 === 0) hpb = hp1 + hp2;
    else if (Math.abs(hp1 - hp2) <= 180) hpb = (hp1 + hp2) / 2;
    else hpb = hp1 + hp2 < 360 ? (hp1 + hp2 + 360) / 2 : (hp1 + hp2 - 360) / 2;

    const T =
        1 -
        0.17 * Math.cos(((hpb - 30) * Math.PI) / 180) +
        0.24 * Math.cos((2 * hpb * Math.PI) / 180) +
        0.32 * Math.cos(((3 * hpb + 6) * Math.PI) / 180) -
        0.2 * Math.cos(((4 * hpb - 63) * Math.PI) / 180);

    const SL = 1 + (0.015 * (Lb - 50) ** 2) / Math.sqrt(20 + (Lb - 50) ** 2);
    const SC = 1 + 0.045 * Cpb;
    const SH = 1 + 0.015 * Cpb * T;
    const RT =
        -2 *
        Math.sqrt(Math.pow(Cpb, 7) / (Math.pow(Cpb, 7) + 25 ** 7)) *
        Math.sin((60 * Math.exp(-(((hpb - 275) / 25) ** 2)) * Math.PI) / 180);

    return Math.sqrt(
        (dL / SL) ** 2 +
            (dC / SC) ** 2 +
            (dH / SH) ** 2 +
            RT * (dC / SC) * (dH / SH),
    );
}

// ------------------------------------------------- colour-vision deficiency

/**
 * Brettel/Viénot-style dichromacy simulation in linear RGB.
 *
 * These are the widely used LMS-projection matrices. They are approximations --
 * real dichromacy varies per person -- so treat the numbers as a screening test,
 * not a proof.
 */
const CVD_MATRICES = {
    protanopia: [
        [0.1705, 0.8295, 0],
        [0.1705, 0.8295, 0],
        [-0.0045, 0.0045, 1],
    ],
    deuteranopia: [
        [0.6099, 0.3901, 0],
        [0.6099, 0.3901, 0],
        [0.3018, -0.3018, 1],
    ],
    tritanopia: [
        [1, 0.1273, -0.1273],
        [0, 0.8739, 0.1261],
        [0, 0.8739, 0.1261],
    ],
};

function delinearize(v) {
    const c = Math.max(0, Math.min(1, v));
    return Math.round(
        255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055),
    );
}

function simulateCvd(hex, kind) {
    const m = CVD_MATRICES[kind];
    const [r, g, b] = hexToRgb(hex).map(linearize);
    const out = m.map(([mr, mg, mb]) => mr * r + mg * g + mb * b);
    return (
        "#" +
        out
            .map((v) => delinearize(v).toString(16).padStart(2, "0"))
            .join("")
    );
}

// -------------------------------------------------------------------- report

const argv = process.argv.slice(2);
function flag(name, fallback) {
    const i = argv.indexOf(`--${name}`);
    if (i === -1) return fallback;
    const v = argv[i + 1];
    argv.splice(i, 2);
    return v;
}

const surface = flag("surface", "#ffffff");
const minContrast = Number(flag("min-contrast", "3"));
const minDeltaE = Number(flag("min-delta-e", "10"));
const minCvdDeltaE = Number(flag("min-cvd-delta-e", "8"));

const colors = argv.filter((a) => /^#?[0-9a-fA-F]{6}$/.test(a)).map((c) =>
    c.startsWith("#") ? c.toLowerCase() : `#${c.toLowerCase()}`,
);

if (colors.length === 0) {
    console.error(
        "usage: node scripts/validate-palette.mjs --surface <hex> <hex> <hex> ...",
    );
    process.exit(2);
}

let failures = 0;
const fail = (msg) => {
    failures++;
    console.log(`  FAIL  ${msg}`);
};
const pass = (msg) => console.log(`  ok    ${msg}`);

console.log(`\nsurface ${surface}   colours ${colors.join(" ")}\n`);

console.log(`contrast vs surface (need >= ${minContrast}:1)`);
for (const c of colors) {
    const ratio = contrastRatio(c, surface);
    const line = `${c}  ${ratio.toFixed(2)}:1`;
    if (ratio >= minContrast) pass(line);
    else fail(`${line}  -- invisible on this surface`);
}

console.log(`\nseparation, normal vision (need dE >= ${minDeltaE})`);
for (let i = 0; i < colors.length; i++) {
    for (let j = i + 1; j < colors.length; j++) {
        const d = deltaE2000(colors[i], colors[j]);
        const line = `${colors[i]} vs ${colors[j]}  dE ${d.toFixed(1)}`;
        if (d >= minDeltaE) pass(line);
        else fail(`${line}  -- reads as one colour`);
    }
}

for (const kind of Object.keys(CVD_MATRICES)) {
    console.log(`\nseparation, ${kind} (need dE >= ${minCvdDeltaE})`);
    let worst = Infinity;
    for (let i = 0; i < colors.length; i++) {
        for (let j = i + 1; j < colors.length; j++) {
            const a = simulateCvd(colors[i], kind);
            const b = simulateCvd(colors[j], kind);
            const d = deltaE2000(a, b);
            worst = Math.min(worst, d);
            const line = `${colors[i]} vs ${colors[j]}  dE ${d.toFixed(1)}`;
            if (d >= minCvdDeltaE) pass(line);
            else fail(`${line}  -- indistinguishable under ${kind}`);
        }
    }
    if (colors.length > 1) console.log(`  worst pair: dE ${worst.toFixed(1)}`);
}

console.log(
    failures === 0
        ? "\nPASS -- palette is safe to adopt\n"
        : `\n${failures} check(s) FAILED -- do not adopt\n`,
);
process.exit(failures === 0 ? 0 : 1);
