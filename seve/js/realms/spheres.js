// Sève — L'Harmonie des Sphères : une étoile, la gravité, et des orbites qui chantent en franchissant le méridien.
import { TAU, clamp, lerp, smoothstep, glow, drawGlow, rgba, hslToRgb, makeCanvas, makeNoise, rng, makeLayer, blit } from '../engine.js';

export const mood = {
  root: 130.81, scale: 'majPenta', wave: 'sine', chord: [0, 7, 12, 19], pad: 0.04, cutoff: 900, lfo: 0.03,
  noise: { type: 'highpass', freq: 5200, q: 0.2, gain: 0.004, gust: 0.4, gustRate: 0.05 },
  motif: false, // ici, ce sont les orbites qui chantent
};

const EPS2 = 30; // adoucissement de la gravité aux très courtes distances
const TRAIL = 200;
// Chenciner & Montgomery (2000) : conditions initiales de la chorégraphie en huit (G = m = 1)
const EIGHT = { x: 0.97000436, y: -0.24308753, vx: -0.93240737, vy: -0.86473146, T: 6.32591398 };

export function create(api) {
  const { audio, secrets, input, engine } = api;
  const noise = makeNoise(5);
  let W = api.W, H = api.H, cx = 0, cy = 0, GM = 1, starR = 14;
  let sky = null;
  const planets = [], comets = [], sparks = [], links = [];
  let aim = null, starTaps = [], dance = null, starPulse = 0, meridianGlow = 0;
  let nextComet = 25, lastCount = -1, resonanceFound = secrets.has('resonance');
  // « neuf » : le ciel du premier soir, ou l'étoile seule, tant qu'on n'y a rien lancé ; rebirth : il recommence (plus bas)
  let neuf = null, rebirth = null;
  const r0 = () => Math.min(W, H) * 0.25; // l'orbite de référence

  function resize(w, h) {
    const ocx = cx, ocy = cy, or = r0();
    W = w; H = h;
    cx = W / 2; cy = H / 2 + (H > W ? -10 : 8);
    const r = r0(), k = r / or;
    GM = (4 * Math.PI * Math.PI * r * r * r) / 36; // une orbite de rayon r0 dure 6 s
    starR = clamp(Math.min(W, H) * 0.022, 9, 18);
    // l'écran tourne ou change de taille : tout le ciel suit l'étoile, sans déformer une seule orbite
    for (const p of [...worlds(), ...comets]) {
      p.x = cx + (p.x - ocx) * k; p.y = cy + (p.y - ocy) * k; p.vx *= k; p.vy *= k;
      if (p.trail) for (let i = 0; i < p.trail.length; i += 2) { p.trail[i] = cx + (p.trail[i] - ocx) * k; p.trail[i + 1] = cy + (p.trail[i + 1] - ocy) * k; }
    }
    if (rebirth) for (const f of rebirth.fly) f.r *= k;
    buildSky();
  }

  // Ciel : une nébuleuse en volutes (un bruit déformé par lui-même), des voiles de poussière sombre, une voie lactée
  // en diagonale, et des étoiles — les plus vives avec leurs aigrettes. Peint une fois.
  function buildSky() {
    sky = makeLayer(engine);
    const g = sky.getContext('2d');
    g.fillStyle = '#020108';
    g.fillRect(0, 0, W, H);
    // au plus ~36 000 points de nébuleuse (un grand écran ne coûte pas plus cher qu'un petit) ; le reste est flou de toute façon
    const f = Math.max(4, Math.sqrt((W * H) / 36000)), lw = Math.ceil(W / f), lh = Math.ceil(H / f), sc = 4 / 1000 * Math.max(1, 1000 / Math.max(W, H)) * 1.6;
    const neb = makeCanvas(lw, lh), ng = neb.getContext('2d'), img = ng.createImageData(lw, lh);
    // la voie lactée : une bande inclinée qui traverse le ciel
    const ba = -0.42, bx = Math.cos(ba), by = Math.sin(ba);
    for (let y = 0; y < lh; y++) for (let x = 0; x < lw; x++) {
      const X = x * sc * f, Y = y * sc * f;
      // les grandes formes : deux ou trois nuages, et du vide sombre ailleurs (autour de l'étoile surtout)
      const big = smoothstep(0.02, 0.5, noise.fbm2(X * 0.3 + 12.3, Y * 0.3 + 4.1, 2));
      const rc = Math.hypot((x / lw - 0.5) * (lw / lh), y / lh - 0.5), clear = 0.35 + 0.65 * smoothstep(0.12, 0.42, rc);
      // le détail : des volutes (un bruit doucement déformé par lui-même), creusées de voiles de poussière
      const qx = noise.fbm2(X * 0.8 + 3.1, Y * 0.8 + 7.7, 3), qy = noise.fbm2(X * 0.8 + 11.3, Y * 0.8 + 2.9, 3);
      const v = noise.fbm2(X + qx * 0.9, Y + qy * 0.9, 4), w2 = noise.fbm2(X * 0.5 + 40, Y * 0.5 + qx * 0.5, 2);
      const dust = smoothstep(0.12, 0.5, noise.fbm2(X * 1.5 + 70 + qy, Y * 1.5, 3));
      const dist = Math.abs((x / lw - 0.5) * -by + (y / lh - 0.5) * bx * (lh / lw)) * 2, band = Math.exp(-dist * dist * 7);
      const dens = clamp(v * 0.95 + 0.32, 0, 1) * big * clear * (1 - dust * 0.7);
      const glowB = band * (0.55 + 0.45 * clamp(v + 0.5, 0, 1)) * (1 - dust * 0.5);
      const i = (y * lw + x) * 4, m1 = clamp(w2 + 0.55, 0, 1);
      // magenta au cœur des nuages, bleu sur leurs franges ; la voie lactée, pâle
      img.data[i] = 50 + 140 * m1 * dens + 70 * glowB;
      img.data[i + 1] = 30 + 50 * dens * (1 - m1) + 62 * glowB;
      img.data[i + 2] = 96 + 120 * (1 - m1 * 0.6) * dens + 96 * glowB;
      img.data[i + 3] = Math.min(255, dens * 120 + glowB * 46);
    }
    ng.putImageData(img, 0, 0);
    g.imageSmoothingEnabled = true;
    g.drawImage(neb, 0, 0, W, H);
    const R = rng(77);
    // des étoiles, plus nombreuses dans la bande
    const n = Math.round((W * H) / 1900);
    for (let i = 0; i < n; i++) {
      let x = R() * W, y = R() * H;
      if (R() < 0.45) { const u = (R() - 0.5) * 1.5, vv = (R() + R() + R() - 1.5) * 0.09; x = W * (0.5 + u * bx - vv * by); y = H * (0.5 + u * by + vv * bx) ; }
      const s2 = R() < 0.05 ? 1.7 : 0.45 + R() * 0.8, c = R();
      g.fillStyle = c < 0.15 ? `rgba(255,210,180,${0.35 + R() * 0.5})` : c < 0.3 ? `rgba(180,200,255,${0.35 + R() * 0.5})` : `rgba(240,240,255,${0.25 + R() * 0.5})`;
      g.fillRect(x, y, s2, s2);
    }
    // les plus vives : un cœur, un halo, et quatre aigrettes fines
    g.globalCompositeOperation = 'lighter';
    for (let i = 0; i < Math.round((W * H) / 90000) + 4; i++) {
      const x = R() * W, y = R() * H, L = 7 + R() * 14, col = R() < 0.5 ? [255, 226, 200] : [200, 214, 255];
      drawGlow(g, glow(col, 16), x, y, L * 0.6, 0.55);
      for (const [dx, dy] of [[1, 0], [0, 1]]) {
        const lg = g.createLinearGradient(x - dx * L, y - dy * L, x + dx * L, y + dy * L);
        lg.addColorStop(0, rgba(col, 0)); lg.addColorStop(0.5, rgba(col, 0.6)); lg.addColorStop(1, rgba(col, 0));
        g.strokeStyle = lg; g.lineWidth = 0.8;
        g.beginPath(); g.moveTo(x - dx * L, y - dy * L); g.lineTo(x + dx * L, y + dy * L); g.stroke();
      }
    }
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = 1;
  }

  // ——— La surface des mondes : une carte équirectangulaire (longitude × latitude) peinte une fois, d'un bruit pris
  // sur la sphère elle-même — ni couture, ni pôles étirés. Géantes à bandes et à tempête, mondes d'océans (des nuages
  // qui tournent plus vite que le sol, des villes qui s'allument dans la nuit), mondes de glace, déserts criblés de
  // cratères. Peinte quelques rangées par image, pour ne jamais accrocher.
  const TW = 128, TH = 64;
  function fbm3(x, y, z, oct) { let s2 = 0, a = 0.5, f = 1; for (let o = 0; o < oct; o++) { s2 += noise.n3(x * f, y * f, z * f) * a; f *= 2; a *= 0.5; } return s2; }
  function planetTex(p) {
    const c0 = p.c.map(Math.round), sd = (c0[0] * 13 + c0[1] * 7 + c0[2] * 3 + Math.round(p.r * 97)) % 997, R = rng(sd + 1), u = R();
    const kind = p.ring || p.r > 6.6 ? 0 : u < 0.45 ? 1 : u < 0.72 ? 2 : 3;
    const T = { kind, base: p.c, z0: sd * 0.37, rows: 0, ready: false, px: new Uint8Array(TW * TH * 4),
      cloud: kind === 1 ? new Uint8Array(TW * TH) : null, city: kind === 1 ? new Uint8Array(TW * TH) : null,
      // la couleur du ciel vu de profil : bleu pour l'eau, teinté pour les géantes, pâle pour la glace ; rien pour le désert
      atm: kind === 1 ? [70, 150, 255] : kind === 0 ? p.c.map(v => v * 0.55 + 40) : kind === 2 ? [120, 170, 230] : [190, 120, 80],
      atmK: kind === 1 ? 1 : kind === 0 ? 0.8 : kind === 2 ? 0.45 : 0.3,
      spot: [R() * TAU, 0.28 + R() * 0.12], crat: null };
    if (kind === 3) T.crat = Array.from({ length: 11 }, () => { const a = R() * TAU, z = R() * 2 - 1, s = Math.sqrt(1 - z * z), rad = 0.07 + R() * R() * 0.3; return [s * Math.cos(a), s * Math.sin(a), z, rad, Math.cos(rad * 1.5)]; });
    return T;
  }
  function paintRows(T, n) {
    const { kind, base, z0, px } = T, y1 = Math.min(TH, T.rows + n);
    for (let y = T.rows; y < y1; y++) {
      const lat = ((y + 0.5) / TH - 0.5) * Math.PI, sz = Math.sin(lat), cl = Math.cos(lat);
      for (let x = 0; x < TW; x++) {
        const lon = (x / TW) * TAU, sx = cl * Math.cos(lon), sy = cl * Math.sin(lon), i = y * TW + x;
        let r, g, b, wet = 0;
        if (kind === 0) {
          // une géante : des bandes de latitude, cisaillées par des remous, et une grande tempête ovale
          const turb = fbm3(sx * 2.2 + z0, sy * 2.2, sz * 2.2, 4), fine = fbm3(sx * 4 + z0, sy * 4, sz * 11, 2);
          const bz = sz * 5.5 + turb * 0.55 + fine * 0.16, k = (0.5 + 0.5 * Math.sin(bz * 3.4)) * 0.68 + (0.5 + 0.5 * Math.sin(bz * 8.3 + 1.3)) * 0.32;
          const lr = lerp(base[0], 246, 0.5), lg = lerp(base[1], 232, 0.5), lb = lerp(base[2], 212, 0.5);
          r = lerp(base[0] * 0.6 + 22, lr, k); g = lerp(base[1] * 0.48 + 8, lg, k); b = lerp(base[2] * 0.46, lb, k);
          let dl = lon - T.spot[0]; dl -= Math.round(dl / TAU) * TAU;
          const e = (dl * 2.1) ** 2 + ((lat - T.spot[1]) * 5.4) ** 2;
          if (e < 2.5) {
            const sp = Math.exp(-e * 2.4) * 0.85, col = Math.exp(-((Math.sqrt(e) - 0.85) ** 2) * 26) * 0.5;
            r = lerp(lerp(r, 226, sp), lr, col); g = lerp(lerp(g, 120, sp), lg, col); b = lerp(lerp(b, 86, sp), lb, col);
          }
        } else if (kind === 1) {
          // un monde d'eau : des côtes déchiquetées, des hauts-fonds turquoise, des plaines vertes ou sèches, des calottes
          const q = fbm3(sx * 1.2 + z0, sy * 1.2 + 5, sz * 1.2, 2);
          const land = fbm3(sx * 1.25 + q * 0.8 + z0, sy * 1.25 + 3.1, sz * 1.25 - q * 0.5, 4);
          const lk = smoothstep(0.015, 0.05, land), sh = smoothstep(-0.16, 0.03, land);
          let sr = base[0] * 0.1 + 8, sg = base[1] * 0.18 + 36, sb = base[2] * 0.28 + 76;
          sr += (34 - sr) * sh * 0.75; sg += (128 - sg) * sh * 0.75; sb += (150 - sb) * sh * 0.75;
          const alt = smoothstep(0.12, 0.34, land), dry = smoothstep(-0.12, 0.3, noise.n3(sx * 2.6 + 7, sy * 2.6, sz * 2.6) * 0.5 + (1 - Math.abs(sz)) * 0.3 - 0.15);
          let lr = lerp(56, 172, dry), lg = lerp(106, 146, dry), lb = lerp(50, 90, dry);
          lr = lerp(lr, 146, alt); lg = lerp(lg, 128, alt); lb = lerp(lb, 112, alt);
          r = lerp(sr, lr, lk); g = lerp(sg, lg, lk); b = lerp(sb, lb, lk);
          const cap = smoothstep(0.8, 0.9, Math.abs(sz) + land * 0.25 + q * 0.06);
          r = lerp(r, 236, cap); g = lerp(g, 242, cap); b = lerp(b, 250, cap);
          wet = (1 - lk) * (1 - cap) * 255;
          // les nuages : des traînées étirées le long des parallèles, enroulées sur elles-mêmes
          const cw = noise.n3(sx * 2 + 11, sy * 2, sz * 2);
          T.cloud[i] = smoothstep(0.06, 0.32, fbm3(sx * 1.7 + cw * 1.1 + 20, sy * 1.7 - cw * 0.8, sz * 4.2 + cw, 3)) * 210;
          // les villes : des points de lumière sur les basses terres
          if (lk > 0.6 && cap < 0.2 && land < 0.1) { const cn = noise.n3(sx * 26 + 5, sy * 26, sz * 26); if (cn > 0.42) T.city[i] = Math.min(255, (cn - 0.42) * 1000); }
        } else if (kind === 2) {
          // un monde de glace : une banquise marbrée, rayée de longues failles rousses
          const fr = fbm3(sx * 1.5 + z0, sy * 1.5, sz * 1.5, 3), fr2 = fbm3(sx * 3.2 + z0 + 9, sy * 3.2, sz * 3.2, 2);
          const crack = Math.exp(-fr * fr * 150) + Math.exp(-fr2 * fr2 * 300) * 0.5, mott = fbm3(sx * 2.5 + 30, sy * 2.5, sz * 2.5, 3);
          r = 204 + mott * 40 + base[0] * 0.1 - crack * 52; g = 216 + mott * 34 + base[1] * 0.08 - crack * 86; b = 232 + mott * 20 + base[2] * 0.06 - crack * 112;
          wet = 120;
        } else {
          // un désert : des ocres, des terres plus sombres, de petites calottes, et des cratères
          const h = fbm3(sx * 2 + z0, sy * 2, sz * 2, 5), t0 = clamp(h * 1.7 + 0.5, 0, 1);
          r = lerp(118, 210, t0) * 0.78 + base[0] * 0.22; g = lerp(66, 150, t0) * 0.78 + base[1] * 0.22; b = lerp(46, 104, t0) * 0.78 + base[2] * 0.22;
          let mul = 1;
          for (const c of T.crat) {
            const dot = sx * c[0] + sy * c[1] + sz * c[2];
            if (dot < c[4]) continue;
            const dd = Math.acos(Math.min(1, dot)) / c[3];
            mul *= 1 - (1 - smoothstep(0.72, 0.95, dd)) * 0.22 + Math.exp(-((dd - 1) ** 2) * 40) * 0.26 + (dd > 1 ? (1.5 - dd) * 0.1 : 0);
          }
          r *= mul; g *= mul; b *= mul;
          const cap = smoothstep(0.9, 0.95, Math.abs(sz) + h * 0.1);
          r = lerp(r, 238, cap); g = lerp(g, 236, cap); b = lerp(b, 232, cap);
        }
        const o = i * 4;
        px[o] = clamp(r, 0, 255); px[o + 1] = clamp(g, 0, 255); px[o + 2] = clamp(b, 0, 255); px[o + 3] = wet;
      }
    }
    T.rows = y1;
    T.ready = y1 >= TH;
  }

  // la géométrie d'un disque de S×S pixels vu de face : la normale de la sphère, la longitude et la latitude
  const geoms = new Map();
  function geomFor(S) {
    let G = geoms.get(S);
    if (G) return G;
    const idx = [], nx = [], ny = [], nz = [], col = [], row = [], al = [];
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      let X = ((x + 0.5) / S) * 2 - 1, Y = ((y + 0.5) / S) * 2 - 1;
      const r = Math.hypot(X, Y), a = clamp((1 - r) * S * 0.5 + 0.5, 0, 1);
      if (a <= 0) continue;
      if (r > 0.999) { X *= 0.999 / r; Y *= 0.999 / r; }
      const Z = Math.sqrt(Math.max(0, 1 - X * X - Y * Y));
      idx.push(y * S + x); nx.push(X); ny.push(Y); nz.push(Z);
      col.push((Math.atan2(X, Z) / TAU) * TW);
      row.push(clamp((Math.asin(Y) / Math.PI + 0.5) * TH - 0.5, 0, TH - 1.001));
      al.push(Math.round(a * 255));
    }
    G = { n: idx.length, idx: Int32Array.from(idx), nx: Float32Array.from(nx), ny: Float32Array.from(ny), nz: Float32Array.from(nz), col: Float32Array.from(col), row: Float32Array.from(row), al: Uint8Array.from(al) };
    geoms.set(S, G);
    return G;
  }

  // un monde, éclairé pixel par pixel : la lumière vient de l'étoile, un peu de face ; le côté nuit s'éteint (sauf
  // les villes), l'océan renvoie l'étoile, et l'atmosphère s'allume en liseré sur le bord
  function renderPlanet(p, t, S) {
    const G = geomFor(S), T = p.tex, px = T && T.ready ? T.px : null;
    let v = p.view;
    if (!v || v.S !== S) { const c = makeCanvas(S, S), g = c.getContext('2d'), im = g.createImageData(S, S); v = p.view = { S, c, g, im, u: new Uint32Array(im.data.buffer) }; }
    const dx = cx - p.x, dy = cy - p.y, d = Math.hypot(dx, dy) || 1;
    let Lx = dx / d, Ly = dy / d, Lz = 0.32;
    const ln = Math.hypot(Lx, Ly, Lz); Lx /= ln; Ly /= ln; Lz /= ln;
    let Hx = Lx, Hy = Ly, Hz = Lz + 1;
    const hn = Math.hypot(Hx, Hy, Hz); Hx /= hn; Hy /= hn; Hz /= hn;
    const spin = t * (28 / p.r) + p.r * 74, so = ((spin % TW) + TW) % TW, co = (((spin * 1.4 + 40) % TW) + TW) % TW;
    const atm = T ? T.atm : p.c, ak = T ? T.atmK : 0.6, ar = atm[0] * ak, ag = atm[1] * ak, ab = atm[2] * ak;
    const cloud = px && T.cloud, city = px && T.city, gas = T && T.kind === 0;
    const fr = p.c[0], fg = p.c[1], fb = p.c[2], U = v.u, M = TW - 1;
    for (let k = 0; k < G.n; k++) {
      const nx = G.nx[k], ny = G.ny[k], nz = G.nz[k], dd = nx * Lx + ny * Ly + nz * Lz;
      const lit = dd > -0.1 ? (dd + 0.1) / 1.1 : 0;
      let r, g, b, wet = 0, u0 = 0, i0 = 0;
      if (px) {
        let u = G.col[k] - so + TW;
        if (u < 0) u += TW; else if (u >= TW) u -= TW;
        u0 = u | 0;
        const fu = u - u0, u1 = (u0 + 1) & M, rw = G.row[k], v0 = rw | 0, fv = rw - v0;
        const a = v0 * TW, bb = a + TW;
        i0 = a + u0;
        const p00 = i0 * 4, p01 = (a + u1) * 4, p10 = (bb + u0) * 4, p11 = (bb + u1) * 4;
        const w00 = (1 - fu) * (1 - fv), w01 = fu * (1 - fv), w10 = (1 - fu) * fv, w11 = fu * fv;
        r = px[p00] * w00 + px[p01] * w01 + px[p10] * w10 + px[p11] * w11;
        g = px[p00 + 1] * w00 + px[p01 + 1] * w01 + px[p10 + 1] * w10 + px[p11 + 1] * w11;
        b = px[p00 + 2] * w00 + px[p01 + 2] * w01 + px[p10 + 2] * w10 + px[p11 + 2] * w11;
        wet = px[p00 + 3];
      } else { r = fr; g = fg; b = fb; }
      // le bord d'une géante s'assombrit : on y voit à travers plus d'épaisseur de brume
      const sh = (0.03 + 1.12 * lit) * (gas ? 0.62 + 0.38 * nz : 1);
      r *= sh; g *= sh; b *= sh;
      if (wet && lit > 0) {
        let s = nx * Hx + ny * Hy + nz * Hz;
        if (s > 0.8) { s *= s; s *= s; s *= s; s *= s; s *= s; const sp = s * wet * 0.9 * Math.min(1, lit * 3); r += sp; g += sp * 0.96; b += sp * 0.88; }
      }
      if (city && lit < 0.3) { const c = city[i0]; if (c) { const nk = (1 - lit / 0.3) * c * 0.0036; r += 255 * nk; g += 178 * nk; b += 96 * nk; } }
      if (cloud) {
        let cu = G.col[k] - co + TW;
        if (cu < 0) cu += TW; else if (cu >= TW) cu -= TW;
        const c0 = cu | 0, fc = cu - c0, rr = (G.row[k] + 0.5 | 0) * TW, ca = (cloud[rr + c0] * (1 - fc) + cloud[rr + ((c0 + 1) & M)] * fc) * 0.0039;
        if (ca > 0.01) { const cs = 250 * (0.025 + 1.15 * lit); r += (cs - r) * ca; g += (cs - g) * ca; b += (cs * 1.02 - b) * ca; }
      }
      // l'atmosphère : un liseré de lumière diffusée, plus vif côté jour, qui déborde un peu dans la nuit
      const rim = 1 - nz, rim3 = rim * rim * rim, sc = rim3 * (dd > -0.35 ? Math.min(1, dd + 0.35) : 0) * 1.25;
      r += ar * sc; g += ag * sc; b += ab * sc;
      U[G.idx[k]] = (G.al[k] << 24) | ((b > 255 ? 255 : b) << 16) | ((g > 255 ? 255 : g) << 8) | (r > 255 ? 255 : r);
    }
    v.g.putImageData(v.im, 0, 0);
    v.f = engine.frame;
    v.ready = !!(T && T.ready);
  }
  resize(W, H);
  const twinkles = Array.from({ length: 60 }, () => ({ x: Math.random(), y: Math.random(), ph: Math.random() * TAU, sp: 0.6 + Math.random() * 2 }));

  // ——— Orbites
  function orbitInfo(p) {
    const dx = p.x - cx, dy = p.y - cy, r = Math.hypot(dx, dy);
    const v2 = p.vx * p.vx + p.vy * p.vy;
    const E = v2 / 2 - GM / r;
    if (E >= 0) return null;
    const a = -GM / (2 * E);
    return { a, T: TAU * Math.sqrt((a * a * a) / GM) };
  }
  // la hauteur de la note suit la période : une orbite rapide chante plus aigu
  function degreeFor(p) {
    const o = orbitInfo(p);
    if (!o) return 2;
    return clamp(Math.round(-Math.log2(o.T / 6) * 5) + 5, 0, 16);
  }

  function makePlanet(x, y, vx, vy) {
    const r = 3.5 + Math.random() * 4.5;
    const dist = Math.hypot(x - cx, y - cy);
    const hue = (200 + (dist / Math.min(W, H)) * 300 + Math.random() * 40) % 360;
    return { x, y, vx, vy, r, m: r * r * r * 0.0000045, c: hslToRgb(hue, 70, 66), trail: new Float32Array(TRAIL * 2), ti: 0, tn: 0, born: engine.t, side: Math.sign(x - cx) || 1, flash: 0, ring: Math.random() < 0.2 };
  }
  function addPlanet(x, y, vx, vy) {
    const p = makePlanet(x, y, vx, vy);
    planets.push(p);
    neuf = null;
    audio.note(degreeFor(p), { type: 'glass', vel: 0.1, dur: 2.2, pan: ((x - cx) / W) * 2 });
    return p;
  }
  // tous les mondes : ceux qui tournent, et ceux qui rentrent dans l'étoile ou en sortent
  function worlds() { return rebirth ? planets.concat(rebirth.fly.map(f => f.p)) : planets; }
  // la traînée garde les dernières positions
  function mark(p) {
    if (!engine.tick) return;
    p.trail[p.ti * 2] = p.x; p.trail[p.ti * 2 + 1] = p.y;
    p.ti = (p.ti + 1) % TRAIL; p.tn = Math.min(TRAIL, p.tn + 1);
  }

  function accel(px, py, self) {
    const dx = cx - px, dy = cy - py;
    const d2 = dx * dx + dy * dy + EPS2, inv = GM / (d2 * Math.sqrt(d2));
    let ax = dx * inv, ay = dy * inv;
    for (const o of planets) {
      if (o === self || o.dead) continue;
      const ex = o.x - px, ey = o.y - py;
      const e2 = ex * ex + ey * ey + EPS2, k = (GM * o.m) / (e2 * Math.sqrt(e2));
      ax += ex * k; ay += ey * k;
    }
    return [ax, ay];
  }

  function stepPlanets(dt) {
    const n = 4, h = dt / n;
    for (let s = 0; s < n; s++) {
      // saute-mouton (leapfrog) : stable sur des milliers d'orbites
      for (const p of planets) { const [ax, ay] = accel(p.x, p.y, p); p.vx += ax * h * 0.5; p.vy += ay * h * 0.5; }
      for (const p of planets) { p.px = p.x; p.py = p.y; p.x += p.vx * h; p.y += p.vy * h; }
      for (const p of planets) { const [ax, ay] = accel(p.x, p.y, p); p.vx += ax * h * 0.5; p.vy += ay * h * 0.5; }
      for (const p of planets) {
        // le méridien : la demi-droite qui monte de l'étoile. Chaque passage sonne.
        if (p.y < cy && p.py < cy && Math.sign(p.x - cx) !== Math.sign(p.px - cx)) {
          p.flash = 1;
          meridianGlow = 1;
          audio.note(degreeFor(p), { type: 'bell', vel: clamp(0.06 + p.r * 0.012, 0.06, 0.16), dur: 2.6, send: 0.45 });
          for (let k = 0; k < 6; k++) sparks.push({ x: p.x, y: p.y, vx: (Math.random() - 0.5) * 60, vy: (Math.random() - 0.5) * 60, c: p.c, age: 0, life: 0.8 });
        }
      }
    }
    // collisions : fusion entre planètes, absorption par l'étoile, fuite au loin
    for (const p of planets) {
      if (p.dead) continue;
      const d = Math.hypot(p.x - cx, p.y - cy);
      if (d < starR * 0.9) {
        p.dead = true;
        starPulse = 1;
        audio.noise({ freq: 300, q: 0.8, dur: 1.2, vel: 0.12, type: 'lowpass', sweep: 4 });
        for (let k = 0; k < 24; k++) { const a = Math.random() * TAU; sparks.push({ x: cx, y: cy, vx: Math.cos(a) * 140, vy: Math.sin(a) * 140, c: [255, 220, 160], age: 0, life: 1.2 }); }
      } else if (d > Math.max(W, H) * 2.2) p.dead = true;
    }
    for (let i = 0; i < planets.length; i++) {
      const a = planets[i];
      if (a.dead) continue;
      for (let j = i + 1; j < planets.length; j++) {
        const b = planets[j];
        if (b.dead) continue;
        if (Math.hypot(a.x - b.x, a.y - b.y) < (a.r + b.r) * 0.85) {
          const m = a.m + b.m;
          a.vx = (a.vx * a.m + b.vx * b.m) / m; a.vy = (a.vy * a.m + b.vy * b.m) / m;
          a.x = (a.x * a.m + b.x * b.m) / m; a.y = (a.y * a.m + b.y * b.m) / m;
          a.r = Math.cbrt(a.r ** 3 + b.r ** 3); a.m = m; a.tex = null;
          b.dead = true;
          audio.note(degreeFor(a) - 5, { type: 'pluck', vel: 0.2, dur: 1.4, oct: -1 });
          for (let k = 0; k < 16; k++) { const ang = Math.random() * TAU; sparks.push({ x: a.x, y: a.y, vx: Math.cos(ang) * 90, vy: Math.sin(ang) * 90, c: a.c, age: 0, life: 1 }); }
        }
      }
    }
    for (let i = planets.length - 1; i >= 0; i--) if (planets[i].dead) planets.splice(i, 1);
    for (const p of planets) mark(p);
  }

  // ——— Recommencer : les mondes rentrent un à un dans l'étoile, en spirale ; elle s'embrase, et trois autres en sortent
  // pour rejoindre leur orbite. Si le ciel est déjà neuf, l'étoile reste seule.
  function reset() {
    if (rebirth) return null;
    const kept = planets.map(p => ({ ...p, trail: p.trail.slice() })), was = neuf, alone = neuf === 'ciel' && planets.length > 0;
    dance = null; aim = null; links.length = 0;
    const list = [...planets].sort((a, b) => Math.hypot(a.x - cx, a.y - cy) - Math.hypot(b.x - cx, b.y - cy)), gap = Math.min(0.12, 0.9 / list.length);
    rebirth = { t: 0, queue: list.map((p, i) => ({ p, at: i * gap })), fly: [], born: !alone, n: 0 };
    neuf = alone ? 'vide' : 'ciel';
    audio.noise({ freq: 260, q: 0.7, dur: 2.2, vel: 0.1, type: 'lowpass', sweep: 3 });
    return {
      title: alone ? 'Une étoile, et rien d\'autre' : 'Le ciel du premier soir',
      more: alone ? 'À toi de lancer les mondes.' : 'Encore une fois : l\'étoile seule.',
      undo() { rebirth = null; dance = null; neuf = was; links.length = 0; planets.splice(0, planets.length, ...kept); },
    };
  }
  function stepRebirth(dt) {
    const b = rebirth;
    b.t += dt;
    while (b.queue.length && b.t >= b.queue[0].at) {
      const { p } = b.queue.shift(), i = planets.indexOf(p);
      if (i < 0) continue;
      planets.splice(i, 1);
      const dx = p.x - cx, dy = p.y - cy, r = Math.hypot(dx, dy) || 1;
      b.fly.push({ p, t: 0, dur: 1.2, a: Math.atan2(dy, dx), r, w: clamp((dx * p.vy - dy * p.vx) / (r * r), -6, 6), out: false });
    }
    for (let i = b.fly.length - 1; i >= 0; i--) {
      const f = b.fly[i], p = f.p, k = Math.min(1, (f.t += dt) / f.dur), u = 1 - k, s = Math.sign(f.w) || 1;
      // à l'aller, l'angle part à la vitesse de l'orbite puis s'emballe ; au retour il s'apaise jusqu'à elle
      const r = f.out ? lerp(f.r, starR, u * u * u) : f.r * (1 - k * k * k), a = f.out ? f.a - f.w * f.dur * u - s * 1.6 * u * u : f.a + f.w * f.dur * k + s * 2.8 * k * k * k;
      p.x = cx + Math.cos(a) * r; p.y = cy + Math.sin(a) * r;
      mark(p);
      if (k < 1) continue;
      b.fly.splice(i, 1);
      if (f.out) {
        p.vx = -Math.sin(a) * f.w * r; p.vy = Math.cos(a) * f.w * r;
        planets.push(p);
        audio.note(degreeFor(p), { type: 'glass', vel: 0.09, dur: 2.4, send: 0.5, pan: ((p.x - cx) / W) * 2 });
      } else {
        starPulse = Math.max(starPulse, 0.8);
        if (b.n++ < 8) audio.note(9 - b.n, { type: 'bell', vel: 0.05, dur: 1.8, oct: -1, send: 0.5 });
        for (let j = 0; j < 8; j++) { const g = Math.random() * TAU; sparks.push({ x: cx, y: cy, vx: Math.cos(g) * 120, vy: Math.sin(g) * 120, c: p.c, age: 0, life: 0.9 }); }
      }
    }
    if (b.queue.length || b.fly.length) return;
    if (!b.born) { rebirth = null; return; }
    b.born = false;
    starPulse = 1.8;
    for (const o of firstWorlds()) {
      const p = makePlanet(o.x, o.y, o.vx, o.vy), r = Math.hypot(o.x - cx, o.y - cy);
      p.given = true; p.born -= 30;
      p.x = cx; p.y = cy;
      b.fly.push({ p, t: 0, dur: 1.5, a: Math.atan2(o.y - cy, o.x - cx), r, w: Math.hypot(o.vx, o.vy) / r, out: true });
    }
  }

  // Comètes : de longues ellipses, une queue toujours tournée à l'opposé de l'étoile
  function spawnComet() {
    const a = Math.random() * TAU, r = Math.max(W, H) * 0.75;
    const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r;
    const vEsc = Math.sqrt((2 * GM) / r) * 0.93;
    const inward = a + Math.PI + (Math.random() < 0.5 ? -1 : 1) * (0.12 + Math.random() * 0.15);
    comets.push({ x, y, vx: Math.cos(inward) * vEsc, vy: Math.sin(inward) * vEsc, age: 0 });
  }

  // ——— La danse en huit
  function startDance() {
    dance = { t: 0, b: [
      { x: EIGHT.x, y: EIGHT.y, vx: -EIGHT.vx / 2, vy: -EIGHT.vy / 2 },
      { x: -EIGHT.x, y: -EIGHT.y, vx: -EIGHT.vx / 2, vy: -EIGHT.vy / 2 },
      { x: 0, y: 0, vx: EIGHT.vx, vy: EIGHT.vy },
    ].map((b, i) => ({ ...b, trail: [], c: [[255, 210, 140], [160, 200, 255], [255, 160, 210]][i], side: 0 })), S: Math.min(W, H) * 0.3 };
    secrets.find('huit');
    audio.noise({ freq: 200, q: 0.7, dur: 2.5, vel: 0.14, type: 'lowpass', sweep: 6 });
  }
  function stepDance(dt) {
    const d = dance;
    d.t += dt;
    const speed = EIGHT.T / 7; // un tour de huit en 7 secondes
    const n = 12, h = (dt * speed) / n;
    const acc = (b, others) => {
      let ax = 0, ay = 0;
      for (const o of others) { const dx = o.x - b.x, dy = o.y - b.y, r2 = dx * dx + dy * dy, k = 1 / (r2 * Math.sqrt(r2)); ax += dx * k; ay += dy * k; }
      return [ax, ay];
    };
    for (let s = 0; s < n; s++) {
      for (const b of d.b) { const [ax, ay] = acc(b, d.b.filter(o => o !== b)); b.vx += ax * h * 0.5; b.vy += ay * h * 0.5; }
      for (const b of d.b) { b.ox = b.x; b.x += b.vx * h; b.y += b.vy * h; }
      for (const b of d.b) { const [ax, ay] = acc(b, d.b.filter(o => o !== b)); b.vx += ax * h * 0.5; b.vy += ay * h * 0.5; }
    }
    d.b.forEach((b, i) => {
      if (Math.sign(b.x) !== Math.sign(b.ox) && b.ox !== undefined) audio.note([0, 4, 7][i] + (b.y < 0 ? 5 : 0), { type: 'bell', vel: 0.1, dur: 2.4, pan: 0 });
      b.trail.push(cx + b.x * d.S, cy + b.y * d.S);
      if (b.trail.length > 360) b.trail.splice(0, 2);
    });
    if (d.t > 30) { dance = null; starPulse = 1.5; audio.note(0, { type: 'soft', vel: 0.14, dur: 4, oct: -1 }); }
  }

  // ——— Évolution
  function update(dt, t) {
    if (dance) stepDance(dt);
    else {
      stepPlanets(dt);
      nextComet -= dt;
      if (nextComet <= 0) { spawnComet(); nextComet = 40 + Math.random() * 30; }
    }
    if (rebirth) stepRebirth(dt);
    for (let i = comets.length - 1; i >= 0; i--) {
      const c = comets[i];
      c.age += dt;
      for (let s = 0; s < 4; s++) {
        const h = dt / 4, dx = cx - c.x, dy = cy - c.y, d2 = dx * dx + dy * dy + EPS2, k = GM / (d2 * Math.sqrt(d2));
        c.vx += dx * k * h; c.vy += dy * k * h; c.x += c.vx * h; c.y += c.vy * h;
      }
      if (c.age > 6 && Math.hypot(c.x - cx, c.y - cy) > Math.max(W, H)) comets.splice(i, 1);
    }
    for (let i = sparks.length - 1; i >= 0; i--) {
      const s = sparks[i];
      s.age += dt; s.x += s.vx * dt; s.y += s.vy * dt; s.vx *= Math.pow(0.3, dt); s.vy *= Math.pow(0.3, dt);
      if (s.age > s.life) sparks.splice(i, 1);
    }
    for (const p of planets) p.flash = Math.max(0, p.flash - dt * 1.5);
    starPulse = Math.max(0, starPulse - dt * 0.8);
    meridianGlow = Math.max(0, meridianGlow - dt * 1.2);

    // le septième ciel, et les résonances
    const bound = planets.filter(p => orbitInfo(p));
    if (bound.length !== lastCount) {
      lastCount = bound.length;
      api.label(bound.length ? `${bound.length} monde${bound.length > 1 ? 's' : ''} en orbite` : 'le ciel attend');
    }
    if (bound.length >= 7) secrets.find('septieme');
    if (!resonanceFound && bound.length >= 2 && engine.frame % 20 === 0) {
      const info = bound.map(p => ({ p, o: orbitInfo(p) })).filter(x => engine.t - x.p.born > x.o.T * 1.5);
      for (let i = 0; i < info.length && !resonanceFound; i++) for (let j = i + 1; j < info.length; j++) {
        if (info[i].p.given && info[j].p.given) continue;
        const r = Math.max(info[i].o.T, info[j].o.T) / Math.min(info[i].o.T, info[j].o.T);
        if (Math.abs(r - 2) < 0.04 || Math.abs(r - 1.5) < 0.03) {
          resonanceFound = true;
          links.push({ a: info[i].p, b: info[j].p, age: 0 });
          secrets.find('resonance');
          break;
        }
      }
    }
    for (let i = links.length - 1; i >= 0; i--) { links[i].age += dt; if (links[i].age > 8) links.splice(i, 1); }
  }

  // ——— Dessin
  function draw(ctx, t) {
    blit(ctx, sky);
    ctx.globalCompositeOperation = 'lighter';
    for (const s of twinkles) {
      const a = Math.pow(Math.max(0, Math.sin(t * s.sp + s.ph)), 6);
      if (a > 0.05) drawGlow(ctx, glow([220, 230, 255], 8), s.x * W, s.y * H, 4, a * 0.8);
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;

    // le méridien
    const mg = ctx.createLinearGradient(cx, cy, cx, 0);
    mg.addColorStop(0, `rgba(255,220,170,${0.18 + meridianGlow * 0.4})`);
    mg.addColorStop(1, 'rgba(255,220,170,0)');
    ctx.strokeStyle = mg;
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(cx, cy - starR * 1.6); ctx.lineTo(cx, 0); ctx.stroke();

    // traînées (pendant la danse, le ciel retient son souffle : les planètes s'effacent)
    const all = worlds();
    for (const p of all) {
      if (p.tn < 2 || dance) continue;
      const step = 40;
      ctx.globalCompositeOperation = 'lighter';
      for (let s = 0; s < p.tn - 1; s += step) {
        const k = 1 - s / TRAIL, a = k * k * 0.5;
        ctx.strokeStyle = rgba(p.c, a);
        ctx.lineWidth = 0.8 + k * 1.4;
        ctx.beginPath();
        for (let k = s; k <= Math.min(p.tn - 1, s + step); k++) {
          const idx = ((p.ti - 1 - k) % TRAIL + TRAIL) % TRAIL;
          const x = p.trail[idx * 2], y = p.trail[idx * 2 + 1];
          if (k === s) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
      ctx.globalCompositeOperation = 'source-over';
    }
    for (const l of links) {
      const k = 1 - l.age / 8;
      ctx.strokeStyle = `rgba(255,214,120,${0.6 * k})`;
      ctx.setLineDash([4, 6]);
      ctx.beginPath(); ctx.moveTo(l.a.x, l.a.y); ctx.lineTo(l.b.x, l.b.y); ctx.stroke();
      ctx.setLineDash([]);
    }

    if (dance) drawDance(ctx, t);
    else drawStar(ctx, t);

    // planètes : leur surface qui tourne, la nuit tournée à l'opposé de l'étoile, une lueur d'atmosphère, des anneaux
    rowBudget = engine.quality >= 0.9 ? 12 : 6;
    if (!dance && all.length) {
      // la surface d'un monde tourne lentement : recalculée une image sur deux (trois si l'appareil peine), et jamais plus
      // de six mondes par image, à tour de rôle — le ciel peut se remplir sans que le dessin s'alourdisse
      const hi = engine.quality >= 0.9, every = hi ? 2 : 3, n = all.length, s0 = engine.frame % n;
      let budget = hi ? 6 : 4;
      for (let j = 0; j < n && budget > 0; j++) {
        const p = all[(s0 + j) % n];
        if (p.view && p.tex && engine.frame - p.view.f >= every) { renderPlanet(p, t, planetS(p)); budget--; }
      }
      for (const p of all) drawPlanet(ctx, p, t);
    }
    // comètes
    for (const c of comets) {
      const dx = c.x - cx, dy = c.y - cy, d = Math.hypot(dx, dy) || 1;
      const L = clamp(26000 / d, 20, 220);
      const g = ctx.createLinearGradient(c.x, c.y, c.x + (dx / d) * L, c.y + (dy / d) * L);
      g.addColorStop(0, 'rgba(200,235,255,0.75)');
      g.addColorStop(1, 'rgba(200,235,255,0)');
      ctx.strokeStyle = g;
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(c.x, c.y); ctx.lineTo(c.x + (dx / d) * L, c.y + (dy / d) * L); ctx.stroke();
      ctx.globalCompositeOperation = 'lighter';
      drawGlow(ctx, glow([210, 240, 255], 16), c.x, c.y, 9, 0.9);
      ctx.globalCompositeOperation = 'source-over';
    }
    ctx.globalCompositeOperation = 'lighter';
    for (const s of sparks) drawGlow(ctx, glow(s.c.map(Math.round), 12), s.x, s.y, 4, 1 - s.age / s.life);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;

    // la visée : flèche et trajectoire prédite
    if (aim && aim.active) drawAim(ctx);
  }

  let rowBudget = 0;
  const planetS = p => clamp(Math.ceil((4 * p.r * engine.dpr * (engine.dpr > 1.5 ? 0.75 : 1)) / 8) * 8, 16, engine.quality >= 0.9 ? 72 : 48);
  function drawPlanet(ctx, p, t) {
    const R = p.r * 2;
    if (!p.tex) p.tex = planetTex(p);
    if (!p.tex.ready && rowBudget > 0) { const n = Math.min(rowBudget, TH - p.tex.rows); paintRows(p.tex, n); rowBudget -= n; }
    ctx.globalCompositeOperation = 'lighter';
    drawGlow(ctx, glow(p.c.map(Math.round), 32), p.x, p.y, R * (2.2 + p.flash * 3), 0.13 + p.flash * 0.6);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    const ra = -0.4;
    if (p.ring) drawRing(ctx, p, R, ra, false);
    // une surface neuve (première image, taille changée, carte achevée) se calcule tout de suite ; sinon elle suit la planète
    const S = planetS(p);
    if (!p.view || p.view.S !== S || p.view.ready !== p.tex.ready) renderPlanet(p, t, S);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(p.view.c, p.x - R, p.y - R, 2 * R, 2 * R);
    if (p.ring) drawRing(ctx, p, R, ra, true);
  }
  // les anneaux : la moitié de derrière passe sous la planète, celle de devant par-dessus
  function drawRing(ctx, p, R, ra, front) {
    ctx.save();
    ctx.translate(p.x, p.y); ctx.rotate(ra);
    ctx.beginPath();
    if (front) ctx.rect(-R * 3, 0, R * 6, R * 3); else ctx.rect(-R * 3, -R * 3, R * 6, R * 3);
    ctx.clip();
    for (const [k, w, a] of [[2.05, 1.6, 0.55], [1.75, 1, 0.35], [2.35, 0.8, 0.28]]) {
      ctx.strokeStyle = rgba(p.c.map(v => Math.min(255, v * 0.8 + 50)), a);
      ctx.lineWidth = w;
      ctx.beginPath(); ctx.ellipse(0, 0, R * k, R * k * 0.3, 0, 0, TAU); ctx.stroke();
    }
    ctx.restore();
  }

  function drawStar(ctx, t) {
    ctx.globalCompositeOperation = 'lighter';
    drawGlow(ctx, glow([255, 170, 90], 64), cx, cy, starR * 14, 0.22 + starPulse * 0.3);
    drawGlow(ctx, glow([255, 220, 160], 48), cx, cy, starR * 5, 0.6 + starPulse * 0.3);
    // couronne : des rayons qui frémissent
    ctx.strokeStyle = 'rgba(255,210,150,0.10)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let i = 0; i < 28; i++) {
      const a = (i / 28) * TAU + t * 0.03;
      const L = starR * (1.8 + 1.6 * (0.5 + 0.5 * noise.n2(i * 0.7, t * 0.3)));
      ctx.moveTo(cx + Math.cos(a) * starR * 1.1, cy + Math.sin(a) * starR * 1.1);
      ctx.lineTo(cx + Math.cos(a) * L, cy + Math.sin(a) * L);
    }
    ctx.stroke();
    drawGlow(ctx, glow([255, 252, 240], 24), cx, cy, starR * 1.5, 1);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
  }

  function drawDance(ctx, t) {
    const d = dance;
    d.b.forEach(b => {
      ctx.strokeStyle = rgba(b.c, 0.5);
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      for (let i = 0; i < b.trail.length; i += 2) { if (i) ctx.lineTo(b.trail[i], b.trail[i + 1]); else ctx.moveTo(b.trail[i], b.trail[i + 1]); }
      ctx.stroke();
    });
    ctx.globalCompositeOperation = 'lighter';
    const fade = Math.min(1, d.t / 1.5) * (d.t > 28 ? (30 - d.t) / 2 : 1);
    d.b.forEach(b => {
      const x = cx + b.x * d.S, y = cy + b.y * d.S;
      drawGlow(ctx, glow(b.c, 48), x, y, starR * 6, 0.5 * fade);
      drawGlow(ctx, glow([255, 252, 240], 24), x, y, starR * 1.3, fade);
    });
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
  }

  function aimVelocity() { return [(aim.x - aim.sx) * 1.5, (aim.y - aim.sy) * 1.5]; }
  function drawAim(ctx) {
    const [vx, vy] = aimVelocity();
    ctx.strokeStyle = 'rgba(255,230,190,0.75)';
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(aim.sx, aim.sy); ctx.lineTo(aim.x, aim.y); ctx.stroke();
    const a = Math.atan2(aim.y - aim.sy, aim.x - aim.sx);
    ctx.beginPath();
    ctx.moveTo(aim.x, aim.y);
    ctx.lineTo(aim.x - Math.cos(a - 0.4) * 10, aim.y - Math.sin(a - 0.4) * 10);
    ctx.moveTo(aim.x, aim.y);
    ctx.lineTo(aim.x - Math.cos(a + 0.4) * 10, aim.y - Math.sin(a + 0.4) * 10);
    ctx.stroke();
    // trajectoire prédite, avec la seule étoile
    let x = aim.sx, y = aim.sy, ux = vx, uy = vy;
    const h = 1 / 60;
    ctx.fillStyle = 'rgba(255,230,190,0.55)';
    for (let i = 0; i < 360; i++) {
      for (let s = 0; s < 2; s++) {
        const dx = cx - x, dy = cy - y, d2 = dx * dx + dy * dy + EPS2, k = GM / (d2 * Math.sqrt(d2));
        ux += dx * k * h / 2; uy += dy * k * h / 2; x += ux * h / 2; y += uy * h / 2;
      }
      if (Math.hypot(x - cx, y - cy) < starR) break;
      if (i % 4 === 0) { ctx.globalAlpha = 1 - i / 360; ctx.fillRect(x - 1, y - 1, 2, 2); }
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'lighter';
    drawGlow(ctx, glow([255, 230, 190], 16), aim.sx, aim.sy, 8, 0.9);
    ctx.globalCompositeOperation = 'source-over';
  }

  // ——— Gestes
  const onStar = (x, y) => Math.hypot(x - cx, y - cy) < starR * 2.6;
  function down(p) {
    if (dance || onStar(p.x, p.y)) return;
    aim = { sx: p.x, sy: p.y, x: p.x, y: p.y, active: false, id: p.id };
  }
  function move(p) {
    if (!aim || p.id !== aim.id) return;
    aim.x = p.x; aim.y = p.y;
    if (Math.hypot(aim.x - aim.sx, aim.y - aim.sy) > 14) aim.active = true;
  }
  function up(p) {
    if (!aim || p.id !== aim.id) return;
    if (aim.active) { const [vx, vy] = aimVelocity(); addPlanet(aim.sx, aim.sy, vx, vy); }
    aim = null;
  }
  function tap(p) {
    const t = engine.t;
    if (dance) return;
    if (onStar(p.x, p.y)) {
      starTaps = starTaps.filter(x => t - x < 2.2);
      starTaps.push(t);
      starPulse = 1;
      audio.note(starTaps.length * 2, { type: 'bell', vel: 0.12, dur: 2.5, oct: -1 });
      if (starTaps.length >= 3) { starTaps = []; startDance(); }
      return;
    }
    // une orbite parfaite : la vitesse circulaire, perpendiculaire au rayon
    const dx = p.x - cx, dy = p.y - cy, r = Math.hypot(dx, dy);
    if (r < starR * 3) return;
    const v = Math.sqrt(GM / r) * (0.97 + Math.random() * 0.06);
    addPlanet(p.x, p.y, (-dy / r) * v, (dx / r) * v);
  }

  // le ciel se souvient des mondes que tu y as lancés (positions et vitesses rapportées à l'orbite de référence)
  const saved = api.memory?.get('spheres');
  if (saved && Array.isArray(saved.planets) && saved.planets.length) {
    const k = r0();
    for (const o of saved.planets.slice(0, 24)) {
      if (![o.u, o.v, o.a, o.b, o.r].every(Number.isFinite)) continue;
      planets.push({ x: cx + o.u * k, y: cy + o.v * k, vx: o.a * k, vy: o.b * k, r: o.r, m: o.r * o.r * o.r * 0.0000045, c: o.c, trail: new Float32Array(TRAIL * 2), ti: 0, tn: 0, born: engine.t - 30, side: Math.sign(o.u) || 1, flash: 0, ring: !!o.ring, given: !!o.given });
    }
  }
  // sinon, un ciel déjà habité à l'arrivée : trois mondes sur des orbites différentes
  function firstWorlds() {
    return [0.5, 0.78, 1.15].map((k, i) => {
      const r = r0() * k, a = i * 2.1 + 0.4, v = Math.sqrt(GM / r) * (0.95 + i * 0.04);
      return { x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r, vx: -Math.sin(a) * v, vy: Math.cos(a) * v };
    });
  }
  if (!planets.length) {
    for (const o of firstWorlds()) {
      const p = addPlanet(o.x, o.y, o.vx, o.vy);
      p.born -= 30;
      p.given = true; // ceux-là, le ciel les avait déjà : la résonance, c'est à toi de la trouver
    }
    neuf = 'ciel';
  }
  function save() {
    if (dance) return;
    if (rebirth) { api.memory?.set('spheres', null); return; }
    const k = r0(), rd = v => Math.round(v * 10000) / 10000;
    const kept = planets.filter(p => orbitInfo(p)).map(p => ({ u: rd((p.x - cx) / k), v: rd((p.y - cy) / k), a: rd(p.vx / k), b: rd(p.vy / k), r: rd(p.r), c: p.c.map(Math.round), ring: p.ring, given: !!p.given }));
    api.memory?.set('spheres', kept.length ? { planets: kept } : null);
  }

  return { resize, update, draw, tap, down, move, up, save, reset, words: { huit: () => { if (!dance) startDance(); } }, destroy() {} };
}
