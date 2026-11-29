// Sève — les murmures. Qui contemple un tableau sans le toucher finit par l'entendre : il compose un petit poème,
// en trois vers, avec ses propres mots. Chaque vers peut suivre chacun des autres : 64 poèmes par lieu, jamais tout à fait
// les mêmes. Le carnet les recueille.

const V = {
  arbre: [
    ['la sève en silence', 'un fruit qui s\'allume', 'le vent dans la couronne', 'sous l\'écorce, un pouls'],
    ['monte jusqu\'aux mondes suspendus', 'chaque feuille se souvient d\'un geste', 'les esprits attendent que tu dormes', 'les racines se parlent dans le noir'],
    ['et tout recommence', 'la nuit s\'en souvient', 'un monde s\'éveille', 'rien ne se perd'],
  ],
  serre: [
    ['vers ta main, la liane', 'la vitre a des larmes', 'une graine attend', 'le printemps à tâtons'],
    ['cherche ce que la lumière oublie', 'chaque vrille enroule un peu de ciel', 'l\'hiver passe sans la réveiller', 'les feuilles comptent l\'angle d\'or'],
    ['puis elle fleurit', 'un pas, puis un autre', 'tout est patience', 'et la serre respire'],
  ],
  bassin: [
    ['six couleurs se fuient', 'au fond de la goutte', 'une règle, une seule', 'le premier vivant'],
    ['et se poursuivent sans se toucher', 'des mondes naissent et se défont', 's\'attirer, se fuir, recommencer', 'ne savait pas encore qu\'il vivait'],
    ['la vie fait le reste', 'sous ton microscope', 'c\'est déjà danser', 'nous en descendons'],
  ],
  spheres: [
    ['une planète passe', 'au méridien, une note', 'trois soleils en huit', 'Kepler écoutait'],
    ['et chante ce qu\'elle a parcouru', 'chaque orbite est une mesure', 'la gravité garde la cadence', 'des fractions tourner dans le noir'],
    ['puis elle revient', 'le ciel est un luth', 'sans jamais se perdre', 'il avait raison'],
  ],
  marais: [
    ['deux chimies se cherchent', 'une tache se divise', 'le marais dessine', 'Turing, en cinquante-deux'],
    ['l\'une nourrit ce que l\'autre efface', 'personne ne l\'a coupée en deux', 'les rayures du zèbre, en secret', 'avait écrit la peau du léopard'],
    ['la forme apparaît', 'c\'est la vie qui hésite', 'sans pinceau ni main', 'avec deux équations'],
  ],
  recif: [
    ['vingt-sept monte et monte', 'pair, la moitié', 'une méduse descend', 'tous les nombres rentrent'],
    ['avant de redescendre jusqu\'à un', 'impair, trois fois plus, et un', 'sa cloche bat comme un cœur lent', 'personne n\'a prouvé pourquoi'],
    ['comme un poisson rentre', 'la mer compte en silence', 'le corail écoute', 'mais ils rentrent tous'],
  ],
  flocons: [
    ['chaque flocon', 'un nuage très humide', 'sur le velours noir', 'six branches, une histoire'],
    ['est la lettre d\'un ciel traversé', 'et la glace pousse en plaques', 'Bentley garde ce qui va fondre', 'aucune ne ressemble à l\'autre'],
    ['puis il fond', 'Nakaya l\'a lue', 'le temps d\'un regard', 'comme nous'],
  ],
  etang: [
    ['une onde, puis deux', 'la carpe se souvient', 'au crépuscule', 'ton doigt sur l\'eau'],
    ['l\'eau garde un instant ton geste', 'de la main qui l\'a nourrie', 'les nénuphars tiennent la lumière', 'et le ciel se froisse un peu'],
    ['puis elle oublie', 'elle reviendra', 'la nuit se pose', 'il se défroisse'],
  ],
  blob: [
    ['sans cerveau', 'le blob hésite', 'l\'avoine au loin', 'le sel le fait fuir'],
    ['il trouve le chemin le plus court', 'puis tisse un réseau de tunnels', 'il tend vers elle mille veines', 'il se souvient d\'où il a eu peur'],
    ['nous cherchons encore', 'comme les trains de Tokyo', 'et il arrive', 'c\'est presque penser'],
  ],
  alchimie: [
    ['le sable se tait', 'l\'eau rencontre le feu', 'une graine dans la boue', 'la glace se souvient'],
    ['puis glisse en dunes sous la pluie', 'et s\'en va en nuage', 'boit l\'eau et devient une fleur', 'qu\'elle était une rivière'],
    ['tout se transforme', 'rien ne se perd', 'la matière rêve', 'et elle fond'],
  ],
  aurores: [
    ['le vent du soleil', 'au-dessus de la cabane', 'l\'oxygène chante', 'le lac gelé'],
    ['glisse sur le champ de la Terre', 'le ciel s\'allume en rideaux verts', 'à cent kilomètres de nous', 'garde un reflet de chaque éclat'],
    ['et le ciel répond', 'la fumée monte droite', 'en vert, en rouge', 'jusqu\'à l\'aube'],
  ],
  fourier: [
    ['des cercles qui tournent', 'ton dessin revient', 'un seul cercle', 'mille petites roues'],
    ['portent d\'autres cercles en riant', 'en somme d\'épicycles', 'c\'était déjà le ciel de Ptolémée', 'pour dire la forme d\'un cœur'],
    ['et voilà ta forme', 'on peut l\'écouter', 'le ciel en tournant', 'en un seul geste'],
  ],
  envol: [
    ['à l\'heure bleue', 'une baleine passe', 'la lanterne monte', 'les îles dérivent'],
    ['je vole sans savoir que je dors', 'son chant fait trembler les étoiles', 'avec un vœu que je n\'ai pas dit', 'leurs cascades tombent dans le vide'],
    ['ne me réveille pas', 'le rêve continue', 'le ciel le gardera', 'vers d\'autres rêves'],
  ],
  darwin: [
    ['une règle s\'écrit', 'tu choisis un enfant', 'dans l\'herbier', 'de génération en génération'],
    ['et la plante pousse sans le savoir', 'il devient le parent des suivants', 'les plantes pressées gardent leur nom', 'la forme dérive comme un nuage'],
    ['F devient fleur', 'la sélection, c\'est toi', 'entre deux pages', 'lentement'],
  ],
  champs: [
    ['de la limaille', 'le nord appelle le sud', 'la bobine s\'allume', 'l\'invisible se dessine'],
    ['s\'oriente vers ce qu\'on ne voit pas', 'en courbes qui ne se croisent jamais', 'quand l\'aimant passe dans son cœur', 'Faraday disait lignes de force'],
    ['et l\'aimant sourit', 'la boussole hésite', 'en mil huit cent trente et un', 'le monde est un champ'],
  ],
  galerie: [
    ['hors du cadre', 'une étoile tourne', 'la vague va tomber', 'Mondrian dans une bulle'],
    ['les chefs-d\'œuvre respirent enfin', 'dans le ciel que Vincent a vu', 'depuis deux siècles, sans tomber', 'flotte et ne sait pas pourquoi'],
    ['le gardien sourit', 'la nuit tourne aussi', 'Hokusai attend', 'touche-la doucement'],
  ],
  encre: [
    ['une goutte d\'encre', 'un anneau, puis un autre', 'l\'eau claire au centre', 'le papier se pose'],
    ['repousse la mer sans rien effacer', 'la mer se souvient de chaque goutte', 'pousse l\'encre jusqu\'aux bords', 'et boit la nuit d\'un seul coup'],
    ['la lune y flotte', 'rien ne se perd', 'le temps s\'enroule', 'il n\'y en aura qu\'un'],
  ],
  racines: [
    ['sous la terre', 'un cœur qui bat', 'z au carré, plus c', 'les racines se touchent'],
    ['tout ce qui vit se tient par la main', 'au fond d\'une frontière infinie', 'une ligne, et un monde sans fin', 'et se passent la sève en silence'],
    ['et ça pulse', 'c\'est le cœur du monde', 'on peut y plonger', 'l\'arbre écoute'],
  ],
};

const KEY = 'seve.murmures';
export function recueil() {
  try { const a = JSON.parse(localStorage.getItem(KEY)); return Array.isArray(a) ? a : []; } catch (_) { return []; }
}
// compose un poème pour ce lieu, en évitant les vers du dernier poème qu'il a dit
export function compose(id) {
  const v = V[id] || V.arbre, last = recueil().find(m => m.r === id);
  const pick = (arr, j) => {
    let k = (Math.random() * arr.length) | 0;
    if (last && arr[k] === last.l[j]) k = (k + 1 + ((Math.random() * (arr.length - 1)) | 0)) % arr.length;
    return arr[k];
  };
  return [pick(v[0], 0), pick(v[1], 1), pick(v[2], 2)];
}
export function garder(id, lines) {
  const a = recueil().filter(m => m.l.join('/') !== lines.join('/'));
  a.unshift({ r: id, l: lines, d: Date.now() });
  try { localStorage.setItem(KEY, JSON.stringify(a.slice(0, 40))); } catch (_) { /* stockage indisponible */ }
  return a;
}
