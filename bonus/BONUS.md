# Bonus de la partie D (D1, D2, D3, D4)

`bonus/` est une **copie** de `source/` (parties A à C), à laquelle s'ajoutent les quatre bonus. `source/` n'en contient aucun.
Construction, démarrage et scénarios sont **identiques** au `README.md` de cette copie. Seules les différences sont décrites ici.
Le frontal n'est pas modifié : `npm run frontend` (après `cd frontend && npm ci`), ou celui de `source/`.

| Fichier | Changement | Bonus |
| ------- | ---------- | ----- |
| `observabilite/docker-compose.yml` | Collector **contrib** 0.162.0 ; Prometheus `prom/prometheus:v3.8.0` (port 9090) ; volume `observabilite/sorties/` | D2, D4 |
| `observabilite/otel-collector-config.yaml` | processeur `attributes/minimisation`, deux pipelines de traces (brute / minimisée) vers `file/avant` et `file/apres` ; pipeline `metrics` (`filter/metier`, exportateur `prometheus` :8889) | D2, D3, D4 |
| `observabilite/prometheus.yml` | une cible : `collector:8889` | D4 |
| `scripts/lib.mjs` | `OTEL_METRICS_EXPORTER=otlp`, intervalle 5 s ; service `parc-spoon` | D3, D1 |
| `locations/.../ServiceLocations.java` | compteur `velos.locations.ouvertures` | D3 |
| `locations/.../ServiceLocationsMetriqueTest.java` | la borne de cardinalité, testée | D3 |
| `spoon-instrumenteur/`, `scripts/instrumenter-spoon.mjs` | la règle Spoon et son enchaînement | D1 |
| `scripts/comparer-avant-apres.mjs` | la comparaison D2 sur une même trace | D2 |

## Procédure

```bash
cd bonus
node resources/telecharger-agent.mjs
mvn -f parc/pom.xml clean package && mvn -f locations/pom.xml clean package   # 9 + 21 tests
mkdir -p observabilite/sorties && chmod 777 observabilite/sorties             # le Collector écrit en uid 10001
npm run observabilite                     # Collector contrib + Jaeger + Prometheus
npm run parc ; npm run locations ; npm run frontend          # trois terminaux

# D2 : jouer un parcours, puis comparer une trace avant / après le processeur
node scripts/scenario-navigateur.mjs      # note le TraceId de « louer a ST-COMEDIE »
node scripts/comparer-avant-apres.mjs --trace <TraceId>

# D3 / D4 : la série dans Prometheus (http://localhost:9090)
curl -s 'localhost:9090/api/v1/query?query=velos_locations_ouvertures_total'

# D1 : transformer le parc avec Spoon, construire avec les tests, comparer
node scripts/instrumenter-spoon.mjs       # -> parc-spoon/, construit, 9 tests
# Ctrl-C sur le parc, puis :
node scripts/demarrer.mjs parc-spoon --agent
node resources/scenarios.mjs && node examples/lire-trace.mjs --trace <id>
```

Les sorties de référence sont dans `../preuves/bonus/`. L'analyse (gains, pertes, cardinalité, comparaison Spoon / main) est au § 12 du compte-rendu.
