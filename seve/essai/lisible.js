// À l'essai (?lisible) : les petites inscriptions peintes dans les tableaux grandissent aussi, dans le même encombrement.
const P = CanvasRenderingContext2D.prototype, font = Object.getOwnPropertyDescriptor(P, 'font'), space = Object.getOwnPropertyDescriptor(P, 'letterSpacing');
const grand = v => String(v).replace(/([\d.]+)px (?="DM Mono")/, (m, s) => (+s <= 11.5 ? (+s * 1.32).toFixed(1) + 'px ' : m)).replace(/([\d.]+)px (?="Cormorant)/, (m, s) => (+s <= 16 ? (+s * 1.22).toFixed(1) + 'px ' : m));
Object.defineProperty(P, 'font', { ...font, set(v) { font.set.call(this, grand(v)); } });
if (space) Object.defineProperty(P, 'letterSpacing', { ...space, set(v) { space.set.call(this, (parseFloat(v) * 0.42).toFixed(2) + 'px'); } });
const texte = P.fillText;
P.fillText = function (...a) {
  const f = this.fillStyle, m = typeof f === 'string' && /DM Mono/.test(this.font) && f.match(/^rgba\((\d+), (\d+), (\d+), ([\d.]+)\)$/);
  if (!m) return texte.apply(this, a);
  const x = +m[4], k = Math.min(1, Math.max(0, (x - 0.12) / 0.25)), y = Math.min(0.86, x + 0.36 * k * k * (3 - 2 * k));
  this.fillStyle = `rgba(${m[1]},${m[2]},${m[3]},${Math.max(x, y).toFixed(3)})`;
  texte.apply(this, a);
  this.fillStyle = f;
};
const l = document.createElement('link');
l.rel = 'stylesheet'; l.href = new URL('./lisible.css', import.meta.url).href;
document.head.append(l);
document.documentElement.classList.add('lisible');
