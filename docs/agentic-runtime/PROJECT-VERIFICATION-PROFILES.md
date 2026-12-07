# Perfiles de verificación del proyecto por archivo y hash

Entrega del 2026-12-04, AIC-02 / 3.5–3.6. La API `verifyPlanningConsumer` admite perfiles JSON del proyecto además del perfil en memoria. El host selecciona una ruta relativa y el hash de los bytes revisados; la carga verifica esa identidad antes de ejecutar herramientas y conserva el archivo en el manifiesto vigente.

## Uso

```ts
const result = await orchestrator.verifyPlanningConsumer({
  agent: 'validation_agent',
  selection,
  profile: {
    ref: 'verification/profiles/validation.json',
    sha256: reviewedProfileSha256,
  },
  tools: hostTools,
  signal,
});
```

El archivo contiene exactamente [PhaseVerificationProfile v1](PHASE-VERIFICATION.md), sin wrapper ni comandos embebidos. `reviewedProfileSha256` debe venir de la configuración elegida por el host. No se toma del propio archivo, no se recalcula para aceptar una versión inesperada ni se interpreta como prueba de aprobación humana. El formato anterior `profile: reviewedProfile` sigue admitido.

Para materializar un perfil que el host ya construyó y revisó para el plan seleccionado:

```ts
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

const ref = 'verification/profiles/validation.json';
const bytes = JSON.stringify(reviewedProfile, null, 2) + '\n';
await fs.mkdir(path.dirname(path.join(workspaceRoot, ref)), { recursive: true });
await fs.writeFile(path.join(workspaceRoot, ref), bytes, { flag: 'wx' });
const reviewedProfileSha256 = createHash('sha256').update(bytes).digest('hex');
```

Este ejemplo crea un archivo nuevo sin sobrescribirlo; el cargador del perfil solo lee. La API de verificación ejecuta las herramientas autorizadas y persiste sus logs/reportes y el historial de progreso. Guardar/versionar el perfil y registrar quién revisó su adecuación al criterio corresponde al flujo documental del proyecto. Si se modifica un perfil, se revisa nuevamente y se selecciona su nuevo hash de manera explícita. La implementación no agrega un registro de aprobación ni una CLI para emitirla.

## Configuración concreta de OpenSpec

Los perfiles deben apuntar a los ids reales del baseline seleccionado y cubrir todos sus completion_checks exactamente una vez. El host define por criterio qué herramienta aporta evidencia suficiente. Este catálogo identifica operaciones reales del repositorio que pueden registrarse mediante los adaptadores existentes; **no instala asignaciones ni declara que pasar estas operaciones baste para cualquier criterio de producto**.

| Operación real | Kind y adaptador | Entradas que el host debe declarar |
| --- | --- | --- |
| `ValidationRunner.runChangeValidation(workspaceRoot, changeName)` | artifact, `openSpecValidationAdapter` | Delta specs del change y demás archivos realmente leídos por el validador |
| `pnpm exec tsc --noEmit` | artifact, productor command del host | tsconfig, fuentes y configuración/dependencias relevantes |
| `pnpm exec eslint` con archivos explícitos | artifact, productor command del host | Archivos revisados, eslint.config.js y configuración relevante |
| `pnpm exec vitest run` con suites seleccionadas | test, `commandResultAdapter` | Código, tests, fixtures y configuración que determinan el resultado |
| `python3 scripts/generate-runtime-coherence.py --check` | artifact, productor command del host | Generador, modelos, documentos y mapas comprobados |

Un productor command de kind artifact devuelve ObservedCheckResult con status, exit_code y log; commandResultAdapter genera kind test y no debe usarse para disfrazar una validación documental como prueba de producto. Los callbacks del host fijan cwd, timeout, límite de salida y cancelación. El cargador no invoca pnpm/python ni añade un ejecutor universal. La adecuación del catálogo a una tarea se revisa antes de asignarlo.

| Perfil por consumidor sugerido | Fase seleccionada | Enfoque de revisión |
| --- | --- | --- |
| verification/profiles/implementation.json | implementation | Artefactos y cambios implementados; checks reales del criterio |
| verification/profiles/critic.json | critic | Revisión técnica y regresiones relevantes |
| verification/profiles/validation.json | validation | Specs y pruebas de producto con responsabilidades separadas |
| verification/profiles/delivery.json | delivery | Evidencia, documentación y reproducibilidad de entrega |

Las rutas son una convención propuesta, no archivos preinstalados ni políticas aprobadas. Cada perfil puede tener asignaciones distintas, pero todos deben cubrir el mismo plan completo y conservar tipos/identidades compatibles. Cada llamada verifica una fase en una sesión nueva y repite pasos/dependencias según [dependency_closure_v1](CONSUMER-VERIFICATION.md).

El baseline actual tiene tres checks. Un único perfil que asigna cada check a una sola fase no puede cubrir cuatro fases distintas a la vez. Puede usarse un perfil revisado por consumidor; si se desea un perfil único con controles separados para las cuatro fases, primero hay que ampliar el plan y sus checks. No se duplican bindings ni se deducen responsabilidades del nombre P1/P2/P3.

## Manifiesto y controles

- Se captura la referencia/hash y los métodos de herramientas antes del primer await. Se admite una sola forma de perfil: inline o referencia/hash; objetos mezclados se rechazan.
- La referencia usa `/`, es canónica y relativa al workspace; se rechazan escapes, rutas absolutas, enlaces fuera del proyecto, archivos ausentes, directorios y contenido mayor al límite.
- La lectura es acotada por descriptor. Se contrasta el hash de bytes exactos, incluido whitespace, y luego JSON/esquema. Un hash correcto no omite la comprobación de plan, revisión, cobertura, fase y productor.
- El archivo se suma a los inputs del perfil y a los controles/reportes sellados. Todo el manifiesto de verificación sigue limitado a **4 MiB agregados**; no se reservan otros 4 MiB adicionales para el perfil.
- El guard contrasta identidad del descriptor y la ruta original, tipo/tamaño y metadatos al terminar cada lectura. Revalida el archivo antes/después de callbacks, historial y retorno. Una modificación o cancelación rechaza la llamada. Si ya se publicó historial, continúa siendo histórico y no concede autorización.
- La política identifica el contenido semántico del perfil; el snapshot y profile_binding identifican también sus bytes exactos. Cambiar solo espacios puede conservar la política semántica, pero cambia el hash de archivo y el snapshot.

No se descubre automáticamente todo el árbol de dependencias del proyecto. El host tiene que declarar fuentes/configuración/fixtures relevantes y considerar cambios de archivos nuevos. El entorno instalado y los ejecutables no se autentican con un hash del perfil; su control sigue siendo responsabilidad del host. Si el manifiesto necesario supera el límite, la operación rechaza y hay que revisar el alcance antes de usarla como evidencia.

## Resultado y límites

La respuesta agrega `profile_binding: { ref, sha256, profile_id }` para archivos y `profile_binding: null` para perfiles inline. El historial mantiene su esquema actual, policy_sha256 y workspace_snapshot_id; no copia el perfil completo ni persiste profile_binding como un campo nuevo. Para reproducir la configuración hay que conservar la versión del perfil y su pin junto al resto de evidencia del host.

Las cuatro integraciones por rol están probadas. También se ejecutan ValidationRunner real y una aserción Node local mediante un perfil persistido en una fixture; eso acredita el mecanismo, no la semántica de un perfil universal ni un piloto de IA real. El flujo automático conserva v1, assisted y archive v2 bloqueados. 3.5/3.6 parciales; backlog **10/41**.

## Evidencia y continuación

Evidencia de entrega inicial: **773 tests aprobados** (705 runtime/configuración, 31 archive/cierre, 37 colector), build, lint de tres módulos TypeScript, harnesses mock, specs estrictas y mapas en macOS arm64 / Node 22.14.0. Son 29 regresiones nuevas: 18 del cargador y 11 de integración; coordinación queda en 152. No se invocaron modelos ni Jira reales. Windows/Linux y Node 20 siguen pendientes; las tres excepciones FIFO Windows no cambian.

- [Cargador y contrato](../../src/core/runtime/planning/VerificationProfileFile.ts).
- [Integración](../../src/core/runtime/planning/ConsumerVerification.ts).
- [Pruebas del cargador](../../test/core/runtime/verification-profile-file.test.ts).
- [Reporte completo](evidence/aic-02-3.6/macos-2026-12-04-project-profiles/verification.json).
- [Tests individuales](evidence/aic-02-3.6/macos-2026-12-04-project-profiles/tests.json).
- [Huella de fuentes](evidence/aic-02-3.6/macos-2026-12-04-project-profiles/source-inputs.json).

La [publicación con staging](CONSUMER-REPORT-PUBLICATION.md) ya está disponible para productores SUCCEEDED. La [ejecución opt-in de Validation/Delivery](CONSUMER-READONLY-EXECUTION.md) ya usa esas entradas y perfiles. Siguiente unidad: integrar Implementation/Critic con contrato de mutaciones. Orden: capturar selección/configuración, ejecutar con revalidación y contrato de mutaciones permitidas, persistir el resultado del run y publicar bajo el mismo control; mantener compatibilidad v1, rechazo de salida tardía y gates actuales. La selección semántica de herramientas por criterio sigue requiriendo un perfil concreto revisado para cada plan.

Cierre de auditoría PF-01/PF-02/PF-03 (2026-12-04): sustituciones durante lectura rechazadas, registro de herramientas propias no enumerables conservado y efectos de escritura aclarados. **783 pruebas aprobadas**, diez nuevas. [Regresiones, alcance y evidencia actual](AIC-02-TASK-3.6-PROFILE-AUDIT.md#cierre-de-pf-01pf-02pf-03).
