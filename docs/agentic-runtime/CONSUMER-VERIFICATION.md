# Verificación explícita de consumidores y vigencia entre fases

Estado revisado al 2026-12-07: [ejecución de Validation/Delivery y evidencia vigente](CONSUMER-READONLY-EXECUTION.md). Las notas de entregas anteriores conservan sus conteos y pendientes históricos; la prioridad actual es el contrato de mutaciones de Implementation/Critic.


Entrega del 2026-12-03, AIC-02 / 3.5–3.6, con [auditoría CV-01/CV-02/CV-03 corregida](AIC-02-TASK-3.6-VERIFICATION-AUDIT.md). `AgentOrchestrator.verifyPlanningConsumer` conecta la preparación de entradas v2 y sus reportes sellados con checks autorizados del host. Cada llamada repite las verificaciones necesarias en una sesión nueva. Sigue siendo una API explícita; no ejecuta agentes, no habilita assisted ni modifica los gates de archive.

## API y responsabilidades

```ts
const result = await orchestrator.verifyPlanningConsumer({
  agent: 'validation_agent',
  selection,
  profile: reviewedProfile,
  tools: hostTools,
  previousRecordId, // opcional: trazabilidad histórica
  signal,           // opcional: cancelación entre operaciones
});
```

`selection` identifica ticket, change, Planning run, plan, revisión y hash como en [la selección coordinada](PLANNING-PROGRESS-ORCHESTRATION.md). El mapa de consumidor a fase es inmutable en runtime. La API obtiene el baseline v2 vigente; no acepta otro plan suministrado por el llamador. `profile` admite el objeto inline o `{ ref, sha256 }` para un [archivo del proyecto](PROJECT-VERIFICATION-PROFILES.md); su contenido sigue el [contrato de perfiles por fase](PHASE-VERIFICATION.md): cobertura exacta de todos los completion_checks, productores/herramientas compatibles e input_refs explícitos. El host conserva y revisa el perfil; no se instala una política universal ni se deducen checks desde títulos o ids P1/P2/P3.

| Consumidor | Fase seleccionada | Reportes requeridos por preparación | Responsabilidad del perfil del host |
| --- | --- | --- | --- |
| implementation_agent | implementation | Ninguno; feedback Critic/Validation opcional | Comprobar cambios y artefactos de implementación |
| critic_agent | critic | Implementation | Revisar contra fuentes y criterios declarados |
| validation_agent | validation | Implementation y Critic | Separar validación de specs y pruebas de producto |
| delivery_agent | delivery | Implementation, Critic y Validation | Comprobar evidencia y documentación de entrega |

Todo reporte reutilizado debe tener un run productor SUCCEEDED, recibo y copia por run compatibles según [el contrato de sellado](CONSUMER-REPORT-BINDINGS.md). El feedback opcional de otro Planning run/sesión se excluye con trazabilidad; sus bytes capturados siguen sujetos al control de consistencia. El sellado no autentica al modelo ni prueba una ejecución no observada.

## Orden de checks y política entre fases

La estrategia `dependency_closure_v1` selecciona los pasos con algún check asignado a la fase del consumidor y recorre sus dependencias transitivas primero. Ejecuta una sola vez todos los checks de esos pasos y de sus prerrequisitos, incluidos los checks compañeros que el perfil asigne a otra fase. Excluye ramas y pasos ajenos. La revisión de política incorpora perfil/fase, estrategia y orden de check IDs.

Cada llamada crea una VerificationSession nueva. Un previousRecordId nunca presta aprobados: los checks se repiten y generan nuevos run IDs. Si falla un prerrequisito, sus dependientes no quedan registrados como verificados aunque sus herramientas pasen. Las herramientas de checks posteriores pueden ejecutarse para recopilar resultados; el bloqueo se aplica al progreso, no como cortocircuito de callbacks por resultado failed. Un cambio de inputs o una cancelación sí rechaza la operación y evita iniciar más callbacks tras detectarse.

Esto difiere de `verifyPlanningPhase`, que conserva su contrato: ejecuta únicamente los checks asignados a la fase, sin repetir prerrequisitos. Ambas APIs crean sesiones nuevas y nunca fusionan aprobaciones históricas.

El host debe autorizar la repetición de sus herramientas. Si los checks de un mismo paso no pueden ejecutarse juntos en esta etapa, debe dividir el paso o revisar sus asignaciones antes de usar este perfil. Los callbacks deben comprobar resultados; no se agrega un intérprete de comandos del modelo ni se ejecuta el agente consumidor.

## Inputs, controles y cancelación

1. Se capturan selección, perfil, metadatos y métodos originales de las herramientas antes del primer await. Los métodos conservan su receptor; el estado interno del productor sigue siendo confiable y mutable del host.
2. La preparación valida el baseline, scope, sesión y reportes. Se conserva el snapshot conjunto y la ausencia del feedback opcional que todavía no existe.
3. Se captura un snapshot adicional del manifiesto completo para incluir las fuentes declaradas solo por el perfil en el guard inmediato y en el de retorno. El manifiesto de VerificationSession agrega todos los input_refs del perfil, archivos de control, reportes operativos y sus runs/recibos/copias. El límite efectivo es **4 MiB agregados**, incluso si la preparación independiente admitió los grupos por separado.
4. Se comprueba vigencia antes y después de cada callback, y antes y después de persistir historial. El guard inmediatamente anterior al callback es síncrono y no cede al event loop. Se revalidan también las ausencias opcionales capturadas.
5. Si cambian los archivos o aparece feedback antes ausente, se rechaza la operación. Puede quedar historial si el cambio ocurre después de escribirlo; nunca se convierte por eso en autorización vigente.

Los checks deben declarar todas las fuentes/configuraciones relevantes: no hay descubrimiento automático de cambios ajenos al manifiesto. El control observa el filesystem; no impide escrituras externas ni garantiza detectar una modificación que se restaure entre observaciones. La señal se comprueba entre operaciones y alrededor de callbacks, pero no interrumpe por sí sola una herramienta que no devuelve el control. El host configura timeout y cancelación de sus procesos.

## Resultado y frontera operativa

La respuesta incluye el resultado histórico de verifyPlanningProgress, planning_run_id, verification_run_ids y además `agent`, `phase`, `strategy`, `executed_check_ids`, `report_bindings`, `excluded_feedback` y `profile_binding` (referencia/hash/id del perfil por archivo, null para inline). En una llamada completada, executed_check_ids contiene los checks ejecutados en orden, independientemente de que hayan pasado o fallado.

El historial conserva policy_sha256; no persiste el perfil completo ni los campos adicionales de esta respuesta como un nuevo contrato de historial. El host debe conservar el perfil revisado para interpretar su identidad. Un resultado registrado como verificado describe la observación de esa sesión; su lectura posterior sigue siendo `recorded_unverified`. La API no devuelve una sesión viva para autorizar gates ni cambia plan_verification de los consumidores. Archive v2 y Planning assisted siguen bloqueados; runAgent/orchestrateUntil siguen con sus entradas v1.

## Validación y siguiente unidad

Entrega inicial, antes de la auditoría: 20 regresiones nuevas: cinco del compilador (orden, dependencias compartidas, checks compañeros y ramas excluidas) y quince integraciones (cuatro roles, repetición fresca, captura previa al await, alteraciones de reportes/run/recibo/copia, aparición de feedback justo antes del callback, cancelación y prerrequisitos fallidos). Las suites quedan en 36 pruebas de fases y 139 de coordinación.

Evidencia inicial conservada: **740 tests aprobados** (672 runtime/configuración, 31 archive/cierre y 37 del colector), build, lint de los cuatro módulos TypeScript modificados, harnesses mock, specs estrictas y mapas. macOS arm64 / Node 22.14.0; no acredita Windows/Linux ni Node 20. No se invocaron modelos ni Jira reales. El colector conserva task=AIC-01/2.7 por reutilizar el verificador común.

- [Implementación](../../src/core/runtime/planning/ConsumerVerification.ts).
- [Integraciones](../../test/core/runtime/planning-progress-coordinator.test.ts).
- [Reporte completo](evidence/aic-02-3.6/macos-2026-12-03-consumer-verification/verification.json).
- [Pruebas individuales](evidence/aic-02-3.6/macos-2026-12-03-consumer-verification/tests.json).
- [Huella de fuentes](evidence/aic-02-3.6/macos-2026-12-03-consumer-verification/source-inputs.json).

La carga de perfiles y la publicación están implementadas; [executePlanningConsumer](CONSUMER-READONLY-EXECUTION.md) conecta esta verificación con el ciclo de Validation/Delivery y revalida antes de invocar y publicar. Cada plan requiere asignaciones y manifiestos revisados por el host. Siguen pendientes el contrato de mutaciones y la ejecución de Implementation/Critic, la promoción de evidencia a decisiones operativas y la activación automática de consumidores v2. Tareas 3.5/3.6 parciales, backlog **10/41**.

## Cierre de auditoría

CV-01 amplió el guard al manifiesto completo, CV-02 acotó las lecturas de evidencia y rechazó FIFO sin bloqueo, y CV-03 hizo inmutable el mapa rol/fase. **744 tests aprobados**, cuatro regresiones nuevas; 141 de coordinación, 37 de fases y 59 de progreso. La política Windows declara tres excepciones FIFO exactas; no se acreditó otra plataforma. [Hallazgos, reproducción, límites y evidencia actual](AIC-02-TASK-3.6-VERIFICATION-AUDIT.md).

Entrega del 2026-12-04: [perfiles por archivo y hash](PROJECT-VERIFICATION-PROFILES.md), incluidos en el manifiesto y guard hasta el retorno. 773 pruebas completas aprobadas. Las asignaciones semánticas se revisan por plan; sigue la integración de ejecución/publicación opt-in.

Cierre PF-01/PF-02/PF-03 (2026-12-04): guard síncrono revalida ruta/descriptor y metadatos al terminar la lectura; captura de herramientas incluye claves propias no enumerables y excluye heredadas. Documentación distingue carga de perfil de lectura y verificación con escrituras. **783 tests aprobados** (715 runtime/configuración, 31 archive/cierre, 37 colector), diez nuevos; build, lint, mocks, specs y mapas en macOS/Node 22. [Correcciones y evidencia](AIC-02-TASK-3.6-PROFILE-AUDIT.md#cierre-de-pf-01pf-02pf-03). 3.5/3.6 parciales, backlog 10/41; assisted/archive v2 bloqueados.
