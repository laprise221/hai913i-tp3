package hai913i.tp3.parc.service;

import java.util.List;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import hai913i.tp3.parc.depot.ParcDepot;
import hai913i.tp3.parc.domaine.EtatVelo;
import hai913i.tp3.parc.domaine.Station;
import hai913i.tp3.parc.domaine.Velo;
import io.opentelemetry.api.trace.Span;
import io.opentelemetry.instrumentation.annotations.SpanAttribute;
import io.opentelemetry.instrumentation.annotations.WithSpan;

/**
 * Les règles du parc.
 *
 * <p>Cette classe ignore qu'il existe un protocole HTTP.
 * Elle rend des objets du métier ou lève une faute du métier.
 * C'est la couche API qui décide du code de statut.</p>
 *
 * <p><b>TP 3 — ce qui est observé ici, et pourquoi ici.</b>
 * C'est la couche qui porte les décisions du parc. Deux choses n'existent
 * que là, et aucun agent ne peut les deviner :</p>
 * <ul>
 *   <li>(Q2) le <b>motif</b> d'un refus de mouvement. L'agent voit un 409,
 *       un 404 ou un 503 sur le span serveur ; il ne sait pas que c'est
 *       « aucun vélo disponible » ou « station hors service ». Une ligne
 *       WARN structurée par refus, rien pour les mouvements réussis (le
 *       span serveur de l'agent les décrit déjà) ;</li>
 *   <li>(Q1) l'<b>étape de consolidation</b> de l'indice de rotation. Sans
 *       elle, la trace montre un span serveur de 500 ms dont les enfants
 *       (SQL) ne totalisent que quelques millisecondes : on saurait que le
 *       parc est lent, pas pourquoi.</li>
 * </ul>
 */
@Service
public class ServiceParc {

    private static final Logger log = LoggerFactory.getLogger(ServiceParc.class);

    /** Noms d'événements : des constantes, qu'on peut chercher et compter. */
    private static final String RETRAIT_REFUSE = "parc.retrait.refuse";
    private static final String DEPOT_REFUSE = "parc.depot.refuse";

    private final ParcDepot depot;
    private final int consolidationMs;

    ServiceParc(ParcDepot depot, @Value("${parc.consolidation-ms:500}") int consolidationMs) {
        this.depot = depot;
        this.consolidationMs = consolidationMs;
    }

    public List<Station> stations() {
        return depot.stations();
    }

    public Station station(String code) {
        return depot.parCode(code).orElseThrow(() -> new StationIntrouvable(code));
    }

    public int disponibles(String code) {
        return depot.disponibles(code);
    }

    /**
     * Retire un vélo d'une station.
     *
     * @return le vélo retiré
     * @throws StationIntrouvable  le code ne correspond à aucune station
     * @throws StationIndisponible la station est hors service
     * @throws MouvementImpossible la station n'a plus aucun vélo disponible
     */
    public Velo retirer(String code) {
        Station station = depot.parCode(code)
                .orElseThrow(() -> refus(RETRAIT_REFUSE, code, "station_inconnue",
                                         new StationIntrouvable(code)));
        if (station.horsService()) {
            throw refus(RETRAIT_REFUSE, code, "station_hors_service", new StationIndisponible(code));
        }
        Velo velo = depot.premierDisponible(code)
                .orElseThrow(() -> refus(RETRAIT_REFUSE, code, "aucun_velo_disponible",
                        new MouvementImpossible("aucun vélo disponible à la station " + code)));
        depot.retirer(velo.identifiant());
        return new Velo(velo.identifiant(), null, EtatVelo.EN_COURSE);
    }

    /**
     * Dépose un vélo à une station.
     *
     * @return le vélo déposé
     * @throws StationIntrouvable  le code ne correspond à aucune station
     * @throws StationIndisponible la station est hors service
     * @throws MouvementImpossible le vélo est inconnu, il n'est pas en
     *                             course, ou toutes les bornes sont occupées
     */
    public Velo deposer(String code, String identifiant) {
        Station station = depot.parCode(code)
                .orElseThrow(() -> refus(DEPOT_REFUSE, code, "station_inconnue",
                                         new StationIntrouvable(code)));
        if (station.horsService()) {
            throw refus(DEPOT_REFUSE, code, "station_hors_service", new StationIndisponible(code));
        }
        Velo velo = depot.velo(identifiant)
                .orElseThrow(() -> refus(DEPOT_REFUSE, code, "velo_inconnu",
                        new MouvementImpossible("vélo inconnu : " + identifiant)));
        if (velo.etat() != EtatVelo.EN_COURSE) {
            throw refus(DEPOT_REFUSE, code, "velo_pas_en_course",
                    new MouvementImpossible("le vélo " + identifiant + " n'est pas en course"));
        }
        if (depot.presents(code) >= station.capacite()) {
            throw refus(DEPOT_REFUSE, code, "bornes_occupees",
                    new MouvementImpossible("toutes les bornes de " + code + " sont occupées"));
        }
        depot.deposer(identifiant, code);
        return new Velo(identifiant, code, EtatVelo.DISPONIBLE);
    }

    /**
     * Consolide l'indice de rotation d'une station.
     *
     * <p>L'indice vaut, en pour cent, la part des vélos rattachés à la
     * station qui sont réellement retirables.
     * La consolidation prend un temps <b>fixe et volontairement long</b>.
     * C'est l'opération que l'exploitation trouve lente.</p>
     *
     * @throws StationIntrouvable le code ne correspond à aucune station
     */
    public int indiceRotation(String code) {
        Station station = station(code);
        List<Velo> velos = depot.velosDe(station.code());
        return consolider(station.code(), velos);
    }

    /**
     * L'étape de consolidation, isolée pour être <b>vue</b> (Q1).
     *
     * <p>Instrumentation manuelle par <b>annotation</b> : il suffit ici de
     * faire apparaître une étape, avec le code de la station en attribut.
     * C'est l'agent qui crée le span, pas ce code ; sans agent, l'annotation
     * ne fait rien. L'agent réécrit le bytecode de la méthode : le span
     * existe donc aussi pour cet appel interne, là où un proxy Spring
     * (AOP) ne verrait rien.</p>
     *
     * <p>Les deux attributs ajoutés à la main ne se connaissent qu'ici : le
     * nombre de vélos réellement lus, et la durée de consolidation
     * <b>configurée</b> (parc.consolidation-ms). C'est cette dernière qui
     * dit, dans la trace même, que la lenteur est un réglage et non une
     * charge : elle ne dépend pas du nombre de vélos.</p>
     */
    @WithSpan("parc.consolidation_indice")
    int consolider(@SpanAttribute("parc.station.code") String code, List<Velo> velos) {
        Span span = Span.current();
        span.setAttribute("parc.velos.rattaches", velos.size());
        span.setAttribute("parc.consolidation.duree_configuree_ms", consolidationMs);
        attendre(consolidationMs);
        int indice = 0;
        if (!velos.isEmpty()) {
            long retirables = velos.stream().filter(v -> v.etat() == EtatVelo.DISPONIBLE).count();
            indice = (int) Math.round(100.0 * retirables / velos.size());
        }
        span.setAttribute("parc.indice_rotation", indice);
        return indice;
    }

    /**
     * Journalise un refus de mouvement, puis rend la faute à lever.
     *
     * <p><b>WARN</b> : inattendu pour l'appelant, mais le parc continue de
     * servir — rien n'est cassé, personne n'est à réveiller. Le traitement
     * de CETTE demande s'arrête, celui du service non.</p>
     *
     * <p>Journal <b>structuré</b> : un nom d'événement stable par opération
     * ({@code parc.retrait.refuse}, {@code parc.depot.refuse}) et des champs
     * nommés. Le motif est un code à cardinalité bornée (six valeurs), pas
     * une phrase. Aucune exception en argument : un refus n'est pas une
     * panne, une pile d'appels n'y apprendrait rien. Rien d'identifiant :
     * le parc ne connaît pas l'abonné.</p>
     */
    private RuntimeException refus(String evenement, String code, String motif,
                                   RuntimeException faute) {
        log.atWarn()
           .setMessage(evenement)
           .addKeyValue("parc.station.code", code)
           .addKeyValue("parc.refus.motif", motif)
           .log();
        return faute;
    }

    private static void attendre(int millisecondes) {
        try {
            Thread.sleep(millisecondes);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }
}
