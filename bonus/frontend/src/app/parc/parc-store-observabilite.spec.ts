/**
 * TP 3 — ce que l'observation du navigateur promet, vérifié sans Collector.
 *
 * <p>Un fournisseur de traces du SDK (sans exportateur) est installé pour que
 * les spans aient de vrais identifiants. Le vrai {@link ParcApi} est
 * branché sur `HttpTestingController` : la demande de location part donc
 * AVEC le mot de passe, comme en production, et l'on vérifie qu'il ne
 * ressort dans aucune ligne de journal.</p>
 */
import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { trace } from '@opentelemetry/api';
import { BasicTracerProvider } from '@opentelemetry/sdk-trace-base';
import { vi } from 'vitest';

import { CONFIGURATION } from '../core/configuration';
import { ABONNE, MOT_DE_PASSE } from './parc-api';
import { ParcStore } from './parc-store';

const DORSAL = 'http://dorsal.test';

describe('ParcStore — observabilite', () => {
  let store: ParcStore;
  let http: HttpTestingController;
  let lignes: string[];

  beforeAll(() => {
    trace.setGlobalTracerProvider(new BasicTracerProvider());
  });

  afterAll(() => {
    trace.disable();
  });

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: CONFIGURATION,
          useValue: {
            urlLocations: DORSAL,
            urlCollecteurOtlp: 'http://collecteur.test/v1/traces',
            nomService: 'velos-frontend',
            versionService: 'test',
            propagationCassee: false,
          },
        },
      ],
    });
    store = TestBed.inject(ParcStore);
    http = TestBed.inject(HttpTestingController);
    lignes = [];
    for (const niveau of ['info', 'warn', 'error'] as const) {
      vi.spyOn(console, niveau).mockImplementation((t: unknown) => {
        lignes.push(String(t));
      });
    }
  });

  afterEach(() => {
    vi.restoreAllMocks();
    http.verify();
  });

  /** Laisse partir les requêtes en attente (elles partent après un `await`). */
  const tic = () => new Promise((r) => setTimeout(r, 0));

  it('un refus produit une ligne WARN structuree portant le TraceId du geste', async () => {
    const geste = store.louer('ST-PEYROU');
    http
      .expectOne(`${DORSAL}/locations`)
      .flush({ detail: 'station hors service : ST-PEYROU' }, { status: 503, statusText: 'x' });
    await geste;

    const ligne = JSON.parse(lignes.find((l) => l.includes('ui.geste_refuse'))!);
    expect(ligne.niveau).toBe('WARN');
    expect(ligne['geste.nom']).toBe('action.louer');
    expect(ligne['geste.echec.categorie']).toBe('refus-du-service');
    expect(ligne['http.response.status_code']).toBe(503);
    expect(ligne.trace_id).toMatch(/^[0-9a-f]{32}$/);
    expect(ligne.trace_id).toBe(store.trace());
  });

  it('une location confirmee est journalisee une fois, sans le secret ni l adresse', async () => {
    const geste = store.louer('ST-COMEDIE');
    const demande = http.expectOne(`${DORSAL}/locations`);
    //  Le secret part bien : c'est ce qui rend son absence vérifiable.
    expect(JSON.stringify(demande.request.body)).toContain(MOT_DE_PASSE);
    demande.flush({ reference: 'L-0001', identifiantVelo: 'V-0006' });
    await tic();
    http.expectOne(`${DORSAL}/stations`).flush([]);
    await tic();
    http.expectOne(`${DORSAL}/locations`).flush([]);
    await geste;

    const confirmations = lignes.filter((l) => l.includes('ui.location_confirmee'));
    expect(confirmations).toHaveLength(1);
    expect(JSON.parse(confirmations[0])['location.reference']).toBe('L-0001');
    for (const l of lignes) {
      expect(l).not.toContain(MOT_DE_PASSE);
      expect(l).not.toContain(ABONNE);
      expect(l).not.toContain('motDePasse');
    }
  });
});
