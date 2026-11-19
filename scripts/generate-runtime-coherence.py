"""Rebuild the descriptive BPMN, SVG and Mermaid maps. No runtime/backend calls.
Run from any directory: python3 scripts/generate-runtime-coherence.py [--check]
The maintained model is traced to code in RUNTIME-FLOW-COHERENCE.md.
"""
from pathlib import Path
import sys
import re
import textwrap
import xml.etree.ElementTree as ET
from html import escape

OUT = Path(__file__).resolve().parents[1] / 'docs/agentic-runtime'
NS = {'bpmn': 'http://www.omg.org/spec/BPMN/20100524/MODEL',
      'bpmndi': 'http://www.omg.org/spec/BPMN/20100524/DI',
      'dc': 'http://www.omg.org/spec/DD/20100524/DC',
      'di': 'http://www.omg.org/spec/DD/20100524/DI'}
for prefix, uri in NS.items():
    ET.register_namespace(prefix, uri)

def el(parent, tag, **attrs):
    prefix, local = tag.split(':')
    return ET.SubElement(parent, '{' + NS[prefix] + '}' + local, {k: str(v) for k, v in attrs.items()})

# id, BPMN type, label, column, row. Every branch describes implemented routing.
SDLC = [
 ('start','startEvent','Sesión activa',1,0),
 ('context','serviceTask','ContextAgent',1,1),
 ('evidence','serviceTask','ProjectEvidenceResolverAgent',1,2),
 ('author','serviceTask','RootSpecAuthorAgent',1,3),
 ('rootcritic','serviceTask','RootSpecCriticAgent',1,4),
 ('rootgate','exclusiveGateway','Revisión raíz',1,5),
 ('human','endEvent','Pausa humana',0,5),
 ('spec','serviceTask','SpecAgent',1,6),
 ('planning','callActivity','PlanningAgent: ver proceso AI',1,7),
 ('plangate','exclusiveGateway','Salida y acción',1,8),
 ('blocked','endEvent','Detenido / bloqueado',0,8),
 ('implementation','serviceTask','ImplementationAgent',1,9),
 ('implgate','exclusiveGateway','Continuación',1,10),
 ('critic','serviceTask','CriticAgent',1,11),
 ('criticgate','exclusiveGateway','Revisión código',1,12),
 ('validation','serviceTask','ValidationAgent',1,13),
 ('validationgate','exclusiveGateway','Clasificación',1,14),
 ('recovery','endEvent','Pausa: recovery',0,14),
 ('delivery','serviceTask','DeliveryAgent',1,15),
 ('decision','exclusiveGateway','Cierre habilitado',1,16),
 ('approval','userTask','Resolver aprobación de archive si corresponde',2,16),
 ('approved','exclusiveGateway','Aprobación vigente',2,17),
 ('archivecmd','userTask','Ejecutar comando archive explícito',1,18),
 ('archivegate','serviceTask','Verificar estado, decisión y planning_run_id vigentes',1,19),
 ('archiveok','exclusiveGateway','Gate de archive',1,20),
 ('archive','serviceTask','Archive y cierre según opciones',1,21),
 ('end','endEvent','Cerrado',1,22),
]
SE = [
 ('start','context',''),('context','evidence',''),('evidence','author',''),('author','rootcritic',''),('rootcritic','rootgate',''),
 ('rootgate','spec','APPROVED'),('rootgate','human','Aclaración de negocio'),('rootgate','evidence','Cambios técnicos'),
 ('spec','planning',''),('planning','plangate',''),('plangate','implementation','SUCCEEDED y RUN_IMPLEMENTATION'),
 ('plangate','human','REQUEST_HUMAN_APPROVAL'),('plangate','blocked','Sin salida / rechazo / cancelación / error'),
 ('implementation','implgate',''),('implgate','critic','SUCCEEDED y RUN_CRITIC'),('implgate','human','Revisión humana'),('implgate','blocked','No continúa'),
 ('critic','criticgate',''),('criticgate','validation','APPROVED'),('criticgate','implementation','Cambios reparables'),('criticgate','human','Excede alcance'),
 ('validation','validationgate',''),('validationgate','delivery','PASSED'),('validationgate','implementation','Fallo reparable'),
 ('validationgate','human','Ambigüedad / decisión humana'),('validationgate','recovery','Entorno / no recuperable'),
 ('delivery','decision',''),('decision','approval','Requiere aprobación'),('decision','archivecmd','Permitido por política'),('decision','blocked','No elegible'),
 ('approval','approved',''),('approved','archivecmd','Aprobada y vigente'),('approved','blocked','Rechazada / pendiente / obsoleta'),
 ('archivecmd','archivegate',''),('archivegate','archiveok',''),('archiveok','archive','Válido'),('archiveok','blocked','Inválido'),('archive','end',''),
]
AI = [
 ('start','startEvent','Run Planning',1,0),
 ('config','exclusiveGateway','Opt-in',1,1),
 ('legacy','serviceTask','Construir y persistir legacy; recuperar marcador previo',0,2),
 ('guard','serviceTask','ai-state=false; revocar elegibilidad de archive',1,2),
 ('prepare','serviceTask','Preparar entradas Planning',1,3),
 ('service','serviceTask','AgentAiService: request, revisión, snapshot y baseline',1,4),
 ('mode','exclusiveGateway','Modo habilitado',1,5),
 ('invalid','serviceTask','Resultado sin salida: rechazo / fallo / cancelación / plazo',2,10),
 ('backend','exclusiveGateway','Backend shadow',1,6),
 ('manual','serviceTask','Exportar pedido manual sanitizado',0,7),
 ('api','serviceTask','Invocar API: un intento',1,7),
 ('candidate','serviceTask','Validar candidato API',1,8),
 ('revalidate','serviceTask','Revalidar baseline dentro del plazo',1,9),
 ('valid','exclusiveGateway','Baseline vigente y plazo disponible',1,10),
 ('select','serviceTask','Seleccionar baseline; candidato solo diagnóstico',1,11),
 ('envelope','serviceTask','Validar v2, identidad activa y modo',1,12),
 ('envelopeok','exclusiveGateway','Envelope válido',1,13),
 ('output','exclusiveGateway','Salida efectiva',1,14),
 ('diagnostics','serviceTask','Persistir diagnóstico; conservar bloqueo y solicitar intervención si aplica',0,15),
 ('stopped','endEvent','Detenido / intervención',0,16),
 ('failed','endEvent','Run FAILED; marcador bloqueado',2,13),
 ('persist','serviceTask','Persistir diagnósticos inmutables, plan legacy y estado',1,15),
 ('continue','endEvent','Gates de dominio: continuar o pedir aprobación',1,16),
]
AE = [
 ('start','config',''),('config','legacy','Sin configuración'),('legacy','continue','Ruta legacy / recuperación del marcador'),
 ('config','guard','Configuración presente'),('guard','prepare',''),('prepare','service',''),('service','mode','Preflight y baseline válidos; modo admitido'),
 ('service','invalid','Precondición / configuración / modo / plazo'),('mode','select','Deterministic'),
 ('mode','backend','Shadow'),('backend','manual','Manual'),('backend','api','API compatible'),('backend','revalidate','No configurado'),
 ('manual','revalidate','prepared'),('api','candidate','Respuesta / error'),('api','invalid','Cancelación / plazo agotado'),('candidate','revalidate','Válido / inválido / error recuperable'),('candidate','invalid','Cancelación / plazo agotado'),
 ('revalidate','valid',''),('revalidate','invalid','Cancelación / plazo agotado'),('valid','select','Sí'),('valid','invalid','No'),('select','envelope',''),('envelope','envelopeok',''),
 ('envelopeok','output','Válido'),('invalid','envelope','Validar resultado terminal'),('output','persist','Sí'),('output','diagnostics','No'),('diagnostics','stopped',''),('envelopeok','failed','Identidad / v1 / modo / matriz inválidos'),('persist','continue','Éxito'),('persist','failed','Error de escritura'),
]
MODELS = [('SDLC','Runtime SDLC implementado',SDLC,SE), ('Planning','Planning legacy y AI opt-in',AI,AE)]

def validate(nodes, edges):
    ids = {n[0] for n in nodes}
    assert len(ids) == len(nodes)
    assert all(a in ids and b in ids for a,b,_ in edges)
    starts = {n[0] for n in nodes if n[1] == 'startEvent'}
    ends = {n[0] for n in nodes if n[1] == 'endEvent'}
    def closure(initial, reverse=False):
        seen = set(initial)
        while True:
            more = {a if reverse else b for a,b,_ in edges if (b if reverse else a) in seen}
            if more <= seen: return seen
            seen |= more
    assert closure(starts) == ids, 'unreachable node'
    assert closure(ends, True) == ids, 'node without terminal path'
    assert all(not any(a == n for a,_,_ in edges) for n in ends)
    assert all(sum(a == n for a,_,_ in edges) >= 2 for n,t,*_ in nodes if t == 'exclusiveGateway')

def build():
    definitions = ET.Element('{' + NS['bpmn'] + '}definitions', {'id':'RuntimeDefinitions','targetNamespace':'urn:openspec:runtime:implemented'})
    artifacts = {}
    mermaid = []
    for pid, title, nodes, edges in MODELS:
        validate(nodes, edges)
        process = el(definitions,'bpmn:process',id=pid,name=title,isExecutable='false')
        el(process,'bpmn:documentation').text = 'Modelo descriptivo del código. Pausas requieren acción explícita; no representa un motor BPMN instalado. Gates globales y alcance: RUNTIME-FLOW-COHERENCE.md.'
        plane = el(el(definitions,'bpmndi:BPMNDiagram',id=pid+'_Diagram'),'bpmndi:BPMNPlane',id=pid+'_Plane',bpmnElement=pid)
        boxes = {}
        graph = ['flowchart TD']
        svg = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1330 {max(n[4] for n in nodes)*125+200}" role="img" aria-label="{title}">',
               '<defs><marker id="arrow" markerWidth="10" markerHeight="8" refX="9" refY="4" orient="auto"><path d="M0,0 L10,4 L0,8 Z" fill="#526579"/></marker></defs>',
               '<style>text{font-family:Arial,sans-serif;fill:#172c42;font-size:13px}.edge{fill:none;stroke:#526579;stroke-width:1.4;marker-end:url(#arrow)}.label{font-size:10px;paint-order:stroke;stroke:white;stroke-width:4px;stroke-linejoin:round}</style>',
               f'<rect width="100%" height="100%" fill="#fff"/><text x="30" y="30" style="font-size:21px;font-weight:bold">{title}</text>']
        shapes = []
        for nid, kind, label, col, row in nodes:
            full = pid+'_'+nid
            item = el(process,'bpmn:'+kind,id=full,name=label)
            if kind == 'callActivity': item.set('calledElement','Planning')
            for i,(a,b,_) in enumerate(edges):
                if b == nid: el(item,'bpmn:incoming').text = pid+'_F'+str(i)
                if a == nid: el(item,'bpmn:outgoing').text = pid+'_F'+str(i)
            w,h = (70,70) if kind == 'exclusiveGateway' else (40,40) if kind.endswith('Event') else (245,64)
            x,y = 80+col*400+(245-w)/2, 65+row*125
            boxes[nid] = (x,y,w,h)
            el(el(plane,'bpmndi:BPMNShape',id=full+'_Shape',bpmnElement=full),'dc:Bounds',x=x,y=y,width=w,height=h)
            if kind == 'exclusiveGateway':
                shapes.append(f'<polygon points="{x+w/2},{y} {x+w},{y+h/2} {x+w/2},{y+h} {x},{y+h/2}" fill="#fff3cc" stroke="#af8010"/>')
                shapes.append(f'<text x="{x+w/2}" y="{y+h/2+5}" text-anchor="middle">×</text>')
                ty=y+h+16
                graph.append(f'  {full}{{"{label}"}}')
            elif kind.endswith('Event'):
                shapes.append(f'<circle cx="{x+w/2}" cy="{y+h/2}" r="19" fill="#e8f0f5" stroke="#29485e" stroke-width="{4 if kind=="endEvent" else 1.5}"/>')
                ty=y+h+16
                graph.append(f'  {full}(["{label}"])')
            else:
                shapes.append(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="9" fill="#edf5ff" stroke="#31669a" stroke-width="{3 if kind=="callActivity" else 1.5}"/>')
                ty=y+24
                graph.append(f'  {full}["{label}"]')
            for j,line in enumerate(textwrap.wrap(label,34)):
                shapes.append(f'<text x="{x+w/2}" y="{ty+j*16}" text-anchor="middle">{escape(line)}</text>')
        for i,(a,b,label) in enumerate(edges):
            fid=pid+'_F'+str(i)
            el(process,'bpmn:sequenceFlow',id=fid,sourceRef=pid+'_'+a,targetRef=pid+'_'+b,name=label)
            ax,ay,aw,ah=boxes[a]; bx,by,bw,bh=boxes[b]
            if ax == bx and by > ay:
                points=[(ax+aw/2,ay+ah),(bx+bw/2,by)]
            elif abs((ax+aw/2)-(bx+bw/2)) < 5 and by > ay:
                points=[(ax+aw/2,ay+ah),(bx+bw/2,by)]
            elif by <= ay:
                side=1270-(i%5)*15
                points=[(ax+aw,ay+ah/2),(side,ay+ah/2),(side,by+bh/2),(bx+bw,by+bh/2)]
            else:
                points=[(ax+aw/2,ay+ah),(ax+aw/2,ay+ah+25),(bx+bw/2,ay+ah+25),(bx+bw/2,by)]
            edge=el(plane,'bpmndi:BPMNEdge',id=fid+'_Edge',bpmnElement=fid)
            for x,y in points: el(edge,'di:waypoint',x=x,y=y)
            svg.append('<polyline class="edge" points="'+' '.join(f'{x},{y}' for x,y in points)+'"/>')
            if label:
                x,y=points[0]
                for j,line in enumerate(textwrap.wrap(label,32)):
                    svg.append(f'<text class="label" x="{x+8}" y="{y+19+j*12}">{escape(line)}</text>')
            graph.append(f'  {pid}_{a} -->'+(f'|"{label}"|' if label else '')+f' {pid}_{b}')
        svg += shapes+['</svg>']
        artifacts['runtime-'+pid.lower()+'.svg']='\n'.join(svg)+'\n'
        artifacts['runtime-'+pid.lower()+'.mmd']='\n'.join(graph)+'\n'
        mermaid.append(f'## {title}\n\n```mermaid\n'+ '\n'.join(graph)+'\n```\n')
    ET.indent(definitions)
    artifacts['runtime-implemented.bpmn']=ET.tostring(definitions,encoding='unicode',xml_declaration=True)+'\n'
    artifacts['RUNTIME-FLOWS.md']='# Flujos implementados\n\nGenerados desde el mismo modelo que BPMN. [Alcance, UML y evidencia](RUNTIME-FLOW-COHERENCE.md).\n\n'+ '\n'.join(mermaid)
    return artifacts

def sync_readme(artifacts, check):
    """Keep README diagrams identical to their maintained process/UML sources."""
    readme = OUT.parents[1] / 'README.md'
    content = readme.read_text()
    diagrams = {
        'sdlc': artifacts['runtime-sdlc.mmd'].strip(),
        'planning': artifacts['runtime-planning.mmd'].strip(),
    }
    coherence = (OUT / 'RUNTIME-FLOW-COHERENCE.md').read_text()
    for key, heading in [
        ('uml-runtime', 'UML: clases del runtime'),
        ('uml-ai', 'UML: subsistema IA y adapters'),
        ('sequence', 'UML: secuencia de Planning shadow'),
        ('state', 'UML: disponibilidad del plan'),
    ]:
        section = coherence.split('## ' + heading + '\n', 1)[1].split('\n## ', 1)[0]
        diagrams[key] = re.search(r'```mermaid\n(.*?)\n```', section, re.S).group(1)
    for key, diagram in diagrams.items():
        start = '<!-- runtime-map:' + key + ':start -->'
        end = '<!-- runtime-map:' + key + ':end -->'
        assert content.count(start) == content.count(end) == 1, 'Missing/duplicate README map: ' + key
        content = re.sub(re.escape(start) + r'.*?' + re.escape(end),
                         lambda _: start + '\n```mermaid\n' + diagram + '\n```\n' + end,
                         content, flags=re.S)
    if check:
        assert readme.read_text() == content, 'README diagrams out of date; regenerate runtime maps'
    else:
        readme.write_text(content)

if __name__ == '__main__':
    check='--check' in sys.argv
    artifacts = build()
    for name, content in artifacts.items():
        dest=OUT/name
        if check:
            assert dest.read_text() == content, 'Map out of date: '+name
        else: dest.write_text(content)
    sync_readme(artifacts, check)
    xml=ET.parse(OUT/'runtime-implemented.bpmn')
    ids=[e.attrib['id'] for e in xml.iter() if 'id' in e.attrib]
    assert len(ids)==len(set(ids))
    for item in xml.iter():
        for key in ('sourceRef','targetRef','bpmnElement','calledElement'):
            if key in item.attrib: assert item.attrib[key] in ids
        if item.tag.rsplit('}',1)[-1] in ('incoming','outgoing'): assert item.text in ids
    print('2 processes: XML, IDs, references, branches, reachability, terminal paths, generated maps and 6 README diagrams OK.')
