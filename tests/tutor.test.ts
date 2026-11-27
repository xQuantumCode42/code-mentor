import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Tutor } from '../packages/tutor/src/tutor';
import type { AIAdapter, AIEvent, AIRequest } from '../packages/core/src/contracts';

class FakeAdapter implements AIAdapter {
  requests: AIRequest[] = [];
  cancelled = 0;
  response = '先釐清哪些錯誤可以安全重試，以及操作是否具備冪等性。';
  gate?: Promise<void>;
  async *generate(request: AIRequest): AsyncIterable<AIEvent> {
    this.requests.push(request);
    if (this.gate) await this.gate;
    yield { type: 'delta', text: this.response };
    yield { type: 'done' };
  }
  async cancel() { this.cancelled++; }
  dispose() {}
}

test('new task starts concept and mode changes preserve discussion', async () => {
  const adapter = new FakeAdapter(); const tutor = new Tutor(adapter);
  await tutor.send('我要學重試', undefined);
  const id = tutor.state.id;
  tutor.setMode('scaffold'); tutor.setMode('solution'); tutor.setMode('concept');
  assert.equal(tutor.state.id, id);
  assert.equal(tutor.state.mode, 'concept');
  assert.equal(tutor.state.messages.length, 2);
  assert.equal(adapter.requests[0]?.mode, 'concept');
});

test('late solution stream cannot enter concept or retained history', async () => {
  let release!: () => void;
  const adapter = new FakeAdapter(); adapter.response = 'function retry() { return 1; }';
  adapter.gate = new Promise(resolve => { release = resolve; });
  const tutor = new Tutor(adapter); tutor.setMode('solution');
  const pending = tutor.send('提供參考', undefined);
  tutor.setMode('concept'); release(); await pending;
  assert.equal(tutor.state.answer, '');
  assert.equal(tutor.state.status, 'idle');
  assert.equal(tutor.state.messages.filter(x => x.role === 'assistant').length, 0);
});

test('concept buffers split code and refuses it before any answer is published', async () => {
  const adapter = new FakeAdapter(); adapter.response = '可以這樣寫：\n```ts\nconst answer = 42;\n```';
  const tutor = new Tutor(adapter); const seen: string[] = [];
  tutor.subscribe(state => seen.push(state.answer));
  await tutor.send('直接代寫', undefined);
  assert.ok(seen.every(text => !text.includes('const answer')));
  assert.equal(tutor.state.status, 'blocked');
});

test('cancelled request cannot publish late data and a new request can succeed', async () => {
  let release!: () => void; const adapter = new FakeAdapter();
  adapter.gate = new Promise(resolve => { release = resolve; });
  const tutor = new Tutor(adapter); const pending = tutor.send('問題', undefined);
  tutor.cancel(); release(); await pending;
  assert.equal(tutor.state.answer, '');
  adapter.gate = undefined; await tutor.send('再試一次', undefined);
  assert.equal(tutor.state.status, 'complete');
});

test('scaffold lacking a core TODO is blocked', async () => {
  const adapter = new FakeAdapter(); adapter.response = 'function retry() { return 42; }';
  const tutor = new Tutor(adapter); tutor.setMode('scaffold');
  await tutor.send('骨架', undefined);
  assert.equal(tutor.state.status, 'blocked');
});

test('history sent to concept excludes previous implementation answers', async () => {
  const adapter = new FakeAdapter(); const tutor = new Tutor(adapter);
  tutor.setMode('solution'); adapter.response = 'const answer = 42;';
  await tutor.send('參考', undefined); tutor.setMode('concept');
  adapter.response = '先想清楚終止條件。'; await tutor.send('繼續引導', undefined);
  assert.ok(!JSON.stringify(adapter.requests[1]?.history).includes('const answer'));
  assert.equal(tutor.state.messages.length, 4);
});
