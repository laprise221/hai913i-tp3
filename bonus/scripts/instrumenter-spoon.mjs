/**
 * BONUS D1 — instrumentation du parc par transformation de source (Spoon).
 *
 *     node scripts/instrumenter-spoon.mjs
 *
 * 1. recrée parc-spoon/ : une copie de parc/ (pom, sources, ressources,
 *    TESTS), sans target/ ;
 * 2. calcule le classpath du parc (mvn dependency:build-classpath), pour que
 *    Spoon construise un modèle entièrement typé ;
 * 3. lance la règle (spoon-instrumenteur/) sur le modèle de
 *    parc/src/main/java, et réimprime dans parc-spoon/src/main/java les
 *    seules unités de compilation qu'elle a modifiées ;
 * 4. construit parc-spoon AVEC ses tests (mvn clean package) : la preuve que
 *    le projet transformé se construit encore et que ses tests passent ;
 * 5. imprime le différentiel parc/ -> parc-spoon/ du code de production.
 *
 * Ensuite : node scripts/demarrer.mjs parc-spoon --agent   (au lieu de parc)
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { RACINE } from './lib.mjs';

const PARC = path.join(RACINE, 'parc');
const CIBLE = path.join(RACINE, 'parc-spoon');
const OUTIL = path.join(RACINE, 'spoon-instrumenteur');
const mvn = process.platform === 'win32' ? 'mvn.cmd' : 'mvn';
const lancer = (cmd, args, opts = {}) =>
  execFileSync(cmd, args, { stdio: 'inherit', ...opts });

console.log('1. copie de parc/ vers parc-spoon/ (sans target/)');
fs.rmSync(CIBLE, { recursive: true, force: true });
fs.cpSync(PARC, CIBLE, {
  recursive: true,
  filter: (src) => !path.relative(PARC, src).startsWith('target'),
});

console.log('2. classpath du parc');
const fichierCp = path.join(os.tmpdir(), `parc-classpath-${process.pid}.txt`);
lancer(mvn, ['-q', '-f', path.join(PARC, 'pom.xml'), 'dependency:build-classpath',
  `-Dmdep.outputFile=${fichierCp}`]);
const classpath = fs.readFileSync(fichierCp, 'utf8').trim();
fs.rmSync(fichierCp, { force: true });

console.log('3. transformation Spoon');
lancer(mvn, ['-q', '-f', path.join(OUTIL, 'pom.xml'), 'compile', 'exec:java',
  `-Dexec.args=${[path.join(PARC, 'src', 'main', 'java'), path.join(CIBLE, 'src', 'main', 'java'), classpath]
    .map((a) => `"${a}"`).join(' ')}`]);

console.log('4. construction de parc-spoon, tests compris');
lancer(mvn, ['-q', '-f', path.join(CIBLE, 'pom.xml'), 'clean', 'package']);
const rapports = path.join(CIBLE, 'target', 'surefire-reports');
for (const f of fs.readdirSync(rapports).filter((x) => x.endsWith('.txt'))) {
  const ligne = fs.readFileSync(path.join(rapports, f), 'utf8').split('\n')
    .find((l) => l.startsWith('Tests run'));
  console.log(`   ${ligne}`);
}

console.log('5. differentiel du code de production (parc -> parc-spoon)');
try {
  lancer('diff', ['-ru', path.join(PARC, 'src', 'main', 'java'), path.join(CIBLE, 'src', 'main', 'java')]);
  console.log('   (aucune difference)');
} catch {
  //  diff rend 1 quand il y a des différences : c'est le cas attendu.
}
