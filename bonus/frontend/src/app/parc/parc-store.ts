/**
 * L'état de l'application et ses quatre gestes.
 *
 * <p>C'est la couche application du navigateur.
 * Elle sait ce que l'utilisateur veut faire,
 * enchaîne les appels au service dorsal,
 * et traduit le résultat en état affichable.
 * Elle ne connaît pas le DOM.</p>
 *
 * <p>Les composants ne font qu'afficher ce qu'elle expose et appeler ses
 * méthodes ; aucun composant n'appelle {@link ParcApi} directement.</p>
 *
 * <p><b>TP 3 — l'observation est ici, et seulement ici, parce que c'est la
 * frontière du geste.</b> Un composant ne fait qu'afficher ; l'accès au
 * service (`parc-api.ts`) a déjà son span automatique (celui de `fetch`).
 * Seule cette couche sait que l'utilisateur a voulu LOUER, et pas
 * seulement qu'un POST est parti. Elle porte donc :</p>
 * <ul>
 *   <li>un span par geste — `action.rafraichir`, `action.louer`,
 *       `action.rendre`, `action.voir_rapport` — qui devient le parent des
 *       requêtes, et donc la racine de la trace de bout en bout ;</li>
 *   <li>le journal du navigateur, qui porte le trace_id du geste.</li>
 * </ul>
 * <p>Elle n'importe rien d'OpenTelemetry : elle passe par
 * {@link Observabilite}.</p>
 */
import { computed, inject, Injectable, signal } from '@angular/core';
import { firstValueFrom, Observable } from 'rxjs';

import { Geste, Observabilite } from '../core/observabilite/observabilite';
import { JournalNavigateur } from '../core/observabilite/journal-navigateur';
import { Echec, echecDepuis } from './parc-errors';
import { ParcApi } from './parc-api';
import { Location, Rapport, Station } from './parc-models';

export type Resultat =
  | { readonly etat: 'vide' }
  | { readonly etat: 'succes'; readonly message: string }
  | { readonly etat: 'echec'; readonly echec: Echec };

@Injectable({ providedIn: 'root' })
export class ParcStore {
  private readonly api = inject(ParcApi);
  private readonly observabilite = inject(Observabilite);
  private readonly journal = inject(JournalNavigateur);

  private readonly _stations = signal<readonly Station[]>([]);
  private readonly _locations = signal<readonly Location[]>([]);
  private readonly _rapport = signal<Rapport | null>(null);
  private readonly _resultat = signal<Resultat>({ etat: 'vide' });
  private readonly _enCours = signal(false);
  private readonly _trace = signal('');

  readonly stations = this._stations.asReadonly();
  readonly locations = this._locations.asReadonly();
  readonly rapport = this._rapport.asReadonly();
  readonly resultat = this._resultat.asReadonly();
  readonly enCours = this._enCours.asReadonly();
  /** TraceId du dernier geste : c'est lui qu'on colle dans Jaeger. */
  readonly trace = this._trace.asReadonly();

  readonly locationsEnCours = computed(() =>
    this._locations().filter((l) => l.etat === 'EN_COURS'),
  );

  // Les quatre gestes

  /** Charge les stations, puis les locations (l'état initial de la page). */
  rafraichir(): Promise<void> {
    return this.geste('action.rafraichir', async (g) => {
      const stations = await this.appeler(g, this.api.stations());
      const locations = await this.appeler(g, this.api.locations());
      this._stations.set(stations);
      this._locations.set(locations);
      const louables = stations.filter((s) => s.louable).length;
      return `${stations.length} stations, dont ${louables} louables`;
    });
  }

  louer(codeStation: string): Promise<void> {
    return this.geste('action.louer', async (g) => {
      g.attribut('location.station_depart', codeStation);
      const location = await this.appeler(g, this.api.ouvrir(codeStation));
      g.attribut('location.reference', location.reference);
      //  Le seul succès journalisé au navigateur : l'instant où l'utilisateur
      //  a reçu la confirmation. Il relie « j'ai loué à 10 h 02 » à une trace.
      this.journal.info('ui.location_confirmee', g, {
        'location.reference': location.reference,
        'location.station_depart': codeStation,
      });
      await this.recharger(g);
      return `location ${location.reference} ouverte : vélo ${location.identifiantVelo}`;
    });
  }

  rendre(reference: string, codeStation: string): Promise<void> {
    return this.geste('action.rendre', async (g) => {
      g.attribut('location.reference', reference);
      g.attribut('location.station_arrivee', codeStation);
      const location = await this.appeler(g, this.api.restituer(reference, codeStation));
      await this.recharger(g);
      return (
        `location ${location.reference} clôturée : ${location.dureeMinutes} min, ` +
        `${location.montant} €`
      );
    });
  }

  /** Le geste long. */
  voirRapport(reference: string): Promise<void> {
    return this.geste('action.voir_rapport', async (g) => {
      g.attribut('location.reference', reference);
      const rapport = await this.appeler(g, this.api.rapport(reference));
      this._rapport.set(rapport);
      return `rapport de ${rapport.reference} établi`;
    });
  }

  // l'enveloppe

  /**
   * Un geste de l'utilisateur générant un état d'attente d'un travail, un résultat,
   * et éventuellement un échec traduit.
   *
   * <p>TP 3 : le geste est un span ; un échec le met en erreur et produit
   * une ligne de journal dont le niveau suit la catégorie :</p>
   * <ul>
   *   <li>`refus-du-service` → WARN : le service a répondu non, il va bien ;</li>
   *   <li>`injoignable`, `inattendu` → ERROR : la réponse n'est jamais
   *       arrivée, ou le défaut est chez nous. C'est le seul signal qui
   *       existe quand le service est arrêté : aucune trace dorsale ne
   *       l'enregistrera.</li>
   * </ul>
   */
  private async geste(nom: string, travail: (g: Geste) => Promise<string>): Promise<void> {
    this._enCours.set(true);
    this._resultat.set({ etat: 'vide' });
    await this.observabilite.geste(nom, async (g) => {
      try {
        this._resultat.set({ etat: 'succes', message: await travail(g) });
      } catch (cause) {
        const echec = echecDepuis(cause);
        g.echec(echec.message, { 'geste.echec.categorie': echec.categorie });
        const champs = {
          'geste.nom': nom,
          'geste.echec.categorie': echec.categorie,
          'http.response.status_code': echec.statut,
        };
        if (echec.categorie === 'refus-du-service') {
          this.journal.warn('ui.geste_refuse', g, champs);
        } else {
          this.journal.error('ui.geste_en_echec', g, champs);
        }
        this._resultat.set({ etat: 'echec', echec });
      } finally {
        this._trace.set(g.traceId);
        this._enCours.set(false);
      }
    });
  }

  /** Recharge stations et locations après un geste qui les modifie. */
  private async recharger(g: Geste): Promise<void> {
    this._stations.set(await this.appeler(g, this.api.stations()));
    this._locations.set(await this.appeler(g, this.api.locations()));
  }

  /**
   * Souscrit à l'observable DANS le contexte du geste.
   *
   * <p>`firstValueFrom` souscrit de façon synchrone, et `fetch` part pendant
   * la souscription : il voit le span du geste comme parent, même pour la
   * deuxième requête d'un geste, après un `await` qui a fait perdre le
   * contexte au navigateur.</p>
   */
  private appeler<T>(g: Geste, source: Observable<T>): Promise<T> {
    return g.dans(() => firstValueFrom(source));
  }
}
