import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { TaskStore } from '../packages/storage/src/store';
import { createTask } from '../packages/tutor/src/tutor';

test('SQLite recovers a task, isolates workspaces, marks interrupted generation and clears', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'mentor-store-'));
  try {
    const file = path.join(dir, 'learning.sqlite');
    let store = await TaskStore.open(file);
    const task = createTask(); task.goal = 'Retry'; task.status = 'generating';
    store.save('workspace-a', task); await store.flush(); store.close();
    store = await TaskStore.open(file);
    assert.equal(store.load('workspace-b'), undefined);
    assert.equal(store.load('workspace-a')?.goal, 'Retry');
    assert.equal(store.load('workspace-a')?.status, 'interrupted');
    store.clear('workspace-a'); await store.flush(); store.close();
    store = await TaskStore.open(file); assert.equal(store.load('workspace-a'), undefined); store.close();
  } finally { await rm(dir, {recursive: true, force: true}); }
});
