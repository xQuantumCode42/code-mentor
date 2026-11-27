import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { createInterface } from 'node:readline';
type Notification = {method:string; params:any};
type Pending = {resolve:(v:any)=>void; reject:(e:Error)=>void; timer:NodeJS.Timeout};

/** JSON-lines RPC; no raw server messages or stderr are logged or exposed. */
export class Rpc {
  private process: ChildProcessWithoutNullStreams;
  private nextId = 0;
  private pending = new Map<number, Pending>();
  private listeners = new Set<(event:Notification)=>void>();
  private stopped = false;
  readonly closed:Promise<void>;
  constructor(executable:string, args:string[], options:{cwd:string; env:NodeJS.ProcessEnv}, private timeoutMs = 20000) {
    this.process = spawn(executable, args, {...options, windowsHide:true, shell:false, stdio:'pipe'});
    this.closed = new Promise(resolve => this.process.once('close',() => resolve()));
    const lines = createInterface({input:this.process.stdout});
    lines.on('line', line => {
      if (line.length > 2_000_000) { this.dispose(); return; }
      try {
        const event = JSON.parse(line);
        if (typeof event.method === 'string' && event.id !== undefined) {
          // Deny EVERY server-initiated request. Never grant tools or permissions.
          this.write({id:event.id, error:{code:-32601, message:'CodeMentor does not allow tool requests'}});
        } else if (typeof event.id === 'number') {
          const entry = this.pending.get(event.id); if (!entry) return;
          clearTimeout(entry.timer); this.pending.delete(event.id);
          if (event.error) entry.reject(new Error('App Server request failed'));
          else entry.resolve(event.result);
        } else if (typeof event.method === 'string') {
          for (const listener of this.listeners) listener(event);
        }
      } catch { this.dispose(); }
    });
    this.process.stderr.on('data', () => {}); // Drain, never persist private diagnostic text.
    this.process.on('error', () => this.stop());
    this.process.on('exit', () => this.stop());
    this.process.stdin.on('error', () => this.stop());
  }
  private write(value:unknown) {
    if (!this.stopped) this.process.stdin.write(JSON.stringify(value)+'\n');
  }
  request(method:string, params:unknown = {}):Promise<any> {
    if (this.stopped) return Promise.reject(new Error('App Server stopped'));
    const id = ++this.nextId;
    return new Promise((resolve,reject) => {
      const timer = setTimeout(() => { this.pending.delete(id); reject(new Error('App Server timeout')); }, this.timeoutMs);
      this.pending.set(id,{resolve,reject,timer}); this.write({id,method,params});
    });
  }
  notify(method:string, params?:unknown) { this.write({method,...(params === undefined ? {} : {params})}); }
  subscribe(listener:(event:Notification)=>void):()=>void { this.listeners.add(listener); return () => this.listeners.delete(listener); }
  private stop() {
    if (this.stopped) return;
    this.stopped = true;
    for (const pending of this.pending.values()) { clearTimeout(pending.timer); pending.reject(new Error('App Server stopped')); }
    this.pending.clear();
    for (const listener of this.listeners) listener({method:'codementor/disconnected',params:{}});
    this.listeners.clear();
  }
  dispose() { this.stop(); this.process.kill(); }
}
