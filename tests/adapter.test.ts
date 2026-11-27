import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { Rpc } from '../packages/ai-adapters/src/rpc';
import { isolatedConfig, safeEnvironment } from '../packages/ai-adapters/src/codex';

test('transport correlates out-of-order replies and rejects unknown server requests', async () => {
  const dir = await mkdtemp(path.join(tmpdir(),'mentor-rpc-'));
  const script = path.join(dir,'server.cjs');
  await writeFile(script, [
    "const r = require('node:readline').createInterface({input:process.stdin});",
    "let first; r.on('line',line=>{const m=JSON.parse(line);",
    "if(m.method==='first') first=m;",
    "else if(m.method==='second'){ console.log(JSON.stringify({id:m.id,result:2})); console.log(JSON.stringify({id:first.id,result:1})); }",
    "else if(m.method==='challenge'){console.log(JSON.stringify({id:99,method:'item/tool/call',params:{}}));}",
    "else if(m.id===99) console.log(JSON.stringify({method:'denied',params:m.error}));});",
  ].join('\n'));
  const rpc = new Rpc(process.execPath,[script],{cwd:dir,env:process.env},2000);
  try {
    const a = rpc.request('first'); const b = rpc.request('second');
    assert.deepEqual(await Promise.all([a,b]),[1,2]);
    const denied = new Promise<any>(resolve => rpc.subscribe(e => {if(e.method==='denied') resolve(e.params);}));
    rpc.notify('challenge'); assert.equal((await denied).code,-32601);
  } finally { rpc.dispose(); await rpc.closed; await rm(dir,{recursive:true,force:true}); }
});

test('transport rejects outstanding requests on exit', async () => {
  const rpc = new Rpc(process.execPath,['-e','process.exit(0)'],{cwd:process.cwd(),env:process.env},2000);
  try { await assert.rejects(rpc.request('never')); } finally { rpc.dispose(); }
});

test('transport has bounded request timeout', async () => {
  const rpc = new Rpc(process.execPath,['-e','setTimeout(()=>{},5000)'],{cwd:process.cwd(),env:process.env},25);
  try { await assert.rejects(rpc.request('never'),/timeout/); } finally { rpc.dispose(); }
});

test('profile does not inherit API tokens and disables network tools', () => {
  const old = process.env.OPENAI_API_KEY; process.env.OPENAI_API_KEY = 'synthetic';
  try { assert.equal(safeEnvironment('profile').OPENAI_API_KEY,undefined); }
  finally { if(old === undefined) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY = old; }
  assert.equal(isolatedConfig['features.shell_tool'],false);
  assert.equal(isolatedConfig['features.apps'],false);
  assert.equal(isolatedConfig['web_search'],'disabled');
});
