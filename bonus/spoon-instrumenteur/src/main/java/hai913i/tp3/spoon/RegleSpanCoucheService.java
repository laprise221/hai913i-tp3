package hai913i.tp3.spoon;

import java.util.Locale;

import spoon.processing.AbstractProcessor;
import spoon.reflect.declaration.CtAnnotation;
import spoon.reflect.declaration.CtClass;
import spoon.reflect.declaration.CtCompilationUnit;
import spoon.reflect.declaration.CtMethod;
import spoon.reflect.declaration.CtParameter;
import spoon.reflect.declaration.CtType;
import spoon.reflect.declaration.ModifierKind;
import spoon.reflect.factory.Factory;
import spoon.reflect.reference.CtTypeReference;

/**
 * BONUS D1 — la règle d'instrumentation, explicite :
 *
 * <blockquote>
 * Toute méthode <b>publique</b>, <b>non statique</b>, déclarée dans une classe
 * annotée {@code @org.springframework.stereotype.Service} (la couche service)
 * reçoit {@code @WithSpan("parc.<nom_de_la_methode_en_snake_case>")}, sauf si
 * elle porte déjà {@code @WithSpan}. Chacun de ses paramètres de type
 * {@code String} reçoit {@code @SpanAttribute("parc.<nom_du_parametre>")}.
 * </blockquote>
 *
 * <p>Pourquoi la couche service : c'est la frontière où une opération du
 * MÉTIER commence (retirer, déposer, calculer l'indice) ; au-dessus, le
 * contrôleur est déjà vu par l'agent (span serveur Tomcat), au-dessous, le
 * dépôt aussi (Spring Data, Hibernate, JDBC). Pourquoi publique : c'est le
 * contrat du service, appelé par le contrôleur. Pourquoi les String : ce sont
 * les codes de station et identifiants de vélo, bornés et non sensibles dans
 * ce projet ; un objet entier, lui, risquerait de tout exposer.</p>
 *
 * <p>Tout passe par le modèle : on crée des {@link CtAnnotation} avec des
 * références de type, on ajoute les imports à l'unité de compilation ; aucun
 * texte n'est réécrit.</p>
 */
public class RegleSpanCoucheService extends AbstractProcessor<CtMethod<?>> {

    static final String SERVICE = "org.springframework.stereotype.Service";
    static final String WITH_SPAN = "io.opentelemetry.instrumentation.annotations.WithSpan";
    static final String SPAN_ATTRIBUTE = "io.opentelemetry.instrumentation.annotations.SpanAttribute";
    static final String PREFIXE = "parc.";

    private int methodes;
    private int parametres;
    private final java.util.Set<CtCompilationUnit> unites = new java.util.LinkedHashSet<>();

    @Override
    public boolean isToBeProcessed(CtMethod<?> m) {
        CtType<?> type = m.getDeclaringType();
        return type instanceof CtClass<?>
                && aAnnotation(type.getAnnotations(), SERVICE)
                && m.hasModifier(ModifierKind.PUBLIC)
                && !m.hasModifier(ModifierKind.STATIC)
                && m.getBody() != null
                && !aAnnotation(m.getAnnotations(), WITH_SPAN);
    }

    @Override
    public void process(CtMethod<?> m) {
        Factory f = getFactory();
        CtAnnotation<?> span = f.createAnnotation(reference(f, WITH_SPAN));
        span.addValue("value", PREFIXE + snake(m.getSimpleName()));
        m.addAnnotation(span);
        importer(m, WITH_SPAN);
        unites.add(m.getPosition().getCompilationUnit());
        methodes++;

        for (CtParameter<?> p : m.getParameters()) {
            if (p.getType().getQualifiedName().equals("java.lang.String")
                    && !aAnnotation(p.getAnnotations(), SPAN_ATTRIBUTE)) {
                CtAnnotation<?> attribut = f.createAnnotation(reference(f, SPAN_ATTRIBUTE));
                attribut.addValue("value", PREFIXE + snake(p.getSimpleName()));
                p.addAnnotation(attribut);
                importer(m, SPAN_ATTRIBUTE);
                parametres++;
            }
        }
        System.out.printf("  %s.%s  -> @WithSpan(\"%s\")%n",
                m.getDeclaringType().getSimpleName(), m.getSimpleName(),
                PREFIXE + snake(m.getSimpleName()));
    }

    int methodes() {
        return methodes;
    }

    int parametres() {
        return parametres;
    }

    java.util.Set<CtCompilationUnit> unitesTouchees() {
        return unites;
    }

    /** Référence imprimée par son nom simple : l'import est ajouté à part. */
    private static <T extends java.lang.annotation.Annotation> CtTypeReference<T> reference(
            Factory f, String qualifie) {
        CtTypeReference<T> ref = f.Type().createReference(qualifie);
        ref.setSimplyQualified(true);
        return ref;
    }

    private void importer(CtMethod<?> m, String qualifie) {
        CtCompilationUnit cu = m.getPosition().getCompilationUnit();
        boolean deja = cu.getImports().stream()
                .anyMatch(i -> i.getReference() != null
                        && qualifie.equals(i.getReference().toString()));
        if (!deja) {
            cu.getImports().add(getFactory().createImport(getFactory().Type().createReference(qualifie)));
        }
    }

    private static boolean aAnnotation(java.util.List<CtAnnotation<?>> annotations, String qualifie) {
        return annotations.stream()
                .anyMatch(a -> qualifie.equals(a.getAnnotationType().getQualifiedName()));
    }

    /** indiceRotation -> indice_rotation */
    static String snake(String camel) {
        return camel.replaceAll("([a-z0-9])([A-Z])", "$1_$2").toLowerCase(Locale.ROOT);
    }
}
