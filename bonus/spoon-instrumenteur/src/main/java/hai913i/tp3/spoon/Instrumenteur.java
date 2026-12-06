package hai913i.tp3.spoon;

import java.io.File;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;

import spoon.Launcher;
import spoon.compiler.Environment;
import spoon.reflect.declaration.CtCompilationUnit;
import spoon.support.sniper.SniperJavaPrettyPrinter;

/**
 * BONUS D1 — lance la transformation.
 *
 * <pre>
 * java hai913i.tp3.spoon.Instrumenteur SOURCES SORTIE CLASSPATH
 * </pre>
 *
 * <p>SOURCES est {@code parc/src/main/java}, SORTIE {@code parc-spoon/src/main/java},
 * CLASSPATH celui du parc (Spring, JPA, OpenTelemetry) : avec lui, Spoon
 * construit un modèle entièrement typé, et la règle peut reconnaître
 * {@code @Service} par son nom QUALIFIÉ plutôt que par une chaîne.</p>
 *
 * <p>L'impression « sniper » ne réimprime que les éléments modifiés : le reste
 * de chaque fichier (mise en forme, commentaires) est recopié tel quel, et
 * le différentiel entre parc/ et parc-spoon/ ne montre que la transformation.
 * Seules les unités de compilation TOUCHÉES par la règle sont imprimées (le
 * script a d'abord recopié l'arborescence) : l'imprimeur sniper de Spoon
 * 11.5.0 échoue sur les {@code record} (« CtRecordImpl does not have
 * CtRole.TYPE »), et aucun record n'est concerné par la règle.</p>
 */
public final class Instrumenteur {

    private Instrumenteur() {
    }

    public static void main(String[] args) {
        if (args.length != 3 || !Files.isDirectory(Path.of(args[0]))) {
            System.err.println("usage : Instrumenteur SOURCES SORTIE CLASSPATH");
            System.exit(2);
        }
        Launcher launcher = new Launcher();
        launcher.addInputResource(args[0]);
        launcher.setSourceOutputDirectory(args[1]);
        Environment env = launcher.getEnvironment();
        env.setComplianceLevel(17);
        env.setCommentEnabled(true);
        env.setSourceClasspath(args[2].split(File.pathSeparator));
        //  Avant la construction du modèle : le sniper doit observer les
        //  changements pour savoir quoi réimprimer.
        env.setPrettyPrinterCreator(() -> new SniperJavaPrettyPrinter(env));

        RegleSpanCoucheService regle = new RegleSpanCoucheService();
        launcher.addProcessor(regle);
        launcher.buildModel();
        launcher.process();

        Path sources = Path.of(args[0]).toAbsolutePath();
        Path sortie = Path.of(args[1]).toAbsolutePath();
        for (CtCompilationUnit cu : regle.unitesTouchees()) {
            Path fichier = cu.getFile().toPath().toAbsolutePath();
            Path cible = sortie.resolve(sources.relativize(fichier));
            String code = env.createPrettyPrinter().printCompilationUnit(cu);
            try {
                Files.createDirectories(cible.getParent());
                Files.writeString(cible, code, StandardCharsets.UTF_8);
            } catch (IOException e) {
                throw new IllegalStateException("ecriture impossible : " + cible, e);
            }
            System.out.println("  reimprime : " + sortie.relativize(cible));
        }

        System.out.printf("%d méthode(s) instrumentée(s), %d paramètre(s) annoté(s) -> %s%n",
                regle.methodes(), regle.parametres(), Path.of(args[1]).toAbsolutePath());
    }
}
