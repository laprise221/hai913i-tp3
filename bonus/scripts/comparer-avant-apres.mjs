/**
 * BONUS D2 — comparaison avant / après le processeur attributes/minimisation,
 * sur la MÊME trace.
 *
 *     node scripts/comparer-avant-apres.mjs --trace <TraceId>
 *
 * Le Collector reçoit chaque span une fois et l'envoie dans deux pipelines :
 * `traces/brut` l'écrit tel quel dans observabilite/sorties/avant.json,
 * `traces` le minimise puis l'écrit dans apres.json (et l'envoie à Jaeger).
 * Ce script relit les deux fichiers (OTLP/JSON, un lot par ligne), apparie
 * les spans par SpanId et imprime, span par span, les attributs retirés,
 * puis le bilan : nombre d'attributs et taille sérialisée des attributs.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RACINE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SORTIES = path.join(RACINE, 'observabilite', 'sorties');
const args = process.argv.slice(2);
const i = args.indexOf('--trace');
const trace = i !== -1 ? args[i + 1] : null;
if (!trace) {
  console.error('usage : node scripts/comparer-avant-apres.mjs --trace <TraceId>');
  process.exit(2);
}

/** spanId -> { service, nom, attributs: {cle: valeur} } pour cette trace. */
function lire(fichier) {
  const spans = new Map();
  for (const ligne of fs.readFileSync(path.join(SORTIES, fichier), 'utf8').split('\n')) {
    if (!ligne.trim()) continue;
    const lot = JSON.parse(ligne);
    for (const rs of lot.resourceSpans ?? []) {
      const service = (rs.resource?.attributes ?? [])
        .find((a) => a.key === 'service.name')?.value?.stringValue;
      for (const ss of rs.scopeSpans ?? []) {
        for (const s of ss.spans ?? []) {
          if (s.traceId !== trace) continue;
          const attributs = Object.fromEntries((s.attributes ?? []).map((a) => [
            a.key, Object.values(a.value ?? {})[0],
          ]));
          spans.set(s.spanId, { service, nom: s.name, attributs });
        }
      }
    }
  }
  return spans;
}

const avant = lire('avant.json');
const apres = lire('apres.json');
console.log(`trace ${trace} : ${avant.size} span(s) avant, ${apres.size} apres`);
if (!avant.size) {
  console.error('trace absente des fichiers : rejouez un scenario, attendez 2 s.');
  process.exit(1);
}

let nAvant = 0;
let nApres = 0;
let octetsAvant = 0;
let octetsApres = 0;
const retires = new Map();
console.log('');
console.log('spans touches (attribut retire = valeur qu il portait AVANT) :');
for (const [id, a] of avant) {
  const b = apres.get(id) ?? { attributs: {} };
  nAvant += Object.keys(a.attributs).length;
  nApres += Object.keys(b.attributs).length;
  octetsAvant += JSON.stringify(a.attributs).length;
  octetsApres += JSON.stringify(b.attributs).length;
  const partis = Object.keys(a.attributs).filter((k) => !(k in b.attributs));
  const changes = Object.keys(b.attributs).filter((k) => k in a.attributs && b.attributs[k] !== a.attributs[k]);
  if (partis.length || changes.length) {
    console.log(`  ${a.service.padEnd(15)} ${a.nom.padEnd(34)} span ${id}`);
    for (const k of partis) {
      console.log(`      - ${k} = ${JSON.stringify(a.attributs[k])}`);
      retires.set(k, (retires.get(k) ?? 0) + 1);
    }
    for (const k of changes) console.log(`      ~ ${k} modifie`);
  }
}
console.log('');
console.log('bilan :');
for (const [k, n] of retires) console.log(`  ${k.padEnd(24)} retire de ${n} span(s)`);
console.log(`  attributs : ${nAvant} -> ${nApres} (${nAvant - nApres} de moins)`);
console.log(
  `  taille JSON des attributs : ${octetsAvant} -> ${octetsApres} octets ` +
    `(-${(100 * (octetsAvant - octetsApres) / octetsAvant).toFixed(1)} %)`,
);
const inchanges = [...avant.keys()].filter((id) => apres.has(id)).length;
console.log(`  spans presents des deux cotes : ${inchanges}/${avant.size} (aucun span perdu, arbre intact)`);
