# AIC-02 / 3.5 — Progreso y evidencia por paso

Inicio: 2026-11-20. Preparación técnica independiente de la evaluación de un modelo real; no cierra AIC-01/2.7 ni habilita Planning assisted.

## Alcance de esta entrega

1. Definir VerificationReport v1 y PlanProgress v2 con identidad de plan, revisión, digest semántico, snapshot y paso.
2. Registrar resultados exclusivamente desde adaptadores permitidos por el host. Separar resultados de comandos de checks documentales; JSON de un modelo y hashes solos no acreditan ejecución.
3. Calcular pending/in_progress/verified/blocked usando todos los completion_checks y dependencias. Las propuestas de avance nunca pueden declarar verified.
4. Invalidar progreso ante cambio de plan/revisión/snapshot; conservar el registro anterior para auditoría. Mostrar progreso histórico v1 como legacy_unverified.
5. Probar ids arbitrarios, 1/3/8 pasos, dependencias, procedencia, errores, alteración de logs y revisiones. Ejecutar un comando local real en una fixture y adaptar ValidationRunner existente.
6. Actualizar documentación/backlog con límites y evidencia.

## Frontera de confianza

El host configura productores y su asociación a checks; el plan no elige comandos ni productores. El adaptador consume funciones de herramientas existentes: no incorpora un ejecutor universal ni ejecuta comandos provenientes del LLM. Una sesión de verificación mantiene recibos locales de las ejecuciones que observó, revalida snapshot y logs y vincula cada resultado al plan/paso/check. Un reporte serializado es evidencia de auditoría, no una credencial reutilizable automáticamente al reiniciar; sin recibo vivo queda unverified y requiere nueva ejecución. La importación durable desde otros productores es alcance posterior de AIC-06.

El snapshot usa un manifiesto explícito configurado por el host y hashes de sus archivos; no afirma capturar todo el repositorio ni archivos agregados fuera de ese manifiesto. En la integración futura, los checks deben declarar todos los inputs relevantes antes de usar estos resultados para gates.

## Criterios de cierre

El núcleo, los adaptadores mínimos y la persistencia/consulta CLI están implementados. 3.5 se conserva parcial hasta conectar emisión automática y lectura operativa del progreso con los consumidores de 3.6. El flujo actual sigue usando planes v1 y Planning deterministic/shadow. No se modifican gates de archive, decisiones de promoción ni configuración de agentes.

## Entrega verificada

Núcleo y adaptadores mínimos implementados el 2026-11-20. Se agregaron 32 regresiones; verificación completa: 430 tests, build, lint de los módulos nuevos, harnesses mock, specs y mapas aprobados. Recibos/logs se vinculan al plan y los intentos nuevos invalidan el aprobado anterior. El progreso se invalida conservadoramente en su totalidad ante cambios de identidad/snapshot. [Contratos, operación y evidencia](PLAN-PROGRESS-VERIFICATION.md).

Pendiente: persistencia/lectura operativa por los consumidores (3.5 restante), migración de los cinco consumidores (3.6), regresión integral 3.7 y gate 3.8. No se marca 3.5 completa por esta entrega aislada; 10/41 se conserva.

Corrección de auditoría 2026-11-20: A35-01–A35-04 cerrados con revalidación final de evidencia, VerificationPolicy v1 obligatoria, IDs canónicos y límite del log sanitizado. 26 regresiones adicionales; 456 tests aprobados. [Cierre](AIC-02-TASK-3.5-AUDIT.md). El alcance de integración pendiente y el estado 10/41 se conservan.

## Entrega de persistencia y consulta CLI — 2026-11-20

PlanProgressStore implementado con publicación inmutable, evaluación viva obligatoria, identidad de workspace/ticket/change/plan, previous_record_id y consultas históricas siempre unverified. Comandos `osj agent progress list/show` disponibles. 16 pruebas nuevas, 472 locales aprobadas; build, lint, harnesses, specs y mapas aprobados. [Operación y evidencia](PLAN-PROGRESS-VERIFICATION.md).

Pendiente para la siguiente iteración: orquestador como productor automático de registros, selección explícita de revisión activa y lectores en Implementation/Critic/Validation/Delivery. Mantener controles de procedencia al reiniciar; no convertir historial en autorización. 3.5 parcial, 3.6 pendiente y backlog 10/41.

Corrección posterior de persistencia (2026-11-20): A35-P01–A35-P03 cerrados con captura de parámetros antes de esperas, rechazo no bloqueante de FIFO y cleanup_pending separado del resultado de publicación. 14 regresiones nuevas; 486 tests locales aprobados. [Cierre y evidencia](AIC-02-TASK-3.5-PERSISTENCE-AUDIT.md). La siguiente entrega continúa siendo la integración automática; 3.5 parcial y 10/41.
