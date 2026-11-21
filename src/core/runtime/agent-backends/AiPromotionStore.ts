import { promises as fs } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { RuntimeStore } from '../../../storage/fs/RuntimeStore.js';
import { resolveAiPath, sha256 } from './AiContext.js';
import { canonicalJson } from './AiPromotionIdentity.js';
import { sanitizeAiDiagnostic } from './sanitize-ai-diagnostic.js';
import {
  AiPromotionDecisionSchema, AiPromotionRevocationSchema, PromotionIdSchema, PromotionEvidenceRefSchema,
  AiPromotionError, type AiPromotionDecision, type PromotionEvidenceRef,
} from './ai-promotion-contracts.js';

const MAX_BYTES = 4_194_304;
export class AiPromotionStore {
  constructor(readonly workspaceRoot: string, private readonly options: { secrets?: string[]; clock?: () => Date } = {}) {}
  now(): Date { return this.options.clock?.() ?? new Date(); }
  async root(): Promise<string> { return fs.realpath(this.workspaceRoot); }
  private ref(kind: 'decisions' | 'revocations', id: string): string {
    PromotionIdSchema.parse(id);
    const runtime = new RuntimeStore().getAiGovernanceRoot(this.workspaceRoot);
    return path.relative(this.workspaceRoot, path.join(runtime, kind, id + '.json')).split(path.sep).join('/');
  }
  private assertSanitized(value: unknown): void {
    if (canonicalJson(sanitizeAiDiagnostic(value, this.options.secrets ?? [])) !== canonicalJson(value)) throw new AiPromotionError('promotion_sensitive_data');
  }
  /** Bounded file reads, including a growth check; does not follow an external symlink. */
  async readBytes(ref: string): Promise<Buffer> {
    const filename = await resolveAiPath(this.workspaceRoot, ref);
    const handle = await fs.open(filename, 'r');
    try {
      const stat = await handle.stat();
      if (!stat.isFile() || stat.size > MAX_BYTES) throw new AiPromotionError('promotion_invalid_file');
      const buffer = Buffer.alloc(Math.min(MAX_BYTES + 1, stat.size + 1));
      let size = 0;
      while (size < buffer.length) {
        const { bytesRead } = await handle.read(buffer, size, buffer.length - size, size);
        if (!bytesRead) break;
        size += bytesRead;
      }
      if (size > stat.size || size > MAX_BYTES) throw new AiPromotionError('promotion_invalid_file');
      return buffer.subarray(0, size);
    } finally { await handle.close(); }
  }
  async readEvidence<T>(ref: PromotionEvidenceRef, schema: z.ZodType<T>): Promise<T> {
    PromotionEvidenceRefSchema.parse(ref);
    const bytes = await this.readBytes(ref.path);
    if (bytes.length !== ref.size_bytes || sha256(bytes) !== ref.sha256) throw new AiPromotionError('promotion_evidence_changed');
    const value: unknown = JSON.parse(bytes.toString('utf8'));
    this.assertSanitized(value);
    return schema.parse(value);
  }
  async describeEvidence(ref: string): Promise<PromotionEvidenceRef> {
    const bytes = await this.readBytes(ref);
    this.assertSanitized(JSON.parse(bytes.toString('utf8')));
    return PromotionEvidenceRefSchema.parse({ path: ref, sha256: sha256(bytes), size_bytes: bytes.length });
  }
  async readDecision(id: string): Promise<AiPromotionDecision> {
    const value = AiPromotionDecisionSchema.parse(JSON.parse((await this.readBytes(this.ref('decisions', id))).toString('utf8')));
    if (value.id !== id) throw new AiPromotionError('promotion_identity_mismatch');
    this.assertSanitized(value);
    return value;
  }
  async isRevoked(id: string): Promise<boolean> {
    try {
      // Any marker, even malformed, blocks. Never interpret a future timestamp as permission.
      await this.readBytes(this.ref('revocations', id));
      return true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
      throw error;
    }
  }
  async saveDecision(input: unknown): Promise<AiPromotionDecision> {
    const decision = AiPromotionDecisionSchema.parse(input);
    if (decision.workspace_root !== await this.root()) throw new AiPromotionError('promotion_workspace_mismatch');
    await this.publish(this.ref('decisions', decision.id), decision);
    return decision;
  }
  async revoke(id: string, actor: string, reason: string): Promise<void> {
    await this.readDecision(id);
    const value = AiPromotionRevocationSchema.parse({ schema_version: '1', decision_id: id, actor, reason, revoked_at: this.now().toISOString() });
    await this.publish(this.ref('revocations', id), value);
  }
  private async publish(ref: string, value: unknown): Promise<void> {
    this.assertSanitized(value);
    const content = canonicalJson(value) + '\n';
    if (Buffer.byteLength(content) > MAX_BYTES) throw new AiPromotionError('promotion_invalid_file');
    const filename = await resolveAiPath(this.workspaceRoot, ref);
    await fs.mkdir(path.dirname(filename), { recursive: true });
    await resolveAiPath(this.workspaceRoot, ref);
    const temporary = filename + '.' + randomUUID() + '.tmp';
    const handle = await fs.open(temporary, 'wx', 0o600);
    try {
      await handle.writeFile(content); await handle.sync(); await handle.close();
      // Hard-link publication is atomic and never replaces an existing decision.
      // Filesystems without hard links fail closed; do not fall back to overwrite/rename.
      try { await fs.link(temporary, filename); } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
        const existing = JSON.parse((await this.readBytes(ref)).toString('utf8'));
        if (canonicalJson(existing) !== canonicalJson(value)) throw new AiPromotionError('promotion_id_conflict');
      }
    } finally { await handle.close().catch(() => {}); await fs.rm(temporary, { force: true }); }
  }
}
