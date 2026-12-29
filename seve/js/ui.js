// Sève — interface autour du canvas : notifications, carte de titre, carnet.
import { fr } from './engine.js';

const $ = id => document.getElementById(id);

export function toast({ kicker = 'Secret trouvé', title = '', text = '', ms = 7000 } = {}) {
  const box = $('toasts');
  if (!box) return;
  const el = document.createElement('div');
  el.className = 'toast';
  const k = document.createElement('p'); k.className = 'k'; k.textContent = '✦ ' + fr(kicker);
  const t = document.createElement('p'); t.className = 't'; t.textContent = fr(title);
  el.append(k, t);
  if (text) { const d = document.createElement('p'); d.className = 'd'; d.textContent = fr(text); el.append(d); }
  box.prepend(el);
  while (box.children.length > 3) box.lastChild.remove();
  el.shownAt = performance.now();
  setTimeout(() => fadeToast(el), ms + 5000); // le temps de lire, et de rêver un peu
}
function fadeToast(el) { el.classList.add('out'); setTimeout(() => el.remove(), 900); }
// on change de monde : les notifications déjà lues (plus de quatre secondes à l'écran) s'effacent
export function clearToasts() { for (const el of $('toasts').children) if (performance.now() - el.shownAt > 4000) fadeToast(el); }

export function setBadge(n, pop = false) {
  const b = $('secret-count');
  if (!b) return;
  b.textContent = n;
  if (pop) { b.classList.remove('pop'); void b.offsetWidth; b.classList.add('pop'); }
}

let tcTimer = 0, tcBox = null, tcAt = 0;
// la carte de titre recouvre-t-elle ce rectangle ? Un tableau s'en sert pour taire ce qu'il écrit dessous, le temps qu'on la lise
export const underTitle = (x0 = -1e9, y0 = -1e9, x1 = 1e9, y1 = 1e9) => !!tcBox && x1 > tcBox.left && x0 < tcBox.right && y1 > tcBox.top && y0 < tcBox.bottom;
function closeTitle() { tcBox = null; $('title-card').classList.remove('show'); }
export function titleCard(meta, { hold = 4200 } = {}) {
  const card = $('title-card');
  $('tc-kicker').textContent = fr(meta.kicker);
  $('tc-title').textContent = fr(meta.title);
  $('tc-sub').textContent = fr(meta.sub);
  $('tc-hint').replaceChildren(...(meta.hint || []).map(h => {
    const [verb, rest] = fr(h).split(' · ');
    const line = document.createElement('span'), b = document.createElement('b');
    b.textContent = verb;
    line.append(b);
    if (rest) line.append('\u00a0· ' + rest);
    return line;
  }));
  card.classList.add('show');
  tcBox = card.getBoundingClientRect(); tcAt = performance.now();
  clearTimeout(tcTimer);
  tcTimer = setTimeout(closeTitle, hold);
}
export function hideTitleCard() { clearTimeout(tcTimer); closeTitle(); }
// dès qu'on touche le tableau, elle s'efface (le « ? » la rappelle) ; pas tout de suite : ce serait la fin du geste qui l'a ouvert
export function skipTitleCard() { if (tcBox && performance.now() - tcAt > 900) hideTitleCard(); }

// le lieu, puis ce qui s'y passe ; sur un petit écran, il n'y a de place que pour le second (voir le style)
export function setRealmLabel(place, state = '') {
  const el = $('realm-label');
  if (!el) return;
  const a = document.createElement('span'), b = document.createElement('span');
  a.className = 'lieu'; a.textContent = fr(place) + (state ? ' · ' : '');
  b.textContent = fr(state);
  el.classList.toggle('etat', !!state);
  el.replaceChildren(a, b);
}

// Carnet de voyage : un souvenir en image de chaque lieu visité, ses secrets trouvés, et des indices pour les autres
export function renderCarnet({ realms, secrets, onGo, lockedText = 'scellé', souvenirs = {}, murmures = [] }) {
  const list = $('carnet-list');
  list.textContent = '';
  const ready = realms.filter(r => r.ready);
  const groups = [{ id: 'monde', title: 'Partout', kicker: 'Dans tout le monde', color: '#efe9ff', ready: true }, ...realms];
  let total = 0, got = 0;
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = fr(text); return e; };
  for (const g of groups) {
    const items = secrets.all().filter(s => s.realm === g.id);
    if (!g.ready && !items.length) continue;
    const visited = g.id === 'monde' || secrets.wasVisited(g.id);
    const block = el('section', 'realm-block');
    block.style.setProperty('--c', g.color);
    const card = el('div', 'realm-card');
    // la vignette : la photo du lieu, prise à ta dernière visite ; sinon un cadre qui attend
    const canGo = g.id !== 'monde' && g.ready && !g.locked;
    const thumb = el(canGo ? 'button' : 'div', 'thumb');
    if (canGo) {
      thumb.type = 'button';
      thumb.setAttribute('aria-label', (visited ? 'Retourner à ' : 'Découvrir ') + g.title);
      thumb.addEventListener('click', () => onGo(g.id));
    }
    const src = souvenirs[g.id];
    if (g.id === 'monde') { thumb.classList.add('emblem'); thumb.setAttribute('aria-hidden', 'true'); thumb.append(el('span', '', '✦')); }
    else if (g.locked) { thumb.classList.add('sealed'); thumb.append(el('span', '', 'scellé')); }
    else if (src) { const img = el('img'); img.src = src; img.alt = 'Souvenir : ' + g.title; img.decoding = 'async'; thumb.append(img); }
    else { thumb.classList.add(visited ? 'pale' : 'empty'); thumb.append(el('span', '', visited ? '' : '?')); }
    const meta = el('div', 'realm-meta');
    const found = items.filter(s => secrets.has(s.id)).length;
    meta.append(el('p', 'rk', g.kicker || ''));
    meta.append(el('h3', '', g.title));
    const line = el('p', 'rs', items.length ? `${found} / ${items.length} secret${items.length > 1 ? 's' : ''}` : '');
    meta.append(line);
    if (g.id !== 'monde') {
      if (g.locked) meta.append(el('span', 'soon', lockedText));
      else if (g.ready) {
        const go = el('button', 'go', visited ? 'Y retourner' : 'Découvrir');
        go.type = 'button';
        go.addEventListener('click', () => onGo(g.id));
        meta.append(go);
      } else meta.append(el('span', 'soon', 'pas encore mûr'));
    }
    card.append(thumb, meta);
    block.append(card);
    if (g.ready) {
      for (const s of items) {
        total++;
        const isFound = secrets.has(s.id);
        if (isFound) got++;
        const row = el('div', 'secret' + (isFound ? ' found' : ''));
        const body = el('div');
        body.append(el('p', 'n', isFound ? s.name : '???'), el('p', 'x', isFound ? s.text : s.hint));
        row.append(el('span', 's', isFound ? '✦' : '✧'), body);
        block.append(row);
      }
    }
    list.append(block);
  }
  // les murmures recueillis : ce que les tableaux t'ont dit quand tu les regardais sans les toucher
  const mb = el('section', 'realm-block murmures');
  mb.style.setProperty('--c', '#efe9ff');
  const mm = el('div', 'realm-meta');
  mm.append(el('p', 'rk', "Ce que les tableaux t'ont dit"), el('h3', '', 'Murmures'));
  mb.append(mm);
  if (!murmures.length) mb.append(el('p', 'vide', 'Reste un moment devant un tableau sans le toucher : il finira par murmurer.'));
  for (const m of murmures.slice(0, 14)) {
    const r = realms.find(x => x.id === m.r);
    const p = el('p', 'poeme');
    if (r) p.style.setProperty('--c', r.color);
    m.l.forEach((line, i) => { if (i) p.append(document.createElement('br')); p.append(fr(line)); });
    p.append(el('small', '', r ? r.title : ''));
    mb.append(p);
  }
  list.append(mb);
  const seen = ready.filter(r => secrets.wasVisited(r.id)).length;
  $('carnet-stats').textContent = [`✦ ${got} / ${total} secrets`, `${seen} / ${ready.length} lieux visités`].map(s => s.replace(/ /g, '\u00a0')).join(' · ');
  const bar = $('carnet-progress');
  if (bar) bar.style.setProperty('--k', total ? (got / total).toFixed(3) : 0);
}
