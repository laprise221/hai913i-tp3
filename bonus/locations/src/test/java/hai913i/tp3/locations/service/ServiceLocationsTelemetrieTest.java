package hai913i.tp3.locations.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.math.BigDecimal;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import hai913i.tp3.locations.depot.LocationDepot;
import hai913i.tp3.locations.domaine.EtatLocation;
import hai913i.tp3.locations.domaine.Location;
import hai913i.tp3.locations.parc.MouvementDistant;
import hai913i.tp3.locations.parc.MouvementRefuse;
import hai913i.tp3.locations.parc.ParcDistant;
import hai913i.tp3.locations.parc.StationDistante;
import io.opentelemetry.api.GlobalOpenTelemetry;
import io.opentelemetry.api.trace.StatusCode;
import io.opentelemetry.sdk.OpenTelemetrySdk;
import io.opentelemetry.sdk.testing.exporter.InMemorySpanExporter;
import io.opentelemetry.sdk.trace.SdkTracerProvider;
import io.opentelemetry.sdk.trace.data.SpanData;
import io.opentelemetry.sdk.trace.export.SimpleSpanProcessor;

/**
 * TP 3 — ce que l'instrumentation manuelle du service promet, vérifié sans
 * agent, sans Collector et sans réseau : un SDK OpenTelemetry en mémoire
 * remplace l'agent le temps du test.
 *
 * <p>Trois promesses : le span du métier porte les attributs annoncés dans
 * la grille A1 ; un échec le met en ERROR et nomme l'étape ; et aucune valeur
 * d'attribut ne contient l'adresse complète ni le mot de passe. Les tests
 * fournis, eux, vérifient que le comportement fonctionnel n'a pas changé.</p>
 */
class ServiceLocationsTelemetrieTest {

    private static final String COURRIEL = "camille.rey@etu.umontpellier.fr";
    private static final String MOT_DE_PASSE = "Zx9" + "!" + "Vole-Tandem";

    private final InMemorySpanExporter spans = InMemorySpanExporter.create();
    private final ParcDouble parc = new ParcDouble();
    private ServiceLocations service;

    @BeforeEach
    void installerUnSdkEnMemoire() {
        GlobalOpenTelemetry.resetForTest();
        GlobalOpenTelemetry.set(OpenTelemetrySdk.builder()
                .setTracerProvider(SdkTracerProvider.builder()
                        .addSpanProcessor(SimpleSpanProcessor.create(spans)).build())
                .build());
        service = new ServiceLocations(new DepotMemoire(), parc, new Abonnes(),
                                       Clock.fixed(Instant.parse("2026-11-04T09:00:00Z"),
                                                   ZoneOffset.UTC));
    }

    @AfterEach
    void retirerLeSdk() {
        GlobalOpenTelemetry.resetForTest();
    }

    @Test
    void une_ouverture_reussie_produit_un_span_du_metier_avec_ses_attributs() {
        service.ouvrir("ST-COMEDIE", COURRIEL, MOT_DE_PASSE);

        SpanData span = unique("location.ouverture");
        assertThat(span.getStatus().getStatusCode()).isEqualTo(StatusCode.UNSET);
        assertThat(span.getAttributes().get(ServiceLocations.STATION_DEPART)).isEqualTo("ST-COMEDIE");
        assertThat(span.getAttributes().get(ServiceLocations.REFERENCE)).isEqualTo("L-0001");
        assertThat(span.getEvents()).extracting(e -> e.getName())
                .containsExactly("abonne.verifie", "velo.retire");
    }

    @Test
    void un_abonne_refuse_met_le_span_en_erreur_a_l_etape_de_verification() {
        assertThatThrownBy(() -> service.ouvrir("ST-COMEDIE", COURRIEL, "faux"))
                .isInstanceOf(AbonneRefuse.class);

        SpanData span = unique("location.ouverture");
        assertThat(span.getStatus().getStatusCode()).isEqualTo(StatusCode.ERROR);
        assertThat(span.getAttributes().get(ServiceLocations.ETAPE_ECHEC))
                .isEqualTo(ServiceLocations.ETAPE_ABONNE);
        assertThat(span.getAttributes().get(ServiceLocations.CAUSE_ECHEC))
                .isEqualTo("AbonneRefuse");
    }

    @Test
    void un_refus_du_parc_est_attribue_a_l_etape_de_retrait() {
        parc.refuser = true;
        assertThatThrownBy(() -> service.ouvrir("ST-GARE", COURRIEL, MOT_DE_PASSE))
                .isInstanceOf(MouvementRefuse.class);

        SpanData span = unique("location.ouverture");
        assertThat(span.getStatus().getStatusCode()).isEqualTo(StatusCode.ERROR);
        assertThat(span.getAttributes().get(ServiceLocations.ETAPE_ECHEC))
                .isEqualTo(ServiceLocations.ETAPE_RETRAIT);
        assertThat(span.getEvents()).extracting(e -> e.getName())
                .contains("abonne.verifie", "exception");
    }

    @Test
    void une_restitution_porte_la_duree_et_le_montant() {
        service.ouvrir("ST-COMEDIE", COURRIEL, MOT_DE_PASSE);
        service.restituer("L-0001", "ST-ARCEAUX");

        SpanData span = unique("location.restitution");
        assertThat(span.getAttributes().get(ServiceLocations.DUREE)).isEqualTo(1L);
        assertThat(span.getAttributes().get(ServiceLocations.MONTANT)).isEqualTo(1.05);
        assertThat(span.getAttributes().get(ServiceLocations.STATION_DEPART)).isEqualTo("ST-COMEDIE");
    }

    @Test
    void aucun_span_ne_contient_l_adresse_complete_ni_le_mot_de_passe() {
        service.ouvrir("ST-COMEDIE", COURRIEL, MOT_DE_PASSE);
        assertThatThrownBy(() -> service.ouvrir("ST-COMEDIE", COURRIEL, MOT_DE_PASSE + "x"))
                .isInstanceOf(AbonneRefuse.class);

        //  On inspecte la représentation COMPLÈTE de chaque span : attributs,
        //  événements, statut, exceptions enregistrées.
        for (SpanData span : spans.getFinishedSpanItems()) {
            assertThat(span.toString())
                    .doesNotContain(MOT_DE_PASSE)
                    .doesNotContain(COURRIEL)
                    .doesNotContain("motDePasse");
        }
    }

    private SpanData unique(String nom) {
        List<SpanData> trouves = spans.getFinishedSpanItems().stream()
                .filter(s -> s.getName().equals(nom)).toList();
        assertThat(trouves).as("spans nommés %s", nom).hasSize(1);
        return trouves.get(0);
    }

    /** Un parc qui accepte tout, ou qui refuse tout retrait. */
    private static final class ParcDouble implements ParcDistant {
        private boolean refuser;

        @Override
        public List<StationDistante> stations() {
            return List.of();
        }

        @Override
        public MouvementDistant retirer(String codeStation) {
            if (refuser) {
                throw new MouvementRefuse("aucun vélo disponible à la station " + codeStation);
            }
            return new MouvementDistant(codeStation, "V-0006", 6);
        }

        @Override
        public MouvementDistant deposer(String codeStation, String identifiantVelo) {
            return new MouvementDistant(codeStation, identifiantVelo, 5);
        }

        @Override
        public int indiceRotation(String codeStation) {
            return 100;
        }
    }

    /** Un registre en mémoire, qui attribue les mêmes références que le vrai. */
    private static final class DepotMemoire implements LocationDepot {
        private final List<Location> locations = new ArrayList<>();

        @Override
        public List<Location> toutes() {
            return List.copyOf(locations);
        }

        @Override
        public Optional<Location> parReference(String reference) {
            return locations.stream().filter(l -> l.reference().equals(reference)).findFirst();
        }

        @Override
        public int comptePourDepart(String codeDepart) {
            return 0;
        }

        @Override
        public Location ouvrir(String identifiantVelo, String codeDepart, Instant debut,
                               String domaineAbonne) {
            Location l = new Location(String.format("L-%04d", locations.size() + 1),
                    identifiantVelo, codeDepart, null, debut, null, 0, null, domaineAbonne,
                    EtatLocation.EN_COURS);
            locations.add(l);
            return l;
        }

        @Override
        public Location cloturer(String reference, String codeArrivee, Instant fin,
                                 int dureeMinutes, BigDecimal montant) {
            Location a = parReference(reference).orElseThrow();
            Location c = new Location(a.reference(), a.identifiantVelo(), a.codeDepart(),
                    codeArrivee, a.debut(), fin, dureeMinutes, montant, a.domaineAbonne(),
                    EtatLocation.CLOTUREE);
            locations.replaceAll(l -> l.reference().equals(reference) ? c : l);
            return c;
        }
    }
}
