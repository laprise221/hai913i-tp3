/**
 * Démarre un service AU PREMIER PLAN.
 *
 *     node scripts/demarrer.mjs parc                      sans télémétrie (état du projet fourni)
 *     node scripts/demarrer.mjs parc --agent              avec l'agent Java, vers le Collector
 *     node scripts/demarrer.mjs locations --agent --fichier   et journal JSON dans journaux/
 *
 * <p>Les options du TP 3 commencent par deux tirets et sont lues ici :</p>
 * <ul>
 *   <li>`--agent`   attache l'agent OpenTelemetry (-javaagent, avant -jar),
 *                   avec le nom de service « parc » ou « locations » ;</li>
 *   <li>`--fichier` écrit aussi le journal structuré dans
 *                   `journaux/<service>.log` (le fichier est recréé à chaque
 *                   démarrage, comme la base en mémoire).</li>
 * </ul>
 *
 * <p>Tout autre argument est transmis TEL QUEL à la JVM, avant `-jar` :</p>
 *
 *     node scripts/demarrer.mjs parc --agent -Dparc.consolidation-ms=1200
 *
 * <p>Le JAR est le même dans tous les cas. Ctrl-C pour arrêter.</p>
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';

import {
  JOURNAUX, SERVICES, argumentsJvm, attendrePortLibre, environnementJvm,
} from './lib.mjs';

const [nom, ...reste] = process.argv.slice(2);
const options = {
  agent: reste.includes('--agent'),
  fichier: reste.includes('--fichier'),
};
const jvmEnPlus = reste.filter((a) => a !== '--agent' && a !== '--fichier');

if (!nom || !SERVICES[nom]) {
  console.error(
    'usage : node scripts/demarrer.mjs <parc|locations|parc-spoon> [--agent] [--fichier] [arguments JVM...]',
  );
  process.exit(2);
}

let argv;
try {
  argv = await argumentsJvm(nom, jvmEnPlus, options);
} catch (e) {
  console.error(e.message);
  process.exit(1);
}

const { port } = SERVICES[nom];
if (!(await attendrePortLibre(port, 5))) {
  console.error(
    `le port ${port} est deja occupe : arretez le processus qui l'utilise`,
  );
  process.exit(1);
}

if (options.fichier) {
  //  Un journal par exécution : la base est recréée à chaque démarrage, le
  //  journal aussi. Les références L-0001... d'un fichier désignent donc
  //  toujours les locations de cette exécution-là.
  await fs.mkdir(JOURNAUX, { recursive: true });
  await fs.rm(path.join(JOURNAUX, `${nom}.log`), { force: true });
}

console.log(`demarrage du service « ${nom} » sur le port ${port} — Ctrl-C pour arreter`);
if (options.agent) console.log('agent OpenTelemetry attache, export OTLP/gRPC vers le Collector (localhost:4317)');
if (options.fichier) console.log(`journal structure : ${path.join('journaux', `${nom}.log`)}`);
if (jvmEnPlus.length) {
  console.log(`arguments JVM supplementaires : ${jvmEnPlus.join(' ')}`);
}

//  `stdio: 'inherit'` permet au journal du service d'apparaître directement dans le
//  terminal, et Ctrl-C l'atteint.
const p = spawn('java', argv, { stdio: 'inherit', env: environnementJvm(nom, options) });
p.on('error', (e) => {
  console.error(`java introuvable : ${e.message}`);
  process.exit(1);
});
p.on('exit', (code, signal) => process.exit(signal ? 0 : code ?? 0));
