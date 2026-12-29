// Sève — L'Atelier d'Alchimie : un automate de matière. Sable, eau, feu, graines… et ce qui naît de leurs rencontres.
import { TAU, clamp, glow, drawGlow, makeCanvas, hslToRgb, makeLayer, blit, rng } from '../engine.js';
import { rle, unrle } from '../memory.js';

export const mood = {
  root: 130.81, scale: 'mixolydian', wave: 'triangle', chord: [0, 7, 10], pad: 0.045, cutoff: 900, lfo: 0.04,
  noise: { type: 'bandpass', freq: 1800, q: 0.7, gain: 0.005, gust: 0.9, gustRate: 0.4 },
};

const VIDE = 0, SABLE = 1, EAU = 2, PIERRE = 3, FEU = 4, VAPEUR = 5, PLANTE = 6, GRAINE = 7, LAVE = 8, GLACE = 9, OR = 10, FLEUR = 11;
const BASE = [null, [214, 180, 120], [58, 118, 220], [104, 102, 114], [255, 140, 40], [205, 214, 228], [64, 160, 78], [150, 108, 58], [255, 88, 28], [178, 224, 255], [255, 206, 72], [255, 120, 180]];
const TOOLS = [
  { id: SABLE, name: 'Sable', sym: '▽̶' }, { id: EAU, name: 'Eau', sym: '▽' }, { id: FEU, name: 'Feu', sym: '△' },
  { id: LAVE, name: 'Lave', sym: '◬' }, { id: GLACE, name: 'Glace', sym: '❄' }, { id: GRAINE, name: 'Graine', sym: '•' },
  { id: PIERRE, name: 'Pierre', sym: '■' }, { id: VIDE, name: 'Gomme', sym: '○' },
];

export function create(api) {
  const { audio, secrets, input, engine } = api;
  const q = engine.quality;
  let W = api.W, H = api.H, cs = 4, cols = 0, rows = 0;
  let cell, shade, life, stamp, img, img32, off, octx, bg, wd;
  let tool = SABLE, frameStamp = 1, lastHiss = 0, lastPour = 0, transmuted = 0;
  const glows = [], sparks = [], hot = [], embers = [];

  // ——— La palette d'outils : des boutons posés sur le verre
  const bar = document.createElement('div');
  bar.className = 'alchemy-bar';
  bar.setAttribute('role', 'toolbar');
  bar.setAttribute('aria-label', 'Éléments');
  const style = document.createElement('style');
  style.textContent = `.alchemy-bar{position:absolute;left:50%;bottom:calc(40px + var(--sab));transform:translateX(-50%);display:flex;gap:6px;flex-wrap:wrap;justify-content:center;width:min(960px,calc(100vw - 24px));pointer-events:auto}
.alchemy-bar button{display:flex;align-items:center;gap:8px;height:var(--doigt);padding:0 15px;border-radius:999px;border:1px solid rgba(255,255,255,.14);background:rgba(16,8,6,.62);color:#f3e6d6;font:400 13px/1 var(--mono);letter-spacing:.6px;text-transform:uppercase;cursor:pointer;-webkit-backdrop-filter:blur(10px);backdrop-filter:blur(10px)}
.alchemy-bar button[aria-pressed=true]{border-color:var(--accent);background:rgba(60,22,14,.85)}
.alchemy-bar .dot{width:12px;height:12px;border-radius:50%}
@media(max-width:560px){.alchemy-bar{gap:5px}.alchemy-bar button{gap:6px;padding:0 10px;font-size:var(--etiquette);letter-spacing:0}}`;
  document.head.append(style);
  for (const t of TOOLS) {
    const b = document.createElement('button');
    b.type = 'button';
    const dot = document.createElement('span');
    dot.className = 'dot';
    const c = t.id === VIDE ? [60, 50, 50] : BASE[t.id];
    dot.style.background = `rgb(${c.join(',')})`;
    b.append(dot, t.name);
    b.setAttribute('aria-pressed', String(t.id === tool));
    b.addEventListener('click', () => { tool = t.id; for (const x of bar.children) x.setAttribute('aria-pressed', String(x === b)); audio.note(TOOLS.indexOf(t), { type: 'glass', vel: 0.06, dur: 1 }); });
    bar.append(b);
  }
  document.getElementById('ui').append(bar);

  let F = 0; // rangée du sol : tout se passe au-dessus de la barre d'éléments
  // « neuf » : l'atelier du premier jour, ou la table rase, tant qu'on n'y a rien versé ; solve : il recommence (plus bas)
  let neuf = null, solve = null;
  function resize(w, h) {
    W = w; H = h;
    cs = clamp(Math.round(Math.sqrt((W * H) / (52000 * q))), 3, 7);
    const nc = Math.ceil(W / cs), nr = Math.ceil(H / cs), nF = nr - Math.ceil((bar.offsetHeight + 52) / cs);
    // la même grille (seule la finesse de l'image a changé) : la matière ne bouge pas
    if (!cell || nc !== cols || nr !== rows || nF !== F) {
      const old = cell ? { cell: solve ? solve.to : cell, cols, rows, F } : null;
      cols = nc; rows = nr; F = nF; solve = null;
      cell = new Uint8Array(cols * rows); shade = new Uint8Array(cols * rows); life = new Uint8Array(cols * rows); stamp = new Uint8Array(cols * rows);
      for (let i = 0; i < shade.length; i++) shade[i] = (Math.random() * 255) | 0;
      if (old) { stow(old); unstow(); } else { buildScene(); neuf = 'scene'; }
      off = makeCanvas(cols, rows); octx = off.getContext('2d');
      img = octx.createImageData(cols, rows); img32 = new Uint32Array(img.data.buffer); wd = new Uint8Array(cols);
    }
    bg = makeLayer(engine);
    const g = bg.getContext('2d');
    const grd = g.createLinearGradient(0, 0, 0, H);
    grd.addColorStop(0, '#140b08'); grd.addColorStop(1, '#050303');
    g.fillStyle = grd; g.fillRect(0, 0, W, H);
    // un mur de briques, à peine sorti de la pénombre : chaque brique sa teinte, un fil de lumière sur son arête haute
    const R = rng(7), bh = clamp(Math.round(H / 34), 14, 30), bw = Math.round(bh * 2.3);
    for (let y = 0, r = 0; y < H; y += bh, r++) for (let x = -((r % 2) * bw) / 2; x < W; x += bw) {
      const k = R(), dark = 1 - (y / H) * 0.5;
      g.fillStyle = `rgba(${(92 + k * 46) | 0},${(52 + k * 22) | 0},${(38 + k * 14) | 0},${((0.045 + k * 0.04) * dark).toFixed(3)})`;
      g.fillRect(x + 1.5, y + 1.5, bw - 3, bh - 3);
      g.fillStyle = `rgba(255,214,170,${(0.025 * dark).toFixed(3)})`;
      g.fillRect(x + 1.5, y + 1.5, bw - 3, 1);
    }
    // la lueur du four, au ras du sol, et l'ombre qui gagne les coins
    const fur = g.createRadialGradient(W * 0.5, H * 1.05, 0, W * 0.5, H * 1.05, Math.max(W, H) * 0.75);
    fur.addColorStop(0, 'rgba(255,120,50,0.1)'); fur.addColorStop(1, 'rgba(255,120,50,0)');
    g.fillStyle = fur; g.fillRect(0, 0, W, H);
    const vig = g.createRadialGradient(W / 2, H * 0.45, Math.min(W, H) * 0.3, W / 2, H * 0.45, Math.hypot(W, H) * 0.62);
    vig.addColorStop(0, 'rgba(0,0,0,0)'); vig.addColorStop(1, 'rgba(0,0,0,0.55)');
    g.fillStyle = vig; g.fillRect(0, 0, W, H);
    // les quatre symboles des éléments, gravés dans le mur
    g.strokeStyle = 'rgba(255,206,150,0.07)'; g.lineWidth = 2;
    const r = Math.min(W, H) * 0.12;
    [[0.2, 0.3, 1, false], [0.8, 0.3, -1, false], [0.35, 0.62, 1, true], [0.65, 0.62, -1, true]].forEach(([x, y, up, bar2]) => {
      const cx = x * W, cy = y * H;
      g.beginPath(); g.moveTo(cx, cy - r * up); g.lineTo(cx + r * 0.87, cy + r * 0.5 * up); g.lineTo(cx - r * 0.87, cy + r * 0.5 * up); g.closePath(); g.stroke();
      if (bar2) { g.beginPath(); g.moveTo(cx - r * 0.5, cy); g.lineTo(cx + r * 0.5, cy); g.stroke(); }
    });
    g.beginPath(); g.arc(W / 2, H * 0.45, Math.min(W, H) * 0.34, 0, TAU); g.stroke();
  }

  // L'écran n'est qu'une fenêtre sur l'établi. Ce qu'elle ne montre plus (un téléphone qu'on tourne) attend de côté et
  // revient avec elle : tout se repère depuis le milieu du sol, et le socle reste entier.
  const BW = 1024, BH = 512, BF = 440;
  let bench = null;
  function stow(o) {
    if (!bench) bench = new Uint8Array(BW * BH);
    const dx = (BW >> 1) - (o.cols >> 1), dy = BF - o.F;
    for (let y = Math.max(0, -dy); y < Math.min(o.rows, BH - dy); y++) for (let x = Math.max(0, -dx); x < Math.min(o.cols, BW - dx); x++) bench[(y + dy) * BW + x + dx] = o.cell[y * o.cols + x];
  }
  function unstow() {
    const dx = (BW >> 1) - (cols >> 1), dy = BF - F;
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) cell[y * cols + x] = y + dy >= 0 && y + dy < BH && x + dx >= 0 && x + dx < BW ? bench[(y + dy) * BW + x + dx] : VIDE;
    cell.fill(PIERRE, Math.max(0, F - 3) * cols);
  }
  // Un atelier déjà installé : des étagères de pierre, un tas de sable, un bassin, de la glace, une poche de lave, des graines
  function buildScene(into = cell, bare = false) {
    const put = (x0, y0, x1, y1, id) => {
      for (let y = Math.max(0, y0 | 0); y < Math.min(rows, y1 | 0); y++) for (let x = Math.max(0, x0 | 0); x < Math.min(cols, x1 | 0); x++) into[y * cols + x] = id;
    };
    const C = cols, R = F;
    put(0, R - 3, C, rows, PIERRE);
    if (bare) return;
    put(C * 0.08, R * 0.55, C * 0.38, R * 0.55 + 2, PIERRE);
    put(C * 0.6, R * 0.45, C * 0.92, R * 0.45 + 2, PIERRE);
    put(C * 0.6, R * 0.45 - 8, C * 0.6 + 2, R * 0.45, PIERRE);
    put(C * 0.92 - 2, R * 0.45 - 8, C * 0.92, R * 0.45, PIERRE);
    put(C * 0.6 + 2, R * 0.45 - 6, C * 0.92 - 2, R * 0.45, EAU);
    for (let x = C * 0.12; x < C * 0.34; x++) { const h = 10 * Math.sin(((x - C * 0.12) / (C * 0.22)) * Math.PI); put(x, R * 0.55 - h, x + 1, R * 0.55, SABLE); }
    put(C * 0.78, R * 0.18, C * 0.86, R * 0.18 + 6, GLACE);
    put(C * 0.04, R - 9, C * 0.16, R - 3, LAVE);
    put(C * 0.03, R - 11, C * 0.17, R - 9, PIERRE);
    for (let k = 0; k < 6; k++) put(C * (0.45 + k * 0.03), R - 4, C * (0.45 + k * 0.03) + 1, R - 3, GRAINE);
    put(C * 0.42, R - 6, C * 0.66, R - 3, SABLE);
  }
  resize(W, H);
  // l'atelier se souvient de ce que tu y as versé : la grille revient, recalée sur le sol si l'écran a changé
  {
    const saved = api.memory?.get('alchimie');
    if (saved && saved.runs && saved.cols > 0 && saved.rows > 0) {
      stow({ cell: unrle(saved.runs, new Uint8Array(saved.cols * saved.rows)), cols: saved.cols, rows: saved.rows, F: saved.F });
      unstow();
      neuf = null;
    }
  }
  function save() {
    const now = { cell: solve ? solve.to : cell, cols, rows, F };
    if (bench) stow(now);
    api.memory?.set('alchimie', bench ? { cols: BW, rows: BH, F: BF, runs: rle(bench) } : { cols, rows, F, runs: rle(now.cell) });
  }

  // ——— Recommencer : solve et coagula, la devise des alchimistes. Toute la matière se dissout en vapeur, puis l'atelier
  // du premier jour se condense, grain après grain. S'il est déjà neuf : la table rase.
  function reset() {
    if (solve) return null;
    const kept = [cell, life, shade].map(a => a.slice()), was = { neuf, bench }, bare = neuf === 'scene';
    const to = new Uint8Array(cols * rows);
    buildScene(to, bare);
    solve = { t: 0, to };
    bench = null;
    neuf = bare ? 'rase' : 'scene';
    audio.noise({ freq: 5200, q: 0.6, dur: 1.4, vel: 0.07, type: 'highpass', sweep: 0.4 });
    [0, 4, 7].forEach((d, k) => audio.note(d, { type: 'glass', vel: 0.06, dur: 2.6, at: 0.75 + k * 0.16, send: 0.6 }));
    return {
      title: bare ? 'Table rase' : "L'atelier du premier jour",
      more: bare ? '' : 'Encore une fois : table rase.',
      undo() { solve = null; ({ neuf, bench } = was); cell.set(kept[0]); life.set(kept[1]); shade.set(kept[2]); },
    };
  }
  function stepSolve(dt) {
    // chaque grain a son heure (sa nuance au hasard sert d'horloge)
    solve.t += dt;
    const a = clamp(solve.t / 0.8, 0, 1) * 256, b = clamp((solve.t - 0.75) / 0.85, 0, 1) * 256;
    for (let i = 0, end = (F - 3) * cols; i < end; i++) {
      if (shade[i] < b) { cell[i] = solve.to[i]; life[i] = 0; }
      else if (shade[i] < a && cell[i] !== VIDE && cell[i] !== VAPEUR) set(i, VAPEUR, 40 + (shade[i] >> 2));
    }
    if (b >= 256) solve = null;
  }

  const at = (x, y) => (x < 0 || y < 0 || x >= cols || y >= rows ? PIERRE : cell[y * cols + x]);
  const isLiquid = id => id === EAU || id === LAVE;
  const isEmptyish = id => id === VIDE || id === VAPEUR;

  function swap(i, j) {
    const c = cell[i]; cell[i] = cell[j]; cell[j] = c;
    const l = life[i]; life[i] = life[j]; life[j] = l;
    const s = shade[i]; shade[i] = shade[j]; shade[j] = s;
    stamp[j] = frameStamp;
  }
  function set(i, id, l = 0) { cell[i] = id; life[i] = l; stamp[i] = frameStamp; }

  // Une génération de l'automate : on balaie de bas en haut, dans un sens puis dans l'autre
  function stepWorld() {
    frameStamp = frameStamp === 255 ? 1 : frameStamp + 1;
    const flip = frameStamp & 1;
    for (let y = rows - 1; y >= 0; y--) {
      for (let k = 0; k < cols; k++) {
        const x = flip ? k : cols - 1 - k;
        const i = y * cols + x;
        const id = cell[i];
        if (id === VIDE || id === PIERRE || stamp[i] === frameStamp || (solve && id !== VAPEUR)) continue;
        const below = y + 1 < rows ? i + cols : -1;
        const dir = Math.random() < 0.5 ? -1 : 1;
        switch (id) {
          case SABLE: case GRAINE: case OR: {
            if (id === GRAINE && (at(x, y + 1) === EAU || at(x - 1, y) === EAU || at(x + 1, y) === EAU || at(x, y - 1) === EAU)) {
              // la graine boit : elle devient pousse
              for (const j of [i + cols, i - 1, i + 1, i - cols]) if (j >= 0 && j < cell.length && cell[j] === EAU) { cell[j] = VIDE; break; }
              set(i, PLANTE, 46);
              audio.note(5 + ((Math.random() * 5) | 0), { type: 'pluck', vel: 0.1, dur: 1.2 });
              break;
            }
            if (below < 0) break;
            const b = cell[below];
            if (isEmptyish(b) || isLiquid(b)) { swap(i, below); break; }
            const d1 = at(x + dir, y + 1), d2 = at(x - dir, y + 1);
            if (isEmptyish(d1) || isLiquid(d1)) swap(i, below + dir);
            else if (isEmptyish(d2) || isLiquid(d2)) swap(i, below - dir);
            break;
          }
          case EAU: {
            if (at(x, y - 1) === FEU || at(x, y + 1) === FEU || at(x - 1, y) === FEU || at(x + 1, y) === FEU) { set(i, VAPEUR, 60 + ((Math.random() * 80) | 0)); hiss(); break; }
            if (below >= 0 && isEmptyish(cell[below])) { swap(i, below); break; }
            if (below >= 0 && isEmptyish(at(x + dir, y + 1))) { swap(i, below + dir); break; }
            if (isEmptyish(at(x + dir, y))) { swap(i, i + dir); break; }
            if (isEmptyish(at(x - dir, y))) swap(i, i - dir);
            if (Math.random() < 0.0015 && (at(x - 1, y) === GLACE || at(x + 1, y) === GLACE || at(x, y - 1) === GLACE)) set(i, GLACE);
            break;
          }
          case LAVE: {
            for (const [nx, ny] of [[x, y + 1], [x - 1, y], [x + 1, y], [x, y - 1]]) {
              const n = at(nx, ny), j = ny * cols + nx;
              if (n === EAU) { set(j, VAPEUR, 90); set(i, PIERRE); hiss(); break; }
              if (n === GLACE) { set(j, EAU); if (Math.random() < 0.3) set(i, PIERRE); break; }
              if ((n === PLANTE || n === GRAINE || n === FLEUR) && Math.random() < 0.2) set(j, FEU, 30 + ((Math.random() * 40) | 0));
              if (n === VIDE && ny < y && Math.random() < 0.004) set(j, FEU, 20);
            }
            if (cell[i] !== LAVE || Math.random() < 0.5) break; // la lave est lente
            if (below >= 0 && isEmptyish(cell[below])) { swap(i, below); break; }
            if (Math.random() < 0.3 && isEmptyish(at(x + dir, y))) swap(i, i + dir);
            break;
          }
          case FEU: {
            if (life[i] <= 1) { set(i, Math.random() < 0.35 ? VAPEUR : VIDE, 40); break; }
            life[i]--;
            for (const [nx, ny] of [[x, y - 1], [x - 1, y], [x + 1, y], [x, y + 1]]) {
              const n = at(nx, ny), j = ny * cols + nx;
              if ((n === PLANTE || n === GRAINE || n === FLEUR) && Math.random() < 0.08) set(j, FEU, 40 + ((Math.random() * 40) | 0));
              if (n === GLACE && Math.random() < 0.1) set(j, EAU);
            }
            const up = y > 0 ? i - cols : -1;
            if (up >= 0 && Math.random() < 0.55) {
              const tgt = Math.random() < 0.5 ? up : up + dir;
              if (tgt >= 0 && tgt < cell.length && cell[tgt] === VIDE) swap(i, tgt);
            }
            break;
          }
          case VAPEUR: {
            if (life[i] <= 1 || (y < rows * 0.1 && Math.random() < 0.02)) { set(i, !solve && Math.random() < 0.4 ? EAU : VIDE); break; } // la pluie
            life[i]--;
            const up = y > 0 ? i - cols : -1;
            if (up >= 0 && Math.random() < 0.7) {
              const tgt = up + (Math.random() < 0.4 ? dir : 0);
              if (tgt >= 0 && cell[tgt] === VIDE) swap(i, tgt);
            } else if (isEmptyish(at(x + dir, y)) && at(x + dir, y) === VIDE) swap(i, i + dir);
            break;
          }
          case PLANTE: {
            // les pousses boivent l'eau voisine et grimpent en se ramifiant
            if (life[i] < 30) for (const j of [i - 1, i + 1, i + cols]) if (j >= 0 && j < cell.length && cell[j] === EAU) { cell[j] = VIDE; life[i] = Math.min(250, life[i] + 12); break; }
            if (life[i] > 1 && Math.random() < 0.09) {
              const opts = [[0, -1], [-1, -1], [1, -1], [0, -1]];
              const [ox, oy] = opts[(Math.random() * opts.length) | 0];
              if (at(x + ox, y + oy) === VIDE && at(x + ox, y + oy - 1) !== PLANTE) {
                const j = (y + oy) * cols + x + ox;
                set(j, PLANTE, life[i] - 1);
                if (Math.random() < 0.08) life[i] = Math.max(0, life[i] - 10); else life[i] = 0;
                if (Math.random() < 0.015) audio.note(6 + ((Math.random() * 6) | 0), { type: 'pluck', vel: 0.05, dur: 1 });
              }
            } else if (life[i] === 1 && at(x, y - 1) === VIDE) {
              // au bout de sa force, la pousse fleurit
              set(i - cols, FLEUR, 0);
              shade[i - cols] = (Math.random() * 255) | 0;
              life[i] = 0;
              audio.note(9, { type: 'bell', vel: 0.08, dur: 2 });
              secrets.find('fleur');
            }
            break;
          }
          case GLACE: {
            if (at(x, y + 1) === FEU || at(x, y - 1) === FEU || at(x - 1, y) === FEU || at(x + 1, y) === FEU) set(i, EAU);
            break;
          }
          default: break;
        }
      }
    }
  }
  function hiss() {
    if (engine.t - lastHiss < 0.12) return;
    lastHiss = engine.t;
    audio.noise({ freq: 5200, q: 0.8, dur: 0.35, vel: 0.05, type: 'highpass' });
  }

  // La pierre philosophale : terre, eau, feu et air réunis au même endroit
  function seekStone() {
    if (!hot.length) return;
    for (let k = 0; k < 60; k++) {
      const i = hot[(Math.random() * hot.length) | 0];
      if (cell[i] !== FEU && cell[i] !== LAVE) continue;
      const x = i % cols, y = (i / cols) | 0;
      let water = false, air = false, earth = false;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
        const n = at(x + dx, y + dy);
        if (n === EAU) water = true;
        else if (n === VAPEUR) air = true;
        else if (n === SABLE || (n === PIERRE && y + dy < F - 3)) earth = true;
      }
      if (water && air && earth) {
        for (let dy = -7; dy <= 7; dy++) for (let dx = -7; dx <= 7; dx++) {
          const xx = x + dx, yy = y + dy;
          if (xx < 0 || yy < 0 || xx >= cols || yy >= rows || dx * dx + dy * dy > 49) continue;
          const j = yy * cols + xx;
          if (cell[j] === SABLE || (cell[j] === PIERRE && yy < F - 3)) set(j, OR);
        }
        for (let s = 0; s < 24; s++) { const a = Math.random() * TAU; sparks.push({ x: x * cs, y: y * cs, vx: Math.cos(a) * 120, vy: Math.sin(a) * 120, age: 0 }); }
        if (engine.t - transmuted > 3) { transmuted = engine.t; audio.chime(); }
        secrets.find('or');
        return;
      }
    }
  }

  function pour(px, py) {
    if (solve) return;
    neuf = null;
    const gx = (px / cs) | 0, gy = (py / cs) | 0;
    const r = tool === PIERRE || tool === VIDE ? 3 : tool === GRAINE ? 1 : 2.5;
    for (let dy = -Math.ceil(r); dy <= Math.ceil(r); dy++) for (let dx = -Math.ceil(r); dx <= Math.ceil(r); dx++) {
      if (dx * dx + dy * dy > r * r) continue;
      const x = gx + dx, y = gy + dy;
      if (x < 0 || y < 0 || x >= cols || y >= F - 3) continue;
      const i = y * cols + x;
      if (tool === VIDE) { cell[i] = VIDE; continue; }
      if (tool !== PIERRE && Math.random() > (tool === GRAINE ? 0.25 : 0.55)) continue;
      if (cell[i] !== VIDE && tool !== PIERRE) continue;
      cell[i] = tool;
      life[i] = tool === FEU ? 40 + ((Math.random() * 50) | 0) : tool === VAPEUR ? 80 : 0;
      shade[i] = (Math.random() * 255) | 0;
    }
    if (engine.t - lastPour > 0.07) {
      lastPour = engine.t;
      const f = { [SABLE]: [3200, 'bandpass'], [EAU]: [700, 'lowpass'], [FEU]: [2400, 'highpass'], [LAVE]: [300, 'lowpass'], [GLACE]: [6000, 'highpass'], [GRAINE]: [1800, 'bandpass'], [PIERRE]: [500, 'bandpass'], [VIDE]: [1200, 'bandpass'] }[tool];
      audio.noise({ freq: f[0], q: 1.2, dur: 0.09, vel: 0.035, type: f[1], pan: (px / W) * 2 - 1 });
    }
  }

  function update(dt, t) {
    if (solve) stepSolve(dt);
    if (engine.tick) {
      if (input.down && input.pointers.size) for (const p of input.pointers.values()) pour(p.x, p.y);
      stepWorld();
      if (q > 0.75) stepWorld();
    }
    if (engine.frame % 8 === 0 && !solve) seekStone();
    for (let i = sparks.length - 1; i >= 0; i--) { const s = sparks[i]; s.age += dt; s.x += s.vx * dt; s.y += s.vy * dt; s.vx *= 0.94; s.vy *= 0.94; if (s.age > 1.2) sparks.splice(i, 1); }
    // des braises s'échappent du feu et de la lave, montent en dansant et s'éteignent
    if (hot.length && embers.length < 46 && Math.random() < dt * Math.min(9, 1 + hot.length * 0.04)) {
      const i = hot[(Math.random() * hot.length) | 0], x = i % cols, y = (i / cols) | 0;
      if (y > 0 && cell[i - cols] === VIDE) embers.push({ x: (x + 0.5) * cs, y: y * cs, vx: (Math.random() - 0.5) * 16, vy: -(18 + Math.random() * 30), age: 0, life: 1 + Math.random() * 1.6, ph: Math.random() * TAU });
    }
    for (let i = embers.length - 1; i >= 0; i--) {
      const e = embers[i];
      e.age += dt; e.vx += Math.sin(t * 3 + e.ph) * 30 * dt; e.vx *= 0.97; e.vy *= 0.985;
      e.x += e.vx * dt; e.y += e.vy * dt;
      if (e.age > e.life) embers.splice(i, 1);
    }
  }

  function draw(ctx, t) {
    blit(ctx, bg);
    glows.length = 0;
    hot.length = 0;
    const fl = (Math.sin(t * 9) + 1) * 0.5;
    const floorStart = (F - 1) * cols;
    // la matière prend du relief : on regarde ses voisines. Le sable s'éclaire sur ses crêtes, la pierre se biseaute,
    // l'eau fonce avec la profondeur et miroite en surface, la lave se couvre d'une croûte qui se fend, la glace brille
    const open = n => n === VIDE || n === VAPEUR || n === FEU;
    wd.fill(0);
    for (let y = 0, i = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++, i++) {
        const id = cell[i];
        if (id !== EAU) wd[x] = 0;
        if (id === VIDE) { img32[i] = 0; continue; }
        if (id === FEU || id === LAVE) hot.push(i);
        let v = (0.86 + (shade[i] / 255) * 0.28) * (i >= floorStart ? 0.38 : 1); // le socle, sous la barre, reste dans l'ombre
        const up = y > 0 ? cell[i - cols] : VIDE, dn = y + 1 < rows ? cell[i + cols] : PIERRE;
        let c = BASE[id], a = 255;
        if (id === FEU) { const k = Math.random(); c = [255, 120 + k * 120, 30 + k * 60]; if ((i & 7) === 0) glows.push(i); }
        else if (id === LAVE) {
          // dessous, le cœur qui bouillonne ; en surface, une croûte sombre que des fentes rouges traversent
          const boil = Math.sin(t * 2.3 + x * 0.7 + y * 0.45 + shade[i] * 0.05) * 0.5 + 0.5;
          if (up !== LAVE) c = (shade[i] & 7) === 0 ? [255, 120 + fl * 60, 30] : [118 + boil * 40, 34 + boil * 16, 14];
          else c = [255, 92 + boil * 90 + fl * 26 * (shade[i] / 255), 22 + boil * 30];
          if ((i & 15) === 0) glows.push(i);
        }
        else if (id === VAPEUR) a = 70 + (life[i] & 63);
        else if (id === EAU) {
          // plus d'eau au-dessus, plus sombre et plus dense ; la surface accroche la lumière et frissonne
          const d = (wd[x] = Math.min(255, wd[x] + 1));
          const k = Math.min(1, d / 16), sh = Math.sin(t * 2 + x * 0.3) * 10;
          c = [62 - k * 40, 126 + sh - k * 62, 226 - k * 70]; a = 205 + k * 45;
          if (d === 1 && open(up)) { const gl = 0.5 + 0.5 * Math.sin(t * 3.1 + x * 0.9); c = [150 + gl * 70, 205 + gl * 40, 255]; a = 240; }
        }
        else if (id === FLEUR) c = hslToRgb((shade[i] / 255) * 360, 85, 70);
        else if (id === OR) { const s2 = Math.sin(t * 4 + shade[i]) > 0.95 ? 1.3 : 1; c = [255 * s2, 206 * s2, 72]; if (open(up)) v *= 1.12; }
        else if (id === PIERRE) {
          if (open(up) || up === EAU) v *= 1.3; else if (open(dn)) v *= 0.62;
          if (x > 0 && open(cell[i - 1])) v *= 1.1; else if (x + 1 < cols && open(cell[i + 1])) v *= 0.86;
        }
        else if (id === SABLE || id === GRAINE) { if (open(up)) v *= 1.16; else if (up !== EAU) v *= 0.94; }
        else if (id === GLACE) { if (open(up)) c = [236, 248, 255]; else v *= 0.9 + ((shade[i] >> 5) & 1) * 0.14; }
        else if (id === PLANTE) { if (open(up)) c = [124, 210, 110]; }
        img32[i] = (a << 24) | (Math.min(255, c[2] * v) << 16) | (Math.min(255, c[1] * v) << 8) | Math.min(255, c[0] * v);
      }
    }
    octx.putImageData(img, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(off, 0, 0, cols * cs, rows * cs);
    ctx.imageSmoothingEnabled = true;
    ctx.globalCompositeOperation = 'lighter';
    const fs = glow([255, 140, 50], 32);
    for (const i of glows) drawGlow(ctx, fs, (i % cols) * cs, ((i / cols) | 0) * cs, cs * 6, 0.18);
    const gs = glow([255, 220, 120], 16);
    for (const s of sparks) drawGlow(ctx, gs, s.x, s.y, 6, 1 - s.age / 1.2);
    const es = glow([255, 150, 60], 8);
    for (const e of embers) { const k = 1 - e.age / e.life; drawGlow(ctx, es, e.x, e.y, 2.2 + k * 1.6, k * (0.6 + 0.4 * Math.sin(t * 17 + e.ph))); }
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
  }

  // clavier : 1 à 8 pour choisir l'élément
  function key(e) {
    const n = parseInt(e.key, 10);
    if (n >= 1 && n <= TOOLS.length) bar.children[n - 1].click();
  }

  return {
    resize, update, draw, key, save, reset,
    destroy() { bar.remove(); style.remove(); },
  };
}
