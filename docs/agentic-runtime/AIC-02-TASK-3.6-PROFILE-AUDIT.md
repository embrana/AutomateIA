# Auditoría de perfiles por archivo — 2026-12-04

Alcance: cargador de perfiles fijados por hash, integración con verifyPlanningConsumer, guard final, registro de herramientas y documentación de la entrega. **PF-01/PF-02/PF-03 corregidos y verificados.** Se conservan abajo las reproducciones iniciales, anteriores a la corrección; el cierre y su evidencia figuran al final. Backlog 10/41; 3.5/3.6 siguen parciales.

## PF-01 — Alta: el guard final acepta el descriptor anterior después de reemplazar el perfil

En la versión auditada de [PlanningInputGuard.ts](../../src/core/runtime/planning/PlanningInputGuard.ts), líneas 54–68, se abre el archivo y se comprueban tamaño/hash mediante ese descriptor. Al terminar la lectura no se vuelve a contrastar la identidad del descriptor con la ruta actual ni sus metadatos finales. El lector asíncrono y el lector final de logs sí tienen comprobaciones posteriores de identidad.

Se reprodujo una sustitución por rename después de leer los bytes del perfil y antes de finalizar el último guard de [ConsumerVerification.ts](../../src/core/runtime/planning/ConsumerVerification.ts), líneas 72–75. La llamada retornó normalmente con profile_binding.sha256 distinto del hash del archivo que ya existía en esa ruta. También se reprodujo directamente en captureVerificationProfileFile.

La reproducción usa un hook de readSync que realiza una sustitución real del archivo para controlar exactamente el momento; no fabrica el resultado del guard ni omite su validación. El historial continúa siendo recorded_unverified y no se habilitó archive: el defecto confirmado es la aceptación de un perfil que ya cambió al devolver la respuesta. Por tratarse de un helper compartido, conviene comprobar sus demás consumidores al corregirlo, sin asumir que esta reproducción acredita todas esas rutas.

**Corrección aplicada:** se conserva identidad inicial/abierta y se vuelven a comprobar tipo, tamaño, metadatos, ruta física y dev/ino después de leer, antes de aceptar el hash. Se mantienen lectura acotada y O_NONBLOCK/O_NOFOLLOW en POSIX. Se agregaron regresiones del cargador y del retorno completo de consumidor para reemplazo del archivo y retarget del enlace. Esto reduce una ventana comprobable; no convierte el guard en un bloqueo del filesystem frente a otros procesos.

## PF-02 — Media: el consumidor descarta herramientas propias no enumerables

La versión auditada de [ConsumerVerification.ts](../../src/core/runtime/planning/ConsumerVerification.ts), líneas 50–54, capturaba el registro con Object.entries. Una herramienta declarada como propiedad propia con enumerable=false desaparece de la copia. [PhaseVerification.ts](../../src/core/runtime/planning/PhaseVerification.ts) usa Object.hasOwn y admite esa misma propiedad cuando compila directamente el perfil.

La prueba controlada creó un registro con Object.defineProperty, usando las mismas herramientas válidas de la fixture: preparePhaseVerification lo aceptó; verifyPlanningConsumer con perfil persistido rechazó con phase_verification_tool_mismatch sin ejecutar herramientas. La diferencia se encuentra en la captura del registro, no en los métodos de clase o sus campos privados, que ya tienen pruebas separadas.

**Corrección aplicada:** se capturan todas las claves propias de tipo string, incluidas las no enumerables, antes del primer await y conservando el receptor original del método. Se mantiene el rechazo de claves heredadas. Las regresiones comprueban equivalencia con perfiles inline y por archivo y rechazo de claves heredadas.

## PF-03 — Baja: documentación atribuye solo lectura a toda la API

[PROJECT-VERIFICATION-PROFILES.md](PROJECT-VERIFICATION-PROFILES.md), en su sección de uso, decía «la API de verificación solo lee». El cargador de perfiles sí es de lectura, pero verifyPlanningConsumer ejecuta herramientas y persiste logs/reportes de VerificationSession y registros de PlanProgressStore. El propio documento menciona publicación de historial más adelante.

**Corrección aplicada:** la afirmación de solo lectura se limita al cargador del perfil y se describen expresamente las escrituras de la verificación. Este ajuste documental no modifica el comportamiento del runtime.

## Evidencia y alcance de los checks

- [Reproducciones ejecutadas](evidence/aic-02-3.6/macos-2026-12-04-profile-audit/reproduction-results.json): dos reproducciones confirmadas; se filtraron 152 pruebas existentes. No es una nueva corrida completa.
- [Cuerpos de las pruebas temporales](evidence/aic-02-3.6/macos-2026-12-04-profile-audit/reproduction-tests.txt), ejecutados con los helpers de planning-progress-coordinator.test.ts y retirados después de la comprobación.
- [Reproducción autónoma del guard](evidence/aic-02-3.6/macos-2026-12-04-profile-audit/reproduce-profile-guard.mjs). Desde la raíz, con dist correspondiente a estas fuentes, ejecutar `node docs/agentic-runtime/evidence/aic-02-3.6/macos-2026-12-04-profile-audit/reproduce-profile-guard.mjs`. Solo escribe en un directorio temporal y lo elimina.
- La evidencia completa previa de [773 pruebas](evidence/aic-02-3.6/macos-2026-12-04-project-profiles/verification.json) se conserva sin atribuirle cobertura de los casos nuevos. Que esa suite esté verde no invalida las reproducciones.

Los casos existentes cubren hash incorrecto, edición durante un callback, edición después de publicar historial, archivo ausente, tamaño excedido, enlaces externos, cancelación y plan incompatible. No cubrían el reemplazo dentro de la lectura síncrona final ni las claves propias no enumerables del registro.

Orden de corrección seguido: PF-01 → PF-02 → PF-03 y actualización de evidencia. El cierre ejecutó la regresión completa por el impacto del guard compartido; no se amplió la ejecución/publicación opt-in en esta corrección.

Comprobación histórica anterior a la corrección de las suites existentes: **207 pruebas aprobadas** (18 cargador, 37 fases, 152 coordinación). Las fuentes y pruebas permanentes conservan exactamente la huella de la evidencia de 773: `4331a2c87e5543b994b8a8dd35f107111a5052dd87c85b4ff2620eab8b17aa71`. Esta corrida enfocada no incluye las reproducciones temporales como regresiones permanentes ni acredita el cierre de PF-01/PF-02.

## Cierre de PF-01/PF-02/PF-03

PF-01 compara dev/ino entre lstat y el descriptor abierto, revalida la referencia original antes/después de leer y contrasta tipo, tamaño, mtime y ctime finales. Se conserva lectura acotada, cierre del descriptor y O_NONBLOCK/O_NOFOLLOW en POSIX. La sustitución del archivo, la reescritura de igual longitud y el retarget de un enlace ya no permiten aceptar los bytes del descriptor anterior. Un enlace interno estable sigue admitido. No se promete atomicidad frente a escritores externos después de la última observación.

PF-02 captura las claves propias string con Object.getOwnPropertyNames, incluidas las no enumerables, antes del primer await. Preserva la función y su receptor; las claves heredadas siguen sin satisfacer un binding. PF-03 aclara que solo el cargador del perfil es de lectura; verificar ejecuta herramientas y escribe logs/reportes e historial.

Se agregaron **10 regresiones permanentes**: cinco del cargador (reemplazo, reescritura, retarget durante lectura, sustitución de inode con bytes idénticos entre lstat/open y enlace interno estable) y cinco de integración (registro no enumerable con perfil inline/archivo, rechazo de heredados y reemplazo/retarget durante el último guard de retorno). En rechazos posteriores a persistencia se comprueba que el historial permanece recorded_unverified. Suites enfocadas: **217 aprobadas**, 23 del cargador, 157 de coordinación y 37 de fases.

Verificación completa: **783 tests aprobados** (715 runtime/configuración, 31 archive/cierre, 37 colector), sin fallos ni omisiones; build, lint de los dos módulos TypeScript corregidos, harnesses mock, specs estrictas y mapas. macOS arm64 / Node 22.14.0; Windows/Linux y Node 20 siguen pendientes. Las tres excepciones FIFO Windows se conservan sin ampliación. Sin Jira ni modelos reales; task=AIC-01/2.7 identifica el colector reutilizado.

- [Evidencia de cierre](evidence/aic-02-3.6/macos-2026-12-04-profile-corrected/verification.json).
- [Resultados individuales](evidence/aic-02-3.6/macos-2026-12-04-profile-corrected/tests.json).
- [Fuentes verificadas](evidence/aic-02-3.6/macos-2026-12-04-profile-corrected/source-inputs.json).

Backlog **10/41**, 3.5/3.6 parciales. Assisted y archive v2 siguen bloqueados. Retoma prioridad la integración de ejecución/publicación opt-in con los perfiles seleccionados por el host.
