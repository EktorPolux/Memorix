// Sève — la lumière. Autour de ce qui brille vraiment (la lune, un fruit, une flamme), l'air s'éclaire un peu : un halo large
// et très doux, comme à travers une brume légère. Rien d'autre ne change : le dessin garde sa netteté et ses noirs.
//
// Le monde est copié en tout petit, une image sur deux ; la carte graphique n'en garde que les lumières, les étale, et le
// halo se pose par-dessus, en transparence. L'appareil peine quand même ? Elle s'éteint doucement, et rien d'autre ne bouge.

// Pour chaque lieu : la force du halo, et la clarté à partir de laquelle une chose est une lumière. À l'Alchimie, le feu luit et
// le sable non ; à l'Envol, les lanternes et pas la neige. Le Musée n'en veut pas (on y regarde des œuvres), le Marais non plus
// (ses taches claires couvrent l'écran : ce serait un voile).
const LIEUX = {
  arbre: [1, 0.4], serre: [1.3, 0.4], bassin: [0.5, 0.5], spheres: [2, 0.38], marais: [0, 1], recif: [0.75, 0.45],
  flocons: [0.85, 0.5], etang: [0.8, 0.5], blob: [0.55, 0.5], alchimie: [2.2, 0.86], aurores: [1.1, 0.35], fourier: [1.7, 0.4],
  envol: [1.3, 0.6], darwin: [0.45, 0.6], champs: [0.8, 0.9], galerie: [0, 1], encre: [0.3, 0.5], racines: [1.7, 0.32],
};

const VS = `#version 300 es
in vec2 p; out vec2 v; void main(){ v = p*.5+.5; gl_Position = vec4(p,0.,1.); }`;
const HEAD = `#version 300 es
precision highp float; in vec2 v; out vec4 o; uniform sampler2D s; uniform vec2 px;`;
// Seules les lumières passent (un seuil très progressif), en lumière linéaire. Huit prises, pour qu'un point ne scintille pas.
const BRIGHT = HEAD + `uniform float seuil;
vec3 g(float x, float y){ vec3 c = texture(s, vec2(v.x, 1.-v.y) + vec2(x,y)*px).rgb; return c*c*smoothstep(seuil, min(seuil+.5, 1.02), max(c.r, max(c.g, c.b))); }
void main(){ o = vec4((g(-1.,-1.)+g(1.,-1.)+g(-1.,1.)+g(1.,1.))*.17 + (g(-3.,0.)+g(3.,0.)+g(0.,-3.)+g(0.,3.))*.08, 1.); }`;
// Étaler : de plus en plus petit, puis on remonte en adoucissant à chaque étage.
const DOWN = HEAD + `
void main(){ o = (texture(s,v)*4. + texture(s,v+px) + texture(s,v-px) + texture(s,v+vec2(px.x,-px.y)) + texture(s,v-vec2(px.x,-px.y)))/8.; }`;
const UP = HEAD + `
void main(){ vec2 x = vec2(px.x,0.), y = vec2(0.,px.y);
  o = (texture(s,v-2.*x)+texture(s,v+2.*x)+texture(s,v-2.*y)+texture(s,v+2.*y) + 2.*(texture(s,v+x+y)+texture(s,v+x-y)+texture(s,v-x+y)+texture(s,v-x-y)))/12.; }`;
// Poser le halo : agrandi sans facettes (quatre prises, en spline), à peine pâli (la brume diffuse, elle ne teinte pas), et
// tramé, pour qu'aucun palier ne se voie dans le noir. Il entoure ce qui brille sans passer dessus : la lune garde ses mers.
const POSE = HEAD + `uniform float dose; uniform sampler2D clair;
vec3 doux(vec2 uv){ vec2 n = 1./px, q = uv*n-.5, f = fract(q), i = floor(q)+.5, f2 = f*f, f3 = f2*f, m = 1.-f;
  vec2 w1 = (4.-6.*f2+3.*f3)/6., w3 = f3/6., a = m*m*m/6.+w1, b = 1.-a, p = (i-1.+w1/a)*px, r = (i+1.+w3/b)*px;
  return a.y*(a.x*texture(s,p).rgb + b.x*texture(s,vec2(r.x,p.y)).rgb) + b.y*(a.x*texture(s,vec2(p.x,r.y)).rgb + b.x*texture(s,r).rgb); }
void main(){
  vec3 h = doux(v);
  h = mix(vec3(dot(h, vec3(.2126,.7152,.0722))), h, .88);
  vec3 c = texture(clair, v).rgb;
  h = dose*pow(1.-exp(-h*1.5), vec3(.84))*(1.-.6*smoothstep(.36, .9, max(c.r, max(c.g, c.b))));
  h = max(h + (fract(52.9829189*fract(dot(gl_FragCoord.xy, vec2(.06711056,.00583715))))-.5)/255., 0.);
  o = vec4(h, max(h.r, max(h.g, h.b))); }`;

// Le halo d'une toile, sur sa propre toile. Sans carte graphique digne de ce nom : null.
export function makeHalo(world, { soft = false } = {}) {
  const canvas = document.createElement('canvas'), small = document.createElement('canvas'), sctx = small.getContext('2d', { alpha: false });
  const gl = canvas.getContext('webgl2', { antialias: false, depth: false, stencil: false, powerPreference: 'low-power', failIfMajorPerformanceCaveat: !soft });
  if (!gl) return null;
  // une carte graphique simulée par le processeur coûterait bien plus cher que ce qu'elle apporte
  const masked = gl.getParameter(gl.RENDERER), info = /WebKit/.test(masked) && gl.getExtension('WEBGL_debug_renderer_info');
  if (!soft && /swiftshader|llvmpipe|softpipe|basic render/i.test(info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : masked)) return null;
  let P, src, L = [], ready = false, fresh = true, w0 = 0, h0 = 0;
  const shader = (type, text) => { const s = gl.createShader(type); gl.shaderSource(s, text); gl.compileShader(s); return s; };
  const program = text => {
    const p = gl.createProgram();
    gl.attachShader(p, shader(gl.VERTEX_SHADER, VS)); gl.attachShader(p, shader(gl.FRAGMENT_SHADER, text));
    gl.bindAttribLocation(p, 0, 'p'); gl.linkProgram(p);
    return { p };
  };
  const texture = () => {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
    return t;
  };
  // tout ce qui vit dans la carte graphique (à refaire si elle a dû nous oublier)
  function build() {
    L = []; w0 = h0 = 0; ready = false;
    if (!gl.getExtension('EXT_color_buffer_float') && !gl.getExtension('EXT_color_buffer_half_float')) return false;
    P = [BRIGHT, DOWN, UP, POSE].map(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    src = { t: texture() };
    return true;
  }
  // les programmes sont-ils bons ? On ne le demande qu'à la première image, bien plus tard : poser la question aussitôt ferait
  // attendre le monde pendant que la carte les compile
  function finish() {
    for (const x of P) {
      if (!gl.getProgramParameter(x.p, gl.LINK_STATUS)) return false;
      for (const name of ['px', 'dose', 'seuil', 'clair']) x[name] = gl.getUniformLocation(x.p, name);
    }
    return ready = true;
  }
  function size(w, h) {
    w0 = w; h0 = h; fresh = true;
    // le halo n'a pas de détail : un point de sa toile par point de l'écran suffit, moins sur les très grands
    const k = Math.min(1, Math.sqrt(1.1e6 / (w * h))), u = Math.max(2, Math.min(w, h) / 267);
    canvas.width = Math.round(w * k); canvas.height = Math.round(h * k);
    src.w = small.width = Math.round(w / u); src.h = small.height = Math.round(h / u);
    for (const l of L) { gl.deleteTexture(l.t); gl.deleteFramebuffer(l.f); }
    L = [];
    for (let i = 1; i <= 5; i++) {
      const l = { t: texture(), f: gl.createFramebuffer(), w: Math.max(2, src.w >> i), h: Math.max(2, src.h >> i) };
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, l.w, l.h, 0, gl.RGBA, gl.HALF_FLOAT, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, l.f);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, l.t, 0);
      L.push(l);
    }
  }
  function pass(prog, from, to) {
    gl.useProgram(prog.p);
    gl.bindFramebuffer(gl.FRAMEBUFFER, to ? to.f : null);
    gl.viewport(0, 0, to ? to.w : canvas.width, to ? to.h : canvas.height);
    gl.bindTexture(gl.TEXTURE_2D, from.t);
    gl.uniform2f(prog.px, 1 / from.w, 1 / from.h);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  // w, h : la taille de l'écran ; dose : la force du halo ; seuil : à partir de quelle clarté on est une lumière ; k : la part
  // de l'image neuve (le reste est le souvenir des précédentes : une flamme vacille, son halo respire). Faux si elle ne peut pas.
  function render(w, h, dose, seuil = 0.4, k = 1) {
    if (!ready && !finish()) return false;
    if (w !== w0 || h !== h0) size(w, h);
    sctx.drawImage(world, 0, 0, src.w, src.h);
    gl.bindTexture(gl.TEXTURE_2D, src.t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, small);
    gl.enable(gl.BLEND);
    gl.blendColor(0, 0, 0, fresh ? 1 : k);
    gl.blendFunc(gl.CONSTANT_ALPHA, gl.ONE_MINUS_CONSTANT_ALPHA);
    gl.useProgram(P[0].p);
    gl.uniform1f(P[0].seuil, seuil);
    pass(P[0], src, L[0]);
    fresh = false;
    gl.disable(gl.BLEND);
    for (let i = 1; i < L.length; i++) pass(P[1], L[i - 1], L[i]);
    // en remontant, chaque étage se mêle au plus large que lui, à parts presque égales. Moins, et le halo se serrerait en liseré
    // de néon ; plus, et il se diluerait en voile
    gl.enable(gl.BLEND);
    for (let i = L.length - 1; i > 1; i--) { gl.blendColor(0, 0, 0, i === L.length - 1 ? 0.5 : 0.6); pass(P[2], L[i], L[i - 1]); }
    gl.disable(gl.BLEND);
    gl.useProgram(P[3].p);
    gl.uniform1f(P[3].dose, dose);
    gl.uniform1i(P[3].clair, 1);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, L[0].t);
    gl.activeTexture(gl.TEXTURE0);
    pass(P[3], L[1], null);
    return true;
  }
  return build() ? { canvas, build, render, forget() { fresh = true; } } : null;
}

// La lumière du monde entier : posée sur la toile, dosée selon le lieu, et prête à s'effacer.
export function lumiere(engine) {
  const q = new URLSearchParams(location.search);
  // ?brut : pour comparer. Et qui demande plus de contraste n'a pas besoin de brume.
  if (q.has('brut') || matchMedia('(prefers-contrast: more)').matches) return;
  const soft = q.has('hq'), halo = makeHalo(engine.canvas, { soft }); // ?hq : même sans carte graphique, pour juger le rendu
  if (!halo) return;
  const { canvas } = halo, heavy = new Set(); // les lieux où l'appareil peine avec elle
  canvas.id = 'lumiere';
  canvas.setAttribute('aria-hidden', 'true');
  canvas.style.visibility = 'hidden';
  engine.canvas.after(canvas);
  let here = '', at = 0, last = 0, pace = 16.7, cost = 0, n = 0, level = 0, dose = 0, seuil = 0.5, sure = soft, lost = false, shown = false;
  canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); lost = true; });
  canvas.addEventListener('webglcontextrestored', () => { lost = !halo.build(); });

  engine.listeners.frame.push(() => {
    const now = performance.now(), ms = Math.min(now - last, 100), id = document.body.dataset.realm || '';
    last = now;
    if (id !== here) { here = id; at = now; pace = 16.7; }
    if (ms < 100) pace += (ms - pace) * 0.05;
    // la première fois, elle attend d'avoir vu l'appareil tenir sa cadence ; ensuite, elle est là dès l'arrivée
    if (!sure && now - at > 1500 && pace < 18.5) sure = true;
    // sous cinquante images par seconde, elle quitte ce lieu avant que le moteur ait à baisser la finesse du dessin ; au
    // troisième, elle n'insiste plus
    if (!soft && level > 0.5 && now - at > 2500 && pace > 19.8) { heavy.add(id); engine.remeasure(); }
    const [d, s] = LIEUX[id] || [0.7, 0.45], on = sure && !lost && !heavy.has(id) && heavy.size < 3;
    level += ((on ? 1 : 0) - level) * (1 - Math.exp(-ms / (on ? 900 : 300)));
    dose += (d - dose) * (1 - Math.exp(-ms / 250));
    seuil += (s - seuil) * (1 - Math.exp(-ms / 250));
    const show = !lost && level * dose > 0.012;
    if (show !== shown) { shown = show; canvas.style.visibility = show ? '' : 'hidden'; if (show) halo.forget(); }
    if (!show) return;
    // une image sur deux ; moins souvent si la copie coûte cher à cet appareil
    const every = cost > 5 ? 4 : cost > 2.5 ? 3 : 2;
    if (++n % every) return;
    if (!halo.render(engine.W, engine.H, level * dose, seuil, 1 - Math.exp(-ms * every / 110))) lost = true;
    cost += (performance.now() - now - cost) * 0.1;
  });
}
