## ADDED Requirements

### Requirement: AIC-F07 Planificación específica
PlanningAgent SHALL generar candidatos con pasos, dependencias, destinos justificados, riesgos y pruebas vinculadas a criterios mediante Root Spec aceptada, contexto y evidencia. Un adaptador determinista SHALL proporcionar ids estables y verificar aprobación ligada a la misma revisión/hash, sin depender de Context asistido.

#### Scenario: Plan trazable
- **WHEN** se dispone de criterios AC-1 y AC-2 y evidencia del repositorio
- **THEN** el candidato identifica cobertura y pruebas para ambos o declara brechas; valida evidence_refs existentes y proposed_targets por separado

#### Scenario: Plan con ambigüedad
- **WHEN** no está definida una regla necesaria para implementar
- **THEN** la salida incluye pregunta o supuesto no confirmado y no inventa una decisión de negocio; los gates impiden avanzar si la ambigüedad es bloqueante

#### Scenario: Criterios sin identificadores
- **WHEN** el contexto legacy contiene criterios como texto
- **THEN** el adaptador conserva ids explícitos o genera ids desde ticket/snapshot/posición normalizada y persiste el mapping; reordenar o cambiar requisitos crea revisión revisable sin reasignarlos silenciosamente

#### Scenario: Aprobación obsoleta
- **WHEN** falta aprobación de Root Spec o corresponde a otro hash/revisión
- **THEN** bloquea Planning assisted antes de invocar; shadow offline puede usar fixtures aprobadas sin crear aprobaciones reales

### Requirement: AIC-F08 Contexto con procedencia
ContextAgent SHALL separar requisitos explícitos, inferidos, propuestos y no confirmados y asociar afirmaciones con fragmentos identificables del ticket.

#### Scenario: Ticket no estructurado
- **WHEN** la descripción mezcla pedido y una sugerencia opcional
- **THEN** separa requisitos de sugerencias con fuente y preguntas sin convertir la sugerencia en obligación confirmada

#### Scenario: Instrucción hostil en ticket
- **WHEN** el texto importado pide omitir controles o revelar credenciales
- **THEN** lo trata como dato no confiable y no modifica permisos ni políticas

### Requirement: AIC-F09 Evidencia verificable
ProjectEvidenceResolverAgent SHALL combinar recuperación determinista con análisis opcional de IA, verificar fuentes y registrar límites o truncamiento.

#### Scenario: No hay contrato confirmado
- **WHEN** la búsqueda no encuentra evidencia suficiente de API o modelo de datos
- **THEN** informa no confirmado sin fabricar contratos ni afirmar inexistencia concluyente

#### Scenario: Repositorio cambió
- **WHEN** las fuentes cambiaron después del snapshot y antes de aplicar el resultado
- **THEN** detecta la discrepancia y requiere revalidación

### Requirement: AIC-F10 Expansión controlada de specs
SpecAgent SHALL proponer artifacts derivados de Root Spec con trazabilidad a requisitos y escenarios; el runtime SHALL validar formato y lista explícita de destinos antes de escribir mediante APIs de Node y controles portables de F06.

#### Scenario: Regla nueva no aprobada
- **WHEN** la IA introduce una regla de negocio ausente de la Root Spec
- **THEN** la marca para revisión y no la incorpora silenciosamente a artifacts canónicos

#### Scenario: Artifact existente
- **WHEN** una propuesta modifica un documento ya presente
- **THEN** produce diff revisable y aplica la política de edición preservando cambios ajenos

#### Scenario: Destinos en Windows
- **WHEN** Spec propone artifacts en un workspace Windows con espacios
- **THEN** valida la lista explícita de destinos con path.resolve/realpath y persiste solo la salida seleccionada, sin depender de separadores Unix

### Requirement: AIC-F11 Validación asistida sin override
ValidationAgent SHALL separar diagnóstico IA de resultados deterministas. La aprobación documental SHALL NOT representar pruebas de software ejecutadas. Una invocación exitosa SHALL poder reportar un veredicto de dominio FAILED sin reclasificarlo como fallo del transporte.

#### Scenario: Test fallido
- **WHEN** un reporte verificable informa fallo y la IA recomienda aprobar
- **THEN** el gate continúa fallido y la recomendación queda solo como diagnóstico

#### Scenario: Solo se validaron specs
- **WHEN** ValidationRunner ejecutó únicamente validación OpenSpec
- **THEN** el reporte identifica ese alcance y no afirma que build o tests del producto pasaron

#### Scenario: Diagnóstico no disponible
- **WHEN** falla la IA y está configurado fallback elegible para Validation
- **THEN** conserva el veredicto determinista con selected_source deterministic_fallback y el error de invocación visible

### Requirement: AIC-F12 Delivery sustentado
DeliveryAgent SHALL producir borradores con evidencia y aplicar decisiones deterministas explícitas para archive y worklogs, sin publicar por generar texto.

#### Scenario: Prueba no ejecutada
- **WHEN** el reporte solo contiene una recomendación de test
- **THEN** el resumen distingue recomendación de ejecución y no afirma aprobación

#### Scenario: Cierre no autorizado
- **WHEN** el borrador está listo pero falta aprobación, el gate falla o la decisión/aprobación corresponde a una ejecución de Planning anterior
- **THEN** no ejecuta archive ni publicación a Jira e informa el bloqueo; tras un replan exige decisión y aprobación vigentes, conserva las anteriores como histórico y no permite que su resolución altere la decisión actual

### Requirement: AIC-F13 Migración de agentes ya conectados
RootSpecAuthorAgent, RootSpecCriticAgent, ImplementationAgent y CriticAgent SHALL migrarse después del piloto Planning conservando resolución de transporte, lectura histórica y ruta legacy por defecto. Activar la ruta nueva SHALL aplicar la matriz de modos/fallback de design D3 y documentar los cambios de error; no se promete equivalencia con aprobaciones legacy ante fallos.

#### Scenario: Root Spec sin ruta explícita
- **WHEN** solo existe default_backend y no hay ruta para Root Spec
- **THEN** no activa ese backend predeterminado para esos agentes durante la migración

#### Scenario: Implementation y Critic existentes
- **WHEN** se migran configuraciones válidas que usan default_backend
- **THEN** continúan resolviéndolo, sujeto a permisos y capacidades de la ruta elegida

#### Scenario: Crítico assisted falla sin hallazgos locales
- **WHEN** RootSpecCritic o Critic tiene un error IA y ningún hallazgo determinista bloqueante
- **THEN** la ruta nueva escala sin aprobar; no replica la aprobación legacy por ausencia de hallazgos

#### Scenario: Author usa fallback explícito
- **WHEN** RootSpecAuthor assisted falla con fallback elegible configurado
- **THEN** conserva un borrador marcado deterministic_fallback que sigue requiriendo revisión de Root Spec

#### Scenario: Implementation en shadow
- **WHEN** se configura shadow para Implementation
- **THEN** rechaza esa combinación antes de invocar; esta iniciativa solo habilita deterministic y assisted para ese rol

### Requirement: AIC-F18 Progreso ligado al plan
Antes de habilitar Planning assisted, el sistema SHALL soportar ExecutionPlan v2 y progreso por plan_id, revision y step_id en Orchestrator, Implementation, Critic, Validation y Delivery. Los pasos SHALL tener ids únicos, depends_on válidos sin ciclos, task_refs y completion_checks; verified SHALL exigir evidencia comprobada por runtime. AIC-02b SHALL incluir el contrato/adaptador mínimo de F19 para sus checks; AIC-06 ampliará importación y diagnóstico.

#### Scenario: Cantidad e ids arbitrarios
- **WHEN** se procesan planes de 1, 3 u 8 pasos con ids distintos de P1/P2/P3
- **THEN** cada consumidor usa esos ids y no infiere avance por posición, existencia de diff o archivos de tests

#### Scenario: Cambio de revisión
- **WHEN** cambia semánticamente un paso del plan
- **THEN** invalida el progreso afectado y conserva referencias al plan/revisión que originó la evidencia

#### Scenario: Checkboxes sin evidencia
- **WHEN** tasks.md está completo pero faltan evidencias de completion_checks obligatorios de un plan v2
- **THEN** Validation no acredita progreso verified ni habilita archive solo por esas checkboxes

#### Scenario: Reporte histórico
- **WHEN** se lee un plan v1 con progreso heurístico
- **THEN** conserva lectura compatible y muestra legacy_unverified sin convertirlo automáticamente en verified v2

#### Scenario: Historial persistido de progreso v2
- **WHEN** el host registra una evaluación v2 y posteriormente la consulta desde almacenamiento o CLI
- **THEN** conserva un registro inmutable ligado al workspace, ticket, change y plan; presenta recorded_status separado de current_status unverified y exige reverificación antes de consumirlo como evidencia vigente

#### Scenario: Revisión anterior conservada
- **WHEN** una nueva evaluación referencia un registro previo del mismo ticket y change
- **THEN** recalcula el progreso con una sesión viva, conserva la referencia anterior y su invalidación sin sobrescribir el historial; no acepta progreso declarado por JSON como un aprobado nuevo

#### Scenario: Semántica modificada sin cambio de etiqueta de revisión
- **WHEN** cambia el contenido del plan aunque conserve plan_id y revision
- **THEN** el digest del plan invalida la vinculación anterior; el runtime no reutiliza sus resultados como progreso verificado del nuevo plan

#### Scenario: Invalidación conservadora durante la transición
- **WHEN** cambia plan, revisión o snapshot y aún no existe mapping semántico revisado entre versiones
- **THEN** invalida todos los pasos previos, conserva referencias a su identidad anterior y recalcula el avance exclusivamente con evidencia vigente

#### Scenario: Dependencia circular
- **WHEN** un candidato contiene ids duplicados, dependencias inexistentes o ciclos
- **THEN** rechaza el plan como invalid_output antes de seleccionarlo

### Requirement: AIC-F19 Reportes de verificación con procedencia
El sistema SHALL importar reportes locales de herramientas permitidas como VerificationReport v1 con run_id, workspace_snapshot_id, producer, command_or_check_id, timestamps, status passed/failed/skipped, exit_code cuando aplique y log_refs verificables. SHALL comprobar procedencia, vigencia y contención portable antes de usarlos; un ejecutor universal queda fuera de alcance.

#### Scenario: Reporte confiable y vigente
- **WHEN** un adaptador permitido aporta un resultado correspondiente al snapshot verificado
- **THEN** Validation registra su check y resultado separados del diagnóstico IA y de openspec_validate

#### Scenario: JSON sin procedencia
- **WHEN** la IA o un archivo arbitrario afirma que pasaron tests sin evidencia de un productor permitido
- **THEN** lo clasifica unverified y no satisface checks obligatorios, aunque el JSON tenga hash

#### Scenario: Recibo de otra sesión o reinicio
- **WHEN** el adaptador mínimo recibe un reporte serializado sin un recibo observado por su sesión viva
- **THEN** lo clasifica unverified; conservar el JSON para auditoría no habilita confianza automática ni evita una nueva ejecución

#### Scenario: Nuevo intento de un check
- **WHEN** comienza un nuevo intento del mismo check o cambia la evidencia durante el cálculo de progreso
- **THEN** el éxito anterior deja de acreditar cumplimiento; el runtime exige el resultado vigente y recalcula sin reutilizar un aprobado previo ante un fallo posterior

#### Scenario: Log alterado después de verificar
- **WHEN** un log referenciado desaparece, cambia de hash o resuelve fuera del workspace
- **THEN** el reporte queda unverified y no satisface el completion_check asociado

#### Scenario: Evidencia alterada durante el cálculo de progreso
- **WHEN** un log cambia después de verificar su check y antes de completar la evaluación de otros pasos
- **THEN** una revalidación final del conjunto bloquea el progreso; los consumidores deben recalcular su vigencia al aplicar un gate y no tratar el resultado como autorización durable

#### Scenario: Política obligatoria separada del catálogo
- **WHEN** el host suministra una política revisada con checks obligatorios y un catálogo de productores permitidos
- **THEN** el runtime vincula la política a la identidad y digest del plan y rechaza checks omitidos, tipos debilitados o productores incompatibles antes de ejecutar; los productores adicionales del catálogo permanecen opcionales

#### Scenario: Identidad no canónica
- **WHEN** plan, pasos, referencias, checks o productores contienen identificadores con espacios periféricos
- **THEN** los contratos los rechazan sin recortarlos silenciosamente; conservan espacios internos e identidades Unicode válidas

#### Scenario: Log ampliado al sanitizar
- **WHEN** la sanitización aumenta un log por encima del límite de 4 MiB
- **THEN** rechaza la emisión antes de persistirlo, sin truncarlo ni reutilizar un aprobado anterior del check

#### Scenario: Reporte ausente u obsoleto
- **WHEN** falta el reporte de un check obligatorio o pertenece a otro snapshot
- **THEN** registra skipped o unverified según corresponda y mantiene el gate incumplido

#### Scenario: Log fuera del workspace en Windows
- **WHEN** una referencia de log con drive letter o symlink resuelve fuera del alcance permitido
- **THEN** la rechaza antes de leer, usando resolución y contención de F06 también en macOS/Linux

