import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { TaskStore } from '../packages/storage/src/store';
import { createTask, Tutor } from '../packages/tutor/src/tutor';
import { CodexAdapter } from '../packages/ai-adapters/src/codex';
import type { AIAdapter, AIEvent, AIRequest } from '../packages/core/src/contracts';
import { webviewHtml } from '../apps/vscode-extension/src/webview';
import vm from 'node:vm';

test('a second SQLite owner cannot overwrite the same database', async()=>{
  const dir=await mkdtemp(path.join(tmpdir(),'mentor-lock-'));
  const file=path.join(dir,'data.sqlite'); const first=await TaskStore.open(file);
  try {
    await assert.rejects(TaskStore.open(file),/already open/);
    first.save('a',createTask());await first.flush();
  } finally {first.close();await rm(dir,{recursive:true,force:true});}
});

test('clear removes prior conversation text from SQLite pages',async()=>{
  const dir=await mkdtemp(path.join(tmpdir(),'mentor-clear-'));const file=path.join(dir,'data.sqlite');
  const store=await TaskStore.open(file);
  try {
    const task=createTask();task.goal='synthetic-learning-history-to-remove';
    store.save('a',task);await store.flush();
    assert.ok((await readFile(file)).includes(Buffer.from(task.goal)));
    store.clear('a');await store.flush();
    assert.ok(!(await readFile(file)).includes(Buffer.from(task.goal)));
  } finally {store.close();await rm(dir,{recursive:true,force:true});}
});

test('history model input respects total character budget',async()=>{
  let request:AIRequest|undefined;
  const adapter:AIAdapter={async *generate(r){request=r;yield {type:'delta',text:'先釐清終止條件。'};yield {type:'done'};},async cancel(){},dispose(){}};
  const state=createTask();
  state.messages=Array.from({length:20},()=>({role:'assistant' as const,mode:'concept' as const,text:'a'.repeat(8000),createdAt:1}));
  const tutor=new Tutor(adapter,state);await tutor.send('繼續',undefined);
  assert.ok(request!.history.reduce((n,m)=>n+m.text.length,0)<=24000);
});

test('connection failure releases adapter generation lock for retry',async()=>{
  const dir=await mkdtemp(path.join(tmpdir(),'mentor-retry-'));
  const adapter=new CodexAdapter({home:dir,executable:path.join(dir,'missing.exe')});
  const request:AIRequest={requestId:'one',taskId:'task',mode:'concept',message:'help',history:[]};
  const consume=async()=>{for await(const _ of adapter.generate(request)){}};
  try {await assert.rejects(consume());await assert.rejects(consume(),e=>(e as Error).message!=='Already generating');}
  finally{adapter.dispose();await rm(dir,{recursive:true,force:true});}
});

test('webview has valid script, strict CSP and no HTML injection sinks',()=>{
  const html=webviewHtml('unused');
  const script=html.match(/<script nonce="[^"]+">([\s\S]+)<\/script>/)?.[1];
  assert.ok(script);new vm.Script(script);
  assert.ok(html.includes("default-src 'none'"));assert.ok(!script.includes('innerHTML'));
  assert.ok(html.includes('lang="zh-Hant"'));
});
