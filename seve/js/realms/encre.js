// Sève — La Mer d'Encre : le suminagashi, « l'encre qui flotte ». Une goutte posée sur l'eau repousse toutes les autres
// en anneaux ; un trait de doigt les peigne, comme les marbreurs turcs de l'ebru. Rien n'est une image : chaque goutte est
// un contour, déformé point par point par les transformations exactes du marbrage mathématique (Jaffer, Lu et al., 2012),
// subdivisé là où il se courbe. L'encre reste nette à toutes les échelles.
//
// Le budget : un contour ne garde que les points qui servent (là où il tourne), et une goutte cachée ou poussée hors de
// la cuve s'en va sans que rien ne change à l'écran. Quand il y a vraiment trop d'encre, les plus vieilles gouttes ne
// disparaissent plus : elles descendent dans « la mémoire de l'eau », une image à demi-résolution que chaque goutte et
// chaque trait déforment exactement comme les contours. On n'y redessine pas l'image à chaque geste (elle se brouillerait
// d'interpolation en interpolation) : on garde l'image d'origine et, pour chaque pixel, l'endroit d'où vient ce qu'il
// montre — une carte des déplacements, composée geste après geste par la transformation inverse. L'encre ancienne
// s'adoucit à peine, elle reste, et le coût ne grandit plus.
import { TAU, clamp, glow, drawGlow, makeLayer, blit, makeCanvas, rgba, mixRgb, makeNoise } from '../engine.js';

export const mood = {
  root: 130.81, scale: 'hirajoshi', wave: 'sine', chord: [0, 7, 15], pad: 0.04, cutoff: 900, lfo: 0.02,
  noise: { type: 'lowpass', freq: 380, q: 0.4, gain: 0.01, gust: 0.4, gustRate: 0.05 },
  motif: { every: [4, 9], type: 'drop', vel: 0.026, oct: 1 },
};

const WATER = [7, 10, 20];
// les encres de nuit, et ce qu'elles deviennent sur le papier quand on fait un tirage
const INKS = [
  { name: 'lune', c: [206, 214, 238], paper: [34, 34, 44] },
  { name: 'indigo', c: [82, 112, 206], paper: [42, 62, 128] },
  { name: 'vermillon', c: [226, 98, 74], paper: [186, 62, 44] },
  { name: 'or', c: [224, 180, 98], paper: [176, 128, 48] },
  { name: 'jade', c: [98, 190, 162], paper: [38, 118, 98] },
  { name: 'prune', c: [158, 98, 178], paper: [96, 50, 110] },
];
const PAPER = [238, 230, 214];

export function create(api) {
  const { audio, secrets, engine } = api;
  const q = engine.quality;
  const noise = makeNoise(77);
  let W = api.W, H = api.H;
  let layer = null;
  // ce qui est à repeindre : rien (null), tout ('all'), ou un rectangle [x0, y0, x1, y1] — un trait de doigt ne déplace
  // l'encre que près de lui, on ne repeint donc que là, en pleine résolution : l'encre reste nette pendant le geste
  let dmg = 'all';
  const damageAll = () => { dmg = 'all'; };
  const damage = (x0, y0, x1, y1) => {
    if (dmg === 'all') return;
    dmg = dmg ? [Math.min(dmg[0], x0), Math.min(dmg[1], y0), Math.max(dmg[2], x1), Math.max(dmg[3], y1)] : [x0, y0, x1, y1];
  };
  const drops = []; // { ink: indice ou -1 pour l'eau claire, c: couleur, pts: [x0, y0, x1, y1, …] }
  const ripples = [];
  let inkIdx = 0, holdDrop = null, stroke = null, printFx = null, comb = 0;
  let ringAt = null, ringCount = 0, total = 0, lastWater = true, idleDrop = 0;
  // un budget de points ; la précision : un contour suit sa vraie courbe à EPS pixel près (dix fois moins hors de l'écran)
  const small = engine.coarse || q < 0.8;
  const BUDGET = small ? 10000 : 16000, EPS = small ? 0.4 : 0.3, MAXL = small ? 56 : 44, MINE = 0.9;
  let pend = null;
  const baseR = () => clamp(Math.min(W, H) * 0.05, 18, 44);
  // la mémoire de l'eau : { c, g, w, h, s (pixels par pixel CSS), img, A (ce qu'elle montre), S (l'image d'origine),
  // U, V (pour chaque pixel, d'où vient ce qu'il montre, en pixels de S), U2, V2 (brouillons), box (à recopier) }
  let mem = null, wash = null;
  const combQ = [], dreamQ = [];

  // ——— La barre : les encres, l'eau claire, le peigne, et le papier pour un tirage
  const bar = document.createElement('div');
  bar.className = 'realm-bar';
  bar.setAttribute('role', 'toolbar');
  bar.setAttribute('aria-label', "Mer d'encre");
  const inkBtns = [];
  const pick = i => { inkIdx = i; inkBtns.forEach((b, k) => b.setAttribute('aria-pressed', String(k === i))); audio.note(i + 2, { type: 'drop', vel: 0.05, dur: 1 }); };
  INKS.forEach((ink, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.setAttribute('aria-label', 'Encre ' + ink.name);
    b.title = ink.name;
    const dot = document.createElement('span');
    dot.style.cssText = `width:11px;height:11px;border-radius:50%;background:rgb(${ink.c.join(',')});box-shadow:0 0 8px rgba(${ink.c.join(',')},.6)`;
    b.append(dot);
    b.style.padding = '0 11px';
    b.addEventListener('click', () => pick(i));
    bar.append(b);
    inkBtns.push(b);
  });
  const mk = (label, aria, fn) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = label; b.setAttribute('aria-label', aria); b.addEventListener('click', fn); bar.append(b); return b; };
  const waterBtn = mk('Eau claire', "Poser de l'eau claire", () => pick(-1));
  inkBtns.push(waterBtn);
  mk('Peigne', "Peigner l'encre", () => doComb());
  mk('Papier', 'Faire un tirage sur papier', () => doPrint());
  document.getElementById('ui').append(bar);
  pick(0);

  // ——— Les transformations : chaque point de chaque contour est déplacé, et l'on subdivise là où la courbe s'étire
  const tmp = [0, 0];
  const offscreen = (x, y) => x < -80 || x > W + 80 || y < -80 || y > H + 80;
  let cap = 0;
  function subdivide(ax, ay, tax, tay, bx, by, tbx, tby, out, map, depth) {
    if (depth > 7 || out.length > cap) return;
    const mx = (ax + bx) / 2, my = (ay + by) / 2;
    map(mx, my, tmp);
    const tmx = tmp[0], tmy = tmp[1];
    // on coupe en deux si l'image du milieu s'écarte de la corde (la courbe se plie là), ou si le segment est très long
    const ex = tmx - (tax + tbx) / 2, ey = tmy - (tay + tby) / 2, off = offscreen(tax, tay) && offscreen(tbx, tby) && offscreen(tmx, tmy);
    const e = off ? EPS * 10 : EPS, L = Math.abs(tbx - tax) + Math.abs(tby - tay);
    if (ex * ex + ey * ey <= e * e && L <= (off ? MAXL * 10 : MAXL)) return;
    subdivide(ax, ay, tax, tay, mx, my, tmx, tmy, out, map, depth + 1);
    out.push(tmx, tmy);
    subdivide(mx, my, tmx, tmy, bx, by, tbx, tby, out, map, depth + 1);
  }
  function warp(d, map) {
    const p = d.pts, n = p.length / 2;
    if (n < 3) return;
    const out = [];
    cap = p.length * 3 + 600; // jamais plus du triple de points par geste : une courbe ne peut pas exploser
    let ax = p[0], ay = p[1];
    map(ax, ay, tmp);
    let tax = tmp[0], tay = tmp[1];
    for (let k = 0; k < n; k++) {
      const j = (k + 1) % n, bx = p[2 * j], by = p[2 * j + 1];
      map(bx, by, tmp);
      const tbx = tmp[0], tby = tmp[1];
      out.push(tax, tay);
      subdivide(ax, ay, tax, tay, bx, by, tbx, tby, out, map, 0);
      ax = bx; ay = by; tax = tbx; tay = tby;
    }
    // là où l'encre se resserre, on retire les points devenus inutiles
    const res = [out[0], out[1]];
    for (let i = 2; i < out.length; i += 2) {
      const lx = res[res.length - 2], ly = res[res.length - 1], x = out[i], y = out[i + 1];
      const tol = offscreen(x, y) ? MINE * 12 : MINE;
      if (Math.abs(x - lx) + Math.abs(y - ly) > tol) res.push(x, y);
    }
    d.pts = res.length >= 6 ? res : out;
    if (d.pts.length > (d.lean || 0) * 1.5 + 120) { dp(d, EPS * 0.8); d.lean = d.pts.length; }
    bound(d);
  }
  // Douglas–Peucker sur un contour fermé : on ne garde que les points qui s'écartent de plus d'eps de la corde (dix fois
  // plus hors de l'écran). Les longues courbes douces perdent leurs points superflus ; les pointes fines restent.
  function dp(d, eps) {
    const p = d.pts, n = p.length >> 1;
    if (n < 12) return;
    let far = 0, fd = -1;
    for (let i = 1; i < n; i++) { const dx = p[2 * i] - p[0], dy = p[2 * i + 1] - p[1], dd = dx * dx + dy * dy; if (dd > fd) { fd = dd; far = i; } }
    const mark = new Uint8Array(n), stack = [0, far, far, n];
    mark[0] = 1; mark[far] = 1;
    while (stack.length) {
      const b = stack.pop(), a = stack.pop();
      if (b - a < 2) continue;
      const bi = b % n, ax = p[2 * a], ay = p[2 * a + 1], bx = p[2 * bi], by = p[2 * bi + 1], dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy;
      let best = -1, bd = -1;
      for (let i = a + 1; i < b; i++) {
        const px = p[2 * i] - ax, py = p[2 * i + 1] - ay;
        let t = L2 > 1e-9 ? (px * dx + py * dy) / L2 : 0;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const qx = px - t * dx, qy = py - t * dy, dd = qx * qx + qy * qy;
        if (dd > bd) { bd = dd; best = i; }
      }
      const e = offscreen(ax, ay) && offscreen(bx, by) && offscreen(p[2 * best], p[2 * best + 1]) ? eps * 10 : eps;
      if (bd > e * e) { mark[best] = 1; stack.push(a, best, best, b); }
    }
    const res = [];
    for (let i = 0; i < n; i++) if (mark[i]) res.push(p[2 * i], p[2 * i + 1]);
    if (res.length >= 6) d.pts = res;
  }
  function bound(d) {
    const p = d.pts;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = 0; i < p.length; i += 2) {
      const x = p[i], y = p[i + 1];
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
    d.bb = [x0, y0, x1, y1];
  }
  // la goutte : z ← c + (z − c)·√(1 + r²/|z − c|²) — elle repousse tout, sans rien effacer, et conserve les aires
  function pushDrop(cx, cy, R2, except) {
    const map = (x, y, o) => {
      const dx = x - cx, dy = y - cy, r2 = dx * dx + dy * dy;
      if (r2 < 1e-9) { o[0] = x; o[1] = y; return; }
      const k = Math.sqrt(1 + R2 / r2);
      o[0] = cx + dx * k; o[1] = cy + dy * k;
    };
    for (const d of drops) if (d !== except) warp(d, map);
    if (mem) memDrop(cx, cy, R2);
  }
  // l'inverse : z ← c + (z − c)·√(1 − r²/|z − c|²) ; sous la nouvelle goutte, rien ne se voit. La poussée porte loin
  // (elle décroît comme r²/2d) : toute l'image bouge.
  function memDrop(cx, cy, R2) {
    const { w, h, s, M, S, U, V, U2, V2, A } = mem, uM = w - 1.001, vM = h - 1.001;
    // en pixels de la mémoire : le centre, et l'aire de la goutte
    const qx = (cx + M) * s - 0.5, qy = (cy + M) * s - 0.5, Q2 = R2 * s * s;
    for (let j = 0, o = 0; j < h; j++) {
      const dy = j - qy, dy2 = dy * dy;
      for (let i = 0; i < w; i++, o++) {
        const dx = i - qx, r2 = dx * dx + dy2;
        let u, v;
        if (r2 <= Q2) { u = qx; v = qy; } else { const k = Math.sqrt(1 - Q2 / r2); u = qx + dx * k; v = qy + dy * k; }
        u = u < 0 ? 0 : u > uM ? uM : u; v = v < 0 ? 0 : v > vM ? vM : v;
        let ui = u | 0, vi = v | 0, fu = u - ui, fv = v - vi, k = vi * w + ui;
        let a = (1 - fu) * (1 - fv), b = fu * (1 - fv), c = (1 - fu) * fv, d = fu * fv;
        const u00 = U[k], u10 = U[k + 1], u01 = U[k + w], u11 = U[k + w + 1];
        if (u00 < -1e4 || u10 < -1e4 || u01 < -1e4 || u11 < -1e4) { U2[o] = -1e5; V2[o] = 0; A[o] = waterAt(mem, i, j); continue; }
        const su = u00 * a + u10 * b + u01 * c + u11 * d, sv = V[k] * a + V[k + 1] * b + V[k + w] * c + V[k + w + 1] * d;
        U2[o] = su; V2[o] = sv;
        u = su < 0 ? 0 : su > uM ? uM : su; v = sv < 0 ? 0 : sv > vM ? vM : sv;
        ui = u | 0; vi = v | 0; fu = u - ui; fv = v - vi; k = vi * w + ui;
        a = (1 - fu) * (1 - fv); b = fu * (1 - fv); c = (1 - fu) * fv; d = fu * fv;
        const p00 = S[k], p10 = S[k + 1], p01 = S[k + w], p11 = S[k + w + 1];
        const r = (p00 & 255) * a + (p10 & 255) * b + (p01 & 255) * c + (p11 & 255) * d;
        const g = ((p00 >> 8) & 255) * a + ((p10 >> 8) & 255) * b + ((p01 >> 8) & 255) * c + ((p11 >> 8) & 255) * d;
        const bl = ((p00 >> 16) & 255) * a + ((p10 >> 16) & 255) * b + ((p01 >> 16) & 255) * c + ((p11 >> 16) & 255) * d;
        A[o] = 0xff000000 | (bl << 16) | (g << 8) | r;
      }
    }
    // la carte neuve devient la carte (on échange les tableaux, rien à recopier)
    mem.U = U2; mem.V = V2; mem.U2 = U; mem.V2 = V;
    mem.box = [0, 0, w, h];
  }
  // le trait : une poussée le long du doigt, qui s'efface en s'éloignant de lui
  function pushStroke(x0, y0, x1, y1, z, sg) {
    const mx = x1 - x0, my = y1 - y0, L = Math.hypot(mx, my) || 1, ux = mx / L, uy = my / L, s2 = 2 * sg * sg;
    // au-delà de quatre sigmas, la poussée ne déplace plus rien : on ne touche qu'aux gouttes proches du trait
    const reach = sg * 4 + Math.abs(z), bx0 = Math.min(x0, x1) - reach, bx1 = Math.max(x0, x1) + reach, by0 = Math.min(y0, y1) - reach, by1 = Math.max(y0, y1) + reach;
    const map = (x, y, o) => {
      const px = x - x0, py = y - y0, al = px * ux + py * uy, pe = -px * uy + py * ux;
      const a = al < 0 ? al : al > L ? al - L : 0;
      const f = Math.exp(-(pe * pe + a * a) / s2);
      o[0] = x + ux * z * f; o[1] = y + uy * z * f;
    };
    for (const d of drops) {
      const b = d.bb;
      if (b && (b[2] < bx0 || b[0] > bx1 || b[3] < by0 || b[1] > by1)) continue;
      warp(d, map);
    }
    damage(bx0 - 8, by0 - 8, bx1 + 8, by1 + 8);
    if (mem) memStroke(x0, y0, ux, uy, L, z, s2, bx0, by0, bx1, by1);
  }
  // le trait sur la mémoire. L'inverse d'une poussée douce : deux pas de point fixe (la poussée est bornée, ils
  // convergent vite). Là où la poussée est presque nulle (moins de trois centièmes de pixel), rien ne change : on passe.
  function memStroke(x0, y0, ux, uy, L, z, s2, bx0, by0, bx1, by1) {
    const { w, h, s, M, S, U, V, U2, V2, A } = mem, mo = M * s;
    const i0 = Math.max(0, Math.floor((bx0 + M) * s)), i1 = Math.min(w, Math.ceil((bx1 + M) * s)), j0 = Math.max(0, Math.floor((by0 + M) * s)), j1 = Math.min(h, Math.ceil((by1 + M) * s));
    if (i1 <= i0 || j1 <= j0) return;
    const is = 1 / s, uM = w - 1.001, vM = h - 1.001, tiny = 0.03 * is, za = Math.abs(z), is2 = 1 / s2;
    for (let j = j0; j < j1; j++) {
      const y = (j + 0.5) * is - M;
      for (let i = i0, o = j * w + i0; i < i1; i++, o++) {
        const x = (i + 0.5) * is - M;
        let px = x - x0, py = y - y0, al = px * ux + py * uy, pe = -px * uy + py * ux, ea = al < 0 ? al : al > L ? al - L : 0;
        let f = Math.exp(-(pe * pe + ea * ea) * is2);
        if (za * f < tiny) { U2[o] = U[o]; V2[o] = V[o]; continue; }
        let qx = x - ux * z * f, qy = y - uy * z * f;
        px = qx - x0; py = qy - y0; al = px * ux + py * uy; pe = -px * uy + py * ux; ea = al < 0 ? al : al > L ? al - L : 0;
        f = Math.exp(-(pe * pe + ea * ea) * is2);
        qx = x - ux * z * f; qy = y - uy * z * f;
        let u = qx * s + mo - 0.5, v = qy * s + mo - 0.5;
        if (u < 0 || u > uM || v < 0 || v > vM) { U2[o] = -1e5; V2[o] = 0; A[o] = waterAt(mem, i, j); continue; }
        let ui = u | 0, vi = v | 0, fu = u - ui, fv = v - vi, k = vi * w + ui;
        let a = (1 - fu) * (1 - fv), b = fu * (1 - fv), c = (1 - fu) * fv, d = fu * fv;
        const u00 = U[k], u10 = U[k + 1], u01 = U[k + w], u11 = U[k + w + 1];
        if (u00 < -1e4 || u10 < -1e4 || u01 < -1e4 || u11 < -1e4) { U2[o] = -1e5; V2[o] = 0; A[o] = waterAt(mem, i, j); continue; }
        const su = u00 * a + u10 * b + u01 * c + u11 * d, sv = V[k] * a + V[k + 1] * b + V[k + w] * c + V[k + w + 1] * d;
        U2[o] = su; V2[o] = sv;
        u = su < 0 ? 0 : su > uM ? uM : su; v = sv < 0 ? 0 : sv > vM ? vM : sv;
        ui = u | 0; vi = v | 0; fu = u - ui; fv = v - vi; k = vi * w + ui;
        a = (1 - fu) * (1 - fv); b = fu * (1 - fv); c = (1 - fu) * fv; d = fu * fv;
        const p00 = S[k], p10 = S[k + 1], p01 = S[k + w], p11 = S[k + w + 1];
        const r = (p00 & 255) * a + (p10 & 255) * b + (p01 & 255) * c + (p11 & 255) * d;
        const g = ((p00 >> 8) & 255) * a + ((p10 >> 8) & 255) * b + ((p01 >> 8) & 255) * c + ((p11 >> 8) & 255) * d;
        const bl = ((p00 >> 16) & 255) * a + ((p10 >> 16) & 255) * b + ((p01 >> 16) & 255) * c + ((p11 >> 16) & 255) * d;
        A[o] = 0xff000000 | (bl << 16) | (g << 8) | r;
      }
    }
    for (let j = j0; j < j1; j++) { const q0 = j * w + i0, q1 = j * w + i1; U.set(U2.subarray(q0, q1), q0); V.set(V2.subarray(q0, q1), q0); }
    const bb = mem.box;
    mem.box = bb ? [Math.min(bb[0], i0), Math.min(bb[1], j0), Math.max(bb[2], i1), Math.max(bb[3], j1)] : [i0, j0, i1, j1];
  }
  function circle(cx, cy, R) {
    const n = clamp(Math.round(R * 1.1), 24, 200), pts = [];
    for (let i = 0; i < n; i++) { const a = (i / n) * TAU; pts.push(cx + Math.cos(a) * R, cy + Math.sin(a) * R); }
    return pts;
  }
  function inkColor(i) {
    if (i < 0) return WATER.slice();
    const j = 0.92 + Math.random() * 0.14;
    return INKS[i].c.map(v => Math.min(255, v * j));
  }
  function addDrop(cx, cy, R, ink) {
    pushDrop(cx, cy, R * R, null);
    const d = { ink, c: inkColor(ink), pts: circle(cx, cy, R), bb: [cx - R, cy - R, cx + R, cy + R] };
    drops.push(d);
    trim();
    damageAll();
    return d;
  }
  // trop de points : d'abord ce qui ne se voit pas (gouttes poussées hors de la cuve, ou cachées sous une goutte qui la
  // couvre tout entière) s'en va ; puis les plus vieilles gouttes descendent dans la mémoire de l'eau
  const count = () => { let n = 0; for (const d of drops) n += d.pts.length / 2; return n; };
  // un contour qui entoure tout l'écran sans le traverser : il le couvre tout entier
  function covers(d) {
    const p = d.pts, n = p.length >> 1, x0 = -2, y0 = -2, x1 = W + 2, y1 = H + 2;
    let ax = p[2 * n - 2], ay = p[2 * n - 1], inside = false;
    const cx = W / 2, cy = H / 2;
    for (let i = 0; i < n; i++) {
      const bx = p[2 * i], by = p[2 * i + 1];
      if (!((ax < x0 && bx < x0) || (ax > x1 && bx > x1) || (ay < y0 && by < y0) || (ay > y1 && by > y1))) {
        // le segment passe peut-être sur l'écran : on le découpe par le rectangle (Liang–Barsky)
        let t0 = 0, t1 = 1;
        const dx = bx - ax, dy = by - ay, P = [-dx, dx, -dy, dy], Q = [ax - x0, x1 - ax, ay - y0, y1 - ay];
        let hit = true;
        for (let k = 0; k < 4; k++) {
          if (P[k] === 0) { if (Q[k] < 0) { hit = false; break; } }
          else { const r = Q[k] / P[k]; if (P[k] < 0) { if (r > t1) { hit = false; break; } if (r > t0) t0 = r; } else { if (r < t0) { hit = false; break; } if (r < t1) t1 = r; } }
        }
        if (hit) return false;
      }
      if ((ay > cy) !== (by > cy) && cx < ax + ((cy - ay) * (bx - ax)) / (by - ay)) inside = !inside;
      ax = bx; ay = by;
    }
    return inside;
  }
  function cleanup() {
    const m = 40;
    let top = -1;
    for (let k = drops.length - 1; k >= 0; k--) {
      const d = drops[k], b = d.bb;
      if (!b || d === holdDrop?.d) continue;
      if (b[2] < -m || b[0] > W + m || b[3] < -m || b[1] > H + m) { d.gone = true; continue; }
      if (b[0] < -m && b[1] < -m && b[2] > W + m && b[3] > H + m && covers(d)) { top = k; break; }
    }
    if (top >= 0) {
      // tout ce qui est dessous est caché : on l'oublie, et la goutte qui couvre tout devient un simple fond
      for (let k = 0; k < top; k++) drops[k].gone = true;
      const M = 120;
      drops[top].pts = [-M, -M, W + M, -M, W + M, H + M, -M, H + M];
      drops[top].lean = 0;
      bound(drops[top]);
    }
    for (let k = drops.length - 1; k >= 0; k--) if (drops[k].gone) drops.splice(k, 1);
  }
  function trim() {
    if (count() <= BUDGET) return;
    cleanup();
    if (count() > BUDGET) memBake();
    damageAll();
  }

  // ——— Gestes
  function drip(x, y, R, ink) {
    // toucher au même endroit fait des anneaux : l'encre et l'eau claire alternent d'elles-mêmes
    let k = ink;
    if (ringAt && Math.hypot(x - ringAt.x, y - ringAt.y) < baseR() * 1.4) {
      k = lastWater ? (ink < 0 ? 0 : ink) : -1;
      x = ringAt.x; y = ringAt.y;
      ringCount++;
      if (ringCount >= 10) secrets.find('suminagashi');
    } else { ringAt = { x, y }; ringCount = 1; }
    lastWater = k < 0;
    addDrop(x, y, R, k);
    total++;
    if (total >= 40) secrets.find('aires');
    ripples.push({ x, y, r: R, t: 0 });
    audio.note(k < 0 ? 0 : 3 + ((total * 2) % 7), { type: 'drop', vel: 0.09, dur: 1.6, send: 0.6, pan: (x / W) * 2 - 1 });
  }
  function doComb() {
    // le peigne de l'ebru : des pointes parallèles traversent toute la cuve, une fois dans un sens, puis dans l'autre
    if (combQ.length || wash) return;
    const n = W < 560 ? 6 : 8, dir = comb % 2, z = Math.min(W, H) * 0.13;
    for (let k = 0; k < n; k++) {
      const f = (k + 0.5) / n, s = k % 2 ? -1 : 1;
      if (dir) { const x = W * f; combQ.push([x, s > 0 ? -80 : H + 80, x, s > 0 ? H + 80 : -80, z, (W / n) * 0.34]); }
      else { const y = H * f; combQ.push([s > 0 ? -80 : W + 80, y, s > 0 ? W + 80 : -80, y, z, (H / n) * 0.34]); }
    }
    comb++;
    audio.noise({ freq: 900, q: 0.6, dur: 1.2, vel: 0.05, type: 'bandpass', sweep: 0.6 });
    if (comb >= 2 && total >= 8) secrets.find('ebru');
  }
  // la mémoire sur le papier : chaque pixel prend la teinte de papier des deux encres dont il est le plus proche, mêlées
  // selon leur distance (l'eau devient le papier) — les bords restent doux, sans grain
  function paperOf(m) {
    const c = makeCanvas(m.w, m.h), g = c.getContext('2d'), im = g.createImageData(m.w, m.h), out = new Uint32Array(im.data.buffer);
    const from = [[11, 16, 32], [4, 6, 13], ...INKS.map(k => k.c)], to = [PAPER, PAPER, ...INKS.map(k => mixRgb(k.paper, k.c.map(v => v * 0.25), 0.15))];
    for (let i = 0; i < m.A.length; i++) {
      const p = m.A[i], r = p & 255, gg = (p >> 8) & 255, b = (p >> 16) & 255;
      let k1 = 0, d1 = 1e9, k2 = 0, d2 = 1e9;
      for (let k = 0; k < from.length; k++) {
        const f = from[k], dr = r - f[0], dg = gg - f[1], db = b - f[2], dd = dr * dr + dg * dg + db * db;
        if (dd < d1) { k2 = k1; d2 = d1; k1 = k; d1 = dd; } else if (dd < d2) { k2 = k; d2 = dd; }
      }
      const a = Math.sqrt(d1), t = a / (a + Math.sqrt(d2) + 1e-6), A1 = to[k1], A2 = to[k2];
      out[i] = 0xff000000 | (Math.round(A1[2] + (A2[2] - A1[2]) * t) << 16) | (Math.round(A1[1] + (A2[1] - A1[1]) * t) << 8) | Math.round(A1[0] + (A2[0] - A1[0]) * t);
    }
    g.putImageData(im, 0, 0);
    return c;
  }
  function doPrint() {
    if (printFx || wash || (!drops.length && !mem)) return;
    // le tirage : une feuille se pose, boit l'encre, et se relève avec le motif, à l'endroit où il était
    const c = makeCanvas(Math.round(W), Math.round(H)), g = c.getContext('2d');
    g.fillStyle = rgba(PAPER);
    g.fillRect(0, 0, W, H);
    if (mem) { memFlush(); g.imageSmoothingEnabled = true; g.drawImage(paperOf(mem), -mem.M, -mem.M, W + 2 * mem.M, H + 2 * mem.M); }
    for (const d of drops) {
      g.fillStyle = rgba(d.ink < 0 ? PAPER : mixRgb(INKS[d.ink].paper, d.c.map(v => v * 0.25), 0.15));
      contour(g, d.pts);
      g.fill();
    }
    // le grain du papier, et sa marge
    g.globalAlpha = 0.06;
    for (let i = 0; i < 900; i++) { g.fillStyle = Math.random() < 0.5 ? '#000' : '#fff'; g.fillRect(Math.random() * W, Math.random() * H, 1.2, 1.2); }
    g.globalAlpha = 1;
    printFx = { c, t: 0, cleared: false };
    audio.noise({ freq: 600, q: 0.4, dur: 1.6, vel: 0.06, type: 'lowpass', sweep: -0.3 });
    secrets.find('tirage');
  }

  function down(p) { if (!wash) stroke = { x: p.x, y: p.y, moved: 0, id: p.id }; }
  function move(p) {
    if (!stroke || p.hover || p.id !== stroke.id || holdDrop) return;
    const dx = p.x - stroke.x, dy = p.y - stroke.y, l = Math.hypot(dx, dy);
    if (l < 3) return;
    stroke.moved += l;
    // on accumule le chemin du doigt ; l'encre est poussée au plus une fois par image (voir update)
    if (stroke.moved > 8) { if (!pend) pend = { x0: stroke.x, y0: stroke.y }; pend.x1 = p.x; pend.y1 = p.y; }
    stroke.x = p.x; stroke.y = p.y;
  }
  function up() {
    if (holdDrop) { holdDrop = null; trim(); }
    stroke = null;
  }
  function tap(p) { if (!wash) drip(p.x, p.y, baseR() * (0.85 + Math.random() * 0.3), inkIdx); }
  // maintenir : la goutte grandit tant que le doigt reste posé (deux gouttes au même centre s'additionnent : r² + r'²)
  function longpress(p) {
    if (wash || (stroke && stroke.moved > 8)) return;
    const R = baseR() * 0.8;
    holdDrop = { x: p.x, y: p.y, R, d: null };
    holdDrop.d = addDrop(p.x, p.y, R, inkIdx);
    total++;
    audio.note(1, { type: 'soft', vel: 0.08, dur: 2.4, send: 0.6 });
  }

  // ——— Le reflet de la lune, qui glisse sur l'eau
  function resize(w, h) {
    const sx = w / (W || w), sy = h / (H || h);
    if (sx !== 1 || sy !== 1) for (const d of drops) for (let i = 0; i < d.pts.length; i += 2) { d.pts[i] *= sx; d.pts[i + 1] *= sy; }
    W = w; H = h;
    if (mem && (sx !== 1 || sy !== 1)) { memFlush(); mem = memFrom(mem.c); }
    damageAll();
  }
  resize(W, H);

  // la mer se souvient de ses encres (contours simplifiés), sinon elle commence par une ronde d'anneaux
  const saved = api.memory?.get('encre');
  if (saved && Array.isArray(saved.d) && (saved.d.length || saved.m)) {
    for (const s of saved.d) {
      if (!Array.isArray(s.p) || s.p.length < 6) continue;
      const pts = s.p.map((v, i) => (i % 2 ? v * H : v * W));
      const d = { ink: s.i, c: s.i < 0 ? WATER.slice() : inkColor(clamp(s.i | 0, 0, INKS.length - 1)), pts };
      bound(d);
      drops.push(d);
    }
    total = saved.n | 0;
    if (typeof saved.m === 'string' && saved.m.startsWith('data:image/')) {
      mem = memNew();
      const im = new Image(), m0 = mem;
      im.onload = () => { if (mem !== m0) return; mem = memFrom(im); damageAll(); };
      im.src = saved.m;
    }
  } else { dream(); while (dreamQ.length) dreamQ.shift()(); }
  // une mer déjà rêvée : un grand rond d'anneaux, quatre plus petits, puis deux traits de doigt qui les étirent en volutes
  // — une suite de gestes, faite d'un coup à l'arrivée, ou goutte après goutte quand on recommence
  function dream(live = false) {
    const R = baseR(), sets = [[0.5, 0.45, 13, 0, 1], [0.2, 0.28, 7, 3, 1], [0.8, 0.3, 7, 2, 4], [0.24, 0.72, 6, 4, 0], [0.78, 0.7, 7, 5, 1]];
    sets.forEach(([fx, fy, n, a, b], s) => {
      for (let k = 0; k < n; k++) dreamQ.push(() => {
        addDrop(W * fx, H * fy, R * (1.08 - k * 0.025), k % 2 ? -1 : k % 4 === 0 ? a : b);
        if (live && k % 3 === 0) {
          ripples.push({ x: W * fx, y: H * fy, r: R, t: 0 });
          audio.note([0, 2, 4, 5, 7][s] + (k ? 5 : 0), { type: 'drop', vel: 0.05, dur: 1.6, send: 0.6, pan: fx * 2 - 1 });
        }
      });
    });
    dreamQ.push(() => pushStroke(-40, H * 0.62, W + 40, H * 0.4, Math.min(W, H) * 0.14, Math.min(W, H) * 0.12));
    dreamQ.push(() => pushStroke(W * 0.66, H + 40, W * 0.38, -40, Math.min(W, H) * 0.1, Math.min(W, H) * 0.1));
  }

  // ——— Recommencer : une goutte d'eau claire naît au milieu et grandit jusqu'aux bords. Elle repousse toute l'encre hors
  // de la cuve, par la même loi que les autres gouttes ; quand elle couvre tout, la mer est neuve. Si la mer est déjà
  // claire, c'est la mer du premier soir qui se rêve à nouveau, goutte après goutte.
  function reset() {
    if (wash || dreamQ.length) return null;
    const kept = drops.map(d => ({ ...d })), was = { total, ringAt, ringCount, lastWater };
    let img = null;
    if (mem) { memFlush(); img = makeCanvas(mem.w, mem.h); img.getContext('2d').drawImage(mem.c, 0, 0); }
    const undo = () => {
      wash = null; stroke = null; holdDrop = null; pend = null; combQ.length = 0; dreamQ.length = 0;
      drops.splice(0, drops.length, ...kept);
      mem = img ? memFrom(img) : null;
      ({ total, ringAt, ringCount, lastWater } = was);
      damageAll();
    };
    stroke = null; holdDrop = null; pend = null; combQ.length = 0; ringAt = null; ringCount = 0; total = 0;
    if (!drops.length && !mem) { dream(true); return { title: 'La mer du premier soir', undo }; }
    const x = W / 2, y = H * 0.46;
    wash = { x, y, t: 0, R: 0, end: Math.hypot(Math.max(x, W - x), Math.max(y, H - y)) * 1.05, d: { ink: -1, c: WATER.slice(), pts: circle(x, y, 1), bb: [x - 1, y - 1, x + 1, y + 1] } };
    drops.push(wash.d);
    audio.noise({ freq: 420, q: 0.5, dur: 2, vel: 0.07, type: 'lowpass', sweep: 2.6 });
    [7, 4, 2, 0].forEach((d, k) => audio.note(d, { type: 'drop', vel: 0.06, dur: 2, at: k * 0.22, send: 0.7 }));
    return { title: "L'eau est claire", more: 'Encore une fois : la mer du premier soir.', undo };
  }
  function stepWash(dt) {
    wash.t += dt;
    if (dt > 0.026 && wash.t > 0.12) wash.slow = true;
    const k = Math.min(1, wash.t / 1.7), R = Math.max(1, wash.end * k * k * (3 - 2 * k)), { x, y, d } = wash;
    pushDrop(x, y, R * R - wash.R * wash.R, d);
    wash.R = R;
    d.pts = circle(x, y, R);
    d.bb = [x - R, y - R, x + R, y + R];
    if (engine.frame % 6 === 0) trim();
    if (k >= 1) { drops.length = 0; mem = null; wash = null; }
    damageAll();
  }
  function save() {
    if (wash || dreamQ.length) { api.memory?.set('encre', null); return; } // en train de recommencer : rien à garder
    // au plus quelques milliers de points : chaque contour est simplifié (à un pixel près), puis, s'il le faut encore,
    // on ne garde qu'un point sur k
    const lean = drops.map(d => { const c = { pts: d.pts.slice() }; dp(c, 0.8); return c.pts; });
    let n = 0;
    for (const p of lean) n += p.length / 2;
    const step = Math.max(1, Math.ceil(n / 7000)), out = [];
    lean.forEach((q, k) => {
      const p = [];
      for (let i = 0; i < q.length; i += 2 * step) p.push(Math.round((q[i] / W) * 10000) / 10000, Math.round((q[i + 1] / H) * 10000) / 10000);
      if (p.length >= 6) out.push({ i: drops[k].ink, p });
    });
    let m = null;
    if (mem) {
      memFlush();
      let url = mem.c.toDataURL('image/webp', 0.8);
      if (!url.startsWith('data:image/webp')) url = mem.c.toDataURL('image/jpeg', 0.8);
      if (url.length < 600000) m = url;
    }
    api.memory?.set('encre', { n: total, d: out, m });
  }

  function water(g) {
    const bg = g.createRadialGradient(W * 0.5, H * 0.42, Math.min(W, H) * 0.1, W * 0.5, H * 0.5, Math.max(W, H) * 0.8);
    bg.addColorStop(0, '#0b1020'); bg.addColorStop(1, '#04060d');
    return bg;
  }
  // le contour est tracé en courbes qui passent par le milieu de ses segments : plus de facettes, plus de liseré, et
  // pas un point de plus (les pointes fines, faites de segments très courts, restent fines)
  function contour(g, p) {
    const n = p.length >> 1;
    g.beginPath();
    g.moveTo((p[2 * n - 2] + p[0]) / 2, (p[2 * n - 1] + p[1]) / 2);
    for (let i = 0; i < n; i++) {
      const x = p[2 * i], y = p[2 * i + 1], j = (i + 1) % n;
      g.quadraticCurveTo(x, y, (x + p[2 * j]) / 2, (y + p[2 * j + 1]) / 2);
    }
    g.closePath();
  }
  function fillDrop(g, d, bg) {
    g.fillStyle = d.ink < 0 ? bg : rgba(d.c);
    contour(g, d.pts);
    g.fill();
  }

  // ——— La mémoire de l'eau
  function memNew() {
    const s = small ? 0.5 : 0.45, M = Math.round(Math.max(W, H) * 0.07);
    const w = Math.max(2, Math.round((W + 2 * M) * s)), h = Math.max(2, Math.round((H + 2 * M) * s));
    const c = makeCanvas(w, h), g = c.getContext('2d', { willReadFrequently: true });
    g.setTransform(s, 0, 0, s, M * s, M * s);
    g.fillStyle = water(g);
    g.fillRect(-M, -M, W + 2 * M, H + 2 * M);
    const N = w * h, m = { c, g, w, h, s, M, img: null, A: null, S: new Uint32Array(N), U: new Float32Array(N), V: new Float32Array(N), U2: new Float32Array(N), V2: new Float32Array(N), box: null };
    memRead(m);
    return m;
  }
  function memFrom(img) {
    const m = memNew();
    m.g.save(); m.g.setTransform(1, 0, 0, 1, 0, 0); m.g.imageSmoothingEnabled = true; m.g.drawImage(img, 0, 0, m.w, m.h); m.g.restore();
    memRead(m);
    return m;
  }
  function waterAt(m, i, j) {
    const x = (i + 0.5) / m.s - m.M - W * 0.5, y = (j + 0.5) / m.s - m.M - H * 0.46, r0 = Math.min(W, H) * 0.1, r1 = Math.max(W, H) * 0.8;
    const t = clamp((Math.sqrt(x * x + y * y) - r0) / (r1 - r0), 0, 1);
    return 0xff000000 | (Math.round(32 - 19 * t) << 16) | (Math.round(16 - 10 * t) << 8) | Math.round(11 - 7 * t);
  }
  // relire le canevas : ce qu'il montre devient la nouvelle image d'origine, et la carte des déplacements repart de zéro
  function memRead(m) {
    m.img = m.g.getImageData(0, 0, m.w, m.h); m.A = new Uint32Array(m.img.data.buffer); m.box = null;
    m.S.set(m.A);
    for (let j = 0, k = 0; j < m.h; j++) for (let i = 0; i < m.w; i++, k++) { m.U[k] = i; m.V[k] = j; }
  }
  function memFlush() {
    if (!mem || !mem.box) return;
    const [i0, j0, i1, j1] = mem.box;
    mem.g.putImageData(mem.img, 0, 0, i0, j0, i1 - i0, j1 - j0);
    mem.box = null;
  }
  // les plus vieilles gouttes descendent dans la mémoire (jamais les dernières posées), jusqu'aux trois cinquièmes du budget
  function memBake() {
    if (!mem) mem = memNew(); else memFlush();
    const g = mem.g, bg = water(g), goal = BUDGET * 0.6;
    let n = count(), k = 0;
    while (k < drops.length - 8 && n > goal && drops[k] !== holdDrop?.d) { fillDrop(g, drops[k], bg); n -= drops[k].pts.length / 2; k++; }
    drops.splice(0, k);
    memRead(mem);
  }

  function render(box) {
    if (!layer || layer.width !== engine.canvas.width || layer.height !== engine.canvas.height) { layer = makeLayer(engine, true); box = null; }
    const g = layer.getContext('2d'), bg = water(g);
    g.save();
    if (box) {
      // calé sur les pixels de l'écran, pour qu'aucune couture ne se voie au bord du rectangle
      const dpr = engine.dpr || 1, x0 = Math.floor(Math.max(0, box[0]) * dpr) / dpr, y0 = Math.floor(Math.max(0, box[1]) * dpr) / dpr;
      const x1 = Math.ceil(Math.min(W, box[2]) * dpr) / dpr, y1 = Math.ceil(Math.min(H, box[3]) * dpr) / dpr;
      if (x1 <= x0 || y1 <= y0) { g.restore(); return; }
      g.beginPath(); g.rect(x0, y0, x1 - x0, y1 - y0); g.clip();
      box = [x0 - 4, y0 - 4, x1 + 4, y1 + 4];
    }
    paint(g, bg, box);
    g.restore();
  }
  function paint(g, bg, box) {
    if (mem) { memFlush(); g.imageSmoothingEnabled = true; g.drawImage(mem.c, -mem.M, -mem.M, W + 2 * mem.M, H + 2 * mem.M); }
    else { g.fillStyle = bg; g.fillRect(0, 0, W, H); }
    for (const d of drops) {
      const b = d.bb;
      if (box && b && (b[2] < box[0] || b[0] > box[2] || b[3] < box[1] || b[1] > box[3])) continue;
      fillDrop(g, d, bg);
    }
  }
  // sur un appareil qui peine, la vague qui emporte tout se peint en petit : rien n'est net dans ce qui s'en va
  function paintSoft(ctx) {
    const s = 0.8;
    if (!wash.c) wash.c = makeCanvas(W * s, H * s);
    const g = wash.c.getContext('2d', { alpha: false });
    g.setTransform(s, 0, 0, s, 0, 0);
    paint(g, water(g), null);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(wash.c, 0, 0, W, H);
  }

  let lastLabel = '';
  function update(dt, t) {
    if (wash) stepWash(dt);
    else if (dreamQ.length && engine.frame % 2 === 0) dreamQ.shift()();
    if (combQ.length) {
      // les pointes du peigne passent l'une après l'autre
      const c = combQ.shift();
      pushStroke(c[0], c[1], c[2], c[3], c[4], c[5]);
      if (!combQ.length) trim();
    }
    if (pend) {
      // un doigt rapide entraîne moins d'encre qu'un doigt lent : le pas est borné, la courbe reste sage
      const sg = clamp(Math.min(W, H) * 0.055, 20, 50), l = Math.hypot(pend.x1 - pend.x0, pend.y1 - pend.y0);
      if (l > 0.5) {
        pushStroke(pend.x0, pend.y0, pend.x1, pend.y1, Math.min(l * 0.95, sg * 0.75), sg);
        trim();
        if (Math.random() < 0.12) audio.noise({ freq: 1200 + Math.random() * 600, q: 1, dur: 0.25, vel: 0.016, type: 'bandpass' });
      }
      pend = null;
    }
    if (holdDrop && api.input.down) {
      const R = Math.min(holdDrop.R + dt * 44, Math.min(W, H) * 0.32);
      pushDrop(holdDrop.x, holdDrop.y, R * R - holdDrop.R * holdDrop.R, holdDrop.d);
      holdDrop.R = R;
      holdDrop.d.pts = circle(holdDrop.x, holdDrop.y, R);
      holdDrop.d.bb = [holdDrop.x - R, holdDrop.y - R, holdDrop.x + R, holdDrop.y + R];
      if (engine.frame % 6 === 0) trim();
      // la goutte qui grandit pousse tout, mais surtout près d'elle : on repeint autour, et tout l'écran de temps en temps
      if (engine.frame % 8 === 0) damageAll(); else damage(holdDrop.x - R * 4, holdDrop.y - R * 4, holdDrop.x + R * 4, holdDrop.y + R * 4);
    }
    for (let i = ripples.length - 1; i >= 0; i--) { ripples[i].t += dt; if (ripples[i].t > 1.8) ripples.splice(i, 1); }
    // quand on ne touche plus à rien, la mer se dépose elle-même une goutte, de loin en loin
    if (engine.idle() > 14) {
      idleDrop -= dt;
      if (idleDrop < 0) { idleDrop = 7 + Math.random() * 6; const k = (Math.random() * INKS.length) | 0; drip(W * (0.2 + Math.random() * 0.6), H * (0.2 + Math.random() * 0.55), baseR() * (0.6 + Math.random() * 0.5), Math.random() < 0.3 ? -1 : k); }
    } else idleDrop = 2;
    if (printFx) {
      printFx.t += dt;
      if (!printFx.cleared && printFx.t > 0.7) { printFx.cleared = true; drops.length = 0; mem = null; ringAt = null; damageAll(); }
      if (printFx.t > 4.4) printFx = null;
    }
    const lb = `${total} goutte${total > 1 ? 's' : ''} · ${inkIdx < 0 ? 'eau claire' : 'encre ' + INKS[inkIdx].name}`;
    if (lb !== lastLabel) { lastLabel = lb; api.label(lb); }
  }

  function draw(ctx, t) {
    if (wash?.slow) paintSoft(ctx);
    else {
      if (dmg || !layer) { render(dmg === 'all' ? null : dmg); dmg = null; }
      blit(ctx, layer);
    }
    // le reflet de la lune, qui glisse lentement sur l'eau, et le bord des gouttes qui frémit encore
    ctx.globalCompositeOperation = 'lighter';
    const mx = W * (0.5 + 0.3 * Math.sin(t * 0.03)), my = H * (0.36 + 0.08 * Math.cos(t * 0.021));
    drawGlow(ctx, glow([150, 170, 230], 64), mx, my, Math.max(W, H) * 0.42, 0.06);
    drawGlow(ctx, glow([200, 210, 255], 32), mx, my, Math.min(W, H) * 0.1, 0.05);
    ctx.globalAlpha = 1;
    ctx.lineWidth = 1;
    for (const r of ripples) {
      const k = r.t / 1.8;
      for (let j = 0; j < 2; j++) {
        ctx.strokeStyle = `rgba(200,215,255,${(1 - k) * (0.22 - j * 0.08)})`;
        ctx.beginPath(); ctx.arc(r.x, r.y, r.r + k * 110 + j * 14, 0, TAU); ctx.stroke();
      }
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    // le tirage : la feuille se pose, puis se relève en emportant le motif
    if (printFx) {
      const k = printFx.t, a = k < 0.6 ? k / 0.6 : k < 3.4 ? 1 : Math.max(0, 1 - (k - 3.4) / 1);
      const lift = k > 3.4 ? (k - 3.4) * H * 0.12 : 0;
      ctx.globalAlpha = a;
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,0.5)';
      ctx.shadowBlur = 30;
      ctx.drawImage(printFx.c, 0, -lift, W, H);
      ctx.restore();
      ctx.globalAlpha = 1;
    }
  }

  return { resize, update, draw, down, move, up, tap, longpress, save, reset, destroy() { bar.remove(); } };
}
