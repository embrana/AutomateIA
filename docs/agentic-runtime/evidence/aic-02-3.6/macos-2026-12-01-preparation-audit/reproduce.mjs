import assert from 'node:assert/strict';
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
const {parseProgressPlan,progressPlanHash}=await load('core/runtime/planning/progress-contracts.js');
const root=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),'preparation-audit-')));
const cwd=process.cwd(),env={...process.env},fetch=globalThis.fetch,log=console.log,readFile=fs.readFile;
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
 const report={plan_verification:consumerPlanVerification(plan),tasks_remaining:['ORIGINAL'],tasks_completed:[],changes_applied:[],tests_added:[],known_limitations:[],scope_assessment:{changed_files_count:0,diff_lines:0,high_risk_files:[],requires_human_approval:false,policy_reasons:[]},backend_invocation:{configured:false,mode:'none',status:'NOT_CONFIGURED',notes:[]},workspace_execution:{status:'NOT_REQUESTED',applied_actions:0,blocked_actions:0,file_actions:0,command_actions:0,touched_files:[],command_results:[],errors:[]}};
 for(const fault of ['report-changed','optional-appeared','late-cancel']) {
  await fs.mkdir(path.dirname(implementationPath),{recursive:true}); await fs.writeFile(implementationPath,JSON.stringify(report));
  await fs.rm(criticPath,{force:true});
  let taskReads=0,triggered=false;const controller=new AbortController();
  fs.readFile=async(...args)=>{
   const value=await readFile(...args);
   if(String(args[0])===tasksPath && ++taskReads===4){
    triggered=true;
    if(fault==='report-changed')await fs.writeFile(implementationPath,JSON.stringify({...report,tasks_remaining:['REPLACED_DURING_PREPARATION']}));
    if(fault==='optional-appeared'){await fs.mkdir(path.dirname(criticPath),{recursive:true});await fs.writeFile(criticPath,JSON.stringify({plan_verification:consumerPlanVerification(plan),review_result:'APPROVED',findings:[],backend_invocation:{configured:false,mode:'none',status:'NOT_CONFIGURED',notes:[]}}));}
    if(fault==='late-cancel')controller.abort();
   }
   return value;
  };
  const prepared=await orchestrator.preparePlanningConsumerInput({agent:fault==='optional-appeared'?'implementation_agent':'critic_agent',selection,signal:controller.signal});
  fs.readFile=readFile;
  assert(triggered);assert.equal(taskReads,4);
  const observation={fault,returned_successfully:true,triggered_before_return:true,task_reads:taskReads};
  if(fault==='report-changed'){
   assert.deepEqual(prepared.input.implementation_report.tasks_remaining,['ORIGINAL']);
   const disk=JSON.parse(await readFile(implementationPath,'utf8'));
   assert.deepEqual(disk.tasks_remaining,['REPLACED_DURING_PREPARATION']);
   Object.assign(observation,{returned_tasks:prepared.input.implementation_report.tasks_remaining,disk_tasks:disk.tasks_remaining});
  }
  if(fault==='optional-appeared'){
   assert.equal(prepared.input.previous_critic_report,undefined);await fs.stat(criticPath);
   Object.assign(observation,{returned_feedback:'absent',disk_feedback:'present'});
  }
  if(fault==='late-cancel'){assert(controller.signal.aborted);Object.assign(observation,{signal_aborted:true});}
  observations.push(observation);
 }
 assert.equal(calls,1);
}finally{fs.readFile=readFile;globalThis.fetch=fetch;console.log=log;process.chdir(cwd);process.env=env;await fs.rm(root,{recursive:true,force:true});}
console.log(JSON.stringify(observations,null,2));
