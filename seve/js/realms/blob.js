// Sève — Les Chemins du Blob : Physarum polycephalum (modèle de Jones, 2010). Pas de cerveau, et pourtant il trouve.
import { TAU, clamp, lerp, glow, drawGlow, hexToRgb, makeCanvas, makeNoise, rng, labelFont } from '../engine.js';

export const mood = {
  root: 98, scale: 'hirajoshi', wave: 'sine', chord: [0, 7, 12, 19], pad: 0.05, cutoff: 560, lfo: 0.09, droneOct: 1,
  noise: { type: 'lowpass', freq: 260, q: 0.8, gain: 0.014, gust: 0.7, gustRate: 0.3 },
};

const SA = 0.39, RA = 0.52, SO = 9, SS = 1, DEP = 1.8, FOOD = 2.4, DIFF = 0.35, DECAY = 0.9;
const STOPS = [[0, '#0a0805'], [0.25, '#3a2606'], [0.5, '#a8700f'], [0.78, '#f0bf3a'], [1, '#fff4b8']].map(([p, c]) => [p, hexToRgb(c)]);
// Villes autour de Tokyo (latitude, longitude) — à la manière de Tero et al., Science, 2010
const CITIES = [[35.68, 139.76, 2], [35.44, 139.64], [35.53, 139.7], [35.61, 140.12], [35.69, 139.98], [35.79, 139.9], [35.87, 139.97], [35.86, 140.03], [35.78, 140.32], [35.72, 140.22], [36.08, 140.11], [36.08, 140.2], [36.37, 140.47], [36.56, 139.88], [36.31, 139.8], [36.18, 139.71], [35.98, 139.75], [35.89, 139.79], [35.91, 139.62], [35.98, 139.59], [36.15, 139.39], [35.92, 139.49], [35.8, 139.47], [35.79, 139.26], [35.66, 139.32], [35.7, 139.41], [35.55, 139.45], [35.57, 139.37], [35.44, 139.36], [35.33, 139.35], [35.34, 139.49], [35.32, 139.55], [35.28, 139.67], [35.26, 139.15], [35.38, 139.92], [35.5, 140.12], [36.32, 139.0], [36.39, 139.06]];
const NAMES = [['TOKYO', 35.68, 139.76], ['YOKOHAMA', 35.44, 139.64, 'right', 10, 34], ['CHIBA', 35.61, 140.12, 'left', -9], ['NARITA', 35.78, 140.32], ['TSUKUBA', 36.08, 140.11], ['HACHIŌJI', 35.66, 139.32], ['UTSUNOMIYA', 36.56, 139.88], ['MITO', 36.37, 140.47]];
const BAY = [[35.62, 139.78], [35.53, 139.78], [35.45, 139.68], [35.33, 139.69], [35.25, 139.74], [35.2, 139.8], [35.3, 139.83], [35.37, 139.88], [35.48, 140.02], [35.58, 140.07], [35.66, 140.0], [35.64, 139.9]];

export function create(api) {
  const { audio, secrets, input, engine } = api;
  const noise = makeNoise(61);
  const q = engine.quality;
  let W = api.W, H = api.H;
  let dx0 = 0, dy0 = 0, dw = 0, dh = 0, cs = 3, cols = 0, rows = 0;
  let T, T2, salt, maze, img, img32, off, octx, agar;
  let NA = 0, X, Y, A;
  const foods = [];
  let mode = 'libre', modeT = 0, labelTaps = [], stroke = null, light = null;
  // le sel : des grains qui scintillent le long du trait, et fondent avec lui
  let grains = [], bayPoly = null;
  const lut = new Uint32Array(256), wave = new Float32Array(256);
  for (let i = 0; i < 256; i++) {
    const t = i / 255;
    let k = 0;
    while (k < STOPS.length - 2 && t > STOPS[k + 1][0]) k++;
    const [p0, c0] = STOPS[k], [p1, c1] = STOPS[k + 1], u = clamp((t - p0) / (p1 - p0), 0, 1);
    lut[i] = (255 << 24) | (lerp(c0[2], c1[2], u) << 16) | (lerp(c0[1], c1[1], u) << 8) | lerp(c0[0], c1[0], u);
  }
  const COS = new Float32Array(1024), SIN = new Float32Array(1024);
  for (let i = 0; i < 1024; i++) { COS[i] = Math.cos((i / 1024) * TAU); SIN[i] = Math.sin((i / 1024) * TAU); }
  const ci = a => ((((a / TAU) * 1024) | 0) & 1023);

  // « neuf » : la boîte du premier jour, ou la gélose nue, tant qu'on n'y a rien posé
  let neuf = null;
  function resize(w, h) {
    if (T && w === W && h === H) return; // seule la finesse de l'image a changé : le blob, lui, ne bouge pas
    // l'avoine posée suit la boîte quand l'écran tourne
    const oats = T && mode === 'libre' ? foods.map(f => ({ ...f, gx: f.gx / cols, gy: f.gy / rows })) : null;
    W = w; H = h;
    grains = []; bayPoly = null;
    if (mode !== 'libre') { mode = 'libre'; api.label(''); }
    dx0 = Math.round(W * 0.05); dy0 = Math.round(Math.max(84, H * 0.11));
    dw = Math.round(W * 0.9); dh = Math.round(H - dy0 - Math.max(44, H * 0.07));
    cs = clamp(Math.round(Math.sqrt((dw * dh) / (90000 * q))), 2, 5);
    cols = Math.floor(dw / cs); rows = Math.floor(dh / cs);
    T = new Float32Array(cols * rows); T2 = new Float32Array(cols * rows);
    salt = new Float32Array(cols * rows); maze = new Uint8Array(cols * rows);
    off = makeCanvas(cols, rows); octx = off.getContext('2d');
    img = octx.createImageData(cols, rows); img32 = new Uint32Array(img.data.buffer);
    NA = Math.round(clamp(cols * rows * 0.22, 6000, 28000) * q);
    X = new Float32Array(NA); Y = new Float32Array(NA); A = new Float32Array(NA);
    scatter();
    // la gélose : un grain très doux
    agar = makeCanvas(dw, dh);
    const g = agar.getContext('2d');
    const im = g.createImageData(dw, dh);
    // en une seule passe : le grain, les coins qui s'assombrissent, et le reflet en biais du couvercle de verre
    const hx = dw / 2, hy = dh / 2, rd = 1 / Math.hypot(hx, hy), bx = 0.6, by = -0.8, bc = (hx * bx + hy * by) * 0.9, bw = Math.min(dw, dh) * 0.07;
    for (let y = 0, i = 0; y < dh; y++) for (let x = 0; x < dw; x++, i += 4) {
      const v = (Math.random() * 10) | 0, ex = (x - hx) * rd, ey = (y - hy) * rd, e = Math.max(0, (ex * ex + ey * ey) * 1.8 - 0.35);
      // trois couches empilées, composées ici une fois pour toutes : le grain, l'ombre noire des coins, le reflet
      const ag = 22 / 255, av = Math.min(1, e) * 0.36, al = Math.max(0, 1 - Math.abs(x * bx + y * by - bc) / bw) * 0.028;
      const a = 1 - (1 - ag) * (1 - av) * (1 - al), kg = (1 - al) * (1 - av) * ag / a, kl = al / a;
      im.data[i] = (40 + v) * kg + 255 * kl; im.data[i + 1] = (32 + v) * kg + 240 * kl; im.data[i + 2] = 18 * kg + 210 * kl;
      im.data[i + 3] = a * 255;
    }
    g.putImageData(im, 0, 0);
    foods.length = 0;
    if (oats) for (const f of oats) foods.push({ ...f, gx: f.gx * cols, gy: f.gy * rows }); else { seedFoods(); neuf = 'boite'; }
  }

  function scatter() {
    // le blob couvre d'abord toute la boîte, puis se retire vers ce qui le nourrit
    for (let i = 0; i < NA; i++) {
      X[i] = 2 + Math.random() * (cols - 4); Y[i] = 2 + Math.random() * (rows - 4); A[i] = Math.random() * TAU;
    }
  }
  function seedFoods() {
    const R = rng(8);
    for (let k = 0; k < 7; k++) foods.push({ gx: cols * (0.12 + R() * 0.76), gy: rows * (0.12 + R() * 0.76), r: 3, rot: R() * TAU });
  }
  const blocked = (x, y) => {
    if (x < 1 || y < 1 || x >= cols - 1 || y >= rows - 1) return true;
    const i = (y | 0) * cols + (x | 0);
    return salt[i] > 0 || maze[i] === 1;
  };
  const sense = (x, y) => {
    if (x < 1 || y < 1 || x >= cols - 1 || y >= rows - 1) return -1;
    const i = (y | 0) * cols + (x | 0);
    return salt[i] > 0 || maze[i] === 1 ? -5 : T[i];
  };

  function step() {
    const lx = light ? (light.x - dx0) / cs : 0, ly = light ? (light.y - dy0) / cs : 0, lr = 70 / cs;
    for (let i = 0; i < NA; i++) {
      const x = X[i], y = Y[i];
      let a = A[i];
      const f = sense(x + COS[ci(a)] * SO, y + SIN[ci(a)] * SO);
      const l = sense(x + COS[ci(a - SA)] * SO, y + SIN[ci(a - SA)] * SO);
      const r = sense(x + COS[ci(a + SA)] * SO, y + SIN[ci(a + SA)] * SO);
      if (f > l && f > r) { /* tout droit */ }
      else if (f < l && f < r) a += (Math.random() < 0.5 ? -1 : 1) * RA;
      else if (l > r) a -= RA;
      else if (r > l) a += RA;
      // la lumière fait fuir le blob (il est photophobe)
      if (light && Math.abs(x - lx) < lr && Math.abs(y - ly) < lr) a = Math.atan2(y - ly, x - lx) + (Math.random() - 0.5);
      const nx = x + COS[ci(a)] * SS, ny = y + SIN[ci(a)] * SS;
      if (blocked(nx, ny)) { A[i] = Math.random() * TAU; continue; }
      X[i] = nx; Y[i] = ny; A[i] = a;
      T[(ny | 0) * cols + (nx | 0)] += DEP;
      // le blob se retire de ce qui ne le nourrit pas : une part infime renaît sur l'avoine
      if (foods.length && Math.random() < 0.0018) {
        const fd = foods[(Math.random() * foods.length) | 0];
        X[i] = fd.gx + (Math.random() - 0.5) * 3; Y[i] = fd.gy + (Math.random() - 0.5) * 3; A[i] = Math.random() * TAU;
      }
    }
    for (const fd of foods) {
      const r = fd.r;
      for (let y = Math.max(1, (fd.gy - r) | 0); y <= Math.min(rows - 2, (fd.gy + r) | 0); y++)
        for (let x = Math.max(1, (fd.gx - r) | 0); x <= Math.min(cols - 2, (fd.gx + r) | 0); x++) T[y * cols + x] += FOOD;
    }
    // diffusion partielle (la trace garde son trait) et évaporation
    const w = cols;
    for (let y = 1; y < rows - 1; y++) {
      let i = y * w + 1;
      for (let x = 1; x < w - 1; x++, i++) {
        const mean = (T[i - w - 1] + T[i - w] + T[i - w + 1] + T[i - 1] + T[i] + T[i + 1] + T[i + w - 1] + T[i + w] + T[i + w + 1]) / 9;
        T2[i] = (T[i] * (1 - DIFF) + mean * DIFF) * DECAY;
      }
    }
    const tmp = T; T = T2; T2 = tmp;
  }

  // ——— Tokyo, 2010 : l'avoine posée à la place des villes, la baie interdite
  function geoToGrid(lat, lon) {
    const lat0 = 35.15, lat1 = 36.62, lon0 = 138.95, lon1 = 140.55;
    const kmW = (lon1 - lon0) * 90, kmH = (lat1 - lat0) * 111;
    const sc = Math.min((cols * 0.94) / kmW, (rows * 0.94) / kmH);
    const ox = (cols - kmW * sc) / 2, oy = (rows - kmH * sc) / 2;
    return [ox + (lon - lon0) * 90 * sc, oy + (lat1 - lat) * 111 * sc];
  }
  function startTokyo() {
    mode = 'tokyo'; modeT = 0;
    maze.fill(0); salt.fill(0); T.fill(0);
    foods.length = 0;
    for (const [lat, lon, big] of CITIES) { const [gx, gy] = geoToGrid(lat, lon); foods.push({ gx, gy, r: big ? 5 : 2.2, rot: Math.random() * TAU }); }
    const poly = BAY.map(([la, lo]) => geoToGrid(la, lo));
    bayPoly = poly;
    grains = [];
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) if (inPoly(x, y, poly)) maze[y * cols + x] = 1;
    const [tx, ty] = geoToGrid(35.68, 139.76);
    for (let i = 0; i < NA; i++) { const a = Math.random() * TAU, r = Math.random() * 6; X[i] = tx + Math.cos(a) * r; Y[i] = ty + Math.sin(a) * r; A[i] = Math.random() * TAU; }
    api.label('Tokyo, 2010');
    audio.note(0, { type: 'bell', vel: 0.15, dur: 3 });
  }
  function inPoly(x, y, poly) {
    let c = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i], [xj, yj] = poly[j];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
    }
    return c;
  }

  // ——— Retour à la boîte libre
  function startFree() {
    mode = 'libre'; modeT = 0;
    maze.fill(0); salt.fill(0); T.fill(0);
    grains = [];
    foods.length = 0;
    scatter();
    seedFoods();
    api.label('');
    audio.note(4, { type: 'bell', vel: 0.12, dur: 2.5 });
  }

  // ——— Recommencer : la boîte du premier jour ; si elle est déjà neuve, la gélose nue, à toi d'y poser l'avoine
  function reset() {
    const bare = neuf === 'boite' && mode === 'libre';
    const live = [X, Y, A, T, salt, maze], kept = live.map(a => a.slice()), was = { mode, modeT, grains, bayPoly, neuf, foods: [...foods] };
    startFree();
    if (bare) foods.length = 0;
    neuf = bare ? 'nue' : 'boite';
    return {
      title: bare ? 'Une gélose nue' : 'Une boîte neuve',
      more: bare ? 'À toi de poser l\'avoine.' : 'Encore une fois : sans avoine.',
      fade: 0.9,
      undo() {
        [X, Y, A, T, salt, maze].forEach((a, i) => a.set(kept[i]));
        ({ mode, modeT, grains, bayPoly, neuf } = was);
        foods.splice(0, foods.length, ...was.foods);
        api.label(mode === 'tokyo' ? 'Tokyo, 2010' : mode === 'labyrinthe' ? 'le labyrinthe' : '');
      },
    };
  }

  // ——— Le labyrinthe de Nakagaki (2000)
  function startMaze() {
    mode = 'labyrinthe'; modeT = 0;
    maze.fill(0); salt.fill(0); T.fill(0);
    grains = [];
    foods.length = 0;
    const mc = Math.max(7, Math.round(Math.min(cols, rows) / 9));
    const mw = Math.floor((cols - 2) / mc), mh = Math.floor((rows - 2) / mc);
    const ox = Math.floor((cols - mw * mc) / 2), oy = Math.floor((rows - mh * mc) / 2);
    // murs partout, puis on creuse au hasard (exploration en profondeur)
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      const inX = x >= ox && x <= ox + mw * mc, inY = y >= oy && y <= oy + mh * mc;
      if (!inX || !inY) { maze[y * cols + x] = 1; continue; }
      if ((x - ox) % mc === 0 || (y - oy) % mc === 0) maze[y * cols + x] = 1;
    }
    const seen = new Uint8Array(mw * mh), stack = [[0, 0]];
    seen[0] = 1;
    const carve = (cx, cy, nx, ny) => {
      if (nx !== cx) { const x = ox + Math.max(cx, nx) * mc; for (let y = oy + cy * mc + 1; y < oy + (cy + 1) * mc; y++) maze[y * cols + x] = 0; }
      else { const y = oy + Math.max(cy, ny) * mc; for (let x = ox + cx * mc + 1; x < ox + (cx + 1) * mc; x++) maze[y * cols + x] = 0; }
    };
    while (stack.length) {
      const [cx, cy] = stack[stack.length - 1];
      const opts = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([a, b]) => [cx + a, cy + b]).filter(([x, y]) => x >= 0 && y >= 0 && x < mw && y < mh && !seen[y * mw + x]);
      if (!opts.length) { stack.pop(); continue; }
      const [nx, ny] = opts[(Math.random() * opts.length) | 0];
      carve(cx, cy, nx, ny);
      seen[ny * mw + nx] = 1;
      stack.push([nx, ny]);
    }
    foods.push({ gx: ox + mc / 2, gy: oy + mc / 2, r: 2.5, rot: 0 }, { gx: ox + (mw - 0.5) * mc, gy: oy + (mh - 0.5) * mc, r: 2.5, rot: 1 });
    // le blob remplit d'abord tout le labyrinthe
    for (let i = 0; i < NA; i++) {
      let x, y, g = 0;
      do { x = ox + 1 + Math.random() * (mw * mc - 2); y = oy + 1 + Math.random() * (mh * mc - 2); } while (maze[(y | 0) * cols + (x | 0)] && g++ < 20);
      X[i] = x; Y[i] = y; A[i] = Math.random() * TAU;
    }
    api.label('le labyrinthe');
    audio.note(2, { type: 'bell', vel: 0.15, dur: 3 });
  }

  resize(W, H);
  // la boîte se souvient de l'avoine que tu y as posée (ou retirée)
  {
    const saved = api.memory?.get('blob');
    if (saved && Array.isArray(saved.f)) {
      foods.length = 0; neuf = null;
      for (const o of saved.f.slice(0, 40)) if (Number.isFinite(o.x) && Number.isFinite(o.y)) foods.push({ gx: o.x * cols, gy: o.y * rows, r: o.r || 2.6, rot: Math.random() * TAU });
    }
  }
  function save() { if (mode === 'libre') api.memory?.set('blob', { f: foods.map(fd => ({ x: Math.round((fd.gx / cols) * 10000) / 10000, y: Math.round((fd.gy / rows) * 10000) / 10000, r: fd.r })) }); }
  for (let k = 0; k < 60; k++) step();

  function update(dt, t) {
    modeT += dt;
    const n = !engine.tick ? 0 : q < 0.8 ? 1 : 2;
    for (let k = 0; k < n; k++) step();
    if (engine.frame % 6 === 0) for (let i = 0; i < salt.length; i++) if (salt[i] > 0) salt[i] = Math.max(0, salt[i] - 0.1);
    for (let i = grains.length - 1; i >= 0; i--) {
      const g = grains[i];
      if (salt[(g.gy | 0) * cols + (g.gx | 0)] <= 0.05) grains.splice(i, 1);
    }
    if (mode === 'tokyo' && modeT > 24) secrets.find('tokyo');
    if (mode === 'labyrinthe' && modeT > 30) secrets.find('labyrinthe');
    if (light && input.down) { light.x = input.x; light.y = input.y; }
  }

  function draw(ctx, t) {
    ctx.fillStyle = '#050403';
    ctx.fillRect(0, 0, W, H);
    // la trace devient couleur : un pouls lent la traverse (le « courant de navette »)
    // échelle logarithmique : les filaments fins restent visibles sans que les tubes saturent
    const pulse = 0.9 + 0.1 * Math.sin(t * 1.8);
    const k = (255 * pulse) / Math.log(1 + 40);
    // et une onde lente qui traverse tout le réseau, comme le cytoplasme qui va et vient dans les tubes : une table par
    // image, lue par chaque case selon sa diagonale
    for (let j = 0; j < 256; j++) wave[j] = k * (0.9 + 0.1 * Math.sin((j / 256) * TAU - t * 1.3));
    const WK = 256 / Math.max(60, (cols + rows) * 0.35);
    const water = mode === 'tokyo';
    for (let i = 0, x = 0, y = 0; i < T.length; i++, x++) {
      if (x === cols) { x = 0; y++; }
      const v = T[i];
      if (maze[i]) {
        if (water) {
          // la baie : une eau sombre où passent des reflets lents
          const sh = Math.sin(x * 0.35 + t * 1.1 + Math.sin(y * 0.22 + t * 0.4) * 2) * 0.5 + 0.5;
          const r = 16 + sh * 10, g = 38 + sh * 18, b = 58 + sh * 26;
          img32[i] = (255 << 24) | (b << 16) | (g << 8) | r;
        } else img32[i] = 0xff2a2a30;
        continue;
      }
      let c = lut[v <= 0 ? 0 : Math.min(255, (Math.log(1 + v) * wave[((x + y) * WK) & 255]) | 0)];
      const sa = salt[i];
      if (sa > 0) {
        const a = Math.min(0.5, (sa / 30) * 0.5);
        const r = (c & 255) * (1 - a) + 214 * a, g = ((c >> 8) & 255) * (1 - a) + 228 * a, b = ((c >> 16) & 255) * (1 - a) + 242 * a;
        c = (255 << 24) | (b << 16) | (g << 8) | r;
      }
      img32[i] = c;
    }
    octx.putImageData(img, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.save();
    roundRect(ctx, dx0, dy0, cols * cs, rows * cs, 18);
    ctx.clip();
    ctx.drawImage(off, dx0, dy0, cols * cs, rows * cs);
    ctx.drawImage(agar, dx0, dy0);
    // les grains de sel : chacun scintille à son heure, et pâlit quand le sel fond
    if (grains.length) {
      ctx.globalCompositeOperation = 'lighter';
      const gs = glow([225, 238, 255], 8, 0.35);
      for (const g of grains) {
        const left = Math.min(1, salt[(g.gy | 0) * cols + (g.gx | 0)] / 30);
        const tw = 0.5 + 0.5 * Math.sin(t * g.sp + g.ph);
        drawGlow(ctx, gs, dx0 + g.gx * cs, dy0 + g.gy * cs, g.s * (1 + tw * tw * tw * 1.4), Math.sqrt(left) * (0.35 + 0.65 * tw * tw * tw * tw));
      }
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
    }
    if (mode === 'tokyo' && bayPoly) {
      ctx.strokeStyle = 'rgba(160,205,235,0.35)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      bayPoly.forEach(([gx, gy], j) => (j ? ctx.lineTo : ctx.moveTo).call(ctx, dx0 + gx * cs, dy0 + gy * cs));
      ctx.closePath();
      ctx.stroke();
    }
    // flocons d'avoine
    for (const fd of foods) {
      const x = dx0 + fd.gx * cs, y = dy0 + fd.gy * cs, r = Math.max(5, fd.r * cs * 1.4);
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.beginPath(); ctx.ellipse(x + r * 0.12, y + r * 0.2, r, r * 0.72, fd.rot, 0, TAU); ctx.fill();
      const og = ctx.createRadialGradient(x - r * 0.3, y - r * 0.3, r * 0.1, x, y, r * 1.05);
      og.addColorStop(0, 'rgba(246,234,200,0.97)'); og.addColorStop(0.7, 'rgba(226,204,156,0.95)'); og.addColorStop(1, 'rgba(176,146,98,0.95)');
      ctx.fillStyle = og;
      ctx.beginPath(); ctx.ellipse(x, y, r, r * 0.72, fd.rot, 0, TAU); ctx.fill();
      ctx.strokeStyle = 'rgba(140,112,70,0.75)';
      ctx.lineWidth = 1;
      ctx.stroke();
      // les fibres du flocon, aplati au rouleau
      ctx.strokeStyle = 'rgba(160,128,80,0.35)';
      ctx.lineWidth = 0.7;
      ctx.beginPath();
      for (let f = -1; f <= 1; f++) {
        const c = Math.cos(fd.rot), sn = Math.sin(fd.rot), o = f * r * 0.28;
        ctx.moveTo(x - c * r * 0.6 - sn * o, y - sn * r * 0.6 + c * o * 0.72);
        ctx.lineTo(x + c * r * 0.6 - sn * o, y + sn * r * 0.6 + c * o * 0.72);
      }
      ctx.stroke();
    }
    if (mode === 'tokyo' && bayPoly) drawNames(ctx);
    if (light) {
      ctx.globalCompositeOperation = 'lighter';
      drawGlow(ctx, glow([255, 250, 230], 64), light.x, light.y, 90, 0.35);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
    }
    ctx.restore();
    // le bord de la boîte, son étiquette, et la carte pliée dans un coin
    ctx.strokeStyle = 'rgba(255,230,170,0.28)';
    ctx.lineWidth = 1.5;
    roundRect(ctx, dx0, dy0, cols * cs, rows * cs, 18);
    ctx.stroke();
    labelFont(ctx, 12.5, 1.2);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillStyle = 'rgba(255,234,184,0.82)';
    ctx.fillText('PHYSARUM POLYCEPHALUM · BOÎTE N° 8', W / 2, dy0 - 10);
    if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
    const mx = dx0 + cols * cs - 34, my = dy0 + rows * cs - 30;
    ctx.fillStyle = 'rgba(230,214,180,0.75)';
    ctx.beginPath(); ctx.moveTo(mx, my); ctx.lineTo(mx + 9, my - 3); ctx.lineTo(mx + 18, my); ctx.lineTo(mx + 27, my - 3); ctx.lineTo(mx + 27, my + 16); ctx.lineTo(mx + 18, my + 19); ctx.lineTo(mx + 9, my + 16); ctx.lineTo(mx, my + 19); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(120,100,70,0.9)';
    ctx.beginPath(); ctx.moveTo(mx + 9, my - 3); ctx.lineTo(mx + 9, my + 16); ctx.moveTo(mx + 18, my); ctx.lineTo(mx + 18, my + 19); ctx.stroke();
  }
  // les noms de la carte, par-dessus tout, cernés de sombre : ils se lisent même sur l'or du réseau
  function drawNames(ctx) {
    labelFont(ctx, 12, 0.6);
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round'; ctx.lineWidth = 3.4; ctx.strokeStyle = 'rgba(10,8,5,0.82)';
    const nom = (s, x, y) => { ctx.strokeText(s, x, y); ctx.fillText(s, x, y); };
    const xs = bayPoly.map(p => p[0]), [bx, by] = bayPoly.reduce((a, [x, y]) => [a[0] + x / bayPoly.length, a[1] + y / bayPoly.length], [0, 0]);
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(190,224,244,0.92)';
    // la baie est étroite sur un téléphone : son nom y tient sur deux lignes
    const wide = (Math.max(...xs) - Math.min(...xs)) * cs > 170, x0 = dx0 + bx * cs, y0 = dy0 + by * cs;
    if (wide) nom('BAIE DE TOKYO', x0, y0); else { nom('BAIE DE', x0 + 3, y0 - 8); nom('TOKYO', x0 + 3, y0 + 7); }
    ctx.fillStyle = 'rgba(255,240,204,0.94)';
    for (const [name, la, lo, align = 'center', dx = 0, dy = 0] of NAMES) {
      const [gx, gy] = geoToGrid(la, lo);
      ctx.textAlign = align;
      nom(name, dx0 + gx * cs + dx, dy0 + gy * cs - Math.max(10, 3 * cs) - 6 + dy);
    }
    if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
  }
  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  // ——— Gestes
  const toGrid = (x, y) => [(x - dx0) / cs, (y - dy0) / cs];
  function tap(p) {
    const t = engine.t;
    if (p.y < dy0 && p.y > dy0 - 34 && Math.abs(p.x - W / 2) < 190) {
      labelTaps = labelTaps.filter(x => t - x < 3);
      labelTaps.push(t);
      audio.note(labelTaps.length * 2, { type: 'glass', vel: 0.1, dur: 2 });
      if (labelTaps.length >= 3) { labelTaps = []; startMaze(); }
      return;
    }
    const mx = dx0 + cols * cs - 34, my = dy0 + rows * cs - 30;
    if (p.x > mx - 12 && p.x < mx + 40 && p.y > my - 14 && p.y < my + 32) { if (mode === 'tokyo') startFree(); else startTokyo(); return; }
    const [gx, gy] = toGrid(p.x, p.y);
    if (gx < 2 || gy < 2 || gx > cols - 2 || gy > rows - 2) return;
    neuf = null;
    const near = foods.findIndex(fd => Math.hypot(fd.gx - gx, fd.gy - gy) < 14 / cs + 3);
    if (near >= 0) { foods.splice(near, 1); audio.note(-2, { type: 'pluck', vel: 0.15, dur: 1 }); return; }
    if (foods.length < 40) foods.push({ gx, gy, r: 2.6, rot: Math.random() * TAU });
    audio.note(Math.floor((1 - gy / rows) * 7) + 2, { type: 'pluck', vel: 0.18, dur: 1.3, pan: (p.x / W) * 2 - 1 });
  }
  function down(p) { stroke = { pts: [[p.x, p.y]], salting: false }; }
  // un trait de sel : le blob le contourne, le temps qu'il fonde. Pinceau rond, fort au cœur, doux au bord.
  function saltAt(gx, gy) {
    const r = 1.9;
    for (let y = Math.max(1, Math.floor(gy - r)); y <= Math.min(rows - 2, Math.ceil(gy + r)); y++)
      for (let x = Math.max(1, Math.floor(gx - r)); x <= Math.min(cols - 2, Math.ceil(gx + r)); x++) {
        const d = Math.hypot(x + 0.5 - gx, y + 0.5 - gy) / r;
        if (d < 1) { const i = y * cols + x; salt[i] = Math.max(salt[i], 30 * (1 - d * d * 0.7)); }
      }
    for (let k = 0; k < 2; k++) {
      const a = Math.random() * TAU, d = Math.sqrt(Math.random()) * r * 0.9;
      const g = { gx: clamp(gx + Math.cos(a) * d, 1, cols - 2), gy: clamp(gy + Math.sin(a) * d, 1, rows - 2), s: 0.8 + Math.random() * 1.8, ph: Math.random() * TAU, sp: 1.5 + Math.random() * 4 };
      grains.push(g);
    }
    if (grains.length > 1400) grains.splice(0, grains.length - 1400);
  }
  function move(p) {
    if (!stroke || p.hover || light) return;
    const last = stroke.pts[stroke.pts.length - 1];
    const d = Math.hypot(p.x - last[0], p.y - last[1]);
    if (d < 3) return;
    stroke.pts.push([p.x, p.y]);
    if (stroke.pts.length > 3) {
      stroke.salting = true;
      const n = Math.max(1, Math.ceil(d / (cs * 0.9)));
      for (let j = 1; j <= n; j++) { const [gx, gy] = toGrid(lerp(last[0], p.x, j / n), lerp(last[1], p.y, j / n)); if (gx > 1 && gy > 1 && gx < cols - 1 && gy < rows - 1) saltAt(gx, gy); }
      if (Math.random() < 0.25) audio.noise({ freq: 7000 + Math.random() * 3000, q: 2, dur: 0.05, vel: 0.022, type: 'bandpass', pan: (p.x / W) * 2 - 1 });
    }
  }
  function up() { stroke = null; light = null; }
  function longpress(p) { light = { x: p.x, y: p.y }; audio.note(9, { type: 'soft', vel: 0.08, dur: 2 }); }

  return { resize, update, draw, tap, down, move, up, longpress, save, reset, words: { tokyo: startTokyo }, destroy() {} };
}
