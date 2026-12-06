# HAI913I — TP 3 · Observabilité logicielle — vélos en libre-service (COPIE BONUS)

> Ceci est la copie `bonus/`. Ses différences avec `source/` et la procédure des bonus D1 à D4 sont dans **`BONUS.md`**.

Ce README est la **seule** notice nécessaire pour reconstruire, démarrer et vérifier le rendu depuis une copie fraîche.
Toutes les commandes se lancent **depuis ce dossier** (`source/`), sauf mention `cd frontend`.
Le README d'origine du projet de démarrage est conservé dans `README-depart.md`.

---

## 1. Projet

### Les trois composants

| Processus   | Port | Rôle | Nom de service OpenTelemetry |
| ----------- | ---- | ---- | ---------------------------- |
| `frontend`  | 4200 | interface Angular 21 ; ne parle qu'à `locations` | `velos-frontend` |
| `locations` | 8080 | registre des locations, abonnement, facturation (Spring Boot 4.1, H2) | `locations` |
| `parc`      | 8081 | stations et vélos, appelé uniquement par `locations` (Spring Boot 4.1, H2) | `parc` |

```
navigateur ──HTTP──► locations ──HTTP──► parc ──JDBC──► H2 (parc)
  :4200      │        :8080       │       :8081
             │          └──JDBC──► H2 (locations)
             └──OTLP/HTTP :4318──┐
   agent Java (parc, locations) ─┴─OTLP/gRPC :4317──► Collector 0.162.0 ──OTLP──► Jaeger 2.22.0 (UI :16686)
```

### Ce qui a été modifié par rapport au projet de démarrage

| Où | Quoi |
| -- | ---- |
| `observabilite/` | **nouveau** : `docker-compose.yml` (Collector + Jaeger, versions épinglées) et `otel-collector-config.yaml` |
| `parc/pom.xml`, `locations/pom.xml` | BOM OpenTelemetry 1.66.0 ; `opentelemetry-api` et `opentelemetry-instrumentation-annotations` 2.32.0 ; `opentelemetry-sdk-testing` (tests de `locations`) |
| `*/application.properties` | journal console avec `trace_id`/`span_id`, journal **fichier JSON ECS**, `log-startup-info=false` |
| `parc/.../ServiceParc.java` | événements `parc.retrait.refuse` / `parc.depot.refuse` (WARN, motif typé) ; span `@WithSpan("parc.consolidation_indice")` |
| `locations/.../ServiceLocations.java` | spans explicites `location.ouverture` et `location.restitution` (attributs du métier, événements, statut ERROR) ; événements `location.ouverte`, `location.cloturee` (INFO), `location.*_echouee` (WARN/ERROR) |
| `locations/.../ConfigurationCors.java` | autorise les en-têtes `traceparent` et `tracestate` venant du navigateur |
| `frontend/src/app/core/observabilite/` | `telemetrie.ts` (**seul** fichier qui configure le SDK navigateur, expérimental), `observabilite.ts` (un span par geste), `journal-navigateur.ts` (lignes JSON avec `trace_id`) |
| `frontend/src/app/parc/parc-store.ts`, `parc-page.*` | gestes `action.rafraichir`, `action.louer`, `action.rendre`, `action.voir_rapport` ; affichage du TraceId du dernier geste |
| `scripts/` | `demarrer.mjs` (`--agent`, `--fichier`), scénarios ajoutés, preuves (`prouver.mjs`), agrégation Q3, pilotage du navigateur |
| tests | `ServiceLocationsTelemetrieTest` (5 tests, SDK en mémoire), `parc-store-observabilite.spec.ts` (2 tests) |

### Limites connues

- Seules les **traces** passent par le Collector : les journaux restent dans des fichiers (`journaux/`), reliés aux traces par leurs identifiants. Il n'y a pas de métriques dans la partie obligatoire.
- L'instrumentation du navigateur est **expérimentale** chez OpenTelemetry ; elle est isolée dans `telemetrie.ts`.
- Les journaux du navigateur partent dans la **console** du navigateur. Le script `scenario-navigateur.mjs` les recopie dans `journaux/frontend.log`.
- Jaeger garde les traces **en mémoire** : un `docker compose down` les efface. Les preuves du rendu sont dans `../preuves/`.

---

## 2. Environnement (versions exactes utilisées)

| Outil | Version |
| ----- | ------- |
| Système | Ubuntu 24.04.4 LTS (noyau Linux 7.0), x86-64 |
| JDK | OpenJDK 17.0.21.1 |
| Maven | 3.8.7 |
| Node.js / npm | 22.23.3 / 10.9.9 |
| Docker / Compose | 29.1.3 / 2.40.3 |
| Agent Java OpenTelemetry | 2.32.0 (téléchargé, non versionné) |
| OpenTelemetry Collector | image `otel/opentelemetry-collector:0.162.0` |
| Jaeger | image `jaegertracing/jaeger:2.22.0` |
| API Java OpenTelemetry | BOM `io.opentelemetry:opentelemetry-bom:1.66.0` ; annotations 2.32.0 |
| Spring Boot | 4.1.1 (parent fourni) |
| Angular | 21.2.25 |
| OTel navigateur (versions **exactes**) | `@opentelemetry/api` 1.9.1, `sdk-trace-web` / `sdk-trace-base` / `resources` 2.12.0, `exporter-trace-otlp-http` / `instrumentation` 0.223.0, `browser-instrumentation` 0.8.1, `semantic-conventions` 1.43.0 |
| Navigateur des scénarios | Chromium (Playwright `chromium-1234`) ; tout Chrome/Chromium convient (variable `CHROME`) |
| Éditeur | aucun IDE : éditeur de texte + outils en ligne de commande ; assistant Claude Code (voir compte-rendu, § IA) |

---

## 3. Construction (depuis une copie fraîche)

```bash
node resources/telecharger-agent.mjs          # agent 2.32.0 -> ./opentelemetry-javaagent.jar
mvn -f parc/pom.xml clean package             # 9 tests ; -> parc/target/parc.jar
mvn -f locations/pom.xml clean package        # 21 tests (dont 1 du bonus D3) ; -> locations/target/locations.jar
cd frontend && npm ci && npm test -- --watch=false && cd ..   # 17 tests
```

Une ligne `ERROR ... location.ouverture_echouee` apparaît pendant les tests de `locations`. Elle est **attendue** : un test provoque volontairement l'indisponibilité du parc.

---

## 4. Démarrage

Ordre : l'infrastructure d'observabilité, puis `parc`, puis `locations`, puis le frontal. Ouvrez **quatre terminaux** :

```bash
npm run observabilite      # docker compose up -d : Collector (4317 gRPC, 4318 HTTP) + Jaeger (UI 16686)
npm run parc               # = node scripts/demarrer.mjs parc --agent --fichier         (port 8081)
npm run locations          # = node scripts/demarrer.mjs locations --agent --fichier    (port 8080)
npm run frontend           # = cd frontend && npm start                                (port 4200)
```

- Interface : <http://localhost:4200>. Le TraceId du dernier geste s'affiche sous le titre.
- Jaeger : <http://localhost:16686>, services `velos-frontend`, `locations` et `parc`.
- `--agent` attache l'agent Java (`-javaagent` avant `-jar`). `--fichier` écrit le journal JSON dans `journaux/<service>.log`, recréé à chaque démarrage.
- Tout autre argument passe à la JVM, par exemple `npm run parc -- -Dparc.consolidation-ms=1200`.
- `npm run parc:nu` et `npm run locations:nu` démarrent **sans** télémétrie, comme le projet fourni.
- Arrêt : Ctrl-C dans chaque terminal, puis `npm run observabilite:arret`.

---

## 5. Scénarios

| Commande | Scénario | But d'observation |
| -------- | -------- | ----------------- |
| `npm run scenarios` | 1 à 7, fournis | nominal, jalon métier, refus 409, échec 503, abonné refusé 401, rapport lent, restitution |
| `npm run scenario:navigateur` | **8** (ajouté) : six gestes réels dans Chromium sans tête (ouvrir, louer, rapport, louer ST-PEYROU, louer ST-GARE, rendre) | B3/B4 : un TraceId par geste, du clic au SQL du parc ; lignes du navigateur avec `trace_id` dans `journaux/frontend.log` |
| `npm run scenario:navigateur -- --propagation-cassee` | 8 bis, **contre-épreuve** (`?propagation=cassee`) | sans `traceparent`, la trace du navigateur reste seule et le dorsal ouvre une trace racine : c'est la panne « deux traces au lieu d'une » |
| `npm run scenarios:ajoutes -- station-inconnue` | **9** : location à `ST-AILLEURS` | Q2 : 4ᵉ échec (404), étape `retrait_parc`, cause `StationInconnue` ; WARN côté parc **et** côté locations, même `trace_id` |
| `npm run scenarios:ajoutes -- rapport-repete` | **10** : rapport ×5 | Q1 : `parc.consolidation_indice` est stable d'un échantillon à l'autre ; on ne conclut pas sur une seule mesure |
| `npm run scenarios:ajoutes -- parc-arrete` | **11** : parc **arrêté** (Ctrl-C dans son terminal), location à ST-MOSSON | Q2 : indisponibilité réelle. Aucun span du parc ; span client en ERROR avec `ConnectException` ; ERROR avec pile d'appels |

Sans argument, `npm run scenarios:ajoutes` joue 9 et 10. Chaque scénario ajouté imprime son but et les TraceId qu'il a produits.
Variante du 10, pour confirmer l'hypothèse de Q1 : `npm run parc -- -Dparc.consolidation-ms=1200`, puis `npm run scenarios:ajoutes -- rapport-repete`.

---

## 6. Observabilité : retrouver, corréler, diagnostiquer

| Besoin | Commande |
| ------ | -------- |
| Journaux structurés | `journaux/parc.log`, `journaux/locations.log` (JSON ECS, un objet par ligne) ; console lisible avec `{trace_id=… span_id=…}` |
| Arbre d'une trace | `node examples/lire-trace.mjs --trace <TraceId>` |
| Lignes de journal d'une trace | `node examples/relier-journal-trace.mjs --journal journaux/locations.log --trace <TraceId>` |
| Preuve de propagation (B3) | `node scripts/prouver.mjs propagation --trace <TraceId>` : liste les arcs parent → enfant qui franchissent un processus |
| Preuve ligne ↔ span (B4) | `node scripts/prouver.mjs correlation --journal journaux/locations.log --evenement location.ouverte [--trace <id>]` |
| Q3 (comptes et montants) | `npm run q3` |
| Capture de Jaeger | `node scripts/capturer-jaeger.mjs --trace <id> --sortie trace.png` |

**Rejouer le diagnostic Q1 (lenteur).** Lancez `npm run scenarios:ajoutes -- rapport-repete`, puis `lire-trace` sur l'un des TraceId : `parc.consolidation_indice` pèse environ 90 % de la trace. Contre-épreuve : relancez le parc avec `-Dparc.consolidation-ms=1200`, et le span passe à environ 1200 ms.

**Rejouer le diagnostic Q2 (échec).** Lancez `npm run scenario:navigateur` et prenez le TraceId du geste « louer a ST-PEYROU ». Lancez ensuite `lire-trace`, puis `relier-journal-trace` sur `journaux/locations.log` et sur `journaux/parc.log` : la ligne ERROR de `locations` et la ligne WARN `station_hors_service` du parc portent ce même TraceId. Pour comparer avec une vraie indisponibilité, jouez le scénario 11.

---

## 7. Validation

```bash
npm run verifier        # 21 contrôles fonctionnels (services instrumentés en marche)
npm run sentinelle      # confidentialité : fichiers de journaux/ ET spans de Jaeger
```

| Point de contrôle | Où le vérifier |
| ----------------- | -------------- |
| A0 / C1 : 21 contrôles, instrumentation comprise | `npm run verifier` → `OK … (21 contrôles)` |
| A2 : un événement métier typé, émis une fois | `grep location.ouverte journaux/locations.log` |
| A3 / C3 : sentinelle | `npm run sentinelle` → `OK` (≥ 2 fichiers et 3 services Jaeger) |
| B1 : deux services, une trentaine de spans pour une restitution | Jaeger, opération `POST /locations/{reference}/restitution` |
| B3 : un seul TraceId sur trois services | `scenario:navigateur`, puis `prouver.mjs propagation` (5 arcs inter-processus pour « louer ») |
| B4 : même TraceId et même SpanId | `prouver.mjs correlation` → `meme TraceId : OUI   meme SpanId : OUI` |
| Tests | § 3 (9 + 20 + 17) |

Les sorties de référence sont dans `../preuves/` : `validation/`, `scenarios/`, `traces/`, `journaux/` et `diagnostics/`.

---

## 8. Dépannage

| Symptôme | Cause et remède |
| -------- | --------------- |
| `agent absent — telechargez-le` au démarrage avec `--agent` | lancer `node resources/telecharger-agent.mjs` (réseau requis) |
| Jaeger vide | le Collector ne tourne pas (`docker ps`) ; ou le service a été lancé sans `--agent` ; ou il faut attendre environ 1 s (envoi par lots) |
| Deux traces au lieu d'une (navigateur et dorsal séparés) | URL de `?propagation=cassee` ; ou en-tête `traceparent` refusé par CORS (`ConfigurationCors`) ; ou requête hors de `propagateTraceHeaderCorsUrls` |
| Aucun span `velos-frontend` | le Collector refuse l'origine : `cors.allowed_origins` doit contenir `http://localhost:4200` |
| `le navigateur ne repond pas sur son port de debogage` | Chromium absent (définir `CHROME=/chemin/vers/chrome`) ; ou bac à sable refusé (le script passe déjà `--no-sandbox`) |
| `le port 8080 (ou 8081) est deja occupe` | un service tourne encore : Ctrl-C, ou `ss -ltnp \| grep 808` |
| `scenario 11 … arretez d abord le service du parc` | normal : ce scénario exige le parc **arrêté** |
| Conteneur `velos-collector` en conflit au démarrage | `npm run observabilite:arret`, puis relancer |

---

## 9. Bonus

Les bonus de la partie D sont dans cette copie ; leur procédure est dans `BONUS.md`.

## 10. Liens

Voir `../liens.txt` (dépôt Git et vidéo de démonstration).
