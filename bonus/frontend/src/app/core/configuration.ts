/**
 * Configuration de l'application désignant un seul endroit pour les constantes
 * d'infrastructure.
 *
 * <p>Aucune URL ne doit être écrite en dur dans le code d'une
 * fonctionnalité.</p>
 *
 * <p>Le mécanisme recommandé par Angular aujourd'hui :
 * un <code>InjectionToken</code> fourni par l'application.</p>
 *
 * <p>TP 3 : on y ajoute où part la télémétrie du navigateur (le Collector)
 * et un interrupteur de démonstration. Quand on se demande « où part la
 * télémétrie ? », c'est le seul fichier à ouvrir.</p>
 */
import { InjectionToken } from '@angular/core';

export interface ConfigurationApplication {
  /**
   * Origine du service des locations (le seul service que l'on appelle).
   * Sert aussi à AUTORISER la propagation de `traceparent` vers lui.
   */
  readonly urlLocations: string;

  /** Où part la télémétrie du navigateur : le récepteur OTLP/HTTP du Collector. */
  readonly urlCollecteurOtlp: string;

  /** Identité de cette application dans les traces. Distincte des deux services. */
  readonly nomService: string;

  readonly versionService: string;

  /**
   * Interrupteur de démonstration, activé par `?propagation=cassee`.
   *
   * <p>Il ne coupe pas la télémétrie : il retire seulement l'autorisation
   * d'envoyer `traceparent` vers une autre origine (annexe 1, § 9, deuxième
   * cause). Les requêtes aboutissent, et l'on obtient deux traces au lieu
   * d'une. Sert de contre-épreuve à l'étape B3.</p>
   */
  readonly propagationCassee: boolean;
}

export const CONFIGURATION = new InjectionToken<ConfigurationApplication>(
  'configuration de l application',
);

export function configurationParDefaut(
  recherche: string = typeof window === 'undefined' ? '' : window.location.search,
): ConfigurationApplication {
  return {
    urlLocations: 'http://localhost:8080',
    urlCollecteurOtlp: 'http://localhost:4318/v1/traces',
    nomService: 'velos-frontend',
    versionService: '1.0.0',
    propagationCassee: new URLSearchParams(recherche).get('propagation') === 'cassee',
  };
}
