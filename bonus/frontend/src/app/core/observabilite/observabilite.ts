/**
 * L'observabilité vue par l'application.
 *
 * <p>C'est la seule porte par laquelle une fonctionnalité parle de
 * télémétrie. Ce fichier n'importe que `@opentelemetry/api`, stable (1.x) ;
 * les paquets expérimentaux sont enfermés dans `telemetrie.ts`.</p>
 *
 * <p>Une seule opération : {@link Observabilite.geste}, « ce que
 * l'utilisateur vient de faire mérite un span ». L'instrumentation
 * automatique de `fetch` sait qu'une requête est partie ; elle ne sait pas
 * que l'utilisateur a cliqué sur « Louer ».</p>
 */
import { Injectable } from '@angular/core';
import {
  Context,
  SpanStatusCode,
  context,
  isSpanContextValid,
  trace,
} from '@opentelemetry/api';

/** Ce qu'un geste en cours offre à la couche application. */
export interface Geste {
  /** Identifiant de la trace du geste (32 hex), ou '' sans télémétrie. */
  readonly traceId: string;

  /** Identifiant du span du geste (16 hex), ou '' sans télémétrie. */
  readonly spanId: string;

  /**
   * Exécute `appel` avec le span du geste comme span ACTIF.
   *
   * <p>Pourquoi. Le gestionnaire de contexte par défaut du navigateur
   * (StackContextManager) perd le contexte au premier `await` : la deuxième
   * requête d'un geste (par exemple le rechargement des stations après une
   * location) partirait sans parent, dans une trace à elle. On réinstalle
   * donc le contexte, de façon SYNCHRONE, au moment où chaque requête part.
   * `firstValueFrom` souscrit tout de suite, et `fetch` est appelé pendant
   * la souscription : il lit alors le bon parent.</p>
   */
  dans<T>(appel: () => T): T;

  /** Ajoute un attribut du métier au span du geste. */
  attribut(cle: string, valeur: string | number | boolean): void;

  /** Met le span du geste en erreur, avec une cause à cardinalité bornée. */
  echec(message: string, attributs?: Record<string, string | number>): void;
}

/** Nom et version du tracer : c'est ce qui distingue nos spans de ceux de `fetch`. */
const TRACER = 'hai913i.tp3.frontend';
const VERSION = '1.0.0';

@Injectable({ providedIn: 'root' })
export class Observabilite {
  /**
   * Exécute un geste de l'utilisateur dans un span nommé d'après le GESTE
   * (`action.louer`), jamais d'après la méthode ni la route.
   *
   * <p>Le span se ferme quand TOUT le geste est fini, rechargements compris :
   * sa durée est celle que l'utilisateur a attendue.</p>
   */
  async geste<T>(nom: string, travail: (geste: Geste) => Promise<T>): Promise<T> {
    const span = trace.getTracer(TRACER, VERSION).startSpan(nom);
    const contexteGeste: Context = trace.setSpan(context.active(), span);
    const sc = span.spanContext();
    const valide = isSpanContextValid(sc);

    const geste: Geste = {
      traceId: valide ? sc.traceId : '',
      spanId: valide ? sc.spanId : '',
      dans: (appel) => context.with(contexteGeste, appel),
      attribut: (cle, valeur) => {
        span.setAttribute(cle, valeur);
      },
      echec: (message, attributs = {}) => {
        span.setAttributes(attributs);
        span.setStatus({ code: SpanStatusCode.ERROR, message });
      },
    };

    try {
      return await context.with(contexteGeste, () => travail(geste));
    } catch (e) {
      //  Un échec qui n'aurait pas été traduit par la couche application.
      span.recordException(e instanceof Error ? e : String(e));
      span.setStatus({ code: SpanStatusCode.ERROR });
      throw e;
    } finally {
      span.end();
    }
  }
}
