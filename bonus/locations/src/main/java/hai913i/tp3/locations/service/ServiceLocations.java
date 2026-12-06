package hai913i.tp3.locations.service;

import java.math.BigDecimal;
import java.time.Clock;
import java.time.Instant;
import java.util.List;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

import hai913i.tp3.locations.depot.LocationDepot;
import hai913i.tp3.locations.domaine.Location;
import hai913i.tp3.locations.domaine.Tarif;
import hai913i.tp3.locations.parc.MouvementDistant;
import hai913i.tp3.locations.parc.ParcDistant;
import hai913i.tp3.locations.parc.ParcIndisponible;
import hai913i.tp3.locations.parc.StationDistante;
import io.opentelemetry.api.GlobalOpenTelemetry;
import io.opentelemetry.api.common.AttributeKey;
import io.opentelemetry.api.common.Attributes;
import io.opentelemetry.api.metrics.LongCounter;
import io.opentelemetry.api.trace.Span;
import io.opentelemetry.api.trace.StatusCode;
import io.opentelemetry.api.trace.Tracer;
import io.opentelemetry.context.Scope;

/**
 * Les règles de la location.
 *
 * <p>C'est la couche qui porte les décisions du métier :
 * qui a le droit de louer, quel vélo sort, combien coûte un trajet.
 * Elle s'appuie sur trois collaborateurs :
 * le registre des locations,
 * le parc (derrière un port, {@link ParcDistant})
 * et une horloge.</p>
 *
 * <p>Elle ignore qu'il existe un protocole HTTP.
 * Elle rend des objets du métier ou lève une faute du métier.</p>
 */
@Service
public class ServiceLocations {

    private static final Logger log = LoggerFactory.getLogger(ServiceLocations.class);

    //  TP 3 — les noms des champs et attributs du métier : pointés, préfixés
    //  par le domaine (annexe 1, § 2.3), et définis UNE fois pour que le
    //  journal et la trace parlent exactement la même langue.
    static final AttributeKey<String> REFERENCE = AttributeKey.stringKey("location.reference");
    static final AttributeKey<String> STATION_DEPART =
            AttributeKey.stringKey("location.station_depart");
    static final AttributeKey<String> STATION_ARRIVEE =
            AttributeKey.stringKey("location.station_arrivee");
    static final AttributeKey<String> STATION = AttributeKey.stringKey("location.station");
    static final AttributeKey<String> VELO = AttributeKey.stringKey("location.velo");
    static final AttributeKey<Long> DUREE = AttributeKey.longKey("location.duree_minutes");
    static final AttributeKey<Double> MONTANT = AttributeKey.doubleKey("location.montant_eur");
    static final AttributeKey<String> ETAPE_ECHEC = AttributeKey.stringKey("location.echec.etape");
    static final AttributeKey<String> CAUSE_ECHEC = AttributeKey.stringKey("location.echec.cause");

    //  Les étapes d'une opération : un vocabulaire fermé, donc une
    //  cardinalité bornée (six valeurs).
    static final String ETAPE_ABONNE = "verification_abonne";
    static final String ETAPE_RETRAIT = "retrait_parc";
    static final String ETAPE_RECHERCHE = "recherche_location";
    static final String ETAPE_CONTROLE = "controle_etat";
    static final String ETAPE_DEPOT = "depot_parc";
    static final String ETAPE_ENREGISTREMENT = "enregistrement";

    private final LocationDepot depot;
    private final ParcDistant parc;
    private final Abonnes abonnes;
    private final Clock horloge;

    ServiceLocations(LocationDepot depot, ParcDistant parc, Abonnes abonnes, Clock horloge) {
        this.depot = depot;
        this.parc = parc;
        this.abonnes = abonnes;
        this.horloge = horloge;
    }

    /** Les stations, telles que le parc les décrit. */
    public List<StationDistante> stations() {
        return parc.stations();
    }

    public List<Location> locations() {
        return depot.toutes();
    }

    public Location location(String reference) {
        return depot.parReference(reference)
                .orElseThrow(() -> new LocationIntrouvable(reference));
    }

    /**
     * Ouvre une location.
     * Vérifie l'abonné, fait retirer un vélo par le parc,
     * et enregistre le départ.
     *
     * <p>Le mot de passe sert à {@link Abonnes#verifier} et s'arrête là.
     * De l'adresse, seul le domaine est conservé.</p>
     *
     * <p><b>TP 3.</b> Span explicite {@code location.ouverture} (Q2, Q3) :
     * il porte la station de départ, puis la référence et le vélo, et date
     * les deux étapes franchies par des événements. En cas d'échec, il passe
     * en ERROR et nomme l'étape qui a échoué — ce que le navigateur, qui ne
     * voit qu'un code HTTP, ne peut pas savoir. Ni le courriel, ni son
     * domaine, ni le mot de passe n'y entrent : aucune des trois questions
     * ne les demande.</p>
     *
     * @throws AbonneRefuse l'abonné n'a pas été reconnu
     */
    public Location ouvrir(String codeStation, String courriel, String motDePasse) {
        Span span = tracer().spanBuilder("location.ouverture").startSpan();
        //  Le catch est À L'INTÉRIEUR de la portée : le catch d'un
        //  try-with-resources s'exécute après la fermeture du Scope, et la
        //  ligne d'erreur y sortirait sans trace_id ni span_id.
        try (Scope portee = span.makeCurrent()) {
            span.setAttribute(STATION_DEPART, codeStation);
            String etape = ETAPE_ABONNE;
            try {
                String domaine = abonnes.verifier(courriel, motDePasse);
                span.addEvent("abonne.verifie");

                etape = ETAPE_RETRAIT;
                MouvementDistant mouvement = parc.retirer(codeStation);
                span.addEvent("velo.retire",
                              Attributes.of(VELO, mouvement.identifiantVelo()));

                etape = ETAPE_ENREGISTREMENT;
                Location location = depot.ouvrir(mouvement.identifiantVelo(), codeStation,
                                                  horloge.instant(), domaine);
                span.setAttribute(REFERENCE, location.reference());
                span.setAttribute(VELO, location.identifiantVelo());

                //  Q3 : le jalon du métier, émis UNE fois, structuré.
                log.atInfo()
                   .setMessage("location.ouverte")
                   .addKeyValue(REFERENCE.getKey(), location.reference())
                   .addKeyValue(STATION_DEPART.getKey(), codeStation)
                   .addKeyValue(VELO.getKey(), location.identifiantVelo())
                   .log();
                compterOuverture("ouverte", codeStation);
                return location;
            } catch (RuntimeException faute) {
                compterOuverture(resultat(faute), codeStation);
                throw echec(span, "location.ouverture_echouee", etape, codeStation, faute);
            }
        } finally {
            span.end();
        }
    }

    /**
     * Clôture une location.
     * Fait déposer le vélo par le parc,
     * puis calcule la durée et le montant.
     *
     * <p><b>TP 3.</b> Span explicite {@code location.restitution} (Q3, Q2) :
     * la durée facturée et le montant n'existent qu'ici, après le calcul du
     * tarif ; aucun agent ne les voit passer.</p>
     *
     * @throws LocationIntrouvable    la référence est inconnue
     * @throws LocationDejaCloturee   le vélo a déjà été rendu
     */
    public Location restituer(String reference, String codeStation) {
        Span span = tracer().spanBuilder("location.restitution").startSpan();
        try (Scope portee = span.makeCurrent()) {
            span.setAttribute(REFERENCE, reference);
            span.setAttribute(STATION_ARRIVEE, codeStation);
            String etape = ETAPE_RECHERCHE;
            try {
                Location location = location(reference);
                span.setAttribute(STATION_DEPART, location.codeDepart());
                if (!location.enCours()) {
                    etape = ETAPE_CONTROLE;
                    throw new LocationDejaCloturee(reference);
                }

                etape = ETAPE_DEPOT;
                parc.deposer(codeStation, location.identifiantVelo());
                span.addEvent("velo.depose", Attributes.of(VELO, location.identifiantVelo()));

                etape = ETAPE_ENREGISTREMENT;
                Instant fin = horloge.instant();
                int duree = Tarif.dureeMinutes(location.debut(), fin);
                BigDecimal montant = Tarif.montant(duree);
                Location cloturee = depot.cloturer(reference, codeStation, fin, duree, montant);
                span.setAttribute(DUREE, duree);
                span.setAttribute(MONTANT, montant.doubleValue());

                //  Q3 : la clôture porte le montant ET la station de départ,
                //  pour qu'on agrège les montants par station sans jointure.
                log.atInfo()
                   .setMessage("location.cloturee")
                   .addKeyValue(REFERENCE.getKey(), reference)
                   .addKeyValue(STATION_DEPART.getKey(), location.codeDepart())
                   .addKeyValue(STATION_ARRIVEE.getKey(), codeStation)
                   .addKeyValue(DUREE.getKey(), duree)
                   .addKeyValue(MONTANT.getKey(), montant)
                   .log();
                return cloturee;
            } catch (RuntimeException faute) {
                throw echec(span, "location.restitution_echouee", etape, codeStation, faute);
            }
        } finally {
            span.end();
        }
    }

    /**
     * Établit le rapport d'exploitation d'une location.
     *
     * <p>Pour cela, il faut une donnée que seul le parc sait calculer,
     * mais la calculer prend du temps.
     * C'est l'opération dont l'exploitation se plaint.</p>
     *
     * @throws LocationIntrouvable la référence est inconnue
     */
    public Rapport rapport(String reference) {
        Location location = location(reference);
        int indice = parc.indiceRotation(location.codeDepart());
        int locationsDepuis = depot.comptePourDepart(location.codeDepart());
        return new Rapport(reference, location.codeDepart(), indice, locationsDepuis);
    }

    // ------------------------------------------------------------ TP 3

    /**
     * Le tracer de l'instrumentation manuelle de ce service.
     *
     * <p>Lu à chaque usage plutôt que figé dans un champ : sans agent,
     * {@code GlobalOpenTelemetry} rend une implémentation no-op (le service
     * fonctionne à l'identique et n'émet rien), et un test peut y installer
     * un SDK en mémoire pour vérifier les spans. Le constructeur, que les
     * tests fournis appellent, reste inchangé.</p>
     */
    private static Tracer tracer() {
        return GlobalOpenTelemetry.getTracer("hai913i.tp3.locations", "1.0.0");
    }

    // ------------------------------------------------- BONUS D3 : métrique

    /** Le résultat d'une demande d'ouverture : 6 valeurs, pas une de plus. */
    static final AttributeKey<String> RESULTAT = AttributeKey.stringKey("location.resultat");

    /** Valeur de la station quand le parc ne l'a pas (encore) reconnue. */
    static final String STATION_NON_VERIFIEE = "non_verifiee";

    /**
     * {@code velos.locations.ouvertures} : un compteur de DEMANDES d'ouverture,
     * par résultat et par station de départ.
     *
     * <p>Question : « quelle part des demandes d'ouverture échoue, pour quelle
     * raison, et à quelles stations, au fil de la journée ? ». Les journaux y
     * répondent en relisant tout ; les traces, si elles sont échantillonnées,
     * n'y répondent plus du tout. Un compteur y répond pour un coût fixe.</p>
     *
     * <p>Cardinalité, bornée par construction :</p>
     * <ul>
     *   <li>{@code location.resultat} : 6 valeurs (ouverte, abonne_refuse,
     *       station_inconnue, aucun_velo, parc_indisponible, autre) ;</li>
     *   <li>{@code location.station_depart} : le code de station n'est retenu
     *       que si le PARC l'a reconnu (résultats ouverte et aucun_velo),
     *       soit au plus 6 stations ; sinon « non_verifiee ». C'est la règle
     *       qui compte : la station vient de la requête, et un client qui
     *       enverrait des codes inventés (ou un mot de passe faux à chaque
     *       fois) créerait sinon une série par valeur inventée.</li>
     * </ul>
     * <p>Total : au plus 6 × 2 + 4 = 16 séries par instance du service.
     * La référence de location, le vélo et le domaine de l'abonné n'y sont
     * PAS : non bornés (une valeur par location) ou sans rapport avec la
     * question.</p>
     */
    private static void compterOuverture(String resultat, String codeStation) {
        boolean stationReconnue = "ouverte".equals(resultat) || "aucun_velo".equals(resultat);
        compteurOuvertures().add(1, Attributes.of(
                RESULTAT, resultat,
                STATION_DEPART, stationReconnue ? codeStation : STATION_NON_VERIFIEE));
    }

    static String resultat(RuntimeException faute) {
        return switch (faute.getClass().getSimpleName()) {
            case "AbonneRefuse" -> "abonne_refuse";
            case "StationInconnue" -> "station_inconnue";
            case "MouvementRefuse" -> "aucun_velo";
            case "ParcIndisponible" -> "parc_indisponible";
            default -> "autre";
        };
    }

    /** Lu à chaque usage, comme le tracer (no-op sans agent, SDK en test). */
    private static LongCounter compteurOuvertures() {
        return GlobalOpenTelemetry.getMeter("hai913i.tp3.locations")
                .counterBuilder("velos.locations.ouvertures")
                .setDescription("Demandes d'ouverture de location, par résultat et station de départ")
                .setUnit("{demande}")
                .build();
    }

    /**
     * Un échec d'opération : deux gestes distincts, puis la faute est rendue
     * telle quelle (le comportement fonctionnel ne change pas).
     *
     * <ol>
     *   <li>le <b>span</b> passe en ERROR, avec l'étape, la cause et
     *       l'exception enregistrée ;</li>
     *   <li>une <b>ligne de journal</b>, dont le niveau dit si le service
     *       peut encore servir :
     *       <ul>
     *         <li>WARN pour un <b>refus</b> (abonné non reconnu, aucun vélo,
     *             station inconnue, location déjà clôturée) : la demande
     *             échoue, le service va bien, personne n'est à prévenir ;</li>
     *         <li>ERROR pour une <b>indisponibilité</b> du parc : le service
     *             des locations ne peut plus louer à cette station, quelqu'un
     *             doit le savoir. L'exception est passée en DERNIER argument,
     *             pour que sa pile et sa cause (réseau, hors service) soient
     *             imprimées.</li>
     *       </ul>
     *   </li>
     * </ol>
     *
     * <p>Aucun champ ne reprend l'adresse ni le mot de passe : la cause est
     * le nom simple de la classe de la faute, à cardinalité bornée.</p>
     */
    private static RuntimeException echec(Span span, String evenement, String etape,
                                          String codeStation, RuntimeException faute) {
        String cause = faute.getClass().getSimpleName();
        span.setStatus(StatusCode.ERROR, faute.getMessage());
        span.setAttribute(ETAPE_ECHEC, etape);
        span.setAttribute(CAUSE_ECHEC, cause);
        span.recordException(faute);

        if (faute instanceof ParcIndisponible) {
            log.atError()
               .setMessage(evenement)
               .addKeyValue(ETAPE_ECHEC.getKey(), etape)
               .addKeyValue(CAUSE_ECHEC.getKey(), cause)
               .addKeyValue(STATION.getKey(), codeStation)
               .setCause(faute)
               .log();
        } else {
            log.atWarn()
               .setMessage(evenement)
               .addKeyValue(ETAPE_ECHEC.getKey(), etape)
               .addKeyValue(CAUSE_ECHEC.getKey(), cause)
               .addKeyValue(STATION.getKey(), codeStation)
               .log();
        }
        return faute;
    }
}