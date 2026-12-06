/**
 * Le journal du navigateur.
 *
 * <p>Les journaux OpenTelemetry en JavaScript sont encore « en
 * développement » : on journalise donc dans la console, mais en STRUCTURÉ —
 * une ligne JSON par événement, un nom d'événement stable, des champs
 * nommés — et on y ajoute à la main l'identifiant de trace.</p>
 *
 * <p>Côté Java, l'agent dépose trace_id et span_id dans le MDC de SLF4J sans
 * que personne ne les écrive. Ici, personne ne le fait : c'est l'appelant
 * qui les PASSE, parce qu'il les tient depuis le début du geste. Un
 * événement est presque toujours journalisé après une réponse reçue, donc
 * après un `await`, quand le contexte actif est déjà perdu (annexe 1, § 6).</p>
 *
 * <p>OÙ L'ON JOURNALISE. Dans la couche application (`parc-store.ts`), pas
 * dans les composants (afficher n'est pas un événement), ni dans l'accès au
 * service (le span automatique de `fetch` dit déjà la route, le statut et la
 * durée).</p>
 *
 * <p>CE QU'ON N'Y MET JAMAIS. Ni la demande de location, ni le courriel, ni
 * le mot de passe : ils n'existent que dans `parc-api.ts`, et rien de ce qui
 * est journalisé ne les voit passer.</p>
 */
import { Injectable } from '@angular/core';

export type Champs = Record<string, string | number | boolean | undefined>;

/** Les champs de corrélation, que l'appelant tient depuis le début du geste. */
export interface Correlation {
  readonly traceId: string;
  readonly spanId: string;
}

@Injectable({ providedIn: 'root' })
export class JournalNavigateur {
  info(evenement: string, correlation: Correlation, champs: Champs = {}): void {
    this.ecrire('info', evenement, correlation, champs);
  }

  warn(evenement: string, correlation: Correlation, champs: Champs = {}): void {
    this.ecrire('warn', evenement, correlation, champs);
  }

  error(evenement: string, correlation: Correlation, champs: Champs = {}): void {
    this.ecrire('error', evenement, correlation, champs);
  }

  private ecrire(
    niveau: 'info' | 'warn' | 'error',
    evenement: string,
    correlation: Correlation,
    champs: Champs,
  ): void {
    console[niveau](
      JSON.stringify({
        '@timestamp': new Date().toISOString(),
        niveau: niveau.toUpperCase(),
        service: 'velos-frontend',
        message: evenement,
        ...champs,
        //  Une ligne sans identifiant de trace n'est corrélable à rien.
        trace_id: correlation.traceId || undefined,
        span_id: correlation.spanId || undefined,
      }),
    );
  }
}
