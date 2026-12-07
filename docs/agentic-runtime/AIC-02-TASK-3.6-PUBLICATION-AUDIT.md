# Auditoría de publicación de consumidores — 2026-12-04

Estado: **PUB-01/PUB-02 corregidos**. Hallazgos originales reproducidos localmente en macOS arm64 / Node 22.14.0. Alcance: publicación con staging, compatibilidad con los controles de archive, estructura de reportes, pruebas y documentación. Las secciones PUB-01/PUB-02 describen el estado anterior a la corrección. El cierre al final registra los cambios y su verificación.

## PUB-01 — Alta: una autorización previa de archive sobrevive a una validación v2 fallida

La nueva publicación reemplaza validation/validation-result.json, pero no invalida una decisión de archive ya permitida para el mismo Planning run. `ApprovalManager.evaluateArchiveGovernance` comprueba disponibilidad de Planning, identidad de su run y aprobaciones pendientes; después permite el cierre si change.archive_eligible o archive-decision.archive_allowed es true. No contrasta el reporte v2 recién publicado.

**Reproducción:** en un workspace de fixture con selección vigente y un productor Validation SUCCEEDED, se conserva una decisión de archive permitida para ese mismo Planning run. El output real de ValidationAgent declara validation_result=FAILED, archive_eligible=false y plan_verification.status=unverified. La publicación termina con published=true. Antes y después, evaluateArchiveGovernance devuelve governed=true y allowed=true. No se ejecutó un archive real ni se llamó a servicios externos.

**Consecuencia:** el control utilizado por el comando archive puede aceptar una decisión anterior pese al nuevo reporte fallido/no verificado. La afirmación general «archive v2 bloqueado» de la documentación de publicación y del README no queda garantizada si ya existía autorización. No es una habilitación nueva: es la falta de invalidación de autoridad anterior.

Referencias:

- [Delegación de publicación](../../src/core/runtime/planning/ConsumerReportPublication.ts), líneas 24–37.
- [Commit del reporte](../../src/core/runtime/planning/ConsumerReportStore.ts), líneas 147–156.
- [Decisión de cierre](../../src/core/runtime/approvals/ApprovalManager.ts), líneas 184–228.
- [Consumidor de la decisión](../../src/core/archive.ts), líneas 105–107.
- [Afirmación de bloqueo](CONSUMER-REPORT-PUBLICATION.md), sección «Confianza y próxima unidad».

**Corrección requerida:** impedir que una publicación v2 pendiente de verificación herede autoridad de cierre. Definir una invalidación/barrera que el control de archive consulte de forma conservadora, o rechazar la publicación en estados incompatibles antes de reemplazar el reporte. Cubrir ambas fuentes de autorización (estado del change y archive-decision), aprobaciones pendientes/aprobadas, cambios de productor y fallos alrededor del commit. No basta con escribir archive_eligible=false dentro del reporte.

**Brecha de pruebas:** la integración actual comprueba los campos archive_eligible/archive_allowed del output, pero no evalúa el control real partiendo de una autorización anterior.

## PUB-02 — Media: se publica y sella un reporte estructuralmente incompleto

`ConsumerReportPublicationRequest.output` es unknown y se convierte mediante un cast. Las comprobaciones de publicación validan plan/procedencia, pero no los campos obligatorios del reporte por rol. La preparación del consumidor siguiente vuelve a verificar metadata y vínculos, sin validar el payload del rol.

**Reproducción:** se obtiene un resultado real de ImplementationAgent y se conserva solo plan_verification y report_provenance, con el registro de productor SUCCEEDED correcto. publishConsumerReport devuelve published=true y reemplaza el reporte anterior. preparePlanningConsumerInput para Critic acepta el nuevo reporte y sus vínculos. CriticAgent.run falla con TypeError al acceder a changes_applied.map.

**Consecuencia:** la API puede reemplazar un reporte utilizable por uno que rompe la fase siguiente, aunque su sello y hashes sean válidos. Distinguir metadata de evidencia de dominio es correcto, pero no sustituye la validación estructural necesaria para consumir el archivo.

Referencias:

- [Entrada y cast](../../src/core/runtime/planning/ConsumerReportPublication.ts), líneas 8–26.
- [Validación limitada a metadata](../../src/core/runtime/planning/ConsumerPlan.ts), función assertConsumerReportPlan.
- [Preparación de reportes](../../src/core/runtime/planning/PlanningConsumerInput.ts), función report.
- [Acceso a campos obligatorios](../../src/agents/critic/CriticAgent.ts), línea 170.

**Corrección requerida:** validar esquemas de output por rol antes de crear el sello o reemplazar el destino. Aplicar el mismo contrato al leer reportes persistidos; rechazar errores de esquema con un resultado explícito y conservar el reporte operativo anterior. Probar ausencia/tipos inválidos de campos de los cuatro consumidores y el paso al siguiente consumidor. Esto valida estructura y consistencia, no certifica que los claims sean verdaderos.

## Evidencia y límites

- [Generador de las reproducciones](evidence/aic-02-3.6/macos-2026-12-04-publication-audit/reproduce.py.txt).
- [Resultado de la corrida](evidence/aic-02-3.6/macos-2026-12-04-publication-audit/reproduction.txt).
- [Referencia de 813 pruebas anterior a esta auditoría](evidence/aic-02-3.6/macos-2026-12-04-publication/verification.json).

Se ejecutaron dos reproducciones que afirman el comportamiento defectuoso observado: ambas pasaron. Otras 165 pruebas del archivo copiado quedaron fuera por el filtro de nombres, no por omisiones de la suite completa. No se volvió a ejecutar el colector ni se presenta esta corrida como 815 regresiones aprobadas. El archivo temporal de tests fue retirado; se conserva el generador y el log como evidencia. La auditoría inicial conservó el fingerprint de las 371 fuentes del cierre de 813 pruebas. La corrección posterior tiene su propio manifiesto, enlazado abajo.

Reproducción histórica contra las fuentes anteriores a la corrección; no ejecutar como regresión de éxito del estado actual:

```bash
python3 docs/agentic-runtime/evidence/aic-02-3.6/macos-2026-12-04-publication-audit/reproduce.py.txt
pnpm exec vitest run test/core/runtime/publication-audit.tmp.test.ts -t 'AUDIT PUB-' --reporter=verbose
rm test/core/runtime/publication-audit.tmp.test.ts
```

El generador copia las fixtures de coordinación e inserta dos casos; no es parte de la suite permanente. Al corregir los fallos hay que convertirlos en regresiones que exijan rechazo/bloqueo, no mantener aserciones que esperen el defecto.

Los límites ya documentados —sin bloqueo multiproceso, posible recibo huérfano, cleanup_pending y ciclo de ejecución todavía pendiente— no se cuentan como fallos nuevos. No se ejecutaron modelos, Jira ni operaciones de archivo reales. Prioridad: PUB-01 antes de integrar más ejecución opt-in; luego PUB-02 antes de habilitar nuevos productores.

## Cierre de PUB-01/PUB-02

Corrección del 2026-12-04:

- **PUB-01:** ConsumerArchiveBarrier establece planning/consumer-v2-archive-block antes de publicar el recibo, tanto en publish como seal. ApprovalManager bloquea la autoridad de decisiones, elegibilidad y aprobaciones anteriores; comprueba la barrera sin esperas antes de devolver permiso. Los reportes v2 anteriores al marcador se detectan mediante lectura acotada; errores de inspección bloquean. La barrera permanece aunque se sobrescriba el output con v1, se reinicie, se replantee o falle un paso posterior. No se implementa una operación para retirarla.
- **PUB-02:** ConsumerReportSchema valida los campos obligatorios y anidados de los cuatro roles. Se aplica antes de publicar/sellar, al leer copias persistidas y en las entradas v2 que se consumen. Los errores de estructura rechazan antes de reemplazar el reporte; sus campos de extensión se conservan. Un hash correcto no vuelve válido un payload incompleto.

Se agregan **21 regresiones permanentes**: cinco del almacén (barrera y fallos, rechazo previo a crear sello, estructura inválida con hashes concordantes) y 16 de coordinación (cuatro roles, ambas fuentes de permiso previo, replan, aprobaciones pendientes/aprobadas, barrera tardía, reportes anteriores al marcador, errores de lectura, estructura faltante/tipos inválidos y Critic utilizable tras el rechazo). Ahora hay 63 pruebas del almacén y 181 de coordinación. Las reproducciones históricas que afirman los defectos no se incorporaron como pruebas aprobadas del comportamiento correcto.

**834 pruebas aprobadas**, sin fallos ni omisiones: 766 runtime/configuración, 31 archive/cierre y 37 del colector. Build, lint de los seis módulos modificados, mocks, specs y mapas aprobados en macOS arm64 / Node 22.14.0. Linux/Windows y Node 20 pendientes. No se eliminaron ni omitieron tests; la configuración Windows conserva sus tres excepciones POSIX existentes.

- [Reporte completo](evidence/aic-02-3.6/macos-2026-12-04-publication-corrected/verification.json).
- [Resultados individuales](evidence/aic-02-3.6/macos-2026-12-04-publication-corrected/tests.json).
- [Fuentes verificadas](evidence/aic-02-3.6/macos-2026-12-04-publication-corrected/source-inputs.json).
- [Lint](evidence/aic-02-3.6/macos-2026-12-04-publication-corrected/lint.txt).

El bloqueo es por change y conservador: un fallo posterior a establecerlo conserva el reporte anterior pero no restaura autoridad de cierre. Los registros históricos pueden seguir mostrando flags previos; la decisión efectiva de gobernanza aplica la barrera. No se afirma autenticación del escritor, transacción multiproceso ni permiso durable entre consultar y ejecutar archive. La liberación del bloqueo exige una futura integración explícita de evidencia viva/cierre. No cambia el backlog 10/41 ni se activa assisted.
