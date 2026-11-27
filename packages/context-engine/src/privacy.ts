import path from 'node:path';
import { realpath } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import type { Source } from '../../core/src/contracts';

export function containsSecret(text: string): boolean {
  return /-----BEGIN (?:[A-Z ]*PRIVATE KEY|CERTIFICATE)-----|\b(?:sk-[a-zA-Z0-9_-]{16,}|gh[pousr]_[a-zA-Z0-9]{16,}|AKIA[A-Z0-9]{16})\b|\b(?:api[_-]?key|access[_-]?token|refresh[_-]?token|token|password|secret)\b["']?\s*[:=]\s*["']?[^\s"',;]{6,}/i.test(text);
}
function inside(root: string, file: string) {
  const relative = path.relative(root, file);
  return relative !== '' && relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative);
}
export function excluded(relative: string, extra: readonly string[] = []): boolean {
  const normalized = relative.replace(/\\/g, '/').toLowerCase();
  const parts = normalized.split('/');
  if (parts.some(p => /^(?:\.env(?:\..*)?|\.git|\.codex|\.agents|\.aws|\.ssh|\.azure|\.gcloud|\.kube|\.npmrc|\.pypirc|\.netrc|node_modules|dist|out|secrets?|credentials?)$/.test(p))) return true;
  if (/\.(?:pem|key|p12|pfx|sqlite|db)$|(?:^|\/)(?:id_rsa|id_ed25519|auth\.json|credentials(?:\.json)?)$/.test(normalized)) return true;
  return extra.some(item => {
    const prefix = item.replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/$/, '').toLowerCase();
    return prefix !== '' && (normalized === prefix || normalized.startsWith(prefix + '/'));
  });
}
export async function captureSource(input: {
  root: string; file: string; version: number; startLine: number; endLine: number;
  read: () => string; excludes?: readonly string[]; maxChars?: number;
}): Promise<Source | undefined> {
  const root = path.resolve(input.root); const file = path.resolve(input.file);
  if (!inside(root, file) || excluded(path.relative(root, file), input.excludes)) return;
  try {
    const [actualRoot, actualFile] = await Promise.all([realpath(root), realpath(file)]);
    if (!inside(actualRoot, actualFile) || excluded(path.relative(actualRoot, actualFile), input.excludes)) return;
  } catch { return; } // Fail closed for missing files and unsupported schemes.
  const text = input.read();
  if (!text.trim() || text.length > (input.maxChars ?? 16000) || containsSecret(text)) return;
  return {path:path.relative(root, file).replace(/\\/g, '/'), kind:'buffer', version:input.version,
    hash:createHash('sha256').update(text).digest('hex'), startLine:input.startLine, endLine:input.endLine,
    text, capturedAt:Date.now()};
}
