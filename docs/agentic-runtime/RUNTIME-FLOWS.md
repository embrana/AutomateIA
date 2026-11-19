# Flujos implementados

Generados desde el mismo modelo que BPMN. [Alcance, UML y evidencia](RUNTIME-FLOW-COHERENCE.md).

## Runtime SDLC implementado

```mermaid
flowchart TD
  SDLC_start(["Sesión activa"])
  SDLC_context["ContextAgent"]
  SDLC_evidence["ProjectEvidenceResolverAgent"]
  SDLC_author["RootSpecAuthorAgent"]
  SDLC_rootcritic["RootSpecCriticAgent"]
  SDLC_rootgate{"Revisión raíz"}
  SDLC_human(["Pausa humana"])
  SDLC_spec["SpecAgent"]
  SDLC_planning["PlanningAgent: ver proceso AI"]
  SDLC_plangate{"Salida y acción"}
  SDLC_blocked(["Detenido / bloqueado"])
  SDLC_implementation["ImplementationAgent"]
  SDLC_implgate{"Continuación"}
  SDLC_critic["CriticAgent"]
  SDLC_criticgate{"Revisión código"}
  SDLC_validation["ValidationAgent"]
  SDLC_validationgate{"Clasificación"}
  SDLC_recovery(["Pausa: recovery"])
  SDLC_delivery["DeliveryAgent"]
  SDLC_decision{"Cierre habilitado"}
  SDLC_approval["Resolver aprobación de archive si corresponde"]
  SDLC_approved{"Aprobación vigente"}
  SDLC_archivecmd["Ejecutar comando archive explícito"]
  SDLC_archivegate["Verificar estado, decisión y planning_run_id vigentes"]
  SDLC_archiveok{"Gate de archive"}
  SDLC_archive["Archive y cierre según opciones"]
  SDLC_end(["Cerrado"])
  SDLC_start --> SDLC_context
  SDLC_context --> SDLC_evidence
  SDLC_evidence --> SDLC_author
  SDLC_author --> SDLC_rootcritic
  SDLC_rootcritic --> SDLC_rootgate
  SDLC_rootgate -->|"APPROVED"| SDLC_spec
  SDLC_rootgate -->|"Aclaración de negocio"| SDLC_human
  SDLC_rootgate -->|"Cambios técnicos"| SDLC_evidence
  SDLC_spec --> SDLC_planning
  SDLC_planning --> SDLC_plangate
  SDLC_plangate -->|"SUCCEEDED y RUN_IMPLEMENTATION"| SDLC_implementation
  SDLC_plangate -->|"REQUEST_HUMAN_APPROVAL"| SDLC_human
  SDLC_plangate -->|"Sin salida / rechazo / cancelación / error"| SDLC_blocked
  SDLC_implementation --> SDLC_implgate
  SDLC_implgate -->|"SUCCEEDED y RUN_CRITIC"| SDLC_critic
  SDLC_implgate -->|"Revisión humana"| SDLC_human
  SDLC_implgate -->|"No continúa"| SDLC_blocked
  SDLC_critic --> SDLC_criticgate
  SDLC_criticgate -->|"APPROVED"| SDLC_validation
  SDLC_criticgate -->|"Cambios reparables"| SDLC_implementation
  SDLC_criticgate -->|"Excede alcance"| SDLC_human
  SDLC_validation --> SDLC_validationgate
  SDLC_validationgate -->|"PASSED"| SDLC_delivery
  SDLC_validationgate -->|"Fallo reparable"| SDLC_implementation
  SDLC_validationgate -->|"Ambigüedad / decisión humana"| SDLC_human
  SDLC_validationgate -->|"Entorno / no recuperable"| SDLC_recovery
  SDLC_delivery --> SDLC_decision
  SDLC_decision -->|"Requiere aprobación"| SDLC_approval
  SDLC_decision -->|"Permitido por política"| SDLC_archivecmd
  SDLC_decision -->|"No elegible"| SDLC_blocked
  SDLC_approval --> SDLC_approved
  SDLC_approved -->|"Aprobada y vigente"| SDLC_archivecmd
  SDLC_approved -->|"Rechazada / pendiente / obsoleta"| SDLC_blocked
  SDLC_archivecmd --> SDLC_archivegate
  SDLC_archivegate --> SDLC_archiveok
  SDLC_archiveok -->|"Válido"| SDLC_archive
  SDLC_archiveok -->|"Inválido"| SDLC_blocked
  SDLC_archive --> SDLC_end
```

## Planning legacy y AI opt-in

```mermaid
flowchart TD
  Planning_start(["Run Planning"])
  Planning_config{"Opt-in"}
  Planning_legacy["Construir y persistir legacy; recuperar marcador previo"]
  Planning_guard["ai-state=false; revocar elegibilidad de archive"]
  Planning_prepare["Preparar entradas Planning"]
  Planning_service["AgentAiService: request, revisión, snapshot y baseline"]
  Planning_mode{"Modo habilitado"}
  Planning_invalid["Resultado sin salida: rechazo / fallo / cancelación / plazo"]
  Planning_backend{"Backend shadow"}
  Planning_manual["Exportar pedido manual sanitizado"]
  Planning_api["Invocar API: un intento"]
  Planning_candidate["Validar candidato API"]
  Planning_revalidate["Revalidar baseline dentro del plazo"]
  Planning_valid{"Baseline vigente y plazo disponible"}
  Planning_select["Seleccionar baseline; candidato solo diagnóstico"]
  Planning_envelope["Validar v2, identidad activa y modo"]
  Planning_envelopeok{"Envelope válido"}
  Planning_output{"Salida efectiva"}
  Planning_diagnostics["Persistir diagnóstico; conservar bloqueo y solicitar intervención si aplica"]
  Planning_stopped(["Detenido / intervención"])
  Planning_failed(["Run FAILED; marcador bloqueado"])
  Planning_persist["Persistir diagnósticos inmutables, plan legacy y estado"]
  Planning_continue(["Gates de dominio: continuar o pedir aprobación"])
  Planning_start --> Planning_config
  Planning_config -->|"Sin configuración"| Planning_legacy
  Planning_legacy -->|"Ruta legacy / recuperación del marcador"| Planning_continue
  Planning_config -->|"Configuración presente"| Planning_guard
  Planning_guard --> Planning_prepare
  Planning_prepare --> Planning_service
  Planning_service -->|"Preflight y baseline válidos; modo admitido"| Planning_mode
  Planning_service -->|"Precondición / configuración / modo / plazo"| Planning_invalid
  Planning_mode -->|"Deterministic"| Planning_select
  Planning_mode -->|"Shadow"| Planning_backend
  Planning_backend -->|"Manual"| Planning_manual
  Planning_backend -->|"API compatible"| Planning_api
  Planning_backend -->|"No configurado"| Planning_revalidate
  Planning_manual -->|"prepared"| Planning_revalidate
  Planning_api -->|"Respuesta / error"| Planning_candidate
  Planning_api -->|"Cancelación / plazo agotado"| Planning_invalid
  Planning_candidate -->|"Válido / inválido / error recuperable"| Planning_revalidate
  Planning_candidate -->|"Cancelación / plazo agotado"| Planning_invalid
  Planning_revalidate --> Planning_valid
  Planning_revalidate -->|"Cancelación / plazo agotado"| Planning_invalid
  Planning_valid -->|"Sí"| Planning_select
  Planning_valid -->|"No"| Planning_invalid
  Planning_select --> Planning_envelope
  Planning_envelope --> Planning_envelopeok
  Planning_envelopeok -->|"Válido"| Planning_output
  Planning_invalid -->|"Validar resultado terminal"| Planning_envelope
  Planning_output -->|"Sí"| Planning_persist
  Planning_output -->|"No"| Planning_diagnostics
  Planning_diagnostics --> Planning_stopped
  Planning_envelopeok -->|"Identidad / v1 / modo / matriz inválidos"| Planning_failed
  Planning_persist -->|"Éxito"| Planning_continue
  Planning_persist -->|"Error de escritura"| Planning_failed
```
