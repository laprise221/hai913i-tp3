/**
 * Fonctions communes aux scripts du projet de démarrage.
 *
 * <p>Tout est en Node, et uniquement avec la bibliothèque standard.
 * Les scripts tournent tels quels sous Windows, macOS et Linux, 
 * sans PowerShell, sans Bash et sans WSL.</p>
 *
 * <p>RÈGLE DE PORTABILITÉ :
 * les processus sont lancés avec un TABLEAU d'arguments.</p>
 */
import fs from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** Racine du projet : le dossier qui contient `scripts/`. */
export const RACINE = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
);

/** Les deux services, leur port et le JAR que Maven produit. */
export const SERVICES = {
  parc: {
    port: 8081,
    jar: path.join(RACINE, 'parc', 'target', 'parc.jar'),
    module: 'parc',
  },
  locations: {
    port: 8080,
    jar: path.join(RACINE, 'locations', 'target', 'locations.jar'),
    module: 'locations',
  },
  //  BONUS D1 : le parc après transformation Spoon (scripts/instrumenter-spoon.mjs).
  //  Même port, même rôle ; nom de service distinct dans Jaeger, pour comparer.
  'parc-spoon': {
    port: 8081,
    jar: path.join(RACINE, 'parc-spoon', 'target', 'parc.jar'),
    module: 'parc-spoon',
  },
};

export const URL_LOCATIONS = 'http://127.0.0.1:8080';
export const URL_PARC = 'http://127.0.0.1:8081';

export const existe = async (p) => fs.access(p).then(() => true, () => false);

export const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

/** Teste si quelque chose écoute sur un port local. */
export function portOccupe(port) {
  return new Promise((resolve) => {
    const s = net.createConnection({ host: '127.0.0.1', port });
    const fin = (v) => {
      s.destroy();
      resolve(v);
    };
    s.setTimeout(700);
    s.once('connect', () => fin(true));
    s.once('timeout', () => fin(false));
    s.once('error', () => fin(false));
  });
}

/** Attend que le port soit réellement libre avant de démarrer une JVM. */
export async function attendrePortLibre(port, secondes = 30) {
  for (let i = 0; i < secondes * 2; i += 1) {
    if (!(await portOccupe(port))) return true;
    await dormir(500);
  }
  return false;
}

/** Attend que le port réponde. */
export async function attendrePortOuvert(port, secondes = 60) {
  for (let i = 0; i < secondes * 2; i += 1) {
    await dormir(500);
    if (await portOccupe(port)) return true;
  }
  return false;
}

/** L'agent Java OpenTelemetry, téléchargé par resources/telecharger-agent.mjs. */
export const AGENT = path.join(RACINE, 'opentelemetry-javaagent.jar');

/** Où les services écrivent leur journal structuré (un fichier JSON par service). */
export const JOURNAUX = path.join(RACINE, 'journaux');

/** Le point d'entrée OTLP/gRPC du Collector. Jamais Jaeger directement. */
export const COLLECTEUR_GRPC = 'http://localhost:4317';

/**
 * Construit la ligne de commande de la JVM d'un service.
 *
 * <p>`jvmEnPlus` est recopié TEL QUEL avant `-jar`.
 * Tout argument supplémentaire donné sur la ligne de commande passe par là.</p>
 *
 * <p>Deux options du TP 3 s'y ajoutent, et aucune ne touche au JAR :</p>
 * <ul>
 *   <li>`agent` attache l'agent Java OpenTelemetry (instrumentation
 *       zéro-code). C'est un argument de la JVM, placé AVANT `-jar` ;</li>
 *   <li>`fichier` fait écrire, en plus de la console, un journal structuré
 *       JSON dans `journaux/<service>.log`.</li>
 * </ul>
 */
export async function argumentsJvm(nom, jvmEnPlus = [], { agent = false, fichier = false } = {}) {
  const service = SERVICES[nom];
  if (!service) {
    throw new Error(`service inconnu : ${nom} (parc, locations ou parc-spoon)`);
  }
  if (!(await existe(service.jar))) {
    throw new Error(
      `jar absent — construisez le service :\n` +
        `    mvn -f ${service.module}/pom.xml clean package`,
    );
  }
  //  UTF-8 de bout en bout, sinon la JVM écrit en Cp1252 sous Windows.
  const argv = [
    '-Dfile.encoding=UTF-8',
    '-Dsun.stdout.encoding=UTF-8',
    '-Dsun.stderr.encoding=UTF-8',
  ];
  if (agent) {
    if (!(await existe(AGENT))) {
      throw new Error(
        'agent absent — telechargez-le :\n' +
          '    node resources/telecharger-agent.mjs',
      );
    }
    //  Un tableau d'arguments : un chemin contenant une espace ne pose aucun problème.
    argv.push(`-javaagent:${AGENT}`);
  }
  if (fichier) {
    argv.push(`-Dlogging.file.name=${path.join(JOURNAUX, `${nom}.log`)}`);
  }
  argv.push(...jvmEnPlus, '-jar', service.jar);
  return argv;
}

/**
 * L'environnement de la JVM.
 *
 * <p>L'agent se règle par variables d'environnement, jamais dans le code
 * (annexe 1, § 4). Chaque service porte un NOM DISTINCT : c'est ce qui
 * permet, dans Jaeger, de voir la frontière de processus franchie.</p>
 */
export function environnementJvm(nom, { agent = false } = {}) {
  const env = { ...process.env };
  if (!agent) return env;
  return {
    ...env,
    OTEL_SERVICE_NAME: nom,
    OTEL_RESOURCE_ATTRIBUTES: 'service.namespace=velos,service.version=1.0.0',
    //  Les traces vont au Collector, en gRPC.
    OTEL_TRACES_EXPORTER: 'otlp',
    OTEL_EXPORTER_OTLP_ENDPOINT: COLLECTEUR_GRPC,
    OTEL_EXPORTER_OTLP_PROTOCOL: 'grpc',
    //  Pas de journaux par OTLP : le journal part dans un fichier.
    //  BONUS D3/D4 : les métriques partent aussi au Collector (pipeline
    //  « metrics », filtrée sur velos.*), toutes les 5 s au lieu de 60 s
    //  pour que les scénarios se voient tout de suite dans Prometheus.
    OTEL_METRICS_EXPORTER: 'otlp',
    OTEL_METRIC_EXPORT_INTERVAL: '5000',
    OTEL_LOGS_EXPORTER: 'none',
    //  Délai d'envoi court : la trace apparaît dans Jaeger une seconde
    //  après la requête, ce qui rend les scénarios lisibles en direct.
    OTEL_BSP_SCHEDULE_DELAY: '500',
  };
}

/** Appelle une route et rend le statut et le corps. */
export async function appeler(url, { methode = 'GET', corps } = {}) {
  const reponse = await fetch(url, {
    method: methode,
    headers: corps ? { 'Content-Type': 'application/json' } : undefined,
    body: corps ? JSON.stringify(corps) : undefined,
    signal: AbortSignal.timeout(20000),
  });
  const texte = await reponse.text();
  let json = null;
  try {
    json = texte ? JSON.parse(texte) : null;
  } catch {
    json = null;
  }
  return { statut: reponse.status, corps: json, texte };
}
