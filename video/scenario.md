# Scénario de la vidéo de démonstration (§ 6.4 du sujet)

À enregistrer avec un enregistreur d'écran (OBS, ou `ffmpeg -f x11grab`). Quatre terminaux sont ouverts sur `source/`, plus un navigateur.
Placez le fichier final ici, sous le nom `demonstration.mp4`, ou mettez son URL dans `../liens.txt`, dans le compte-rendu et dans le README.

| Ordre | Ce que l'on montre | Commandes | Étape |
|---|---|---|---|
| 1 | état propre et construction | `rm -rf */target journaux` ; `node resources/telecharger-agent.mjs` ; `mvn -f parc/pom.xml clean package` ; `mvn -f locations/pom.xml clean package` | C3 |
| 2 | l'infrastructure démarre, versions épinglées | `npm run observabilite` ; `docker ps` ; ouvrir <http://localhost:16686> | B1 |
| 3 | les deux services avec l'agent, puis le frontal | `npm run parc` ; `npm run locations` ; `npm run frontend` | B1, B3 |
| 4 | les 21 contrôles avec l'instrumentation | `npm run verifier` | C1 |
| 5 | scénario nominal dans le navigateur : louer à ST-COMEDIE ; le TraceId s'affiche ; journaux structurés | clic « Louer » ; `tail -n 3 journaux/locations.log` ; console du navigateur (F12) | A2 |
| 6 | trace de bout en bout, du clic au SQL, 3 services | Jaeger : coller le TraceId affiché ; `node scripts/prouver.mjs propagation --trace <id>` | B3 |
| 7 | contre-épreuve : <http://localhost:4200/?propagation=cassee>, deux traces | même geste, puis Jaeger | B3 |
| 8 | corrélation journal ↔ trace | `node scripts/prouver.mjs correlation --journal journaux/locations.log --evenement location.ouverte` ; `node examples/relier-journal-trace.mjs --journal journaux/locations.log --trace <id>` | B4 |
| 9 | le cas lent : rapport, où passe le temps ; puis `-Dparc.consolidation-ms=1200` | clic « Rapport » ; `node examples/lire-trace.mjs --trace <id>` ; `npm run scenarios:ajoutes -- rapport-repete` | C2 (Q1) |
| 10 | le cas en échec : louer à ST-PEYROU ; ligne ERROR + span ERROR, même identifiant ; puis parc arrêté (scénario 11) | clic ; `lire-trace` ; `relier-journal-trace` sur `locations.log` et `parc.log` ; Ctrl-C sur le parc ; `npm run scenarios:ajoutes -- parc-arrete` | C2 (Q2) |
| 11 | Q3 | `npm run q3` | C2 (Q3) |
| 12 | la sentinelle passe | `npm run sentinelle` | A3, C3 |
| 13 | (bonus) `bonus/` : avant / après au Collector, Prometheus, Spoon | voir `bonus/BONUS.md` | D1–D4 |

Commentaire oral facultatif ; un texte à l'écran qui rappelle l'étape du sujet suffit.
