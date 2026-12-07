import fs from 'node:fs';
import {syncBuiltinESMExports} from 'node:module';
import path from 'node:path';
import os from 'node:os';
import {pathToFileURL} from 'node:url';
const repo=process.cwd();
const {captureVerificationProfileFile}=await import(pathToFileURL(path.join(repo,'dist/core/runtime/planning/VerificationProfileFile.js')).href);
const {sha256}=await import(pathToFileURL(path.join(repo,'dist/core/runtime/agent-backends/AiContext.js')).href);
const root=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'profile-guard-audit-')));
const ref='review.json'; const filename=path.join(root,ref);
const profile={schema_version:'1',profile_id:'review',plan_id:'plan',plan_revision:'a'.repeat(64),plan_sha256:'b'.repeat(64),bindings:[{phase:'validation',step_id:'step',check_id:'test',kind:'test',tool_id:'unit',producer:'host',command_or_check_id:'unit',input_refs:['source.txt']}]};
const content=JSON.stringify(profile), changed=content+' ';
fs.writeFileSync(filename,content);fs.writeFileSync(path.join(root,'replacement'),changed);
const original=fs.readSync;let replaced=false;
fs.readSync=function(...args){const count=original.apply(this,args);if(!replaced&&count>0){replaced=true;fs.renameSync(path.join(root,'replacement'),filename);}return count;};
syncBuiltinESMExports();
try{
 const result=await captureVerificationProfileFile(root,{ref,sha256:sha256(content)});
 console.log(JSON.stringify({accepted:true,replaced,returned_sha256:result.binding.sha256,current_sha256:sha256(fs.readFileSync(filename)),same:result.binding.sha256===sha256(fs.readFileSync(filename))}));
}catch(error){console.log(JSON.stringify({accepted:false,replaced,error:error.message}));}
finally{fs.readSync=original;syncBuiltinESMExports();fs.rmSync(root,{recursive:true,force:true});}
