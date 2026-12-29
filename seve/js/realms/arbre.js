// Sève — L'Arbre-Monde : le carrefour. Un arbre qui pousse vers la lumière, un ciel qui tourne, des fruits qui sont des portes.
import { TAU, clamp, lerp, smoothstep, rng, glow, drawGlow, hexToRgb, rgba, mixRgb, segDist, easeOutBack, makeCanvas, makeNoise, makeLayer, blit, labelFont, proseFont, fr } from '../engine.js';
import { murmuration } from '../etres.js';

export const mood = {
  root: 146.83, scale: 'majPenta', wave: 'triangle', chord: [0, 7, 12, 16], pad: 0.05, cutoff: 760, lfo: 0.05,
  noise: { type: 'bandpass', freq: 420, q: 0.5, gain: 0.018, gust: 0.8, gustRate: 0.09 },
};

const DAY = 150; // un jour entier, en secondes
const SKY = [
  [0.0, '#03030f', '#0b0a24'],
  [0.2, '#05061c', '#1f1840'],
  [0.27, '#1a1d48', '#d98a6c'],
  [0.35, '#20406f', '#86a9bf'],
  [0.5, '#24558f', '#9ec3d8'],
  [0.65, '#22477a', '#c4a68c'],
  [0.73, '#1b1440', '#e0745a'],
  [0.8, '#0c0a2a', '#3b2050'],
  [1.0, '#03030f', '#0b0a24'],
].map(([p, a, b]) => [p, hexToRgb(a), hexToRgb(b)]);

function skyAt(ph) {
  for (let i = 0; i < SKY.length - 1; i++) {
    const [p0, a0, b0] = SKY[i], [p1, a1, b1] = SKY[i + 1];
    if (ph >= p0 && ph <= p1) {
      const k = smoothstep(0, 1, (ph - p0) / (p1 - p0));
      return [mixRgb(a0, a1, k), mixRgb(b0, b1, k)];
    }
  }
  return [SKY[0][1], SKY[0][2]];
}

// L'horloge du monde survit aux allers-retours : le ciel continue de tourner pendant ton voyage
let dayClock = 0.755 * DAY;
let hasGerminated = false;
const treeCache = new Map();

const BARK_DAY = hexToRgb('#2a1c1e'), BARK_NIGHT = hexToRgb('#0a0712');
const LEAF_DAY = ['#2f6b55', '#4d8a5e', '#25564c'].map(hexToRgb);
const LEAF_NIGHT = ['#1f7f78', '#4b4796', '#2a7a5c'].map(hexToRgb);
const GOLD = hexToRgb('#ffd48a');
const VEL = 1.15; // vitesse de la sève qui monte, en unités d'arbre par seconde
const GROW_V = 0.7, SPROUT_DELAY = 0.09; // la pousse : vitesse du tronc, et le temps qu'un rameau met à naître
// Le jardin au pied de l'arbre se souvient de ce qu'on y a planté, même après une longue balade
const GARDEN_KEY = 'seve.jardin';
const SPROUT_COLS = [[255, 214, 140], [190, 160, 255], [130, 240, 200], [255, 160, 200]];
const BLOOM_MS = 4 * 60 * 1000; // une pousse met quatre minutes à fleurir
function loadGarden() {
  try { const g = JSON.parse(localStorage.getItem(GARDEN_KEY) || '[]'); return Array.isArray(g) ? g.filter(s => s && isFinite(s.u)).slice(-28) : []; } catch (_) { return []; }
}
function saveGarden(list) {
  try {
    localStorage.setItem(GARDEN_KEY, JSON.stringify(list.map(s => ({ u: +s.u.toFixed(4), h: Math.round(s.h), lean: +s.lean.toFixed(3), curl: +s.curl.toFixed(3), ph: +s.ph.toFixed(2), ci: s.ci, born: s.born, petals: s.petals }))));
  } catch (_) { /* stockage indisponible : le jardin vivra le temps de la page */ }
}
const WK = 0.0158; // épaisseur d'une brindille, en unités d'arbre

// ——— Colonisation de l'espace (Runions, Lane & Prusinkiewicz, 2007)
// Des points attracteurs remplissent une couronne ; chaque bourgeon pousse vers ceux qui sont les plus proches de lui.
function colonize(seed, portrait, q) {
  const R = rng(seed);
  const NA = Math.round((portrait ? 1300 : 1800) * (q < 0.8 ? 0.7 : 1));
  const rx = portrait ? 1.12 : 1.9, ry = portrait ? 1.42 : 1.12, cx = 0, cy = portrait ? -2.3 : -2.0;
  const di = 0.5, dk = 0.055, D = q < 0.8 ? 0.06 : 0.05, MAXN = q < 0.8 ? 2200 : 3200;
  const ax = [], ay = [];
  for (let guard = 0; ax.length < NA && guard < NA * 30; guard++) {
    const x = R() * 2 - 1, y = R() * 2 - 1;
    const a = Math.atan2(y, x), r = Math.hypot(x, y);
    const edge = 0.84 + 0.12 * Math.sin(a * 3 + 1.3) + 0.07 * Math.sin(a * 7 + 0.4);
    if (r > edge) continue;
    if (y > 0.3 && R() < 0.5) continue; // une couronne plus légère par en dessous
    ax.push(cx + x * rx);
    ay.push(cy + y * ry);
  }
  const A = ax.length, alive = new Uint8Array(A).fill(1);
  const px = [], py = [], par = [];
  const grid = new Map();
  const key = (ix, iy) => (ix + 512) * 2048 + (iy + 512);
  const add = (x, y, p) => {
    const i = px.length;
    px.push(x); py.push(y); par.push(p);
    const k = key(Math.floor(x / di), Math.floor(y / di));
    let c = grid.get(k);
    if (!c) grid.set(k, (c = []));
    c.push(i);
    return i;
  };
  const nearest = (x, y) => {
    const ix = Math.floor(x / di), iy = Math.floor(y / di);
    let best = -1, bd = di * di;
    for (let gx = -1; gx <= 1; gx++) for (let gy = -1; gy <= 1; gy++) {
      const c = grid.get(key(ix + gx, iy + gy));
      if (!c) continue;
      for (const i of c) {
        const d = (px[i] - x) * (px[i] - x) + (py[i] - y) * (py[i] - y);
        if (d < bd) { bd = d; best = i; }
      }
    }
    return best;
  };
  // le tronc monte droit jusqu'à sentir la couronne
  let cur = add(0, 0, -1);
  for (let k = 0; k < 300; k++) {
    let near = false;
    for (let i = 0; i < A && !near; i++) near = (ax[i] - px[cur]) ** 2 + (ay[i] - py[cur]) ** 2 < di * di;
    if (near) break;
    cur = add(px[cur] + (R() - 0.5) * D * 0.2, py[cur] - D, cur);
  }
  const pull = new Map();
  for (let it = 0; it < 400 && px.length < MAXN; it++) {
    pull.clear();
    for (let i = 0; i < A; i++) {
      if (!alive[i]) continue;
      const n = nearest(ax[i], ay[i]);
      if (n < 0) continue;
      const dx = ax[i] - px[n], dy = ay[i] - py[n], l = Math.hypot(dx, dy) || 1;
      let g = pull.get(n);
      if (!g) pull.set(n, (g = [0, 0, 0]));
      g[0] += dx / l; g[1] += dy / l; g[2]++;
    }
    if (!pull.size) break;
    const fresh = [];
    for (const [n, g] of pull) {
      let vx = g[0] / g[2] + (R() - 0.5) * 0.14, vy = g[1] / g[2] - 0.16 + (R() - 0.5) * 0.14;
      const l = Math.hypot(vx, vy) || 1;
      fresh.push(add(px[n] + (vx / l) * D, py[n] + (vy / l) * D, n));
    }
    for (let i = 0; i < A; i++) {
      if (!alive[i]) continue;
      for (const f of fresh) if ((ax[i] - px[f]) ** 2 + (ay[i] - py[f]) ** 2 < dk * dk) { alive[i] = 0; break; }
    }
  }

  // Nœuds : chaque nœud est un segment qui part du bout de son parent
  const nodes = px.map((x, i) => ({ i, x, y: py[i], parent: null, kids: [], w: 1, len: 0, rel: 0, abs0: 0, dist: 0 }));
  for (let i = 1; i < nodes.length; i++) { const n = nodes[i]; n.parent = nodes[par[i]]; n.parent.kids.push(n); }
  for (let i = nodes.length - 1; i >= 0; i--) {
    const n = nodes[i];
    if (n.kids.length) n.w = Math.sqrt(n.kids.reduce((s, c) => s + c.w * c.w, 0));
  }
  for (const n of nodes) {
    const p = n.parent;
    if (!p) continue;
    const dx = n.x - p.x, dy = n.y - p.y;
    n.len = Math.hypot(dx, dy);
    n.abs0 = Math.atan2(dx, -dy);
    let rel = n.abs0 - p.abs0;
    rel = Math.atan2(Math.sin(rel), Math.cos(rel));
    n.rel = rel;
    n.dist = p.dist + n.len;
    n.ph = n.x * 2.3 + R() * 0.6;
  }
  nodes[0].ph = 0;
  const twigs = nodes.filter(n => n.parent && n.w <= 1.5);
  for (const n of twigs) {
    n.leaves = [];
    const k = n.w <= 1.25 ? 2 : 1;
    // trois sortes de feuilles, par bouquets : rondes, en amande, en trèfle
    const kind = ((n.i * 2654435761) >>> 0) % 7 < 3 ? 0 : ((n.i * 40503) >>> 0) % 5 < 3 ? 1 : 2;
    for (let j = 0; j < k; j++) n.leaves.push({ a: R() * TAU, d: 0.008 + R() * 0.055, r: 0.011 + R() * 0.013, tone: (R() * 3) | 0, kind });
  }
  // au bout de chaque rameau, deux fourches de plus, puis deux encore : le dessin devient fractal
  for (const n of nodes) {
    if (!n.parent || n.kids.length) continue;
    const l1 = 0.04 + R() * 0.025, a1 = 0.3 + R() * 0.22, spr = [-1, -a1, l1, -1, a1 * 0.85, l1 * 0.9];
    for (const p of [0, 1]) { const l2 = l1 * (0.58 + R() * 0.15), a2 = 0.32 + R() * 0.22; spr.push(p, -a2, l2, p, a2, l2 * 0.85); }
    n.spr = spr;
  }
  // La pousse est fractale : la suite la plus épaisse prolonge sa branche, les autres naissent d'elle un peu après.
  // Le tronc monte d'abord, puis les maîtresses branches, puis leurs rameaux, chaque ordre un peu plus lent.
  let growEnd = 0;
  for (const n of nodes) {
    const p = n.parent;
    if (!p) { n.ord = 0; n.t0 = n.t1 = 0; continue; }
    let main = p.kids[0];
    for (const c of p.kids) if (c.w > main.w) main = c;
    n.ord = n === main ? p.ord : p.ord + 1;
    const v = GROW_V * Math.pow(0.84, Math.min(n.ord, 7));
    n.t0 = p.t1 + (n === main ? 0 : SPROUT_DELAY * (0.6 + R() * 0.8));
    n.t1 = n.t0 + n.len / v;
    growEnd = Math.max(growEnd, n.t1);
  }
  // L'écorce en plaques, comme un stipe de palmier : des rangées de losanges le long du tronc et des maîtresses
  // branches, espacées selon l'épaisseur, décalées d'une demi-plaque d'une rangée à l'autre
  const rows = [];
  for (const n of nodes) {
    const p = n.parent;
    if (!p) { n.rph = 0; continue; }
    const wu = branchPx(n, WK), wn = WK * (0.5 + 0.15 * Math.pow(n.w, 1.8)), sp = Math.max(wn * 0.46, 1e-4);
    n.rph = p.rph + n.len / sp;
    if (wu < 0.024) continue;
    for (let k = Math.ceil(p.rph); k < n.rph; k++) rows.push([n.i, (k - p.rph) / (n.rph - p.rph), k, sp]);
  }
  let minX = 0, maxX = 0, minY = 0, cminX = 1e9, cmaxX = -1e9, cminY = 1e9, cmaxY = -1e9, maxDist = 0, wMax = 0;
  for (const n of nodes) {
    minX = Math.min(minX, n.x); maxX = Math.max(maxX, n.x); minY = Math.min(minY, n.y);
    maxDist = Math.max(maxDist, n.dist); wMax = Math.max(wMax, n.w);
  }
  for (const n of twigs) { cminX = Math.min(cminX, n.x); cmaxX = Math.max(cmaxX, n.x); cminY = Math.min(cminY, n.y); cmaxY = Math.max(cmaxY, n.y); }
  return { nodes, twigs, rows, growEnd, bbox: { minX, maxX, minY }, crown: { minX: cminX, maxX: cmaxX, minY: cminY, maxY: cmaxY }, maxDist, wMax };
}

// Les petits esprits de l'écorce se souviennent de leurs visites : la première fois, il faut les mériter
const SPIRIT_KEY = 'seve.esprits';
const loadSpirits = () => { try { return +localStorage.getItem(SPIRIT_KEY) || 0; } catch (_) { return 0; } };
const saveSpirits = n => { try { localStorage.setItem(SPIRIT_KEY, String(n)); } catch (_) { /* stockage indisponible */ } };

// L'épaisseur dessinée : fine aux brindilles, massive au tronc, évasée au pied
const branchPx = (n, k) => k * (0.5 + 0.15 * Math.pow(n.w, 1.8)) * (1 + 1.6 * Math.exp(-n.dist / 0.35));
// Les saisons de l'Arbre suivent l'heure réelle : un tour complet en neuf minutes, le même pour toutes les visites
const SEASON_MS = 9 * 60 * 1000;
const SEASON_NAMES = ['printemps', 'été', 'automne', 'hiver'];
const SEASON_TINTS = [[150, 215, 130], [40, 118, 76], [206, 128, 56], [132, 162, 204]].map(c => c);
function seasonNow() {
  const f = ((Date.now() / SEASON_MS) % 1) * 4, i = Math.floor(f) % 4, j = (i + 1) % 4, k = smoothstep(0.75, 1, f - Math.floor(f));
  return { i, k, tint: mixRgb(SEASON_TINTS[i], SEASON_TINTS[j], k), w: [0, 1, 2, 3].map(s => (s === i ? 1 - k : s === j ? k : 0)) };
}

export function create(api, meta, opts = {}) {
  const { audio, secrets, input, engine } = api;
  const noise = makeNoise(secrets.seed + 3);
  const R = rng(secrets.seed + 11);
  const q = engine.quality;
  let W = api.W, H = api.H;
  let S = 1, rootX = 0, groundY = 0;
  const flock = murmuration(engine.coarse); // de temps en temps, des étourneaux dansent au-dessus des collines

  const portrait = H > W * 1.1;
  const ck = `${secrets.seed}|${portrait}|${q < 0.8}`;
  if (!treeCache.has(ck)) treeCache.set(ck, colonize(secrets.seed, portrait, q));
  const tree = treeCache.get(ck);
  const nodes = tree.nodes, twigs = tree.twigs;
  const GROW_DUR = tree.growEnd + 1.7;

  // ——— Les fruits : une porte par tableau, suspendus en lanternes autour de la couronne
  const portalRealms = api.realms.filter(r => r.id !== 'arbre' && !r.hidden);
  const fruits = portalRealms.map((realm, k) => ({
    realm, idx: k, color: hexToRgb(realm.color),
    u: lerp(-1.95, 1.95, portalRealms.length > 1 ? k / (portalRealms.length - 1) : 0.5),
    anchor: null, rx: 0, ry: 0, x: 0, y: 0, hover: 0, swing: 0, swingV: 0, flash: 0,
  }));
  const anchorsPool = nodes.filter(n => n.w >= 1.3 && n.w <= 6 && n.parent);

  // ——— Fleurs : une par secret trouvé, sur des brindilles choisies une fois pour toutes
  const flowerSlots = twigs.filter(n => n.w <= 1.25).sort((a, b) => ((a.i * 2654435761) % 1000) - ((b.i * 2654435761) % 1000)).filter((_, i) => i % 5 === 0);
  const bloomT = new Map();
  const unsub = secrets.onFind(s => bloomT.set(s.id, engine.t));

  // ——— Décor : collines, étoiles, herbe, lucioles
  const hills = [0, 1, 2].map(l => {
    const pts = [];
    for (let i = 0; i <= 64; i++) pts.push(noise.fbm2(i * 0.09 + l * 17, l * 3.1, 3));
    return pts;
  });
  const stars = Array.from({ length: Math.round(260 * q) }, () => ({ x: R(), y: Math.pow(R(), 1.4) * 0.78, s: R() < 0.08 ? 1.6 : 0.7 + R() * 0.7, tw: 0.5 + R() * 2.5, ph: R() * TAU, warm: R() }));
  let blades = [], flies = [], motes = [];

  // ——— Les habitants des collines : des êtres à nous, dans l'esprit des contes du Nord. Une colline qui dort, et qui
  // parfois ouvre deux petits yeux, ou se lève pour aller se recoucher plus loin ; des guetteurs cachés dans l'herbe, si
  // timides qu'un doigt qui approche les fait replonger ; et certains soirs, un grand marcheur de brume qui passe derrière
  // les montagnes, perché sur ses quatre pattes interminables.
  // La dormeuse se couche dans les creux les plus bas des collines du milieu, de part et d'autre de l'arbre : on l'y voit
  const HOME_U = (() => {
    const pts = hills[1], n = pts.length - 1, best = [[0.2, 9], [0.8, 9]];
    for (let i = 0; i <= n; i++) {
      const u = i / n, side = u > 0.1 && u < 0.3 ? 0 : u > 0.7 && u < 0.9 ? 1 : -1;
      if (side >= 0 && pts[i] < best[side][1]) best[side] = [u, pts[i]];
    }
    return [best[0][0], best[1][0]];
  })();
  const beast = { home: Math.random() < 0.5 ? 0 : 1, u: 0, from: 0, to: 0, walk: -1, walkDur: 10, nextWalk: 170 + Math.random() * 150,
    open: 0, eyesT: 0, nextEyes: 9 + Math.random() * 14, blink: 0, nextBlink: 1.5, look: 0, lookTo: 0, nextLook: 1, notice: 0, nx: 0, ex: 0, box: null };
  beast.u = HOME_U[beast.home];
  const peek = { on: false, next: 10 + Math.random() * 16 };
  const walker = { on: false, next: 70 + Math.random() * 90, x: 0, dir: 1, ph: 0 };
  const bez = (a, b, c, d, u) => { const v = 1 - u; return v * v * v * a + 3 * v * v * u * b + 3 * v * u * u * c + u * u * u * d; };

  function updateDwellers(dt, t, night) {
    if (state !== 'live') return;
    // la colline qui dort
    const b = beast;
    if (b.walk < 0) {
      b.nextWalk -= dt;
      if (b.nextWalk <= 0 && b.notice <= 0) {
        // le plus souvent, elle se retourne et se recouche un peu plus loin ; parfois, elle part de l'autre côté de l'arbre
        const far = Math.random() < 0.3;
        if (far) b.home = 1 - b.home;
        b.from = b.u;
        b.to = far ? HOME_U[b.home] : clamp(HOME_U[b.home] + (Math.random() - 0.5) * 0.14, 0.07, 0.93);
        b.walkDur = Math.abs(b.to - b.from) * 70 + 7;
        b.walk = 0;
        b.nextWalk = 200 + Math.random() * 160;
        audio.note(-7, { type: 'soft', vel: 0.09, dur: 4, oct: -1, send: 0.5 });
      }
    } else {
      b.walk += dt / b.walkDur;
      b.u = b.from + (b.to - b.from) * smoothstep(0, 1, Math.min(1, b.walk));
      if (b.walk >= 1) { b.walk = -1; b.u = b.to; }
    }
    if (b.walk < 0 && b.eyesT <= 0 && b.notice <= 0) {
      b.nextEyes -= dt;
      if (b.nextEyes <= 0) { b.eyesT = 5 + Math.random() * 5; b.nextEyes = 28 + Math.random() * 40; }
    } else b.eyesT = Math.max(0, b.eyesT - dt);
    b.notice = Math.max(0, b.notice - dt);
    const awake = b.walk >= 0 || b.eyesT > 0 || b.notice > 0;
    b.open += ((awake ? 1 : 0) - b.open) * Math.min(1, dt * (awake ? 1.4 : 2.2));
    b.nextBlink -= dt;
    if (b.nextBlink <= 0) { b.blink = 0.17; b.nextBlink = 2.2 + Math.random() * 3.5; }
    b.blink = Math.max(0, b.blink - dt);
    // elle regarde : celui qui l'a touchée, sinon la main qui passe, sinon un peu partout
    if (b.notice > 0) b.lookTo = clamp((b.nx - b.ex) / (W * 0.2), -1, 1);
    else if (input.inside && Math.hypot(input.x - b.ex, input.y - groundY) < W * 0.45) b.lookTo = clamp((input.x - b.ex) / (W * 0.25), -1, 1);
    else { b.nextLook -= dt; if (b.nextLook <= 0) { b.lookTo = (Math.random() * 2 - 1) * 0.9; b.nextLook = 1.4 + Math.random() * 2.6; } }
    b.look += (b.lookTo - b.look) * Math.min(1, dt * 2.5);

    // un guetteur dans l'herbe
    const p = peek;
    if (!p.on) {
      p.next -= dt;
      if (p.next <= 0) {
        const foot = Math.max(90, rootBase() * 2.4);
        let x = 0;
        for (let k = 0; k < 8; k++) { x = W * (0.06 + Math.random() * 0.88); if (Math.abs(x - rootX) > foot) break; }
        if (Math.abs(x - rootX) <= foot) { p.next = 5; return; }
        Object.assign(p, { on: true, x, stage: 0, t: 0, rise: 0, hopH: 0, hx: 0, r: clamp(Math.min(W, H) * 0.014, 7, 12), wait: 1.3 + Math.random() * 1.8,
          stay: 1 + Math.random() * 1.6, hops: Math.random() < 0.6 ? 1 + ((Math.random() * 2) | 0) : 0, dir: Math.random() < 0.5 ? -1 : 1, fast: false,
          look: 0, lookTo: 0, blink: 0, ph: Math.random() * TAU });
      }
    } else {
      p.t += dt;
      const head = soil(p.x) - p.r;
      if (p.stage < 3 && input.inside && Math.hypot(input.x - p.x, input.y - head) < 95) { p.stage = 3; p.t = 0; p.fast = true; }
      if (p.stage === 0) { p.rise = 0.55 * smoothstep(0, 0.7, p.t); if (p.t > p.wait) { p.stage = 1; p.t = 0; } }
      else if (p.stage === 1) { p.rise = 0.55 + 0.45 * smoothstep(0, 0.35, p.t); if (p.t > 0.35 + p.stay) { p.stage = p.hops > 0 ? 2 : 3; p.t = 0; } }
      else if (p.stage === 2) {
        // un bond, en arc
        const k = Math.min(1, p.t / 0.5), dist = p.r * 3.2;
        p.hx = p.dir * dist * k; p.hopH = Math.sin(k * Math.PI) * p.r * 2.2;
        if (k >= 1) {
          p.x += p.hx; p.hx = 0; p.hopH = 0; p.hops--; p.t = 0;
          p.stage = p.hops > 0 ? 2 : Math.random() < 0.5 ? 1 : 3; p.stay = 0.6 + Math.random();
          if (p.x < 10 || p.x > W - 10 || Math.abs(p.x - rootX) < Math.max(80, rootBase() * 2)) p.stage = 3;
        }
      } else { p.rise = Math.max(0, p.rise - dt / (p.fast ? 0.18 : 0.42)); if (p.rise <= 0) { p.on = false; p.next = 20 + Math.random() * 28; } }
      if (p.stage < 2) { p.ph += dt; if (Math.sin(p.ph * 1.3) > 0.97) p.lookTo = Math.random() * 2 - 1; }
      p.look += (p.lookTo - p.look) * Math.min(1, dt * 6);
      p.blink = Math.max(0, p.blink - dt);
      if (Math.random() < dt * 0.5) p.blink = 0.14;
    }

    // le marcheur de brume : seulement le soir et la nuit
    const w = walker;
    if (!w.on) {
      if (night > 0.4) w.next -= dt;
      if (w.next <= 0) { w.on = true; w.dir = Math.random() < 0.5 ? 1 : -1; w.x = w.dir > 0 ? -0.18 : 1.18; w.ph = 0; }
    } else {
      w.x += (w.dir * dt) / 50;
      w.ph += dt * 1.15;
      if (w.x > 1.2 || w.x < -0.2) { w.on = false; w.next = 170 + Math.random() * 140; }
    }
  }

  function drawWalker(ctx, t, night, col) {
    const w = walker, a = 0.6 * smoothstep(0.35, 0.65, night);
    if (!w.on || a < 0.01) return;
    const L = clamp(H * 0.16, 70, 160), x = w.x * W + parX * -0.008, yF = groundY - H * 0.115, yb = yF - L, rx = L * 0.42, ry = L * 0.2, d = w.dir;
    ctx.save();
    ctx.globalAlpha = a;
    // quatre pattes fines, aux genoux pliés vers l'avant ; deux par deux, elles se lèvent et se reposent
    ctx.strokeStyle = col; ctx.lineCap = 'round'; ctx.lineWidth = Math.max(1.2, L * 0.012);
    ctx.beginPath();
    for (let i = 0; i < 4; i++) {
      const hx = x + (i - 1.5) * rx * 0.42, phi = w.ph + [0, Math.PI, Math.PI * 0.5, Math.PI * 1.5][i];
      const fx = hx + Math.sin(phi) * L * 0.17 * d, fy = yF - Math.max(0, Math.cos(phi)) * L * 0.06;
      ctx.moveTo(hx, yb + ry * 0.3); ctx.quadraticCurveTo((hx + fx) / 2 + d * L * 0.09, (yb + fy) / 2, fx, fy);
    }
    ctx.stroke();
    // un corps de brume, fait de quelques nuées réunies en une seule forme, et une petite tête devant
    const sway = Math.sin(w.ph * 2) * L * 0.012;
    ctx.fillStyle = col;
    ctx.beginPath();
    for (const [ox, oy, sx, sy] of [[0, 0, 1, 1], [-0.5, 0.18, 0.6, 0.72], [0.42, 0.12, 0.62, 0.78], [-0.08, -0.42, 0.55, 0.6]]) {
      const ex = x + ox * rx, ey = yb + oy * ry + sway + Math.sin(t * 0.7 + ox * 4) * 1.2;
      ctx.moveTo(ex + rx * sx, ey); ctx.ellipse(ex, ey, rx * sx, ry * sy, 0, 0, TAU);
    }
    const hx = x + d * rx * 1.05, hy = yb - ry * 0.5 + sway * 1.5;
    ctx.moveTo(hx + ry * 0.55, hy); ctx.ellipse(hx, hy, ry * 0.55, ry * 0.46, 0, 0, TAU);
    ctx.fill();
    ctx.restore();
    // ses yeux : deux lueurs pâles
    ctx.globalCompositeOperation = 'lighter';
    const eg = glow([180, 214, 255], 16);
    for (const s2 of [-1, 1]) drawGlow(ctx, eg, hx + d * ry * 0.16 + s2 * ry * 0.17, hy - ry * 0.04, 4.5, a * 0.9);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
  }

  function drawBeast(ctx, t, night, col, dark) {
    const b = beast, bw = clamp(W * 0.15, 84, 210), bh = clamp(H * 0.088, 40, 82);
    const walking = b.walk >= 0, wk = walking ? Math.min(1, b.walk) : 0;
    const lift = walking ? smoothstep(0, 0.12, wk) * (1 - smoothstep(0.88, 1, wk)) : 0;
    const bob = walking ? Math.abs(Math.sin(wk * b.walkDur * 1.7)) * lift : 0;
    const bx = b.u * W + parX * -0.017, base = groundY - H * 0.062 - lift * bh * 0.16 - bob * bh * 0.035;
    const br = 1 + 0.018 * Math.sin(t * 0.85) * (1 - lift), hh = bh * br, f = bx < rootX ? 1 : -1;
    const X = u => bx + f * u * bw * 0.5, Y = v => base + v * hh;
    b.box = [bx - bw * 0.5, base - hh, bx + bw * 0.5, base];
    // le dos d'une colline, la tête du côté de l'arbre
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.moveTo(X(-1), Y(0.5)); ctx.lineTo(X(-1), Y(0));
    ctx.bezierCurveTo(X(-0.96), Y(-0.5), X(-0.6), Y(-0.98), X(-0.12), Y(-1));
    ctx.bezierCurveTo(X(0.36), Y(-1.01), X(0.72), Y(-0.8), X(0.86), Y(-0.5));
    ctx.bezierCurveTo(X(0.93), Y(-0.33), X(1), Y(-0.16), X(1), Y(0));
    ctx.lineTo(X(1), Y(0.5)); ctx.closePath();
    ctx.fill();
    // trois sapins sur son dos : ils montent et descendent avec son souffle
    ctx.fillStyle = dark;
    ctx.beginPath();
    for (const [u, s2] of [[0.5, 0.2], [0.78, 0.26], [0.95, 0.16]]) {
      const px = bez(-1, -0.96, -0.6, -0.12, u), py = bez(0, -0.5, -0.98, -1, u), tx = X(px), ty = Y(py) + 1, th = bh * s2, tw2 = th * 0.32;
      ctx.moveTo(tx - tw2, ty); ctx.lineTo(tx, ty - th); ctx.lineTo(tx + tw2, ty); ctx.closePath();
    }
    ctx.fill();
    // ses yeux : deux petits points, sombres le jour, des braises la nuit
    const r = clamp(bh * 0.042, 1.6, 3.4), o = b.open * (b.blink > 0 ? 0.12 : 1);
    const e1x = X(0.58) + b.look * r * 1.1, e2x = X(0.74) + b.look * r * 1.1, e1y = Y(-0.46), e2y = Y(-0.4);
    b.ex = (e1x + e2x) / 2;
    if (o < 0.04) return;
    const wide = b.notice > 0 ? 1.25 : 1;
    if (night > 0.35) {
      ctx.globalCompositeOperation = 'lighter';
      const eg = glow([255, 196, 120], 16);
      drawGlow(ctx, eg, e1x, e1y, r * 5, 0.32 * o * night);
      drawGlow(ctx, eg, e2x, e2y, r * 5, 0.32 * o * night);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
      ctx.fillStyle = `rgba(255,228,176,${(0.95 * o).toFixed(3)})`;
    } else ctx.fillStyle = `rgba(16,10,20,${(0.9 * o).toFixed(3)})`;
    ctx.beginPath();
    ctx.ellipse(e1x, e1y, r * wide, r * wide * o, 0, 0, TAU);
    ctx.moveTo(e2x + r, e2y); ctx.ellipse(e2x, e2y, r * wide, r * wide * o, 0, 0, TAU);
    ctx.fill();
    if (night <= 0.35 && o > 0.6) {
      ctx.fillStyle = 'rgba(255,255,255,0.55)';
      ctx.beginPath(); ctx.arc(e1x - r * 0.3, e1y - r * 0.35, r * 0.3, 0, TAU); ctx.arc(e2x - r * 0.3, e2y - r * 0.35, r * 0.3, 0, TAU); ctx.fill();
    }
  }

  function drawPeeker(ctx, night) {
    const p = peek;
    if (!p.on || p.rise <= 0.01) return;
    const r = p.r, x = p.x + p.hx, gy = soil(x), y = gy + r * 0.95 - p.rise * r * 1.9 - p.hopH;
    ctx.save();
    // il sort de terre : tout ce qui est sous le sol reste caché
    ctx.beginPath(); ctx.rect(x - r * 3, y - r * 4, r * 6, gy + 1 - (y - r * 4)); ctx.clip();
    const body = mixRgb([62, 82, 56], [30, 40, 46], night), leaf = mixRgb([92, 124, 72], [46, 66, 60], night);
    ctx.fillStyle = rgba(leaf);
    ctx.beginPath();
    ctx.ellipse(x - r * 0.52, y - r * 0.86, r * 0.46, r * 0.19, -0.55, 0, TAU);
    ctx.moveTo(x + r * 0.98, y - r * 0.86); ctx.ellipse(x + r * 0.52, y - r * 0.86, r * 0.46, r * 0.19, 0.55, 0, TAU);
    ctx.fill();
    ctx.fillStyle = rgba(body);
    ctx.beginPath(); ctx.ellipse(x, y, r, r * 0.92, 0, 0, TAU); ctx.fill();
    // les yeux : blancs le jour, deux lueurs vertes la nuit ; ils clignent et regardent ailleurs
    const o = p.blink > 0 ? 0.15 : 1, ex = p.look * r * 0.14, er = r * 0.21;
    if (night > 0.4) {
      ctx.restore();
      if (y - r * 0.15 > gy - er) return; // ses yeux ne luisent pas sous la terre
      ctx.globalCompositeOperation = 'lighter';
      const eg = glow([190, 255, 200], 12);
      for (const s2 of [-1, 1]) drawGlow(ctx, eg, x + s2 * r * 0.33 + ex, y - r * 0.15, er * 2.4, 0.38 * o * night);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
      ctx.fillStyle = 'rgba(220,255,224,0.92)';
      ctx.beginPath();
      for (const s2 of [-1, 1]) { const cx2 = x + s2 * r * 0.33 + ex; ctx.moveTo(cx2 + er * 0.8, y - r * 0.15); ctx.ellipse(cx2, y - r * 0.15, er * 0.8, er * 0.8 * o, 0, 0, TAU); }
      ctx.fill();
      return;
    }
    ctx.fillStyle = 'rgba(246,244,232,0.96)';
    ctx.beginPath();
    for (const s2 of [-1, 1]) { const cx2 = x + s2 * r * 0.33; ctx.moveTo(cx2 + er, y - r * 0.15); ctx.ellipse(cx2, y - r * 0.15, er, er * o, 0, 0, TAU); }
    ctx.fill();
    if (o > 0.5) {
      ctx.fillStyle = 'rgba(20,16,22,0.95)';
      ctx.beginPath();
      for (const s2 of [-1, 1]) { const cx2 = x + s2 * r * 0.33 + ex * 1.4; ctx.moveTo(cx2 + er * 0.52, y - r * 0.13); ctx.arc(cx2, y - r * 0.13, er * 0.52, 0, TAU); }
      ctx.fill();
    }
    ctx.restore();
  }
  const sprouts = [], shooting = [], bursts = [];
  let pulses = [], trunkTaps = [], astreTaps = [], planted = 0;
  let wind = 0, userWind = 0, gust = 0, parX = 0;
  // deux balanciers : les brindilles répondent vite, le tronc lentement ; tous deux dépassent un peu, puis reviennent
  const sway = { fast: 0, fastV: 0, slow: 0, slowV: 0 };
  const hand = { x: -1e4, k: 0 }; // la main qui écarte l'herbe, adoucie
  let moonImg = null, hovered = null, leafLayer = null, leafCtx = null, leafFresh = false, leafBox = { ox: 0, oy: 0, w: 0, h: 0, dpr: 0 };
  let branchCache = null, skyLayer = null, skyBand = 0, skyFull = true;
  let barkLayer = null, barkCtx = null, barkFresh = false, barkBox = { ox: 0, oy: 0, w: 0, h: 0, dpr: 0 }, barkNight = -1, barkSide = 0;
  const barkNodes = [...new Set(tree.rows.map(r => r[0]))].map(i => nodes[i]);
  let state = opts.intro && !hasGerminated ? 'seed' : 'live';
  let growT = state === 'seed' ? -1 : 999;
  if (opts.regrow) { state = 'grow'; growT = 0; } // après la Graine d'Or : un autre arbre pousse sous tes yeux
  let seedT = 0, lastLvl = -1, nextPulse = -1;
  // ——— Les racines : sept bras qui s'agrippent à la terre, puis plongent ; et dessous, le réseau
  const rootR = rng(secrets.seed + 23);
  const ROOTS = Array.from({ length: 7 }, (_, i) => ({ side: i % 2 ? 1 : -1, rank: Math.floor(i / 2), spread: 0.5 + rootR() * 0.9, depth: 0.2 + rootR() * 0.7, lift: rootR(), wig: rootR() * TAU }));
  let rootTaps = [], network = null; // network : une impulsion de sève qui court sous la terre jusqu'aux pousses

  // ——— Les petits esprits de l'écorce : ils viennent la nuit, quand le jardin a fleuri et que tout se tait.
  // Ils marchent, flairent les fleurs, se cachent derrière le tronc, grimpent s'asseoir sur une branche,
  // se saluent d'un « toc » de bois, s'approchent d'une main immobile, fuient une main pressée, et rentrent à l'aube.
  const spirits = [];
  let spiritsOn = false, spiritCalm = 0, stillT = 0, spiritMemory = loadSpirits();
  const spiritTapped = new Set();
  const seats = nodes.filter(n => n.parent && n.w >= 2.2 && n.w <= 6 && n.dist > 0.8 && n.dist < 2.1);
  function toc(s, at = 0) {
    audio.noise({ freq: 1300 + (s.id % 4) * 260, q: 14, dur: 0.06, vel: 0.07, type: 'bandpass', pan: clamp((s.x / W) * 2 - 1, -1, 1), send: 0.25, at });
  }
  function nod(s, n = 1) { for (let i = 0; i < n; i++) setTimeout(() => { s.tiltV += (s.look || 1) * (5 + Math.random() * 3); toc(s); }, i * 140); }
  function spiritsCanCome(night) {
    if (night < 0.55 || state !== 'live') return false;
    const bloomed = sprouts.some(sp => Date.now() - sp.born > BLOOM_MS * 0.6);
    return bloomed || spiritMemory > 0 || secrets.count() >= 6;
  }
  function spawnSpirits() {
    const n = 3 + Math.min(4, spiritMemory);
    const B = rootBase();
    for (let i = 0; i < n; i++) {
      const fromTrunk = i % 2 === 0;
      spirits.push({
        id: i, x: fromTrunk ? rootX + (Math.random() - 0.5) * B * 0.5 : (Math.random() < 0.5 ? -24 : W + 24), y: groundY + 2,
        size: clamp(S * 0.15, 16, 32) * (0.72 + Math.random() * 0.45), state: 'arrive', t: 0, tt: 2, alpha: 0, look: Math.random() < 0.5 ? -1 : 1,
        tilt: 0, tiltV: 0, tx: 0, hide: 0, bob: 0, lean: 0, behind: fromTrunk, seat: null, climbK: 0, sprouts: 1 + (Math.random() < 0.6 ? 1 : 0), delay: i * 1.7 + Math.random() * 2,
      });
    }
    spiritsOn = true;
    spiritMemory++;
    saveSpirits(spiritMemory);
    audio.note(9, { type: 'glass', vel: 0.03, dur: 3.5, send: 0.85 });
  }
  function chooseSpirit(s) {
    s.t = 0; s.lean = 0;
    const B = rootBase(), r = Math.random();
    const still = stillT > 1.2 && input.inside && Math.abs(input.x - s.x) < 240 && input.y > groundY - S * 1.2;
    if (still) { s.state = 'curious'; s.tt = 4 + Math.random() * 3; return; }
    const bloomed = sprouts.filter(sp => Date.now() - sp.born > BLOOM_MS * 0.4);
    if (r < 0.22 && bloomed.length) { const sp = bloomed[(Math.random() * bloomed.length) | 0]; s.state = 'walk'; s.next = 'sniff'; s.tx = sp.x + (s.x < sp.x ? -10 : 10); return; }
    if (r < 0.36) { s.state = 'walk'; s.next = 'peek'; s.tx = rootX + (Math.random() < 0.5 ? -1 : 1) * B * 0.42; return; }
    if (r < 0.46 && seats.length && !spirits.some(o => o.state === 'climb' || o.state === 'sit')) { s.state = 'walk'; s.next = 'climb'; s.tx = rootX + (Math.random() - 0.5) * B * 0.3; return; }
    if (r < 0.72) { s.state = 'walk'; s.next = 'idle'; s.tx = clamp(rootX + (Math.random() - 0.5) * W * 0.8, 20, W - 20); return; }
    s.state = 'idle'; s.tt = 2 + Math.random() * 4;
  }
  function updateSpirits(dt, t, night) {
    const sp = Math.hypot(input.vx, input.vy);
    stillT = input.inside && sp < 30 ? stillT + dt : 0;
    if (!spiritsOn) {
      spiritCalm = engine.idle() > 4 ? spiritCalm + dt : 0;
      if (spiritCalm > 1 && spiritsCanCome(night)) spawnSpirits();
      return;
    }
    const dawn = night < 0.3, B = rootBase();
    for (let i = spirits.length - 1; i >= 0; i--) {
      const s = spirits[i];
      if (s.delay > 0) { s.delay -= dt; continue; }
      s.t += dt;
      s.tiltV += (-s.tilt * 30 - s.tiltV * 5) * dt;
      s.tilt += s.tiltV * dt;
      const near = input.inside ? Math.hypot(input.x - s.x, input.y - (s.y - s.size)) : 1e9;
      if (s.state !== 'leave' && dawn && s.state !== 'sit' && s.state !== 'climb') { s.state = 'walk'; s.next = 'leave'; s.tx = rootX; s.seat = null; }
      if (s.state !== 'leave' && s.state !== 'hide' && s.state !== 'sit' && s.state !== 'climb' && near < 120 && sp > 480) {
        // une main pressée : on file se cacher derrière le tronc, ou dans l'herbe
        s.state = 'hide'; s.t = 0; s.tx = Math.abs(s.x - rootX) < W * 0.2 ? rootX + Math.sign(s.x - rootX || 1) * B * 0.38 : s.x + Math.sign(s.x - input.x || 1) * 60;
        toc(s);
      }
      switch (s.state) {
        case 'arrive': s.alpha = Math.min(1, s.alpha + dt * 0.5); if (s.alpha >= 1) chooseSpirit(s); break;
        case 'walk': {
          const d = s.tx - s.x;
          s.look = Math.sign(d) || s.look;
          s.x += Math.sign(d) * Math.min(Math.abs(d), s.size * 1.4 * dt);
          s.bob += dt * 10;
          if (Math.abs(s.x - rootX) > B * 0.6) s.behind = false;
          if (Math.abs(d) < 2) {
            const nx = s.next; s.next = null;
            if (nx === 'sniff') { s.state = 'sniff'; s.tt = 3 + Math.random() * 2; }
            else if (nx === 'peek') { s.state = 'idle'; s.behind = true; s.look = Math.sign(s.x - rootX) || 1; s.tt = 4 + Math.random() * 4; }
            else if (nx === 'climb') { s.state = 'climb'; s.seat = seats[(Math.random() * seats.length) | 0]; s.climbK = 0; s.behind = false; }
            else if (nx === 'leave') { s.state = 'leave'; s.behind = true; }
            else { s.state = 'idle'; s.tt = 2 + Math.random() * 4; }
            s.t = 0;
          }
          break;
        }
        case 'idle':
          if (Math.random() < dt * 0.35) s.look = -s.look;
          if (Math.random() < dt * 0.22) nod(s);
          // deux esprits qui se croisent se saluent
          for (const o of spirits) if (o !== s && o.state === 'idle' && !o.behind && !s.behind && Math.abs(o.x - s.x) < s.size * 2.2 && Math.random() < dt * 0.5) { s.look = Math.sign(o.x - s.x) || 1; o.look = -s.look; nod(s); setTimeout(() => nod(o), 300); }
          if (s.t > s.tt) chooseSpirit(s);
          break;
        case 'sniff': s.lean = Math.sin(s.t * 3) * 0.12 + 0.25 * s.look; if (Math.random() < dt * 0.6) nod(s); if (s.t > s.tt) chooseSpirit(s); break;
        case 'curious': {
          // une main immobile : on s'approche un peu, et on la regarde, la tête penchée
          s.look = Math.sign(input.x - s.x) || s.look;
          const d = input.x - s.x;
          if (Math.abs(d) > 46) { s.x += Math.sign(d) * Math.min(Math.abs(d) - 46, s.size * 0.9 * dt); s.bob += dt * 7; }
          s.lean = -0.18 * s.look;
          if (Math.random() < dt * 0.5) nod(s);
          if (s.t > s.tt || stillT === 0) chooseSpirit(s);
          break;
        }
        case 'hide': {
          const d = s.tx - s.x;
          s.x += Math.sign(d) * Math.min(Math.abs(d), s.size * 5 * dt);
          s.hide = Math.min(1, s.hide + dt * 4);
          if (Math.abs(s.x - rootX) < B * 0.45) s.behind = true;
          if (s.t > 3 && (!input.inside || Math.hypot(input.x - s.x, input.y - s.y) > 160)) { s.hide = Math.max(0, s.hide - dt * 2); if (s.hide <= 0) chooseSpirit(s); }
          break;
        }
        case 'climb': case 'down': {
          s.climbK = clamp(s.climbK + (s.state === 'climb' ? dt : -dt) / 2.6, 0, 1);
          if (s.state === 'climb' && s.climbK >= 1) { s.state = 'sit'; s.t = 0; s.tt = 7 + Math.random() * 8; }
          if (s.state === 'down' && s.climbK <= 0) { s.y = groundY + 2; s.x = rootX + (Math.random() - 0.5) * B * 0.3; chooseSpirit(s); }
          break;
        }
        case 'sit': if (Math.random() < dt * 0.3) s.look = -s.look; if (Math.random() < dt * 0.15) nod(s); if (s.t > s.tt || dawn) { s.state = 'down'; } break;
        case 'leave': s.alpha -= dt * 0.45; if (s.alpha <= 0) spirits.splice(i, 1); break;
        default: break;
      }
      // à terre, on marche sur le sol (qui monte et descend), pas sur une ligne
      if (s.state !== 'climb' && s.state !== 'down' && s.state !== 'sit') s.y = soil(s.x) - 2;
      // grimper : le long du tronc, puis de la branche, jusqu'au siège
      if ((s.state === 'climb' || s.state === 'down' || s.state === 'sit') && s.seat) {
        const k = s.state === 'sit' ? 1 : s.climbK, seat = s.seat;
        const tx = lerp(rootX, seat.x1, smoothstep(0.35, 1, k)), ty = lerp(groundY + 2, seat.y1 + 2, k);
        s.x = tx; s.y = ty;
        if (s.state !== 'sit') s.bob += dt * 12;
      }
    }
    if (!spirits.length) { spiritsOn = false; spiritCalm = 0; spiritTapped.clear(); }
  }
  // un esprit : un galet pâle, une tête ronde coiffée d'une pousse, deux yeux sombres ; la nuit, il luit à peine
  function drawSpirit(ctx, s, night) {
    if (s.delay > 0 || s.alpha <= 0.01) return;
    const z = s.size, bob = Math.abs(Math.sin(s.bob)) * z * 0.07;
    ctx.save();
    ctx.translate(s.x, s.y - bob);
    ctx.globalAlpha = s.alpha * (1 - s.hide * 0.4);
    ctx.scale(1, 1 - s.hide * 0.32);
    if (night > 0.2) {
      ctx.globalCompositeOperation = 'lighter';
      drawGlow(ctx, glow([190, 240, 210], 24), 0, -z * 0.6, z * 1.4, 0.16 * night * s.alpha);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = s.alpha * (1 - s.hide * 0.4);
    }
    const pale = 'rgba(234,242,232,0.93)';
    ctx.fillStyle = pale;
    ctx.beginPath(); ctx.ellipse(0, -z * 0.3, z * 0.22, z * 0.32, 0, 0, TAU); ctx.fill();
    ctx.strokeStyle = pale;
    ctx.lineCap = 'round';
    ctx.lineWidth = Math.max(1, z * 0.07);
    const sw = s.state === 'walk' ? Math.sin(s.bob) * 0.5 : 0;
    ctx.beginPath();
    ctx.moveTo(-z * 0.18, -z * 0.42); ctx.lineTo(-z * 0.34, -z * (0.2 + sw * 0.2));
    ctx.moveTo(z * 0.18, -z * 0.42); ctx.lineTo(z * 0.34, -z * (0.2 - sw * 0.2));
    if (s.state === 'walk' || s.state === 'curious') { ctx.moveTo(-z * 0.08, -z * 0.02); ctx.lineTo(-z * 0.1 - sw * z * 0.12, z * 0.04); ctx.moveTo(z * 0.08, -z * 0.02); ctx.lineTo(z * 0.1 + sw * z * 0.12, z * 0.04); }
    ctx.stroke();
    ctx.translate(0, -z * 0.6);
    ctx.rotate(s.tilt * 0.35 + s.lean);
    ctx.beginPath(); ctx.ellipse(0, -z * 0.2, z * 0.31, z * 0.27, 0, 0, TAU); ctx.fill();
    // la pousse sur la tête
    ctx.fillStyle = 'rgba(150,212,140,0.95)';
    ctx.beginPath();
    ctx.ellipse(z * 0.07, -z * 0.53, z * 0.1, z * 0.045, -0.6, 0, TAU);
    if (s.sprouts > 1) ctx.ellipse(-z * 0.07, -z * 0.53, z * 0.1, z * 0.045, 0.6, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = 'rgba(150,212,140,0.95)';
    ctx.lineWidth = Math.max(0.8, z * 0.035);
    ctx.beginPath(); ctx.moveTo(0, -z * 0.45); ctx.lineTo(0, -z * 0.52); ctx.stroke();
    // le visage
    const lx = s.look * z * 0.06;
    ctx.fillStyle = 'rgba(30,34,40,0.9)';
    ctx.beginPath();
    ctx.ellipse(lx - z * 0.1, -z * 0.22, z * 0.042, z * 0.06, 0, 0, TAU);
    ctx.ellipse(lx + z * 0.1, -z * 0.22, z * 0.042, z * 0.06, 0, 0, TAU);
    ctx.fill();
    ctx.beginPath(); ctx.arc(lx * 1.2, -z * 0.1, z * 0.024, 0, TAU); ctx.fill();
    ctx.restore();
  }

  function makeMoon(r) {
    const c = makeCanvas(r * 2 + 2, r * 2 + 2);
    const g = c.getContext('2d');
    const grd = g.createRadialGradient(r * 0.8, r * 0.75, r * 0.1, r, r, r);
    grd.addColorStop(0, '#fffaf0');
    grd.addColorStop(1, '#d8d2e8');
    g.fillStyle = grd;
    g.beginPath(); g.arc(r + 1, r + 1, r, 0, TAU); g.fill();
    const cr = rng(9);
    g.fillStyle = 'rgba(150,140,175,.28)';
    for (let i = 0; i < 9; i++) {
      const a = cr() * TAU, d = cr() * r * 0.7, rr = r * (0.08 + cr() * 0.18);
      g.beginPath(); g.arc(r + 1 + Math.cos(a) * d, r + 1 + Math.sin(a) * d, rr, 0, TAU); g.fill();
    }
    return c;
  }

  // Position de repos à l'échelle de l'écran (sans vent, croissance achevée)
  function restLayout() {
    for (const n of nodes) {
      const p = n.parent;
      n.rx1 = rootX + n.x * S;
      n.ry1 = groundY + n.y * S;
      if (!p) continue;
    }
  }
  function placeFruits() {
    restLayout();
    const c = tree.crown;
    const Cx = rootX + ((c.minX + c.maxX) / 2) * S, Cy = groundY + ((c.minY + c.maxY) / 2) * S;
    const rx = Math.min(W * 0.46 - 8, ((c.maxX - c.minX) / 2) * S * 1.08 + 30);
    let ry = ((c.maxY - c.minY) / 2) * S * 1.12 + 30;
    const topLimit = portrait ? 132 : 104;
    if (Cy - ry < topLimit) ry = Cy - topLimit;
    const used = new Set();
    // beaucoup de mondes : les fruits voisins pendent à des distances différentes, sur deux ou trois cercles
    const rings = fruits.length > 13 ? [1, 1.13, 1.26] : fruits.length > 9 ? [1, 1.17] : [1];
    // l'anneau extérieur reste dans l'écran, et les fruits du sommet restent étagés au lieu de s'aplatir contre le haut
    const rxE = Math.min(rx, (W / 2 - 26) / rings[rings.length - 1]);
    const ryE = Math.min(ry, (Cy - topLimit) / rings[rings.length - 1]);
    for (const f of fruits) {
      const ring = rings[f.idx % rings.length];
      f.ring = ring;
      f.rx = clamp(Cx + Math.sin(f.u) * rxE * ring, 22, W - 22);
      f.ry = Math.max(topLimit, Cy - Math.cos(f.u) * ryE * ring);
      let best = null, bd = 1e9;
      for (const n of anchorsPool) {
        if (used.has(n)) continue;
        const d = Math.hypot(n.rx1 - f.rx, n.ry1 - f.ry);
        if (d < bd) { bd = d; best = n; }
      }
      f.anchor = best;
      if (best) used.add(best);
    }
  }

  function resize(w, h) {
    W = w; H = h;
    skyFull = true;
    groundY = Math.round(H * (H > W ? 0.84 : 0.875));
    const top = H > W ? 150 : 118;
    const treeH = -tree.bbox.minY, treeW = tree.bbox.maxX - tree.bbox.minX;
    S = Math.min((groundY - top) / treeH, (W * (H > W ? 0.84 : 0.62)) / treeW);
    rootX = W * 0.5;
    const nb = Math.round(clamp(W / 5, 110, 320) * q);
    // l'herbe est toujours la même pour un même écran : un redimensionnement ne la fait plus sauter
    const RB = rng(secrets.seed + 97);
    blades = Array.from({ length: nb }, () => ({ x: RB() * W, h: 7 + RB() * 22, lean: (RB() - 0.5) * 0.5, ph: RB() * TAU }));
    if (!flies.length) {
      flies = Array.from({ length: Math.round(44 * q) }, () => ({ x: R() * W, y: groundY - R() * H * 0.55, vx: 0, vy: 0, ph: R() * TAU, sd: R() * 100 }));
      motes = Array.from({ length: Math.round(34 * q) }, () => ({ x: R() * W, y: R() * groundY, ph: R() * TAU, sd: R() * 100 }));
    }
    moonImg = makeMoon(Math.round(Math.min(W, H) * 0.032 + 6));
    for (const sp of sprouts) sp.x = sp.u * W;
    placeFruits();
  }
  resize(W, H);
  for (const g of loadGarden()) {
    const ci = (g.ci | 0) % SPROUT_COLS.length;
    sprouts.push({ ...g, ci, x: g.u * W, c: SPROUT_COLS[ci], age: 99, born: g.born || Date.now(), petals: g.petals || 5 });
  }
  planted = sprouts.length;

  const fruitR = () => clamp(S * 0.085, 11, 19);
  const phase = () => (dayClock / DAY) % 1;
  const sunElev = ph => -Math.cos(ph * TAU);
  const nightness = ph => smoothstep(0.12, -0.32, sunElev(ph));
  const astrePos = ph => ({ x: W * 0.5 + Math.sin(ph * TAU - Math.PI) * W * 0.44, y: groundY - sunElev(ph) * H * 0.62 });

  // Le vent : brise lente, rafales, et ce que ta main y ajoute. Les brindilles plient plus que le tronc.
  function layout(t) {
    const growing = growT < 900;
    for (const n of nodes) {
      const p = n.parent;
      if (!p) { n.abs = 0; n.x1 = rootX; n.y1 = groundY; n.g = 1; continue; }
      n.g = growing ? clamp((growT - n.t0) / (n.t1 - n.t0), 0, 1) : 1;
      const wv = lerp(sway.fast, sway.slow, clamp((n.w - 0.8) / 4, 0, 1));
      n.abs = p.abs + n.rel + wv * 0.2 / Math.pow(n.w, 0.62) + Math.sin(t * 1.7 + n.ph) * 0.0028 / n.w;
      n.x0 = p.x1; n.y0 = p.y1;
      const L = n.len * S * n.g;
      n.x1 = n.x0 + Math.sin(n.abs) * L;
      n.y1 = n.y0 - Math.cos(n.abs) * L;
    }
    // une branche naît fine comme une tige, et s'épaissit à mesure que ses rameaux poussent
    if (growing || nodes[0].gw !== nodes[0].w) {
      for (let i = nodes.length - 1; i >= 0; i--) {
        const n = nodes[i];
        if (!growing) { n.gw = n.w; continue; }
        let sq = 0;
        for (const c of n.kids) sq += c.gw * c.gw;
        // …et aussi avec l'âge : un tronc s'élargit même avant que ses branches aient fini de pousser
        n.gw = Math.max(Math.sqrt(sq), n.parent ? n.g : 0, n.parent && n.g >= 1 ? Math.min(n.w, 1 + (growT - n.t1) * 2.6) : 0);
      }
    }
  }
  // l'épaisseur dessinée : fine aux brindilles, massive au tronc, évasée au pied (l'évasement vient avec l'âge)
  const nodePx = n => WK * S * (0.5 + 0.15 * Math.pow(n.gw, 1.8)) * (1 + 1.6 * Math.exp(-n.dist / 0.35) * clamp(n.gw / n.w, 0, 1));

  // ——— Évolution
  function update(dt, t) {
    if (state === 'seed') seedT += dt;
    else {
      dayClock += dt;
      if (state === 'grow') {
        growT += dt;
        // une note à chaque vague de pousse, qui monte avec l'arbre
        const lvl = Math.floor(growT / 0.55);
        if (lvl !== lastLvl && lvl <= 13) { lastLvl = lvl; audio.note(lvl, { type: 'glass', vel: 0.065, dur: 2.6, send: 0.6, pan: lvl % 2 ? 0.3 : -0.3 }); }
        if (growT >= GROW_DUR) { state = 'live'; growT = 999; hasGerminated = true; api.germinated(); }
      }
    }
    const ph = state === 'seed' ? 0.755 : phase();
    const night = nightness(ph);
    // les étourneaux dansent de jour et au crépuscule, plus bas dans le ciel quand il ne reste que la lueur de l'horizon
    flock.update(dt, t, { W, H, top: H * (0.07 + 0.22 * night), bottom: groundY - H * (0.24 - 0.05 * night), can: state === 'live' && night < 0.7 });
    wind = 0.012 * Math.sin(t * 0.37) + 0.009 * Math.sin(t * 0.83 + 1.3) + noise.n2(t * 0.08, 4.2) * 0.022;
    if (input.inside && state === 'live') {
      const c = tree.crown;
      const inX = input.x > rootX + c.minX * S - 40 && input.x < rootX + c.maxX * S + 40;
      const inY = input.y > groundY + c.minY * S - 40 && input.y < groundY + c.maxY * S + 60;
      // la souris effleure (elle passe vite et sans le vouloir) ; le doigt, lui, pousse exprès
      const gain = input.type === 'mouse' ? 0.0000016 : 0.0000035;
      if (inX && inY) gust += clamp(input.vx * gain, -0.0015, 0.0015);
    }
    gust *= Math.pow(0.35, dt);
    gust = clamp(gust, -0.05, 0.05);
    userWind += (gust - userWind) * Math.min(1, dt * 2.2); // l'air met un moment à se mettre en mouvement
    const force = wind + userWind;
    sway.fastV += ((force - sway.fast) * 30 - sway.fastV * 4.5) * dt;
    sway.fast += sway.fastV * dt;
    sway.slowV += ((force - sway.slow) * 7 - sway.slowV * 2.4) * dt;
    sway.slow += sway.slowV * dt;
    const nearGround = input.inside && Math.abs(input.y - groundY) < 90;
    hand.k += ((nearGround ? 1 : 0) - hand.k) * Math.min(1, dt * 3);
    if (input.inside) hand.x += (input.x - hand.x) * Math.min(1, dt * (hand.x < -1e3 ? 99 : 5));
    parX += ((input.inside ? input.x - W / 2 : 0) - parX) * Math.min(1, dt * 1.5);
    layout(t);

    for (const f of fruits) {
      const target = (sway.fast + sway.slow) * 1.1;
      f.swingV += ((target - f.swing) * 9 - f.swingV * 2.2) * dt;
      f.swing += f.swingV * dt;
      const a = f.anchor, hang = S * 0.06;
      const dx = a ? a.x1 - a.rx1 : 0, dy = a ? a.y1 - a.ry1 : 0;
      f.x = f.rx + dx * 0.8 + Math.sin(f.swing) * hang;
      f.y = f.ry + dy * 0.8 + (1 - Math.cos(f.swing)) * hang;
      f.hover += ((hovered === f ? 1 : 0) - f.hover) * Math.min(1, dt * 8);
      f.flash = Math.max(0, f.flash - dt * 0.7);
    }

    // lucioles (la nuit) et poussières de lumière (le jour)
    for (const f of flies) {
      const nx = noise.n3(f.x * 0.004, f.y * 0.004, t * 0.15 + f.sd), ny = noise.n3(f.x * 0.004 + 40, f.y * 0.004, t * 0.15 + f.sd);
      f.vx += nx * 60 * dt;
      f.vy += ny * 60 * dt - 4 * dt;
      if (input.inside && night > 0.2) {
        const dx = input.x - f.x, dy = input.y - f.y, d = Math.hypot(dx, dy);
        if (d < 230 && d > 1) { f.vx += (dx / d) * 70 * dt + (-dy / d) * 40 * dt; f.vy += (dy / d) * 70 * dt + (dx / d) * 40 * dt; }
      }
      f.vx *= Math.pow(0.35, dt); f.vy *= Math.pow(0.35, dt);
      f.x += f.vx * dt; f.y += f.vy * dt;
      if (f.x < -20) f.x = W + 20;
      if (f.x > W + 20) f.x = -20;
      if (f.y > groundY + 10) f.vy -= 40 * dt;
      if (f.y < H * 0.12) f.vy += 30 * dt;
    }
    for (const m of motes) {
      m.x += (noise.n2(m.y * 0.003, t * 0.1 + m.sd) * 18 + 6) * dt;
      m.y += (noise.n2(m.x * 0.003 + 9, t * 0.1 + m.sd) * 12 - 3) * dt;
      if (m.x > W + 10) m.x = -10;
      if (m.y < -10) m.y = groundY;
      if (m.y > groundY) m.y = 0;
    }

    if (night > 0.6 && Math.random() < dt * 0.075 && shooting.length < 2) {
      const fromLeft = Math.random() < 0.5;
      const sp = 700 + Math.random() * 400, ang = (fromLeft ? 0.35 : Math.PI - 0.35) + (Math.random() - 0.5) * 0.3;
      shooting.push({ x: fromLeft ? Math.random() * W * 0.5 : W * 0.5 + Math.random() * W * 0.5, y: Math.random() * H * 0.3, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp, life: 1.1, age: 0 });
    }
    for (let i = shooting.length - 1; i >= 0; i--) {
      const s = shooting[i];
      s.age += dt; s.x += s.vx * dt; s.y += s.vy * dt;
      if (s.age > s.life) shooting.splice(i, 1);
    }
    for (let i = bursts.length - 1; i >= 0; i--) {
      const b = bursts[i];
      b.age += dt;
      b.x += b.vx * dt; b.y += b.vy * dt; b.vy += b.g * dt;
      b.vx *= Math.pow(0.4, dt); b.vy *= Math.pow(0.6, dt);
      if (b.age > b.life) bursts.splice(i, 1);
    }
    for (const sp of sprouts) sp.age += dt;
    updateSpirits(dt, t, night);
    updateDwellers(dt, t, night);
    pulses = pulses.filter(p => t - p < tree.maxDist / VEL + 1);
    if (state === 'live') {
      if (nextPulse < 0) nextPulse = t + 8;
      if (t > nextPulse) { pulses.push(t); nextPulse = t + 22 + Math.random() * 10; }
    }
    // les fruits s'illuminent quand la sève atteint leur branche
    for (const p of pulses) {
      const front = (t - p) * VEL, prev = (t - dt - p) * VEL;
      for (const f of fruits) if (f.anchor && f.anchor.dist <= front && f.anchor.dist > prev) f.flash = 1;
    }
  }

  // ——— Dessin
  // Le fond (ciel, étoiles, écho des aurores, astres, et la nuit le halo de la couronne) change lentement :
  // il vit sur un calque à la résolution exacte de l'écran, posé d'une simple copie, et repeint par bandes,
  // un quart à chaque image. L'œil n'y voit rien ; le dessin, lui, respire.
  function paintSky(g, t, ph, night, top, bot) {
    const sky = g.createLinearGradient(0, 0, 0, groundY);
    sky.addColorStop(0, rgba(top));
    sky.addColorStop(1, rgba(bot));
    g.fillStyle = sky;
    g.fillRect(0, 0, W, groundY + H * 0.03 + 2);
    if (night > 0.02) {
      for (const s of stars) {
        const a = night * (0.45 + 0.55 * Math.sin(t * s.tw + s.ph)) * (s.s > 1.2 ? 1 : 0.75);
        if (a <= 0.02) continue;
        g.fillStyle = s.warm > 0.8 ? `rgba(255,220,190,${a})` : `rgba(225,230,255,${a})`;
        g.fillRect(s.x * W, s.y * groundY, s.s, s.s);
      }
    }
    // écho des Aurores : qui les a vues les retrouve, la nuit, au-dessus de l'arbre
    if (night > 0.3 && secrets.wasVisited('aurores')) drawEchoAurora(g, t, night);
    const sun = astrePos(ph), moon = astrePos((ph + 0.5) % 1);
    const mr = moonImg.width / 2;
    g.globalCompositeOperation = 'lighter';
    if (sun.y < groundY + 40) {
      const warm = mixRgb(hexToRgb('#ffd9a0'), hexToRgb('#ff8a5c'), 1 - clamp(sunElev(ph) * 2.5, 0, 1));
      drawGlow(g, glow(warm.map(Math.round), 64), sun.x, sun.y, Math.min(W, H) * 0.32, 0.55);
      drawGlow(g, glow([255, 245, 225], 32), sun.x, sun.y, mr * 1.6, 0.95);
    }
    if (moon.y < groundY + 40 && night > 0.05) drawGlow(g, glow([190, 200, 255], 64), moon.x, moon.y, mr * 7, 0.22 * night);
    // la nuit, un halo très doux derrière la couronne
    if (night > 0.1 && state !== 'seed') {
      for (let i = 0; i < twigs.length; i += 44) {
        const n = twigs[i];
        if (growT < 900 && growT < n.t1) continue;
        drawGlow(g, glow(LEAF_NIGHT[(i >> 2) % 3], 64), n.x1, n.y1, S * 0.45, 0.06 * night);
      }
    }
    g.globalCompositeOperation = 'source-over';
    if (moon.y < groundY + 40) { g.globalAlpha = 0.25 + 0.75 * night; g.drawImage(moonImg, moon.x - mr, moon.y - mr); }
    g.globalAlpha = 1;
  }

  function draw(ctx, t) {
    const ph = state === 'seed' ? 0.755 : phase();
    const night = nightness(ph);
    const [top, bot] = skyAt(ph);
    if (!skyLayer || skyLayer.width !== engine.canvas.width || skyLayer.height !== engine.canvas.height) { skyLayer = makeLayer(engine, true); skyFull = true; }
    const sg = skyLayer.getContext('2d');
    if (skyFull || state !== 'live') {
      paintSky(sg, t, ph, night, top, bot);
      skyFull = false;
    } else {
      const bh = Math.ceil((groundY + H * 0.03 + 2) / 4);
      sg.save();
      sg.beginPath(); sg.rect(0, skyBand * bh, W, bh); sg.clip();
      paintSky(sg, t, ph, night, top, bot);
      sg.restore();
      skyBand = (skyBand + 1) % 4;
    }
    blit(ctx, skyLayer);

    ctx.lineCap = 'round';
    for (const s of shooting) {
      const k = 1 - s.age / s.life;
      const g = ctx.createLinearGradient(s.x, s.y, s.x - s.vx * 0.12, s.y - s.vy * 0.12);
      g.addColorStop(0, `rgba(255,255,255,${0.9 * k})`);
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.strokeStyle = g;
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(s.x, s.y); ctx.lineTo(s.x - s.vx * 0.12, s.y - s.vy * 0.12); ctx.stroke();
    }
    flock.draw(ctx, t, { W, H, color: rgba(mixRgb(mixRgb(top, bot, 0.3), [3, 2, 9], 0.78), 0.88) });

    const horizonTint = mixRgb(bot, [6, 5, 14], 0.55);
    const farCol = mixRgb(horizonTint, bot, 0.25);
    if (state === 'live') drawWalker(ctx, t, night, rgba(mixRgb(farCol, [150, 160, 200], 0.1)));
    drawHill(ctx, hills[0], groundY - H * 0.16, H * 0.07, rgba(farCol), -0.012);
    if (state === 'live') { const bc = mixRgb(horizonTint, [4, 3, 10], 0.36); drawBeast(ctx, t, night, rgba(bc), rgba(mixRgb(bc, [2, 2, 6], 0.35))); }
    drawHill(ctx, hills[1], groundY - H * 0.08, H * 0.06, rgba(mixRgb(horizonTint, [4, 3, 10], 0.45)), -0.022);

    for (const s of spirits) if (s.behind && s.state !== 'sit' && s.state !== 'climb' && s.state !== 'down') drawSpirit(ctx, s, night);
    if (state !== 'seed') drawTree(ctx, t, night);
    for (const s of spirits) if (s.state === 'sit' || s.state === 'climb' || s.state === 'down') drawSpirit(ctx, s, night);

    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    drawSoil(ctx, rgba(mixRgb([5, 4, 11], bot, 0.06)));
    ctx.fillStyle = rgba(mixRgb([5, 4, 11], bot, 0.06));
    ctx.fillRect(0, groundY + H * 0.03, W, H);
    if (state !== 'seed') drawRoots(ctx, t, night, mixRgb([5, 4, 11], bot, 0.06));
    for (const s of spirits) if (!s.behind && s.state !== 'sit' && s.state !== 'climb' && s.state !== 'down') drawSpirit(ctx, s, night);
    if (state === 'live') drawPeeker(ctx, night);
    drawGrass(ctx, t, night);
    drawSprouts(ctx, t, night);
    if (state === 'live' && api.rootsOpen()) drawDoor(ctx, t);
    if (state === 'seed' || (state === 'grow' && growT < 1.6)) drawSeed(ctx);

    ctx.globalCompositeOperation = 'lighter';
    const fly = glow([215, 255, 140], 24);
    for (const f of flies) {
      const blink = Math.pow(Math.max(0, Math.sin(t * 1.7 + f.ph)), 3);
      drawGlow(ctx, fly, f.x, f.y, 9 + blink * 7, night * (0.25 + 0.75 * blink));
    }
    const dust = glow([255, 236, 200], 16);
    for (const m of motes) drawGlow(ctx, dust, m.x, m.y, 3.5, (1 - night) * 0.35 * (0.6 + 0.4 * Math.sin(t + m.ph)));
    for (const b of bursts) drawGlow(ctx, glow(b.c, 16), b.x, b.y, b.r * (1 - (b.age / b.life) * 0.5), 1 - b.age / b.life);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';

    if (state !== 'seed') drawLabels(ctx);
    // (le vignettage est posé en CSS par-dessus le canvas : la carte graphique le fait pour rien)
  }

  // le pied de l'arbre : une motte, des racines qui agrippent puis s'enfoncent, un réseau qui luit dessous
  const rootBase = () => nodePx(nodes[0]);
  // une racine : un contrefort qui part du flanc du tronc, s'agrippe à la surface, et s'y enfonce à peine
  function rootPath(r, B, rk) {
    const x0 = rootX + r.side * B * (0.17 + r.rank * 0.08), y0 = groundY - B * (0.2 - r.rank * 0.045);
    const cx = rootX + r.side * B * (0.4 + r.spread * 0.28) * rk, cy = groundY - B * 0.015 - r.lift * 2;
    const x1 = rootX + r.side * B * (0.55 + r.spread * 0.95) * rk, y1 = groundY + 4 + r.depth * 7 * rk;
    return [x0, y0, cx, cy, x1, y1];
  }
  function drawRoots(ctx, t, night, groundC) {
    const B = rootBase(), rk = growT >= 900 ? 1 : clamp((growT - 0.25) / (GROW_DUR * 0.5), 0, 1);
    if (rk <= 0) return;
    const barkC = mixRgb(BARK_DAY, BARK_NIGHT, night);
    // sous la terre : des filaments très pâles, qui s'éclairent un peu la nuit
    ctx.strokeStyle = `rgba(180,150,255,${0.035 + night * 0.07})`;
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    for (const r of ROOTS) {
      const [, , , , x1, y1] = rootPath(r, B, rk);
      for (let f = 0; f < 3; f++) { const ex = x1 + r.side * (24 + f * 30) * rk, ey = y1 + 10 + f * 8; ctx.moveTo(x1, y1); ctx.quadraticCurveTo((x1 + ex) / 2, ey + 8, ex, ey + Math.sin(r.wig + f) * 5); }
    }
    ctx.stroke();
    // la motte : de la terre soulevée par l'arbre, un peu plus claire que le sol, avec un fil de lumière sur le dessus
    const soil = mixRgb(groundC, night > 0.5 ? [58, 50, 78] : [74, 56, 52], 0.42), mw = B * 1.25 * rk + 6, mh = B * 0.17 * rk + 4;
    const mg = ctx.createLinearGradient(0, groundY + 5 - mh, 0, groundY + 6);
    mg.addColorStop(0, rgba(soil, 0.96));
    mg.addColorStop(1, rgba(groundC, 1));
    ctx.fillStyle = mg;
    ctx.beginPath(); ctx.ellipse(rootX, groundY + 6, mw, mh, 0, Math.PI, TAU); ctx.fill();
    ctx.strokeStyle = `rgba(${night > 0.5 ? '176,168,230' : '226,186,150'},${0.16 + night * 0.06})`;
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.ellipse(rootX, groundY + 6, mw, mh, 0, Math.PI * 1.12, Math.PI * 1.88); ctx.stroke();
    // quelques cailloux et de la mousse au pied
    for (let i = 0; i < 9; i++) {
      const a = (i * 2.399) % 1, sx = rootX + (a - 0.5) * mw * 1.7, sy = groundY + 4 - Math.sqrt(Math.max(0, 1 - Math.pow((a - 0.5) * 1.7, 2))) * mh * (0.35 + ((i * 7) % 5) * 0.08);
      ctx.fillStyle = i % 3 ? rgba(mixRgb(soil, [0, 0, 0], 0.25), 0.8) : rgba(mixRgb(soil, [120, 150, 110], 0.25), 0.7);
      ctx.beginPath(); ctx.ellipse(sx, sy, 1.6 + (i % 4) * 0.7, 1 + (i % 3) * 0.4, 0, 0, TAU); ctx.fill();
    }
    // les racines : des fuseaux qui s'amincissent et pâlissent en entrant dans la terre
    for (const r of ROOTS) {
      const [x0, y0, cx, cy, x1, y1] = rootPath(r, B, rk);
      const w0 = B * (0.2 - r.rank * 0.04) * rk, L = [], Rr = [];
      for (let i = 0; i <= 14; i++) {
        const u = i / 14, a = (1 - u) * (1 - u), b = 2 * (1 - u) * u, c = u * u;
        const x = a * x0 + b * cx + c * x1, y = a * y0 + b * cy + c * y1;
        const tx = 2 * (1 - u) * (cx - x0) + 2 * u * (x1 - cx), ty = 2 * (1 - u) * (cy - y0) + 2 * u * (y1 - cy), tl = Math.hypot(tx, ty) || 1;
        const w = lerp(w0, 1, Math.pow(u, 0.7)) * 0.5;
        L.push(x - (ty / tl) * w, y + (tx / tl) * w);
        Rr.push(x + (ty / tl) * w, y - (tx / tl) * w);
      }
      const g = ctx.createLinearGradient(x0, y0, x1, y1);
      g.addColorStop(0, rgba(barkC, 1));
      g.addColorStop(0.7, rgba(mixRgb(barkC, groundC, 0.3), 1));
      g.addColorStop(1, rgba(mixRgb(barkC, groundC, 0.7), 0.6));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(L[0], L[1]);
      for (let i = 2; i < L.length; i += 2) ctx.lineTo(L[i], L[i + 1]);
      for (let i = Rr.length - 2; i >= 0; i -= 2) ctx.lineTo(Rr[i], Rr[i + 1]);
      ctx.fill();
      const top = r.side > 0 ? Rr : L;
      ctx.strokeStyle = `rgba(${night > 0.5 ? '170,160,210' : '190,160,130'},${0.22 + night * 0.12})`;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      for (let i = 0; i < 18; i += 2) (i ? ctx.lineTo : ctx.moveTo).call(ctx, top[i], top[i + 1]);
      ctx.stroke();
    }
    // le réseau réveillé : la sève court sous la terre jusqu'à chaque pousse
    if (network) {
      const k = (t - network.t) / 2.6;
      if (k > 1.4) network = null;
      else {
        ctx.globalCompositeOperation = 'lighter';
        const gl = glow([200, 170, 255], 16);
        const dests = sprouts.length ? sprouts.map(sp => sp.x) : [W * 0.15, W * 0.35, W * 0.65, W * 0.85];
        dests.forEach((dx, j) => {
          const r = ROOTS[j % ROOTS.length], [, , , , x1, y1] = rootPath(r, B, rk);
          const u = clamp(k - j * 0.04, 0, 1), mx = (x1 + dx) / 2, my = Math.max(y1, groundY + 10) + 26;
          const a = (1 - u) * (1 - u), b = 2 * (1 - u) * u, c = u * u;
          const x = a * x1 + b * mx + c * dx, y = a * y1 + b * my + c * (groundY + 4);
          ctx.strokeStyle = `rgba(200,170,255,${0.18 * (1 - Math.max(0, k - 1) * 2.5)})`;
          ctx.lineWidth = 1.2;
          ctx.beginPath(); ctx.moveTo(x1, y1); ctx.quadraticCurveTo(mx, my, dx, groundY + 4); ctx.stroke();
          drawGlow(ctx, gl, x, y, 7, u < 1 ? 0.9 : 0);
          if (u >= 1) drawGlow(ctx, glow([230, 200, 255], 32), dx, groundY - 8, 26, 0.5 * (1.4 - k));
        });
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = 1;
      }
    }
  }

  function drawEchoAurora(ctx, t, night) {
    const k = (night - 0.3) / 0.7;
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 48; i++) {
      const n = noise.n2(i * 0.17, t * 0.05);
      const a = Math.max(0, n + 0.15) * 0.1 * k;
      if (a < 0.004) continue;
      const x = (i / 47) * W, top = H * (0.05 + 0.06 * noise.n2(i * 0.1 + 5, t * 0.03)), bottom = top + H * (0.15 + 0.08 * n);
      const g = ctx.createLinearGradient(0, top, 0, bottom);
      g.addColorStop(0, 'rgba(255,60,120,0)');
      g.addColorStop(0.45, `rgba(255,70,130,${a * 0.35})`);
      g.addColorStop(0.82, `rgba(60,255,150,${a})`);
      g.addColorStop(1, 'rgba(60,255,150,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x - W / 94, top, W / 47 + 1, bottom - top);
    }
    ctx.globalCompositeOperation = 'source-over';
  }

  // La surface du sol, au premier plan : la colline la plus proche (avec sa parallaxe), aplanie au pied de l'arbre.
  // L'herbe, les pousses et les esprits s'y posent — avant, ils suivaient une ligne droite, et là où le sol se creusait,
  // l'herbe flottait au-dessus de la terre.
  let soilFoot = 0, soilAt = -1; // la largeur aplanie au pied de l'arbre, recalculée une fois par image
  function soil(x) {
    const pts = hills[2], n = pts.length - 1, u = clamp(((x + 40 - parX * -0.035) / (W + 80)) * n, 0, n - 1e-6);
    const i = u | 0, p = pts[i] + (pts[i + 1] - pts[i]) * (u - i);
    if (soilAt !== engine.frame) { soilAt = engine.frame; soilFoot = Math.max(rootBase() * 1.7, W * 0.05); }
    const d = Math.abs(x - rootX) / soilFoot;
    return groundY + 4 - p * H * 0.018 * 2.2 * (d < 1 ? 0 : d > 1.8 ? 1 : smoothstep(1, 1.8, d));
  }
  function drawSoil(ctx, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(-4, H);
    for (let x = -4; x < W + 8; x += 8) ctx.lineTo(x, soil(x));
    ctx.lineTo(W + 4, soil(W + 4));
    ctx.lineTo(W + 4, H);
    ctx.closePath();
    ctx.fill();
  }
  function drawHill(ctx, pts, base, amp, color, par) {
    const off = parX * par;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(-40, H);
    for (let i = 0; i < pts.length; i++) ctx.lineTo(-40 + (i / (pts.length - 1)) * (W + 80) + off, base - pts[i] * amp * 2.2);
    ctx.lineTo(W + 40, H);
    ctx.closePath();
    ctx.fill();
  }

  // Le passage vers les Racines : une fente de lumière entre les racines, quand assez de secrets l'ont ouverte
  function drawDoor(ctx, t) {
    const x = rootX, y = groundY + 16, k = 0.8 + 0.2 * Math.sin(t * 2.2);
    ctx.globalCompositeOperation = 'lighter';
    drawGlow(ctx, glow([180, 140, 255], 48), x, y, 70 * k, 0.45);
    ctx.strokeStyle = `rgba(220,200,255,${0.5 * k})`;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    for (let i = 0; i < 7; i++) {
      const a = Math.PI / 2 + (i - 3) * 0.32;
      ctx.moveTo(x, y);
      ctx.lineTo(x + Math.cos(a) * 26 * k, y + Math.sin(a) * 14 * k);
    }
    ctx.stroke();
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    labelFont(ctx, 12.5, 1.4);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillStyle = `rgba(226,210,255,${0.82 * k})`;
    ctx.fillText('↓ RACINES', x, y + 18);
    if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
  }

  function drawSeed(ctx) {
    const k = state === 'seed' ? 1 : 1 - clamp(growT / 1.6, 0, 1);
    const r = 5 + Math.sin(seedT * 2.4) * 1.4;
    ctx.globalCompositeOperation = 'lighter';
    drawGlow(ctx, glow(GOLD, 48), rootX, groundY - 3, 70 + Math.sin(seedT * 2.4) * 10, 0.55 * k);
    drawGlow(ctx, glow([255, 250, 230], 16), rootX, groundY - 3, r * 2.2, k);
    ctx.globalCompositeOperation = 'source-over';
    if (state === 'grow') {
      const rk = clamp(growT / 1.3, 0, 1);
      ctx.strokeStyle = `rgba(255,212,138,${0.55 * k + 0.2})`;
      ctx.lineWidth = 1.2;
      for (let i = 0; i < 6; i++) {
        const a = Math.PI / 2 + (i - 2.5) * 0.32;
        ctx.beginPath();
        ctx.moveTo(rootX, groundY);
        ctx.quadraticCurveTo(rootX + Math.cos(a) * 30 * rk, groundY + 20 * rk, rootX + Math.cos(a) * 70 * rk, groundY + Math.sin(a) * 50 * rk);
        ctx.stroke();
      }
    }
  }

  // L'écorce en écailles superposées, comme un stipe de palmier : chaque rangée recouvre le haut de celle du dessous,
  // décalée d'une demi-écaille, et y jette son ombre. Et c'est fractal : chaque écaille en porte deux plus petites,
  // qui en portent deux autres sur les grosses plaques du pied. Tout est tracé, rien n'est une image.
  function drawBark(ctx, night, barkC, side) {
    const tones = [
      mixRgb(barkC, [0, 0, 0], 0.16),
      mixRgb(barkC, [118, 92, 100], 0.14 + 0.06 * (1 - night)),
      mixRgb(barkC, night > 0.5 ? [160, 150, 214] : [214, 170, 136], 0.24 - night * 0.05),
    ];
    const bodies = [new Path2D(), new Path2D(), new Path2D()];
    const shadows = new Path2D(), rims = new Path2D(), fineShadows = new Path2D(), fineRims = new Path2D();
    // le bord bas d'une écaille (tournée vers le pied) : deux courbes qui se rejoignent en pointe douce
    const edge = (P, cx, cy, ax, ay, tx, ty, move) => {
      if (move) P.moveTo(cx + ax - tx * 0.12, cy + ay - ty * 0.12);
      P.quadraticCurveTo(cx + ax * 0.92 - tx * 0.92, cy + ay * 0.92 - ty * 0.92, cx - tx, cy - ty);
      P.quadraticCurveTo(cx - ax * 0.92 - tx * 0.92, cy - ay * 0.92 - ty * 0.92, cx - ax - tx * 0.12, cy - ay - ty * 0.12);
    };
    // les écailles filles : deux, côte à côte et décalées vers le pied, puis deux encore si la place le permet
    const sub = (cx, cy, ax, ay, tx, ty, depth) => {
      for (const sgn of [-1, 1]) {
        const scx = cx + ax * 0.5 * sgn - tx * 0.32, scy = cy + ay * 0.5 * sgn - ty * 0.32;
        const sax = ax * 0.5, say = ay * 0.5, stx = tx * 0.52, sty = ty * 0.52;
        const dx = -tx * 0.1, dy = -ty * 0.1;
        edge(fineShadows, scx + dx, scy + dy, sax, say, stx, sty, true);
        edge(fineRims, scx, scy, sax, say, stx, sty, true);
        if (depth > 1 && Math.hypot(sax, say) > 6) sub(scx, scy, sax, say, stx, sty, depth - 1);
      }
    };
    let last = -1, w = 0, wf = 1;
    for (const [ni, u, k, sp] of tree.rows) {
      const n = nodes[ni];
      if (n.g < u) continue;
      if (ni !== last) { last = ni; w = nodePx(n); wf = branchPx(n, WK * S); }
      if (w < 7) continue;
      const pop = growT >= 900 ? 1 : easeOutBack(clamp((growT - (n.t0 + u * (n.t1 - n.t0)) - 0.12) / 0.4, 0, 1));
      if (pop <= 0.02) continue;
      const dx = n.x1 - n.x0, dy = n.y1 - n.y0, l = Math.hypot(dx, dy) || 1, ux = dx / l, uy = dy / l, nx = -uy, ny = ux;
      const d = u * n.len * S, bx = n.x0 + ux * d, by = n.y0 + uy * d;
      const m = clamp(Math.round(w / 12), 2, 8), step = Math.PI / m, half = w * 0.48, off = k & 1 ? 0.5 : 0;
      const hh = sp * S * 1.08 * Math.min(1, (w / wf) * 1.15) * pop;
      for (let j = 0; j <= m; j++) {
        const th = -Math.PI / 2 + (j + off) * step;
        if (th < -1.48 || th > 1.48) continue;
        const pw = Math.cos(th) * step * half * 1.08 * pop;
        if (pw < 1.6) continue;
        const c = Math.sin(th) * half, cx = bx + nx * c, cy = by + ny * c, ts = th * side;
        const ax = nx * pw * 0.5, ay = ny * pw * 0.5, tx = ux * hh, ty = uy * hh;
        // le corps : le haut est caché sous la rangée du dessus, seul le bas se montre
        const P = bodies[ts < -0.4 ? 0 : ts > 0.35 ? 2 : 1];
        P.moveTo(cx - ax + tx * 0.55, cy - ay + ty * 0.55);
        P.lineTo(cx + ax + tx * 0.55, cy + ay + ty * 0.55);
        P.lineTo(cx + ax - tx * 0.12, cy + ay - ty * 0.12);
        edge(P, cx, cy, ax, ay, tx, ty, false);
        P.closePath();
        edge(shadows, cx - tx * 0.13, cy - ty * 0.13, ax, ay, tx, ty, true);
        edge(rims, cx, cy, ax, ay, tx, ty, true);
        if (pw > 8) sub(cx, cy, ax, ay, tx, ty, pw > 24 ? 2 : 1);
      }
    }
    // rien sous la terre
    ctx.save();
    ctx.beginPath(); ctx.rect(0, 0, W, groundY + 1); ctx.clip();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    for (let i = 0; i < 3; i++) { ctx.fillStyle = rgba(tones[i], 0.92); ctx.fill(bodies[i]); }
    ctx.strokeStyle = 'rgba(3,2,8,0.42)';
    ctx.lineWidth = 2.2;
    ctx.stroke(shadows);
    ctx.strokeStyle = rgba(mixRgb(tones[2], [255, 255, 255], 0.22), 0.42 + 0.1 * (1 - night));
    ctx.lineWidth = 0.9;
    ctx.stroke(rims);
    ctx.strokeStyle = 'rgba(3,2,8,0.3)';
    ctx.lineWidth = 1.2;
    ctx.stroke(fineShadows);
    ctx.strokeStyle = rgba(mixRgb(tones[2], [255, 255, 255], 0.15), 0.26 + 0.08 * (1 - night));
    ctx.lineWidth = 0.7;
    ctx.stroke(fineRims);
    ctx.restore();
  }

  function paintBark(night, barkC, side, dpr) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const n of barkNodes) {
      if (n.g <= 0) continue;
      const w = nodePx(n) * 0.6 + 4;
      if (w < 7) continue;
      x0 = Math.min(x0, n.x0 - w, n.x1 - w); x1 = Math.max(x1, n.x0 + w, n.x1 + w);
      y0 = Math.min(y0, n.y0 - w, n.y1 - w); y1 = Math.max(y1, n.y0 + w, n.y1 + w);
    }
    barkFresh = true;
    if (!(x1 > x0)) { barkBox = { ox: 0, oy: 0, w: 0, h: 0, dpr }; return; }
    y1 = Math.min(y1, groundY + 2);
    const ox = Math.floor(x0 * dpr), oy = Math.floor(y0 * dpr), w = Math.ceil(x1 * dpr) - ox, h = Math.max(1, Math.ceil(y1 * dpr) - oy);
    if (!barkLayer || barkLayer.width < w || barkLayer.height < h) {
      barkLayer = makeCanvas(Math.ceil(w * 1.1) + 8, Math.ceil(h * 1.1) + 8);
      barkCtx = barkLayer.getContext('2d');
      barkBox.w = barkBox.h = 0;
    }
    const bc = barkCtx;
    bc.setTransform(1, 0, 0, 1, 0, 0);
    bc.clearRect(0, 0, Math.max(w, barkBox.w), Math.max(h, barkBox.h));
    bc.setTransform(dpr, 0, 0, dpr, -ox, -oy);
    barkBox = { ox, oy, w, h, dpr };
    drawBark(bc, night, barkC, side);
  }

  function drawTree(ctx, t, night) {
    const barkC = mixRgb(BARK_DAY, BARK_NIGHT, night), bark = rgba(barkC);
    const k = WK * S;
    // branches, regroupées par épaisseur pour tracer vite ; une fois l'arbre poussé, les seaux ne changent plus,
    // et chacun garde ses tiges continues (un tracé par tige plutôt qu'un par tronçon)
    let buckets;
    if (growT >= 900 && branchCache && branchCache.k === k) buckets = branchCache.buckets;
    else {
      buckets = new Map();
      for (const n of nodes) {
        if (!n.parent || n.g <= 0) continue;
        const w = Math.max(0.6, nodePx(n));
        const key = w < 4 ? Math.round(w * 4) / 4 : Math.round(w);
        let b = buckets.get(key);
        if (!b) buckets.set(key, (b = []));
        b.push(n);
      }
      if (growT >= 900) {
        for (const list of buckets.values()) {
          const tail = new Map(), chains = [];
          for (const n of list) {
            const ch = tail.get(n.parent);
            if (ch) { ch.push(n); tail.delete(n.parent); tail.set(n, ch); }
            else { const c2 = [n]; chains.push(c2); tail.set(n, c2); }
          }
          list.chains = chains;
        }
        branchCache = { k, buckets };
      }
    }
    ctx.strokeStyle = bark;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const [w, list] of buckets) {
      ctx.lineWidth = w;
      ctx.beginPath();
      if (list.chains) for (const ch of list.chains) { ctx.moveTo(ch[0].x0, ch[0].y0); for (const n of ch) ctx.lineTo(n.x1, n.y1); }
      else for (const n of list) { ctx.moveTo(n.x0, n.y0); ctx.lineTo(n.x1, n.y1); }
      ctx.stroke();
    }
    // le relief de l'écorce : un fil de lumière sur le flanc des branches moyennes ; le tronc et les maîtresses
    // branches portent des plaques, comme un stipe de palmier
    const ph = state === 'seed' ? 0.755 : phase(), lit = astrePos(night > 0.5 ? (ph + 0.5) % 1 : ph), side = lit.x >= rootX ? 1 : -1;
    ctx.strokeStyle = rgba(mixRgb(barkC, [150, 120, 120], 0.3 - night * 0.15), 0.55);
    for (const [w, list] of buckets) {
      if (w < 4.5 || w >= 7) continue;
      ctx.lineWidth = w * 0.22;
      ctx.beginPath();
      for (const n of list) {
        const dx = n.x1 - n.x0, dy = n.y1 - n.y0, l = Math.hypot(dx, dy) || 1, ox = (-dy / l) * w * 0.26 * side, oy = (dx / l) * w * 0.26 * side;
        ctx.moveTo(n.x0 + ox, n.y0 + oy); ctx.lineTo(n.x1 + ox, n.y1 + oy);
      }
      ctx.stroke();
    }
    // l'écorce bouge à peine : elle vit sur son calque, qu'on ne repeint que si le bois a bougé d'un demi-pixel,
    // ou si la lumière a tourné (le reste du temps, une simple copie)
    const bdpr = engine.dpr || 1;
    // (et jamais sur une image où la couronne se repeint déjà : les deux ensemble feraient trébucher l'image)
    let barkMoved = !barkFresh || growT < 900 || barkBox.dpr !== bdpr;
    if (!barkMoved && engine.frame % CROWN_EVERY === 1) {
      barkMoved = side !== barkSide || Math.abs(night - barkNight) > 0.03;
      if (!barkMoved) for (const n of barkNodes) if (Math.abs(n.x1 - n.bpx) + Math.abs(n.y1 - n.bpy) > 0.9) { barkMoved = true; break; }
    }
    if (barkMoved) {
      paintBark(night, barkC, side, bdpr);
      barkNight = night; barkSide = side;
      for (const n of barkNodes) { n.bpx = n.x1; n.bpy = n.y1; }
    }
    if (barkBox.w > 0) ctx.drawImage(barkLayer, 0, 0, barkBox.w, barkBox.h, barkBox.ox / bdpr, barkBox.oy / bdpr, barkBox.w / bdpr, barkBox.h / bdpr);
    // pendant la pousse, un bourgeon de lumière au bout de chaque rameau qui grandit : on voit la fractale se dessiner
    if (growT < 900) {
      ctx.globalCompositeOperation = 'lighter';
      const bud = glow([255, 228, 168], 16);
      for (const n of nodes) {
        if (!n.parent || n.g <= 0 || n.g >= 1) continue;
        drawGlow(ctx, bud, n.x1, n.y1, (n.ord === 0 ? 9 : 3.5) + Math.min(n.gw, 6) * 0.7, n.ord === 0 ? 0.9 : 0.75);
      }
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
    }
    // pulsations de sève : une lumière qui monte du pied jusqu'aux brindilles
    if (pulses.length) {
      // tous les tronçons de même éclat et de même épaisseur en un seul tracé : là où ils se chevauchent (les joints du
      // tronc, épais et nombreux), la lumière ne s'additionne plus jusqu'au blanc ; elle reste un liseré d'or qui monte
      // (plusieurs pulsations à la fois — on a touché le tronc plusieurs fois — ne s'additionnent pas non plus : chaque
      // tronçon prend l'éclat de la plus proche)
      const P = new Map(), fronts = pulses.map(p => (t - p) * VEL);
      for (const n of nodes) {
        if (!n.parent || n.g < 0.5) continue;
        let d = 1;
        for (const f of fronts) { const e = Math.abs(n.dist - f); if (e < d) d = e; }
        if (d > 0.16) continue;
        const lv = Math.min(3, ((d / 0.16) * 4) | 0), w = Math.round(Math.max(1.4, n.w * k * 0.55) * 2) / 2, key = lv * 1000 + w * 2;
        let e = P.get(key);
        if (!e) P.set(key, (e = { path: new Path2D(), w, lv }));
        e.path.moveTo(n.x0, n.y0); e.path.lineTo(n.x1, n.y1);
      }
      ctx.globalCompositeOperation = 'lighter';
      for (const e of P.values()) {
        // (les tronçons épais luisent plus doucement : sur le tronc, une lueur ; au bout des brindilles, des étincelles)
        ctx.strokeStyle = `rgba(255,214,140,${([0.62, 0.44, 0.27, 0.1][e.lv] * clamp(6 / e.w, 0.38, 1)).toFixed(3)})`;
        ctx.lineWidth = e.w;
        ctx.stroke(e.path);
      }
      ctx.globalCompositeOperation = 'source-over';
    }
    // la couronne (brindilles, feuilles, fleurs) se peint sur son propre calque, une image sur deux :
    // l'œil n'y voit rien, la machine respire. Et ce calque n'a que la taille de la couronne.
    const front = growT * VEL;
    const dpr = engine.dpr || 1;
    // (sur un téléphone, une image sur trois suffit : le décalage ci-dessous garde le mouvement fluide)
    if (!leafFresh || engine.frame % CROWN_EVERY === 0 || growT < 900 || leafBox.dpr !== dpr) paintCrown(t, night, front, barkC, k, dpr);
    // entre deux repeints, le calque suit le vent : on le décale de ce que les rameaux ont bougé (au pixel près, pour rester net)
    let cmx = 0, cmy = 0, cn = 0;
    for (let i = 0; i < twigs.length; i += 7) { cmx += twigs[i].x1; cmy += twigs[i].y1; cn++; }
    const sx = cn ? Math.round(((cmx / cn) - crownRef.x) * dpr) : 0, sy = cn ? Math.round(((cmy / cn) - crownRef.y) * dpr) : 0;
    ctx.drawImage(leafLayer, 0, 0, leafBox.w, leafBox.h, (leafBox.ox + sx) / dpr, (leafBox.oy + sy) / dpr, leafBox.w / dpr, leafBox.h / dpr);
    const sea = crownSeason;
    if (sea.w[3] > 0.02 && growT >= 900) {
      ctx.globalCompositeOperation = 'lighter';
      const fr = glow([220, 235, 255], 8);
      for (let i = 0; i < twigs.length; i += 9) {
        const n = twigs[i], tw = Math.pow(Math.max(0, Math.sin(t * 1.3 + n.i * 1.7)), 6);
        drawGlow(ctx, fr, n.x1, n.y1, 3 + tw * 3, sea.w[3] * (0.25 + tw * 0.7));
      }
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
    }
    if (night > 0.1) {
      // la nuit, la couronne respire une lumière douce
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < twigs.length; i += 11) {
        const n = twigs[i];
        if (growT < 900 && growT < n.t1) continue;
        drawGlow(ctx, glow(LEAF_NIGHT[i % 3], 24), n.x1, n.y1, S * 0.12, 0.14 * night);
      }
      ctx.globalCompositeOperation = 'source-over';
    }
    for (const f of fruits) drawFruit(ctx, f, t, night);
  }

  // La couronne, sur son calque : brindilles fractales, feuilles (trois formes, trois tons, et la couleur
  // de la saison qui passe dessus), fleurs pâles du printemps, et une fleur par secret trouvé.
  const sprXY = [], sprEnds = [], sprX = new Float32Array(6), sprY = new Float32Array(6), sprA = new Float32Array(6);
  let crownSeason = seasonNow(), crownRef = { x: 0, y: 0 };
  const CROWN_EVERY = engine.coarse ? 3 : 2;
  function paintCrown(t, night, front, barkC, k, dpr) {
    const sea = (crownSeason = seasonNow());
    let rx = 0, ry = 0, rn = 0;
    for (let i = 0; i < twigs.length; i += 7) { rx += twigs[i].x1; ry += twigs[i].y1; rn++; }
    crownRef = { x: rn ? rx / rn : 0, y: rn ? ry / rn : 0 };
    // les brindilles : d'abord leur géométrie, car leurs pointes débordent des rameaux
    sprXY.length = 0;
    sprEnds.length = 0;
    for (const n of nodes) {
      if (!n.spr || n.g < 1) continue;
      const gk = growT >= 900 ? 1 : clamp((growT - n.t1) / 0.35, 0, 1);
      if (gk <= 0) continue;
      const spr = n.spr;
      for (let j = 0; j < 6; j++) {
        const p = spr[j * 3], sx = p < 0 ? n.x1 : sprX[p], sy = p < 0 ? n.y1 : sprY[p];
        const a = (p < 0 ? n.abs : sprA[p]) + spr[j * 3 + 1], L = spr[j * 3 + 2] * S * gk;
        sprX[j] = sx + Math.sin(a) * L; sprY[j] = sy - Math.cos(a) * L; sprA[j] = a;
        sprXY.push(sx, sy, sprX[j], sprY[j]);
        if (j >= 2) sprEnds.push(sprX[j], sprY[j], a, n.i + j);
      }
    }
    // le cadre : la couronne, plus la portée des feuilles et le halo des fleurs
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const n of twigs) {
      if (n.x1 < x0) x0 = n.x1;
      if (n.x1 > x1) x1 = n.x1;
      if (n.y1 < y0) y0 = n.y1;
      if (n.y1 > y1) y1 = n.y1;
    }
    for (let i = 0; i < sprXY.length; i += 4) {
      if (sprXY[i + 2] < x0) x0 = sprXY[i + 2];
      if (sprXY[i + 2] > x1) x1 = sprXY[i + 2];
      if (sprXY[i + 3] < y0) y0 = sprXY[i + 3];
      if (sprXY[i + 3] > y1) y1 = sprXY[i + 3];
    }
    if (!(x1 >= x0)) { x0 = x1 = rootX; y0 = y1 = groundY; }
    const fr0 = clamp(S * 0.045, 4, 8), found = secrets.foundIndex();
    const pad = Math.max(0.1 * S + 8, found.length ? fr0 * 4.2 : 0);
    const ox = Math.floor((x0 - pad) * dpr), oy = Math.floor((y0 - pad) * dpr);
    const w = Math.ceil((x1 + pad) * dpr) - ox, h = Math.ceil((y1 + pad) * dpr) - oy;
    if (!leafLayer || leafLayer.width < w || leafLayer.height < h) {
      leafLayer = makeCanvas(Math.ceil(w * 1.1) + 8, Math.ceil(h * 1.1) + 8);
      leafCtx = leafLayer.getContext('2d');
      leafBox.w = leafBox.h = 0;
    }
    const lc = leafCtx;
    lc.setTransform(1, 0, 0, 1, 0, 0);
    lc.clearRect(0, 0, Math.max(w, leafBox.w), Math.max(h, leafBox.h));
    lc.setTransform(dpr, 0, 0, dpr, -ox, -oy);
    leafBox = { ox, oy, w, h, dpr };
    leafFresh = true;
    // brindilles : des traits d'un pixel, les bouts arrondis n'y changeraient rien
    lc.strokeStyle = rgba(mixRgb(barkC, [60, 50, 60], 0.3), 0.9);
    lc.lineWidth = Math.max(0.6, k * 0.32);
    lc.lineCap = 'butt';
    lc.beginPath();
    for (let i = 0; i < sprXY.length; i += 4) { lc.moveTo(sprXY[i], sprXY[i + 1]); lc.lineTo(sprXY[i + 2], sprXY[i + 3]); }
    lc.stroke();
    // feuilles
    const tones = [0, 1, 2].map(i => mixRgb(mixRgb(LEAF_DAY[i], LEAF_NIGHT[i], night), sea.tint, 0.3 * (1 - night * 0.5)));
    const leafAt = (x, y, r, a, kind) => {
      if (kind === 0) { lc.moveTo(x + r, y); lc.arc(x, y, r, 0, TAU); }
      else if (kind === 1) { lc.moveTo(x + Math.cos(a) * r * 1.5, y + Math.sin(a) * r * 1.5); lc.ellipse(x, y, r * 1.5, r * 0.62, a, 0, TAU); }
      else { const c = Math.cos(a) * r * 1.3, s2 = Math.sin(a) * r * 1.3; lc.moveTo(x + c, y + s2); lc.lineTo(x - s2 * 0.6, y + c * 0.6); lc.lineTo(x - c, y - s2); lc.lineTo(x + s2 * 0.6, y - c * 0.6); lc.closePath(); }
    };
    for (let tone = 0; tone < 3; tone++) {
      lc.fillStyle = rgba(tones[tone], 0.8);
      lc.beginPath();
      for (const n of twigs) {
        const la = growT >= 900 ? 1 : clamp((growT - n.t1 - 0.05) / 0.45, 0, 1);
        if (la <= 0) continue;
        for (const l of n.leaves) {
          if (l.tone !== tone) continue;
          const a = l.a + n.abs;
          leafAt(n.x1 + Math.cos(a) * l.d * S, n.y1 + Math.sin(a) * l.d * S, l.r * S * la, a, l.kind);
        }
      }
      for (let i = tone * 12; i < sprEnds.length; i += 36) leafAt(sprEnds[i], sprEnds[i + 1], 0.01 * S, sprEnds[i + 2] - Math.PI / 2, (sprEnds[i + 3] | 0) % 3);
      lc.fill();
    }
    // au printemps, des fleurs pâles s'ouvrent dans la couronne (en hiver, c'est le givre qui scintille, plus haut)
    if (sea.w[0] > 0.02 && growT >= 900) {
      lc.fillStyle = `rgba(255,214,232,${0.85 * sea.w[0]})`;
      lc.beginPath();
      const r = clamp(S * 0.008, 1.2, 3);
      for (let i = 0; i < twigs.length; i += 5) {
        const n = twigs[i];
        lc.moveTo(n.x1 + r * 2, n.y1); lc.arc(n.x1, n.y1, r * 2, 0, TAU);
      }
      lc.fill();
    }
    // fleurs des secrets trouvés : leurs halos d'abord, puis leurs corolles, peintes une fois pour toutes en petites images
    if (!found.length) return;
    const blooms = [];
    found.forEach((s, i) => {
      const n = flowerSlots[i % flowerSlots.length];
      if (!n) return;
      const b0 = bloomT.get(s.id);
      const k2 = b0 === undefined ? 1 : easeOutBack(clamp((t - b0) / 1.4, 0, 1));
      const la = growT >= 900 ? 1 : clamp((growT - n.t1 - 0.2) / 0.5, 0, 1);
      const r = fr0 * k2 * la;
      if (r > 0.3) blooms.push([n.x1, n.y1, r, t * 0.3 + i, i % 3, realmColor(s.realm)]);
    });
    lc.globalCompositeOperation = 'lighter';
    for (const [x, y, r, , , rc] of blooms) drawGlow(lc, glow(rc.map(Math.round), 24), x, y, r * 3.4, 0.3 + 0.4 * night);
    lc.globalCompositeOperation = 'source-over';
    lc.globalAlpha = 1;
    for (const [x, y, r, rot, kind, rc] of blooms) {
      const sp = flowerSprite(kind, rc, fr0, dpr), q2 = (r / fr0) * sp.R, c = kind === 1 ? 1 : Math.cos(rot), s2 = kind === 1 ? 0 : Math.sin(rot);
      lc.setTransform(dpr * c, dpr * s2, -dpr * s2, dpr * c, x * dpr - ox, y * dpr - oy);
      lc.drawImage(sp, -q2, -q2, q2 * 2, q2 * 2);
    }
    lc.setTransform(dpr, 0, 0, dpr, -ox, -oy);
  }

  // une fleur par secret : rose à cinq lobes, clochette ou étoile, teintée par le monde où le secret a été trouvé
  const realmColor = id => { const r = api.realms.find(m => m.id === id); return r ? hexToRgb(r.color) : [255, 236, 200]; };
  const flowerCache = new Map();
  function flowerSprite(kind, rc, r, dpr) {
    const key = kind + '|' + rc.join(',') + '|' + r + '|' + dpr;
    let c = flowerCache.get(key);
    if (c) return c;
    const R = r * 1.45, size = Math.ceil(R * 2 * dpr) + 2;
    c = makeCanvas(size, size);
    c.R = size / 2 / dpr;
    const g = c.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, size / 2, size / 2);
    drawFlower(g, 0, 0, r, 0, kind, rc);
    flowerCache.set(key, c);
    return c;
  }
  function drawFlower(ctx, x, y, r, rot, kind = 0, rc = [255, 220, 235]) {
    if (r <= 0.3) return;
    const petal = mixRgb([255, 240, 246], rc, 0.38);
    ctx.fillStyle = rgba(petal, 0.95);
    ctx.beginPath();
    if (kind === 1) {
      // la clochette, qui pend sous son rameau
      const by = y + r * 0.3;
      ctx.moveTo(x - r * 0.75, by + r * 1.05); ctx.quadraticCurveTo(x - r * 0.8, by - r * 0.3, x, by - r * 0.35); ctx.quadraticCurveTo(x + r * 0.8, by - r * 0.3, x + r * 0.75, by + r * 1.05);
      ctx.quadraticCurveTo(x, by + r * 0.75, x - r * 0.75, by + r * 1.05);
      ctx.fill();
      return;
    }
    if (kind === 2) {
      for (let i = 0; i < 6; i++) { const a = rot + (i / 6) * TAU; ctx.moveTo(x, y); ctx.ellipse(x + Math.cos(a) * r * 0.55, y + Math.sin(a) * r * 0.55, r * 0.6, r * 0.16, a, 0, TAU); }
      ctx.fill();
    } else {
      for (let i = 0; i <= 60; i++) {
        const a = (i / 60) * TAU;
        const rr = r * (0.35 + 0.65 * Math.abs(Math.cos(2.5 * a)));
        const px = x + Math.cos(a + rot) * rr, py = y + Math.sin(a + rot) * rr;
        if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py);
      }
      ctx.fill();
    }
    ctx.fillStyle = 'rgba(255,200,120,0.95)';
    ctx.beginPath(); ctx.arc(x, y, r * 0.22, 0, TAU); ctx.fill();
  }

  function fruitPop() { return growT >= 900 ? 1 : easeOutBack(clamp((growT - (GROW_DUR - 1.1)) / 0.8, 0, 1)); }

  function drawFruit(ctx, f, t, night) {
    const pop = fruitPop();
    if (pop <= 0) return;
    const ready = f.realm.ready;
    const r = fruitR() * pop * (ready ? 1 + f.hover * 0.28 + Math.sin(t * 1.6 + f.idx) * 0.04 : 0.62);
    const a = f.anchor;
    ctx.globalAlpha = 1;
    if (a) {
      ctx.strokeStyle = rgba(f.color, (ready ? 0.32 : 0.16) * pop + f.flash * 0.4);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(a.x1, a.y1);
      ctx.quadraticCurveTo((a.x1 + f.x) / 2, Math.max(a.y1, f.y) + S * 0.08, f.x, f.y - r);
      ctx.stroke();
    }
    if (ready) {
      // le fruit : un halo, puis une sphère de verre qui laisse un peu passer le ciel (plus pleine la nuit, au survol, quand la sève arrive)
      const ga = Math.min(1, 0.38 + 0.25 * night + f.hover * 0.3 + f.flash * 0.5);
      ctx.globalCompositeOperation = 'lighter';
      drawGlow(ctx, glow(f.color, 48), f.x, f.y, r * (3.2 + f.flash * 2), ga);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = ga;
      const grd = ctx.createRadialGradient(f.x - r * 0.35, f.y - r * 0.4, r * 0.1, f.x, f.y, r);
      grd.addColorStop(0, 'rgba(255,255,255,0.95)');
      grd.addColorStop(0.35, rgba(f.color, 0.95));
      grd.addColorStop(1, rgba(mixRgb(f.color, [10, 6, 20], 0.55), 0.95));
      ctx.fillStyle = grd;
      ctx.beginPath(); ctx.arc(f.x, f.y, r, 0, TAU); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.45)';
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.ellipse(f.x, f.y, r * 0.62, r * 0.22, t * 0.6 + f.idx, 0, TAU);
      ctx.stroke();
    } else {
      ctx.fillStyle = rgba(mixRgb(f.color, [20, 14, 30], 0.6), 0.85);
      ctx.beginPath();
      ctx.moveTo(f.x, f.y - r * 1.3);
      ctx.quadraticCurveTo(f.x + r, f.y - r * 0.2, f.x, f.y + r * 0.9);
      ctx.quadraticCurveTo(f.x - r, f.y - r * 0.2, f.x, f.y - r * 1.3);
      ctx.fill();
      ctx.globalCompositeOperation = 'lighter';
      drawGlow(ctx, glow(f.color, 24), f.x, f.y, r * 2.2, 0.12 + 0.1 * night);
      ctx.globalCompositeOperation = 'source-over';
    }
    ctx.globalAlpha = 1; // (oublier de le remettre rendait le sol transparent : le pied du tronc y apparaissait, et le bas de l'écran clignotait)
  }

  // Les noms des fruits : peints une fois en petites images (le texte espacé coûte cher à recomposer à chaque image)
  const labelCache = new Map();
  let labelMeasure = null;
  function labelSprite(name, small, dpr) {
    if (document.fonts && document.fonts.status !== 'loaded') return null; // la police n'est pas encore là : texte direct
    const key = name + '|' + small + '|' + dpr;
    let c = labelCache.get(key);
    if (c) return c;
    const m = labelMeasure || (labelMeasure = makeCanvas(1, 1).getContext('2d'));
    labelFont(m, small ? 12.5 : 13, small ? 0.4 : 1.2);
    const tw = m.measureText(name).width;
    c = makeCanvas(Math.ceil((tw + 6) * dpr), Math.ceil(21 * dpr));
    c.cw = c.width / dpr; c.ch = c.height / dpr;
    const g = c.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    labelFont(g, small ? 12.5 : 13, small ? 0.4 : 1.2);
    g.textAlign = 'left';
    g.textBaseline = 'middle';
    // un liseré de nuit autour des lettres : invisible sur le ciel, il garde le nom lisible quand la lune ou une lueur
    // passe derrière
    g.lineJoin = 'round';
    g.lineWidth = 3.4;
    g.strokeStyle = 'rgba(12,8,26,0.76)';
    g.strokeText(name, 3, 10.5);
    g.fillStyle = 'rgb(244,240,255)';
    g.fillText(name, 3, 10.5);
    labelCache.set(key, c);
    return c;
  }
  // Où écrire chaque nom : sous son fruit, au-dessus ou à côté, là où il ne marche ni sur un autre nom ni sur un autre fruit.
  // Décidé une fois par écran (les fruits se balancent à peine) : chacun choisit à son tour, quatre fois autour de l'arbre.
  let spotsKey = '';
  function placeLabels(small) {
    const key = `${W}x${H}|${document.fonts ? document.fonts.status : ''}`;
    if (key === spotsKey) return;
    spotsKey = key;
    const r = fruitR(), m = labelMeasure || (labelMeasure = makeCanvas(1, 1).getContext('2d'));
    labelFont(m, small ? 12.5 : 13, small ? 0.4 : 1.2);
    for (const f of fruits) { f.lw = m.measureText(f.realm.short.toUpperCase()).width + 6; f.spot = null; }
    const shared = (a, b) => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
    for (let pass = 0; pass < 4; pass++) for (const f of fruits) {
      const up = Math.abs(f.u) < 0.75, v = r * 1.55 + 12, side = r * 1.5 + 4 + f.lw / 2;
      let bc = 1e9;
      for (const [dx, dy, bias] of [[0, v, up ? 40 : 0], [0, -v, up ? 0 : 40], [-side, 0, 90], [side, 0, 90]]) {
        const x = clamp(f.rx + dx, 10 + f.lw / 2, W - 10 - f.lw / 2), y = f.ry + dy;
        if (dx && Math.abs(x - f.rx - dx) > 2) continue; // à côté, mais sans revenir sur son propre fruit
        const box = { dx: x - f.rx, dy, x0: x - f.lw / 2 - 2, x1: x + f.lw / 2 + 2, y0: y - 9, y1: y + 9 };
        let c = bias + (y < (small ? 74 : 40) ? 400 : 0); // sur un téléphone, le haut est aux boutons
        for (const g of fruits) if (g !== f) {
          c += shared(box, { x0: g.rx - r * 1.3, x1: g.rx + r * 1.3, y0: g.ry - r * 1.3, y1: g.ry + r * 1.3 });
          if (g.spot) c += shared(box, g.spot) * 3;
        }
        if (c < bc) { bc = c; f.spot = box; }
      }
    }
  }
  const labelX = f => clamp(f.x + f.spot.dx, 10 + f.lw / 2, W - 10 - f.lw / 2);
  function drawLabels(ctx) {
    const a = growT >= 900 ? 1 : clamp((growT - GROW_DUR + 0.5) / 0.5, 0, 1);
    if (a <= 0) return;
    const small = W < 560, dpr = engine.dpr || 1, r = fruitR();
    placeLabels(small);
    ctx.textAlign = 'center';
    ctx.lineJoin = 'round';
    for (const f of fruits) {
      const ready = f.realm.ready, name = f.realm.short.toUpperCase();
      const lx = labelX(f), ly = f.y + f.spot.dy;
      // sous la carte de titre, le nom s'efface le temps qu'on la lise ; il revient ensuite, ou dès qu'on approche le fruit
      const under = +api.underTitle(lx - f.lw / 2, ly - 14, lx + f.lw / 2, ly + 14);
      f.quiet = f.quiet === undefined ? under : f.quiet + (under - f.quiet) * 0.06;
      const alpha = Math.max((ready ? 0.88 : 0.5) * a * (1 - f.quiet), f.hover);
      if (alpha < 0.01) continue;
      const sp = labelSprite(name, small, dpr);
      if (sp) {
        ctx.globalAlpha = Math.min(1, alpha);
        ctx.drawImage(sp, Math.round((lx - sp.cw / 2) * dpr) / dpr, Math.round((ly - sp.ch / 2) * dpr) / dpr, sp.cw, sp.ch);
        ctx.globalAlpha = 1;
      } else {
        labelFont(ctx, small ? 12.5 : 13, small ? 0.4 : 1.2);
        ctx.textBaseline = 'middle';
        ctx.lineWidth = 3.4; ctx.strokeStyle = `rgba(12,8,26,${0.76 * alpha})`;
        ctx.strokeText(name, lx, ly);
        ctx.fillStyle = `rgba(244,240,255,${alpha})`;
        ctx.fillText(name, lx, ly);
      }
      if (f.hover > 0.05) {
        // le titre entier, de l'autre côté du fruit
        proseFont(ctx, small ? 23 : 27);
        const title = ready ? fr(f.realm.title) : 'Pas encore mûr', w2 = ctx.measureText(title).width, below = f.spot.dy < 0;
        const tx = clamp(f.x, 12 + w2 / 2, W - 12 - w2 / 2), ty = below ? f.y + r * 1.6 + 6 : f.y - r * 1.6 - 6;
        ctx.textBaseline = below ? 'top' : 'bottom';
        ctx.lineWidth = 4; ctx.strokeStyle = `rgba(12,8,26,${0.6 * f.hover})`;
        ctx.strokeText(title, tx, ty);
        ctx.fillStyle = `rgba(255,255,255,${f.hover})`;
        ctx.fillText(title, tx, ty);
      }
    }
    if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
  }

  function drawGrass(ctx, t, night) {
    ctx.strokeStyle = rgba(mixRgb([14, 12, 22], [5, 4, 11], night));
    ctx.lineWidth = 1.4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (const b of blades) {
      let bend = b.lean + Math.sin(t * 1.6 + b.ph + b.x * 0.01) * 0.12 + sway.fast * 6;
      if (hand.k > 0.01) {
        const d = (b.x - hand.x) / 70;
        if (Math.abs(d) < 2.5) bend += d * Math.exp(-d * d * 2) * 1.5 * hand.k;
      }
      const gy = soil(b.x);
      ctx.moveTo(b.x, gy + 4);
      ctx.quadraticCurveTo(b.x + Math.sin(bend) * b.h * 0.3, gy - 4 - b.h * 0.4, b.x + Math.sin(bend) * b.h, gy + 2 - Math.cos(bend) * b.h);
    }
    ctx.stroke();
  }

  // Pousses plantées au pied de l'arbre. Elles se souviennent de leur jour de naissance :
  // d'abord une tige et deux feuilles, puis d'autres feuilles, puis une fleur qui s'ouvre et luit la nuit.
  function drawSprouts(ctx, t, night) {
    const now = Date.now();
    for (const sp of sprouts) {
      const g0 = soil(sp.x) - 4; // la pousse sort du sol, là où il est
      const k = easeOutBack(clamp(sp.age / 2.6, 0, 1));
      const m = clamp((now - sp.born) / BLOOM_MS, 0, 1), bloom = smoothstep(0.3, 1, m);
      const h = sp.h * k * (1 + 0.45 * m);
      const sw = Math.sin(t * 1.3 + sp.ph) * 0.08 + sway.fast * 3;
      const tipX = sp.x + Math.sin(sp.lean + sw) * h, tipY = g0 - Math.cos(sp.lean + sw) * h;
      const cx = sp.x + sp.curl * h * 0.4, cy = g0 - h * 0.5;
      ctx.strokeStyle = rgba(mixRgb([60, 120, 80], [70, 190, 150], night), 0.95);
      ctx.lineWidth = 1.6 + m * 0.6;
      ctx.beginPath();
      ctx.moveTo(sp.x, g0 + 4);
      ctx.quadraticCurveTo(cx, cy, tipX, tipY);
      ctx.stroke();
      ctx.fillStyle = rgba(mixRgb([70, 150, 90], [80, 220, 170], night), 0.9);
      const pairs = 1 + Math.min(2, Math.floor(m * 3));
      for (let j = 0; j < pairs; j++) {
        const f = [0.55, 0.3, 0.75][j], u = 1 - f;
        const lx = u * u * sp.x + 2 * u * f * cx + f * f * tipX, ly = u * u * (g0 + 4) + 2 * u * f * cy + f * f * tipY;
        for (const side of [-1, 1]) {
          const la = -Math.PI / 2 + side * (0.9 + j * 0.15) + sw;
          const L = 9 * k * (1 + 0.3 * m) * (j ? 0.8 : 1);
          ctx.beginPath();
          ctx.ellipse(lx + Math.cos(la) * L * 0.5, ly + Math.sin(la) * L * 0.5, L * 0.55, L * 0.22, la, 0, TAU);
          ctx.fill();
        }
      }
      if (bloom > 0.02) {
        // la fleur : des pétales qui s'écartent du bourgeon, et tournent un peu avec le vent
        const n = sp.petals, pr = (3 + 6 * bloom) * k;
        ctx.fillStyle = rgba(mixRgb(sp.c, [255, 255, 255], 0.25), 0.55 + 0.35 * bloom);
        for (let i = 0; i < n; i++) {
          const a = (i / n) * TAU + sp.ph + sw * 2;
          ctx.beginPath();
          ctx.ellipse(tipX + Math.cos(a) * pr * 0.75, tipY + Math.sin(a) * pr * 0.75, pr * 0.62, pr * 0.3, a, 0, TAU);
          ctx.fill();
        }
      }
      ctx.globalCompositeOperation = 'lighter';
      drawGlow(ctx, glow(sp.c, 16), tipX, tipY, 6 + 4 * k + bloom * 6, 0.6 + 0.3 * night + bloom * 0.25 * night);
      ctx.globalCompositeOperation = 'source-over';
    }
  }

  // ——— Gestes
  function fruitAt(x, y) {
    if (fruitPop() < 0.5) return null;
    const r = fruitR();
    let best = null, bd = 1e9, named = null;
    for (const f of fruits) {
      const d = Math.hypot(x - f.x, y - f.y);
      if (d < r * 2 + 10 && d < bd) { bd = d; best = f; }
      // toucher un nom, c'est toucher son fruit
      if (f.spot && Math.abs(x - labelX(f)) < f.lw / 2 + 4 && Math.abs(y - f.y - f.spot.dy) < 13) named = f;
    }
    return bd < r * 1.25 ? best : named || best;
  }

  function burst(x, y, c, n = 14, sp = 120, g = -10) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU, v = sp * (0.3 + Math.random());
      bursts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, g, c, r: 4 + Math.random() * 6, age: 0, life: 0.8 + Math.random() * 0.9 });
    }
  }

  function tap(p) {
    if (state === 'seed') { api.seuilStart(); return; }
    if (state !== 'live') return;
    const t = engine.t, ph = phase(), night = nightness(ph);
    for (const s of spirits) {
      if (s.delay > 0 || s.alpha < 0.3) continue;
      if (Math.hypot(p.x - s.x, p.y - (s.y - s.size * 0.6)) < s.size * 0.9 + 8) {
        s.look = Math.sign(p.x - s.x) || s.look;
        nod(s, 2);
        s.bob += 1.2;
        spiritTapped.add(s.id);
        if (spiritTapped.size >= 3) secrets.find('esprits');
        return;
      }
    }
    const f = fruitAt(p.x, p.y);
    if (f) {
      if (f.realm.ready) {
        audio.note(f.idx + 2, { type: 'bell', vel: 0.22, dur: 2.6, send: 0.5 });
        burst(f.x, f.y, f.color, 18, 160);
        api.go(f.realm.id, { x: f.x, y: f.y });
      } else {
        audio.note(f.idx, { type: 'soft', vel: 0.1, dur: 1.6 });
        api.toast({ kicker: 'Pas encore mûr', title: f.realm.title, text: f.realm.sub + ' Ce fruit mûrit encore : reviens bientôt.', ms: 5200 });
      }
      return;
    }
    // le guetteur qu'on touche bondit et replonge ; la colline qu'on touche ouvre les yeux, et, s'ils l'étaient, te regarde
    // (après les fruits : un fruit qui pend devant elle reste un voyage ; on touche son dos, pas le ciel autour)
    if (peek.on && peek.stage < 3 && Math.hypot(p.x - (peek.x + peek.hx), p.y - (soil(peek.x) - peek.r)) < peek.r * 2.4 + 10) {
      peek.stage = 3; peek.t = 0; peek.fast = true;
      audio.note(9, { type: 'pluck', vel: 0.07, dur: 0.5, oct: 1 });
      return;
    }
    const bb = beast.box;
    if (bb && p.y < bb[3] + 4 && ((p.x - (bb[0] + bb[2]) / 2) / ((bb[2] - bb[0]) / 2 + 8)) ** 2 + ((p.y - bb[3]) / (bb[3] - bb[1] + 10)) ** 2 < 1) {
      if (beast.open > 0.5) {
        beast.notice = 3.5; beast.nx = p.x;
        audio.note(-7, { type: 'soft', vel: 0.12, dur: 3.5, oct: -1, send: 0.5 });
        audio.note(2, { type: 'glass', vel: 0.05, dur: 2.5, at: 0.35 });
        secrets.find('colline');
      } else {
        beast.eyesT = 6;
        audio.note(-5, { type: 'soft', vel: 0.08, dur: 3, oct: -1, send: 0.5 });
      }
      return;
    }
    // l'astre : trois coups à sa porte
    const sun = astrePos(ph), moon = astrePos((ph + 0.5) % 1);
    const astre = night > 0.5 ? moon : sun;
    if (Math.hypot(p.x - astre.x, p.y - astre.y) < Math.max(36, moonImg.width)) {
      astreTaps = astreTaps.filter(x => t - x < 2.5);
      astreTaps.push(t);
      audio.note(7 + astreTaps.length, { type: 'glass', vel: 0.1, dur: 2 });
      if (astreTaps.length >= 3) { astreTaps = []; api.eclipse(); secrets.find('umbra'); }
      return;
    }
    // une étoile filante attrapée
    for (const s of shooting) {
      if (segDist(p.x, p.y, s.x, s.y, s.x - s.vx * 0.12, s.y - s.vy * 0.12) < 46) {
        burst(s.x, s.y, [255, 250, 220], 26, 220, 30);
        [0, 2, 4, 7, 9].forEach((d, i) => audio.note(d + 10, { type: 'glass', vel: 0.08, at: i * 0.06, dur: 2.5 }));
        s.age = s.life;
        secrets.find('voeu');
        return;
      }
    }
    // la fente entre les racines
    if (api.rootsOpen() && Math.hypot(p.x - rootX, p.y - (groundY + 18)) < 42) {
      audio.note(-3, { type: 'soft', vel: 0.14, dur: 3, oct: -1 });
      api.go('racines', { x: rootX, y: groundY + 16 });
      return;
    }
    // le tronc : un cœur qui bat
    for (const n of nodes) {
      if (!n.parent || n.w < tree.wMax * 0.5) continue;
      if (segDist(p.x, p.y, n.x0, n.y0, n.x1, n.y1) < branchPx(n, WK * S) * 0.5 + 14) {
        pulses.push(t);
        trunkTaps = trunkTaps.filter(x => t - x < 6);
        trunkTaps.push(t);
        audio.note(-5 + trunkTaps.length, { type: 'pluck', vel: 0.25, dur: 1.4, oct: -1 });
        if (trunkTaps.length >= 5) {
          trunkTaps = [];
          for (const fr of fruits) { fr.flash = 1.4; burst(fr.x, fr.y, fr.color, 10, 90); }
          secrets.find('seve');
        }
        return;
      }
    }
    // les racines : trois coups, et la sève court sous la terre vers toutes les pousses
    const B = rootBase();
    if (Math.abs(p.x - rootX) < B * 1.7 && p.y > groundY - B * 0.35 && p.y < groundY + 46) {
      rootTaps = rootTaps.filter(x => t - x < 4);
      rootTaps.push(t);
      audio.note(-4 + rootTaps.length, { type: 'pluck', vel: 0.18, dur: 1.6, oct: -1 });
      if (rootTaps.length >= 3) {
        rootTaps = [];
        network = { t };
        [0, 2, 4, 7].forEach((d, i) => audio.note(d, { type: 'glass', vel: 0.07, at: 0.4 + i * 0.25, dur: 2.4, send: 0.6 }));
        secrets.find('mycorhize');
      }
      return;
    }
    // le sol : planter une pousse
    if (p.y > groundY - 14) {
      const ci = planted % SPROUT_COLS.length;
      sprouts.push({ u: p.x / W, x: p.x, h: 26 + Math.random() * 30, lean: (Math.random() - 0.5) * 0.5, curl: (Math.random() - 0.5) * 0.6, ph: Math.random() * TAU, age: 0, ci, c: SPROUT_COLS[ci], born: Date.now(), petals: 5 + Math.floor(Math.random() * 3) });
      if (sprouts.length > 28) sprouts.shift();
      planted++;
      saveGarden(sprouts);
      audio.note(8 + (planted % 5), { type: 'pluck', vel: 0.16, dur: 1.2 });
      if (planted >= 7) secrets.find('jardinier');
      return;
    }
    // le ciel : un essaim de lumière
    burst(p.x, p.y, night > 0.4 ? [215, 255, 140] : [255, 236, 200], 12, 90, -6);
    audio.note(5 + Math.floor(Math.random() * 5), { type: 'glass', vel: 0.06, dur: 1.8 });
  }

  function move(p) {
    if (state !== 'live') return;
    const f = fruitAt(p.x, p.y);
    if (f !== hovered) {
      hovered = f;
      engine.canvas.style.cursor = f ? 'pointer' : '';
      if (f && f.realm.ready) audio.note(f.idx + 2, { type: 'soft', vel: 0.05, dur: 1.2, send: 0.6 });
    }
  }
  function up(p) { if (p.type !== 'mouse' && hovered) { hovered = null; engine.canvas.style.cursor = ''; } }

  function germinate() {
    if (state !== 'seed') return;
    state = 'grow';
    growT = 0;
    audio.note(0, { type: 'bell', vel: 0.2, dur: 3.5, send: 0.6, oct: -1 });
  }

  function destroy() { unsub(); engine.canvas.style.cursor = ''; }

  return { resize, update, draw, tap, move, up, germinate, destroy };
}
