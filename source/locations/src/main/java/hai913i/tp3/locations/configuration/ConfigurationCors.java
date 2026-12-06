package hai913i.tp3.locations.configuration;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Configuration;
import org.springframework.web.servlet.config.annotation.CorsRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

/**
 * L'interface web est servie sur une autre origine que ce service,
 * et le navigateur donc exige une autorisation explicite.
 *
 * <p>La liste des en-têtes autorisés ne doit contenir que les origines
 * dont l'application fonctionnelle a besoin.</p>
 */
@Configuration
public class ConfigurationCors implements WebMvcConfigurer {

    private final String origineFrontale;

    ConfigurationCors(@Value("${locations.origine-frontale}") String origineFrontale) {
        this.origineFrontale = origineFrontale;
    }

    /**
     * TP 3 — on autorise en plus les deux en-têtes du W3C Trace Context.
     *
     * <p>Sans eux, le contrôle préalable (OPTIONS) du navigateur reçoit une
     * liste qui ne mentionne que {@code Content-Type} ; le navigateur retire
     * alors {@code traceparent} et envoie quand même. La requête réussit, et
     * la trace est coupée en deux (annexe 1, § 9, troisième cause) — sans
     * aucune erreur nulle part.</p>
     *
     * <p>Ce n'est pas une modification fonctionnelle : aucune route, aucune
     * méthode, aucune origine n'est ajoutée. {@code baggage} n'est pas
     * autorisé, faute d'usage : on n'ouvre que ce dont on se sert.</p>
     */
    @Override
    public void addCorsMappings(CorsRegistry registre) {
        registre.addMapping("/**")
                .allowedOrigins(origineFrontale)
                .allowedMethods("GET", "POST")
                .allowedHeaders("Content-Type", "traceparent", "tracestate");
    }
}