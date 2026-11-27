import { randomUUID } from 'node:crypto';
import type { Snapshot, Source } from '../../core/src/contracts';

/** Local selection index only. No semantic inference or model calls. */
export class ContextEngine {
  snapshot?: Snapshot;
  stale = false;
  markDirty() { if (this.snapshot) this.stale = true; }
  clear() { this.snapshot = undefined; this.stale = false; }
  update(source: Source): Snapshot {
    const old = this.snapshot?.source;
    if (old && old.path === source.path && old.hash === source.hash && old.version === source.version && old.startLine === source.startLine && old.endLine === source.endLine) {
      this.stale = false; return this.snapshot!;
    }
    const frozen = Object.freeze({...source});
    this.snapshot = Object.freeze({id:randomUUID(), createdAt:Date.now(), source:frozen, analysis:'local-index' as const});
    this.stale = false; return this.snapshot;
  }
}
