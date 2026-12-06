"""Convertit Compte-Rendu.md en un projet LaTeX pour Overleaf (pdfLaTeX).

usage : python3 rapport/md2tex.py Compte-Rendu.md rapport/overleaf
Écrit SORTIE/main.tex ; les images sont attendues dans SORTIE/images/ (voir rapport/overleaf/README.txt).
La page de titre et la table des matières du Markdown sont remplacées par leurs équivalents LaTeX.
"""
import math
import re
import sys
from pathlib import Path

from markdown_it import MarkdownIt

src, out = Path(sys.argv[1]), Path(sys.argv[2])
texte = src.read_text(encoding="utf-8")
# on commence à la première vraie section : la page de titre est écrite en LaTeX
debut = texte.index("Les identifiants (TraceId")
texte = texte[debut:]

md = MarkdownIt("commonmark", {"html": True}).enable("table")
tokens = md.parse(texte)

SPECIAUX = {"\\": r"\textbackslash{}", "{": r"\{", "}": r"\}", "$": r"\$", "&": r"\&",
            "#": r"\#", "^": r"\textasciicircum{}", "_": r"\_", "%": r"\%", "~": r"\textasciitilde{}",
            "<": r"\textless{}", ">": r"\textgreater{}"}


def esc(s):
    return "".join(SPECIAUX.get(c, c) for c in s)


def code_inline(s):
    # \texttt avec points de coupure après / . _ - = , pour les longs chemins
    r = []
    for c in s:
        r.append(SPECIAUX.get(c, c) if c not in " " else "~")
        if c in "/._-=,":
            r.append(r"\allowbreak{}")
    return r"\texttt{" + "".join(r) + "}"


def inline(children):
    r = []
    for t in children:
        if t.type == "text":
            r.append(esc(t.content))
        elif t.type == "code_inline":
            r.append(code_inline(t.content))
        elif t.type == "strong_open":
            r.append(r"\textbf{")
        elif t.type == "em_open":
            r.append(r"\emph{")
        elif t.type in ("strong_close", "em_close", "link_close"):
            r.append("}")
        elif t.type == "link_open":
            r.append(r"\href{" + t.attrs["href"].replace("#", r"\#") + "}{")
        elif t.type == "softbreak":
            r.append("\n")
        elif t.type == "hardbreak":
            r.append(r"\\" + "\n")
        elif t.type == "html_inline":
            pass
        else:
            raise ValueError(t.type)
    return "".join(r)


def plain_len(children):
    return sum(len(t.content) for t in children if t.type in ("text", "code_inline"))


IMAGES = {  # chemin Markdown -> fichier dans images/
    "rapport/images/architecture.svg": "architecture.pdf",
    "rapport/images/sequence-louer.svg": "sequence-louer.pdf",
    "rapport/images/arbre-trace.svg": "arbre-trace.pdf",
    "rapport/images/chaine-telemetrie.svg": "chaine-telemetrie.pdf",
}


def image(html):
    m = re.search(r'src="([^"]+)".*?width="(\d+)%"', html)
    chemin, largeur = m.group(1), int(m.group(2)) / 100
    fichier = IMAGES.get(chemin, Path(chemin).name)
    return rf"\includegraphics[width={largeur:.2f}\linewidth,height=0.8\textheight,keepaspectratio]{{images/{fichier}}}"


def tableau(toks):
    """toks : de table_open à table_close. Rendu xltabular, colonnes X pondérées."""
    lignes, cour = [], None
    for t in toks:
        if t.type == "tr_open":
            cour = []
        elif t.type == "tr_close":
            lignes.append(cour)
        elif t.type == "inline":
            cour.append(t)
    n = len(lignes[0])
    longueurs = [sum(plain_len(l[j].children) for l in lignes) / len(lignes) for j in range(n)]
    # un mot ne se coupe pas : la colonne doit au moins contenir le plus long
    mots = [max(len(m) for l in lignes for m in (l[j].content.replace("`", "") + " x").split() if "/" not in m and "." not in m)
            for j in range(n)]
    poids = [max(math.sqrt(x), m / 2.2, 1.0) for x, m in zip(longueurs, mots)]
    poids = [p * n / sum(poids) for p in poids]
    taille = r"\footnotesize" if n >= 5 else r"\small"
    tete = " & ".join(r"\textbf{" + inline(c.children) + "}" for c in lignes[0]) + r" \\"
    r = [r"{" + taille, r"\begin{xltabular}{\linewidth}{|" + "|".join(
        rf">{{\hsize={p:.2f}\hsize\raggedright\arraybackslash}}X" for p in poids) + "|}",
         r"\hline", r"\rowcolor{entete}" + tete, r"\hline", r"\endhead"]
    for l in lignes[1:]:
        r.append(" & ".join(inline(c.children) for c in l) + r" \\ \hline")
    r += [r"\end{xltabular}", "}"]
    return "\n".join(r)


o = []
i = 0
pile_listes = []
attente_figure = []  # images en attente de leur légende
n_tok = len(tokens)


def fermer_figure(legende=None):
    global attente_figure
    if not attente_figure:
        return
    o.append(r"\begin{figure}[H]\centering")
    o.append("\n\n\\medskip\n".join(attente_figure))
    if legende is not None:
        o.append(r"\caption{" + legende + "}")
    o.append(r"\end{figure}")
    attente_figure = []


while i < n_tok:
    t = tokens[i]
    if t.type == "html_block" and "<img" in t.content:
        attente_figure.append(image(t.content))
        i += 1
        continue
    if t.type == "paragraph_open" and attente_figure:
        contenu = tokens[i + 1]
        if contenu.content.startswith("*Figure"):
            ch = contenu.children
            # retire « *Figure N — » : em_open, text 'Figure N — …'
            corps = inline(ch[1:-1])
            corps = re.sub(r"^Figure \d+ — ", "", corps)
            fermer_figure(corps)
            i += 3
            continue
    if attente_figure and t.type != "html_block":
        fermer_figure()

    if t.type == "heading_open":
        titre = tokens[i + 1].content
        titre_tex = inline(tokens[i + 1].children)
        titre_tex = re.sub(r"^\d+(\.\d+)*\.?\s+", "", titre_tex).replace(r"\allowbreak{}", "")
        if r"\texttt" in titre_tex:  # signets PDF : texte brut
            titre_tex = r"\texorpdfstring{" + titre_tex + "}{" + titre.replace("`", "") + "}"
        cmd = {"h2": "section", "h3": "subsection", "h4": "subsubsection"}[t.tag]
        if cmd == "section":
            o.append(r"\clearpage")
        o.append(rf"\{cmd}{{{titre_tex}}}")
        i += 3
        continue
    if t.type == "paragraph_open":
        contenu = inline(tokens[i + 1].children)
        o.append(contenu + ("" if t.hidden else "\n"))
        i += 3
        continue
    if t.type in ("bullet_list_open", "ordered_list_open"):
        env = "itemize" if t.type == "bullet_list_open" else "enumerate"
        pile_listes.append(env)
        o.append(rf"\begin{{{env}}}")
    elif t.type in ("bullet_list_close", "ordered_list_close"):
        o.append(rf"\end{{{pile_listes.pop()}}}")
    elif t.type == "list_item_open":
        o.append(r"\item ")
    elif t.type == "fence":
        o.append(r"\begin{Verbatim}[fontsize=\scriptsize,frame=leftline,framerule=1.2pt,"
                 r"rulecolor=\color{accent},breaklines,framesep=6pt]")
        o.append(t.content.rstrip("\n"))
        o.append(r"\end{Verbatim}")
    elif t.type == "table_open":
        j = i
        while tokens[j].type != "table_close":
            j += 1
        o.append(tableau(tokens[i:j + 1]))
        i = j + 1
        continue
    elif t.type == "blockquote_open":
        o.append(r"\begin{tcolorbox}[colback=avert!10,colframe=avert,boxrule=0.6pt,arc=1pt]")
    elif t.type == "blockquote_close":
        o.append(r"\end{tcolorbox}")
    elif t.type == "hr":
        pass
    elif t.type in ("list_item_close",):
        pass
    elif t.type == "html_block":
        pass
    else:
        raise ValueError(t.type)
    i += 1
fermer_figure()

corps = "\n".join(o)
gabarit = (Path(__file__).parent / "overleaf-preambule.tex").read_text(encoding="utf-8")
out.mkdir(parents=True, exist_ok=True)
(out / "main.tex").write_text(gabarit.replace("%%CORPS%%", corps), encoding="utf-8")
print("écrit :", out / "main.tex")
