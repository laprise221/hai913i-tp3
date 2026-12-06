/**
 * Scénario 8 (ajouté) — le parcours depuis le NAVIGATEUR, clic par clic.
 *
 *     node scripts/scenario-navigateur.mjs
 *     node scripts/scenario-navigateur.mjs --propagation-cassee
 *     node scripts/scenario-navigateur.mjs --capture preuves/traces/interface.png
 *
 * BUT D'OBSERVATION. Faire apparaître, dans les TRACES, une seule trace par
 * geste qui part du clic (service velos-frontend) et descend jusqu'au SQL du
 * service du parc ; et, dans le JOURNAL du navigateur, des lignes métier qui
 * portent le TraceId de cette trace. Avec --propagation-cassee, la
 * contre-épreuve : les mêmes clics donnent deux traces par geste.
 *
 * Prérequis : la chaîne d'observabilité, les deux services avec l'agent,
 * et le frontal (`cd frontend && npm start`), sur un parc FRAÎCHEMENT
 * démarré (la première location est alors L-0001).
 *
 * Les gestes, dans l'ordre :
 *   1. ouvrir la page            action.rafraichir
 *   2. Louer à ST-COMEDIE        action.louer        (succès)
 *   3. Rapport de la location    action.voir_rapport (le geste lent)
 *   4. Louer à ST-PEYROU         action.louer        (refus 503 : l'autre service)
 *   5. Louer à ST-GARE           action.louer        (refus 409 : aucun vélo)
 *   6. Rendre la location        action.rendre       (succès)
 *
 * La console du navigateur est recopiée dans journaux/frontend.log (une
 * ligne JSON par événement), là où la sentinelle de confidentialité la lit.
 */
import fs from 'node:fs';
import path from 'node:path';

import { lancerNavigateur } from './navigateur.mjs';
import { JOURNAUX, RACINE } from './lib.mjs';

const args = process.argv.slice(2);
const cassee = args.includes('--propagation-cassee');
const iCapture = args.indexOf('--capture');
const capture = iCapture !== -1 ? path.resolve(args[iCapture + 1]) : null;
const URL_FRONTAL = 'http://localhost:4200/' + (cassee ? '?propagation=cassee' : '');

/** Clique le bouton dont le texte commence par `texte`, dans la ligne qui contient `ligne`. */
const cliquer = (ligne, texte) => `(() => {
  const tr = [...document.querySelectorAll('tr')].find((t) => t.textContent.includes(${JSON.stringify(ligne)}));
  const b = tr && [...tr.querySelectorAll('button')].find((x) => x.textContent.trim().startsWith(${JSON.stringify(texte)}));
  if (!b) return false;
  b.click();
  return true;
})()`;

const traceAffichee = `(document.querySelector('[data-trace-id]')?.textContent ?? '').trim()`;
const resultatAffiche =
  `(document.querySelector('.succes, .echec')?.textContent ?? '').replace(/\\s+/g, ' ').trim()`;

const { page, fermer } = await lancerNavigateur();
const lignes = [];
try {
  let precedente = '';

  /** Exécute un geste et attend sa fin : un nouveau TraceId affiché, plus rien en cours. */
  async function geste(nom, action) {
    const t0 = Date.now();
    if (action && !(await page.evaluer(action))) throw new Error(`bouton introuvable pour : ${nom}`);
    await page.attendre(
      `${traceAffichee} !== '' && ${traceAffichee} !== ${JSON.stringify(precedente)} && !document.querySelector('.attente')`,
      { quoi: `la fin du geste « ${nom} »` },
    );
    precedente = await page.evaluer(traceAffichee);
    const resultat = await page.evaluer(resultatAffiche);
    lignes.push({ nom, trace: precedente, ms: Date.now() - t0, resultat });
  }

  await page.aller(URL_FRONTAL);
  await geste('1. ouvrir la page (rafraichir)', null);
  await geste('2. louer a ST-COMEDIE', cliquer('ST-COMEDIE', 'Louer'));
  const reference = (await page.evaluer(resultatAffiche)).match(/L-\d{4}/)?.[0] ?? 'L-0001';
  await geste(`3. rapport de ${reference}`, cliquer(reference, 'Rapport'));
  await geste('4. louer a ST-PEYROU', cliquer('ST-PEYROU', 'Louer'));
  await geste('5. louer a ST-GARE', cliquer('ST-GARE', 'Louer'));
  await geste(`6. rendre ${reference}`, cliquer(reference, 'Rendre'));
  if (capture) await page.capture(capture);
  //  Le navigateur exporte ses spans par lots, toutes les 500 ms : on lui
  //  laisse le temps d'envoyer le dernier avant de le fermer.
  await new Promise((r) => setTimeout(r, 2000));
} finally {
  await fermer();
}

console.log(`frontal : ${URL_FRONTAL}`);
console.log('geste                              duree   trace_id                          resultat affiche');
console.log('-'.repeat(130));
for (const l of lignes) {
  console.log(`${l.nom.padEnd(34)} ${String(l.ms).padStart(5)} ms ${l.trace}  ${l.resultat}`);
}

//  Seules les lignes structurées de l'application (JSON) vont au journal.
fs.mkdirSync(JOURNAUX, { recursive: true });
const journal = path.join(JOURNAUX, 'frontend.log');
const json = page.console.map((c) => c.texte).filter((t) => t.startsWith('{'));
fs.writeFileSync(journal, json.join('\n') + (json.length ? '\n' : ''));
console.log('');
console.log(`${json.length} ligne(s) de journal du navigateur -> ${path.relative(RACINE, journal)}`);
for (const t of json) console.log(`  ${t}`);
