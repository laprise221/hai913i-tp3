Compte-rendu du TP 3 au format LaTeX, pour Overleaf.

Import : Overleaf > New Project > Upload Project > choisir overleaf.zip
(ou créer un projet vide, puis y déposer main.tex et le dossier images/).
Compilateur : pdfLaTeX (le réglage par défaut d'Overleaf).

main.tex est généré à partir de Compte-Rendu.md :
    python3 rapport/md2tex.py Compte-Rendu.md rapport/overleaf
Les diagrammes (images/*.pdf) sont les SVG de rapport/images/ convertis en PDF vectoriel ;
les captures (images/*.png) viennent de preuves/.
La page de titre est à compléter directement dans main.tex (champs « [à compléter] »).
