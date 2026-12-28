// À l'essai (?lentille dans l'adresse) : le monde peint dans le canvas passe une fois par la carte graphique, comme une
// image de film à l'étalonnage. Les lumières débordent un peu (un halo large, à peine chaud) sans jamais brûler ce qui est
// déjà clair, et un grain très fin efface les paliers des dégradés sombres. Chaque lieu a son dosage ; le Musée n'en veut
// pas. Si l'appareil ne suit pas, elle se retire d'elle-même et rien d'autre ne change.
const DOSE = { arbre: 0.8, serre: 1, bassin: 0.55, spheres: 0.9, marais: 0.2, recif: 0.8, flocons: 0.6, etang: 1, blob: 0.9, alchimie: 0.7, aurores: 0.9, fourier: 0.9, envol: 0.9, darwin: 0.8, champs: 0.8, galerie: 0, encre: 0.75, racines: 1 };
const VS = `#version 300 es
in vec2 p; out vec2 v; void main(){ v = p*.5+.5; gl_Position = vec4(p,0.,1.); }`;
const HEAD = `#version 300 es
precision highp float; in vec2 v; out vec4 o; uniform sampler2D s; uniform vec2 px;`;
// première réduction : seules les lumières passent (un seuil doux), pondérées pour qu'un point isolé ne scintille pas
const BRIGHT = HEAD + `
vec3 g(vec2 d){ vec3 c = texture(s, v+d*px).rgb; c *= c; float l = max(c.r, max(c.g, c.b)); float k = smoothstep(.16, .92, l); c *= k; return c / (1. + .6*l); }
void main(){ vec3 a = g(vec2(-1.,-1.))+g(vec2(1.,-1.))+g(vec2(-1.,1.))+g(vec2(1.,1.)); vec3 b = g(vec2(-3.,0.))+g(vec2(3.,0.))+g(vec2(0.,-3.))+g(vec2(0.,3.)); o = vec4(a*.17+b*.08, 1.); }`;
const DOWN = HEAD + `void main(){ vec3 c = texture(s,v).rgb*4.; c += texture(s,v+px*vec2(1.,1.)).rgb+texture(s,v+px*vec2(-1.,1.)).rgb+texture(s,v+px*vec2(1.,-1.)).rgb+texture(s,v+px*vec2(-1.,-1.)).rgb; o = vec4(c/8.,1.); }`;
const UP = HEAD + `uniform float k; void main(){ vec3 c = vec3(0.); c += texture(s,v+px*vec2(-2.,0.)).rgb+texture(s,v+px*vec2(2.,0.)).rgb+texture(s,v+px*vec2(0.,-2.)).rgb+texture(s,v+px*vec2(0.,2.)).rgb; c += 2.*(texture(s,v+px*vec2(-1.,1.)).rgb+texture(s,v+px*vec2(1.,1.)).rgb+texture(s,v+px*vec2(1.,-1.)).rgb+texture(s,v+px*vec2(-1.,-1.)).rgb); o = vec4(c/12.*k,1.); }`;
const FIN = HEAD + `uniform sampler2D b, w; uniform float t, force, ar;
float h(vec2 q){ vec3 r = fract(vec3(q.xyx)*vec3(.1031,.1030,.0973)); r += dot(r, r.yzx+33.33); return fract((r.x+r.y)*r.z); }
void main(){
  vec3 c = texture(s,v).rgb; c *= c;                                   // vers la lumière linéaire
  vec3 fin = texture(b,v).rgb, large = texture(w,v).rgb;
  vec3 halo = force*(fin*.42 + large*vec3(1.10,.95,.88)*.60);           // le halo, et sa frange à peine chaude
  float l = dot(c, vec3(.2126,.7152,.0722));
  c = 1.-(1.-c)*(1.-min(halo, .92));                                   // il se pose sans jamais brûler ce qui est déjà clair
  c = sqrt(max(c,0.));
  vec2 q = (v-.5)*vec2(ar,1.); c *= 1.-.10*smoothstep(.5,1.1,length(q));
  float n = h(gl_FragCoord.xy+fract(t)*vec2(431.,917.))+h(gl_FragCoord.xy*1.7+fract(t*1.3)*vec2(127.,311.))-1.;
  c += n*(.0055+.006*(1.-smoothstep(0.,.3,l)));                        // le grain : il efface les paliers des dégradés
  o = vec4(c,1.); }`;

// ou : le lieu où l'on est ; adieu : appelée si elle se retire
export function lentille(engine, ou, adieu = () => {}) {
  const c = document.createElement('canvas'); c.id = 'lentille';
  c.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:0';
  const gl = c.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, desynchronized: false, powerPreference: 'low-power' });
  if (!gl) return null;
  engine.canvas.after(c);
  const sh = (t, src) => { const s = gl.createShader(t); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
  const prog = fs => { const p = gl.createProgram(); gl.attachShader(p, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs)); gl.bindAttribLocation(p, 0, 'p'); gl.linkProgram(p); const u = {}; const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); for (let i = 0; i < n; i++) { const a = gl.getActiveUniform(p, i); u[a.name] = gl.getUniformLocation(p, a.name); } return { p, u }; };
  const P = { bright: prog(BRIGHT), down: prog(DOWN), up: prog(UP), fin: prog(FIN) };
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const hf = gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float');
  const tex = (w, h) => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v); if (w) gl.texImage2D(gl.TEXTURE_2D, 0, hf ? gl.RGBA16F : gl.RGBA8, w, h, 0, gl.RGBA, hf ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE, null); return t; };
  const src = tex(); let L = [], W = 0, H = 0;
  const target = (w, h) => { const t = tex(w, h), f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0); return { t, f, w, h }; };
  function size() { for (const x of L) { gl.deleteTexture(x.t); gl.deleteFramebuffer(x.f); } L = []; W = c.width = engine.canvas.width; H = c.height = engine.canvas.height; let w = W, h = H; for (let i = 0; i < 6; i++) { w = Math.max(2, i ? w >> 1 : w >> 2); h = Math.max(2, i ? h >> 1 : h >> 2); L.push(target(w, h)); } }
  const pass = (pr, from, to, blend) => { gl.useProgram(pr.p); gl.bindFramebuffer(gl.FRAMEBUFFER, to ? to.f : null); gl.viewport(0, 0, to ? to.w : W, to ? to.h : H); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, from.t); gl.uniform1i(pr.u.s, 0); if (pr.u.px) gl.uniform2f(pr.u.px, 1 / from.w, 1 / from.h); if (blend) { gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); } else gl.disable(gl.BLEND); };
  const draw = () => gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  const hq = new URLSearchParams(location.search).has('hq'); // ?hq : pour juger le rendu sans carte graphique
  const lourds = new Set(); // les lieux où l'appareil peine avec elle
  let lent = 1 / 60, depuis = 0, lieu = null;
  function retire(pourquoi) { const i = engine.listeners.frame.indexOf(render); if (i >= 0) engine.listeners.frame.splice(i, 1); c.remove(); adieu(pourquoi); }
  c.addEventListener('webglcontextlost', () => retire('perdue'));
  function render(dt, t) {
    const id = ou(), dose = lourds.has(id) ? 0 : DOSE[id] ?? 0.8;
    if (id !== lieu || document.body.classList.contains('pre')) { lieu = id; lent = 1 / 60; depuis = performance.now(); }
    // le musée n'en veut pas : on montre les œuvres telles quelles, et la carte graphique se repose
    c.style.visibility = dose ? '' : 'hidden';
    if (!dose) return;
    // la cadence, deux secondes après l'arrivée : sous quarante images par seconde, elle se retire de ce lieu (avant que le
    // moteur, lui, n'ait à baisser la finesse du dessin) ; au troisième, pour de bon
    lent += (dt - lent) * 0.06;
    if (lent > 0.025 && !hq && performance.now() - depuis > 2200) { lourds.add(id); if (lourds.size > 2) retire('partout'); else adieu('ici'); return; }
    if (engine.canvas.width !== W || engine.canvas.height !== H) size();
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, src); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, engine.canvas);
    const S0 = { t: src, w: W, h: H };
    pass(P.bright, S0, L[0]); draw();
    for (let i = 1; i < L.length; i++) { pass(P.down, L[i - 1], L[i]); draw(); }
    // on remonte jusqu'au huitième : le halo large ; puis jusqu'au quart : le halo fin
    for (let i = L.length - 1; i > 1; i--) { pass(P.up, L[i], L[i - 1], true); gl.uniform1f(P.up.u.k, 0.9); draw(); }
    pass(P.fin, S0, null);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, L[0].t); gl.uniform1i(P.fin.u.b, 1);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, L[1].t); gl.uniform1i(P.fin.u.w, 2);
    gl.uniform1f(P.fin.u.t, Math.floor(t * 14) / 14 % 97); gl.uniform1f(P.fin.u.force, dose); gl.uniform1f(P.fin.u.ar, W / H);
    draw();
  }
  engine.listeners.frame.push(render);
  const st = document.createElement('style'); st.textContent = 'body.inverse #lentille{filter:invert(1) hue-rotate(180deg);}'; document.head.append(st);
  return { canvas: c, retire };
}
