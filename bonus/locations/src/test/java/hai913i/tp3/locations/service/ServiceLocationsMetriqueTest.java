package hai913i.tp3.locations.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import hai913i.tp3.locations.depot.LocationDepot;
import hai913i.tp3.locations.domaine.Location;
import hai913i.tp3.locations.parc.MouvementDistant;
import hai913i.tp3.locations.parc.ParcDistant;
import hai913i.tp3.locations.parc.StationDistante;
import hai913i.tp3.locations.parc.StationInconnue;
import io.opentelemetry.api.GlobalOpenTelemetry;
import io.opentelemetry.sdk.OpenTelemetrySdk;
import io.opentelemetry.sdk.metrics.SdkMeterProvider;
import io.opentelemetry.sdk.metrics.data.LongPointData;
import io.opentelemetry.sdk.metrics.data.MetricData;
import io.opentelemetry.sdk.testing.exporter.InMemoryMetricReader;

/**
 * BONUS D3 — la métrique {@code velos.locations.ouvertures} tient sa promesse
 * de cardinalité : une station INVENTÉE par le client ne crée jamais de série.
 */
class ServiceLocationsMetriqueTest {

    private static final String COURRIEL = "camille.rey@etu.umontpellier.fr";
    private static final String MOT_DE_PASSE = "Zx9" + "!" + "Vole-Tandem";

    private final InMemoryMetricReader lecteur = InMemoryMetricReader.create();
    private ServiceLocations service;

    @BeforeEach
    void installer() {
        GlobalOpenTelemetry.resetForTest();
        GlobalOpenTelemetry.set(OpenTelemetrySdk.builder()
                .setMeterProvider(SdkMeterProvider.builder().registerMetricReader(lecteur).build())
                .build());
        service = new ServiceLocations(new DepotSimple(), new ParcSimple(), new Abonnes(),
                Clock.fixed(Instant.parse("2026-11-04T09:00:00Z"), ZoneOffset.UTC));
    }

    @AfterEach
    void retirer() {
        GlobalOpenTelemetry.resetForTest();
    }

    @Test
    void les_stations_inventees_ne_creent_pas_de_series() {
        service.ouvrir("ST-COMEDIE", COURRIEL, MOT_DE_PASSE);
        for (int i = 0; i < 50; i++) {
            String inventee = "ST-INVENTEE-" + i;
            assertThatThrownBy(() -> service.ouvrir(inventee, COURRIEL, "faux"))
                    .isInstanceOf(AbonneRefuse.class);
            assertThatThrownBy(() -> service.ouvrir(inventee, COURRIEL, MOT_DE_PASSE))
                    .isInstanceOf(StationInconnue.class);
        }

        Map<String, Long> series = points().stream().collect(Collectors.toMap(
                p -> p.getAttributes().get(ServiceLocations.RESULTAT) + "|"
                        + p.getAttributes().get(ServiceLocations.STATION_DEPART),
                LongPointData::getValue));

        assertThat(series).containsExactlyInAnyOrderEntriesOf(Map.of(
                "ouverte|ST-COMEDIE", 1L,
                "abonne_refuse|non_verifiee", 50L,
                "station_inconnue|non_verifiee", 50L));
    }

    private List<LongPointData> points() {
        MetricData m = lecteur.collectAllMetrics().stream()
                .filter(x -> x.getName().equals("velos.locations.ouvertures"))
                .findFirst().orElseThrow();
        return List.copyOf(m.getLongSumData().getPoints());
    }

    /** Un parc qui ne connaît que les stations dont le code commence par « ST-C ». */
    private static final class ParcSimple implements ParcDistant {
        @Override
        public List<StationDistante> stations() {
            return List.of();
        }

        @Override
        public MouvementDistant retirer(String codeStation) {
            if (!codeStation.startsWith("ST-C")) {
                throw new StationInconnue("station inconnue du parc : " + codeStation);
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

    private static final class DepotSimple implements LocationDepot {
        private int n;

        @Override
        public List<Location> toutes() {
            return List.of();
        }

        @Override
        public java.util.Optional<Location> parReference(String reference) {
            return java.util.Optional.empty();
        }

        @Override
        public int comptePourDepart(String codeDepart) {
            return 0;
        }

        @Override
        public Location ouvrir(String identifiantVelo, String codeDepart, Instant debut,
                               String domaineAbonne) {
            n++;
            return new Location(String.format("L-%04d", n), identifiantVelo, codeDepart, null,
                    debut, null, 0, null, domaineAbonne,
                    hai913i.tp3.locations.domaine.EtatLocation.EN_COURS);
        }

        @Override
        public Location cloturer(String reference, String codeArrivee, Instant fin,
                                 int dureeMinutes, java.math.BigDecimal montant) {
            throw new UnsupportedOperationException();
        }
    }
}
