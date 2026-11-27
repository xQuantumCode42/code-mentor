import initSqlJs, { type Database } from 'sql.js';
import { readFile, mkdir, rename, writeFile } from 'node:fs/promises';
import { openSync, closeSync, writeFileSync, unlinkSync } from 'node:fs';
import path from 'node:path';
import type { TaskState } from '../../core/src/contracts';
import { isMode } from '../../core/src/contracts';
import { containsSecret } from '../../context-engine/src/privacy';

export class TaskStore {
  private dirty = false;
  private writing:Promise<void> = Promise.resolve();
  private closed = false;
  private constructor(private db:Database, private file:string, private lock:string) {}
  static async open(file:string, wasmPath?:string):Promise<TaskStore> {
    const SQL = await initSqlJs(wasmPath ? {locateFile:() => wasmPath} : undefined);
    await mkdir(path.dirname(file),{recursive:true});
    const lock = file+'.lock';
    let descriptor:number;
    try { descriptor = openSync(lock,'wx',0o600); }
    catch { throw new Error('Learning database is already open or locked'); }
    writeFileSync(descriptor,String(process.pid));closeSync(descriptor);
    try {
      let bytes:Uint8Array|undefined;
      try { bytes = await readFile(file); } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw new Error('Cannot read learning database'); }
      const db = new SQL.Database(bytes);
      const version = db.exec('PRAGMA user_version')[0]?.values[0]?.[0] ?? 0;
      if(Number(version)>1){db.close();throw new Error('Unsupported learning database version');}
      db.run('CREATE TABLE IF NOT EXISTS tasks (workspace TEXT PRIMARY KEY, data TEXT NOT NULL); PRAGMA user_version = 1; PRAGMA secure_delete = ON;');
      return new TaskStore(db,file,lock);
    } catch(error) {unlinkSync(lock);throw error;}
  }
  load(workspace:string):TaskState|undefined {
    const stmt = this.db.prepare('SELECT data FROM tasks WHERE workspace = ?');
    try {
      stmt.bind([workspace]); if (!stmt.step()) return;
      const value = JSON.parse(String(stmt.get()[0])) as TaskState;
      if (!isMode(value.mode) || !Array.isArray(value.messages) || typeof value.id !== 'string' ||
        typeof value.goal!=='string'||typeof value.answer!=='string'||!Number.isInteger(value.modeRevision)||
        value.messages.some(m=>!isMode(m.mode)||typeof m.text!=='string'||!['user','assistant'].includes(m.role))) throw new Error('Invalid task data');
      if (value.status === 'generating') { value.status = 'interrupted'; value.answer = ''; value.error = '上次生成中斷，可重新提問。'; }
      return value;
    } finally { stmt.free(); }
  }
  save(workspace:string, state:TaskState) {
    const safe:TaskState = {...state,messages:state.messages.filter(m => !containsSecret(m.text)).slice(-100)};
    if (containsSecret(safe.goal) || containsSecret(safe.answer)) throw new Error('Sensitive task data rejected');
    this.db.run('INSERT INTO tasks(workspace,data) VALUES (?,?) ON CONFLICT(workspace) DO UPDATE SET data=excluded.data',[workspace,JSON.stringify(safe)]);
    this.dirty = true;
  }
  clear(workspace:string) {
    this.db.run('DELETE FROM tasks WHERE workspace = ?',[workspace]);
    this.db.run('VACUUM');
    this.dirty = true;
  }
  flush():Promise<void> {
    if (!this.dirty) return this.writing;
    const bytes = this.db.export(); this.dirty = false;
    this.writing = this.writing.catch(() => {}).then(async () => {
      await mkdir(path.dirname(this.file),{recursive:true});
      const temporary = this.file+'.tmp';
      await writeFile(temporary,bytes,{mode:0o600});
      await rename(temporary,this.file);
    }).catch(() => { this.dirty = true; throw new Error('Cannot persist learning history'); });
    return this.writing;
  }
  close() {
    if(this.closed)return;
    this.closed=true;this.db.close();
    try{unlinkSync(this.lock);}catch{}
  }
}
