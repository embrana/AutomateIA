import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { pathToFileURL } from 'node:url';
const repo=process.cwd();
const {VerificationSession,commandResultAdapter}=await import(pathToFileURL(path.join(repo,'dist/core/runtime/validation/VerificationSession.js')));
const {evaluatePlanProgress}=await import(pathToFileURL(path.join(repo,'dist/core/runtime/planning/PlanProgress.js')));
const {ExecutionPlanV2Schema}=await import(pathToFileURL(path.join(repo,'dist/agents/planning/PlanningAiContract.js')));
function plan(n=1){return {schema_version:'2',plan_id:'audit-plan',revision:'a'.repeat(64),objective:'Check behavior',criterion_refs:['AC-1'],evidence_refs:[],proposed_targets:[],steps:Array.from({length:n},(_,i)=>({id:'step-'+i,title:'Step '+i,owner:'implementation_agent',depends_on:i?['step-'+(i-1)]:[],criterion_refs:['AC-1'],task_refs:['1.1'],completion_checks:[{id:'check-'+i,description:'Check behavior',kind:'test',criterion_refs:['AC-1']}]})),uncovered_criterion_refs:[],open_questions:[],estimated_risk:'low',risks:[],rollback_strategy:'Revert'};}
const results={};
const root=await fs.mkdtemp(path.join(os.tmpdir(),'aic35-audit-'));
await fs.writeFile(path.join(root,'source.txt'),'source');
const ok=()=>commandResultAdapter('host','tests',async()=>({exit_code:0,log:'pass'}));
async function session(p,checks){return VerificationSession.create({workspaceRoot:root,plan:p,inputRefs:['source.txt'],checks:checks??Object.fromEntries(p.steps.map((_,i)=>['check-'+i,ok()]))});}
try {
 // Fault injection schedules a file mutation after its check, while evaluation continues.
 const p=plan(2),s=await session(p),reports={};
 for(let i=0;i<2;i++) reports['check-'+i]=await s.run('step-'+i,'check-'+i);
 const original=s.verify.bind(s);
 s.verify=async(value,step,check)=>{const verdict=await original(value,step,check);if(check==='check-1')await fs.writeFile(path.join(root,reports['check-0'].log_refs[0].path),'changed after check');return verdict;};
 const progress=await evaluatePlanProgress({plan:p,session:s,reports});
 results.log_mutation_during_evaluation={states:progress.steps.map(x=>x.status),first_report_afterward:await original(reports['check-0'],'step-0','check-0'),generation:s.evidenceGeneration};
 const padded=plan();padded.plan_id=' audit-plan ';
 const ps=await session(padded),pr=await ps.run('step-0','check-0');
 results.identity_normalization={plan_schema_accepts:ExecutionPlanV2Schema.safeParse(padded).success,plan_id:padded.plan_id,report_plan_id:pr.scope.plan_id,verification:await ps.verify(pr,'step-0','check-0'),progress:(await evaluatePlanProgress({plan:padded,session:ps,reports:{'check-0':pr}})).steps[0].status};
 const large='password=x\n'.repeat(300000);
 const lp=plan(),ls=await session(lp,{'check-0':commandResultAdapter('host','test',async()=>({exit_code:0,log:large}))});
 const lr=await ls.run('step-0','check-0');
 results.sanitized_log_size={input_bytes:Buffer.byteLength(large),persisted_bytes:(await fs.stat(path.join(root,lr.log_refs[0].path))).size,limit:4*1024*1024,run_status:lr.status,verification:await ls.verify(lr,'step-0','check-0')};
 const rp=plan(); let omittedInvocations=0;
 const rs=await session(rp,{'check-0':ok(),'required-extra':commandResultAdapter('host','integration-tests',async()=>{omittedInvocations++;return {exit_code:7,log:'fail'};})});
 const rr=await rs.run('step-0','check-0');
 results.host_check_omission={configured_checks:['check-0','required-extra'],plan_checks:['check-0'],omitted_invocations:omittedInvocations,progress:(await evaluatePlanProgress({plan:rp,session:rs,reports:{'check-0':rr}})).steps[0].status};
 await fs.writeFile('/tmp/openspec-aic35-audit-results.json',JSON.stringify(results,null,2)+'\n');
 console.log(JSON.stringify(results,null,2));
} finally {await fs.rm(root,{recursive:true,force:true});}
