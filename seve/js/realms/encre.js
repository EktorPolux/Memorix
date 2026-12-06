// Sève — La Mer d'Encre : le suminagashi, « l'encre qui flotte ». Une goutte posée sur l'eau repousse toutes les autres
// en anneaux ; un trait de doigt les peigne, comme les marbreurs turcs de l'ebru. Rien n'est une image : chaque goutte est
// un contour, déformé point par point par les transformations exactes du marbrage mathématique (Jaffer, Lu et al., 2012),
// subdivisé là où il s'étire. L'encre reste nette à toutes les échelles.
import { TAU, clamp, glow, drawGlow, makeLayer, blit, makeCanvas, rgba, mixRgb, makeNoise } from '../engine.js';
import { koi } from '../etres.js';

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
  const carp = koi(); // sous l'encre, de temps en temps, une carpe passe
  const q = engine.quality;
  const noise = makeNoise(77);
  let W = api.W, H = api.H;
  let layer = null, dirty = true;
  const drops = []; // { ink: indice ou -1 pour l'eau claire, c: couleur, pts: [x0, y0, x1, y1, …] }
  const ripples = [], specks = [];
  let inkIdx = 0, holdDrop = null, stroke = null, printFx = null, comb = 0;
  let ringAt = null, ringCount = 0, total = 0, lastWater = true, idleDrop = 0;
  // un budget de points : au-delà, on simplifie les contours (invisiblement), puis les plus vieilles gouttes s'en vont
  const small = engine.coarse || q < 0.8;
  const BUDGET = small ? 12000 : 20000, MAXE = small ? 6.5 : 5, MINE = 0.9;
  // pendant un geste, l'encre se peint en demi-résolution (quatre fois moins de pixels) ; dès que le doigt se lève,
  // elle redevient parfaitement nette
  let low = null, active = 0, lowShown = false;
  let pend = null;
  const baseR = () => clamp(Math.min(W, H) * 0.05, 18, 44);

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
    const tol = offscreen(tax, tay) && offscreen(tbx, tby) ? MAXE * 10 : MAXE;
    if (depth > 6 || out.length > cap || Math.abs(tbx - tax) + Math.abs(tby - tay) <= tol) return;
    const mx = (ax + bx) / 2, my = (ay + by) / 2;
    map(mx, my, tmp);
    const tmx = tmp[0], tmy = tmp[1];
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
    bound(d);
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
    for (const s of specks) { map(s.x, s.y, tmp); s.x = tmp[0]; s.y = tmp[1]; }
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
    for (const s of specks) { map(s.x, s.y, tmp); s.x = tmp[0]; s.y = tmp[1]; }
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
    dirty = true;
    return d;
  }
  // trop de points : d'abord on simplifie (des points plus proches qu'un pixel n'apportent rien), puis les plus vieilles
  // gouttes, repoussées au loin, s'en vont
  const count = () => { let n = 0; for (const d of drops) n += d.pts.length / 2; return n; };
  function simplify(d, tol) {
    const p = d.pts, res = [p[0], p[1]];
    for (let i = 2; i < p.length; i += 2) {
      const lx = res[res.length - 2], ly = res[res.length - 1], x = p[i], y = p[i + 1];
      if (Math.abs(x - lx) + Math.abs(y - ly) > (offscreen(x, y) ? tol * 10 : tol)) res.push(x, y);
    }
    if (res.length >= 6) d.pts = res;
  }

  function trim() {
    let n = count(), tol = MINE;
    while (n > BUDGET && tol < 5) { tol *= 1.7; for (const d of drops) simplify(d, tol); n = count(); }
    while (n > BUDGET && drops.length > 4) n -= drops.shift().pts.length / 2;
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
    const n = W < 560 ? 6 : 8, dir = comb % 2, z = Math.min(W, H) * 0.13;
    for (let k = 0; k < n; k++) {
      const f = (k + 0.5) / n, s = k % 2 ? -1 : 1;
      if (dir) { const x = W * f; pushStroke(x, s > 0 ? -80 : H + 80, x, s > 0 ? H + 80 : -80, z, (W / n) * 0.34); }
      else { const y = H * f; pushStroke(s > 0 ? -80 : W + 80, y, s > 0 ? W + 80 : -80, y, z, (H / n) * 0.34); }
    }
    comb++;
    dirty = true;
    trim();
    audio.noise({ freq: 900, q: 0.6, dur: 1.2, vel: 0.05, type: 'bandpass', sweep: 0.6 });
    if (comb >= 2 && total >= 8) secrets.find('ebru');
  }
  function doPrint() {
    if (printFx || !drops.length) return;
    // le tirage : une feuille se pose, boit l'encre, et se relève avec le motif, à l'endroit où il était
    const c = makeCanvas(Math.round(W), Math.round(H)), g = c.getContext('2d');
    g.fillStyle = rgba(PAPER);
    g.fillRect(0, 0, W, H);
    for (const d of drops) {
      g.fillStyle = rgba(d.ink < 0 ? PAPER : mixRgb(INKS[d.ink].paper, d.c.map(v => v * 0.25), 0.15));
      g.beginPath();
      const p = d.pts;
      g.moveTo(p[0], p[1]);
      for (let i = 2; i < p.length; i += 2) g.lineTo(p[i], p[i + 1]);
      g.closePath();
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

  function down(p) { stroke = { x: p.x, y: p.y, moved: 0, id: p.id }; }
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
  function tap(p) { drip(p.x, p.y, baseR() * (0.85 + Math.random() * 0.3), inkIdx); }
  // maintenir : la goutte grandit tant que le doigt reste posé (deux gouttes au même centre s'additionnent : r² + r'²)
  function longpress(p) {
    if (stroke && stroke.moved > 8) return;
    const R = baseR() * 0.8;
    holdDrop = { x: p.x, y: p.y, R, d: null };
    holdDrop.d = addDrop(p.x, p.y, R, inkIdx);
    total++;
    audio.note(1, { type: 'soft', vel: 0.08, dur: 2.4, send: 0.6 });
  }

  // ——— Le décor vivant : des paillettes d'or qui flottent, et le reflet de la lune qui glisse sur l'eau
  function resize(w, h) {
    const sx = w / (W || w), sy = h / (H || h);
    if (sx !== 1 || sy !== 1) for (const d of drops) for (let i = 0; i < d.pts.length; i += 2) { d.pts[i] *= sx; d.pts[i + 1] *= sy; }
    W = w; H = h;
    dirty = true;
    if (!specks.length) for (let i = 0; i < 26; i++) specks.push({ x: Math.random() * W, y: Math.random() * H, s: 0.6 + Math.random() * 1.4, ph: Math.random() * TAU });
  }
  resize(W, H);

  // la mer se souvient de ses encres (contours simplifiés), sinon elle commence par une ronde d'anneaux
  const saved = api.memory?.get('encre');
  if (saved && Array.isArray(saved.d) && saved.d.length) {
    for (const s of saved.d) {
      if (!Array.isArray(s.p) || s.p.length < 6) continue;
      const pts = s.p.map((v, i) => (i % 2 ? v * H : v * W));
      const d = { ink: s.i, c: s.i < 0 ? WATER.slice() : inkColor(clamp(s.i | 0, 0, INKS.length - 1)), pts };
      bound(d);
      drops.push(d);
    }
    total = saved.n | 0;
  } else {
    // une mer déjà rêvée : un grand rond d'anneaux, quatre plus petits, puis deux traits de doigt qui les étirent en volutes
    const R = baseR(), sets = [[0.5, 0.45, 13, 0, 1], [0.2, 0.28, 7, 3, 1], [0.8, 0.3, 7, 2, 4], [0.24, 0.72, 6, 4, 0], [0.78, 0.7, 7, 5, 1]];
    for (const [fx, fy, n, a, b] of sets) for (let k = 0; k < n; k++) addDrop(W * fx, H * fy, R * (1.08 - k * 0.025), k % 2 ? -1 : k % 4 === 0 ? a : b);
    pushStroke(-40, H * 0.62, W + 40, H * 0.4, Math.min(W, H) * 0.14, Math.min(W, H) * 0.12);
    pushStroke(W * 0.66, H + 40, W * 0.38, -40, Math.min(W, H) * 0.1, Math.min(W, H) * 0.1);
  }
  function save() {
    // au plus quelques milliers de points : on garde un point sur k, en proportion de l'écran
    let n = 0;
    for (const d of drops) n += d.pts.length / 2;
    const step = Math.max(1, Math.ceil(n / 5000)), out = [];
    for (const d of drops) {
      const p = [];
      for (let i = 0; i < d.pts.length; i += 2 * step) p.push(Math.round((d.pts[i] / W) * 10000) / 10000, Math.round((d.pts[i + 1] / H) * 10000) / 10000);
      if (p.length >= 6) out.push({ i: d.ink, p });
    }
    api.memory?.set('encre', { n: total, d: out });
  }

  function render(half) {
    let g;
    if (half) {
      const dpr = (engine.dpr || 1) * 0.5, w = Math.max(1, Math.round(W * dpr)), h = Math.max(1, Math.round(H * dpr));
      if (!low || low.width !== w || low.height !== h) low = makeCanvas(w, h);
      g = low.getContext('2d', { alpha: false });
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
    } else {
      if (!layer || layer.width !== engine.canvas.width || layer.height !== engine.canvas.height) layer = makeLayer(engine, true);
      g = layer.getContext('2d');
    }
    const bg = g.createRadialGradient(W * 0.5, H * 0.42, Math.min(W, H) * 0.1, W * 0.5, H * 0.5, Math.max(W, H) * 0.8);
    bg.addColorStop(0, '#0b1020'); bg.addColorStop(1, '#04060d');
    g.fillStyle = bg;
    g.fillRect(0, 0, W, H);
    for (const d of drops) {
      if (d.ink < 0) { g.fillStyle = bg; } else g.fillStyle = rgba(d.c);
      g.beginPath();
      const p = d.pts;
      g.moveTo(p[0], p[1]);
      for (let i = 2; i < p.length; i += 2) g.lineTo(p[i], p[i + 1]);
      g.closePath();
      g.fill();
    }
    dirty = false;
  }

  let lastLabel = '';
  function update(dt, t) {
    carp.update(dt, t, { W, H, ripple: (x, y) => { if (ripples.length < 12) ripples.push({ x, y, r: 3, t: 0 }); } });
    if (pend) {
      // un doigt rapide entraîne moins d'encre qu'un doigt lent : le pas est borné, la courbe reste sage
      const sg = clamp(Math.min(W, H) * 0.055, 20, 50), l = Math.hypot(pend.x1 - pend.x0, pend.y1 - pend.y0);
      if (l > 0.5) {
        pushStroke(pend.x0, pend.y0, pend.x1, pend.y1, Math.min(l * 0.95, sg * 0.75), sg);
        trim();
        dirty = true;
        active = 0.18;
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
      dirty = true;
      active = 0.18;
    }
    for (let i = ripples.length - 1; i >= 0; i--) { ripples[i].t += dt; if (ripples[i].t > 1.8) ripples.splice(i, 1); }
    for (const s of specks) {
      s.x += noise.n2(s.y * 0.004, t * 0.05 + s.ph) * 9 * dt;
      s.y += noise.n2(s.x * 0.004 + 7, t * 0.05 + s.ph) * 7 * dt;
      if (s.x < -10) s.x = W + 10; if (s.x > W + 10) s.x = -10; if (s.y < -10) s.y = H + 10; if (s.y > H + 10) s.y = -10;
    }
    // quand on ne touche plus à rien, la mer se dépose elle-même une goutte, de loin en loin
    if (engine.idle() > 14) {
      idleDrop -= dt;
      if (idleDrop < 0) { idleDrop = 7 + Math.random() * 6; const k = (Math.random() * INKS.length) | 0; drip(W * (0.2 + Math.random() * 0.6), H * (0.2 + Math.random() * 0.55), baseR() * (0.6 + Math.random() * 0.5), Math.random() < 0.3 ? -1 : k); }
    } else idleDrop = 2;
    if (printFx) {
      printFx.t += dt;
      if (!printFx.cleared && printFx.t > 0.7) { printFx.cleared = true; drops.length = 0; ringAt = null; dirty = true; }
      if (printFx.t > 4.4) printFx = null;
    }
    const lb = `${total} goutte${total > 1 ? 's' : ''} · ${inkIdx < 0 ? 'eau claire' : 'encre ' + INKS[inkIdx].name}`;
    if (lb !== lastLabel) { lastLabel = lb; api.label(lb); }
  }

  function draw(ctx, t) {
    active = Math.max(0, active - 1 / 60);
    if (active > 0) {
      if (dirty || !lowShown) { render(true); lowShown = true; }
      ctx.drawImage(low, 0, 0, W, H);
    } else {
      if (dirty || lowShown || !layer) { render(false); lowShown = false; }
      blit(ctx, layer);
    }
    carp.draw(ctx, t, { alpha: 0.4 });
    // le reflet de la lune, qui glisse lentement sur l'eau, et le bord des gouttes qui frémit encore
    ctx.globalCompositeOperation = 'lighter';
    const mx = W * (0.5 + 0.3 * Math.sin(t * 0.03)), my = H * (0.36 + 0.08 * Math.cos(t * 0.021));
    drawGlow(ctx, glow([150, 170, 230], 64), mx, my, Math.max(W, H) * 0.42, 0.06);
    drawGlow(ctx, glow([200, 210, 255], 32), mx, my, Math.min(W, H) * 0.1, 0.05);
    ctx.lineWidth = 1;
    for (const r of ripples) {
      const k = r.t / 1.8;
      for (let j = 0; j < 2; j++) {
        ctx.strokeStyle = `rgba(200,215,255,${(1 - k) * (0.22 - j * 0.08)})`;
        ctx.beginPath(); ctx.arc(r.x, r.y, r.r + k * 110 + j * 14, 0, TAU); ctx.stroke();
      }
    }
    const gold = glow([255, 214, 140], 8);
    for (const s of specks) drawGlow(ctx, gold, s.x, s.y, s.s * 2.4, 0.35 + 0.25 * Math.sin(t * 1.3 + s.ph));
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

  return { resize, update, draw, down, move, up, tap, longpress, save, destroy() { bar.remove(); } };
}
