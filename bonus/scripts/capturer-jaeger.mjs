/**
 * Capture d'écran de la vue d'une trace dans l'interface de Jaeger.
 *
 *     node scripts/capturer-jaeger.mjs --trace <id> --sortie trace.png [--hauteur 1400]
 *
 * Même navigateur sans tête que scripts/scenario-navigateur.mjs. Les spans
 * sont tous dépliés (c'est l'affichage par défaut de Jaeger) ; la hauteur de
 * la fenêtre fixe combien on en voit.
 */
import { lancerNavigateur } from './navigateur.mjs';

const args = process.argv.slice(2);
const option = (nom, defaut = null) => {
  const i = args.indexOf(nom);
  return i !== -1 && args[i + 1] ? args[i + 1] : defaut;
};
const trace = option('--trace');
const sortie = option('--sortie');
const hauteur = Number(option('--hauteur', '1400'));
const jaeger = option('--jaeger', 'http://localhost:16686');
if (!trace || !sortie) {
  console.error('usage : node scripts/capturer-jaeger.mjs --trace <id> --sortie <png> [--hauteur <px>]');
  process.exit(2);
}

const { page, fermer } = await lancerNavigateur({ port: 9334 });
try {
  await page.envoyer('Emulation.setDeviceMetricsOverride', {
    width: 1600, height: hauteur, deviceScaleFactor: 1, mobile: false,
  });
  await page.aller(`${jaeger}/trace/${trace}`);
  await page.attendre(`document.body.innerText.includes('${trace.slice(0, 7)}')`, {
    secondes: 30, quoi: 'la trace affichee par Jaeger',
  });
  await new Promise((r) => setTimeout(r, 1500)); //  fin du rendu
  await page.capture(sortie);
  console.log(`trace ${trace} -> ${sortie}`);
} finally {
  await fermer();
}
