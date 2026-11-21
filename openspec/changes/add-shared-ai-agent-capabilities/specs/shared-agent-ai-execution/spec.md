## ADDED Requirements

### Requirement: AIC-F01 Configuración por agente
El sistema SHALL resolver modo por agente separado del transporte mediante AgentBackendRegistry; la ausencia de configuración nueva SHALL conservar la ruta legacy completa, incluidas sus invocaciones y fallbacks existentes. deterministic SHALL significar baseline local sin llamada al modelo, no un alias de legacy.

#### Scenario: Compatibilidad sin configuración
- **WHEN** no se define agents.execution para un agente
- **THEN** conserva su comportamiento legacy; los seis agentes deterministas no activan llamadas nuevas y los cuatro conectados conservan su resolución de backend

#### Scenario: Configuración inválida
- **WHEN** se selecciona un backend inexistente o un modo no permitido por rol o transporte
- **THEN** devuelve rejected sin salida efectiva, antes de invocar o modificar el workspace

#### Scenario: Modo determinista explícito
- **WHEN** un agente conectado usa la nueva ruta deterministic
- **THEN** ejecuta su baseline local registrado, informa not_invoked y no llama al modelo ni etiqueta una respuesta legacy de IA como determinista

### Requirement: AIC-F02 Contratos y evidencia
El sistema SHALL validar schemas versionados, ids de criterios y evidence_refs existentes contra el snapshot; SHALL distinguirlos de proposed_targets con operación create/modify/delete y justificación.

#### Scenario: Referencia inventada
- **WHEN** una respuesta JSON referencia un archivo inexistente como evidencia confirmada
- **THEN** registra invalid_output, no conserva ese payload como candidato validado y aplica la política de error

#### Scenario: Versión incompatible
- **WHEN** la salida no cumple el schema esperado
- **THEN** registra versión y diagnóstico y no la acepta como resultado válido

#### Scenario: Archivo nuevo legítimo
- **WHEN** el plan propone create de un archivo inexistente en un destino autorizado
- **THEN** valida el ancestro existente, contención y symlinks con las APIs de Node en Windows, macOS y Linux; acepta el destino sin confundirlo con una fuente de evidencia

#### Scenario: Destino cambió
- **WHEN** aparece un archivo en un destino create después de validar el plan
- **THEN** revalida antes de escribir y bloquea o genera diff revisable sin sobrescribirlo implícitamente

Las nuevas emisiones y persistencia SHALL exigir resultado v2; v1 SHALL reservarse a lectura histórica explícita. La identidad SHALL contrastarse contra el envelope activo, junto al modo permitido por el consumidor.

#### Scenario: Resultado de otra ejecución
- **WHEN** un resultado es consistente internamente pero pertenece a otro run, ticket, sesión, ciclo, cambio o workspace
- **THEN** el orquestador lo rechaza antes de persistir plan o diagnósticos y conserva bloqueada la disponibilidad del plan

#### Scenario: Resultado histórico presentado como nuevo
- **WHEN** un consumidor nuevo recibe un resultado v1
- **THEN** lo rechaza; solo el lector histórico explícito permite v1 sin inventar identidad ni modo

### Requirement: AIC-F03 Aislamiento de comparación
El sistema SHALL mantener un baseline local válido como salida efectiva en shadow y almacenar el candidato validado por separado; la rama candidata SHALL NOT cambiar código, artifacts canónicos, aprobaciones o sistemas externos. Los efectos autorizados del baseline SHALL aplicarse una sola vez. Implementation SHALL rechazar shadow en esta iniciativa.

#### Scenario: Comparación sin efectos de la IA
- **WHEN** Planning se ejecuta en shadow con un backend elegible
- **THEN** conserva el plan baseline y persiste la comparación como diagnóstico, sin entregar el candidato al implementador

#### Scenario: Runner con edición directa
- **WHEN** se solicita shadow con un runner que no garantiza aislamiento read-only
- **THEN** se rechaza antes de iniciarlo; una instrucción en el prompt no acredita aislamiento

#### Scenario: Baseline de Spec
- **WHEN** Spec ejecuta shadow con baseline válido
- **THEN** calcula ambas propuestas antes de persistir y escribe únicamente artifacts del baseline mediante el runtime

#### Scenario: Candidato ausente en shadow
- **WHEN** la invocación falla dentro del plazo recuperable o manual devuelve prepared
- **THEN** conserva el baseline y el outcome real, registra la ausencia de candidato y no lo cuenta como evaluación exitosa; manual conserva un pedido sanitizado exportable con prompt, contexto, schema y versiones, separado del log y sin importación automática

### Requirement: AIC-F04 Fallos y manual explícitos
El sistema SHALL distinguir not_invoked, executed_valid, prepared, unavailable, timed_out, invalid_output, failed, budget_exceeded, rejected y cancelled. selected_source SHALL ser deterministic, ai, deterministic_fallback o null; candidate_output y effective_output SHALL ser nullables. Fallback SHALL exigir política explícita, baseline válido, elegibilidad del rol según design D3 y autorización de promoción vigente en assisted; los críticos e Implementation SHALL NOT usarlo tras error en assisted.

#### Scenario: Backend no disponible
- **WHEN** assisted falla sin fallback elegible
- **THEN** conserva el diagnóstico y salida efectiva null, devuelve ESCALATED con REQUEST_HUMAN_APPROVAL y no persiste null como reporte de dominio válido

#### Scenario: Fallback habilitado
- **WHEN** Planning assisted falla, conserva plazo suficiente, autorización de promoción vigente y baseline revalidado con deterministic_fallback configurado
- **THEN** selecciona el baseline como deterministic_fallback, conserva el outcome de fallo y sigue sujeto a gates

#### Scenario: Backend ausente sin autorización verificable
- **WHEN** se configura assisted con deterministic_fallback pero no existe backend para verificar la identidad de promoción
- **THEN** rechaza con salida efectiva null antes de calcular el baseline; una referencia de decisión no basta para autorizar la continuación

#### Scenario: Error de preparación manual
- **WHEN** el transporte manual falla en assisted sin autorización verificable
- **THEN** no selecciona baseline ni candidato aunque haya fallback configurado; la excepción de promoción solo permite prepared sin salida efectiva

#### Scenario: Modo manual
- **WHEN** un transporte manual prepara un pedido en assisted
- **THEN** registra prepared y salida efectiva null, requiere intervención y no simula ejecución ni reanudación automática; el operador puede relanzar tras resolver la configuración

#### Scenario: Cancelación
- **WHEN** se cancela una ejecución nueva
- **THEN** registra cancelled con salida efectiva null, SKIPPED y STOP, sin fallback; reconcilia posibles efectos y deja registro terminal del run

#### Scenario: Baseline inválido
- **WHEN** el baseline requerido no supera validación
- **THEN** registra failed, escala sin salida efectiva y no invoca ni continúa con un baseline inválido

Un reporte ESCALATED SHALL exigir REQUEST_HUMAN_APPROVAL aun si conserva salida de dominio. Un fallo de precondición SHALL NOT seleccionar salida efectiva.

#### Scenario: Preflight fallido con salida
- **WHEN** una precondición de dominio falla
- **THEN** failed en preflight exige salida null; no se confunde con not_invoked o unavailable que permiten selección local validada

#### Scenario: Escalación con reporte
- **WHEN** el adaptador conserva un reporte y devuelve ESCALATED
- **THEN** exige REQUEST_HUMAN_APPROVAL y rechaza una acción de continuación automática

### Requirement: AIC-F05 Presupuestos y autoridad
El sistema SHALL comprobar permisos, capacidades, timeout, número de intentos y política de costo antes de invocar; SHALL aplicar schema, evidencia y gates antes de consumir salida o ejecutar acciones. El límite configurable de contexto SHALL aplicarse a la preparación y a los prompts finales incluidos fuentes/schema; su exceso SHALL producir rejected/context_limit_exceeded sin invocar. Un modelo SHALL NOT ampliar permisos, aprobar su propio cambio ni anular gates.

#### Scenario: Riesgo subestimado
- **WHEN** un plan de IA declara bajo riesgo pero una política detecta riesgo alto
- **THEN** prevalece la política y se requiere el checkpoint correspondiente

#### Scenario: Timeout con efectos inciertos
- **WHEN** un runner de implementación expira y puede haber editado archivos
- **THEN** reconcilia el workspace o escala sin reintentar automáticamente acciones de resultado desconocido

#### Scenario: Edición no autorizada
- **WHEN** se intenta invocar un runner direct_edit sin controles verificables para los permisos requeridos
- **THEN** preflight rechaza antes de iniciar el proceso; inspeccionar el diff posteriormente no sustituye este control

#### Scenario: Presupuesto agotado antes de invocar
- **WHEN** preflight detecta presupuesto agotado
- **THEN** registra budget_exceeded con salida efectiva null y escala sin invocar ni continuar por fallback; un permiso inválido se distingue como rejected

El servicio SHALL aplicar un plazo absoluto a sus operaciones asíncronas, incluida la recuperación. Agotar el plazo o presupuesto SHALL impedir seleccionar un baseline tardío.

#### Scenario: Recuperación fuera de plazo
- **WHEN** una validación de baseline durante recuperación no termina antes del plazo absoluto o se cancela
- **THEN** el servicio termina sin salida efectiva y sin esperar indefinidamente esa validación; no selecciona baseline tardío

### Requirement: AIC-F06 Rutas y artifacts portables
El sistema SHALL resolver rutas con APIs de Node, verificar contención incluyendo symlinks y gestionar artifacts mediante un manifest explícito de nombres, sin borrados por patrones.

#### Scenario: Windows y espacios
- **WHEN** el workspace usa drive letter, separadores Windows y directorios con espacios
- **THEN** las referencias válidas se resuelven dentro del workspace y conservan identidad

#### Scenario: Escape del workspace
- **WHEN** una referencia o symlink resuelve fuera del alcance autorizado
- **THEN** se rechaza antes de leer o escribir

#### Scenario: Mantenimiento de artifacts
- **WHEN** se actualizan o eliminan artifacts generados por una ejecución
- **THEN** solo se afectan entradas expresamente registradas para esa ejecución
