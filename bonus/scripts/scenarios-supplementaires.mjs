/**
 * Les scénarios AJOUTÉS au TP 3 (étape C1), en plus des sept fournis.
 *
 *     node scripts/scenarios-supplementaires.mjs                 9 et 10
 *     node scripts/scenarios-supplementaires.mjs station-inconnue
 *     node scripts/scenarios-supplementaires.mjs rapport-repete
 *     node scripts/scenarios-supplementaires.mjs parc-arrete     (parc ARRÊTÉ d'abord)
 *
 * Le scénario 8, le parcours depuis le navigateur, est dans
 * scripts/scenario-navigateur.mjs.
 *
 * Chaque scénario a un BUT D'OBSERVATION écrit : ce qu'il doit faire
 * apparaître, et dans quel signal. Après l'avoir joué, le script demande à
 * Jaeger les traces que le service des locations a produites pendant ce
 * scénario, et imprime leurs identifiants : on peut alors les lire avec
 *     node examples/lire-trace.mjs --trace <id>
 * et retrouver les lignes de journal avec
 *     node examples/relier-journal-trace.mjs --journal journaux/locations.log --trace <id>
 */
import { URL_LOCATIONS, URL_PARC, appeler, portOccupe } from './lib.mjs';

const JAEGER = 'http://localhost:16686';
const ABONNE = { courriel: 'camille.rey@etu.umontpellier.fr', motDePasse: 'Zx9!Vole-Tandem' };
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

const SCENARIOS = {
  'station-inconnue': {
    numero: 9,
    but:
      'Q2, le quatrième échec, que les sept scénarios fournis ne jouent pas : ' +
      'une station inconnue (404). TRACE : le span serveur du parc répond 404, ' +
      'location.ouverture passe en ERROR avec location.echec.etape=retrait_parc et ' +
      'location.echec.cause=StationInconnue. JOURNAUX : parc.retrait.refuse ' +
      'motif=station_inconnue (parc) et location.ouverture_echouee en WARN (locations), ' +
      'sous le même trace_id.',
    service: true,
    jouer: async () => [
      await appeler(`${URL_LOCATIONS}/locations`, {
        methode: 'POST',
        corps: { codeStation: 'ST-AILLEURS', ...ABONNE },
      }),
    ],
  },
  'rapport-repete': {
    numero: 10,
    but:
      "Q1, sur plusieurs échantillons : on ne conclut jamais sur un seul. Le rapport " +
      'de L-0001, cinq fois de suite. TRACES : parc.consolidation_indice doit durer ' +
      'à peu près la même chose à chaque fois (≈ la valeur de parc.consolidation.' +
      'duree_configuree_ms), alors que le premier appel paie en plus le chauffage ' +
      '(compilation des requêtes JPA, chargement de classes) côté locations.',
    service: true,
    jouer: async () => {
      const r = [];
      for (let i = 0; i < 5; i += 1) {
        r.push(await appeler(`${URL_LOCATIONS}/locations/L-0001/rapport`));
      }
      return r;
    },
  },
  'parc-arrete': {
    numero: 11,
    but:
      "Q2, l'indisponibilité RÉELLE du parc (service arrêté), à distinguer du refus " +
      '« hors service ». TRACE : aucun span du parc, le span client HTTP est en ERROR ' +
      'avec une exception de connexion, location.ouverture en ERROR. JOURNAL : ' +
      'location.ouverture_echouee en ERROR, pile d appels comprise (cause : ' +
      'ConnectException). Le navigateur, lui, verrait un 503, comme pour ST-PEYROU.',
    service: false,
    jouer: async () => [
      await appeler(`${URL_LOCATIONS}/locations`, {
        methode: 'POST',
        corps: { codeStation: 'ST-MOSSON', ...ABONNE },
      }),
    ],
  },
};

/** Les traces du service des locations commencées depuis `depuis` (Date). */
async function tracesDepuis(depuis) {
  const iso = (d) => d.toISOString().replace(/\.\d+Z$/, 'Z');
  const url =
    `${JAEGER}/api/v3/traces?query.service_name=locations&query.num_traces=50` +
    `&query.start_time_min=${iso(new Date(depuis.getTime() - 1000))}` +
    `&query.start_time_max=${iso(new Date(Date.now() + 60_000))}`;
  try {
    const corps = await (await fetch(url, { signal: AbortSignal.timeout(5000) })).json();
    const vues = new Map();
    for (const rs of corps?.result?.resourceSpans ?? []) {
      const service = (rs.resource?.attributes ?? [])
        .find((a) => a.key === 'service.name')?.value?.stringValue;
      if (service !== 'locations') continue;
      for (const ss of rs.scopeSpans ?? []) {
        for (const s of ss.spans ?? []) {
          //  Le span SERVEUR du service des locations : la requête reçue.
          if (s.kind === 'SPAN_KIND_SERVER' || s.kind === 2) {
            const debut = Number(BigInt(s.startTimeUnixNano) / 1000000n);
            const fin = Number(BigInt(s.endTimeUnixNano) / 1000000n);
            //  Jaeger filtre large : on ne garde que ce qui a COMMENCÉ
            //  pendant ce scénario.
            if (debut >= depuis.getTime() - 20) {
              vues.set(s.traceId, { nom: s.name, debut, ms: fin - debut });
            }
          }
        }
      }
    }
    return [...vues.entries()].sort((a, b) => a[1].debut - b[1].debut);
  } catch {
    return null;
  }
}

const demandes = process.argv.slice(2);
const noms = demandes.length ? demandes : ['station-inconnue', 'rapport-repete'];

for (const nom of noms) {
  const sc = SCENARIOS[nom];
  if (!sc) {
    console.error(`scenario inconnu : ${nom} (${Object.keys(SCENARIOS).join(', ')})`);
    process.exit(2);
  }
  const parcEcoute = await portOccupe(8081);
  if (sc.service && !parcEcoute) {
    console.error(`scenario ${sc.numero} : le service du parc doit ecouter sur ${URL_PARC}`);
    process.exit(1);
  }
  if (!sc.service && parcEcoute) {
    console.error(
      `scenario ${sc.numero} (${nom}) : arretez d abord le service du parc (Ctrl-C dans son terminal),\n` +
        'laissez tourner celui des locations, puis relancez cette commande.',
    );
    process.exit(1);
  }

  console.log(`\n=== scenario ${sc.numero}. ${nom}`);
  console.log(`but : ${sc.but}`);
  const depuis = new Date();
  const reponses = await sc.jouer();
  for (const r of reponses) {
    const detail = r.corps?.detail ?? r.corps?.indiceRotation ?? '';
    console.log(`  -> HTTP ${r.statut}  ${typeof detail === 'number' ? `indiceRotation=${detail}` : detail}`);
  }
  await dormir(2500); //  le temps que les lots de spans arrivent à Jaeger
  const traces = await tracesDepuis(depuis);
  if (traces === null) {
    console.log('  (Jaeger injoignable : traces non listees)');
  } else {
    for (const [id, t] of traces) {
      console.log(`  trace ${id}  ${t.nom.padEnd(36)} ${t.ms.toFixed(0).padStart(5)} ms`);
    }
  }
}
