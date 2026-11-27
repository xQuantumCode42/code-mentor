import { execFile } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import type { AIAdapter, AIEvent, AIRequest } from '../../core/src/contracts';
import { instructions } from '../../tutor/src/policy';
import { Rpc } from './rpc';

export const supportedVersion = '0.171.0-alpha.13.2';
export const isolatedConfig:Record<string,unknown> = {
  'features.shell_tool':false, 'features.unified_exec':false,
  'features.code_mode_host':false, 'features.apps':false, 'features.plugins':false,
  'features.multi_agent':false, 'features.multi_agent_v2':false,
  'features.view_image':false, 'features.image_generation':false,
  'features.browser_use':false, 'features.computer_use':false,
  'features.memory_tool':false, 'web_search':'disabled',
  'approval_policy':'never', 'sandbox_mode':'read-only',
  'analytics.enabled':false, 'history.persistence':'none',
};
export function safeEnvironment(home:string):NodeJS.ProcessEnv {
  const env:NodeJS.ProcessEnv = {...process.env, CODEX_HOME:home};
  for (const key of Object.keys(env)) {
    if (/^(?:OPENAI|AZURE_OPENAI|CODEX_API|CHATGPT).*?(?:KEY|TOKEN|BASE_URL)$/i.test(key)) delete env[key];
  }
  return env;
}
export class CodexAdapter implements AIAdapter {
  private rpc?:Rpc;
  private connecting?:Promise<Rpc>;
  private active?:{id:string; rpc:Rpc; threadId:string; turnId?:string; cancel:()=>void};
  private disposed = false;
  private generation?:{id:string; cancelled:boolean};
  constructor(private options:{executable:string; home:string; model?:string; timeoutMs?:number; args?:string[]}) {}
  private async connect():Promise<Rpc> {
    if (this.disposed) throw new Error('Adapter disposed');
    if (this.rpc) return this.rpc;
    if (this.connecting) return this.connecting;
    this.connecting = this.start();
    try { return await this.connecting; } finally { this.connecting = undefined; }
  }
  private async start():Promise<Rpc> {
    const {executable, home} = this.options;
    await mkdir(home,{recursive:true});
    await mkdir(path.join(home,'empty-workspace'),{recursive:true});
    const version = await new Promise<string>((resolve,reject) => {
      execFile(executable,[...(this.options.args ?? []),'--version'],{windowsHide:true,env:safeEnvironment(home),timeout:10000},(error,stdout) => error ? reject(new Error('Codex executable unavailable')) : resolve(stdout.trim()));
    });
    if (version !== 'codex-cli '+supportedVersion) throw new Error('Unsupported Codex version');
    const args = ['app-server','--stdio',...Object.entries(isolatedConfig).flatMap(([key,value]) => ['-c',key+'='+JSON.stringify(value)])];
    const rpc = new Rpc(executable,[...(this.options.args ?? []),...args],{cwd:path.join(home,'empty-workspace'),env:safeEnvironment(home)});
    try {
      await rpc.request('initialize',{clientInfo:{name:'codementor',title:'CodeMentor',version:'0.1.0'},capabilities:{experimentalApi:true}});
      rpc.notify('initialized');
      if (this.disposed) throw new Error('Adapter disposed');
      this.rpc = rpc; return rpc;
    } catch (error) { rpc.dispose(); throw error; }
  }
  async account():Promise<'chatgpt'|'none'|'unsupported'> {
    const rpc = await this.connect();
    const result = await rpc.request('account/read',{refreshToken:false});
    return result.account?.type === 'chatgpt' ? 'chatgpt' : result.account ? 'unsupported' : 'none';
  }
  async login():Promise<string> {
    const rpc = await this.connect();
    const result = await rpc.request('account/login/start',{type:'chatgpt'});
    const url = new URL(result.authUrl);
    if (url.protocol !== 'https:' || !['auth.openai.com','chatgpt.com','auth0.openai.com'].includes(url.hostname)) throw new Error('Unexpected login URL');
    return url.href;
  }
  async *generate(request:AIRequest):AsyncIterable<AIEvent> {
    if (this.generation && !this.generation.cancelled) throw new Error('Already generating');
    const generation = {id:request.requestId,cancelled:false};
    this.generation = generation;
    const check = () => { if (generation.cancelled || this.disposed) throw new Error('Cancelled'); };
    try {
    const rpc = await this.connect(); check();
    if (await this.account() !== 'chatgpt') throw new Error('ChatGPT login required');
    check();
    const result = await rpc.request('thread/start',{
      ...(this.options.model ? {model:this.options.model} : {}),
      modelProvider:'openai', cwd:path.join(this.options.home,'empty-workspace'),
      ephemeral:true, sandbox:'read-only', approvalPolicy:'never',
      environments:[], dynamicTools:[], config:isolatedConfig,
      baseInstructions:instructions(request.mode),
      developerInstructions:instructions(request.mode),
    });
    check();
    const threadId:string = result.thread?.id;
    if (!threadId) throw new Error('Invalid thread');
    const queue:AIEvent[] = [];
    let error:Error|undefined; let done = false; let wake:(()=>void)|undefined;
    const finish = () => { done = true; wake?.(); };
    const off = rpc.subscribe(event => {
      const p = event.params;
      if (event.method === 'codementor/disconnected') { error = new Error('Disconnected'); finish(); return; }
      if (p.threadId !== threadId) return;
      if (event.method === 'item/agentMessage/delta' && typeof p.delta === 'string') { queue.push({type:'delta',text:p.delta}); wake?.(); }
      else if (event.method === 'turn/completed') {
        if (p.turn?.status !== 'completed') error = new Error('Turn incomplete');
        finish();
      } else if (event.method === 'error') { error = new Error('Provider error'); finish(); }
      else if (event.method === 'item/started' && p.item?.type !== 'agentMessage' && p.item?.type !== 'userMessage' && p.item?.type !== 'reasoning') {
        // Unexpected tool activity is a capability failure, never a fallback path.
        error = new Error('Unexpected tool activity'); finish(); rpc.dispose(); this.rpc = undefined;
      }
    });
    this.active = {id:request.requestId,rpc,threadId,cancel:finish};
    const timer = setTimeout(() => { error = new Error('Turn timeout'); finish(); rpc.dispose(); this.rpc = undefined; }, this.options.timeoutMs ?? 120000);
    const payload = JSON.stringify({
      task:request.taskId, mode:request.mode,
      history:request.history.map(m => ({role:m.role,mode:m.mode,text:m.text,source:m.source})),
      question:request.message,
      context:request.source ? {source:request.source.path,kind:request.source.kind,hash:request.source.hash,version:request.source.version,lines:[request.source.startLine,request.source.endLine],text:request.source.text} : null,
      snapshotId:request.snapshotId ?? null,
    });
    try {
      check();
      const turn = await rpc.request('turn/start',{
        threadId,input:[{type:'text',text:payload}],environments:[],approvalPolicy:'never',
        sandboxPolicy:{type:'readOnly',networkAccess:false},
        ...(this.options.model ? {model:this.options.model} : {}),
      });
      if (this.active?.id === request.requestId) this.active.turnId = turn.turn?.id;
      while (!done || queue.length) {
        check();
        if (queue.length) yield queue.shift()!;
        else await new Promise<void>(resolve => { wake = resolve; });
      }
      check();
      if (error) throw error;
      yield {type:'done'};
    } finally {
      clearTimeout(timer); off();
      if (this.generation === generation) this.generation = undefined;
      if (this.active?.id === request.requestId) this.active = undefined;
      void rpc.request('thread/unsubscribe',{threadId}).catch(() => {});
    }
    } finally { if (this.generation === generation) this.generation = undefined; }
  }
  async cancel(requestId:string):Promise<void> {
    if (this.generation?.id === requestId) this.generation.cancelled = true;
    const active = this.active;
    if (!active || active.id !== requestId) {
      // Cancellation can arrive during account/thread setup. Kill to prevent a late start.
      this.rpc?.dispose(); this.rpc = undefined; return;
    }
    active.cancel(); this.active = undefined;
    // Detach synchronously so a new generation cannot reuse a connection being interrupted.
    if(this.rpc === active.rpc)this.rpc = undefined;
    if (active.turnId) {
      try { await active.rpc.request('turn/interrupt',{threadId:active.threadId,turnId:active.turnId}); }
      finally { active.rpc.dispose(); if (this.rpc === active.rpc) this.rpc = undefined; }
    } else { active.rpc.dispose(); this.rpc = undefined; }
  }
  dispose() { this.disposed = true; if(this.generation)this.generation.cancelled = true; this.active?.cancel(); this.active = undefined; this.rpc?.dispose(); this.rpc = undefined; }
}
