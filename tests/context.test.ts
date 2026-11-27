import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, symlink, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { captureSource, containsSecret } from '../packages/context-engine/src/privacy';
import { ContextEngine } from '../packages/context-engine/src/context';

test('rejects excluded files, outside paths and unsaved secrets before reading', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'mentor-'));
  try {
    let reads = 0;
    const capture = (name: string, text = 'safe') => captureSource({root, file: path.join(root, name), version: 2, startLine: 1, endLine: 1, read: () => { reads++; return text; }});
    assert.equal(await capture('.env.local'), undefined);
    assert.equal(await capture('.npmrc'), undefined);
    assert.equal(await capture('../outside.ts'), undefined);
    assert.equal(reads, 0);
    await writeFile(path.join(root, 'main.ts'), 'old');
    assert.equal(await capture('main.ts', 'const api_key = "synthetic-secret-value"'), undefined);
    const result = await capture('main.ts', 'new unsaved buffer');
    assert.equal(result?.text, 'new unsaved buffer'); assert.equal(result?.version, 2);
    assert.equal(result?.kind, 'buffer'); assert.equal(result?.path, 'main.ts');
  } finally { await rm(root, {recursive: true, force: true}); }
});

test('directory symlink cannot escape workspace', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'mentor-'));
  const outside = await mkdtemp(path.join(tmpdir(), 'mentor-outside-'));
  try {
    await writeFile(path.join(outside, 'source.ts'), 'private');
    await symlink(outside, path.join(root, 'linked'), 'junction');
    let read = false;
    const source = await captureSource({root, file: path.join(root, 'linked/source.ts'), version: 1, startLine: 1, endLine: 1, read: () => { read = true; return 'private'; }});
    assert.equal(source, undefined); assert.equal(read, false);
  } finally { await rm(root, {recursive: true, force: true}); await rm(outside, {recursive: true, force: true}); }
});

test('local snapshots skip unchanged input and preserve immutable versions', async () => {
  const engine = new ContextEngine();
  const source = {path:'main.ts', kind:'buffer' as const, hash:'one', version:1, startLine:1, endLine:1, text:'old', capturedAt:1};
  const first = engine.update(source);
  assert.equal(engine.update({...source}), first);
  engine.markDirty(); assert.equal(engine.stale, true);
  const second = engine.update({...source, hash:'two', version:2, text:'new'});
  assert.notEqual(first?.id, second?.id); assert.equal(first?.source.version, 1);
  assert.equal(engine.stale, false); assert.ok(Object.isFrozen(second));
});

test('secret detector handles private keys and credential assignments', () => {
  assert.equal(containsSecret('-----BEGIN PRIVATE KEY-----'), true);
  assert.equal(containsSecret('token: synthetic-credential-value'), true);
  assert.equal(containsSecret('先討論 timeout 與上限。'), false);
});
