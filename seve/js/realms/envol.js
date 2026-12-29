// Sève — L'Envol : tu t'endors, et tu voles. Le monde n'existe que dans une carte de hauteurs (rendu « Voxel Space »,
// Comanche, 1992), mais il rêve, à l'heure bleue : le soleil ne fait que frôler l'horizon, et le monde glisse entre
// un crépuscule violet et une aube de pêche. Des îles flottent avec leurs cascades, des baleines nagent dans le ciel,
// une volée de grues passe (ou vient voler à ton côté), des étourneaux dansent en nuage, des lanternes montent vers toi,
// une planète à anneaux veille, et tout en haut, le ciel devient le miroir de la terre. On peut frôler l'eau — jamais
// y sombrer.
//
// La matière du rêve : chaque case de la carte a une matière (sable mouillé, prés de lavande, forêts, roche litée,
// neige), une lumière rasante qui sculpte le relief et jette ses ombres longues, une occlusion qui creuse les vallons.
// De près, tout est filtré et grenu ; au loin, la carte est pré-moyennée (plus de fourmillement). L'eau reflète le ciel
// (miroir au loin, transparente sous toi), avec le chemin d'or du soleil et l'écume des rivages ; la brume dort dans les
// creux, et les lointains prennent exactement la couleur du ciel derrière eux. Tout est calculé : pas une image.
import { TAU, clamp, lerp, smoothstep, angleDiff, glow, drawGlow, rgba, mixRgb, makeCanvas, rng, hslToRgb, proseFont, wrapText } from '../engine.js';

export const mood = {
  root: 146.83, scale: 'lydian', wave: 'sine', chord: [0, 7, 11, 16], pad: 0.045, cutoff: 1500, lfo: 0.03,
  noise: { type: 'bandpass', freq: 520, q: 0.5, gain: 0.014, gust: 0.7, gustRate: 0.08 },
  motif: { every: [2.5, 5.5], type: 'glass', vel: 0.028, oct: 1 }, // une boîte à musique, de loin en loin
};

const MAP = 512, MASK = 511;
const WATER = 0.34;
const HS = 92; // hauteur des terres, dans l'unité de la carte
const WL = WATER * HS; // le niveau de la mer
const DAY = 180;
// le soleil couchant est à l'azimut 2,2 : dans la carte, il est dans la direction (SUN_X, SUN_Y), et sa lumière
// rasante (pente TAN_S) sculpte le relief et jette les ombres
const SUN_AZ = 2.2, SUN_X = -Math.sin(SUN_AZ), SUN_Y = -Math.cos(SUN_AZ), TAN_S = 0.2;
const LV = 4; // niveaux de détail : 512, 256, 128, 64
const OFF = 4096; // les coordonnées restent positives : `| 0` arrondit alors vers le bas
// le panorama du ciel : l'azimut en largeur, la tangente de l'élévation en hauteur (de PV1 en haut à PV0 sous l'horizon)
const PW = 512, PH = 256, PV0 = -0.4, PV1 = 2.0;
// le grain de matière, sous l'aile : rien sur l'eau, un peu sur le sable et la neige, beaucoup sur la roche et les bois
const GRAIN = [0, 0.1, 0.13, 0.22, 0.26, 0.06];
let world = null; // la carte survit aux allers-retours
let art = null; // le ciel peint, les nuages et la planète aussi

// Bruit de Perlin périodique : la carte se raccorde à elle-même, le monde est un tore
function periodicNoise(seed) {
  const R = rng(seed);
  const perm = new Uint8Array(512);
  for (let i = 0; i < 256; i++) perm[i] = i;
  for (let i = 255; i > 0; i--) { const j = Math.floor(R() * (i + 1)); const t = perm[i]; perm[i] = perm[j]; perm[j] = t; }
  for (let i = 0; i < 256; i++) perm[256 + i] = perm[i];
  const gx = new Float32Array(256), gy = new Float32Array(256);
  for (let i = 0; i < 256; i++) { const a = R() * TAU; gx[i] = Math.cos(a); gy[i] = Math.sin(a); }
  return (x, y, period) => {
    const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
    const X0 = ((x0 % period) + period) % period, Y0 = ((y0 % period) + period) % period;
    const X1 = (X0 + 1) % period, Y1 = (Y0 + 1) % period;
    const h00 = perm[perm[X0 & 255] + (Y0 & 255)], h10 = perm[perm[X1 & 255] + (Y0 & 255)];
    const h01 = perm[perm[X0 & 255] + (Y1 & 255)], h11 = perm[perm[X1 & 255] + (Y1 & 255)];
    const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10), v = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
    const d00 = gx[h00] * fx + gy[h00] * fy, d10 = gx[h10] * (fx - 1) + gy[h10] * fy;
    const d01 = gx[h01] * fx + gy[h01] * (fy - 1), d11 = gx[h11] * (fx - 1) + gy[h11] * (fy - 1);
    const a = d00 + (d10 - d00) * u, b = d01 + (d11 - d01) * u;
    return (a + (b - a) * v) * 1.45;
  };
}
// des octaves de bruit, périodiques en x (et en y, sur la même période)
function fbmP(n, x, y, per, oct) {
  let v = 0, a = 0.5, f = 1;
  for (let o = 0; o < oct; o++) { v += n(x * f, y * f, per * f) * a; a *= 0.5; f *= 2; }
  return v;
}
// une texture de bruit carrée qui se raccorde à elle-même (B mailles de base sur S texels)
function noiseTex(n, S, B, oct, o0) {
  const T = new Float32Array(S * S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) T[y * S + x] = fbmP(n, (x / S) * B + o0, (y / S) * B + o0, B, oct);
  return T;
}
// lecture bilinéaire, en boucle
function texAt(T, S, x, y) {
  const m = S - 1, xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
  const x0 = xi & m, x1 = (xi + 1) & m, y0 = (yi & m) * S, y1 = ((yi + 1) & m) * S;
  const a = T[y0 + x0], b = T[y0 + x1], c = T[y1 + x0], d = T[y1 + x1];
  return (a + (b - a) * fx) * (1 - fy) + (c + (d - c) * fx) * fy;
}
// flou en boîte, sur le tore (deux passes glissantes)
function blurP(src, r) {
  const k = 1 / (2 * r + 1), tmp = new Float32Array(MAP * MAP), out = new Float32Array(MAP * MAP);
  for (let y = 0; y < MAP; y++) {
    const row = y << 9;
    let s = 0;
    for (let d = -r; d <= r; d++) s += src[row + (d & MASK)];
    for (let x = 0; x < MAP; x++) { tmp[row + x] = s * k; s += src[row + ((x + r + 1) & MASK)] - src[row + ((x - r) & MASK)]; }
  }
  for (let x = 0; x < MAP; x++) {
    let s = 0;
    for (let d = -r; d <= r; d++) s += tmp[((d & MASK) << 9) + x];
    for (let y = 0; y < MAP; y++) { out[(y << 9) + x] = s * k; s += tmp[(((y + r + 1) & MASK) << 9) + x] - tmp[(((y - r) & MASK) << 9) + x]; }
  }
  return out;
}
// un niveau de détail plus bas : la moyenne de quatre cases
function down(src, S, C) {
  const s = S >> 1, out = new src.constructor(s * s * C);
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) for (let c = 0; c < C; c++) {
    const a = (2 * y * S + 2 * x) * C + c, b = a + S * C;
    out[(y * s + x) * C + c] = (src[a] + src[a + C] + src[b] + src[b + C]) * 0.25;
  }
  return out;
}

function buildWorld(seed) {
  const n = periodicNoise(seed);
  const R = rng(seed + 1), R2 = rng(seed + 2);
  const N = MAP * MAP;
  const hgt = new Float32Array(N);
  let lo = 1e9, hi = -1e9;
  for (let y = 0; y < MAP; y++) for (let x = 0; x < MAP; x++) {
    const u = x / MAP, v = y / MAP;
    let cont = 0, amp = 1, sum = 0;
    for (let o = 0; o < 4; o++) { const c = 3 << o; cont += n(u * c, v * c, c) * amp; sum += amp; amp *= 0.5; }
    cont /= sum;
    // crêtes : du bruit plié, chaque octave modulée par la précédente
    let ridge = 0, prev = 1;
    amp = 0.5;
    for (let o = 0; o < 6; o++) { const c = 6 << o; let r = 1 - Math.abs(n(u * c + 17, v * c + 31, c)); r *= r; r *= prev; prev = r; ridge += r * amp; amp *= 0.5; }
    const h = 0.38 + cont * 0.42 + ridge * 0.6 * smoothstep(-0.25, 0.35, cont);
    hgt[y * MAP + x] = h;
    if (h < lo) lo = h;
    if (h > hi) hi = h;
  }
  for (let i = 0; i < N; i++) hgt[i] = (hgt[i] - lo) / (hi - lo);
  const at = (x, y) => hgt[((y & MASK) << 9) | (x & MASK)];
  // les textures de la matière : de grandes plaques (TA), du détail (TB), et le grain fin sous l'aile (DT)
  const TA = noiseTex(n, 128, 8, 5, 11), TB = noiseTex(n, 128, 16, 4, 23);
  const DT = new Uint8Array(256 * 256);
  { const T = noiseTex(n, 256, 32, 3, 37); for (let i = 0; i < T.length; i++) DT[i] = clamp(128 + T[i] * 320, 0, 255); }
  const H0 = new Float32Array(N), alb = new Uint8Array(N * 3), mat = new Uint8Array(N), wm = new Uint8Array(N), shore = new Uint8Array(N);
  const dif = new Float32Array(N), nz = new Float32Array(N);
  const LN = Math.sqrt(1 + TAN_S * TAN_S);
  for (let y = 0; y < MAP; y++) for (let x = 0; x < MAP; x++) {
    const i = y * MAP + x, h = hgt[i];
    const dx = at(x + 1, y) - at(x - 1, y), dy = at(x, y + 1) - at(x, y - 1);
    const slope = Math.hypot(dx, dy) * 60;
    // on tire le hasard comme l'ancienne carte : les îles, le phare et les baleines restent où tu les connais
    R(); if (h > WATER + 0.03 && h < 0.52 && slope < 1.4 && R() < 0.07) R();
    const pa = texAt(TA, 128, x / 4, y / 4), pb = texAt(TA, 128, x / 4 + 64, y / 4 + 64), pc = texAt(TB, 128, x / 2, y / 2);
    // (sans allouer : r, g, b) — la matière de chaque case
    let m, r, g, b;
    if (h < WATER) {
      // l'eau : claire sur les hauts-fonds, d'encre au large
      const k = Math.min(1, Math.pow(((WATER - h) / WATER) * 3.4, 0.7));
      m = 0; r = 60 - 48 * k; g = 86 - 68 * k; b = 128 - 76 * k;
      shore[i] = Math.round(255 * (1 - smoothstep(0, 0.05, WATER - h)));
    } else {
      // la terre : des matières qui se fondent l'une dans l'autre (pas de seuils durs, qui feraient des stries)
      const e = h - WATER;
      // les prés : lavande et sauge, et des champs de fleurs qui teintent la colline
      const t2 = smoothstep(-0.15, 0.25, pb), fl = smoothstep(0.16, 0.42, pa * 0.7 + pc * 0.6) * 0.4, pink = pc > 0.03;
      r = 118 - 24 * t2; g = 108 - 2 * t2; b = 152 - 14 * t2; // (la sauge reste grise : verte, elle faisait des taches menthe)
      if (fl > 0) { r += ((pink ? 180 : 186) - r) * fl; g += ((pink ? 108 : 146) - g) * fl; b += ((pink ? 150 : 108) - b) * fl; }
      // les forêts : des houppiers sombres, bleu nuit et prune, en touffes
      const wF = Math.max(smoothstep(0.46, 0.53, h + pb * 0.07), smoothstep(0.18, 0.34, pb) * smoothstep(0.37, 0.43, h));
      if (wF > 0) {
        const f2 = clamp(0.5 + pa * 1.4, 0, 1), k = 0.8 + 0.4 * clamp(0.5 + pc, 0, 1);
        r += ((36 + 28 * f2) * k - r) * wF; g += ((50 - 2 * f2) * k - g) * wF; b += ((82 + 8 * f2) * k - b) * wF;
      }
      // la roche, litée : des strates de grès rose et de schiste violet, ondulées par le bruit
      const wR = Math.max(smoothstep(1.7, 2.7, slope + pc * 0.6), smoothstep(0.62, 0.7, h + pa * 0.05));
      if (wR > 0) {
        const s2 = 0.5 + 0.5 * Math.sin(h * 40 + pa * 6 + pc * 1.6) * (1 - smoothstep(2.2, 4.2, slope) * 0.7), k = 0.9 + 0.16 * pc;
        r += ((152 - 58 * s2) * k - r) * wR; g += ((116 - 26 * s2) * k - g) * wR; b += ((136 - 4 * s2) * k - b) * wR;
      }
      // la neige des sommets, et sur les replats de la haute roche
      const wS = smoothstep(0.72, 0.8, h + pa * 0.06 + pc * 0.03) * (1 - smoothstep(2.8, 4, slope)) * 0.92;
      if (wS > 0) { const k = 0.92 + 0.1 * pc; r += (212 * k - r) * wS; g += (206 * k - g) * wS; b += (230 * k - b) * wS; }
      // le sable, mouillé au bord de l'eau
      const wA = (1 - smoothstep(0.008, 0.026, e + pc * 0.008)) * (1 - smoothstep(1.1, 2, slope)) * 0.85;
      if (wA > 0) { const k = smoothstep(0, 0.014, e); r += (84 + 76 * k - r) * wA; g += (70 + 62 * k - g) * wA; b += (104 + 38 * k - b) * wA; }
      m = wS > 0.5 ? 5 : wR > 0.5 ? 4 : wA > 0.5 ? 1 : wF > 0.5 ? 3 : 2;
    }
    const o = i * 3;
    alb[o] = r; alb[o + 1] = g; alb[o + 2] = b;
    mat[i] = m;
    // la lisière de l'eau en dégradé (et non en tout-ou-rien) : les rivages se dessinent sans marches
    wm[i] = Math.round(255 * clamp(0.5 + (WATER - h) * 60, 0, 1));
    H0[i] = (h < WATER ? WATER : h) * HS; // la surface de l'eau est plate
    // la lumière rasante, enveloppée (même les pentes de dos gardent un peu de jour)
    const gx = dx * HS * 0.5, gy = dy * HS * 0.5, len = Math.sqrt(gx * gx + gy * gy + 1);
    nz[i] = 1 / len;
    const ndl = (-gx * SUN_X - gy * SUN_Y + TAN_S) / (len * LN);
    dif[i] = h < WATER ? 1 : clamp((ndl + 0.2) / 1.2, 0, 1);
  }
  // les ombres longues : depuis chaque case, on marche vers le soleil en cherchant le relief qui le cache (à mi-résolution)
  const VS = 256, vis = new Float32Array(VS * VS);
  for (let Y = 0; Y < VS; Y++) for (let X = 0; X < VS; X++) {
    const x0 = X * 2 + OFF, y0 = Y * 2 + OFF, h0 = H0[(Y * 2) * MAP + X * 2] + 0.3;
    let maxA = -9, d = 1.5;
    while (d < 240) {
      const a = (H0[((((y0 + SUN_Y * d) | 0) & MASK) << 9) | (((x0 + SUN_X * d) | 0) & MASK)] - h0) / d;
      if (a > maxA) { maxA = a; if (a > TAN_S + 0.06) break; }
      d += 1 + d * 0.07;
    }
    vis[Y * VS + X] = smoothstep(TAN_S + 0.06, TAN_S - 0.05, maxA);
  }
  // l'occlusion : les creux reçoivent moins de ciel que les crêtes
  const b3 = blurP(hgt, 3), b12 = blurP(hgt, 12);
  const sun = new Uint8Array(N), amb = new Uint8Array(N);
  for (let y = 0; y < MAP; y++) for (let x = 0; x < MAP; x++) {
    const i = y * MAP + x, h = hgt[i];
    sun[i] = Math.round(255 * dif[i] * texAt(vis, VS, x / 2, y / 2));
    const a = h < WATER ? 1.25 : clamp(0.82 + (h - b3[i]) * 10 + (h - b12[i]) * 3.2, 0.32, 1.22) * (0.58 + 0.42 * nz[i]);
    amb[i] = Math.round(clamp(a, 0, 1.27) * 200);
  }
  // des villages : quelques fenêtres allumées, comme des lucioles posées sur les prés
  const lights = [];
  const add = (lx, ly, c) => {
    const ix = lx & MASK, iy = ly & MASK;
    if (hgt[iy * MAP + ix] < WATER + 0.01) return;
    lights.push({ x: ix + 0.5, y: iy + 0.5, h: H0[iy * MAP + ix] + 0.7, c, ph: R2() * TAU, sp: 0.5 + R2() * 2.4 });
  };
  for (let v = 0; v < 60; v++) {
    for (let tries = 0; tries < 60; tries++) {
      const x = (R() * MAP) | 0, y = (R() * MAP) | 0, h = hgt[y * MAP + x];
      if (h < WATER + 0.04 || h > 0.55) continue;
      for (let k = 0; k < 6; k++) { const oy = (R() * 6) | 0, ox = (R() * 6) | 0, c = (R() * 4) | 0; add(x + ox, y + oy, c); }
      const extra = 2 + ((R2() * 4) | 0);
      for (let k = 0; k < extra; k++) add(x - 4 + ((R2() * 14) | 0), y - 4 + ((R2() * 14) | 0), (R2() * 4) | 0);
      break;
    }
  }
  // le phare : l'Arbre-Monde, sur un plateau
  let bx = 120, by = 380, best = 1e9;
  for (let tries = 0; tries < 4000; tries++) {
    const x = (R() * MAP) | 0, y = (R() * MAP) | 0, h = hgt[y * MAP + x];
    const score = Math.abs(h - 0.5) + Math.hypot(x - 120, y - 380) / 900;
    if (h > WATER + 0.05 && score < best) { best = score; bx = x; by = y; }
  }
  // les îles qui flottent, et les deux baleines du ciel
  const islands = Array.from({ length: 8 }, (_, k) => ({ x: R() * MAP, y: R() * MAP, h: 150 + R() * 42, r: 13 + R() * 9, kind: k % 4, ph: R() * TAU, vis: 1 }));
  const whales = Array.from({ length: 2 }, (_, k) => ({ cx: R() * MAP, cy: R() * MAP, rad: 70 + R() * 60, w: (0.035 + R() * 0.02) * (k ? -1 : 1), a: R() * TAU, h: 128 + R() * 30, len: 30 + R() * 10, vis: 1 }));
  // les niveaux de détail : chaque niveau est la moyenne du précédent, couleurs comprises
  const lev = [{ S: MAP, b: 9, H: H0, alb, sun, amb, wm, col: new Uint8ClampedArray(N * 4) }];
  for (let L = 1; L < LV; L++) {
    const p = lev[L - 1], S = p.S >> 1;
    lev.push({ S, b: 9 - L, H: down(p.H, p.S, 1), alb: down(p.alb, p.S, 3), sun: down(p.sun, p.S, 1), amb: down(p.amb, p.S, 1), wm: down(p.wm, p.S, 1), col: new Uint8ClampedArray(S * S * 4) });
  }
  // pour le rendu, les hauteurs tiennent sur 16 bits (au 1/512e) : deux fois moins de mémoire à parcourir
  for (const lv of lev) { lv.H16 = new Uint16Array(lv.H.length); for (let i = 0; i < lv.H.length; i++) lv.H16[i] = Math.round(lv.H[i] * 512); }
  // le plus haut de chaque carré de 8×8 cases : sous l'aile, on sait vite jusqu'où rien ne peut dépasser du bas de l'écran
  const MX = new Float32Array(64 * 64);
  for (let i = 0; i < N; i++) { const k = (((i >> 9) >> 3) << 6) | ((i & MASK) >> 3); if (H0[i] > MX[k]) MX[k] = H0[i]; }
  return { lev, mat, shore, DT, MX, lights, beacon: { x: bx, y: by, h: H0[by * MAP + bx] }, islands, whales };
}

// La lumière de l'heure : le ciel (ambiante, bleu-violet) et le soleil couché (rose, pêche). Quand il descend, sa
// lumière ne tient plus que sur les sommets — l'alpenglow — et la ligne d'ombre monte le long des pentes.
function lightK(st) {
  const m = st.md, low = st.low, ka = 1 - low * 0.4, ks = 1 - low * 0.15, term = lerp(0.3, 0.74, low);
  return {
    ar: lerp(0.5, 0.38, m) * ka, ag: lerp(0.4, 0.46, m) * ka, ab: lerp(0.72, 0.76, m) * ka,
    sr: lerp(1.16, 1.2, m) * ks, sg: lerp(0.6, 0.84, m) * ks, sb: lerp(0.56, 0.64, m) * ks,
    t0: term - 0.1, tInv: 1 / 0.22,
  };
}
// Éclaire des rangées de la carte (et les rangées correspondantes des niveaux de détail)
function tone(wd, row0, rows, K) {
  const { ar, ag, ab, sr, sg, sb, t0, tInv } = K;
  for (let L = 0; L < LV; L++) {
    const lv = wd.lev[L], S = lv.S, y0 = row0 >> L, y1 = Math.min(S, (row0 + rows) >> L);
    const { H, alb, sun, amb, wm, col } = lv;
    for (let i = y0 * S, e = y1 * S; i < e; i++) {
      let q = (H[i] * (1 / HS) - t0) * tInv;
      q = q < 0 ? 0 : q > 1 ? 1 : q;
      const s = sun[i] * (1 / 255) * q * q * (3 - 2 * q) * (1 - wm[i] * (1 / 255)), a = amb[i] * (1 / 200);
      const o = i * 3, o4 = i << 2;
      col[o4] = alb[o] * (ar * a + sr * s);
      col[o4 + 1] = alb[o + 1] * (ag * a + sg * s);
      col[o4 + 2] = alb[o + 2] * (ab * a + sb * s);
      col[o4 + 3] = 255;
    }
  }
}

// ——— Le ciel, peint une fois : deux heures bleues (A, le crépuscule ; B, l'aube). Près du soleil, l'horizon brûle ;
// à l'opposé, l'ombre de la Terre monte, bleu ardoise, coiffée de la ceinture de Vénus, rose. Des bancs de nuages bas
// sont éclairés par en dessous, et de hauts cirrus s'effilochent.
const SKY_P = {
  A: { zen: [12, 9, 36], up: [42, 24, 82], low: [108, 50, 100], sunH: [222, 112, 96], antiH: [84, 56, 114], belt: [162, 92, 134], shadow: [38, 34, 84], glow: [255, 140, 110], cD: [72, 52, 100], cL: [232, 126, 118], cir: [255, 170, 190] },
  B: { zen: [5, 13, 40], up: [22, 38, 92], low: [84, 80, 140], sunH: [236, 156, 122], antiH: [76, 86, 146], belt: [170, 124, 160], shadow: [30, 46, 98], glow: [255, 178, 130], cD: [62, 68, 116], cL: [242, 168, 134], cir: [255, 200, 190] },
};
function buildSky(n, R) {
  const out = { A: new Uint8ClampedArray(PW * PH * 3), B: new Uint8ClampedArray(PW * PH * 3) };
  const pals = [[SKY_P.A, out.A], [SKY_P.B, out.B]];
  for (let y = 0; y < PH; y++) {
    const v = PV1 - (y / (PH - 1)) * (PV1 - PV0), el = Math.atan(Math.max(0, v));
    const eCl = smoothstep(0.004, 0.035, el) * (1 - smoothstep(0.1, 0.25, el));
    const eCi = smoothstep(0.1, 0.2, el) * (1 - smoothstep(0.32, 0.55, el));
    const k1 = smoothstep(0, 0.16, el), k2 = smoothstep(0.1, 0.45, el), k3 = smoothstep(0.4, 1.05, el);
    const kSh = (1 - smoothstep(0.015, 0.06, el)) * 0.7, kBe = smoothstep(0.04, 0.09, el) * (1 - smoothstep(0.11, 0.24, el)) * 0.5;
    for (let x = 0; x < PW; x++) {
      const u = x / PW, az = -u * TAU;
      const ds = angleDiff(az, SUN_AZ), sw = 0.5 + 0.5 * Math.cos(ds), swp = Math.pow(sw, 1.6);
      const cd = eCl > 0 ? fbmP(n, u * 10, el * 30 + 5, 10, 5) : 0;
      // de hauts cirrus, effilés et rompus
      let ci = 0;
      if (eCi > 0) { const br = smoothstep(-0.05, 0.3, fbmP(n, u * 6 + 11, el * 8 + 2, 6, 2)); if (br > 0) ci = Math.pow(Math.max(0, 1 - Math.abs(fbmP(n, u * 14 + 3, el * 70 + 9, 14, 3) * 2.2)), 8) * br; }
      const ang = Math.sqrt(ds * ds + (el + 0.04) * (el + 0.04));
      const gl = Math.min(1, Math.exp(-ang / 0.38) * 0.55 + Math.exp(-ang / 0.1) * 0.45);
      const anti = Math.pow(1 - sw, 1.8), kS = anti * kSh, kB = anti * kBe;
      const dens = cd !== 0 ? smoothstep(0.02, 0.3, cd) * eCl * 0.78 : 0, cl = Math.pow(sw, 2.2) * (0.35 + 0.65 * smoothstep(0.3, 0.05, cd));
      const kc = ci * eCi * (0.05 + 0.16 * sw);
      const dith = (R() - 0.5) * 1.6, o = (y * PW + x) * 3;
      for (let pi = 0; pi < 2; pi++) {
        const P = pals[pi][0], T = pals[pi][1];
        for (let c = 0; c < 3; c++) {
          let val = P.antiH[c] + (P.sunH[c] - P.antiH[c]) * swp;
          val += (P.low[c] - val) * k1;
          val += (P.up[c] - val) * k2;
          val += (P.zen[c] - val) * k3;
          val += (P.shadow[c] - val) * kS;
          val += (P.belt[c] - val) * kB;
          val += (P.glow[c] - val) * gl;
          if (dens > 0) val += (P.cD[c] + (P.cL[c] - P.cD[c]) * cl - val) * dens;
          T[o + c] = val + P.cir[c] * kc + dith;
        }
      }
    }
  }
  return out;
}

// Des nuages moyens, en sprites : une densité de bruit dans une enveloppe à fond plat, éclairée par en dessous
// (la lumière vient du soleil couché, sous l'horizon) — un dessous qui brûle, un dessus qui bleuit.
function makeCloud(n, k) {
  const w = 256, h = 96, N = w * h, dens = new Float32Array(N);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const u = x / w, v = y / h;
    // une enveloppe bombée au fond plat, que le bruit gonfle en boules
    const ex = (u - 0.5) * 2.15, ey = v < 0.66 ? (v - 0.66) / 0.62 : (v - 0.66) / 0.26;
    const env = 1 - ex * ex * (0.9 + 0.25 * Math.sin(u * 7 + k * 2)) - ey * ey;
    const f = fbmP(n, u * 4.2 + k * 19 + 3, v * 1.7 + k * 7 + 5, 256, 4);
    dens[y * w + x] = smoothstep(0, 0.42, env * 0.75 + f * 0.9 - 0.08) * smoothstep(-0.12, 0.22, env);
  }
  const make = (top, under, rim) => {
    const c = makeCanvas(w, h), g = c.getContext('2d'), im = g.createImageData(w, h), d = im.data;
    for (let x = 0; x < w; x++) {
      let od = 0;
      for (let y = h - 1; y >= 0; y--) {
        const i = y * w + x, a = dens[i], lit = Math.exp(-od * 0.055), e = a * (1 - a) * 1.2 * lit, o = i * 4;
        d[o] = top[0] + (under[0] - top[0]) * lit + rim[0] * e;
        d[o + 1] = top[1] + (under[1] - top[1]) * lit + rim[1] * e;
        d[o + 2] = top[2] + (under[2] - top[2]) * lit + rim[2] * e;
        d[o + 3] = a * 225;
        od += a;
      }
    }
    g.putImageData(im, 0, 0);
    return c;
  };
  return { warm: make([66, 50, 100], [236, 142, 132], [50, 30, 20]), cool: make([50, 50, 98], [150, 130, 190], [24, 24, 44]) };
}

// La planète à anneaux, calculée pixel par pixel : des bandes de nuages tourmentées, un ovale de tempête, éclairée par
// la gauche (le soleil couché) avec un limbe de lumière ; l'anneau a ses sillons et sa division sombre, et l'ombre de la
// planète le coupe.
function makePlanet(n) {
  const R = 150, w = 720, h = 400, cx = w / 2, cy = h / 2;
  const c = makeCanvas(w, h), g = c.getContext('2d'), im = g.createImageData(w, h), d = im.data;
  const tilt = -0.32, ct = Math.cos(tilt), st = Math.sin(tilt), sq = 0.26;
  let lx = -0.8, ly = 0.28, lz = 0.52;
  const ll = Math.sqrt(lx * lx + ly * ly + lz * lz); lx /= ll; ly /= ll; lz /= ll;
  const BANDS = [[176, 100, 132], [120, 66, 122], [70, 44, 104], [198, 142, 146], [96, 70, 132], [150, 92, 128], [60, 40, 92], [214, 160, 150]];
  const NB = BANDS.length;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const dx = x + 0.5 - cx, dy = y + 0.5 - cy;
    const rx = dx * ct + dy * st, ry = (-dx * st + dy * ct) / sq;
    const rr = Math.sqrt(rx * rx + ry * ry) / R, dd = Math.sqrt(dx * dx + dy * dy);
    if (rr >= 2.2 && dd >= R + 1) continue;
    let pr = 0, pg = 0, pb = 0, pa = 0;
    // l'anneau : des sillons, la division sombre, éclairé par la gauche, coupé par l'ombre de la planète
    let ra = 0, rc0 = 0, rc1 = 0, rc2 = 0;
    if (rr > 1.2 && rr < 2.2) {
      let p = smoothstep(1.2, 1.34, rr) * (1 - smoothstep(2.0, 2.2, rr));
      p *= 0.62 + 0.38 * Math.sin(rr * 53) * Math.sin(rr * 17 + 0.7);
      p *= 1 - 0.9 * (1 - smoothstep(0.004, 0.032, Math.abs(rr - 1.74)));
      p *= 1 - 0.6 * (1 - smoothstep(0.002, 0.012, Math.abs(rr - 2.05)));
      if (rr < 1.42) p *= 0.45;
      const k = smoothstep(1.3, 2.1, rr), lit = (0.72 + 0.28 * clamp(-rx / (2.2 * R), -1, 1)) * (rx > 0 ? 1 - 0.78 * smoothstep(R * 1.02, R * 0.9, Math.abs(ry)) : 1);
      rc0 = (170 + 58 * k) * lit; rc1 = (132 + 46 * k) * lit; rc2 = (168 - 14 * k) * lit;
      ra = p * 0.82;
    }
    if (ra > 0 && ry < 0) { pr = rc0 * ra; pg = rc1 * ra; pb = rc2 * ra; pa = ra; }
    if (dd < R + 1) {
      // la planète : des bandes à peine tourmentées, un ovale de tempête, un terminateur doux et un limbe de lumière
      const cov = clamp(R - dd + 0.5, 0, 1), nx = dx / R, ny = dy / R, nzz = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny));
      const lat = -nx * st + ny * ct, lon = nx * ct + ny * st;
      const tb = fbmP(n, lon * 3 + 50, lat * 10 + 50, 256, 3);
      const f = (lat * 8 + tb * 0.7 + 0.12 * Math.sin(lat * 61 + tb * 3) + 40) % NB;
      const i0 = f | 0, i1 = (i0 + 1) % NB, fr = f - i0, s = fr * fr * (3 - 2 * fr);
      let r = BANDS[i0][0] + (BANDS[i1][0] - BANDS[i0][0]) * s, gg = BANDS[i0][1] + (BANDS[i1][1] - BANDS[i0][1]) * s, b = BANDS[i0][2] + (BANDS[i1][2] - BANDS[i0][2]) * s;
      const sx = (lon - 0.28) / 0.12, sy = (lat - 0.3) / 0.05, so = sx * sx + sy * sy;
      if (so < 1.6) { const k = smoothstep(1.6, 0.4, so) * 0.6; r += (226 - r) * k; gg += (170 - gg) * k; b += (160 - b) * k; }
      const ndl = nx * lx + ny * ly + nzz * lz, sh = smoothstep(-0.12, 0.55, ndl) * (0.65 + 0.35 * nzz);
      const rim = Math.pow(1 - nzz, 2.5) * smoothstep(-0.25, 0.4, ndl) * 0.8;
      r = Math.min(255, r * (0.07 + 0.93 * sh) + 4 + 255 * rim);
      gg = Math.min(255, gg * (0.07 + 0.93 * sh) + 3 + 150 * rim);
      b = Math.min(255, b * (0.07 + 0.93 * sh) + 8 + 172 * rim);
      pr = r * cov + pr * (1 - cov); pg = gg * cov + pg * (1 - cov); pb = b * cov + pb * (1 - cov); pa = cov + pa * (1 - cov);
    }
    if (ra > 0 && ry >= 0) { pr = rc0 * ra + pr * (1 - ra); pg = rc1 * ra + pg * (1 - ra); pb = rc2 * ra + pb * (1 - ra); pa = ra + pa * (1 - ra); }
    if (pa > 0) { const o = (y * w + x) * 4; d[o] = pr / pa; d[o + 1] = pg / pa; d[o + 2] = pb / pa; d[o + 3] = pa * 255; }
  }
  g.putImageData(im, 0, 0);
  return c;
}

function buildArt(seed) {
  const n = periodicNoise(seed + 77);
  return { sky: buildSky(n, rng(seed + 78)), clouds: Array.from({ length: 4 }, (_, k) => makeCloud(n, k)), planet: makePlanet(n) };
}

// Une île flottante, peinte une fois (en double résolution) : un pré moussu, une roche litée et fendue, éclairée par la
// gauche, des racines qui pendent, des lianes, une cascade qui tombe dans le vide, et sur le dessus un arbre, une
// maison, un moulin ou deux arbres.
function makeIsland(kind, seed) {
  const R = rng(seed), c = makeCanvas(480, 520), g = c.getContext('2d');
  g.scale(2, 2);
  g.lineCap = 'round'; g.lineJoin = 'round';
  const tipX = 108 + R() * 24, tipY = 232 + R() * 8;
  const Lp = [], Rp = [];
  for (let k = 0; k <= 16; k++) {
    const s = k / 16, y = 86 + s * (tipY - 86), ax = 120 + (tipX - 120) * s * s, wd = 84 * Math.pow(1 - s, 0.75) + 1.5;
    Lp.push([ax - wd - (R() < 0.3 ? R() * 7 : R() * 2.5) * (0.4 + s), y + (R() - 0.5) * 4]);
    Rp.push([ax + wd + (R() < 0.3 ? R() * 7 : R() * 2.5) * (0.4 + s), y + (R() - 0.5) * 4]);
  }
  const rockPath = () => { g.beginPath(); g.moveTo(Lp[0][0], Lp[0][1]); for (const p of Lp) g.lineTo(p[0], p[1]); for (let k = Rp.length - 1; k >= 0; k--) g.lineTo(Rp[k][0], Rp[k][1]); g.closePath(); };
  const poly = (pts, dy = 0) => { g.beginPath(); pts.forEach((p, k) => (k ? g.lineTo(p[0], p[1] + dy) : g.moveTo(p[0], p[1] + dy))); };
  const rock = g.createLinearGradient(0, 84, 0, tipY);
  rock.addColorStop(0, '#8a6c9c'); rock.addColorStop(0.35, '#5c4678'); rock.addColorStop(0.75, '#33284f'); rock.addColorStop(1, '#1a1532');
  rockPath(); g.fillStyle = rock; g.fill();
  g.save(); rockPath(); g.clip();
  // les strates : un trait sombre, un liseré clair au-dessus
  for (let k = 0; k < 9; k++) {
    const y0 = 96 + k * 15 + R() * 6, pts = [];
    for (let x = 20; x <= 220; x += 6) pts.push([x, y0 + Math.sin(x * 0.05 + k * 1.3) * 2.5 + (R() - 0.5) * 1.6 + (x - 120) * 0.04 * (k % 2 ? 1 : -1)]);
    poly(pts); g.strokeStyle = `rgba(18,10,36,${0.28 + R() * 0.2})`; g.lineWidth = 0.8 + R() * 1.6; g.stroke();
    poly(pts, -1.4); g.strokeStyle = 'rgba(255,196,214,0.1)'; g.lineWidth = 0.7; g.stroke();
  }
  // les fissures
  for (let k = 0; k < 6; k++) {
    let x = 50 + R() * 140, y = 92 + R() * 20;
    g.beginPath(); g.moveTo(x, y);
    const len = 30 + R() * 70;
    for (let s = 0; s < len; s += 5) { x += (R() - 0.5) * 6 + (tipX - x) * 0.03; y += 5; g.lineTo(x, y); }
    g.strokeStyle = 'rgba(14,8,30,0.5)'; g.lineWidth = 1.2; g.stroke();
  }
  // la lumière du couchant à gauche, l'ombre à droite, et le grain de la pierre
  const side = g.createLinearGradient(30, 0, 210, 0);
  side.addColorStop(0, 'rgba(255,150,140,0.32)'); side.addColorStop(0.35, 'rgba(255,150,140,0.04)'); side.addColorStop(0.7, 'rgba(10,6,30,0.12)'); side.addColorStop(1, 'rgba(10,6,30,0.45)');
  g.fillStyle = side; g.fillRect(0, 80, 240, 170);
  for (let k = 0; k < 240; k++) { g.fillStyle = R() < 0.5 ? `rgba(255,210,230,${R() * 0.12})` : `rgba(10,6,24,${R() * 0.25})`; g.fillRect(30 + R() * 180, 88 + R() * 150, 1 + R() * 1.5, 1 + R() * 1.5); }
  const lip = g.createLinearGradient(0, 84, 0, 110); lip.addColorStop(0, 'rgba(10,6,26,0.6)'); lip.addColorStop(1, 'rgba(10,6,26,0)');
  g.fillStyle = lip; g.fillRect(0, 84, 240, 26);
  g.restore();
  // les racines qui pendent, effilées, avec leurs radicelles
  const root = (x, y, len, w) => {
    let px = x, py = y, a = Math.PI / 2 + (R() - 0.5) * 0.4;
    for (let k = 0; k < 12; k++) {
      const s = k / 12, nx = px + (Math.cos(a) * len) / 12, ny = py + (Math.sin(a) * len) / 12;
      g.strokeStyle = `rgba(${62 - s * 22 | 0},${44 - s * 12 | 0},${72 - s * 18 | 0},${0.92 - s * 0.45})`;
      g.lineWidth = w * (1 - s) + 0.4;
      g.beginPath(); g.moveTo(px, py); g.lineTo(nx, ny); g.stroke();
      if (R() < 0.2 && w * (1 - s) > 0.9) { const b = a + (R() < 0.5 ? -0.7 : 0.7); g.lineWidth = 0.5; g.beginPath(); g.moveTo(nx, ny); g.lineTo(nx + Math.cos(b) * 6, ny + Math.sin(b) * 6); g.stroke(); }
      px = nx; py = ny; a += (R() - 0.5) * 0.35;
    }
  };
  for (let k = 0; k < 9; k++) { const p = (R() < 0.5 ? Lp : Rp)[1 + ((R() * 7) | 0)]; root(p[0] + (p === Lp[0] ? 3 : 0), p[1], 30 + R() * 70, 1.2 + R() * 2.2); }
  for (let k = 0; k < 4; k++) root(tipX + (R() - 0.5) * 30, 150 + R() * 60, 20 + R() * 40, 1 + R() * 1.4);
  // les lianes, et leurs petites feuilles
  for (let k = 0; k < 6; k++) {
    let x = 40 + R() * 160, y = 92 + R() * 6;
    const len = 20 + R() * 50;
    g.strokeStyle = 'rgba(84,98,112,0.7)'; g.lineWidth = 0.7;
    g.beginPath(); g.moveTo(x, y);
    const leaves = [];
    for (let s = 0; s < len; s += 3) { x += Math.sin(s * 0.3 + k) * 0.8; y += 3; g.lineTo(x, y); if (R() < 0.5) leaves.push([x + (R() - 0.5) * 4, y]); }
    g.stroke();
    for (const [lx, ly] of leaves) { g.fillStyle = `rgba(${104 + R() * 40 | 0},${132 + R() * 36 | 0},${146 + R() * 30 | 0},0.8)`; g.beginPath(); g.ellipse(lx, ly, 1.6, 1, R() * 3, 0, TAU); g.fill(); }
  }
  // la cascade, qui tombe dans le vide et s'y défait en bruine
  const wx = 150 + R() * 40;
  const wf = g.createLinearGradient(0, 88, 0, 262);
  wf.addColorStop(0, 'rgba(214,226,255,0.88)'); wf.addColorStop(0.6, 'rgba(190,206,255,0.32)'); wf.addColorStop(1, 'rgba(190,206,255,0)');
  g.fillStyle = wf;
  g.beginPath(); g.moveTo(wx - 3.5, 88); g.lineTo(wx + 3.5, 88); g.lineTo(wx + 8, 262); g.lineTo(wx - 8, 262); g.fill();
  for (let k = 0; k < 12; k++) { const xx = wx - 3 + R() * 6, y0 = 90 + R() * 20; g.strokeStyle = `rgba(255,255,255,${0.2 + R() * 0.3})`; g.lineWidth = 0.6; g.beginPath(); g.moveTo(xx, y0); g.lineTo(xx + (xx - wx) * 0.8 + (R() - 0.5) * 3, y0 + 50 + R() * 110); g.stroke(); }
  const mist = g.createRadialGradient(wx, 248, 0, wx, 248, 26);
  mist.addColorStop(0, 'rgba(226,232,255,0.28)'); mist.addColorStop(1, 'rgba(226,232,255,0)');
  g.fillStyle = mist; g.fillRect(wx - 26, 222, 52, 38);
  // le pré : une lèvre de mousse qui déborde, l'herbe, des fleurs, et le liseré chaud du couchant
  for (let k = 0; k < 80; k++) { const a = R() * Math.PI, x = 120 + Math.cos(a) * 86, y = 84 + Math.sin(a) * 21; g.fillStyle = `rgba(${62 + R() * 30 | 0},${70 + R() * 30 | 0},${102 + R() * 30 | 0},0.92)`; g.beginPath(); g.arc(x, y + 1, 2 + R() * 3, 0, TAU); g.fill(); }
  const top = g.createRadialGradient(100, 74, 10, 120, 82, 92);
  top.addColorStop(0, '#9a92b8'); top.addColorStop(0.55, '#646c92'); top.addColorStop(1, '#3c4264');
  g.fillStyle = top; g.beginPath(); g.ellipse(120, 82, 86, 21, 0, 0, TAU); g.fill();
  for (let k = 0; k < 170; k++) { const a = R() * TAU, rr = Math.sqrt(R()), x = 120 + Math.cos(a) * 84 * rr, y = 82 + Math.sin(a) * 20 * rr; g.strokeStyle = R() < 0.6 ? `rgba(${132 + R() * 50 | 0},${150 + R() * 40 | 0},${170 + R() * 40 | 0},${0.18 + R() * 0.22})` : `rgba(${40 + R() * 20 | 0},${44 + R() * 20 | 0},${76 + R() * 20 | 0},${0.25 + R() * 0.2})`; g.lineWidth = 0.6; g.beginPath(); g.moveTo(x, y); g.lineTo(x + (R() - 0.5) * 2, y - 1.5 - R() * 2); g.stroke(); }
  for (let k = 0; k < 34; k++) { const a = R() * TAU, rr = Math.sqrt(R()) * 0.9; g.fillStyle = R() < 0.45 ? 'rgba(255,170,200,0.85)' : R() < 0.6 ? 'rgba(255,214,150,0.85)' : 'rgba(236,226,255,0.8)'; g.beginPath(); g.arc(120 + Math.cos(a) * 84 * rr, 82 + Math.sin(a) * 20 * rr, 0.6 + R() * 0.8, 0, TAU); g.fill(); }
  // l'épaisseur du bord, devant : une lèvre d'ombre sous la mousse
  g.strokeStyle = 'rgba(22,14,42,0.45)'; g.lineWidth = 2.2; g.beginPath(); g.ellipse(120, 83, 85, 20.5, 0, 0.15, Math.PI - 0.15); g.stroke();
  g.fillStyle = 'rgba(255,160,130,0.2)'; g.beginPath(); g.ellipse(98, 77, 58, 8, -0.05, 0, TAU); g.fill();
  g.strokeStyle = 'rgba(214,230,255,0.75)'; g.lineWidth = 1; g.beginPath(); g.moveTo(wx - 22, 80); g.quadraticCurveTo(wx - 8, 84, wx, 89); g.stroke();
  // un arbre qui se ramifie, puis son feuillage en disques ombrés (sombre dessous, clair en haut à gauche)
  const tree = (x, s, leaf) => {
    const tips = [];
    const br = (x0, y0, a, len, w, d) => {
      const x1 = x0 + Math.cos(a) * len, y1 = y0 + Math.sin(a) * len;
      g.strokeStyle = '#3a2840'; g.lineWidth = w;
      g.beginPath(); g.moveTo(x0, y0); g.quadraticCurveTo((x0 + x1) / 2 + (R() - 0.5) * len * 0.25, (y0 + y1) / 2, x1, y1); g.stroke();
      if (d === 0) { tips.push([x1, y1]); return; }
      const sp = 0.32 + R() * 0.28;
      br(x1, y1, a - sp, len * (0.7 + R() * 0.1), w * 0.66, d - 1);
      br(x1, y1, a + sp, len * (0.7 + R() * 0.1), w * 0.66, d - 1);
      if (R() < 0.3) br(x1, y1, a + (R() - 0.5) * 0.3, len * 0.6, w * 0.6, d - 1);
    };
    br(x, 82, -Math.PI / 2 + (R() - 0.5) * 0.12, 15 * s, 4.4 * s, 5);
    for (let pass = 0; pass < 3; pass++) for (const [tx, ty] of tips) {
      const rr = (pass === 0 ? 7 : pass === 1 ? 5.2 : 2.6) * s * (0.8 + R() * 0.4);
      const ox = pass === 2 ? -2.2 * s : pass === 1 ? -0.8 * s : 0, oy = pass === 2 ? -2.4 * s : pass === 1 ? -1 * s : 0.8 * s;
      const k = pass === 0 ? 0.5 : pass === 1 ? 0.86 : 1.28;
      g.fillStyle = `rgba(${Math.min(255, leaf[0] * k) | 0},${Math.min(255, leaf[1] * k) | 0},${Math.min(255, leaf[2] * k) | 0},${pass === 2 ? 0.5 : 0.95})`;
      g.beginPath(); g.arc(tx + ox, ty + oy, rr, 0, TAU); g.fill();
    }
    g.fillStyle = 'rgba(255,170,140,0.18)';
    for (const [tx, ty] of tips) if (tx < x) { g.beginPath(); g.arc(tx - 3 * s, ty - 1 * s, 3.2 * s, 0, TAU); g.fill(); }
  };
  if (kind === 0) tree(118, 1.15, [196, 104, 150]);
  else if (kind === 1) {
    // une maison : un mur éclairé, l'autre dans l'ombre, un toit de tuiles, une cheminée qui fume, une fenêtre allumée
    g.fillStyle = '#9a8098'; g.fillRect(96, 54, 30, 27);
    g.fillStyle = '#5e4a68'; g.beginPath(); g.moveTo(126, 54); g.lineTo(140, 50); g.lineTo(140, 78); g.lineTo(126, 81); g.fill();
    g.fillStyle = '#6a3a56'; g.beginPath(); g.moveTo(91, 56); g.lineTo(111, 34); g.lineTo(131, 56); g.fill();
    g.fillStyle = '#4c2a44'; g.beginPath(); g.moveTo(111, 34); g.lineTo(126, 30); g.lineTo(144, 51); g.lineTo(131, 56); g.fill();
    g.strokeStyle = 'rgba(30,14,30,0.4)'; g.lineWidth = 0.7;
    for (let k = 1; k < 5; k++) { g.beginPath(); g.moveTo(111 - k * 4, 34 + k * 4.4); g.lineTo(111 + k * 4, 34 + k * 4.4); g.stroke(); }
    g.fillStyle = '#5a4058'; g.fillRect(120, 30, 5, 12);
    g.strokeStyle = 'rgba(220,210,240,0.22)'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(122.5, 29); g.bezierCurveTo(118, 20, 130, 16, 124, 6); g.stroke();
    const win = g.createRadialGradient(108, 66, 0, 108, 66, 22);
    win.addColorStop(0, 'rgba(255,196,110,0.6)'); win.addColorStop(1, 'rgba(255,196,110,0)');
    g.fillStyle = win; g.fillRect(86, 44, 44, 44);
    g.fillStyle = '#ffd08a'; g.fillRect(103, 61, 9, 10);
    g.fillStyle = 'rgba(120,70,60,0.8)'; g.fillRect(107, 61, 1, 10); g.fillRect(103, 65.5, 9, 1);
    g.fillStyle = '#3a2434'; g.fillRect(116, 66, 7, 15);
    tree(160, 0.68, [96, 112, 176]);
  } else if (kind === 2) {
    // le moulin : une tour effilée, son chapeau, quatre ailes entoilées
    const tw = g.createLinearGradient(106, 0, 134, 0);
    tw.addColorStop(0, '#b8a2b4'); tw.addColorStop(0.6, '#8a7890'); tw.addColorStop(1, '#5a4a66');
    g.fillStyle = tw; g.beginPath(); g.moveTo(106, 82); g.lineTo(113, 34); g.lineTo(127, 34); g.lineTo(134, 82); g.fill();
    g.fillStyle = '#5a3450'; g.beginPath(); g.moveTo(110, 36); g.quadraticCurveTo(120, 22, 130, 36); g.fill();
    g.fillStyle = '#ffd08a'; g.fillRect(117, 52, 6, 8);
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * TAU + 0.4, ca = Math.cos(a), sa = Math.sin(a), px = -sa, py = ca;
      g.strokeStyle = '#4a3440'; g.lineWidth = 1.4; g.beginPath(); g.moveTo(120, 36); g.lineTo(120 + ca * 34, 36 + sa * 34); g.stroke();
      g.fillStyle = 'rgba(226,170,140,0.75)';
      g.beginPath(); g.moveTo(120 + ca * 8, 36 + sa * 8); g.lineTo(120 + ca * 33, 36 + sa * 33); g.lineTo(120 + ca * 33 + px * 7, 36 + sa * 33 + py * 7); g.lineTo(120 + ca * 8 + px * 5, 36 + sa * 8 + py * 5); g.fill();
      g.strokeStyle = 'rgba(74,52,64,0.6)'; g.lineWidth = 0.5;
      for (let m = 1; m < 5; m++) { const s2 = 8 + m * 5; g.beginPath(); g.moveTo(120 + ca * s2, 36 + sa * s2); g.lineTo(120 + ca * s2 + px * 6.5, 36 + sa * s2 + py * 6.5); g.stroke(); }
    }
    g.fillStyle = '#3a2434'; g.beginPath(); g.arc(120, 36, 2.2, 0, TAU); g.fill();
  } else { tree(94, 0.9, [130, 110, 196]); tree(148, 1, [204, 148, 102]); }
  return c;
}

// chaque lanterne que tu lâches emporte un vœu ; on le lit un instant, puis il monte avec elle
const WISHES = [
  'que la mer se souvienne de nous', "que l'aube me trouve encore en vol", 'que les baleines chantent ton nom',
  'que ce rêve ne finisse pas tout de suite', "que ceux que j'aime dorment bien", 'que la lune garde ma lanterne',
  "revoir quelqu'un, une fois, en rêve", 'apprendre à voler pour de vrai', 'que rien de ce qui pousse ne se perde',
  "qu'il pleuve des étoiles sur la ville", "trouver le chemin de l'Arbre", 'que demain ressemble à cette nuit',
  'que les îles ne tombent jamais', 'oser, enfin', 'que le silence soit doux', "qu'on se retrouve ici, plus tard",
  'que la lumière revienne toujours', 'rester un peu plus longtemps', 'que les lanternes trouvent leur chemin', 'ne plus avoir peur du noir',
];
const LIGHT_C = [[255, 196, 124], [255, 172, 108], [255, 150, 170], [255, 216, 156]];

export function create(api) {
  const { audio, secrets, input, engine } = api;
  const q = engine.quality;
  if (!world || world.seed !== secrets.seed) {
    world = buildWorld(secrets.seed); world.seed = secrets.seed;
    world.sprites = world.islands.map((isl, k) => makeIsland(isl.kind, secrets.seed + k * 7));
  }
  if (!art || art.seed !== secrets.seed) { art = buildArt(secrets.seed); art.seed = secrets.seed; }
  const { lev, mat: MAT, shore: SHORE, DT, MX, lights, beacon, islands, whales, sprites } = world;
  const HM = lev[0].H, SUN0 = lev[0].sun, PA = art.sky.A, PB = art.sky.B;
  const DIST = q < 0.8 ? 560 : 760, GROW = q < 0.8 ? 1.014 : 1.012, FOG0 = 16, HZ = 0.42;
  let W = api.W, H = api.H, RW = 320, RH = 200, TH = 1, FX = 160, SC = 184;
  let off = null, octx = null, img = null, b32 = null, ybuf = null, zb = null, lastZ = null, lastC = null, lastW = [], cov = null, lastS = null, dX = null, dY = null;
  let FR = null, FG = null, FB = null, GL = null, scol = null;
  let SW = 128, SH = 80, skyC = null, sctx = null, skyImg = null, pc0 = null, pcf = null;
  const pm = new Uint8ClampedArray(PW * PH * 3); // le ciel de l'heure : les deux panoramas mêlés, assombris
  let toneRow = 0, mixRow = 0;
  const view = { roll: 0, zoom: 1 };
  const cam = { x: 260, y: 300, a: 0.6, h: 120, turn: 0, speed: 46, sx: 0, sy: 0, travel: 0 };
  cam.sx = cam.x; cam.sy = cam.y;
  let skim = 0, clock = 0.3 * DAY, pitch = 0, lowT = 0, lastLabel = 0, dreamT = 0, mirrorK = 0, mirrorT = 0, userLanterns = 0, whaleSang = 0, lastDraw = 0;
  // le rêve reprend où tu t'étais réveillé : même cap, même altitude, même heure du jour
  const flight = api.memory?.get('envol');
  if (flight && [flight.x, flight.y, flight.a, flight.h].every(Number.isFinite)) {
    cam.x = cam.sx = flight.x; cam.y = cam.sy = flight.y; cam.a = flight.a; cam.h = clamp(flight.h, Math.max(WL + 3, HM[(((flight.y | 0) & MASK) << 9) | ((flight.x | 0) & MASK)] + 4), 210);
    if (Number.isFinite(flight.clock)) clock = flight.clock;
  }
  const SIN = new Float32Array(1024);
  for (let i = 0; i < 1024; i++) SIN[i] = Math.sin((i / 1024) * TAU);
  // ——— Les oiseaux. Une volée de grues en V, qui croise ta route au loin ou vient t'escorter un moment, et une
  // murmuration d'étourneaux qui se plie et se déplie dans le soir. Rien n'est dessiné d'avance : chaque grue est un petit squelette
  // (épaule, poignet, pointe de l'aile, cou, pattes) battu par un cycle de vol — l'abaissée longue et appuyée, la
  // remontée rapide l'aile pliée au poignet, et de longs planés que la volée se transmet de rang en rang — projeté en
  // vraie perspective, caché par les montagnes. Chaque étourneau poursuit sa place dans une forme qui respire (étirée,
  // tournée, repliée par des ondes) : le nuage coule comme un seul être, et s'ouvre quand tu fonces dedans.
  const volee = { on: false, wait: 5 + Math.random() * 6, mode: 'cross', x: 0, y: 0, h: 0, a: 0, sp: 24, life: 0, glide: 0, gT: 6, turn: 0, call: 3 };
  const grues = Array.from({ length: q < 0.8 ? 7 : 9 }, (_, i) => ({ rank: Math.ceil(i / 2), side: i % 2 ? 1 : -1, ox: 0, oy: 0, oh: 0, ph: Math.random(), fq: 1.0 + Math.random() * 0.14, span: 6.2 * (0.9 + Math.random() * 0.2), jx: Math.random() * TAU, jy: Math.random() * TAU, g: 0, lag: 0, gw: 0, vis: 1 }));
  const murm = { on: false, wait: 2 + Math.random() * 4, x: 0, y: 0, h: 0, a: Math.random() * TAU, t: 0, vis: 1, hush: 0 };
  const etou = Array.from({ length: q < 0.8 ? 46 : 72 }, () => {
    // sa place dans la forme : un point de la boule unité (plus dense au cœur)
    let u, v, w;
    do { u = Math.random() * 2 - 1; v = Math.random() * 2 - 1; w = Math.random() * 2 - 1; } while (u * u + v * v + w * w > 1);
    return { u, v, w, x: 0, y: 0, h: 0, vx: 0, vy: 0, vh: 0, ph: Math.random(), tilt: (Math.random() - 0.5) * 0.5, vis: 1 };
  });
  // des nuages noctulescents : à quatre-vingts kilomètres, encore éclairés par le soleil couché, d'un bleu d'argent
  const nlc = [{ az: 1.75, w: 1.7, v: 0.27, f: 7, a: 0.11 }, { az: 2.65, w: 1.3, v: 0.32, f: 9, a: 0.085 }, { az: 0.7, w: 1.2, v: 0.24, f: 6, a: 0.07 }];
  const stars = Array.from({ length: 420 }, () => ({ az: Math.random() * TAU, v: 0.02 + 1.6 * Math.pow(Math.random(), 1.6), b: Math.random(), tw: 0.5 + Math.random() * 3 }));
  const clouds = Array.from({ length: 12 }, (_, i) => ({ az: Math.random() * TAU, v: 0.035 + Math.random() * 0.22, s: 0.6 + Math.random() * 0.8, drift: (Math.random() - 0.5) * 0.004, k: i % 4 }));
  const lanterns = [], seeds = [], bubbles = [], falling = [], flies = [];
  let wishIdx = (Math.random() * WISHES.length) | 0;

  function resize(w, h) {
    W = w; H = h;
    // en portrait, le champ se resserre : le monde n'y est plus écrasé
    TH = W >= H ? 1 : clamp((W / H) * 1.6, 0.62, 1);
    RW = Math.round(clamp(W * 0.44, 220, 600) * (q < 0.8 ? 0.85 : 1));
    RH = Math.round(RW * (H / W));
    FX = RW / 2 / TH;
    SC = Math.min(FX * 1.15, RH * 0.95);
    off = makeCanvas(RW, RH); octx = off.getContext('2d');
    img = octx.createImageData(RW, RH); b32 = new Uint32Array(img.data.buffer);
    ybuf = new Int32Array(RW); zb = new Float32Array(RW * RH); lastZ = new Float32Array(RW); lastC = new Uint32Array(RW); lastW = new Array(RW).fill(false);
    cov = new Float32Array(RW); lastS = new Int32Array(RW); dX = new Float32Array(RW); dY = new Float32Array(RW);
    FR = new Float32Array(RW); FG = new Float32Array(RW); FB = new Float32Array(RW); GL = new Float32Array(RW); scol = new Int32Array(RW);
    SW = Math.round(clamp(W / 5, 96, 256)); SH = Math.max(32, Math.round(SW * (H / W)));
    skyC = makeCanvas(SW, SH); sctx = skyC.getContext('2d'); skyImg = sctx.createImageData(SW, SH);
    pc0 = new Int32Array(SW); pcf = new Float32Array(SW);
    if (!bubbles.length) for (let i = 0; i < 8; i++) bubbles.push({ x: Math.random() * W, y: Math.random() * H, r: 10 + Math.random() * 22, vy: 8 + Math.random() * 14, ph: Math.random() * TAU });
  }
  resize(W, H);

  const groundAt = (x, y) => HM[(((y | 0) & MASK) << 9) | ((x | 0) & MASK)];
  // l'heure bleue, sans fin : le soleil frôle l'horizon sans jamais monter, et le ciel glisse
  // entre un crépuscule violet et une aube de pêche
  function skyState() {
    const ph = (clock / DAY) % 1;
    const sun = 0.05 * Math.sin(ph * TAU) - 0.035;
    const md = 0.5 + 0.5 * Math.sin(clock * 0.021);
    const low = smoothstep(0.015, -0.085, sun);
    const top = mixRgb(mixRgb([16, 12, 44], [8, 20, 52], md), [6, 6, 20], low * 0.35);
    return { ph, sun, md, low, top, day: 0.22 * (1 - low) };
  }
  // le ciel de l'heure, quelques rangées à la fois : les deux panoramas mêlés, assombris quand le soleil descend
  function mixSky(st, rows) {
    const m = st.md;
    for (let n = 0; n < rows; n++, mixRow = (mixRow + 1) % PH) {
      const y = mixRow, v = PV1 - (y / (PH - 1)) * (PV1 - PV0), el = Math.atan(Math.max(0, v));
      const dk = st.low * lerp(0.22, 0.4, smoothstep(0, 0.8, el)), kk = 1 - dk;
      for (let k = y * PW * 3, e = k + PW * 3; k < e; k += 3) {
        pm[k] = (PA[k] + (PB[k] - PA[k]) * m) * kk + 6 * dk;
        pm[k + 1] = (PA[k + 1] + (PB[k + 1] - PA[k + 1]) * m) * kk + 6 * dk;
        pm[k + 2] = (PA[k + 2] + (PB[k + 2] - PA[k + 2]) * m) * kk + 20 * dk;
      }
    }
  }
  function toneSome(st, rows) {
    const K = lightK(st);
    for (let n = 0; n < rows; n += 16) { tone(world, toneRow, 16, K); toneRow = (toneRow + 16) % MAP; }
  }
  { const st0 = skyState(); mixSky(st0, PH); toneSome(st0, MAP); }

  // Le ciel de l'écran : une petite image (une colonne par direction, une rangée par élévation), tirée du panorama.
  // Elle sert aussi de miroir à l'eau et de couleur aux lointains.
  function renderSky(hzR) {
    const sd = skyImg.data;
    for (let x = 0; x < SW; x++) {
      const az = cam.a - Math.atan((((x + 0.5) / SW) * 2 - 1) * TH);
      const pc = ((((-az / TAU) % 1) + 1) % 1) * PW;
      pc0[x] = pc | 0; pcf[x] = pc - (pc | 0);
    }
    for (let y = 0; y < SH; y++) {
      const v = (hzR - ((y + 0.5) / SH) * RH) / SC;
      let pr = ((PV1 - v) / (PV1 - PV0)) * (PH - 1);
      pr = pr < 0 ? 0 : pr > PH - 1.001 ? PH - 1.001 : pr;
      const r0 = pr | 0, rf = pr - r0, o0 = r0 * PW * 3, o1 = o0 + PW * 3;
      for (let x = 0, k = y * SW * 4; x < SW; x++, k += 4) {
        const c0 = pc0[x] * 3, c1 = ((pc0[x] + 1) & (PW - 1)) * 3, f = pcf[x], g0 = 1 - f;
        const a0 = o0 + c0, a1 = o0 + c1, b0 = o1 + c0, b1 = o1 + c1, gt = 1 - rf;
        sd[k] = (pm[a0] * g0 + pm[a1] * f) * gt + (pm[b0] * g0 + pm[b1] * f) * rf;
        sd[k + 1] = (pm[a0 + 1] * g0 + pm[a1 + 1] * f) * gt + (pm[b0 + 1] * g0 + pm[b1 + 1] * f) * rf;
        sd[k + 2] = (pm[a0 + 2] * g0 + pm[a1 + 2] * f) * gt + (pm[b0 + 2] * g0 + pm[b1 + 2] * f) * rf;
        sd[k + 3] = 255;
      }
    }
    sctx.putImageData(skyImg, 0, 0);
  }

  function hLev(L, x, y) {
    const lv = lev[L], m = lv.S - 1, b = lv.b, Hh = lv.H16, u = x / (1 << L) - 0.5, w = y / (1 << L) - 0.5;
    const ui = u | 0, wi = w | 0, fu = u - ui, fw = w - wi, r0 = (wi & m) << b, r1 = ((wi + 1) & m) << b, c0 = ui & m, c1 = (ui + 1) & m;
    const h0 = Hh[r0 | c0] + (Hh[r0 | c1] - Hh[r0 | c0]) * fu;
    return (h0 + (Hh[r1 | c0] + (Hh[r1 | c1] - Hh[r1 | c0]) * fu - h0) * fw) * (1 / 512);
  }
  // ——— Le rendu : de près vers le loin, colonne par colonne, avec un tampon des hauteurs déjà dessinées (et de leur
  // profondeur, pour cacher ce qui passe derrière les montagnes)
  function render(st, t) {
    b32.fill(0); ybuf.fill(RH); zb.fill(1e9); lastZ.fill(-1); cov.fill(1); lastS.fill(-1);
    let stp = 0;
    const sinA = Math.sin(cam.a), cosA = Math.cos(cam.a);
    const hz = RH * HZ + pitch, ch = cam.h, cx = cam.x + OFF, cy = cam.y + OFF;
    const sd = skyImg.data;
    // par colonne : la couleur du ciel juste sous l'horizon (les lointains s'y fondent), et la proximité du soleil
    const yh = clamp(((hz + 0.03 * SC) / RH) * SH, 0, SH - 1) | 0;
    for (let i = 0; i < RW; i++) {
      const sx = Math.min(SW - 1, (((i + 0.5) / RW) * SW) | 0);
      scol[i] = sx;
      const k = (yh * SW + sx) * 4;
      FR[i] = sd[k]; FG[i] = sd[k + 1]; FB[i] = sd[k + 2];
      const d = angleDiff(cam.a - Math.atan((((i + 0.5) / RW) * 2 - 1) * TH), SUN_AZ);
      GL[i] = Math.exp(-d * d * 60);
    }
    const sunPath = (1 - st.low * 0.7) * 0.9;
    const tq = (t * 6) | 0, ts = (t * 90) | 0;
    const mistK = 0.17 + 0.07 * Math.sin(t * 0.05), MT = WL + 5;
    const fx = -sinA, fy = -cosA, rx = cosA * TH, ry = -sinA * TH;
    for (let i = 0; i < RW; i++) { const k = (2 * (i + 0.5)) / RW - 1; dX[i] = fx + rx * k; dY[i] = fy + ry * k; }
    // tout ce qui est plus près que zS reste sous le bas de l'écran (rien autour ne monte assez haut) : on commence là,
    // avec un pas proportionnel à la distance — moins de calcul, et un échantillonnage plus fin là où il se voit
    // (chaque carré de 8×8 devant toi : à sa distance, son plus haut sommet dépasserait-il du bas de l'écran ?)
    let zS = 80;
    const kB = (RH - hz) / SC;
    if (kB > 0.01) {
      for (let by = ((cy - 116) >> 3); by <= ((cy + 116) >> 3); by++) for (let bx = ((cx - 116) >> 3); bx <= ((cx + 116) >> 3); bx++) {
        const ox = bx * 8 + 4 - cx, oy = by * 8 + 4 - cy, fd = ox * fx + oy * fy, lat = ox * cosA - oy * sinA;
        if (fd < -6 || fd - 6 > zS) continue;
        const zb = fd > 6 ? fd - 6 : 0;
        if (Math.abs(lat) > TH * (zb + 12) + 6) continue;
        if (MX[((by & 63) << 6) | (bx & 63)] > ch - kB * zb) zS = zb;
      }
    } else zS = 1.1;
    zS = clamp(zS * 0.95, 1.1, 80);
    let z = zS, dz = Math.max(0.4, z * (GROW - 1));
    while (z < DIST) {
      let px = cx + (fx - rx) * z, py = cy + (fy - ry) * z;
      const ddx = (2 * rx * z) / RW, ddy = (2 * ry * z) / RW;
      px += ddx * 0.5; py += ddy * 0.5;
      const inv = SC / z;
      const fog = z < FOG0 ? 0 : Math.pow((z - FOG0) / (DIST - FOG0), 0.78);
      // l'eau : Fresnel (miroir sous un regard rasant, transparente sous toi), et la rangée du ciel qu'elle reflète
      const td = (ch - WL) / z, ci = td / Math.sqrt(1 + td * td), om = 1 - ci;
      const fres = 0.08 + 0.92 * om * om * om * om * om;
      const rrow = ((hz - td * SC) / RH) * SH;
      const ripA = 0.6 + 2.4 / (1 + z * 0.02);
      const near = z < 150 ? 1 - smoothstep(30, 150, z) : 0;
      const glz = Math.exp(-td * 9) * sunPath;
      // le niveau de détail : au loin, la carte pré-moyennée, et deux niveaux mêlés pour ne rien voir sauter
      let lf = Math.log2(dz * 0.7);
      if (lf < 0) lf = 0;
      let L0 = lf | 0;
      if (L0 > LV - 1) L0 = LV - 1;
      const lfr = lf - L0, two = L0 < LV - 1 && lfr > 0.25 && lfr < 0.75, lt = two ? (lfr - 0.25) * 2 : 0;
      if (!two && L0 < LV - 1 && lfr >= 0.75) L0++;
      const A = lev[L0], B = lev[two ? L0 + 1 : L0];
      const HA = A.H16, HB = B.H16, mA = A.S - 1, mB = B.S - 1, bA = A.b, bB = B.b, sA = 1 / (1 << L0), sB = two ? sA * 0.5 : sA;
      const CL = lt > 0.5 ? B : A, col = CL.col, wmC = CL.wm, lev0 = L0 === 0 && lt <= 0.5;
      // une face raide, vue de près, couvre plus de matière qu'un pas : on y lit la couleur un niveau plus haut (moyennée),
      // sinon chaque colonne pioche un détail différent et la pente se raye
      const Ci = two && lt > 0.5 ? L0 + 1 : L0, DN = Ci < LV - 1 ? lev[Ci + 1] : null, colD = DN ? DN.col : null, mD = DN ? DN.S - 1 : 0, bD = DN ? DN.b : 0, sD = 1 / (2 << Ci);
      for (let i = 0; i < RW; i++, px += ddx, py += ddy) {
        let u = px * sA - 0.5, w = py * sA - 0.5;
        const ui = u | 0, wi = w | 0;
        let fu = u - ui, fw = w - wi;
        let i0 = ((wi & mA) << bA) | (ui & mA), i1 = ((wi & mA) << bA) | ((ui + 1) & mA), i2 = (((wi + 1) & mA) << bA) | (ui & mA), i3 = (((wi + 1) & mA) << bA) | ((ui + 1) & mA);
        let h = HA[i0] + (HA[i1] - HA[i0]) * fu;
        h += (HA[i2] + (HA[i3] - HA[i2]) * fu - h) * fw;
        if (two) {
          u = px * sB - 0.5; w = py * sB - 0.5;
          const uj = u | 0, wj = w | 0, gu = u - uj, gw = w - wj;
          const j0 = ((wj & mB) << bB) | (uj & mB), j1 = ((wj & mB) << bB) | ((uj + 1) & mB), j2 = (((wj + 1) & mB) << bB) | (uj & mB), j3 = (((wj + 1) & mB) << bB) | ((uj + 1) & mB);
          let hb = HB[j0] + (HB[j1] - HB[j0]) * gu;
          hb += (HB[j2] + (HB[j3] - HB[j2]) * gu - hb) * gw;
          h += (hb - h) * lt;
          if (lt > 0.5) { i0 = j0; i1 = j1; i2 = j2; i3 = j3; fu = gu; fw = gw; }
        }
        h *= 1 / 512;
        const syf = (ch - h) * inv + hz, sy = syf | 0;
        let yb = ybuf[i];
        if (sy >= yb) {
          if (lastS[i] === stp) {
            // une crête vient d'être franchie entre deux pas : on regarde entre les deux, là où le vrai faîte se cache
            // (sinon chaque colonne coupe la crête à un pas différent, et la silhouette se fait en dents de scie)
            lastS[i] = -1;
            const zm = z - dz * (0.5 / GROW), sm = (ch - hLev(L0, cx + zm * dX[i], cy + zm * dY[i])) * (SC / zm) + hz;
            if (sm < yb - 0.25 && yb > 0) {
              const nt = sm < 0 ? 0 : sm | 0, c = lastC[i];
              for (let o = nt * RW + i, y = nt; y < yb; y++, o += RW) { b32[o] = c; zb[o] = zm; }
              ybuf[i] = nt; cov[i] = sm < 0 ? 1 : nt + 1 - sm;
            }
          }
          continue;
        }
        const w00 = (1 - fu) * (1 - fw), w10 = fu * (1 - fw), w01 = (1 - fu) * fw, w11 = fu * fw;
        const o0 = i0 << 2, o1 = i1 << 2, o2 = i2 << 2, o3 = i3 << 2;
        let r = col[o0] * w00 + col[o1] * w10 + col[o2] * w01 + col[o3] * w11;
        let g = col[o0 + 1] * w00 + col[o1 + 1] * w10 + col[o2 + 1] * w01 + col[o3 + 1] * w11;
        let b = col[o0 + 2] * w00 + col[o1 + 2] * w10 + col[o2 + 2] * w01 + col[o3 + 2] * w11;
        if (yb - sy > 5 && DN) {
          const u2 = px * sD - 0.5, w2 = py * sD - 0.5, uk = u2 | 0, wk = w2 | 0, hu = u2 - uk, hw = w2 - wk;
          const ra = (wk & mD) << bD, rb = ((wk + 1) & mD) << bD, ca = uk & mD, cb = (uk + 1) & mD;
          const k0 = (ra | ca) << 2, k1 = (ra | cb) << 2, k2 = (rb | ca) << 2, k3 = (rb | cb) << 2;
          const v00 = (1 - hu) * (1 - hw), v10 = hu * (1 - hw), v01 = (1 - hu) * hw, v11 = hu * hw, f = yb - sy > 13 ? 1 : (yb - sy - 5) * 0.125;
          r += (colD[k0] * v00 + colD[k1] * v10 + colD[k2] * v01 + colD[k3] * v11 - r) * f;
          g += (colD[k0 + 1] * v00 + colD[k1 + 1] * v10 + colD[k2 + 1] * v01 + colD[k3 + 1] * v11 - g) * f;
          b += (colD[k0 + 2] * v00 + colD[k1 + 2] * v10 + colD[k2 + 2] * v01 + colD[k3 + 2] * v11 - b) * f;
        }
        let wf = (wmC[i0] * w00 + wmC[i1] * w10 + wmC[i2] * w01 + wmC[i3] * w11) * (1 / 255);
        wf = wf < 0.45 ? 0 : wf > 0.95 ? 1 : (wf - 0.45) * 2;
        const n0 = ((((py | 0) & MASK) << 9) | ((px | 0) & MASK));
        if (near > 0 && lev0 && yb - sy < 5) {
          // le grain de la matière, sous l'aile (pas sur les falaises : il y ferait des stries)
          const gr = 1 + (DT[((((py * 4) | 0) & 255) << 8) | (((px * 4) | 0) & 255)] - 128) * (1 / 128) * GRAIN[MAT[n0]] * near * (yb - sy < 3 ? 1 : 0.5);
          r *= gr; g *= gr; b *= gr;
        }
        if (wf > 0.003) {
          // le ciel dans l'eau, ridé par la houle
          const rp = SIN[(((px * 47 + py * 29) | 0) + ts) & 1023] + 0.7 * SIN[(((py * 41 - px * 33) | 0) - ts) & 1023];
          let rr = rrow + rp * ripA;
          rr = rr < 0 ? 0 : rr > SH - 1 ? SH - 1 : rr;
          const k = (((rr | 0) * SW) + scol[i]) << 2, F = fres * wf;
          r += (sd[k] - r) * F; g += (sd[k + 1] - g) * F; b += (sd[k + 2] - b) * F;
          // le chemin du soleil : un reflet chaud, et des paillettes qui scintillent, sauf dans l'ombre des montagnes
          const gl = GL[i] * glz;
          if (gl > 0.004) {
            const lit = SUN0[n0] * (1 / 255) * gl * wf;
            let hs = Math.imul((px * 3) | 0, 374761393) + Math.imul((py * 3) | 0, 668265263) + Math.imul(tq, 1274126177);
            hs = Math.imul(hs ^ (hs >>> 13), 1103515245);
            const sp = ((hs >>> 16) & 255) > 246 ? 1 : 0;
            r += (120 + sp * 255) * lit; g += (62 + sp * 200) * lit; b += (54 + sp * 160) * lit;
          }
          // l'écume, là où la houle se brise sur le rivage
          if (near > 0) {
            const qu = px - 0.5, qw = py - 0.5, xu = qu | 0, yw = qw | 0, au = qu - xu, aw = qw - yw;
            const ra = (yw & MASK) << 9, rb = ((yw + 1) & MASK) << 9, ca = xu & MASK, cb = (xu + 1) & MASK;
            const s0 = SHORE[ra | ca] + (SHORE[ra | cb] - SHORE[ra | ca]) * au, so = s0 + (SHORE[rb | ca] + (SHORE[rb | cb] - SHORE[rb | ca]) * au - s0) * aw;
            if (so > 1) {
              const fw2 = so * (1 / 255) * (0.5 + 0.5 * SIN[((so * 5) | 0) + ts * 3 & 1023]) * near * 0.55 * wf;
              r += (196 - r) * fw2; g += (186 - g) * fw2; b += (226 - b) * fw2;
            }
          }
        }
        if (wf > 0 && h < MT) {
          // la brume, qui dort sur la mer (pas sur les pentes : elle y ferait des stries)
          let mk = (MT - h) * (1 / 5);
          if (mk > 1) mk = 1;
          mk *= wf * mistK * (0.6 + 0.4 * SIN[(((px * 5 + py * 3) | 0) + (ts >> 2)) & 1023]);
          r += (FR[i] * 0.85 + 34 - r) * mk; g += (FG[i] * 0.85 + 28 - g) * mk; b += (FB[i] * 0.85 + 46 - b) * mk;
        }
        r += (FR[i] - r) * fog; g += (FG[i] - g) * fog; b += (FB[i] - b) * fog;
        const R8 = r < 0 ? 0 : r > 255 ? 255 : r | 0, G8 = g < 0 ? 0 : g > 255 ? 255 : g | 0, B8 = b < 0 ? 0 : b > 255 ? 255 : b | 0;
        const top = sy < 0 ? 0 : sy, lz = lastZ[i];
        // les silhouettes sans marches : le pixel du faîte n'est couvert qu'en partie ; ce qui paraît derrière (une
        // autre crête, plus loin — pas la suite de la même pente) s'y mêle
        const cv = cov[i], cont = lz > 0 && z - lz < dz * 2.2;
        if (cv < 1 && yb < RH && !cont) {
          const q0 = yb * RW + i, pc = b32[q0], kf = 1 - cv;
          const pr = pc & 255, pg = (pc >> 8) & 255, pb = (pc >> 16) & 255;
          b32[q0] = 0xff000000 | ((pb + (B8 - pb) * kf) << 16) | ((pg + (G8 - pg) * kf) << 8) | (pr + (R8 - pr) * kf);
        }
        cov[i] = sy < 0 ? 1 : sy + 1 - syf;
        if (cont && (wf > 0) !== lastW[i] && yb < RH) {
          // le rivage tombe entre deux pas : on le cherche (trois dichotomies), et ce qui était devant (l'eau, ou la grève)
          // monte jusqu'à lui — sinon, au pied des falaises, chaque colonne s'arrête à un pas différent : un peigne
          const wasW = lastW[i];
          let za = lz, zc = z;
          for (let it = 0; it < 3; it++) { const zm = (za + zc) * 0.5; if ((hLev(L0, cx + zm * dX[i], cy + zm * dY[i]) > WL + 0.1) === wasW) zc = zm; else za = zm; }
          const zx = (za + zc) * 0.5, syc = (ch - WL) * (SC / zx) + hz;
          let y0 = Math.ceil(syc);
          if (y0 < top) y0 = top;
          if (y0 < yb) { const c = lastC[i]; for (let q = y0 * RW + i, y = y0; y < yb; y++, q += RW) { b32[q] = c; zb[q] = zx; } yb = y0; }
        }
        let o = top * RW + i;
        if (yb - top > 2 && cont && (wf > 0) === lastW[i]) {
          // une pente qui nous fait face : on dégrade de la couleur d'en dessous à la sienne, sans marches
          const pc = lastC[i], pr = pc & 255, pg = (pc >> 8) & 255, pb = (pc >> 16) & 255, nn = yb - top, kk = 1 / nn;
          for (let y = 0; y < nn; y++, o += RW) {
            const f = y * kk;
            b32[o] = 0xff000000 | ((B8 + (pb - B8) * f) << 16) | ((G8 + (pg - G8) * f) << 8) | (R8 + (pr - R8) * f);
            zb[o] = z;
          }
        } else {
          const p32 = 0xff000000 | (B8 << 16) | (G8 << 8) | R8;
          for (let y = top; y < yb; y++, o += RW) { b32[o] = p32; zb[o] = z; }
        }
        ybuf[i] = top; lastZ[i] = z; lastW[i] = wf > 0; lastC[i] = 0xff000000 | (B8 << 16) | (G8 << 8) | R8; lastS[i] = stp + 1;
      }
      stp++;
      z += dz;
      dz *= z < 280 ? GROW : GROW + 0.008; // au loin, dans la brume, le pas s'allonge
    }
    for (let i = 0; i < RW; i++) {
      const yb = ybuf[i];
      if (yb < RH && cov[i] < 1) { const q0 = yb * RW + i; b32[q0] = (b32[q0] & 0xffffff) | (((cov[i] * 255) | 0) << 24); }
    }
    octx.putImageData(img, 0, 0);
    return hz;
  }
  const fogAt = z => (z < FOG0 ? 0 : Math.min(1, Math.pow((z - FOG0) / (DIST - FOG0), 0.78)));

  // Projeter un point du monde sur l'écran (repère de la caméra : devant = (−sin a, −cos a)) ; coordonnées du cadre
  // de la caméra (avant le roulis), en pixels d'écran
  function project(wx, wy, wh, hz) {
    let dx = wx - cam.x, dy = wy - cam.y;
    // le monde est un tore : on prend le chemin le plus court
    dx -= Math.round(dx / MAP) * MAP; dy -= Math.round(dy / MAP) * MAP;
    const fz = -Math.sin(cam.a) * dx - Math.cos(cam.a) * dy, fx = Math.cos(cam.a) * dx - Math.sin(cam.a) * dy;
    if (fz < 2) return null;
    return { x: (RW / 2 + (fx / fz) * FX) * (W / RW), y: ((cam.h - wh) * SC / fz + hz) * (H / RH), z: fz, d: Math.hypot(dx, dy), k: (SC / fz) * (H / RH) };
  }
  // l'inverse : un point de l'écran, à une profondeur donnée, devient un point du monde
  function unproject(sx, sy, fz, hz) {
    const fx = ((sx * (RW / W) - RW / 2) / FX) * fz;
    const wh = cam.h - ((sy * (RH / H) - hz) * fz) / SC;
    const fwx = -Math.sin(cam.a), fwy = -Math.cos(cam.a), rx = Math.cos(cam.a), ry = -Math.sin(cam.a);
    return { x: cam.x + fwx * fz + rx * fx, y: cam.y + fwy * fz + ry * fx, h: wh };
  }
  // ce point est-il caché par une montagne plus proche ?
  function hidden(x, y, z) {
    const xr = (x * (RW / W)) | 0, yr = (y * (RH / H)) | 0;
    if (xr < 0 || xr >= RW || yr < 0 || yr >= RH) return false;
    return zb[yr * RW + xr] < z * 0.97 - 1.5;
  }

  function spawnLantern(near, x, y, h) {
    const a = cam.a + (Math.random() - 0.5) * 1.6, d = near ? 20 + Math.random() * 60 : 60 + Math.random() * 260;
    const lx = x ?? cam.x - Math.sin(a) * d, ly = y ?? cam.y - Math.cos(a) * d;
    lanterns.push({ x: lx, y: ly, h: h ?? groundAt(lx, ly) + 2, vh: 3 + Math.random() * 4, ph: Math.random() * TAU, hue: Math.random(), vis: 1 });
  }
  for (let i = 0; i < Math.round(44 * q); i++) { spawnLantern(false); lanterns[i].h += Math.random() * 120; }
  for (let i = 0; i < 14; i++) { const a = Math.random() * TAU, d = 30 + Math.random() * 160; seeds.push({ x: cam.x + Math.cos(a) * d, y: cam.y + Math.sin(a) * d, h: cam.h + (Math.random() - 0.5) * 50, ph: Math.random() * TAU, rot: Math.random() * TAU }); }

  // ——— Les oiseaux : la volée de grues
  const wrapD = d => d - Math.round(d / MAP) * MAP;
  function spawnVolee() {
    const fwx = -Math.sin(cam.a), fwy = -Math.cos(cam.a), rx = Math.cos(cam.a), ry = -Math.sin(cam.a);
    volee.life = 0; volee.turn = 0; volee.glide = 0; volee.gT = 5 + Math.random() * 5;
    if (Math.random() < 0.5) {
      // l'escorte : elle arrive de derrière toi, un peu plus haut, et te dépasse doucement
      const side = Math.random() < 0.5 ? -1 : 1;
      volee.mode = 'escort'; volee.side = side;
      volee.x = cam.x - fwx * 20 + rx * side * 34; volee.y = cam.y - fwy * 20 + ry * side * 34;
      volee.h = cam.h + 4 + Math.random() * 5; volee.a = cam.a; volee.sp = cam.speed + 14;
    } else {
      // la traversée : elle passe au loin, en travers de ta route
      const off = (Math.random() < 0.5 ? -1 : 1) * (0.3 + Math.random() * 0.3), d = 185 + Math.random() * 45, a = cam.a + off;
      volee.mode = 'cross';
      volee.x = cam.x - Math.sin(a) * d; volee.y = cam.y - Math.cos(a) * d;
      volee.a = cam.a - Math.sign(off) * (0.75 + Math.random() * 0.5);
      volee.h = Math.max(cam.h + 3 + Math.random() * 12, groundAt(volee.x, volee.y) + 30);
      volee.sp = 26 + Math.random() * 6;
    }
    volee.x = ((volee.x % MAP) + MAP) % MAP; volee.y = ((volee.y % MAP) + MAP) % MAP;
    const vx = -Math.sin(volee.a), vy = -Math.cos(volee.a), wx = Math.cos(volee.a), wy = -Math.sin(volee.a);
    for (const g of grues) { g.ox = -vx * g.rank * 4.8 + wx * g.side * g.rank * 3.5; g.oy = -vy * g.rank * 4.8 + wy * g.side * g.rank * 3.5; g.oh = g.rank * 0.35; g.g = 0; g.gw = 0; g.vis = 0; }
  }
  function updateVolee(dt, t) {
    if (!volee.on) { volee.wait -= dt; if (volee.wait < 0) { spawnVolee(); volee.on = true; } return; }
    volee.life += dt;
    if (volee.mode === 'escort') {
      // elle te rattrape, puis vole à ton côté, un peu devant (on la voit de trois quarts : le cou, les ailes qui
      // battent), à ton cap et à ta vitesse ; enfin elle s'en va. Sa place est tenue par rapport à toi.
      const cfx = -Math.sin(cam.a), cfy = -Math.cos(cam.a), crx = Math.cos(cam.a), cry = -Math.sin(cam.a), ahead = Math.min(40, -18 + volee.life * 20);
      const ex = wrapD(cam.x + cfx * ahead + crx * volee.side * 22 - volee.x), ey = wrapD(cam.y + cfy * ahead + cry * volee.side * 22 - volee.y);
      volee.x = (((volee.x + (cfx * cam.speed + ex * 1.4) * dt) % MAP) + MAP) % MAP;
      volee.y = (((volee.y + (cfy * cam.speed + ey * 1.4) * dt) % MAP) + MAP) % MAP;
      volee.a += angleDiff(cam.a, volee.a) * Math.min(1, dt * 1.5);
      volee.sp = cam.speed;
      if (volee.life > 26) { volee.mode = 'away'; volee.turn = (Math.random() < 0.5 ? -1 : 1) * 0.3; }
    } else {
      volee.a += (Math.sin(volee.life * 0.13 + volee.x) * 0.035 + volee.turn) * dt;
      volee.x = (((volee.x - Math.sin(volee.a) * volee.sp * dt) % MAP) + MAP) % MAP;
      volee.y = (((volee.y - Math.cos(volee.a) * volee.sp * dt) % MAP) + MAP) % MAP;
    }
    // l'altitude : au-dessus des crêtes qui viennent (et un peu au-dessus de toi quand elle t'escorte)
    const fx = -Math.sin(volee.a), fy = -Math.cos(volee.a);
    const gA = Math.max(groundAt(volee.x, volee.y), groundAt(volee.x + fx * 30, volee.y + fy * 30), groundAt(volee.x + fx * 60, volee.y + fy * 60));
    const want = Math.max(gA + 24, volee.mode === 'escort' ? cam.h + 4 : volee.mode === 'away' ? volee.h + 6 : volee.h);
    volee.h += (want - volee.h) * Math.min(1, dt * (volee.mode === 'escort' ? 1.6 : 0.7));
    // battre, puis planer : la volée alterne, et chaque rang suit le précédent avec un temps de retard
    volee.gT -= dt;
    if (volee.gT < 0) { volee.glide = volee.glide ? 0 : 1; volee.gT = volee.glide ? 3 + Math.random() * 3 : 7 + Math.random() * 8; }
    const dx = wrapD(volee.x - cam.x), dy = wrapD(volee.y - cam.y), fz = -Math.sin(cam.a) * dx - Math.cos(cam.a) * dy, d = Math.hypot(dx, dy);
    if (d > 520 || (volee.mode !== 'escort' && fz < -90) || volee.life > 80) { volee.on = false; volee.wait = 10 + Math.random() * 16; return; }
    // chaque grue tient sa place dans le V, avec un peu de jeu, et bat des ailes à son propre rythme
    const wx = Math.cos(volee.a), wy = -Math.sin(volee.a), k = Math.min(1, dt * 1.8);
    for (const g of grues) {
      const tx = -fx * g.rank * 4.8 + wx * g.side * g.rank * 3.5 + Math.sin(t * 0.45 + g.jx) * 0.6, ty = -fy * g.rank * 4.8 + wy * g.side * g.rank * 3.5 + Math.cos(t * 0.4 + g.jx) * 0.6;
      g.ox += (tx - g.ox) * k; g.oy += (ty - g.oy) * k; g.oh += (g.rank * 0.35 + Math.sin(t * 0.55 + g.jy) * 0.6 - g.oh) * k;
      if (g.gw !== volee.glide) { g.lag += dt; if (g.lag > g.rank * 0.28) { g.gw = volee.glide; g.lag = 0; } }
      g.g += (g.gw - g.g) * Math.min(1, dt * 1.4);
      g.ph += g.fq * dt * (1 - g.g * 0.92);
    }
    // de temps en temps, leurs appels : deux notes rauques qui glissent, d'une grue à l'autre
    volee.call -= dt;
    if (volee.call < 0) {
      volee.call = 4 + Math.random() * 7;
      if (d < 150 && fz > 0) {
        const pan = clamp((Math.cos(cam.a) * dx - Math.sin(cam.a) * dy) / Math.max(20, fz), -0.9, 0.9), v = 0.026 * (1 - d / 150);
        audio.sweep({ from: 640, to: 520, dur: 0.15, vel: v, type: 'triangle', send: 0.7, pan });
        audio.sweep({ from: 720, to: 560, dur: 0.22, vel: v * 0.8, type: 'triangle', send: 0.7, pan: pan * 0.8, at: 0.21 });
      }
    }
  }
  // ——— La murmuration : quelques dizaines d'étourneaux, en coordonnées autour de leur cœur (qui dérive)
  function updateMurm(dt, t) {
    if (!murm.on) {
      murm.wait -= dt;
      if (murm.wait < 0) {
        const a = cam.a + (Math.random() < 0.5 ? -1 : 1) * (0.12 + Math.random() * 0.38), d = 195 + Math.random() * 40;
        murm.x = (((cam.x - Math.sin(a) * d) % MAP) + MAP) % MAP; murm.y = (((cam.y - Math.cos(a) * d) % MAP) + MAP) % MAP;
        murm.h = Math.max(groundAt(murm.x, murm.y) + 36, cam.h + Math.random() * 14);
        murm.on = true; murm.t = Math.random() * 60; murm.vis = 0;
        for (const b of etou) { b.x = b.u * 9; b.y = b.v * 9; b.h = b.w * 4; b.vx = b.vy = b.vh = 0; }
      }
      return;
    }
    murm.t += dt;
    murm.a += dt * 0.22;
    // le cœur dérive en lentes boucles, et le nuage va du même côté que toi (il reste plus longtemps en vue)
    const mv = cam.speed * 0.62;
    murm.x = (((murm.x + (Math.cos(murm.a) * 5 - Math.sin(cam.a) * mv) * dt) % MAP) + MAP) % MAP; murm.y = (((murm.y + (Math.sin(murm.a) * 5 - Math.cos(cam.a) * mv) * dt) % MAP) + MAP) % MAP;
    murm.h += (Math.max(groundAt(murm.x, murm.y) + 34, murm.h) - murm.h) * Math.min(1, dt);
    const dx = wrapD(murm.x - cam.x), dy = wrapD(murm.y - cam.y), d = Math.hypot(dx, dy), fz = -Math.sin(cam.a) * dx - Math.cos(cam.a) * dy;
    if (fz < -60 || murm.t > 200) { murm.on = false; murm.wait = 8 + Math.random() * 14; return; }
    // la forme qui respire : étirée, aplatie, tournée, et parcourue de plis
    const T = murm.t, R0 = 11;
    const sx = 1 + 0.75 * Math.sin(T * 0.13), sy = 1 + 0.6 * Math.sin(T * 0.17 + 1.3), sh = 0.42 + 0.28 * Math.sin(T * 0.11 + 2.1);
    const ct = Math.cos(T * 0.21), st = Math.sin(T * 0.21);
    // toi, vu du cœur du nuage : un prédateur — là où tu passes, le nuage s'ouvre
    const px = -dx, py = -dy, ph = cam.h - murm.h;
    const k2 = 7, k1 = 5; // un ressort amorti : chacun rejoint sa place sans osciller
    for (const b of etou) {
      let x = b.u * sx * R0 + Math.sin(b.v * 2.2 + T * 0.5) * 2.6, y = b.v * sy * R0 + Math.sin(b.u * 2 - T * 0.43) * 2.6;
      const h = b.w * sh * R0 + Math.sin(b.u * 1.6 + b.v * 1.1 + T * 0.62) * 1.8;
      let tx = x * ct - y * st, ty = x * st + y * ct, th = h;
      const qx = tx - px, qy = ty - py, qh = th - ph, q = Math.hypot(qx, qy, qh);
      if (q < 34) { const f = ((34 - q) / Math.max(1, q)) * 0.9; tx += qx * f; ty += qy * f; th += qh * f; }
      b.vx += ((tx - b.x) * k2 - b.vx * k1) * dt; b.vy += ((ty - b.y) * k2 - b.vy * k1) * dt; b.vh += ((th - b.h) * k2 - b.vh * k1) * dt;
      b.x += b.vx * dt; b.y += b.vy * dt; b.h += b.vh * dt;
      b.ph += dt * 7.8;
    }
    // le bruissement de mille ailes, quand tu passes tout près
    murm.hush -= dt;
    if (d < 70 && murm.hush < 0) { murm.hush = 3 + Math.random() * 3; audio.noise({ freq: 1400, q: 0.6, dur: 1.6, vel: 0.02 * (1 - d / 70), type: 'bandpass', sweep: 0.4 }); }
  }
  // ——— Frôler l'eau : des gouttes jaillissent sous toi et retombent
  const spray = [];

  function update(dt, t) {
    clock += dt;
    updateVolee(dt, t);
    updateMurm(dt, t);
    dreamT += dt;
    // le pilotage : la main tire vers la gauche ou la droite, plus haut ou plus bas
    let turnIn = 0, climb = 0;
    const ground0 = groundAt(cam.x, cam.y);
    if (input.inside || input.down) { turnIn = clamp((input.x - W / 2) / (W * 0.4), -1, 1); climb = clamp((H * 0.5 - input.y) / (H * 0.4), -1, 1); }
    else { turnIn = Math.sin(t * 0.07) * 0.35; climb = clamp((ground0 + 46 - cam.h) / 30, -0.5, 0.5) + Math.sin(t * 0.05) * 0.15; } // le rêveur garde son altitude de croisière
    if (keys.left) turnIn = -1; if (keys.right) turnIn = 1; if (keys.up) climb = 1; if (keys.down) climb = -1;
    cam.turn += (turnIn - cam.turn) * Math.min(1, dt * 2.5);
    cam.a -= cam.turn * 0.9 * dt;
    const want = input.down && longHold ? 95 : 46;
    cam.speed += (want - cam.speed) * Math.min(1, dt * 1.5);
    const vx = -Math.sin(cam.a) * cam.speed * dt, vy = -Math.cos(cam.a) * cam.speed * dt;
    cam.x = (((cam.x + vx) % MAP) + MAP) % MAP; cam.y = (((cam.y + vy) % MAP) + MAP) % MAP; cam.travel += Math.hypot(vx, vy);
    // le relief qui vient : sous toi, et sur ta route (un sommet lointain compte un peu moins : on a le temps de monter)
    const fwx = -Math.sin(cam.a), fwy = -Math.cos(cam.a);
    let ground = groundAt(cam.x, cam.y);
    for (const d of [10, 22, 36, 52]) ground = Math.max(ground, groundAt(cam.x + fwx * d, cam.y + fwy * d) - d * 0.1);
    const clear = ground <= WL + 0.01 ? 2.2 : 6.5; // au-dessus de l'eau, on peut la frôler
    // en piqué, la descente s'adoucit à l'approche du sol : on frôle l'eau ou la pente, on n'y entre jamais
    if (climb < 0) climb *= smoothstep(0, 16, cam.h - ground - clear);
    cam.h = Math.min(210, cam.h + climb * 38 * dt); // monter, descendre : la main règle la vitesse verticale
    if (cam.h < ground + clear) cam.h += (ground + clear - cam.h) * Math.min(1, dt * 6); // on se cabre avant le relief
    // et quoi qu'il arrive : jamais sous la surface de l'eau, jamais dans la colline
    const floor = Math.max(WL + 1.4, groundAt(cam.x, cam.y) + 2.6);
    if (cam.h < floor) cam.h = floor;
    skim = ground <= WL + 0.01 ? clamp(1 - (cam.h - WL - 1.4) / 4, 0, 1) : 0;
    // près du relief, le regard se relève : on frôle les crêtes sans jamais fixer le sol
    const near = clamp((cam.h - ground - clear) / 24, 0, 1);
    pitch += ((climb * RH * 0.12 * (climb < 0 ? near : 1)) - pitch) * Math.min(1, dt * 2);
    audio.setNoiseLevel(0.01 + cam.speed * 0.0003);

    // secrets d'avant : frôler l'eau, retrouver l'Arbre, faire le tour du tore
    const overWater = groundAt(cam.x, cam.y) <= WL + 0.01;
    lowT = overWater && cam.h - WL < 4.5 ? lowT + dt : 0;
    if (lowT > 2.5) secrets.find('rasemottes');
    let bdx = beacon.x - cam.x, bdy = beacon.y - cam.y;
    bdx -= Math.round(bdx / MAP) * MAP; bdy -= Math.round(bdy / MAP) * MAP;
    if (Math.hypot(bdx, bdy) < 26) secrets.find('phare');
    let sdx = cam.x - cam.sx, sdy = cam.y - cam.sy;
    sdx -= Math.round(sdx / MAP) * MAP; sdy -= Math.round(sdy / MAP) * MAP;
    if (cam.travel > 480 && Math.hypot(sdx, sdy) < 22) secrets.find('tore');
    // secrets du rêve : rêver longtemps, voir le ciel devenir miroir, nager près d'une baleine
    if (dreamT > 90) secrets.find('paradoxal');
    mirrorK += ((cam.h > 168 ? 1 : 0) - mirrorK) * Math.min(1, dt * 1.2);
    mirrorT = mirrorK > 0.9 ? mirrorT + dt : 0;
    if (mirrorT > 2) secrets.find('lucide');
    for (const w of whales) {
      w.a += w.w * dt;
      const wx = w.cx + Math.cos(w.a) * w.rad, wy = w.cy + Math.sin(w.a) * w.rad;
      let dx = wx - cam.x, dy = wy - cam.y;
      dx -= Math.round(dx / MAP) * MAP; dy -= Math.round(dy / MAP) * MAP;
      if (Math.hypot(dx, dy) < 50 && Math.abs(cam.h - w.h) < 50 && t - whaleSang > 9) {
        whaleSang = t;
        // le chant : de longues glissades graves, qui se répondent
        audio.sweep({ from: 180, to: 95, dur: 2.6, vel: 0.07, type: 'sine', send: 0.85 });
        audio.sweep({ from: 120, to: 240, dur: 2.2, vel: 0.05, type: 'triangle', send: 0.85, at: 2.4 });
        audio.sweep({ from: 300, to: 140, dur: 3, vel: 0.04, type: 'sine', send: 0.9, at: 4.4 });
        secrets.find('baleine');
      }
    }
    // les lanternes montent ; trop hautes ou trop loin, elles renaissent devant toi
    for (let i = lanterns.length - 1; i >= 0; i--) {
      const l = lanterns[i];
      l.h += l.vh * dt;
      if (l.wish) {
        // la lanterne à vœu t'accompagne un moment (le temps qu'on lise), puis tu la laisses derrière toi
        l.wish.t += dt;
        const follow = 1 - smoothstep(3.5, 6, l.wish.t);
        if (follow > 0) {
          l.x += -Math.sin(cam.a) * cam.speed * dt * follow; l.y += -Math.cos(cam.a) * cam.speed * dt * follow;
          l.h += (cam.h - 7 + l.wish.t * 1.6 - l.h) * Math.min(1, dt * 1.6) * follow;
        }
      }
      l.x += Math.sin(t * 0.3 + l.ph) * 1.2 * dt;
      let dx = l.x - cam.x, dy = l.y - cam.y;
      dx -= Math.round(dx / MAP) * MAP; dy -= Math.round(dy / MAP) * MAP;
      if (l.h > 260 || Math.hypot(dx, dy) > 360) { lanterns.splice(i, 1); if (lanterns.length < 44 * q) spawnLantern(false); }
    }
    for (const s of seeds) {
      s.x += 4 * dt; s.y += Math.sin(t * 0.2 + s.ph) * 2 * dt; s.h += Math.sin(t * 0.4 + s.ph) * 3 * dt; s.rot += dt * 0.2;
      let dx = s.x - cam.x, dy = s.y - cam.y;
      dx -= Math.round(dx / MAP) * MAP; dy -= Math.round(dy / MAP) * MAP;
      if (Math.hypot(dx, dy) > 220) { const a = cam.a + (Math.random() - 0.5) * 1.4, d = 120 + Math.random() * 80; s.x = cam.x - Math.sin(a) * d; s.y = cam.y - Math.cos(a) * d; s.h = cam.h + (Math.random() - 0.5) * 50; }
    }
    for (const b of bubbles) { b.y -= b.vy * dt; b.x += (Math.sin(t * 0.6 + b.ph) * 10 + cam.turn * 60) * dt; if (b.y < -40 || b.x < -60 || b.x > W + 60) { b.y = H + 30; b.x = Math.random() * W; } }
    if (Math.random() < dt * 0.25 && falling.length < 3) falling.push({ x: Math.random() * W, y: Math.random() * H * 0.25, vx: 160 + Math.random() * 160, vy: 80 + Math.random() * 60, age: 0, hue: Math.random() * 360 });
    for (let i = falling.length - 1; i >= 0; i--) { const f = falling[i]; f.age += dt; f.x += f.vx * dt; f.y += f.vy * dt; if (f.age > 1.6) falling.splice(i, 1); }

    for (const c of clouds) c.az += c.drift * dt * 10;
    if (t - lastLabel > 0.5) {
      lastLabel = t;
      const cap = Math.round((((-cam.a * 180) / Math.PI) % 360 + 360) % 360);
      api.label(mirrorK > 0.6 ? 'le ciel est un miroir' : `cap ${cap}° · ${Math.round((cam.h - WL) * 14)} m`);
    }
  }

  // ——— Les êtres du ciel
  // la baleine à bosse : un long corps sombre au ventre pâle et sillonné, de très longues nageoires, une caudale
  // dentelée, des tubercules sur la tête, et ses points de lumière comme ceux des bêtes des abysses
  function drawWhale(ctx, x, y, L, f, t, alpha) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(f, 1);
    ctx.globalAlpha = alpha;
    const tail = Math.sin(t * 1.1) * L * 0.07, flap = Math.sin(t * 0.8 + 1);
    const fin = (far) => {
      // une nageoire pectorale très longue, en lame recourbée, blanche sur son bord d'attaque bosselé
      ctx.save();
      ctx.translate(L * 0.2, L * 0.07);
      ctx.rotate((far ? 0.35 : 0.62) + flap * 0.16);
      ctx.fillStyle = far ? '#1c1d4c' : '#2c2a68';
      ctx.beginPath();
      ctx.moveTo(-L * 0.035, 0);
      ctx.bezierCurveTo(-L * 0.07, L * 0.09, -L * 0.065, L * 0.22, -L * 0.022, L * 0.335);
      ctx.quadraticCurveTo(-L * 0.008, L * 0.36, 0, L * 0.33);
      ctx.bezierCurveTo(-L * 0.004, L * 0.22, L * 0.03, L * 0.1, L * 0.05, 0);
      ctx.closePath();
      ctx.fill();
      if (!far) {
        ctx.strokeStyle = 'rgba(214,206,240,0.85)'; ctx.lineWidth = Math.max(0.8, L * 0.012);
        ctx.beginPath(); ctx.moveTo(-L * 0.035, 0); ctx.bezierCurveTo(-L * 0.07, L * 0.09, -L * 0.065, L * 0.22, -L * 0.022, L * 0.335); ctx.stroke();
        ctx.fillStyle = 'rgba(214,206,240,0.85)';
        for (let k = 1; k < 6; k++) { const tt = k / 6, u = 1 - tt; const bx = u * u * u * -0.035 + 3 * u * u * tt * -0.07 + 3 * u * tt * tt * -0.065 + tt * tt * tt * -0.022, by = 3 * u * u * tt * 0.09 + 3 * u * tt * tt * 0.22 + tt * tt * tt * 0.335; ctx.beginPath(); ctx.arc(bx * L, by * L, Math.max(0.7, L * 0.009), 0, TAU); ctx.fill(); }
      }
      ctx.restore();
    };
    fin(true);
    const body = ctx.createLinearGradient(0, -L * 0.15, 0, L * 0.13);
    body.addColorStop(0, '#161b46'); body.addColorStop(0.5, '#2a2a66'); body.addColorStop(0.78, '#5a4f92'); body.addColorStop(1, '#a898d0');
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.moveTo(L * 0.52, -L * 0.01);
    ctx.bezierCurveTo(L * 0.5, -L * 0.09, L * 0.3, -L * 0.14, L * 0.08, -L * 0.135);
    ctx.bezierCurveTo(-L * 0.12, -L * 0.125, -L * 0.3, -L * 0.07, -L * 0.43, -L * 0.015 + tail * 0.5);
    ctx.lineTo(-L * 0.47, tail * 0.9);
    ctx.bezierCurveTo(-L * 0.3, L * 0.06, -L * 0.1, L * 0.125, L * 0.12, L * 0.115);
    ctx.bezierCurveTo(L * 0.32, L * 0.105, L * 0.46, L * 0.065, L * 0.52, -L * 0.01);
    ctx.fill();
    // les sillons de la gorge
    ctx.strokeStyle = 'rgba(232,222,255,0.2)'; ctx.lineWidth = Math.max(0.5, L * 0.004);
    for (let k = 0; k < 7; k++) { const yy = L * (0.03 + k * 0.012); ctx.beginPath(); ctx.moveTo(L * (0.47 - k * 0.012), yy - L * 0.025); ctx.quadraticCurveTo(L * 0.28, yy + L * 0.01, L * (0.02 + k * 0.015), yy); ctx.stroke(); }
    // la petite dorsale, et la caudale dentelée
    ctx.fillStyle = '#1e2154';
    ctx.beginPath(); ctx.moveTo(-L * 0.2, -L * 0.1); ctx.quadraticCurveTo(-L * 0.24, -L * 0.15, -L * 0.29, -L * 0.085); ctx.fill();
    const fx = -L * 0.47, fy = tail * 0.9;
    ctx.fillStyle = '#232463';
    ctx.beginPath();
    ctx.moveTo(fx, fy);
    ctx.bezierCurveTo(fx - L * 0.03, fy - L * 0.06, fx - L * 0.1, fy - L * 0.13, fx - L * 0.15, fy - L * 0.13 + tail * 0.4);
    for (let k = 1; k <= 4; k++) ctx.lineTo(fx - L * (0.15 - k * 0.012) + (k % 2) * L * 0.006, fy - L * (0.13 - k * 0.028) + tail * 0.4 * (1 - k / 4));
    ctx.quadraticCurveTo(fx - L * 0.07, fy - L * 0.01, fx - L * 0.085, fy);
    ctx.quadraticCurveTo(fx - L * 0.07, fy + L * 0.01, fx - L * 0.1, fy + L * 0.025);
    for (let k = 1; k <= 4; k++) ctx.lineTo(fx - L * (0.1 + k * 0.012) - (k % 2) * L * 0.006, fy + L * (0.025 + k * 0.026) - tail * 0.4 * (k / 4));
    ctx.bezierCurveTo(fx - L * 0.1, fy + L * 0.11, fx - L * 0.03, fy + L * 0.06, fx, fy);
    ctx.fill();
    fin(false);
    // l'œil, la commissure, les tubercules
    ctx.fillStyle = 'rgba(20,20,50,0.85)';
    ctx.beginPath(); ctx.arc(L * 0.33, -L * 0.005, Math.max(1, L * 0.012), 0, TAU); ctx.fill();
    ctx.strokeStyle = 'rgba(20,20,50,0.5)'; ctx.lineWidth = Math.max(0.6, L * 0.005);
    ctx.beginPath(); ctx.moveTo(L * 0.52, -L * 0.005); ctx.quadraticCurveTo(L * 0.42, L * 0.03, L * 0.34, L * 0.02); ctx.stroke();
    ctx.fillStyle = 'rgba(160,150,210,0.45)';
    for (let k = 0; k < 7; k++) { ctx.beginPath(); ctx.arc(L * (0.36 + k * 0.022), -L * (0.07 - k * 0.008) + Math.sin(k * 2.3) * L * 0.006, Math.max(0.6, L * 0.006), 0, TAU); ctx.fill(); }
    ctx.globalCompositeOperation = 'lighter';
    const sp = glow([120, 230, 255], 12), sp2 = glow([255, 150, 210], 12);
    for (let k = 0; k < 11; k++) drawGlow(ctx, k % 3 ? sp : sp2, L * (0.3 - k * 0.065), -L * 0.04 + Math.sin(k * 1.7) * L * 0.03, L * 0.035, alpha * (0.55 + 0.45 * Math.sin(t * 2 + k)));
    ctx.restore();
  }
  // un point du monde, donné relativement à toi (dx, dy) et par sa hauteur, sur l'écran (repère de la caméra) ;
  // faux s'il est derrière toi. PK : combien de pixels fait une unité du monde à cette distance.
  let PX = 0, PY = 0, PK = 0, PZ = 0;
  function pj(dx, dy, wh, hz, sA, cA) {
    const fz = -sA * dx - cA * dy;
    if (fz < 0.8) return false;
    const fx = cA * dx - sA * dy;
    PX = (RW / 2 + (fx / fz) * FX) * (W / RW); PY = ((cam.h - wh) * SC / fz + hz) * (H / RH); PK = (SC / fz) * (H / RH); PZ = fz;
    return true;
  }
  // une grue, vue d'où tu es : un squelette d'aile projeté point par point. L'abaissée (58 % du cycle) est longue et
  // appuyée ; à la remontée, la main se replie au poignet ; en plané, les ailes restent tendues, en léger dièdre.
  // L'aile a un bord d'attaque arrondi, un bras large (les rémiges secondaires) et une main qui s'ouvre en doigts.
  const gp = new Float32Array(96);
  // le profil de l'aile, de l'épaule à la pointe, puis le bord de fuite et ses doigts : [le long du bras/de la main
  // (0 = épaule, 1 = poignet, 2 = pointe), avancée (en fraction de l'envergure), retrait vers l'arrière de la pointe]
  const WING = [[0, 0.13], [0.5, 0.13], [1, 0.075], [1.5, 0.03], [2, -0.02], [1.93, -0.11], [1.86, -0.08], [1.8, -0.15], [1.72, -0.12], [1.64, -0.19], [1.5, -0.18], [1, -0.25], [0.5, -0.27], [0, -0.21]];
  function drawGrue(ctx, g, dx, dy, wh, a, alpha, sunD, low, hz, sA, cA) {
    const c = g.ph % 1, e = u => u * u * (3 - 2 * u);
    let al, be;
    if (c < 0.58) { al = 0.8 - 1.28 * e(c / 0.58); be = 0.18 * Math.sin((Math.PI * c) / 0.58); }
    else { al = -0.48 + 1.28 * e((c - 0.58) / 0.42); be = -0.95 * Math.sin((Math.PI * (c - 0.58)) / 0.42); }
    al += (0.09 - al) * g.g; be += (0.02 - be) * g.g;
    const S = g.span * 0.5, L = g.span * 0.42, h0 = wh + (1 - g.g) * -Math.sin(c * TAU) * 0.1;
    const fx = -Math.sin(a), fy = -Math.cos(a), rx = Math.cos(a), ry = -Math.sin(a);
    if (!pj(dx, dy, h0, hz, sA, cA)) return;
    const k = PK, bx = PX, by = PY, px = g.span * k;
    // la lumière : à contre-jour (le soleil derrière elle), une silhouette d'encre ; sinon, un gris de lavande que la
    // nuit assombrit — et la brume des lointains par-dessus
    const dAz = Math.atan(((bx - W / 2) / (W / 2)) * TH), bl = Math.pow(0.5 + 0.5 * Math.cos(dAz - sunD), 1.4);
    const lit = 1 - low * 0.55, haze = fogAt(PZ) * 0.85;
    let r = 168 * lit + (30 - 168 * lit) * bl, gg = 152 * lit + (24 - 152 * lit) * bl, b = 172 * lit + (48 - 172 * lit) * bl;
    r += (112 - r) * haze; gg += (96 - gg) * haze; b += (146 - b) * haze;
    const col = `rgb(${r | 0},${gg | 0},${b | 0})`;
    ctx.globalAlpha = alpha;
    ctx.fillStyle = col; ctx.strokeStyle = col; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    if (px < 11) {
      // au loin : un trait d'encre en « v » qui bat (le battement se lit encore, le détail non)
      const sp = Math.max(2, px * 0.5), up = sp * Math.sin(al) * 0.9;
      ctx.lineWidth = Math.max(1, px * 0.09);
      ctx.beginPath(); ctx.moveTo(bx - sp * Math.cos(al), by - up); ctx.lineTo(bx, by); ctx.lineTo(bx + sp * Math.cos(al), by - up); ctx.stroke();
      return;
    }
    const P = (i, lf, lr, lu) => { if (!pj(dx + fx * lf + rx * lr, dy + fy * lf + ry * lr, h0 + lu, hz, sA, cA)) return false; gp[2 * i] = PX; gp[2 * i + 1] = PY; return true; };
    // le corps : bec, tête, base du cou, queue, pattes qui traînent
    if (!P(0, 1.08 * L, 0, -0.03 * L) || !P(1, 0.92 * L, 0, 0) || !P(2, 0.3 * L, 0, 0) || !P(3, -0.36 * L, 0, 0) || !P(4, -0.98 * L, 0, -0.06 * L)) return;
    // les ailes : chaque point du profil, porté par le bras (angle al) puis par la main (angle al + be)
    const ca = Math.cos(al), sa = Math.sin(al), cb = Math.cos(al + be), sb = Math.sin(al + be), NW = WING.length;
    let n = 5;
    for (let s2 = -1; s2 <= 1; s2 += 2) {
      for (let j = 0; j < NW; j++) {
        const [u, f] = WING[j];
        // le long de l'aile : le bras (0 → 1) mesure 0,46 de la demi-envergure, la main (1 → 2) 0,54, balayée en arrière
        let lr, lu, lf = 0.06 * L + f * S;
        if (u <= 1) { lr = s2 * (0.07 * L + ca * 0.46 * S * u); lu = sa * 0.46 * S * u; lf += 0.04 * S * u; }
        else { const v = u - 1; lr = s2 * (0.07 * L + ca * 0.46 * S + cb * 0.54 * S * v); lu = sa * 0.46 * S + sb * 0.54 * S * v; lf += 0.04 * S - 0.2 * S * v; }
        if (!P(n + j, lf, lr, lu)) return;
      }
      n += NW;
    }
    ctx.beginPath();
    for (let w = 5; w < n; w += NW) {
      // le bord d'attaque, arrondi (courbes par les milieux), puis le bord de fuite, ses doigts et ses plumes
      ctx.moveTo(gp[2 * w], gp[2 * w + 1]);
      for (let j = 1; j < 4; j++) { const i0 = 2 * (w + j), i1 = 2 * (w + j + 1); ctx.quadraticCurveTo(gp[i0], gp[i0 + 1], (gp[i0] + gp[i1]) / 2, (gp[i0 + 1] + gp[i1 + 1]) / 2); }
      for (let j = 4; j < NW; j++) ctx.lineTo(gp[2 * (w + j)], gp[2 * (w + j) + 1]);
      ctx.closePath();
    }
    ctx.fill();
    // le corps, le long cou tendu, le bec, les pattes
    ctx.lineWidth = Math.max(1, 0.17 * L * k); ctx.beginPath(); ctx.moveTo(gp[6], gp[7]); ctx.lineTo(gp[4], gp[5]); ctx.stroke();
    ctx.lineWidth = Math.max(0.8, 0.06 * L * k); ctx.beginPath(); ctx.moveTo(gp[4], gp[5]); ctx.lineTo(gp[2], gp[3]); ctx.stroke();
    ctx.lineWidth = Math.max(0.6, 0.025 * L * k); ctx.beginPath(); ctx.moveTo(gp[2], gp[3]); ctx.lineTo(gp[0], gp[1]); ctx.moveTo(gp[6], gp[7]); ctx.lineTo(gp[8], gp[9]); ctx.stroke();
    // à contre-jour, la lumière passe à travers les rémiges : les doigts de l'aile s'allument à peine
    if (bl > 0.45 && px > 26) {
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = `rgba(255,172,128,${(0.22 * (bl - 0.45) * (1 - haze)).toFixed(3)})`;
      ctx.lineWidth = Math.max(0.6, 0.016 * S * k);
      ctx.beginPath();
      for (let w = 5; w < n; w += NW) { ctx.moveTo(gp[2 * (w + 4)], gp[2 * (w + 4) + 1]); for (let j = 5; j < 11; j++) ctx.lineTo(gp[2 * (w + j)], gp[2 * (w + j) + 1]); }
      ctx.stroke();
      ctx.globalCompositeOperation = 'source-over';
    }
  }
  // la murmuration : chaque étourneau, un trait d'encre en « v » qui bat (un seul tracé pour tout le nuage)
  function drawMurm(ctx, mdx, mdy, alpha, low, hz, sA, cA) {
    const lit = 1 - low * 0.4;
    let fogS = 0, m = 0;
    ctx.beginPath();
    for (const b of etou) {
      if (!pj(mdx + b.x, mdy + b.y, murm.h + b.h, hz, sA, cA)) continue;
      const hid = hidden(PX, PY, PZ);
      b.vis += ((hid ? 0 : 1) - b.vis) * 0.3;
      if (b.vis < 0.5) continue;
      const sp = Math.max(1.4, 0.46 * PK), ct = Math.cos(b.tilt), st2 = Math.sin(b.tilt);
      for (let c = 0; c < 3; c++) {
        // les deux compagnons : de petits écarts qui tournent lentement, et leur propre battement
        const a = c * 2.1 + b.ph * 0.15, ox = c ? Math.cos(a) * 1.1 * PK : 0, oy = c ? Math.sin(a) * 0.6 * PK : 0;
        const fl = Math.sin((b.ph + c * 0.37) * TAU), up = sp * (0.15 + 0.55 * fl), x = PX + ox, y = PY + oy;
        ctx.moveTo(x - sp * ct - up * st2, y - sp * st2 - up * ct);
        ctx.lineTo(x, y);
        ctx.lineTo(x + sp * ct - up * st2, y + sp * st2 - up * ct);
      }
      fogS += fogAt(PZ); m++;
    }
    if (!m) return;
    const haze = (fogS / m) * 0.8, r = 30 + (108 - 30) * haze, g = 24 + (94 - 24) * haze, b = 46 + (142 - 46) * haze;
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = `rgb(${(r * lit) | 0},${(g * lit) | 0},${(b * lit) | 0})`;
    ctx.lineWidth = 1.35; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.stroke();
  }

  const lightGlows = LIGHT_C.map(c => glow(c, 16));
  const warm = glow([255, 196, 130], 24), starGlow = glow([236, 232, 255], 12);
  const fade = z => 1 - smoothstep(DIST * 0.45, DIST * 0.95, z);

  function draw(ctx, t) {
    const st = skyState();
    const dtD = Math.min(0.1, Math.max(0, t - lastDraw));
    lastDraw = t;
    // l'heure avance : la lumière de la carte et le ciel se recalculent, quelques rangées à chaque image
    toneSome(st, 16);
    mixSky(st, 8);
    renderSky(RH * HZ + pitch);
    const hz = render(st, t);
    const hzF = hz * (H / RH), scF = SC * (H / RH);
    // tout le cadre vire avec toi : le ciel, la terre et ce qui flotte (avec un peu de zoom, pour ne rien découvrir)
    const roll = -cam.turn * 0.16;
    const zoom = Math.cos(roll) + (Math.max(W, H) / Math.min(W, H)) * Math.abs(Math.sin(roll)) + 0.03;
    view.roll = roll; view.zoom = zoom;
    const azX = (az, lim = 1.4) => { const d = angleDiff(cam.a, az); return Math.abs(d) > lim ? null : W / 2 + (Math.tan(d) / TH) * (W / 2); };
    const vY = v => hzF - v * scF;
    ctx.save();
    ctx.translate(W / 2, H / 2); ctx.rotate(roll); ctx.scale(zoom, zoom); ctx.translate(-W / 2, -H / 2);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(skyC, 0, 0, W, H);
    // des étoiles, même le jour : c'est un rêve
    const sa = 0.3 + (1 - st.day) * 0.62;
    for (const s of stars) {
      const x = azX(s.az);
      if (x === null || x < -2 || x > W + 2) continue;
      const y = vY(s.v);
      if (y < -2 || y > H) continue;
      const a = sa * (0.6 + 0.4 * Math.sin(t * s.tw + s.az * 9)) * smoothstep(0.03, 0.2, s.v);
      if (s.b > 0.965) { ctx.globalCompositeOperation = 'lighter'; drawGlow(ctx, starGlow, x, y, 4.5, a * 0.8); ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1; }
      ctx.fillStyle = `rgba(255,248,255,${a})`;
      const zz = s.b > 0.9 ? 1.7 : s.b > 0.55 ? 1.15 : 0.85;
      ctx.fillRect(x - zz / 2, y - zz / 2, zz, zz);
    }
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    for (const nc of nlc) {
      for (let band = 0; band < 3; band++) {
        ctx.strokeStyle = `rgba(150,200,255,${nc.a * (band === 1 ? 1 : 0.45)})`;
        ctx.lineWidth = band === 1 ? 1.3 : 3.4;
        ctx.beginPath();
        let open = false;
        for (let k = 0; k <= 48; k++) {
          const az = nc.az - nc.w / 2 + (k / 48) * nc.w, x = azX(az, 1.25);
          if (x === null) { open = false; continue; }
          const y = vY(nc.v + Math.sin(az * nc.f + t * 0.05 + band * 0.7) * 0.012 + band * 0.008);
          if (open) ctx.lineTo(x, y); else { ctx.moveTo(x, y); open = true; }
        }
        ctx.stroke();
      }
    }
    ctx.globalCompositeOperation = 'source-over';
    // la planète à anneaux et ses deux lunes, en croissants
    const pR = Math.min(W, H) * 0.24, px = azX(0.9, 1.5);
    if (px !== null && px > -pR * 2.5 && px < W + pR * 2.5) { const k = pR / 150; ctx.drawImage(art.planet, px - 360 * k, vY(0.06) - 200 * k, 720 * k, 400 * k); }
    for (const [az, v, r] of [[1.52, 0.2, 0.035], [0.15, 0.28, 0.022]]) {
      const x = azX(az);
      if (x === null || x < -60 || x > W + 60) continue;
      const rr = Math.min(W, H) * r, my = vY(v);
      ctx.fillStyle = 'rgba(34,26,64,0.88)';
      ctx.beginPath(); ctx.arc(x, my, rr, 0, TAU); ctx.fill();
      const mg = ctx.createLinearGradient(x - rr, my, x + rr * 0.2, my);
      mg.addColorStop(0, 'rgba(255,232,220,0.95)'); mg.addColorStop(1, 'rgba(255,200,200,0.75)');
      ctx.fillStyle = mg;
      ctx.beginPath(); ctx.arc(x, my, rr, 0, TAU); ctx.arc(x + rr * 0.35, my - rr * 0.05, rr * 1.02, 0, TAU, true); ctx.fill('evenodd');
    }
    // le soleil sous l'horizon : son halo, et les rayons crépusculaires peignés en éventail
    const sx = azX(SUN_AZ, 1.5), sy = vY(st.sun * 0.45);
    ctx.globalCompositeOperation = 'lighter';
    if (sx !== null) {
      drawGlow(ctx, glow([255, 150, 120], 64), sx, sy, Math.min(W, H) * 0.7, 0.14 * (1 - st.low * 0.5));
      drawGlow(ctx, glow([255, 186, 150], 64), sx, sy, Math.min(W, H) * 0.26, 0.3 * (1 - st.low * 0.6));
      const L = hzF * 1.5;
      for (let k = 0; k < 11; k++) {
        const a = -Math.PI / 2 + (k - 5) * 0.2 + Math.sin(t * 0.05 + k * 1.7) * 0.03, wid = 0.035 + (k % 3) * 0.012;
        const al = (0.045 + 0.03 * Math.sin(t * 0.13 + k * 2.3)) * (1 - st.low * 0.5);
        if (al <= 0.005) continue;
        const rg = ctx.createLinearGradient(sx, sy, sx + Math.cos(a) * L, sy + Math.sin(a) * L);
        rg.addColorStop(0, `rgba(255,170,140,${al})`); rg.addColorStop(1, 'rgba(255,170,140,0)');
        ctx.fillStyle = rg;
        ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(sx + Math.cos(a - wid) * L, sy + Math.sin(a - wid) * L); ctx.lineTo(sx + Math.cos(a + wid) * L, sy + Math.sin(a + wid) * L); ctx.fill();
      }
    }
    for (const f of falling) {
      const k = 1 - f.age / 1.6;
      for (let s2 = 0; s2 < 5; s2++) { const c = hslToRgb((f.hue + s2 * 40) % 360, 90, 72); ctx.strokeStyle = rgba(c, 0.18 * k); ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(f.x - s2 * 2, f.y + s2 * 2); ctx.lineTo(f.x - f.vx * 0.18 - s2 * 2, f.y - f.vy * 0.18 + s2 * 2); ctx.stroke(); }
      drawGlow(ctx, glow([255, 255, 255], 12), f.x, f.y, 6, k);
    }
    ctx.globalCompositeOperation = 'source-over';
    // les nuages : dorés du côté du soleil, bleuis à l'opposé
    const ca = 0.62 + 0.25 * (1 - st.low);
    for (const c of clouds) {
      const x = azX(c.az, 1.3);
      if (x === null) continue;
      const w = c.s * scF * 0.42, hh = w * 0.375;
      if (x < -w || x > W + w) continue;
      const wk = Math.pow(0.5 + 0.5 * Math.cos(angleDiff(c.az, SUN_AZ)), 1.5), y = vY(c.v) - hh * 0.6;
      ctx.globalAlpha = ca * (1 - wk); ctx.drawImage(art.clouds[c.k].cool, x - w / 2, y, w, hh);
      ctx.globalAlpha = ca * wk; ctx.drawImage(art.clouds[c.k].warm, x - w / 2, y, w, hh);
    }
    ctx.globalAlpha = 1;

    // la terre
    ctx.drawImage(off, 0, 0, W, H);
    // tout en haut, le ciel devient le miroir de la terre
    if (mirrorK > 0.01) {
      ctx.save();
      ctx.beginPath(); ctx.rect(0, 0, W, hzF); ctx.clip();
      ctx.translate(0, 2 * hzF); ctx.scale(1, -1);
      ctx.globalAlpha = 0.42 * mirrorK;
      ctx.drawImage(off, 0, 0, W, H);
      ctx.restore();
      ctx.globalAlpha = 1;
      // le bord du reflet (là où l'image renversée s'arrête) se fond dans le ciel, sans trait
      const edge = 2 * hzF - H;
      if (edge > -H * 0.2) {
        const fg = ctx.createLinearGradient(0, edge, 0, edge + H * 0.2);
        fg.addColorStop(0, rgba(st.top, mirrorK)); fg.addColorStop(1, rgba(st.top, 0));
        ctx.fillStyle = fg; ctx.fillRect(0, edge, W, H * 0.2);
      }
    }
    // les villages : des fenêtres allumées, cachées derrière les crêtes
    ctx.globalCompositeOperation = 'lighter';
    const lk = 0.55 + 0.45 * st.low, sinA = Math.sin(cam.a), cosA = Math.cos(cam.a), vcut = q < 0.8 ? 320 : 440;
    for (const L of lights) {
      let dx = L.x - cam.x, dy = L.y - cam.y;
      dx -= Math.round(dx / MAP) * MAP; dy -= Math.round(dy / MAP) * MAP;
      const fz = -sinA * dx - cosA * dy;
      if (fz < 3 || fz > vcut) continue;
      const fx = cosA * dx - sinA * dy, xr = RW / 2 + (fx / fz) * FX, yr = ((cam.h - L.h) * SC) / fz + hz;
      if (xr < 0 || xr >= RW || yr < 0 || yr >= RH) continue;
      if (zb[(yr | 0) * RW + (xr | 0)] < fz - 1.5 - fz * 0.03) continue;
      const k = (SC / fz) * (H / RH), a = (1 - fogAt(fz)) * (0.65 + 0.35 * Math.sin(t * L.sp + L.ph)) * lk;
      drawGlow(ctx, lightGlows[L.c], xr * (W / RW), yr * (H / RH), clamp(k * 1.8, 1.6, 10), a);
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;

    // ce qui flotte dans le rêve, du plus loin au plus proche (et caché, doucement, quand une montagne passe devant)
    const items = [], ease = Math.min(1, dtD * 6);
    for (let k = 0; k < islands.length; k++) {
      const isl = islands[k], p = project(isl.x, isl.y, isl.h + Math.sin(t * 0.4 + isl.ph) * 3, hz);
      if (!p) continue;
      const s = isl.r * 2 * p.k;
      isl.vis += ((hidden(p.x, p.y + s * 0.25, p.z) ? 0 : 1) - isl.vis) * ease;
      if (isl.vis < 0.01) continue;
      items.push({ z: p.z, f: () => { ctx.globalAlpha = fade(p.z) * isl.vis; ctx.drawImage(sprites[k], p.x - s / 2, p.y - s * 0.36, s, s * 1.08); } });
    }
    for (const w of whales) {
      const wx = w.cx + Math.cos(w.a) * w.rad, wy = w.cy + Math.sin(w.a) * w.rad;
      const p = project(wx, wy, w.h + Math.sin(t * 0.5 + w.a) * 4, hz);
      if (!p) continue;
      w.vis += ((hidden(p.x, p.y, p.z) ? 0 : 1) - w.vis) * ease;
      if (w.vis < 0.01) continue;
      const ahead = project(wx - Math.sin(w.a) * w.w * 40, wy + Math.cos(w.a) * w.w * 40, w.h, hz);
      const dir = ahead ? Math.sign(ahead.x - p.x) || 1 : 1;
      items.push({ z: p.z, f: () => drawWhale(ctx, p.x, p.y, w.len * p.k, dir, t, fade(p.z) * w.vis) });
    }
    {
      const sA = Math.sin(cam.a), cA = Math.cos(cam.a), sunD = angleDiff(cam.a, SUN_AZ);
      if (volee.on) {
        const vdx = wrapD(volee.x - cam.x), vdy = wrapD(volee.y - cam.y);
        for (const g of grues) {
          const gdx = vdx + g.ox, gdy = vdy + g.oy, gh = volee.h + g.oh;
          if (!pj(gdx, gdy, gh, hz, sA, cA) || PX < -200 || PX > W + 200 || PY < -200 || PY > H + 200) continue;
          const z = PZ, hid = hidden(PX, PY, z);
          g.vis += ((hid ? 0 : 1) - g.vis) * ease;
          // elles apparaissent doucement, et s'effacent dans la brume des lointains
          const al = g.vis * fade(z) * Math.min(1, volee.life / 2.5);
          if (al < 0.02) continue;
          items.push({ z, f: () => drawGrue(ctx, g, gdx, gdy, gh, volee.a, al, sunD, st.low, hz, sA, cA) });
        }
      }
      if (murm.on) {
        const mdx = wrapD(murm.x - cam.x), mdy = wrapD(murm.y - cam.y);
        if (pj(mdx, mdy, murm.h, hz, sA, cA)) {
          murm.vis += (1 - murm.vis) * Math.min(1, dtD * 0.8);
          const al = murm.vis * fade(PZ) * 0.92;
          if (al > 0.02) items.push({ z: PZ, f: () => drawMurm(ctx, mdx, mdy, al, st.low, hz, sA, cA) });
        }
      }
    }
    for (const s of seeds) {
      const p = project(s.x, s.y, s.h, hz);
      if (!p) continue;
      items.push({ z: p.z, f: () => {
        // une aigrette de pissenlit : un bec, une graine, et l'ombrelle de ses soies
        const r = 5 * p.k;
        if (r < 1.5) return;
        ctx.globalAlpha = fade(p.z) * 0.85 * (1 - smoothstep(42, 90, r));
        if (ctx.globalAlpha < 0.01) return;
        ctx.save();
        ctx.translate(p.x, p.y); ctx.rotate(Math.sin(s.rot) * 0.5);
        ctx.strokeStyle = 'rgba(232,220,246,0.55)'; ctx.lineWidth = Math.max(0.5, r * 0.025);
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, r * 1.25); ctx.stroke();
        ctx.fillStyle = 'rgba(120,96,112,0.85)'; ctx.beginPath(); ctx.ellipse(0, r * 1.32, Math.max(0.6, r * 0.05), Math.max(1, r * 0.13), 0, 0, TAU); ctx.fill();
        ctx.lineWidth = Math.max(0.4, r * 0.018);
        ctx.beginPath();
        for (let m = 0; m < 16; m++) {
          const ang = -Math.PI / 2 + (m / 15 - 0.5) * 2.6, ex = Math.cos(ang) * r, ey = Math.sin(ang) * r * 0.55 - r * 0.1;
          ctx.moveTo(0, 0); ctx.quadraticCurveTo(ex * 0.5, ey * 0.8 - r * 0.15, ex, ey);
        }
        ctx.stroke();
        ctx.restore();
      } });
    }
    for (const l of lanterns) {
      const p = project(l.x, l.y, l.h, hz);
      if (!p || p.z > DIST * 0.9) continue;
      l.vis += ((hidden(p.x, p.y, p.z) ? 0 : 1) - l.vis) * ease;
      if (l.vis < 0.01) continue;
      // au-dessus de l'eau, la lanterne a son reflet
      let refl = null;
      if (p.z < 260 && groundAt(l.x, l.y) <= WL + 0.01) {
        const pr = project(l.x, l.y, 2 * WL - l.h, hz);
        if (pr && !hidden(pr.x, pr.y, pr.z * (cam.h - WL) / Math.max(1, cam.h - 2 * WL + l.h))) refl = pr;
      }
      items.push({ z: p.z, f: () => {
        // les lointaines s'effacent dans l'air du soir : la profondeur se lit à leur éclat
        const s = 2.2 * p.k, x = p.x, y = p.y, a = fade(p.z) * l.vis * (1 - 0.6 * smoothstep(60, 420, p.z));
        ctx.globalCompositeOperation = 'lighter';
        if (refl) {
          ctx.save(); ctx.translate(refl.x, refl.y); ctx.scale(0.7, 2.4);
          drawGlow(ctx, warm, 0, 0, s * 2 + 1.5, a * 0.28 * (0.8 + 0.2 * Math.sin(t * 5 + l.ph)));
          ctx.restore();
        }
        drawGlow(ctx, warm, x, y, s * 3.2 + 2, a * (0.5 + 0.15 * Math.sin(t * 3 + l.ph)));
        ctx.globalCompositeOperation = 'source-over';
        if (s > 1.4) {
          // une lanterne de papier : un cocon lumineux, plus clair au cœur, cerclé en haut et en bas
          ctx.globalAlpha = a;
          const lg = ctx.createLinearGradient(x - s * 0.5, 0, x + s * 0.5, 0);
          const c0 = l.hue > 0.7 ? [255, 160, 186] : [255, 196, 120], c1 = l.hue > 0.7 ? [255, 226, 236] : [255, 240, 196];
          lg.addColorStop(0, rgba(c0, 0.92)); lg.addColorStop(0.5, rgba(c1, 0.98)); lg.addColorStop(1, rgba(c0, 0.92));
          ctx.fillStyle = lg;
          ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(x - s * 0.5, y - s * 0.7, s, s * 1.3, s * 0.4); else ctx.rect(x - s * 0.5, y - s * 0.7, s, s * 1.3); ctx.fill();
          if (s > 4) { ctx.fillStyle = 'rgba(120,60,50,0.55)'; ctx.fillRect(x - s * 0.36, y - s * 0.72, s * 0.72, s * 0.1); ctx.fillRect(x - s * 0.3, y + s * 0.52, s * 0.6, s * 0.08); }
        }
        if (l.wish && l.wish.t < 7.5) {
          // le vœu s'écrit, se lit, puis s'efface en montant
          const wt = l.wish.t, wa = Math.min(1, wt / 0.8) * (wt > 5 ? Math.max(0, 1 - (wt - 5) / 2.5) : 1) * a;
          if (wa > 0.01) {
            // il reste dans l'écran (qui penche et zoome dans les virages) quand sa lanterne en approche le bord, et s'efface
            // avec elle quand elle le passe
            const big = W < 560 ? 23 : 27, px = Math.round(clamp(14 + s * 1.2, 20, big)), wish = l.wish;
            if (wish.W !== W) {
              // coupé une fois, à sa plus grande taille : les lignes ne sautent pas quand la lanterne s'éloigne
              wish.W = W;
              proseFont(ctx, big);
              wish.lines = wrapText(ctx, `« ${wish.text} »`, W * 0.86 - 24);
              wish.wide = Math.max(...wish.lines.map(w => ctx.measureText(w).width));
            }
            proseFont(ctx, px);
            const wy = y - s * 1.6 - 8 - wt * 3, cr = Math.cos(view.roll), mid = W / 2 + (wy - H / 2) * Math.tan(view.roll);
            const free = Math.max(0, (W / 2 - 18) / view.zoom / cr - wish.wide * px / big / 2), wx = clamp(x, mid - free, mid + free);
            const sx = W / 2 + view.zoom * ((x - W / 2) * cr - (y - H / 2) * Math.sin(view.roll));
            ctx.globalAlpha = wa * clamp(1 + Math.min(sx, W - sx) / 40, 0, 1);
            ctx.textAlign = 'center';
            ctx.textBaseline = 'bottom';
            ctx.shadowColor = 'rgba(10,6,24,0.9)';
            ctx.shadowBlur = 8;
            ctx.fillStyle = 'rgba(255,226,196,0.95)';
            wish.lines.forEach((w, i) => ctx.fillText(w, wx, wy - (wish.lines.length - 1 - i) * px * 1.15));
            ctx.shadowBlur = 0;
          }
        }
      } });
    }
    items.sort((a, b) => b.z - a.z);
    for (const it of items) { it.f(); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; }

    // le phare de l'Arbre-Monde : une colonne de lumière, douce, qui s'éteint en montant ; des braises y dérivent vers le ciel.
    // Elle ne passe pas devant les montagnes plus proches : dans sa colonne, on cherche où commence le ciel (ou le lointain).
    const b = project(beacon.x, beacon.y, beacon.h, hz);
    if (b && b.x > -W * 0.5 && b.x < W * 1.5) {
      const k = clamp(1.6 - b.z / 400, 0.3, 1), xr = clamp((b.x * (RW / W)) | 0, 0, RW - 1);
      let yr = clamp((b.y * (RH / H)) | 0, 0, RH - 1);
      const baseVis = b.y < H && !hidden(b.x, b.y - 2, b.z);
      while (yr > 0 && zb[yr * RW + xr] < b.z * 0.97 - 1.5) yr--;
      const y0 = Math.min(b.y, baseVis ? b.y : yr * (H / RH)), len = H * clamp(0.45 + 110 / b.z, 0.5, 1.15);
      if (y0 > b.y - len) {
        ctx.globalCompositeOperation = 'lighter';
        const beam = ctx.createLinearGradient(0, b.y, 0, b.y - len);
        beam.addColorStop(0, `rgba(255,214,168,${0.42 * k})`);
        beam.addColorStop(0.3, `rgba(246,200,220,${0.2 * k})`);
        beam.addColorStop(1, 'rgba(214,190,255,0)');
        ctx.fillStyle = beam;
        const bw = Math.max(5, 28 / Math.max(1, b.z / 40)), sway = Math.sin(t * 0.3) * bw * 0.08;
        for (const [f, a] of [[1, 0.12], [0.5, 0.18], [0.22, 0.26]]) { ctx.globalAlpha = a; ctx.fillRect(b.x + sway - bw * f, b.y - len, bw * f * 2, y0 - b.y + len); }
        const mote = glow([255, 226, 190], 10);
        for (let m = 0; m < 12; m++) {
          const u = (t * 0.045 + m * 0.618) % 1, my = b.y - u * len * 0.85;
          if (my > y0) continue;
          drawGlow(ctx, mote, b.x + Math.sin(t * 0.6 + m * 2.4) * bw * 0.7, my, 1.5 + 2.5 * k, (1 - u) * Math.min(1, u * 8) * 0.6 * k);
        }
        if (baseVis) drawGlow(ctx, glow([255, 220, 170], 48), b.x, b.y, 24 + 500 / b.z, 0.7 * k);
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = 1;
      }
    }
    ctx.restore();

    // des lucioles montent des prairies, tout près, et passent devant toi
    if (flies.length < (q < 0.8 ? 16 : 26) && Math.random() < 0.4) flies.push({ x: Math.random() * W, y: H * (0.75 + Math.random() * 0.3), vy: 10 + Math.random() * 18, ph: Math.random() * TAU, life: 0, max: 5 + Math.random() * 5 });
    ctx.globalCompositeOperation = 'lighter';
    const fg = glow([226, 255, 150], 12);
    for (let i = flies.length - 1; i >= 0; i--) {
      const f = flies[i];
      f.life += dtD;
      f.y -= f.vy * dtD;
      f.x += Math.sin(t * 1.3 + f.ph) * 0.4 - cam.turn * 2.2;
      const k = Math.min(1, f.life / 1.2) * Math.max(0, 1 - Math.max(0, f.life - f.max + 1.5) / 1.5);
      const blink = 0.55 + 0.45 * Math.sin(t * 3.1 + f.ph);
      drawGlow(ctx, fg, f.x, f.y, 4 + blink * 3, k * blink * 0.85);
      if (f.life > f.max || f.y < H * 0.35) flies.splice(i, 1);
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;

    // frôler l'eau : des gouttes jaillissent sous toi, prennent la lumière du ciel, et retombent
    if (skim > 0.05 && spray.length < 60) for (let k = Math.random() * skim * 2.2; k > 0.5; k--) spray.push({ x: W * (0.1 + Math.random() * 0.8), y: H + 6, vx: (Math.random() - 0.5) * 160 - cam.turn * 120, vy: -(240 + Math.random() * 300) * (0.5 + skim * 0.5), life: 0, r: 1 + Math.random() * 1.8 });
    if (spray.length) {
      ctx.globalCompositeOperation = 'lighter';
      const sg = glow([214, 226, 255], 8), dS = Math.min(0.05, dtD);
      for (let i = spray.length - 1; i >= 0; i--) {
        const d = spray[i];
        d.life += dS; d.vy += 900 * dS; d.x += d.vx * dS; d.y += d.vy * dS;
        if (d.y > H + 10 || d.life > 1.4) { spray.splice(i, 1); continue; }
        drawGlow(ctx, sg, d.x, d.y, d.r * 2.6, 0.55 * Math.min(1, (1.4 - d.life) * 2));
      }
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
    }
    // les bulles de savon
    for (const bb of bubbles) {
      const { x, y, r } = bb;
      // une pellicule presque invisible, plus dense au bord, où les couleurs d'interférence glissent
      const rg = ctx.createRadialGradient(x, y, r * 0.55, x, y, r);
      rg.addColorStop(0, 'rgba(255,240,250,0)'); rg.addColorStop(0.85, 'rgba(220,210,255,0.05)'); rg.addColorStop(1, 'rgba(255,240,255,0.16)');
      ctx.fillStyle = rg; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
      if (ctx.createConicGradient) {
        const cg = ctx.createConicGradient(t * 0.4 + bb.ph, x, y);
        for (let k = 0; k <= 6; k++) cg.addColorStop(k / 6, `hsla(${(k * 60 + t * 30 + bb.ph * 50) % 360},85%,74%,${k % 2 ? 0.34 : 0.1})`);
        ctx.strokeStyle = cg; ctx.lineWidth = Math.max(1, r * 0.09);
        ctx.beginPath(); ctx.arc(x, y, r * 0.95, 0, TAU); ctx.stroke();
      } else {
        ctx.lineWidth = 1.4;
        for (let k = 0; k < 6; k++) { const a0 = (k / 6) * TAU + t * 0.5; ctx.strokeStyle = `hsla(${(k * 60 + t * 40) % 360},80%,72%,0.22)`; ctx.beginPath(); ctx.arc(x, y, r, a0, a0 + TAU / 6); ctx.stroke(); }
      }
      ctx.strokeStyle = 'rgba(255,250,255,0.5)'; ctx.lineWidth = Math.max(1, r * 0.07);
      ctx.beginPath(); ctx.arc(x, y, r * 0.72, -2.55, -1.85); ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.4)'; ctx.beginPath(); ctx.arc(x + r * 0.42, y + r * 0.42, Math.max(0.8, r * 0.06), 0, TAU); ctx.fill();
    }
    // un voile de rêve : les bords s'enfoncent dans le bleu de la nuit
    const v = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.max(W, H) * 0.75);
    v.addColorStop(0, 'rgba(20,10,40,0)'); v.addColorStop(1, rgba(mixRgb([40, 14, 58], [10, 18, 54], st.md), 0.45));
    ctx.fillStyle = v;
    ctx.fillRect(0, 0, W, H);
  }

  // ——— Commandes : la main, et les flèches du clavier
  const keys = { left: false, right: false, up: false, down: false };
  let longHold = false;
  const keyMap = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' };
  const kd = e => { if (keyMap[e.key]) keys[keyMap[e.key]] = true; };
  const ku = e => { if (keyMap[e.key]) keys[keyMap[e.key]] = false; };
  window.addEventListener('keydown', kd);
  window.addEventListener('keyup', ku);

  return {
    resize, update, draw,
    save() { api.memory?.set('envol', { x: Math.round(cam.x * 10) / 10, y: Math.round(cam.y * 10) / 10, a: Math.round(cam.a * 1000) / 1000, h: Math.round(cam.h * 10) / 10, clock: Math.round(clock * 10) / 10 }); },
    longpress() { longHold = true; audio.noise({ freq: 400, q: 0.5, dur: 1.2, vel: 0.08, type: 'bandpass', sweep: 3 }); },
    up() { longHold = false; },
    // toucher le monde : une lanterne s'élève de là où tu as touché, avec un vœu
    tap(p) {
      const hz = RH * HZ + pitch;
      // le cadre a viré avec toi : on défait le roulis et le zoom pour retrouver le point visé
      const dx = p.x - W / 2, dy = p.y - H / 2, c = Math.cos(-view.roll), s = Math.sin(-view.roll);
      const w = unproject(W / 2 + (dx * c - dy * s) / view.zoom, H / 2 + (dx * s + dy * c) / view.zoom, 34 + Math.random() * 20, hz);
      spawnLantern(true, w.x, w.y, Math.max(w.h, groundAt(w.x, w.y) + 2));
      lanterns[lanterns.length - 1].wish = { text: WISHES[(wishIdx++) % WISHES.length], t: 0 };
      userLanterns++;
      audio.note(Math.floor((1 - p.y / H) * 8) + 2, { type: 'bell', vel: 0.07, dur: 2.6, pan: (p.x / W) * 2 - 1, send: 0.6 });
      if (userLanterns >= 10) secrets.find('lanternes');
    },
    destroy() { window.removeEventListener('keydown', kd); window.removeEventListener('keyup', ku); audio.setNoiseLevel(mood.noise.gain); },
  };
}
