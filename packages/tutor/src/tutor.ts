import { randomUUID } from 'node:crypto';
import type { AIAdapter, Mode, Source, TaskState } from '../../core/src/contracts';
import { safeOutput } from './policy';
import { containsSecret } from '../../context-engine/src/privacy';

export function createTask(): TaskState {
  return {id: randomUUID(), goal:'', mode:'concept', modeRevision:0, messages:[], answer:'', status:'idle'};
}

export class Tutor {
  state: TaskState;
  private active?: string;
  private listeners = new Set<(state: TaskState) => void>();
  constructor(private adapter: AIAdapter, state?: TaskState) { this.state = state ?? createTask(); }
  subscribe(listener: (state: TaskState) => void): () => void { this.listeners.add(listener); return () => this.listeners.delete(listener); }
  private emit() { for (const listener of this.listeners) listener(this.state); }
  setMode(mode: Mode) {
    if (mode === this.state.mode) return;
    this.cancel(); this.state.mode = mode; this.state.modeRevision++;
    this.state.answer = ''; this.state.status = 'idle'; this.state.error = undefined; this.emit();
  }
  newTask() { this.cancel(); this.state = createTask(); this.emit(); }
  cancel() {
    const id = this.active; this.active = undefined;
    if (id) { void this.adapter.cancel(id).catch(() => {}); this.state.status = 'cancelled'; this.state.answer = ''; this.emit(); }
  }
  async send(message: string, source?: Source, snapshotId?: string): Promise<void> {
    if (this.active) throw new Error('請先取消目前回答。');
    if (!message.trim() || message.length > 8000 || containsSecret(message)) throw new Error('問題為空、過長或含疑似秘密，未傳送。');
    const id = randomUUID(); this.active = id;
    const mode = this.state.mode; const revision = this.state.modeRevision; const taskId = this.state.id;
    // Do not replay implementation answers into the concept prompt.
    let historyBudget = 24000;
    const history = this.state.messages.filter(m => mode !== 'concept' || m.mode === 'concept').slice(-12).reverse().filter(m => {
      if(m.text.length > historyBudget)return false;
      historyBudget -= m.text.length; return true;
    }).reverse();
    this.state.goal ||= message.slice(0, 160);
    const {text: _text, ...metadata} = source ?? {text:''};
    this.state.messages.push({role:'user', text:message, mode, createdAt:Date.now(), ...(source ? {source: metadata as Omit<Source,'text'>} : {})});
    this.state.status = 'generating'; this.state.answer = ''; this.state.error = undefined; this.emit();
    const current = () => this.active === id && this.state.id === taskId && this.state.modeRevision === revision;
    let output = ''; let done = false;
    try {
      for await (const event of this.adapter.generate({requestId:id, taskId, mode, message, history, source, snapshotId})) {
        if (!current()) return;
        if (event.type === 'delta') {
          output += event.text;
          if (output.length > 64000) throw new Error('output budget');
          // All provider text remains quarantined until completion and policy validation.
        } else done = true;
      }
      if (!current()) return;
      if (!done) throw new Error('incomplete stream');
      if (!safeOutput(mode, output)) {
        this.state.status = 'blocked';
        this.state.error = '回答未通過目前模式的內容檢查，已攔截。可重新提問；構想模式只提供文字引導，框架須保留核心 TODO。';
      } else {
        this.state.answer = output; this.state.status = 'complete';
        this.state.messages.push({role:'assistant', text:output, mode, createdAt:Date.now(), ...(source ? {source:metadata as Omit<Source,'text'>} : {})});
      }
    } catch {
      if (current()) { this.state.status = 'error'; this.state.error = '生成未完成。請檢查登入、連線、可用額度及相容版本後重試；不會自動轉用付費 API。'; }
    } finally {
      if (current()) { this.active = undefined; this.emit(); }
    }
  }
  dispose() { this.cancel(); this.listeners.clear(); this.adapter.dispose(); }
}
