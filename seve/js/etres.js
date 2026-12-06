// Sève — les êtres de passage. De temps en temps, quelque chose de vivant traverse un tableau, au fond :
// une murmuration au-dessus de l'arbre, une raie manta et un banc de poissons dans le bleu du récif, des libellules
// sur l'étang, des rennes sur le lac gelé, une carpe sous l'encre, un escargot dans la serre, un tardigrade sous le
// microscope. Tout est calculé, rien n'est dessiné à l'avance. Chacun passe rarement, ne gêne personne, et repart.
import { TAU, clamp, lerp, angleDiff, rng } from './engine.js';

// pour les essais : globalThis.__seveEtres = true les fait venir tout de suite
const hurry = () => globalThis.__seveEtres === true;
function sched(first, every) {
  let wait = hurry() ? 1 : first[0] + Math.random() * (first[1] - first[0]);
  return dt => {
    wait -= dt;
    if (wait > 0) return false;
    wait = hurry() ? 3 : every[0] + Math.random() * (every[1] - every[0]);
    return true;
  };
}
const rnd = (a, b) => a + Math.random() * (b - a);

// ═════════════ Une murmuration d'étourneaux. Vue de loin, c'est une nappe en trois dimensions qui se plie, s'étire et
// tourne : de face elle s'étale, presque transparente ; de profil elle se resserre en un trait noir. Chaque oiseau vise
// sa place dans la nappe, avec son propre temps de réaction : quand elle vire, les plus lents traînent en écharpe.
// Et quand un faucon plonge au travers, le nuage s'ouvre, puis se referme.
export function murmuration(coarse) {
  const N = coarse ? 170 : 320;
  const B = Array.from({ length: N }, () => {
    const th = Math.random() * TAU, r = Math.pow(Math.random(), 0.72);
    return { u: r * Math.cos(th), v: r * Math.sin(th) * 0.55, w: (Math.random() * 2 - 1) * 0.11 * (1 - r * 0.5), k: rnd(2.1, 3.9), x: 0, y: 0, vx: 0, vy: 0, d: 0, ph: Math.random() * TAU, sz: rnd(0.8, 1.2) };
  });
  const tick = sched([14, 30], [60, 110]);
  let on = false, age = 0, dur = 32, side = 1, P = [0, 0, 0, 0, 0, 0], hawk = null, hawkT = 0, gx = 0, gy = 0, hx = 1, hy = 0;
  const guide = (e, a) => {
    const k = clamp(a / dur, 0, 1.25), m = 2 * k - 1, span = e.bottom - e.top;
    // elle arrive vite, flâne longtemps au milieu du ciel, et repart vite
    const x = e.W * (0.5 + side * (0.42 * m * m * m + 0.36 * m)) + Math.sin(a * 0.37 + P[0]) * e.W * 0.12;
    const y = e.top + span * (0.48 + 0.26 * Math.sin(a * 0.29 + P[1]) + 0.1 * Math.sin(a * 0.71 + P[2]));
    return [x, y];
  };
  function target(b, a, R, out) {
    // la nappe se déforme : elle s'étire, se courbe en banane, se vrille, et une vague la parcourt
    const st = 1 + 0.28 * Math.sin(a * 0.27 + P[3]), bend = 0.42 * Math.sin(a * 0.21 + P[4]), tw = 0.7 * Math.sin(a * 0.17 + P[5]);
    const x1 = b.u * st, y1 = b.v / Math.pow(st, 0.35) + bend * x1 * x1 - bend * 0.3, z1 = b.w + 0.17 * Math.sin(2.7 * x1 - a * 1.5 + P[0]) + tw * x1 * y1;
    // puis elle tourne : de face, de biais, de profil
    const pitch = 0.95 + 0.72 * Math.sin(a * 0.31 + P[1]), roll = 0.45 * Math.sin(a * 0.19 + P[2]), yaw = Math.atan2(hy, hx) * 0.35 + 0.35 * Math.sin(a * 0.23 + P[3]);
    const cp = Math.cos(pitch), sp = Math.sin(pitch), cr = Math.cos(roll), sr = Math.sin(roll), cy = Math.cos(yaw), sy = Math.sin(yaw);
    const y2 = y1 * cp - z1 * sp, z2 = y1 * sp + z1 * cp;
    const x3 = x1 * cr + z2 * sr, z3 = -x1 * sr + z2 * cr;
    out[0] = gx + (x3 * cy - y2 * sy) * R; out[1] = gy + (x3 * sy + y2 * cy) * R * 0.9; out[2] = z3;
  }
  const T = [0, 0, 0];
  function start(e) {
    on = true; age = 0; dur = rnd(30, 40); side = Math.random() < 0.5 ? 1 : -1; hawk = null; hawkT = rnd(8, 14);
    for (let i = 0; i < 6; i++) P[i] = Math.random() * TAU;
    [gx, gy] = guide(e, 0); hx = side; hy = 0;
    const R = Math.min(e.W, e.H) * 0.28;
    for (const b of B) {
      target(b, 0, R, T);
      // ils arrivent en coulée, du bord du ciel
      b.x = T[0] - side * rnd(0, 0.35) * e.W; b.y = T[1] + rnd(-0.05, 0.05) * e.H; b.vx = side * rnd(60, 120); b.vy = 0;
    }
  }
  return {
    get on() { return on; },
    update(dt, t, e) {
      if (!on) { if (e.can && tick(dt)) start(e); return; }
      age += dt;
      const [nx, ny] = guide(e, age), R = Math.min(e.W, e.H) * 0.28;
      if (dt > 0) { const vx = (nx - gx) / dt, vy = (ny - gy) / dt, l = Math.hypot(vx, vy); if (l > 1) { hx += (vx / l - hx) * Math.min(1, dt * 0.8); hy += (vy / l - hy) * Math.min(1, dt * 0.8); } }
      gx = nx; gy = ny;
      // le faucon : une ou deux fois par passage, il plonge au travers
      hawkT -= dt;
      if (!hawk && hawkT < 0 && age < dur * 0.85) {
        const a = rnd(0.5, 1.2) * (Math.random() < 0.5 ? 1 : -1) + Math.PI / 2, L = R * 3.2, sc = clamp(Math.min(e.W, e.H) / 800, 0.6, 1.3);
        hawk = { x: gx - Math.cos(a) * L, y: gy - Math.sin(a) * L, vx: Math.cos(a) * 330 * sc, vy: Math.sin(a) * 330 * sc, age: 0 };
        hawkT = rnd(9, 16);
      }
      if (hawk) { hawk.age += dt; hawk.x += hawk.vx * dt; hawk.y += hawk.vy * dt; if (hawk.age > 3.2) hawk = null; }
      const HR = R * 0.55, z = 0.8;
      let alive = false;
      for (const b of B) {
        target(b, age - (4.6 - b.k) * 0.12, R, T);
        b.d = T[2];
        const k = b.k;
        b.vx += ((T[0] - b.x) * k * k - b.vx * 2 * z * k) * dt;
        b.vy += ((T[1] - b.y) * k * k - b.vy * 2 * z * k) * dt;
        if (hawk) {
          const dx = b.x - hawk.x, dy = b.y - hawk.y, d = Math.hypot(dx, dy) || 1;
          if (d < HR) { const f = (1 - d / HR) ** 2 * 5200 * dt; b.vx += (dx / d) * f; b.vy += (dy / d) * f; }
        }
        b.x += b.vx * dt; b.y += b.vy * dt;
        if (b.x > -20 && b.x < e.W + 20) alive = true;
      }
      if ((age > dur && !alive) || age > dur + 14) on = false;
    },
    draw(ctx, t, e) {
      if (!on) return;
      const sc = clamp(Math.min(e.W, e.H) / 800, 0.6, 1.3);
      ctx.strokeStyle = e.color;
      ctx.lineWidth = 1.15 * sc;
      ctx.lineCap = 'round';
      ctx.beginPath();
      for (const b of B) {
        if (b.x < -8 || b.x > e.W + 8 || b.y < -8 || b.y > e.H + 8) continue;
        // un petit chevron qui bat des ailes, orienté selon son vol ; plus grand quand il est plus près de nous
        const sp = Math.hypot(b.vx, b.vy), c = sp > 5 ? b.vx / sp : hx, s = sp > 5 ? b.vy / sp : hy;
        const f = Math.sin(t * 16 + b.ph), w = 2.3 * b.sz * sc * (1 + 0.35 * b.d), h = w * (0.15 + 0.55 * f);
        const bx = -c * h, by = -s * h;
        ctx.moveTo(b.x - s * w + bx, b.y + c * w + by); ctx.lineTo(b.x + c * w * 0.3, b.y + s * w * 0.3); ctx.lineTo(b.x + s * w + bx, b.y - c * w + by);
      }
      if (hawk) {
        const a = Math.atan2(hawk.vy, hawk.vx), c = Math.cos(a), s = Math.sin(a), w = 8 * sc;
        ctx.moveTo(hawk.x - c * w * 0.7 - s * w, hawk.y - s * w * 0.7 + c * w);
        ctx.lineTo(hawk.x + c * w * 0.5, hawk.y + s * w * 0.5);
        ctx.lineTo(hawk.x - c * w * 0.7 + s * w, hawk.y - s * w * 0.7 - c * w);
      }
      ctx.stroke();
      ctx.lineCap = 'butt';
    },
  };
}

// ═════════════ Une raie manta, très loin dans le bleu : on la voit d'en dessous, contre la lumière
export function raie() {
  const tick = sched([15, 35], [60, 110]);
  let m = null;
  return {
    update(dt, t, e) {
      if (!m) {
        if (tick(dt)) {
          const dir = Math.random() < 0.5 ? 1 : -1, s = Math.min(e.W, e.H) * rnd(0.12, 0.16);
          m = { dir, s, x: dir > 0 ? -s * 2.5 : e.W + s * 2.5, y: e.H * rnd(0.15, 0.34), ph: Math.random() * TAU, v: s * rnd(0.3, 0.38) };
        }
        return;
      }
      m.ph += dt * 1.2;
      m.x += m.dir * m.v * dt * (0.8 + 0.4 * Math.max(0, Math.sin(m.ph)));
      m.y += Math.cos(m.ph * 0.5) * m.s * 0.06 * dt;
      if ((m.dir > 0 && m.x > e.W + m.s * 3) || (m.dir < 0 && m.x < -m.s * 3)) m = null;
    },
    draw(ctx, t, e) {
      if (!m) return;
      const { s } = m, f = Math.sin(m.ph);
      // vue d'en dessous, en biais : l'envergure se raccourcit, le bout des ailes monte et descend
      const P = (x, y) => [m.x + m.dir * x, m.y + y * 0.42 - f * s * 0.34 * Math.pow(Math.abs(y) / s, 1.5)];
      const pts = [
        [0.7, -0.12], [0.5, -0.17], 'q', [0.22, -0.72], [-0.12 - 0.1 * f, -1], 'q', [-0.14, -0.45], [-0.36, -0.15], [-0.46, 0],
        [-0.36, 0.15], 'q', [-0.14, 0.45], [-0.12 - 0.1 * f, 1], 'q', [0.22, 0.72], [0.5, 0.17], [0.7, 0.12], [0.57, 0.05], [0.57, -0.05],
      ];
      ctx.fillStyle = e.color;
      ctx.beginPath();
      let i = 0, first = true;
      while (i < pts.length) {
        if (pts[i] === 'q') { const [cx, cy] = P(pts[i + 1][0] * s, pts[i + 1][1] * s), [x, y] = P(pts[i + 2][0] * s, pts[i + 2][1] * s); ctx.quadraticCurveTo(cx, cy, x, y); i += 3; continue; }
        const [x, y] = P(pts[i][0] * s, pts[i][1] * s);
        if (first) { ctx.moveTo(x, y); first = false; } else ctx.lineTo(x, y);
        i++;
      }
      ctx.closePath();
      ctx.fill();
      // la queue, fine comme un fouet
      ctx.strokeStyle = e.color;
      ctx.lineWidth = Math.max(1, s * 0.025);
      const [tx0, ty0] = P(-0.45 * s, 0), [tx1, ty1] = P(-1.55 * s, Math.sin(m.ph * 0.7) * 0.12 * s);
      ctx.beginPath(); ctx.moveTo(tx0, ty0); ctx.quadraticCurveTo((tx0 + tx1) / 2, ty0 + Math.sin(m.ph) * s * 0.05, tx1, ty1); ctx.stroke();
      // son ventre clair, à peine
      ctx.fillStyle = e.belly;
      const [bx, by] = P(0.15 * s, 0);
      ctx.beginPath(); ctx.ellipse(bx, by, s * 0.32, s * 0.07, 0, 0, TAU); ctx.fill();
    },
  };
}

// ═════════════ Un banc de poissons : chacun suit le groupe à sa place, et lance un éclair d'argent quand il tourne
export function banc(coarse) {
  const N = coarse ? 26 : 44;
  const F = Array.from({ length: N }, () => ({ ox: rnd(-1, 1), oy: rnd(-1, 1) * 0.6, ph: Math.random() * TAU, x: 0, y: 0, a: 0, da: 0, sz: rnd(0.8, 1.2) }));
  const tick = sched([8, 25], [40, 80]);
  let on = false, age = 0, dir = 1, gx = 0, gy = 0, ga = 0, y0 = 0;
  return {
    update(dt, t, e) {
      if (!on) {
        if (tick(dt)) {
          on = true; age = 0; dir = Math.random() < 0.5 ? 1 : -1; gx = dir > 0 ? -e.W * 0.15 : e.W * 1.15; y0 = e.H * rnd(0.3, 0.55); gy = y0; ga = dir > 0 ? 0 : Math.PI;
          for (const f of F) { f.x = gx + f.ox * 50; f.y = gy + f.oy * 50; f.a = ga; }
        }
        return;
      }
      age += dt;
      const sc = clamp(Math.min(e.W, e.H) / 800, 0.6, 1.3), sp = 85 * sc;
      // le banc hésite, vire, repart : son cap ondule
      ga = (dir > 0 ? 0 : Math.PI) + 0.55 * Math.sin(age * 0.6) + 0.25 * Math.sin(age * 1.7 + 1);
      gx += Math.cos(ga) * sp * dt; gy += Math.sin(ga) * sp * dt * 0.7 + (y0 - gy) * 0.2 * dt;
      const R = 46 * sc, c = Math.cos(ga), s = Math.sin(ga);
      for (const f of F) {
        const lx = f.ox * R * 1.4 + Math.sin(t * 0.9 + f.ph) * 6, ly = f.oy * R + Math.cos(t * 1.1 + f.ph) * 5;
        const tx = gx + lx * c - ly * s, ty = gy + lx * s + ly * c, dx = tx - f.x, dy = ty - f.y;
        const vx = dx * 2.2 + c * sp * 0.6, vy = dy * 2.2 + s * sp * 0.6, na = Math.atan2(vy, vx);
        f.da = Math.abs(angleDiff(na, f.a)) / Math.max(dt, 1e-3);
        f.a += angleDiff(na, f.a) * Math.min(1, dt * 6);
        f.x += vx * dt; f.y += vy * dt;
      }
      if ((dir > 0 && gx > e.W * 1.25) || (dir < 0 && gx < -e.W * 0.25) || age > 60) on = false;
    },
    draw(ctx, t, e) {
      if (!on) return;
      const sc = clamp(Math.min(e.W, e.H) / 800, 0.6, 1.3);
      for (let pass = 0; pass < 2; pass++) {
        ctx.fillStyle = pass ? e.flash : e.color;
        ctx.beginPath();
        for (const f of F) {
          if ((f.da > 1.6) !== (pass === 1)) continue;
          const L = 11 * f.sz * sc, w = L * 0.22, c = Math.cos(f.a), s = Math.sin(f.a);
          const nx = f.x + c * L * 0.5, ny = f.y + s * L * 0.5, bx = f.x - c * L * 0.32, by = f.y - s * L * 0.32;
          ctx.moveTo(nx, ny);
          ctx.lineTo(f.x - s * w, f.y + c * w);
          ctx.lineTo(bx, by);
          ctx.lineTo(bx - c * L * 0.24 - s * w, by - s * L * 0.24 + c * w);
          ctx.lineTo(bx - c * L * 0.24 + s * w, by - s * L * 0.24 - c * w);
          ctx.lineTo(bx, by);
          ctx.lineTo(f.x + s * w, f.y - c * w);
          ctx.closePath();
        }
        ctx.fill();
      }
    },
  };
}

// ═════════════ Des libellules : du sur-place, un éclair, du sur-place ; parfois elles se posent sur un nénuphar
export function libellules() {
  const tick = sched([12, 30], [45, 90]);
  const D = [];
  function spawn(e) {
    const n = Math.random() < 0.4 ? 2 : 1;
    for (let i = 0; i < n; i++) {
      const left = Math.random() < 0.5;
      D.push({ x: left ? -30 : e.W + 30, y: e.H * rnd(0.2, 0.8), tx: e.W * rnd(0.25, 0.75), ty: e.H * rnd(0.2, 0.75), st: 'dart', t: 0, a: left ? 0 : Math.PI, hue: rnd(165, 215), visits: 4 + ((Math.random() * 5) | 0), sz: rnd(0.9, 1.15), ph: Math.random() * TAU, hx: 0, hy: 0, hold: 0 });
    }
  }
  const target = (d, e, far) => {
    const a = Math.random() * TAU, r = rnd(80, 240) * e.sc;
    d.tx = clamp(d.x + Math.cos(a) * r, e.W * 0.08, e.W * 0.92); d.ty = clamp(d.y + Math.sin(a) * r, e.H * 0.1, e.H * 0.85);
    if (far) { d.tx = d.x < e.W / 2 ? -60 : e.W + 60; d.ty = d.y + rnd(-100, 100); }
  };
  return {
    update(dt, t, e) {
      if (!D.length && (e.can ?? true) && tick(dt)) spawn(e);
      for (let i = D.length - 1; i >= 0; i--) {
        const d = D[i];
        d.t += dt;
        const near = e.px != null && Math.hypot(e.px - d.x, e.py - d.y) < 80 * e.sc;
        if (d.st === 'dart' || d.st === 'leave') {
          const dx = d.tx - d.x, dy = d.ty - d.y, dist = Math.hypot(dx, dy), want = Math.atan2(dy, dx);
          d.a += angleDiff(want, d.a) * Math.min(1, dt * 16);
          const sp = Math.min(dist * 7, 560 * e.sc);
          d.x += Math.cos(want) * sp * dt; d.y += Math.sin(want) * sp * dt;
          if (d.st === 'leave' && (d.x < -50 || d.x > e.W + 50)) { D.splice(i, 1); continue; }
          if (dist < 2 && d.st === 'dart') {
            d.t = 0; d.hx = d.x; d.hy = d.y; d.hold = rnd(0.7, 2.2);
            // un nénuphar tout près ? elle s'y pose un moment
            const pad = e.pads && e.pads.find(p => Math.hypot(p.x - d.x, p.y - d.y) < p.r * 1.5);
            d.st = d.visits-- <= 0 ? 'leave' : pad && Math.random() < 0.6 ? 'perch' : 'hover';
            if (d.st === 'perch') { d.hx = pad.x + rnd(-0.3, 0.3) * pad.r; d.hy = pad.y + rnd(-0.3, 0.3) * pad.r; d.hold = rnd(2.5, 5); }
            if (d.st === 'leave') target(d, e, true);
          }
        } else {
          const perch = d.st === 'perch';
          d.x += ((perch ? d.hx : d.hx + Math.sin(t * 2.3 + d.ph) * 3) - d.x) * Math.min(1, dt * 6);
          d.y += ((perch ? d.hy : d.hy + Math.cos(t * 3.1 + d.ph) * 2.5) - d.y) * Math.min(1, dt * 6);
          if (!perch) d.a += Math.sin(t * 1.7 + d.ph) * 0.3 * dt;
          if (d.t > d.hold || near) { d.st = 'dart'; target(d, e, false); if (near) { const a = Math.atan2(d.y - e.py, d.x - e.px); d.tx = clamp(d.x + Math.cos(a) * 200 * e.sc, 20, e.W - 20); d.ty = clamp(d.y + Math.sin(a) * 200 * e.sc, 20, e.H - 20); } }
        }
      }
    },
    draw(ctx, t, e) {
      for (const d of D) {
        const L = 44 * d.sz * e.sc, c = Math.cos(d.a), s = Math.sin(d.a), perch = d.st === 'perch';
        const at = (u, v) => [d.x + c * u * L - s * v * L, d.y + s * u * L + c * v * L];
        // l'ombre sur l'eau, plus loin quand elle vole
        const off = perch ? 0.06 : 0.4;
        ctx.fillStyle = 'rgba(0,10,15,0.18)';
        ctx.beginPath(); ctx.ellipse(d.x + L * off * 0.8, d.y + L * off, L * 0.48, L * 0.06, d.a, 0, TAU); ctx.ellipse(d.x + L * off * 0.8 - s * L * 0.02, d.y + L * off + c * L * 0.02, L * 0.05, L * 0.5, d.a, 0, TAU); ctx.fill();
        // les quatre ailes, presque à angle droit du corps : un flou qui scintille en vol, des vitraux à l'arrêt,
        // avec la petite tache sombre au bout de chacune (le ptérostigma)
        const blur = perch ? 1 : 2;
        for (let k = 0; k < blur; k++) {
          const flap = perch ? 0 : (k ? -1 : 1) * (0.16 + 0.1 * Math.sin(t * 61 + d.ph));
          const wa = perch ? 0.34 : 0.14 + 0.1 * Math.abs(Math.sin(t * 57 + d.ph + k));
          for (const [u, ang, len, wid] of [[0.27, 1.46, 0.64, 0.085], [0.27, -1.46, 0.64, 0.085], [0.19, 1.78, 0.6, 0.11], [0.19, -1.78, 0.6, 0.11]]) {
            const [wx, wy] = at(u, 0), wd = d.a + ang + Math.sign(ang) * flap;
            const cw = Math.cos(wd), sw = Math.sin(wd), cx = wx + cw * L * len * 0.5, cy = wy + sw * L * len * 0.5;
            ctx.fillStyle = `rgba(222,238,255,${wa})`;
            ctx.beginPath(); ctx.ellipse(cx, cy, L * len * 0.5, L * wid, wd, 0, TAU); ctx.fill();
            if (perch || k === 0) {
              ctx.strokeStyle = `rgba(240,248,255,${perch ? 0.45 : 0.22})`;
              ctx.lineWidth = 0.7;
              ctx.stroke();
              const tx = wx + cw * L * len * 0.86, ty = wy + sw * L * len * 0.86;
              ctx.fillStyle = `rgba(30,24,20,${perch ? 0.7 : 0.35})`;
              ctx.beginPath(); ctx.ellipse(tx, ty, L * 0.035, L * 0.014, wd, 0, TAU); ctx.fill();
            }
          }
        }
        // l'abdomen annelé, d'un bleu ou d'un vert électrique ; le thorax ; les gros yeux qui brillent
        const [a0x, a0y] = at(0.22, 0), [a1x, a1y] = at(-0.62, 0);
        ctx.lineCap = 'round';
        ctx.strokeStyle = `hsl(${d.hue},85%,56%)`;
        ctx.lineWidth = L * 0.062;
        ctx.beginPath(); ctx.moveTo(a0x, a0y); ctx.lineTo(a1x, a1y); ctx.stroke();
        ctx.strokeStyle = `hsla(${d.hue},45%,14%,0.75)`;
        ctx.lineWidth = L * 0.068;
        ctx.lineCap = 'butt';
        ctx.beginPath();
        for (let k = 1; k < 9; k++) { const u = lerp(0.16, -0.58, k / 9); const [x0, y0] = at(u, 0), [x1, y1] = at(u - 0.014, 0); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); }
        ctx.stroke();
        ctx.strokeStyle = `hsla(${d.hue},90%,82%,0.55)`;
        ctx.lineWidth = L * 0.016;
        ctx.beginPath(); const [l0x, l0y] = at(0.18, -0.012), [l1x, l1y] = at(-0.5, -0.012); ctx.moveTo(l0x, l0y); ctx.lineTo(l1x, l1y); ctx.stroke();
        const [thx, thy] = at(0.28, 0), [hx1, hy1] = at(0.42, 0.048), [hx2, hy2] = at(0.42, -0.048);
        ctx.fillStyle = `hsl(${d.hue + 10},70%,40%)`;
        ctx.beginPath(); ctx.ellipse(thx, thy, L * 0.11, L * 0.07, d.a, 0, TAU); ctx.fill();
        ctx.fillStyle = `hsl(${d.hue + 25},75%,34%)`;
        ctx.beginPath(); ctx.arc(hx1, hy1, L * 0.058, 0, TAU); ctx.arc(hx2, hy2, L * 0.058, 0, TAU); ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.6)';
        ctx.beginPath(); ctx.arc(hx1 - c * L * 0.01, hy1 - s * L * 0.01, L * 0.017, 0, TAU); ctx.arc(hx2 - c * L * 0.01, hy2 - s * L * 0.01, L * 0.017, 0, TAU); ctx.fill();
      }
    },
  };
}

// ═════════════ Des rennes traversent le lac gelé ; leurs bois poussent en fractale, leur souffle fume dans le froid
function antler(r, out, x, y, a, len, depth) {
  const x1 = x + Math.cos(a) * len, y1 = y + Math.sin(a) * len;
  out.push([x, y, x1, y1, depth]);
  if (depth <= 0) return;
  // le merrain continue en se courbant ; un andouiller part vers l'avant
  antler(r, out, x1, y1, a + r.range(0.15, 0.35), len * r.range(0.72, 0.85), depth - 1);
  if (r() < 0.85) antler(r, out, lerp(x, x1, 0.6), lerp(y, y1, 0.6), a - r.range(0.7, 1.1), len * r.range(0.4, 0.55), depth - 2);
}
export function rennes() {
  const tick = sched([12, 30], [55, 100]);
  let herd = null;
  function start(e) {
    const n = 3 + ((Math.random() * 3) | 0), dir = Math.random() < 0.5 ? 1 : -1;
    herd = [];
    for (let i = 0; i < n; i++) {
      const k = Math.random(), sc = lerp(0.6, 1.1, k) * e.sc, u = 30 * sc, r = rng((Math.random() * 1e9) | 0);
      const segs = [];
      antler(r, segs, 0, 0, -1.9 + r.range(-0.1, 0.1), u * 0.28, 4);
      herd.push({ k, u, dir, x: dir > 0 ? -u * 1.5 - i * rnd(1.4, 2.6) * u : e.W + u * 1.5 + i * rnd(1.4, 2.6) * u, ph: Math.random() * TAU, v: rnd(15, 21) * sc, graze: rnd(4, 12), g: 0, segs, puff: rnd(0, 2), puffs: [] });
    }
    herd.sort((a, b) => a.k - b.k);
  }
  return {
    update(dt, t, e) {
      if (!herd) { if (tick(dt)) start(e); return; }
      let alive = false;
      for (const d of herd) {
        // de temps en temps, l'un baisse la tête et s'arrête pour flairer la glace
        d.graze -= dt;
        if (d.graze < 0) { d.g = d.g > 0.5 ? 0 : 1; d.graze = d.g ? rnd(1.5, 3.5) : rnd(5, 12); }
        d.gk = (d.gk || 0) + ((d.g ? 1 : 0) - (d.gk || 0)) * Math.min(1, dt * 2.5);
        const v = d.v * (1 - d.gk * 0.9);
        d.x += d.dir * v * dt;
        d.ph += (v * dt) / (d.u * 0.32);
        const y = e.horizon + (e.H - e.horizon) * lerp(0.1, 0.36, d.k);
        d.y = y;
        d.puff -= dt;
        if (d.puff < 0) { d.puff = rnd(1.6, 2.6); d.puffs.push({ x: d.x + d.dir * d.u * (0.82 - d.gk * 0.1), y: y - d.u * (0.92 - d.gk * 0.55), age: 0 }); }
        for (let i = d.puffs.length - 1; i >= 0; i--) { const p = d.puffs[i]; p.age += dt; p.y -= 6 * dt; p.x -= d.dir * 3 * dt; if (p.age > 2.2) d.puffs.splice(i, 1); }
        if ((d.dir > 0 && d.x < e.W + d.u * 2) || (d.dir < 0 && d.x > -d.u * 2)) alive = true;
      }
      if (!alive) herd = null;
    },
    draw(ctx, t, e) {
      if (!herd) return;
      for (const d of herd) {
        for (let pass = 0; pass < 2; pass++) {
          // d'abord leur reflet sur la glace, puis eux
          ctx.save();
          ctx.translate(d.x, d.y);
          if (pass === 0) { ctx.scale(d.dir, -0.6); ctx.globalAlpha = 0.16; } else ctx.scale(d.dir, 1);
          drawDeer(ctx, d, e.color);
          ctx.restore();
        }
        ctx.globalAlpha = 1;
        for (const p of d.puffs) {
          ctx.fillStyle = `rgba(215,230,250,${0.22 * (1 - p.age / 2.2)})`;
          ctx.beginPath(); ctx.arc(p.x, p.y, d.u * (0.05 + p.age * 0.07), 0, TAU); ctx.fill();
        }
      }
    },
  };
}
function drawDeer(ctx, d, col) {
  const u = d.u, ph = d.ph, gk = d.gk || 0;
  ctx.fillStyle = col; ctx.strokeStyle = col;
  ctx.lineCap = 'round';
  // les pattes : par paires diagonales, le pied se lève quand la patte revient vers l'avant
  ctx.lineWidth = u * 0.07;
  ctx.beginPath();
  for (const [hx, off] of [[0.27, 0], [0.31, Math.PI], [-0.3, Math.PI], [-0.26, 0]]) {
    const s = Math.sin(ph + off), lift = Math.max(0, Math.cos(ph + off)) * u * 0.06 * (1 - gk);
    const fx = hx * u + s * u * 0.13 * (1 - gk), kx = hx * u + s * u * 0.06 + (hx > 0 ? -1 : 1) * u * 0.04;
    ctx.moveTo(hx * u, -u * 0.52); ctx.lineTo(kx, -u * 0.26 - lift * 0.5); ctx.lineTo(fx, -lift);
  }
  ctx.stroke();
  // le corps, le poitrail, la croupe
  ctx.beginPath();
  ctx.ellipse(0, -u * 0.62, u * 0.42, u * 0.17, 0, 0, TAU);
  ctx.ellipse(u * 0.26, -u * 0.63, u * 0.2, u * 0.2, 0, 0, TAU);
  ctx.fill();
  // le cou et la tête : haute en marchant, basse pour flairer
  const bob = Math.sin(ph * 2) * u * 0.02, hx = u * lerp(0.66, 0.7, gk), hy = -u * lerp(0.94, 0.4, gk) + bob;
  ctx.lineWidth = u * 0.15;
  ctx.beginPath(); ctx.moveTo(u * 0.3, -u * 0.66); ctx.quadraticCurveTo(u * 0.5, -u * lerp(0.86, 0.6, gk), hx - u * 0.06, hy + u * 0.02); ctx.stroke();
  ctx.beginPath(); ctx.ellipse(hx, hy, u * 0.14, u * 0.065, lerp(0.35, 1.1, gk), 0, TAU); ctx.fill();
  // la petite queue, les oreilles
  ctx.lineWidth = u * 0.05;
  ctx.beginPath(); ctx.moveTo(-u * 0.4, -u * 0.7); ctx.lineTo(-u * 0.47, -u * 0.64); ctx.moveTo(hx - u * 0.08, hy - u * 0.05); ctx.lineTo(hx - u * 0.16, hy - u * 0.1); ctx.stroke();
  // les bois : une fractale, tracée de plus en plus fine
  ctx.save();
  ctx.translate(hx - u * 0.06, hy - u * 0.05);
  ctx.rotate(gk * 0.8);
  for (const [x0, y0, x1, y1, dep] of d.segs) { ctx.lineWidth = Math.max(0.6, u * 0.012 * (dep + 1.5)); ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke(); }
  ctx.globalAlpha *= 0.7;
  ctx.translate(u * 0.05, u * 0.02);
  for (const [x0, y0, x1, y1, dep] of d.segs) { ctx.lineWidth = Math.max(0.6, u * 0.011 * (dep + 1.5)); ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke(); }
  ctx.restore();
  ctx.lineCap = 'butt';
}

// ═════════════ Une carpe koï glisse sous l'encre ; parfois elle effleure la surface et la fait frémir
export function koi() {
  const tick = sched([10, 25], [45, 90]);
  let k = null;
  const NS = 14;
  function start(e) {
    const Ls = Math.min(e.W, e.H) * rnd(0.15, 0.19), side = (Math.random() * 4) | 0;
    const x = side === 0 ? -Ls : side === 1 ? e.W + Ls : rnd(0.2, 0.8) * e.W, y = side === 2 ? -Ls : side === 3 ? e.H + Ls : rnd(0.25, 0.75) * e.H;
    const a = Math.atan2(e.H / 2 - y + rnd(-0.2, 0.2) * e.H, e.W / 2 - x + rnd(-0.2, 0.2) * e.W);
    const spine = Array.from({ length: NS }, (_, i) => [x - Math.cos(a) * i * (Ls / (NS - 1)), y - Math.sin(a) * i * (Ls / (NS - 1))]);
    const r = Math.random;
    k = { Ls, a, spine, age: 0, rip: rnd(3, 6), ph: r() * TAU, spots: Array.from({ length: 3 + ((r() * 3) | 0) }, () => ({ s: rnd(0.12, 0.75), side: rnd(-0.6, 0.6), w: rnd(0.12, 0.22), l: rnd(0.08, 0.16) })), gold: r() < 0.3 };
  }
  return {
    update(dt, t, e) {
      if (!k) { if (tick(dt)) start(e); return; }
      k.age += dt;
      const v = k.Ls * 0.5, head = k.spine[0];
      // elle flâne : son cap ondule, et tant qu'elle est dans le tableau, elle n'est pas pressée d'en sortir
      k.a += (Math.sin(k.age * 0.45 + k.ph) * 0.35 + Math.sin(k.age * 1.3) * 0.15) * dt;
      if (k.age < 14) { const toC = Math.atan2(e.H / 2 - head[1], e.W / 2 - head[0]), far = Math.hypot(e.W / 2 - head[0], e.H / 2 - head[1]) > Math.min(e.W, e.H) * 0.35; if (far) k.a += angleDiff(toC, k.a) * dt * 0.5; }
      head[0] += Math.cos(k.a) * v * dt; head[1] += Math.sin(k.a) * v * dt;
      const seg = k.Ls / (NS - 1);
      for (let i = 1; i < NS; i++) {
        const p = k.spine[i], q = k.spine[i - 1], dx = p[0] - q[0], dy = p[1] - q[1], d = Math.hypot(dx, dy) || 1;
        p[0] = q[0] + (dx / d) * seg; p[1] = q[1] + (dy / d) * seg;
      }
      k.rip -= dt;
      if (k.rip < 0) { k.rip = rnd(3.5, 7); e.ripple?.(head[0] + Math.cos(k.a) * k.Ls * 0.06, head[1] + Math.sin(k.a) * k.Ls * 0.06); }
      const out = head[0] < -k.Ls * 1.3 || head[0] > e.W + k.Ls * 1.3 || head[1] < -k.Ls * 1.3 || head[1] > e.H + k.Ls * 1.3;
      if (out && k.age > 3) k = null;
    },
    draw(ctx, t, e) {
      if (!k) return;
      const n = NS, L = [], R = [], P = [];
      for (let i = 0; i < n; i++) {
        const s = i / (n - 1), [x0, y0] = k.spine[Math.max(0, i - 1)], [x2, y2] = k.spine[Math.min(n - 1, i + 1)];
        const a = Math.atan2(y2 - y0, x2 - x0), wav = Math.sin(t * 4.2 - s * 4) * k.Ls * 0.045 * s;
        const x = k.spine[i][0] - Math.sin(a) * wav, y = k.spine[i][1] + Math.cos(a) * wav;
        // une tête large et ronde, le corps le plus épais au premier tiers, puis il s'affine jusqu'à la queue
        const w = k.Ls * 0.12 * (s < 0.3 ? 0.74 + 0.26 * Math.sin((s / 0.3) * Math.PI / 2) : 1 - 0.86 * Math.pow((s - 0.3) / 0.7, 1.5));
        P.push([x, y, a, w]); L.push([x - Math.sin(a) * w, y + Math.cos(a) * w]); R.push([x + Math.sin(a) * w, y - Math.cos(a) * w]);
      }
      const body = () => {
        const [hx, hy, ha, hw] = P[0];
        ctx.beginPath(); ctx.moveTo(R[0][0], R[0][1]);
        ctx.ellipse(hx, hy, hw * 1.25, hw, ha, -Math.PI / 2, Math.PI / 2, true);
        for (let i = 1; i < n; i++) ctx.lineTo(L[i][0], L[i][1]);
        for (let i = n - 1; i >= 0; i--) ctx.lineTo(R[i][0], R[i][1]);
        ctx.closePath();
      };
      // vue à travers l'encre : un corps pâle, presque effacé
      ctx.globalAlpha = e.alpha;
      // les nageoires, voiles translucides : pectorales, pelviennes, et la caudale qui ondule en éventail fourchu
      const fin = (i, side, len, spread, wd) => { const [x, y, a, w] = P[i], b = a + side * spread + Math.sin(t * 3 + i + side) * 0.22, bx = x + side * -Math.sin(a) * w * 0.8, by = y + side * Math.cos(a) * w * 0.8; ctx.beginPath(); ctx.ellipse(bx + Math.cos(b) * len * 0.5, by + Math.sin(b) * len * 0.5, len * 0.5, len * wd, b, 0, TAU); ctx.fill(); };
      ctx.fillStyle = 'rgba(255,248,240,0.6)';
      fin(3, 1, k.Ls * 0.17, 1.0, 0.26); fin(3, -1, k.Ls * 0.17, 1.0, 0.26);
      fin(7, 1, k.Ls * 0.1, 0.75, 0.24); fin(7, -1, k.Ls * 0.1, 0.75, 0.24);
      const [tx, ty, ta] = P[n - 1], sw = Math.sin(t * 4.2 - 4) * 0.25, F = k.Ls;
      const tip = (da, r) => [tx + Math.cos(ta + da + sw) * F * r, ty + Math.sin(ta + da + sw) * F * r];
      const [l1x, l1y] = tip(-0.5, 0.2), [l2x, l2y] = tip(-0.3, 0.27), [mx, my] = tip(0, 0.16), [r2x, r2y] = tip(0.3, 0.27), [r1x, r1y] = tip(0.5, 0.2);
      ctx.beginPath(); ctx.moveTo(tx, ty); ctx.quadraticCurveTo(l1x, l1y, l2x, l2y); ctx.quadraticCurveTo(mx, my, r2x, r2y); ctx.quadraticCurveTo(r1x, r1y, tx, ty); ctx.fill();
      ctx.fillStyle = k.gold ? 'rgb(240,200,120)' : 'rgb(246,240,230)';
      body(); ctx.fill();
      // ses taches, rouge-orangé, comme un kohaku
      ctx.save();
      body(); ctx.clip();
      ctx.fillStyle = 'rgb(226,98,40)';
      for (const sp of k.spots) {
        const i = Math.min(n - 1, Math.round(sp.s * (n - 1))), [x, y, a] = P[i], off = sp.side * k.Ls * 0.07;
        ctx.beginPath(); ctx.ellipse(x - Math.sin(a) * off, y + Math.cos(a) * off, k.Ls * sp.l, k.Ls * sp.w * 0.5, a, 0, TAU); ctx.fill();
      }
      // un reflet le long du dos
      ctx.strokeStyle = 'rgba(255,255,255,0.35)';
      ctx.lineWidth = k.Ls * 0.02;
      ctx.beginPath(); for (let i = 1; i < n - 3; i++) { const [x, y] = P[i]; if (i === 1) ctx.moveTo(x, y); else ctx.lineTo(x, y); } ctx.stroke();
      ctx.restore();
      ctx.globalAlpha = 1;
    },
  };
}

// ═════════════ Un escargot traverse la serre, sa coquille enroulée en spirale logarithmique, et laisse sa trace d'argent
export function escargot() {
  const tick = sched([20, 40], [80, 150]);
  let s = null;
  return {
    update(dt, t, e) {
      if (!s) {
        if (tick(dt)) { const dir = Math.random() < 0.5 ? 1 : -1; s = { dir, x: dir > 0 ? -30 * e.sc : e.W + 30 * e.sc, u: 22 * e.sc * rnd(0.9, 1.1), v: rnd(9, 13) * e.sc, hide: 0, scare: 0, trail: [], ph: Math.random() * TAU, lx: null }; }
        return;
      }
      s.scare = Math.max(0, s.scare - dt);
      s.hide += ((s.scare > 0 ? 1 : 0) - s.hide) * Math.min(1, dt * (s.scare > 0 ? 7 : 1.2));
      const crawl = 1 - s.hide;
      s.x += s.dir * s.v * crawl * dt;
      s.ph += dt * 2.2 * crawl;
      const y = e.groundAt(s.x);
      if (s.lx == null || Math.abs(s.x - s.lx) > 5) { s.trail.push([s.x - s.dir * s.u * 0.8, y, t]); s.lx = s.x; }
      while (s.trail.length && t - s.trail[0][2] > 45) s.trail.shift();
      if (((s.dir > 0 && s.x > e.W + s.u * 2) || (s.dir < 0 && s.x < -s.u * 2)) && !s.trail.length) s = null;
    },
    poke(x, y, e) {
      if (!s) return false;
      if (Math.hypot(x - s.x, y - (e.groundAt(s.x) - s.u * 0.5)) > s.u * 1.6) return false;
      s.scare = 3.5;
      return true;
    },
    draw(ctx, t, e) {
      if (!s) return;
      // la trace, qui brille sous la lumière puis sèche
      if (s.trail.length > 1) {
        ctx.lineCap = 'round';
        ctx.lineWidth = 2;
        for (let i = 1; i < s.trail.length; i++) {
          const [x0, y0, t0] = s.trail[i - 1], [x1, y1] = s.trail[i];
          ctx.strokeStyle = `rgba(215,232,255,${0.28 * (1 - (t - t0) / 45) * (0.7 + 0.3 * Math.sin(x0 * 0.15 + t * 0.8))})`;
          ctx.beginPath(); ctx.moveTo(x0, y0 - 1); ctx.lineTo(x1, y1 - 1); ctx.stroke();
        }
        ctx.lineCap = 'butt';
      }
      const u = s.u, y = e.groundAt(s.x) - 1, out = 1 - s.hide;
      ctx.save();
      ctx.translate(s.x, y);
      ctx.scale(s.dir, 1);
      // le pied, qui ondule ; la tête, les tentacules et leurs yeux au bout
      const front = u * lerp(0.15, 0.95, out), back = -u * lerp(0.35, 0.9, out);
      ctx.fillStyle = e.body;
      ctx.beginPath();
      ctx.moveTo(back, 0);
      const bump = Math.sin(s.ph) * u * 0.025;
      ctx.quadraticCurveTo(back * 0.4, -u * 0.12 - bump, 0, -u * 0.2);
      ctx.quadraticCurveTo(front * 0.7, -u * 0.22 + bump, front, -u * 0.12 * out - u * 0.05);
      ctx.quadraticCurveTo(front + u * 0.1, -u * 0.02, front, 0);
      ctx.closePath();
      ctx.fill();
      if (out > 0.05) {
        ctx.strokeStyle = e.body;
        ctx.lineCap = 'round';
        const sway = Math.sin(t * 1.3 + s.ph) * 0.08;
        for (const [ox, len, w, eye] of [[0.78, 0.5, 0.05, true], [0.86, 0.48, 0.05, true], [0.95, 0.16, 0.04, false]]) {
          const bx = u * ox * out + front - u * 0.95 * out, by = -u * 0.14, a = -1.2 + (eye ? sway : 0.5), l = u * len * out;
          const tx = bx + Math.cos(a) * l, ty = by + Math.sin(a) * l;
          ctx.lineWidth = u * w;
          ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(tx, ty); ctx.stroke();
          if (eye) { ctx.fillStyle = e.eye; ctx.beginPath(); ctx.arc(tx, ty, u * 0.04, 0, TAU); ctx.fill(); }
        }
        ctx.lineCap = 'butt';
      }
      // la coquille : r = a·e^(bθ), la même courbe que la crosse de fougère et le nautile
      const cx = -u * 0.05, cy = -u * 0.55, R = u * 0.52, b = 0.2, th1 = TAU * 2.6, a0 = R / Math.exp(b * th1);
      const sp = th => { const r = a0 * Math.exp(b * th); return [cx + Math.cos(-th) * r, cy + Math.sin(-th) * r * 0.92]; };
      const sg = ctx.createRadialGradient(cx - R * 0.3, cy - R * 0.35, R * 0.1, cx, cy, R * 1.05);
      sg.addColorStop(0, e.shell[0]); sg.addColorStop(1, e.shell[1]);
      ctx.fillStyle = sg;
      ctx.beginPath();
      for (let i = 0; i <= 40; i++) { const [x, yy] = sp(th1 - TAU + (i / 40) * TAU); if (i) ctx.lineTo(x, yy); else ctx.moveTo(x, yy); }
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = e.shell[2];
      ctx.lineWidth = Math.max(1, u * 0.045);
      ctx.beginPath();
      for (let i = 0; i <= 90; i++) { const [x, yy] = sp((i / 90) * th1); if (i) ctx.lineTo(x, yy); else ctx.moveTo(x, yy); }
      ctx.stroke();
      // les stries de croissance
      ctx.lineWidth = 0.7;
      ctx.globalAlpha = 0.45;
      ctx.beginPath();
      for (let i = 0; i < 14; i++) { const th = th1 - TAU + (i / 14) * TAU, [x0, y0] = sp(th), [x1, y1] = sp(th - TAU); ctx.moveTo(x0, y0); ctx.lineTo(lerp(x0, x1, 0.6), lerp(y0, y1, 0.6)); }
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.strokeStyle = 'rgba(255,240,215,0.28)';
      ctx.lineWidth = u * 0.06;
      ctx.beginPath(); ctx.arc(cx, cy, R * 0.78, -2.6, -1.7); ctx.stroke();
      ctx.restore();
    },
  };
}

// ═════════════ Un tardigrade traverse la boîte de Petri, sur ses huit pattes griffues ; si on le touche,
// il se recroqueville en tonnelet, comme pour attendre des siècles meilleurs
export function tardigrade() {
  const tick = sched([15, 35], [70, 130]);
  let g = null;
  return {
    update(dt, t, e) {
      if (!g) {
        if (tick(dt)) {
          const a0 = Math.random() * TAU, u = e.R * 0.13;
          g = { x: e.cx + Math.cos(a0) * (e.R + u * 1.4), y: e.cy + Math.sin(a0) * (e.R + u * 1.4), u, h: a0 + Math.PI, tx: e.cx + rnd(-0.3, 0.3) * e.R, ty: e.cy + rnd(-0.3, 0.3) * e.R, leg: 0, tun: 0, tk: 0, phase: 'in', look: 0, gran: Array.from({ length: 22 }, () => [rnd(-0.8, 0.8), rnd(-0.32, 0.32), rnd(0.5, 1.2)]) };
        }
        return;
      }
      g.tun = Math.max(0, g.tun - dt);
      g.tk += ((g.tun > 0 ? 1 : 0) - g.tk) * Math.min(1, dt * (g.tun > 0 ? 4 : 0.8));
      const walk = 1 - g.tk;
      const want = Math.atan2(g.ty - g.y, g.tx - g.x);
      g.h += angleDiff(want, g.h) * Math.min(1, dt * 0.8) * walk;
      g.look = Math.sin(t * 0.7) * 0.25;
      const v = g.u * 0.32 * walk;
      g.x += Math.cos(g.h) * v * dt; g.y += Math.sin(g.h) * v * dt;
      g.leg += dt * 3.2 * walk;
      if (g.phase === 'in' && Math.hypot(g.tx - g.x, g.ty - g.y) < g.u) { g.phase = 'out'; const a = g.h + rnd(-0.6, 0.6); g.tx = e.cx + Math.cos(a) * e.R * 1.6; g.ty = e.cy + Math.sin(a) * e.R * 1.6; }
      if (g.phase === 'out' && Math.hypot(g.x - e.cx, g.y - e.cy) > e.R + g.u * 1.6) g = null;
    },
    poke(x, y) {
      if (!g || Math.hypot(x - g.x, y - g.y) > g.u * 1.4) return false;
      g.tun = 4.5;
      return true;
    },
    draw(ctx, t, e) {
      if (!g) return;
      const u = g.u, tk = g.tk, c = Math.cos(g.h), s = Math.sin(g.h);
      const at = (fx, fy) => [g.x + c * fx * u - s * fy * u, g.y + s * fx * u + c * fy * u];
      const len = lerp(1, 0.55, tk), wid = lerp(0.36, 0.42, tk);
      // les huit pattes : une vague qui court de l'arrière vers l'avant ; repliées dans le tonnelet
      ctx.strokeStyle = e.rim;
      ctx.lineCap = 'round';
      ctx.lineWidth = u * 0.11;
      ctx.beginPath();
      const claws = [];
      for (let p = 0; p < 4; p++) {
        const fx = lerp(0.55, -0.72, p / 3) * len;
        for (const side of [-1, 1]) {
          const ph = g.leg - p * 0.9 + (side > 0 ? Math.PI : 0), sw = Math.sin(ph) * 0.18, ll = (p === 3 ? 0.22 : 0.3) * (1 - tk);
          const [x0, y0] = at(fx, side * wid * 0.8), [x1, y1] = at(fx + sw + (p === 3 ? -0.12 : 0), side * (wid * 0.8 + ll));
          if (ll > 0.02) { ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); claws.push([x1, y1, Math.atan2(y1 - y0, x1 - x0)]); }
        }
      }
      ctx.stroke();
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      for (const [x, y, a] of claws) for (const da of [-0.5, 0, 0.5]) { ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a + da) * u * 0.09, y + Math.sin(a + da) * u * 0.09); }
      ctx.stroke();
      // le corps : quatre anneaux et une tête, translucides, bordés de lumière comme au fond noir du microscope
      ctx.fillStyle = e.body;
      ctx.beginPath();
      for (let k = 0; k < 5; k++) {
        const fx = lerp(0.62, -0.68, k / 4) * len, r = wid * (k === 0 ? 0.8 : k === 4 ? 0.85 : 1) * (1 + 0.04 * Math.sin(t * 2 + k));
        const [x, y] = at(fx, 0);
        ctx.moveTo(x + r * u, y);
        ctx.ellipse(x, y, r * u * 1.05, r * u, g.h, 0, TAU);
      }
      ctx.fill();
      ctx.strokeStyle = e.rim;
      ctx.lineWidth = 1.2;
      ctx.stroke();
      // dedans : des granules, deux taches oculaires, le tube buccal
      ctx.fillStyle = e.gran;
      ctx.beginPath();
      for (const [fx, fy, r] of g.gran) { const [x, y] = at(fx * len, fy); ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, TAU); }
      ctx.fill();
      if (tk < 0.7) {
        const [ex1, ey1] = at(0.78 * len, 0.13 + g.look * 0.1), [ex2, ey2] = at(0.78 * len, -0.13 + g.look * 0.1), [m0x, m0y] = at(0.92 * len, g.look * 0.1), [m1x, m1y] = at(0.5 * len, 0);
        ctx.fillStyle = e.eye;
        ctx.beginPath(); ctx.arc(ex1, ey1, u * 0.045, 0, TAU); ctx.arc(ex2, ey2, u * 0.045, 0, TAU); ctx.fill();
        ctx.strokeStyle = e.rim;
        ctx.lineWidth = 0.8;
        ctx.beginPath(); ctx.moveTo(m0x, m0y); ctx.lineTo(m1x, m1y); ctx.stroke();
      }
      ctx.lineCap = 'butt';
    },
  };
}
