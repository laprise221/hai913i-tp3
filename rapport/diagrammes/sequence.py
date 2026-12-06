"""Diagramme de séquence du geste « louer à ST-COMEDIE » (trace 40cd99c6…), en SVG."""
from html import escape

P = [('nav', 'Navigateur\n(velos-frontend)'), ('loc', 'locations\n:8080'), ('h2l', 'H2\nlocations'),
     ('parc', 'parc\n:8081'), ('h2p', 'H2\nparc'), ('col', 'Collector\n:4317/:4318')]
X = {k: 200 + i * 175 for i, (k, _) in enumerate(P)}
M = [  # (de, vers, texte, style)  style: m=message, r=retour, a=asynchrone, n=note
    ('nav', None, 'clic « Louer » : span action.louer (racine, TraceId 40cd99c6…)', 'n'),
    ('nav', 'loc', 'POST /locations  traceparent: 00-40cd99c6…-70626324…-01', 'm'),
    ('loc', None, 'span SERVER POST /locations (parent 70626324…) ; span location.ouverture', 'n'),
    ('loc', None, 'Abonnes.verifier : événement abonne.verifie (rien d’autre ne sort)', 'n'),
    ('loc', 'parc', 'POST /stations/ST-COMEDIE/retrait  traceparent: …-1966de30…', 'm'),
    ('parc', 'h2p', 'SELECT station, SELECT velo, UPDATE velo (JDBC)', 'm'),
    ('parc', 'loc', '200 {V-0006}', 'r'),
    ('loc', 'h2l', 'SELECT count, INSERT location', 'm'),
    ('loc', None, 'journal INFO location.ouverte {reference, station_depart, velo, trace_id, span_id}', 'n'),
    ('loc', 'nav', '201 {L-0001}', 'r'),
    ('nav', 'loc', 'GET /stations, GET /locations (rafraîchissement, même TraceId)', 'm'),
    ('nav', None, 'console INFO ui.location_confirmee {trace_id 40cd99c6…, span_id 830f8615…}', 'n'),
    ('nav', 'col', 'spans du navigateur, OTLP/HTTP, par lot (≤ 500 ms)', 'a'),
    ('loc', 'col', 'spans de locations, OTLP/gRPC, par lot', 'a'),
    ('parc', 'col', 'spans du parc, OTLP/gRPC, par lot', 'a'),
]
H = 90 + len(M) * 38 + 30
W = X["col"] + 120
o = [f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" font-family="Helvetica, Arial, sans-serif" font-size="11">',
     '<defs><marker id="f" markerWidth="9" markerHeight="7" refX="9" refY="3.5" orient="auto"><polygon points="0 0, 9 3.5, 0 7" fill="#333"/></marker></defs>',
     f'<rect width="{W}" height="{H}" fill="white"/>']
for k, nom in P:
    x = X[k]
    o.append(f'<rect x="{x-60}" y="10" width="120" height="38" rx="6" fill="#eef2ff" stroke="#6366f1"/>')
    for j, l in enumerate(nom.split('\n')):
        o.append(f'<text x="{x}" y="{26+j*14}" text-anchor="middle" font-weight="{"bold" if j == 0 else "normal"}">{escape(l)}</text>')
    o.append(f'<line x1="{x}" y1="48" x2="{x}" y2="{H-10}" stroke="#aaa" stroke-dasharray="4 4"/>')
y = 75
for de, vers, t, s in M:
    if s == 'n':
        x = X[de]
        w = len(t) * 5.9 + 12
        x0 = min(max(x - 20, 5), W - w - 5)
        o.append(f'<rect x="{x0}" y="{y-13}" width="{w}" height="19" fill="#fef9c3" stroke="#ca8a04"/>')
        o.append(f'<text x="{x0+6}" y="{y}">{escape(t)}</text>')
    else:
        x1, x2 = X[de], X[vers]
        dash = ' stroke-dasharray="6 4"' if s in 'ra' else ''
        col = '#2563eb' if s == 'a' else '#333'
        o.append(f'<line x1="{x1}" y1="{y}" x2="{x2}" y2="{y}" stroke="{col}"{dash} marker-end="url(#f)"/>')
        o.append(f'<text x="{(x1+x2)/2}" y="{y-5}" text-anchor="middle" fill="{col}">{escape(t)}</text>')
    y += 38
o.append('</svg>')
print('\n'.join(o))
