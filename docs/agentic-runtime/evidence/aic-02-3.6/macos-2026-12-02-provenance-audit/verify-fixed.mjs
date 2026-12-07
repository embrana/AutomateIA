import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {promises as fs} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
const repo=process.cwd();
const load=ref=>import(pathToFileURL(path.join(repo,'dist',ref)));
const {saveGlobalConfig,getGlobalConfig}=await load('core/global-config.js');
const {purpose}=await load('core/timer/commands.js');
const {AgentOrchestrator}=await load('core/runtime/orchestration/AgentOrchestrator.js');
const {ArtifactManager}=await load('core/runtime/artifacts/ArtifactManager.js');
const {RuntimeStore}=await load('storage/fs/RuntimeStore.js');
const {consumerPlanVerification}=await load('core/runtime/planning/ConsumerPlan.js');
const {summarizeTests,nonApplicableTests}=await import(pathToFileURL(path.join(repo,'scripts/verify-agent-ai.mjs')));
const {parseProgressPlan,progressPlanHash}=await load('core/runtime/planning/progress-contracts.js');
const root=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),'preparation-audit-')));
const cwd=process.cwd(),env={...process.env},fetch=globalThis.fetch,log=console.log,readFile=fs.readFile,open=fs.open;
const observations=[];
try {
 process.chdir(root);process.env.XDG_CONFIG_HOME=path.join(root,'config');console.log=()=>{};
 saveGlobalConfig({jira:{base_url:'https://jira.invalid',email:'fixture@example.invalid',api_token:'fixture'}});
 let calls=0;
 globalThis.fetch=async()=>{if(calls++)throw Error('No network expected');return new Response(JSON.stringify({key:'AI-123',fields:{summary:'Export records',status:{name:'In Progress'},description:'## Context\nExport records.\n\n## Acceptance Criteria\n\n### CA-1 - Filter records\nRespect active filters.\n\n## Business Rules\n\n- Keep data unchanged.\n'}}),{status:200});};
 await purpose('AI-123',{importTicket:true});
 const orchestrator=new AgentOrchestrator(root);await orchestrator.orchestrateUntil('spec');
 saveGlobalConfig({...getGlobalConfig(),agents:{execution:{planning:{mode:'deterministic'}}}});
 const planned=await orchestrator.runAgent('planning_agent');
 const read=async ref=>JSON.parse(await readFile(path.join(root,ref),'utf8'));
 const comparison=await read(planned.artifact_refs.find(ref=>ref.endsWith('/ai-comparison.json')));
 const plan=parseProgressPlan(comparison.baseline);
 const runtime=new RuntimeStore(),manager=new ArtifactManager(runtime,root);
 const change=(await runtime.getSessionRuntime('AI-123',root)).change_name;
 const state=await manager.readPlanningAiState('AI-123',change);
 const selection={ticket_key:'AI-123',change_name:change,planning_run_id:state.run_id,plan_id:plan.plan_id,revision:plan.revision,plan_sha256:progressPlanHash(plan)};
 const implementationPath=path.join(root,manager.getImplementationRef('AI-123',change));
 const criticPath=path.join(root,manager.getCriticRef('AI-123',change));
 const tasksPath=path.join(root,'openspec/changes',change,'tasks.md');
 const prepared=await orchestrator.preparePlanningConsumerInput({agent:'implementation_agent',selection});
 const report={report_provenance:{...prepared.input.consumer_scope,producer_agent:'implementation_agent',producer_run_id:'audit-producer',cycle_id:'cycle-001',plan_id:plan.plan_id,revision:plan.revision,plan_sha256:progressPlanHash(plan)},plan_verification:consumerPlanVerification(plan),tasks_remaining:['ORIGINAL'],tasks_completed:[],changes_applied:[],tests_added:[],known_limitations:[],scope_assessment:{changed_files_count:0,diff_lines:0,high_risk_files:[],requires_human_approval:false,policy_reasons:[]},backend_invocation:{configured:false,mode:'none',status:'NOT_CONFIGURED',notes:[]},workspace_execution:{status:'NOT_REQUESTED',applied_actions:0,blocked_actions:0,file_actions:0,command_actions:0,touched_files:[],command_results:[],errors:[]}};
 await fs.mkdir(path.dirname(implementationPath),{recursive:true}); await fs.writeFile(implementationPath,JSON.stringify(report));
 // Positive control: this is accepted with the scoped report before changing its file type.
 await orchestrator.preparePlanningConsumerInput({agent:'critic_agent',selection});
 for(const fault of ['fifo','cancel']) {
  await fs.rm(implementationPath,{force:true});await fs.writeFile(implementationPath,JSON.stringify(report));
  let opened=0,triggered=false;const controller=new AbortController();
  fs.open=async(...args)=>{
   if(String(args[0])===implementationPath && ++opened===2){
    triggered=true;
    if(fault==='fifo'){await fs.unlink(implementationPath);execFileSync('mkfifo',[implementationPath]);}
    else controller.abort();
   }
   return open(...args);
  };
  let error;const started=performance.now();
  try{await orchestrator.preparePlanningConsumerInput({agent:'critic_agent',selection,signal:controller.signal});}
  catch(caught){error=caught;}finally{fs.open=open;}
  assert(triggered);
  assert.equal(error?.message,fault==='fifo'?'context_limit_or_nonfile':'planning_progress_cancelled');
  observations.push({id:'AP-01',fault,triggered,rejected:true,error:error.message,
   fifo_writer_required:false,elapsed_ms:Math.round(performance.now()-started)});
 }
 const tests=JSON.parse(await readFile(path.join(repo,'docs/agentic-runtime/evidence/aic-02-3.6/macos-2026-12-02-provenance-corrected/tests.json'),'utf8'));
 summarizeTests(tests);
 const exceptions=nonApplicableTests(repo,'win32');
 for(const entry of exceptions){
  const file=tests.testResults.find(file=>path.normalize(file.name)===path.normalize(entry.file));
  const assertion=file?.assertionResults.find(test=>test.fullName===entry.fullName);assert(assertion);
  assertion.status='pending';tests.numPassedTests--;tests.numPendingTests++;
 }
 const result=summarizeTests(tests,undefined,exceptions);assert.equal(result.skipped,2);
 assert.throws(()=>summarizeTests(tests));
 observations.push({id:'AP-02',simulation:true,accepted_registered_cases:true,unexpected_skips_rejected:true,
  passed:result.passed,skipped:result.skipped,not_applicable:result.not_applicable});
 assert.equal(calls,1);
}finally{fs.open=open;fs.readFile=readFile;globalThis.fetch=fetch;console.log=log;process.chdir(cwd);process.env=env;await fs.rm(root,{recursive:true,force:true});}
console.log(JSON.stringify(observations,null,2));
