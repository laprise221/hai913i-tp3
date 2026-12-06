/**
 * Démarrage de la télémétrie du navigateur.
 *
 * ⚠️  C'EST LE SEUL FICHIER VOLATIL DU FRONTAL.
 *
 * La documentation d'OpenTelemetry le dit : « Client instrumentation for the
 * browser is experimental and mostly unspecified. » Les noms de paquets et
 * les interfaces peuvent changer d'une version à l'autre. Ce n'est pas une
 * raison de l'écarter, c'en est une de l'ISOLER : ce fichier est le seul à
 * importer le SDK, l'exportateur et l'instrumentation. Le reste de
 * l'application ne connaît que `@opentelemetry/api` (stable, 1.x), par
 * `observabilite.ts`.
 *
 * Versions épinglées (package.json, sans ^) :
 *   @opentelemetry/sdk-trace-web 2.12.0, exporter-trace-otlp-http 0.223.0,
 *   browser-instrumentation 0.8.1 (sous-chemin ./experimental/fetch).
 *
 * Ce qu'on fait, et ce qu'on ne fait pas :
 *   · TRACES   — oui. Un span par geste (manuel, observabilite.ts) et un span
 *                par requête `fetch` (automatique, ici), avec l'en-tête
 *                `traceparent` qui relie le clic au service des locations.
 *   · JOURNAUX — pas par OpenTelemetry (encore « en développement » en
 *                JavaScript). Le navigateur journalise en console, en
 *                structuré, avec le trace_id ajouté à la main
 *                (journal-navigateur.ts).
 *   · MÉTRIQUES — non : aucune des trois questions ne les demande côté
 *                navigateur.
 */
import { inject, Injectable } from '@angular/core';
import { FetchInstrumentation } from '@opentelemetry/browser-instrumentation/experimental/fetch';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { registerInstrumentations } from '@opentelemetry/instrumentation';
import { resourceFromAttributes } from '@opentelemetry/resources';
import { BatchSpanProcessor } from '@opentelemetry/sdk-trace-base';
import { WebTracerProvider } from '@opentelemetry/sdk-trace-web';
import { ATTR_SERVICE_NAME, ATTR_SERVICE_VERSION } from '@opentelemetry/semantic-conventions';

import { CONFIGURATION } from '../configuration';

/** Échappe une URL pour l'insérer telle quelle dans une expression régulière. */
const litteral = (url: string) => url.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

@Injectable({ providedIn: 'root' })
export class Telemetrie {
  private readonly configuration = inject(CONFIGURATION);
  private demarree = false;

  /**
   * Installe le fournisseur de traces et l'instrumentation de `fetch`.
   *
   * <p>Appelé par `provideAppInitializer` (app.config.ts), donc AVANT le
   * premier rendu et avant la première requête : une instrumentation posée
   * après le premier `fetch` ne le verrait pas.</p>
   */
  demarrer(): void {
    if (this.demarree) {
      return;
    }
    this.demarree = true;
    const { urlCollecteurOtlp, urlLocations, nomService, versionService, propagationCassee } =
      this.configuration;

    const fournisseur = new WebTracerProvider({
      resource: resourceFromAttributes({
        [ATTR_SERVICE_NAME]: nomService,
        [ATTR_SERVICE_VERSION]: versionService,
        'service.namespace': 'velos',
      }),
      spanProcessors: [
        new BatchSpanProcessor(new OTLPTraceExporter({ url: urlCollecteurOtlp }), {
          scheduledDelayMillis: 500,
        }),
      ],
    });
    //  Enregistre le fournisseur comme fournisseur GLOBAL : c'est par lui
    //  qu'observabilite.ts, qui n'importe que l'API, obtient un vrai tracer.
    //  Le gestionnaire de contexte par défaut (StackContextManager) suffit :
    //  observabilite.ts réinstalle le contexte du geste autour de chaque appel.
    fournisseur.register();

    //  Les spans partent par lots, toutes les 500 ms. Un onglet fermé entre
    //  deux lots emporterait le dernier geste : on vide le lot quand la page
    //  disparaît (constaté en B3 : les derniers gestes manquaient à Jaeger).
    if (typeof window !== 'undefined') {
      window.addEventListener('pagehide', () => void fournisseur.forceFlush());
    }

    registerInstrumentations({
      tracerProvider: fournisseur,
      instrumentations: [
        new FetchInstrumentation({
          //  L'exportateur envoie ses lots par `fetch`. Sans cette exclusion,
          //  chaque envoi produirait un span, donc un envoi, donc un span :
          //  une trace parasite par lot (annexe 1, § 9).
          ignoreUrls: [new RegExp('^' + litteral(urlCollecteurOtlp))],
          //  Par prudence, l'instrumentation n'ajoute PAS `traceparent` à une
          //  requête vers une autre origine (8080 n'est pas 4200). Il faut
          //  l'autoriser explicitement, sinon : deux traces, aucune erreur.
          propagateTraceHeaderCorsUrls: propagationCassee
            ? []
            : [new RegExp('^' + litteral(urlLocations))],
        }),
      ],
    });

    if (propagationCassee) {
      console.warn(
        JSON.stringify({
          niveau: 'WARN',
          message: 'telemetrie.propagation_desactivee',
          'telemetrie.raison': 'demonstration ?propagation=cassee',
        }),
      );
    }
  }
}
