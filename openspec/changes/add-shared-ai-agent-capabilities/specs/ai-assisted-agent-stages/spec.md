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

#### Scenario: Verificación coordinada de una selección explícita de Planning
- **WHEN** el host solicita verificar progreso con ticket/change/run de Planning, plan/revisión/digest, política y productores autorizados
- **THEN** el orquestador exige que la selección corresponda al baseline determinista v2 del run vigente y completado, comprueba sus fuentes y plan canónico, ejecuta los checks seleccionados con una sesión nueva y guarda historial vinculado a planning_run_id; nunca adopta el candidato shadow ni modifica gates por el historial

#### Scenario: Selección reemplazada durante la verificación
- **WHEN** cambia el run vigente, la sesión activa de ticket/change o un archivo de control durante los checks
- **THEN** la verificación se detiene y no acredita una aprobación para el nuevo contexto; evidencia ya emitida permanece histórica y cualquier registro publicado antes de detectar el cambio sigue sin autoridad para gates

#### Scenario: Perfil revisado de verificación por fase
- **WHEN** el host solicita verificar una fase mediante un perfil ligado al plan, revisión y digest seleccionados
- **THEN** el sistema exige cobertura exacta de todos los completion_checks, asignaciones explícitas de fase/paso/check, herramientas compatibles con las identidades declaradas y un manifiesto no vacío por binding; ejecuta únicamente los checks de la fase solicitada después de revalidar el run y baseline vigentes

#### Scenario: Evidencia independiente entre fases
- **WHEN** el host verifica otra fase y referencia un registro histórico anterior
- **THEN** crea una sesión nueva, vincula fase y perfil a la identidad de política, conserva trazabilidad histórica y no reutiliza aprobados de la fase anterior; los checks sin evidencia viva y sus dependientes no se consideran verified

#### Scenario: Validación documental separada de tests
- **WHEN** un perfil asigna un completion_check de tipo test a una herramienta de validación documental
- **THEN** el sistema rechaza la configuración antes de ejecutar herramientas; ValidationRunner no sustituye la ejecución de pruebas del producto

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

#### Scenario: Verification log reads remain bounded and reject special files
- **WHEN** a verification log is oversized, grows during reading or is replaced by a FIFO before or during evidence validation
- **THEN** asynchronous and final synchronous validation use bounded regular-file reads, check the opened descriptor and reject changed evidence
- **AND** POSIX reads do not wait for a FIFO writer and do not confer verified progress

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


### Requirement: Transitional consumers preserve explicit v2 identity without inferring completion
Implementation, Critic, Validation and Delivery SHALL accept an explicit optional execution_plan_v2 alongside the legacy execution_plan. They SHALL validate the v2 graph and require matching objective, risk, rollback and ordered step identities/titles/owners. Before invoking tools or backends they SHALL reject upstream reports whose version, plan identity, revision or semantic hash does not match. Transitional report metadata SHALL declare only unverified and SHALL NOT constitute live verification evidence or a promotion decision. The default orchestrator route SHALL retain its v1 baseline until operational selection and evidence integration are implemented.

#### Scenario: Checked tasks and model claims do not verify a v2 plan
- **GIVEN** a structurally valid v2 plan of 1, 3 or 8 steps, checked tasks and observed source/test file changes
- **WHEN** the backend claims completion and the four consumers process the same explicit plan
- **THEN** Implementation reports no verified completed steps and preserves all step IDs as remaining
- **AND** Critic approval does not establish completion and absence of newly added tests is not treated as failed v2 test coverage
- **AND** Validation fails the missing live-verification check without requesting an implementation retry for that missing integration
- **AND** Delivery blocks archive even if an upstream report claims PASSED, and describes file changes as observations

#### Scenario: Stale or mixed reports fail before side effects
- **GIVEN** a v2 input and an upstream report with missing metadata, another revision, changed semantic identity or a fabricated verified status
- **WHEN** a consumer validates its inputs
- **THEN** it rejects the report before backend or validation execution
- **AND** legacy consumers reject reports carrying v2 metadata

#### Scenario: Legacy callers retain their existing behavior
- **GIVEN** execution_plan v1 without execution_plan_v2 and legacy upstream reports
- **WHEN** the consumer chain runs
- **THEN** the existing heuristic progress and closure policy remain in force without adding v2 metadata
- **AND** that behavior is not evidence that v2 completion checks were verified

#### Scenario: Caller mutation cannot replace validated consumer inputs during a run
- **GIVEN** legacy or dual-plan inputs containing reports and normalized decision context
- **WHEN** a consumer starts processing and the caller mutates those objects during asynchronous workspace, backend or validation work
- **THEN** the consumer uses an owned snapshot captured before identity validation and the first await
- **AND** prompts, findings, classifications and next actions use that same snapshot, including nested feedback and scope data
- **AND** a report already inconsistent when captured is rejected before backend or validation execution

#### Scenario: Dual-plan prompts retain operational hints
- **GIVEN** a v1 plan containing a test strategy and affected files alongside a compatible v2 plan
- **WHEN** Implementation or Critic constructs a backend prompt
- **THEN** it includes the complete v2 plan and an explicit section containing the legacy test strategy and affected files
- **AND** those hints do not establish completion evidence or change the v2 archive block
- **AND** legacy-only callers retain their existing prompt structure

### Requirement: Orchestrator prepares explicit consumer inputs from the current deterministic baseline
The host SHALL be able to call preparePlanningConsumerInput for Implementation, Critic, Validation or Delivery with an explicit Planning selection. Preparation SHALL share the current-baseline checks used by Planning progress verification: workspace/session scope, completed run, deterministic selected source in deterministic/shadow mode, plan identity/revision/hash, reviewed Root Spec, criteria/task identities and compatibility with the canonical legacy plan. It SHALL return captured dual inputs and the selected identity without invoking agents, models, Jira, checks, runtime writes or archive decisions.

#### Scenario: Prepare a consumer chain from local artifacts
- **GIVEN** a current successful Planning baseline and reports with matching v2 plan metadata and consumer scope/provenance
- **WHEN** the host prepares each consumer's input
- **THEN** Implementation receives optional prior Critic/Validation feedback; Critic requires Implementation; Validation requires Implementation and Critic; Delivery requires all three
- **AND** required missing reports and incompatible report metadata are rejected; optional absent feedback remains absent
- **AND** the returned input retains the legacy operational hints and complete v2 plan
- **AND** ordinary runAgent and orchestrateUntil still use their existing v1 route

#### Scenario: Refuse an outdated or inconsistent preparation
- **GIVEN** a replaced Planning run, altered reviewed inputs, a candidate digest, incompatible report identity, cancellation or detected changes during the reads
- **WHEN** the host prepares consumer input
- **THEN** preparation fails without executing agents or granting archive eligibility
- **AND** the request's agent and selection are captured before asynchronous work and the local workspace session is used even when cwd points elsewhere

#### Scenario: Prepared inputs do not authorize later execution
- **GIVEN** inputs prepared successfully at a point in time
- **WHEN** the baseline or workspace changes after preparation
- **THEN** the returned value does not prove continued validity and SHALL NOT be treated as a live verification receipt or durable execution authorization
- **AND** report plan metadata does not establish report run provenance; attesting report artifacts against persisted producer runs and integrating live evidence remain required before automatic operational adoption

#### Scenario: Final preparation checks include late report and session changes
- **GIVEN** captured baseline, local session and report inputs with optional report absences
- **WHEN** a report changes, optional feedback appears, or the baseline/session changes during the last asynchronous revalidation
- **THEN** a bounded final check of all captured snapshots and absences rejects the changed preparation without yielding between that check and returning the result
- **AND** final reads enforce workspace containment, regular files, captured sizes and hashes, with no unbounded allocation or blocking FIFO open
- **AND** this check does not claim a filesystem lock or durable validity against external changes after it completes

#### Scenario: Cancellation during the last reads rejects preparation
- **GIVEN** a preparation or shared baseline selection in progress
- **WHEN** its signal is aborted during the final asynchronous reads
- **THEN** it rejects with planning_progress_cancelled instead of returning a prepared input or starting verification producers
- **AND** preparation checks cancellation again in its final non-yielding check

### Requirement: Scoped consumer reports preserve execution identity without granting verification
Prepared v2 inputs SHALL include consumer_scope identifying the physical workspace, ticket, change, session and selected Planning run. Consumers SHALL validate that scope against host context and emit report_provenance with producer role/run/cycle and matching plan identity. This metadata SHALL NOT establish authenticated execution, live verification or archive eligibility. Direct callers without scope SHALL retain their existing behavior but SHALL reject scoped reports rather than silently discard provenance.

#### Scenario: Required report belongs to a previous Planning run
- **GIVEN** a new Planning run with the same semantic plan hash and a required report from the previous run
- **WHEN** the host prepares consumer inputs
- **THEN** it rejects the report due to the Planning run mismatch
- **AND** consumers reject required reports from another execution cycle before invoking backends or validation

#### Scenario: Optional old feedback is excluded with an explanation
- **GIVEN** well-formed optional Critic or Validation feedback from the same workspace, ticket and change but another Planning run or session
- **WHEN** Implementation input is prepared
- **THEN** feedback is omitted from the input and excluded_feedback records its reference, producer run and reason
- **AND** the artifact remains unchanged and participates in final read consistency checks
- **AND** incompatible workspace, ticket, change, producer role or internally inconsistent plan metadata causes rejection rather than exclusion

#### Scenario: Scoped execution validates the host context
- **GIVEN** a scoped input and an envelope or host context with another workspace, ticket, change, session or agent
- **WHEN** a consumer starts
- **THEN** it rejects before asynchronous agent work
- **AND** a valid invocation emits metadata with the captured scope, producer run/cycle and plan identity while remaining unverified

#### Scenario: Scope metadata is not a persisted execution attestation
- **GIVEN** a report containing consistent scope and producer metadata
- **WHEN** it is checked by the current consumer contract
- **THEN** that check does not prove the producer run exists, succeeded or published this artifact
- **AND** persisted-run/artifact checks and live verification remain prerequisites for automatic operational adoption

### Requirement: Context capture and asynchronous revalidation use bounded regular-file reads
The runtime SHALL validate the opened descriptor, file identity and workspace containment before reading context bytes. It SHALL limit reads to the remaining byte budget plus one detection byte, reject substitutions and changes observed during reading, and use nonblocking no-follow opening on POSIX. Planning preparation SHALL check cancellation around descriptor reads and keep its final non-yielding consistency guard. These checks SHALL NOT claim a filesystem lock or interrupt every operating-system I/O operation.

#### Scenario: A regular report is replaced with a FIFO before revalidation opens it
- **GIVEN** a valid captured report that is replaced after its file stat
- **WHEN** capture or asynchronous revalidation opens the path on POSIX
- **THEN** it rejects the non-regular descriptor without waiting for a FIFO writer
- **AND** it closes the descriptor on failure

#### Scenario: A source grows or changes while being read
- **GIVEN** a source that passed the initial type and size checks
- **WHEN** its content exceeds the byte budget or its identity, size or modification metadata changes during reading
- **THEN** capture or revalidation rejects the inconsistent source without an unbounded read
- **AND** cancellation observed around the reads aborts Planning preparation

### Requirement: Operational consumer inputs require persisted producer and immutable report bindings
The host SHALL be able to seal an already persisted successful consumer run and its operational v2 report. Sealing SHALL compare producer identity, session, cycle, ticket, output reference and completion timestamps, preserve exact report bytes in a per-run artifact, and publish a receipt binding both run and report hashes. It SHALL NOT execute an agent, change run status or establish live verification. Preparation SHALL verify seals for every report it reuses and include run, receipt and immutable artifact in its final consistency check.

#### Scenario: Seal a completed consumer run and reuse after restart
- **GIVEN** a scoped v2 report and a matching persisted SUCCEEDED producer run
- **WHEN** the host seals the report and later prepares inputs with a new orchestrator instance
- **THEN** preparation compares the operational report, immutable copy, receipt and producer record and returns their binding references
- **AND** plan verification remains unverified and archive stays blocked

#### Scenario: Matching metadata without persisted execution is insufficient
- **WHEN** a reused report has no producer run, no receipt, a non-successful producer or incompatible run identity
- **THEN** sealing or preparation rejects it without inferring execution from report metadata
- **AND** changes to the run or either report copy, including changes after initial binding validation, cause rejection

#### Scenario: Publication fails or repeats
- **WHEN** a seal already exists, publication races another call, a source changes, cancellation occurs or writing fails
- **THEN** sealing never overwrites a prior seal and never promotes the producer run to success
- **AND** a receipt is published only after validating its sources and complete stored bytes
- **AND** incomplete directories are not consumable and are not silently reused by a retry

#### Scenario: Old optional feedback is not reused as an input
- **GIVEN** structurally consistent optional feedback excluded because its Planning run or session is different
- **WHEN** Implementation input is prepared
- **THEN** the excluded artifact remains captured for read consistency but is not required to have a usable seal
- **AND** its exclusion trace is not an attestation of its producer or payload

### Requirement: Consumer verification replays prerequisites against sealed and current inputs
The host SHALL be able to verify a prepared consumer through a reviewed phase profile and authorized tools. The consumer role SHALL select its phase explicitly. Verification SHALL rerun every check of the phase's target steps and all their transitive prerequisite steps in dependency order, once per check, within a fresh VerificationSession. It SHALL preserve the existing phase-only API and SHALL NOT merge historical approvals or activate operational gates.

#### Scenario: A later phase depends on earlier checks
- **GIVEN** a reviewed complete profile whose validation steps depend on implementation checks
- **WHEN** Validation consumer verification runs
- **THEN** it executes prerequisite checks and all checks of the selected steps in one fresh session, including companion checks assigned to another phase
- **AND** a new invocation reruns those checks even when previousRecordId references an approved historical result
- **AND** unrelated steps are not selected and a failed prerequisite prevents its dependants from being recorded as verified

#### Scenario: A bound input changes before or during tool execution
- **GIVEN** prepared inputs with successful persisted producer bindings and captured optional report absences
- **WHEN** a report, producer record, receipt, immutable copy or captured control changes, or optional feedback appears
- **THEN** the coordinator rejects the changed verification using guards before and after tool calls and before and after history persistence
- **AND** guards immediately surrounding callbacks prevent starting further tools after a detected change or cancellation
- **AND** any history already written remains historical and unverified for current decisions

#### Scenario: Role mapping and host policy remain explicit
- **WHEN** the host requests implementation_agent, critic_agent, validation_agent or delivery_agent verification
- **THEN** it uses implementation, critic, validation or delivery respectively, validates complete profile coverage and captures configuration and tool methods before asynchronous preparation
- **AND** it includes baseline, local session, reports and their persisted bindings in the verification input manifest
- **AND** the result records phase, dependency_closure_v1 strategy, executed check IDs and report references without granting archive or Planning assisted

#### Scenario: Profile-only sources change at a verification boundary
- **GIVEN** a source declared by the reviewed profile that is not part of the consumer preparation snapshot
- **WHEN** it changes after asynchronous session revalidation but before a tool callback, or after history publication but before the consumer API returns
- **THEN** the immediate guard includes that source and rejects the operation
- **AND** a callback is not invoked on the changed source and any already published record remains historical only

#### Scenario: An imported role mapping cannot change the selected phase
- **WHEN** a caller attempts to mutate the exported consumer role-to-phase mapping at runtime
- **THEN** the immutable mapping preserves the phase associated with each consumer role

### Requirement: Project verification profiles can be selected by pinned file identity
The consumer verification API SHALL accept either an inline PhaseVerificationProfile v1 or a canonical workspace-relative profile reference with an expected SHA-256 supplied by the host. It SHALL capture the source descriptor and tool methods before asynchronous preparation. A file-backed profile SHALL be loaded with bounded regular-file reads, validated against the expected exact-byte digest and the existing profile schema, and bound to the selected current plan before any tool invocation. The digest SHALL identify configuration, not establish human approval or authorize commands by itself.

#### Scenario: A reviewed project profile is loaded for a consumer
- **GIVEN** a host-selected profile file and digest with complete compatible bindings for the current baseline
- **WHEN** any of the four consumer roles requests verification
- **THEN** the API resolves its fixed phase, validates the registered tools and executes the existing dependency replay strategy
- **AND** the response includes profile_binding with file reference, digest and profile ID; inline requests remain supported and return a null profile_binding
- **AND** the profile file joins the aggregate 4 MiB manifest and immediate/final guards without changing automatic v1 routing or granting archive

#### Scenario: A profile file is changed, missing or incompatible
- **WHEN** the profile cannot be read within the workspace, exceeds the limit, mismatches the pinned digest, has invalid schema, belongs to another plan or has no bindings for the selected phase
- **THEN** verification rejects before invoking tools rather than refreshing the expected digest or generating phase assignments
- **AND** edits during checks or after history publication reject the call; any already published history stays recorded_unverified

#### Scenario: Profile configuration does not act as executable code
- **WHEN** a JSON profile names a tool or declares input files
- **THEN** execution uses only the separately supplied host tool registry with matching producer, operation and kind
- **AND** the loader neither executes commands in JSON nor installs universal policies or infers assignments from P1/P2/P3

#### Scenario: Profile identity changes inside a synchronous guard read
- **WHEN** a pinned profile is replaced between lstat and open, rewritten during the read, or its directory link is retargeted before the guard finishes
- **THEN** the guard compares the opened descriptor with the initial and current path identity and rechecks type, size and timestamps after reading
- **AND** it rejects a stale profile even if the old descriptor yielded the originally pinned bytes; an already published record remains historical only

#### Scenario: A registered tool is an own non-enumerable property
- **GIVEN** compatible host tools stored under own string keys, including non-enumerable properties
- **WHEN** consumer verification captures the registry before asynchronous preparation
- **THEN** it retains those entries and the original method receiver for inline and file-backed profiles
- **AND** inherited registry entries remain unavailable and cannot satisfy profile bindings

### Requirement: Consumer report publication stages a seal before replacing the operational output
The host SHALL be able to publish an observed v2 consumer output under an explicit active Planning selection. It SHALL require an already persisted matching SUCCEEDED producer, validate plan/scope and required input report cycles, and prepare independent report copies plus a receipt before replacing the operational report. It SHALL revalidate the captured active selection, input bindings, producer, staged bytes and old destination or its absence immediately before committing, without an intervening asynchronous yield. This API SHALL NOT invoke agents, transition producer status, execute verification tools or grant gates.

#### Scenario: A completed producer publishes under the active plan
- **GIVEN** an output from one of the four consumers and its matching successful producer record
- **WHEN** the host publishes it under the current Planning selection
- **THEN** the store creates an exclusive per-run directory with an independent report copy and receipt binding the producer and report hashes
- **AND** it publishes the complete receipt before renaming the staged operational report into place
- **AND** the result identifies the published report as recorded_unverified without enabling archive or assisted

#### Scenario: Preparation, revalidation or commit fails
- **WHEN** staging fails, a captured input or destination changes, cancellation is observed before commit, the receipt cannot be linked or the final rename fails
- **THEN** the operation rejects without replacing the operational destination
- **AND** changes made by another writer are preserved rather than overwritten
- **AND** partial files or an orphan receipt can remain; an existing per-run directory is never silently overwritten or reused

#### Scenario: Concurrent producers captured the same destination
- **GIVEN** two in-process calls for distinct producers that captured the same old report
- **WHEN** one commits and the other reaches its final guard
- **THEN** the second rejects the changed destination rather than replacing the first result
- **AND** this optimistic check does not claim a multiprocess lock or a transaction spanning all files

#### Scenario: Cleanup fails after the operational replacement
- **WHEN** the rename has succeeded and removing the temporary receipt fails, including cancellation arriving during cleanup
- **THEN** the API returns published=true and cleanup_pending=true
- **AND** it does not misreport the committed output as unpublished or undo the replacement

#### Scenario: Publication does not prove execution or verification
- **WHEN** a report is published through this API
- **THEN** its receipt records the local relationship observed by the host, not authentication of the writer or proof of which bytes the producer originally consumed
- **AND** callers still need the separate verification API and future execution lifecycle integration; automatic v1 routing remains unchanged

#### Scenario: The new individual binding exceeds the read budget
- **GIVEN** a producer record and a new report that fit separate captures but exceed 4 MiB when combined with the receipt
- **WHEN** publication validates the staged binding
- **THEN** it rejects before publishing the receipt or replacing the operational report
- **AND** the staged binding uses the same aggregate budget as reading one producer, receipt and immutable report together


### Requirement: V2 consumer publication blocks previous archive authority
Sealing or publishing a v2 report SHALL establish a persistent change-wide archive barrier before publishing its receipt or committing its operational replacement. Archive governance SHALL consult this barrier before honoring prior runtime eligibility, delivery decisions or approvals, and SHALL check its absence synchronously immediately before returning permission. The barrier SHALL remain effective after a failed commit, legacy output replacement, process restart or replan. This increment SHALL NOT provide an automatic barrier-removal or archive-enablement path.

#### Scenario: A previous decision or change state allows archive
- **GIVEN** archive authority from an earlier decision, change eligibility or approved request
- **WHEN** the host publishes any v2 consumer report
- **THEN** archive governance rejects the previous authority and pending archive approvals cannot be approved
- **AND** historical approved records may remain stored but do not authorize closure

#### Scenario: Barrier creation or later publication fails
- **WHEN** the barrier cannot be established
- **THEN** no receipt is published and the operational destination is not replaced
- **WHEN** a failure occurs after the barrier is established
- **THEN** the barrier stays in place and the old operational report remains if the rename did not succeed

#### Scenario: Publication occurs during an archive permission lookup
- **WHEN** the barrier appears during awaited governance reads
- **THEN** the final synchronous check rejects it before returning allowed=true
- **AND** the check does not establish a multiprocess transaction or a durable authorization for a later filesystem action

#### Scenario: Existing v2 reports predate the barrier
- **WHEN** archive governance finds plan_verification or report_provenance in a current operational report
- **THEN** it blocks closure even if the barrier is absent
- **AND** invalid or unreadable reports fail closed under a bounded aggregate 4 MiB read budget
- **AND** valid legacy-only changes without a barrier retain their existing governance behavior

### Requirement: Consumer report structure is validated by role
The v2 publication and sealing APIs SHALL validate the required output fields and nested structures for Implementation, Critic, Validation and Delivery before creating a per-run seal or replacing a report. Persisted binding reads, prepared inputs that will be reused and direct v2 consumer inputs SHALL apply the same structural contract. Validation SHALL preserve serialized payload bytes and extension fields and SHALL NOT treat matching structure as proof that domain claims are true.

#### Scenario: Missing or incorrectly typed output fields
- **WHEN** a v2 output contains valid metadata but lacks required role fields or has incorrectly typed fields
- **THEN** publication rejects with consumer_report_invalid_schema before claiming a seal directory
- **AND** the old operational report remains usable by the next consumer

#### Scenario: A malformed historical report has matching hashes
- **WHEN** the stored run, receipt and report hashes agree but the report payload is structurally invalid
- **THEN** binding validation and reuse reject the report before invoking a downstream consumer
- **AND** metadata-only Implementation output cannot reach Critic and fail later on changes_applied.map


### Requirement: Explicit read-only consumer execution connects lifecycle, verification and publication
The host SHALL be able to execute Validation or Delivery under an explicitly selected current v2 Planning baseline, a reviewed inline or pinned-file phase profile, registered verification tools and copied host context. Implementation and Critic SHALL remain unsupported in this execution API until their mutation and permission contract is implemented. Automatic runAgent/orchestrateUntil routing SHALL remain unchanged.

#### Scenario: A read-only consumer completes under a current profile
- **WHEN** executePlanningConsumer accepts compatible context, cycle, selection and profile
- **THEN** it allocates a fresh exclusive producer run and persists RUNNING before invoking the fixed consumer
- **AND** it uses restricted permissions and copied inputs/context without Jira hydration, model invocation or automatic closeout actions
- **AND** after validating the returned envelope/output it replays the selected profile checks with prerequisites, records their history, persists SUCCEEDED and publishes through the existing guarded report store
- **AND** the producer record links the Planning run, file profile binding when present and verification history reference

#### Scenario: Context or execution capability is incompatible
- **WHEN** the role is unsupported, context differs from the active session, cycle differs from required upstream reports or the profile is invalid
- **THEN** preflight rejects before invoking the consumer or verification tools and before creating a producer run
- **AND** a profile referencing the previous operational output, including an existing inode alias, is rejected rather than checking that old output as the new result

#### Scenario: Validation sources change
- **WHEN** spec content, capability membership or an expected missing spec changes after capture
- **THEN** execution rejects at its next guard and does not publish the result
- **AND** Validation spec capture uses a 4 MiB aggregate budget and at most 256 capability-directory entries, in addition to the existing profile manifest budgets

#### Scenario: Agent output or publication fails
- **WHEN** the consumer throws, returns an unsuccessful or incompatible envelope/output, a guard fails or publication fails before commit
- **THEN** the run transitions to FAILED if persistence remains available and the old operational report is preserved
- **AND** failure to persist the terminal state is surfaced rather than reported as successful execution

#### Scenario: Cancellation or deadline expires during an uncooperative callback
- **WHEN** cancellation or the absolute request deadline occurs during agent execution or verification
- **THEN** the execution rejects with its producer reference once a run exists and does not select a late result or start subsequent tools
- **AND** the timeout defaults to 60 seconds and is explicitly configurable from 1 to 300000 milliseconds
- **AND** callbacks may finish in the background; the API does not claim process isolation or rollback of host callback effects

#### Scenario: Publication committed before cancellation during cleanup
- **WHEN** the operational rename has succeeded and cancellation or cleanup failure occurs afterwards
- **THEN** execution reports SUCCEEDED with published=true and the publication cleanup flag
- **AND** it does not rewrite the committed producer as FAILED due to post-commit cleanup

#### Scenario: Checks fail or Validation reports a domain failure
- **WHEN** the agent execution finishes successfully but domain validation or observed checks fail
- **THEN** the API may publish the read-only diagnostic report and records failed checks without claiming verified completion
- **AND** SUCCEEDED describes producer execution, all completion evidence remains recorded_unverified, and the persistent archive barrier remains effective

#### Scenario: Complete execution preflight rejects invalid history or combined inputs
- **WHEN** previousRecordId is malformed or absent from the selected change history, the complete input manifest exceeds 4 MiB, or any input including automatically captured specs aliases the previous output
- **THEN** execution rejects before creating RUNNING, invoking the consumer or executing verification tools
- **AND** the manifest budget includes declared sources, protected inputs and automatic Validation specs together

#### Scenario: Validation consumes captured bytes
- **WHEN** the explicit read-only execution invokes Validation
- **THEN** delta validation and task counts use the bounded captured spec and tasks content without reopening those sources in the agent
- **AND** empty captured specs do not fall back to filesystem reads, while legacy calls without captured sources preserve existing behavior
- **AND** guards continue checking source content and directory membership before and after execution

#### Scenario: An absent specs directory is replaced with a dangling link
- **WHEN** an expected absent specs directory appears as a dangling symbolic link after capture
- **THEN** the next guard rejects instead of treating failed realpath resolution as continued absence
