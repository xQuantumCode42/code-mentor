export type Mode = 'concept' | 'scaffold' | 'solution';
export type Status = 'idle' | 'generating' | 'complete' | 'cancelled' | 'blocked' | 'error' | 'interrupted';
export interface Source {
  path: string; kind: 'buffer'; hash: string; version: number;
  startLine: number; endLine: number; text: string; capturedAt: number;
}
export interface Snapshot { id: string; createdAt: number; source: Readonly<Source>; analysis: 'local-index'; }
export interface Message { role: 'user' | 'assistant'; text: string; mode: Mode; createdAt: number; source?: Omit<Source, 'text'>; }
export interface TaskState {
  id: string; goal: string; mode: Mode; modeRevision: number; messages: Message[];
  answer: string; status: Status; error?: string;
}
export interface AIRequest {
  requestId: string; taskId: string; mode: Mode; message: string;
  history: readonly Message[]; source?: Source; snapshotId?: string;
}
export type AIEvent = {type:'delta'; text:string} | {type:'done'};
export interface AIAdapter {
  generate(request: AIRequest): AsyncIterable<AIEvent>;
  cancel(requestId: string): Promise<void>;
  dispose(): void;
}
export function isMode(value: unknown): value is Mode {
  return value === 'concept' || value === 'scaffold' || value === 'solution';
}
