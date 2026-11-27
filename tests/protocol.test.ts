import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { CodexAdapter } from '../packages/ai-adapters/src/codex';
import type { AIRequest } from '../packages/core/src/contracts';

async function fixture(behavior:'normal'|'slow'|'tool'='normal') {
  const root=await mkdtemp(path.join(tmpdir(),'mentor-protocol-'));
  const script=path.join(root,'provider.cjs');const record=path.join(root,'requests.jsonl');
  await writeFile(script,[
    "const fs=require('node:fs');",
    "if(process.argv.includes('--version')){console.log('codex-cli 0.171.0-alpha.13.2');process.exit(0);}",
    "const rl=require('node:readline').createInterface({input:process.stdin});",
    "function send(o){console.log(JSON.stringify(o));}",
    "rl.on('line',line=>{const m=JSON.parse(line);",
    "fs.appendFileSync("+JSON.stringify(record)+",JSON.stringify(m)+'\\n');",
    "if(m.method==='initialize')send({id:m.id,result:{}});",
    "if(m.method==='account/read')send({id:m.id,result:{account:{type:'chatgpt'}}});",
    "if(m.method==='thread/start')send({id:m.id,result:{thread:{id:'fake-thread'}}});",
    "if(m.method==='thread/unsubscribe')send({id:m.id,result:{}});",
    "if(m.method==='turn/interrupt')send({id:m.id,result:{}});",
    "if(m.method==='turn/start'){",
    behavior==='tool' ? "send({method:'item/started',params:{threadId:'fake-thread',item:{type:'commandExecution'}}});" :
      "send({method:'item/agentMessage/delta',params:{threadId:'fake-thread',delta:'先確認終止條件。'}});",
    behavior==='slow' ? "send({id:m.id,result:{turn:{id:'fake-turn'}}});if(JSON.parse(m.params.input[0].text).question!=='slow')send({method:'turn/completed',params:{threadId:'fake-thread',turn:{status:'completed'}}});" :
      "send({method:'turn/completed',params:{threadId:'fake-thread',turn:{status:'completed'}}});send({id:m.id,result:{turn:{id:'fake-turn'}}});",
    "}});",
  ].join('\n'));
  const adapter=new CodexAdapter({executable:process.execPath,args:[script],home:path.join(root,'profile'),timeoutMs:3000});
  const request:AIRequest={requestId:'request',taskId:'task',mode:'concept',message:'重試',history:[]};
  return {root,record,adapter,request};
}
test('Codex protocol maps early events and applies isolation on thread and turn',async()=>{
  const f=await fixture();
  try{
    const events=[];for await(const e of f.adapter.generate(f.request))events.push(e);
    assert.deepEqual(events,[{type:'delta',text:'先確認終止條件。'},{type:'done'}]);
    const requests=(await readFile(f.record,'utf8')).trim().split('\n').map(line=>JSON.parse(line));
    const thread=requests.find(x=>x.method==='thread/start').params;
    const turn=requests.find(x=>x.method==='turn/start').params;
    assert.deepEqual(thread.environments,[]);assert.deepEqual(thread.dynamicTools,[]);
    assert.equal(thread.modelProvider,'openai');assert.equal(thread.ephemeral,true);
    assert.deepEqual(turn.environments,[]);
    assert.deepEqual(turn.sandboxPolicy,{type:'readOnly',networkAccess:false});
    assert.equal(turn.approvalPolicy,'never');
    assert.ok(!JSON.stringify(turn.input).includes(f.root));
  }finally{f.adapter.dispose();await rm(f.root,{recursive:true,force:true,maxRetries:10,retryDelay:30});}
});
test('unexpected tool activity fails closed',async()=>{
  const f=await fixture('tool');
  try{await assert.rejects(async()=>{for await(const _ of f.adapter.generate(f.request)){};});}
  finally{f.adapter.dispose();await rm(f.root,{recursive:true,force:true,maxRetries:10,retryDelay:30});}
});
test('cancel interrupts active provider turn without a success event',async()=>{
  const f=await fixture('slow'); f.request.message='slow';
  try{
    const stream=f.adapter.generate(f.request)[Symbol.asyncIterator]();
    assert.equal((await stream.next()).value?.type,'delta');
    await f.adapter.cancel(f.request.requestId);
    await assert.rejects(stream.next());
    const requests=(await readFile(f.record,'utf8')).trim().split('\n').map(line=>JSON.parse(line));
    assert.ok(requests.some(x=>x.method==='turn/interrupt'&&x.params.turnId==='fake-turn'));
  }finally{f.adapter.dispose();await rm(f.root,{recursive:true,force:true,maxRetries:10,retryDelay:30});}
});

test('new generation during cancellation uses a fresh connection',async()=>{
  const f=await fixture('slow');f.request.message='slow';
  const old=f.adapter.generate(f.request)[Symbol.asyncIterator]();
  try{
    await old.next();
    const cancelling=f.adapter.cancel(f.request.requestId);
    const events=[];
    for await(const event of f.adapter.generate({...f.request,requestId:'new',message:'fast'}))events.push(event);
    await cancelling;
    assert.equal(events.at(-1)?.type,'done');
    await assert.rejects(old.next());
  }finally{f.adapter.dispose();await rm(f.root,{recursive:true,force:true,maxRetries:10,retryDelay:30});}
});
