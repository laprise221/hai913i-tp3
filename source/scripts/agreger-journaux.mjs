/**
 * Q3 — « Combien de locations ont été ouvertes, depuis quelles stations, et
 * pour quels montants ? », répondue à partir des JOURNAUX seuls.
 *
 *     node scripts/agreger-journaux.mjs journaux/locations.log [journaux/parc.log ...]
 *
 * Lit les lignes JSON (format ECS) et agrège les événements du métier :
 *   - location.ouverte   (INFO)  par location.station_depart ;
 *   - location.cloturee  (INFO)  montants et durées, par station de départ ;
 *   - location.ouverture_echouee / location.restitution_echouee, par étape
 *     et par cause ;
 *   - parc.retrait.refuse / parc.depot.refuse, par station et par motif.
 *
 * Aucune trace n'est lue : Q3 est une question de COMPTE, et une trace est
 * échantillonnable (on peut en perdre) ; un journal d'événement métier, non.
 * Les lignes sans champ `message` connu sont ignorées.
 */
import fs from 'node:fs';

const fichiers = process.argv.slice(2);
if (!fichiers.length) {
  console.error('usage : node scripts/agreger-journaux.mjs <journal.log> [...]');
  process.exit(2);
}

const evenements = [];
for (const f of fichiers) {
  for (const l of fs.readFileSync(f, 'utf8').split('\n')) {
    if (!l.startsWith('{')) continue;
    try {
      evenements.push(JSON.parse(l));
    } catch {
      /* ligne tronquée : ignorée */
    }
  }
}

const compter = (cle, map) => map.set(cle, (map.get(cle) ?? 0) + 1);
const ouvertes = new Map();
const clotures = new Map();
const echecs = new Map();
const refus = new Map();

for (const e of evenements) {
  const loc = e.location ?? {};
  switch (e.message) {
    case 'location.ouverte':
      compter(loc.station_depart, ouvertes);
      break;
    case 'location.cloturee': {
      const c = clotures.get(loc.station_depart) ?? { n: 0, montant: 0, minutes: 0 };
      c.n += 1;
      c.montant += Number(loc.montant_eur ?? 0);
      c.minutes += Number(loc.duree_minutes ?? 0);
      clotures.set(loc.station_depart, c);
      break;
    }
    case 'location.ouverture_echouee':
    case 'location.restitution_echouee':
      compter(`${e.message}  etape=${loc.echec?.etape}  cause=${loc.echec?.cause}`, echecs);
      break;
    case 'parc.retrait.refuse':
    case 'parc.depot.refuse':
      compter(`${e.message}  station=${e.parc?.station?.code}  motif=${e.parc?.refus?.motif}`, refus);
      break;
    default:
  }
}

const trier = (m) => [...m.entries()].sort((a, b) => String(a[0]).localeCompare(String(b[0])));
const total = [...ouvertes.values()].reduce((a, b) => a + b, 0);

console.log(`Q3 — ${evenements.length} ligne(s) lue(s) dans ${fichiers.join(', ')}`);
console.log('');
console.log(`locations ouvertes : ${total}`);
for (const [st, n] of trier(ouvertes)) console.log(`  ${String(st).padEnd(12)} ${String(n).padStart(3)}`);
console.log('');
console.log('locations cloturees, par station de depart :');
let somme = 0;
for (const [st, c] of trier(clotures)) {
  somme += c.montant;
  console.log(
    `  ${String(st).padEnd(12)} ${String(c.n).padStart(3)} cloture(s)  ` +
      `${c.montant.toFixed(2).padStart(7)} EUR  duree moyenne ${(c.minutes / c.n).toFixed(1)} min`,
  );
}
console.log(`  ${'TOTAL'.padEnd(12)} ${String([...clotures.values()].reduce((a, c) => a + c.n, 0)).padStart(3)} cloture(s)  ${somme.toFixed(2).padStart(7)} EUR`);
console.log('');
console.log('echecs (Q2, compteurs) :');
for (const [k, n] of trier(echecs)) console.log(`  ${String(n).padStart(3)}  ${k}`);
for (const [k, n] of trier(refus)) console.log(`  ${String(n).padStart(3)}  ${k}`);
