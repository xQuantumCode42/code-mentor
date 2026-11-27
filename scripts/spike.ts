import path from 'node:path';
import { mkdir } from 'node:fs/promises';
import { CodexAdapter, supportedVersion } from '../packages/ai-adapters/src/codex';

async function main() {
  const home = path.resolve('.spike/profile');
  await mkdir(home,{recursive:true});
  const executable = process.env.CODEMENTOR_CODEX_PATH || 'codex';
  const adapter = new CodexAdapter({executable,home});
  try {
    const account = await adapter.account();
    console.log(JSON.stringify({version:supportedVersion,initialize:'passed',accountRead:'passed',authentication:account,modelCalls:0,permissions:'not evaluated'},null,2));
  } finally { adapter.dispose(); }
}
main().catch(() => { console.error('Spike failed: executable/version/profile/initialize. No provider diagnostics printed.'); process.exitCode=1; });
