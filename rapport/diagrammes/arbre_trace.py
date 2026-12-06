"""Arbre de causalité d'une trace réelle (B3), produit depuis l'export Jaeger."""
import json
import sys

KINDS = {1: 'INTERNAL', 2: 'SERVER', 3: 'CLIENT', 4: 'PRODUCER', 5: 'CONSUMER'}
d = json.load(open(sys.argv[1]))
sp = {}
for rs in d['result']['resourceSpans']:
    svc = [a['value']['stringValue'] for a in rs['resource']['attributes'] if a['key'] == 'service.name'][0]
    for ss in rs['scopeSpans']:
        for s in ss['spans']:
            k = s['kind']
            kind = KINDS.get(k, str(k).replace('SPAN_KIND_', '')) if isinstance(k, int) else k.replace('SPAN_KIND_', '')
            sp[s['spanId']] = dict(svc=svc, nom=s['name'], parent=s.get('parentSpanId', ''), kind=kind,
                                   ms=(int(s['endTimeUnixNano']) - int(s['startTimeUnixNano'])) / 1e6,
                                   start=int(s['startTimeUnixNano']))
root = [k for k, v in sp.items() if not v['parent']][0]
kids = {}
for k, v in sp.items():
    kids.setdefault(v['parent'], []).append(k)
for k in kids:
    kids[k].sort(key=lambda x: sp[x]['start'])
keep = set()


def walk(k, depth):
    keep.add(k)
    for c in kids.get(k, []):
        if depth == 0 and sp[c]['nom'] == 'GET':
            continue  # les deux GET de rafraîchissement sont résumés
        walk(c, depth + 1)


walk(root, 0)
col = {'velos-frontend': '#dbeafe', 'locations': '#fde68a', 'parc': '#ddd6fe'}
out = ['digraph arbre {',
       'rankdir=TB; node [shape=box, style="rounded,filled", fontname="Helvetica", fontsize=10];',
       'edge [fontname="Helvetica", fontsize=8, color="#555555"];']
for svc in col:
    out.append(f'subgraph "cluster_{svc}" {{ label="processus : {svc}"; style="dashed"; color="#888888"; fontname="Helvetica"; fontsize=11;')
    for k in keep:
        v = sp[k]
        if v['svc'] != svc:
            continue
        lab = f"{v['nom']}\\n{v['kind']} · {v['ms']:.1f} ms\\nspan {k}"
        out.append(f'"{k}" [label="{lab}", fillcolor="{col[svc]}"];')
    out.append('}')
for k in keep:
    p = sp[k]['parent']
    if p in keep:
        cross = sp[p]['svc'] != sp[k]['svc']
        attr = (' [color="#c0392b", penwidth=2.2, label=" traceparent\\n frontière de processus", fontcolor="#c0392b"]'
                if cross else '')
        out.append(f'"{p}" -> "{k}"{attr};')
out.append('"resume" [shape=note, fillcolor="#f3f4f6", label="+ 2 requêtes GET de rafraîchissement\\n'
           '(GET /stations -> parc, GET /locations)\\nmême TraceId, mêmes frontières"];')
out.append(f'"{root}" -> "resume" [style=dotted];')
out.append('}')
print('\n'.join(out))
print(len(keep), 'spans dans l extrait', file=sys.stderr)
