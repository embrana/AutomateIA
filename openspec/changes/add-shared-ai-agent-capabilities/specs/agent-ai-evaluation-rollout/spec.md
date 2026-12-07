## ADDED Requirements

### Requirement: AIC-F14 Evaluación reproducible
El sistema SHALL comparar baseline y candidato con fixtures saneadas, versiones de prompt/schema/modelo, rúbrica humana y checks deterministas. AIC-00 SHALL preparar corpus, baseline y protocolo; la evaluación real de Planning SHALL ocurrir en AIC-02a cuando exista candidato.

#### Scenario: Preparación sin candidato
- **WHEN** se completa AIC-00
- **THEN** existen 12 fixtures funcionales propuestas (8 calibración y 4 reservadas), baseline y protocolo congelados; el harness puede usar mocks sin afirmar mejora de Planning

#### Scenario: Comparación controlada
- **WHEN** se evalúa Planning sobre la misma fixture y snapshot
- **THEN** conserva ambas salidas, checks, puntajes con anclas 0/1/2 y justificación, duración y errores sin cambiar tickets reales

#### Scenario: Variabilidad
- **WHEN** se evalúa el corpus funcional en AIC-02a
- **THEN** registra tres ejecuciones independientes por fixture sin exigir igualdad textual, ocultar fallos ni afirmar significancia estadística

#### Scenario: Ajuste después de ver el reservado
- **WHEN** se cambia el prompt o selección del candidato usando resultados del conjunto reservado
- **THEN** requiere un nuevo conjunto reservado antes de justificar promoción

#### Scenario: Robustez separada
- **WHEN** se prueban JSON inválido, timeout, cancelación, inyección o escapes de ruta
- **THEN** usa una suite técnica con backends falsos separada del corpus funcional y no compensa una violación con mayor puntaje de calidad

### Requirement: AIC-F15 Promoción y rollback
La ejecución efectiva assisted SHALL requerir una decisión revisada vinculada al agente, backend/modelo, prompt/schema, corpus y protocolo vigentes, invariantes aprobados y límites de calidad/latencia/política de costo fijados antes de observar candidatos. Preflight SHALL verificar ese registro antes de una invocación ejecutable o consumo de salida assisted; preparar un pedido manual sin ejecución ni salida efectiva no habilita continuación y puede devolver prepared antes de promoción. El rollback SHALL conservar evidencia y no deshacer ediciones automáticamente.

#### Scenario: Umbrales faltantes
- **WHEN** se intenta promover sin límites y política de costo documentados previamente
- **THEN** bloquea promoción y mantiene los modos previos

#### Scenario: Toggle sin evaluación
- **WHEN** se configura assisted sin decisión de promoción válida
- **THEN** rechaza antes de llamar, aunque el backend esté disponible

#### Scenario: Versión cambió
- **WHEN** cambia modelo, prompt, schema o política respecto de la decisión
- **THEN** invalida la habilitación hasta reevaluación y no reutiliza el permiso anterior silenciosamente

#### Scenario: Costo no disponible
- **WHEN** un backend no permite medir ni estimar costo y se exige un tope monetario
- **THEN** bloquea promoción; solo una política explícita que acepte costo no medible con límites de tiempo/invocaciones permite continuar, sin afirmar un límite monetario

#### Scenario: Regresión posterior
- **WHEN** se desactiva assisted para un agente
- **THEN** aplica la ruta legacy o baseline deterministic elegida explícitamente y conserva historial; volver a legacy no garantiza las mismas restricciones de errores que la ruta nueva

#### Scenario: Registro explícito por workspace
- **WHEN** el operador registra una decisión revisada con ID, workspace, revisor, motivo y vigencia
- **THEN** publica un registro inmutable independiente de aprobaciones de tickets, con referencias JSON acotadas por path, tamaño y SHA-256; no cambia modo ni activa Planning

#### Scenario: Identidad canónica sin circularidad
- **WHEN** compara una decisión con la configuración efectiva
- **THEN** usa fingerprints versionados con defaults y claves ordenadas de backend, endpoint, modelo, headers y política, junto con versiones de prompt y schemas de entrada/salida; excluye mode y promotion_id del hash de política y no persiste credenciales crudas

#### Scenario: Evidencia insuficiente o alterada
- **WHEN** falta evidencia, cambia un hash, la evaluación es mock, el protocolo es posterior o no existen tres ensayos por cada una de las doce fixtures
- **THEN** deniega registro/verificación; exige ocho fixtures de calibración y cuatro reservadas, revisión posterior a evaluación, invariantes y límites satisfechos, sin regresión por dimensión y mejora media conforme al protocolo

#### Scenario: Headers efectivos y huella de backend
- **WHEN** calcula identidad o prepara una llamada openai_compatible
- **THEN** utiliza la misma normalización de headers y precedencia: defaults, valores configurados y API key; rechaza nombres duplicados ignorando mayúsculas, no concatena Authorization ni Content-Type y omite valores crudos de credenciales del registro

#### Scenario: Cambio del algoritmo de huella
- **WHEN** se verifica una decisión con fingerprint_version 1 después de adoptar el algoritmo 2 de headers efectivos
- **THEN** la rechaza sin conceder permisos por migración automática; conserva sus archivos y exige evidencia/revisión compatible con el algoritmo vigente

#### Scenario: Checks contradictorios o de otro ensayo
- **WHEN** un reporte de checks contradice el resumen, carece del schema soportado o refiere otra identidad, evaluación, fixture, repetición, corpus, protocolo, fuente, baseline o candidato
- **THEN** rechaza tanto registro como verificación aun si los hashes son correctos; valida el reporte checks v1 y contrasta todos sus resultados de invariantes con el ensayo antes de autorizar

#### Scenario: Revocación durante la invocación
- **WHEN** una decisión cambia, vence o se revoca entre preflight y selección de salida
- **THEN** la revalidación previa a invocar y posterior a la llamada impide usar candidato o fallback; conserva evidencia y no deshace costo ya incurrido; todas las verificaciones comparten deadline y cancelación del servicio

#### Scenario: Promoción válida sin consumidores preparados
- **WHEN** se configura Planning assisted con una decisión persistente válida pero solo admite deterministic y shadow
- **THEN** rechaza mode_not_ready sin llamar al backend; registrar o verificar una promoción no equivale a habilitar consumidores

#### Scenario: Costo de evaluación dentro del límite
- **WHEN** una evaluación usa política monetary_cap
- **THEN** exige costos measured o estimated del modelo y moneda declarados, suma de los treinta y seis ensayos dentro del monto y conserva el preflight que bloquea invocaciones futuras cuyo gasto estricto no pueda garantizar

### Requirement: AIC-F16 Observabilidad sin secretos
El sistema SHALL registrar identidad, fuente seleccionada, versiones, duración, intentos, errores y procedencia del costo sin credenciales ni headers sensibles. La redacción SHALL cubrir valores de credenciales conocidas incluso en texto libre de criterios, manifests y pedidos manuales, además de claves sensibles etiquetadas. Costo SHALL distinguir measured, estimated o unavailable; una estimación SHALL identificar método, margen y tarifa/fecha.

#### Scenario: Proveedor sin usage
- **WHEN** la respuesta no reporta tokens ni hay estimador aprobado
- **THEN** informa usage desconocido y costo unavailable, nunca cero inferido

#### Scenario: Error contiene token
- **WHEN** un backend falla con credenciales en mensaje o payload
- **THEN** los artifacts y la salida del operador omiten o redactan esas credenciales

#### Scenario: Trazabilidad de promoción
- **WHEN** el servicio verifica una promoción para assisted API
- **THEN** metadata v2 puede registrar ID, huella de decisión y verified sin payloads sensibles; una verificación fallida no admite salida seleccionada y los registros históricos sin el campo siguen legibles

### Requirement: AIC-F17 Regresión y portabilidad
Cada entrega SHALL verificar los contratos y flujos timer/OPSX/approvals/archive afectados y paths/procesos en plataformas soportadas antes de declarar cierre. AIC-01 SHALL limitarse al piloto API; AIC-08 SHALL verificar runners command/direct_edit antes de habilitarlos en la ruta nueva.

#### Scenario: Validación documental aprobada
- **WHEN** las specs pasan pero una prueba de regresión falla
- **THEN** no declara completada la entrega

#### Scenario: Windows no verificado
- **WHEN** una entrega cambia rutas o procesos y no se ejecutó su verificación Windows
- **THEN** marca esa verificación pendiente y no afirma compatibilidad comprobada

#### Scenario: Piloto API sin migración CLI
- **WHEN** el servicio mínimo API y sus checks aplicables están listos
- **THEN** permite iniciar AIC-02a sin migrar los cuatro agentes ni habilitar command; mantiene sus rutas legacy

#### Scenario: Runner no comprobado
- **WHEN** AIC-08 no pudo verificar restricciones o cancelación de un runner
- **THEN** lo mantiene inelegible en la ruta nueva y registra la limitación sin presentarlo como soporte entregado


### Requirement: Platform evidence distinguishes explicitly inapplicable tests from unexpected skips
The verification collector SHALL reject failures, omissions, unexpected skips and incomplete test reports. Platform-specific cases that cannot apply SHALL be identified by an explicit file/test-name/reason manifest. Only the matching pending assertions SHALL be classified as not_applicable, with their identities and reasons retained in the evidence. A platform result SHALL NOT attest another platform.

#### Scenario: POSIX FIFO assertions are skipped on Windows
- **GIVEN** the explicit Windows manifest naming the three FIFO assertions and their reasons
- **WHEN** all applicable assertions pass and exactly those three assertions are pending
- **THEN** the collector accepts the platform test result and records all three cases as not_applicable
- **AND** totals distinguish passed and skipped assertions rather than claiming every test executed

#### Scenario: A different test is skipped or a declared case is missing
- **WHEN** an undeclared assertion is pending, an expected file/case is missing, or platform exceptions are duplicated or inconsistent
- **THEN** the collector rejects the evidence even if the test process exits successfully
