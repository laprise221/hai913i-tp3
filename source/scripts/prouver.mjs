/**
 * Deux preuves, lues dans Jaeger et dans les journaux, jamais supposées.
 *
 *   node scripts/prouver.mjs propagation --trace <id>
 *       B3. Une trace est-elle vraiment de bout en bout ? Imprime les services
 *       qu'elle traverse, et chaque arc parent → enfant qui FRANCHIT une
 *       frontière de processus : un span d'un service dont le ParentSpanId
 *       désigne un span d'un AUTRE service. Le même TraceId ne suffit pas à
 *       prouver la propagation (annexe 1, § 3) ; ces arcs, si.
 *
 *   node scripts/prouver.mjs correlation --journal journaux/locations.log --evenement location.ouverte
 *       B4. Prend la DERNIÈRE ligne de cet événement dans le journal (ou, avec
 *       --trace <id>, celle de cette trace), lit son
 *       trace_id et son span_id, va chercher la trace dans Jaeger, et
 *       imprime côte à côte la ligne et le span qui porte exactement ce
 *       SpanId. Fonctionne aussi sur journaux/frontend.log (trace_id du
 *       geste, et span_id du span du geste).
 *
 * Options : --jaeger <url> (défaut http://localhost:16686).
 */
import fs from 'node:fs';

const args = process.argv.slice(2);
const option = (nom, defaut = null) => {
  const i = args.indexOf(nom);
  return i !== -1 && args[i + 1] ? args[i + 1] : defaut;
};
const JAEGER = option('--jaeger', 'http://localhost:16686');
const commande = args[0];

const GENRES = ['', 'INTERNAL', 'SERVER', 'CLIENT', 'PRODUCER', 'CONSUMER'];
const genre = (k) => (typeof k === 'number' ? GENRES[k] : String(k ?? '').replace('SPAN_KIND_', ''));
const statut = (s) => {
  const c = s?.code;
  if (c === 2 || c === 'STATUS_CODE_ERROR') return 'ERROR';
  if (c === 1 || c === 'STATUS_CODE_OK') return 'OK';
  return 'UNSET';
};
const valeur = (v) => v?.stringValue ?? v?.intValue ?? v?.doubleValue ?? v?.boolValue ?? '';

/** Tous les spans d'une trace, aplatis. */
async function spans(traceId) {
  const r = await fetch(`${JAEGER}/api/v3/traces/${traceId}`, { signal: AbortSignal.timeout(10000) });
  if (!r.ok) throw new Error(`Jaeger a repondu ${r.status} pour la trace ${traceId}`);
  const corps = await r.json();
  const liste = [];
  for (const rs of corps?.result?.resourceSpans ?? []) {
    const service = (rs.resource?.attributes ?? []).find((a) => a.key === 'service.name')?.value?.stringValue;
    for (const ss of rs.scopeSpans ?? []) {
      for (const s of ss.spans ?? []) {
        liste.push({
          service,
          tracer: ss.scope?.name,
          nom: s.name,
          traceId: s.traceId,
          spanId: s.spanId,
          parent: s.parentSpanId || '',
          genre: genre(s.kind),
          statut: statut(s.status),
          ms: Number(BigInt(s.endTimeUnixNano) - BigInt(s.startTimeUnixNano)) / 1e6,
          attributs: Object.fromEntries((s.attributes ?? []).map((a) => [a.key, valeur(a.value)])),
          evenements: (s.events ?? []).map((e) => e.name),
        });
      }
    }
  }
  return liste;
}

async function propagation() {
  const id = option('--trace');
  if (!id) throw new Error('usage : node scripts/prouver.mjs propagation --trace <id>');
  const tous = await spans(id);
  const parId = new Map(tous.map((s) => [s.spanId, s]));
  const services = [...new Set(tous.map((s) => s.service))];
  const racines = tous.filter((s) => !s.parent);
  console.log(`trace ${id} : ${tous.length} spans, ${services.length} service(s) : ${services.join(', ')}`);
  for (const r of racines) {
    console.log(`racine : « ${r.nom} » (${r.service}, ${r.genre}, span ${r.spanId}, ParentSpanId vide)`);
  }
  console.log('');
  console.log('arcs qui franchissent une frontiere de processus (parent -> enfant) :');
  let n = 0;
  for (const enfant of tous) {
    const parent = parId.get(enfant.parent);
    if (parent && parent.service !== enfant.service) {
      n += 1;
      console.log(
        `  ${parent.service}/« ${parent.nom} » [${parent.genre}] span ${parent.spanId}\n` +
          `    -> ${enfant.service}/« ${enfant.nom} » [${enfant.genre}] span ${enfant.spanId}` +
          `  ParentSpanId=${enfant.parent}  TraceId=${enfant.traceId}`,
      );
    }
  }
  const orphelins = tous.filter((s) => s.parent && !parId.has(s.parent));
  console.log('');
  console.log(`${n} arc(s) inter-processus ; ${orphelins.length} span(s) dont le parent manque a la trace.`);
  if (n === 0) {
    console.log('AUCUNE frontiere franchie : la propagation n est PAS demontree par cette trace.');
    process.exitCode = 1;
  }
}

async function correlation() {
  const fichier = option('--journal');
  const evenement = option('--evenement');
  if (!fichier || !evenement) {
    throw new Error('usage : node scripts/prouver.mjs correlation --journal <fichier> --evenement <nom>');
  }
  const lignes = fs.readFileSync(fichier, 'utf8').split('\n').filter((l) => l.startsWith('{'));
  const voulue = option('--trace');
  const candidates = lignes.map((l) => JSON.parse(l))
    .filter((o) => o.message === evenement && (!voulue || o.trace_id === voulue));
  if (!candidates.length) throw new Error(`aucune ligne « ${evenement} » dans ${fichier}`);
  const ligne = candidates[candidates.length - 1];
  const { trace_id: traceId, span_id: spanId } = ligne;
  console.log(`JOURNAL  ${fichier}`);
  console.log(`  ${JSON.stringify(ligne)}`);
  console.log(`  trace_id=${traceId}  span_id=${spanId}`);
  const tous = await spans(traceId);
  const span = tous.find((s) => s.spanId === spanId);
  console.log('');
  if (!span) {
    console.log(`TRACE ${traceId} : ${tous.length} spans, mais AUCUN ne porte le SpanId ${spanId}.`);
    process.exitCode = 1;
    return;
  }
  console.log(`TRACE  ${traceId} (${tous.length} spans, services : ${[...new Set(tous.map((s) => s.service))].join(', ')})`);
  console.log(`  span « ${span.nom} »  service=${span.service}  tracer=${span.tracer}`);
  console.log(`  TraceId=${span.traceId}  SpanId=${span.spanId}  ParentSpanId=${span.parent || '(racine)'}`);
  console.log(`  statut=${span.statut}  duree=${span.ms.toFixed(1)} ms  evenements=[${span.evenements.join(', ')}]`);
  console.log(`  attributs=${JSON.stringify(span.attributs)}`);
  console.log('');
  const memeTrace = span.traceId === traceId;
  const memeSpan = span.spanId === spanId;
  console.log(`meme TraceId : ${memeTrace ? 'OUI' : 'NON'}   meme SpanId : ${memeSpan ? 'OUI' : 'NON'}`);
}

try {
  if (commande === 'propagation') await propagation();
  else if (commande === 'correlation') await correlation();
  else {
    console.error('usage : node scripts/prouver.mjs propagation --trace <id>');
    console.error('        node scripts/prouver.mjs correlation --journal <fichier> --evenement <nom>');
    process.exitCode = 2;
  }
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
}
