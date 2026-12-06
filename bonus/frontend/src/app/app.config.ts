/**
 * Les fournisseurs de l'application.
 *
 * <ol>
 *   <li><b>la configuration</b> est un jeton injectable, pas une constante
 *       recopiée dans le code des fonctionnalités ;</li>
 *   <li><b>HttpClient</b> est fourni avec <code>withFetch()</code> : le
 *       transport est donc <code>fetch</code>, et non
 *       <code>XMLHttpRequest</code>.</li>
 *   <li><b>TP 3 — la télémétrie démarre avant l'application</b>, par un
 *       initialiseur.</li>
 * </ol>
 *
 * <p>⚠️ TP 3 : <code>withFetch()</code> est désormais porteur. Seul `fetch`
 * est instrumenté (telemetrie.ts). Sans cette option, Angular 21 passe par
 * XMLHttpRequest : tout fonctionne, et la trace de bout en bout disparaît
 * sans un message (annexe 1, § 9, première cause).</p>
 */
import {
  ApplicationConfig,
  inject,
  provideAppInitializer,
  provideBrowserGlobalErrorListeners,
} from '@angular/core';
import { provideHttpClient, withFetch } from '@angular/common/http';

import { CONFIGURATION, configurationParDefaut } from './core/configuration';
import { Telemetrie } from './core/observabilite/telemetrie';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    { provide: CONFIGURATION, useFactory: () => configurationParDefaut() },
    provideHttpClient(withFetch()),
    //  S'exécute avant le premier rendu, donc avant la première requête :
    //  l'instrumentation est en place quand le premier geste part.
    provideAppInitializer(() => inject(Telemetrie).demarrer()),
  ],
};
