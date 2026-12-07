import { z } from 'zod';
import { captureAiContext } from '../agent-backends/AiContext.js';
import { assertPlanningInputsCurrent } from './PlanningInputGuard.js';
import { PhaseInputReferenceSchema, PhaseVerificationProfileSchema } from './PhaseVerification.js';

/** The expected digest comes from the host's reviewed configuration, never from the loaded file. */
export const VerificationProfileFileSchema = z.strictObject({
  ref: PhaseInputReferenceSchema,
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
});
export const VerificationProfileSourceSchema = z.union([PhaseVerificationProfileSchema, VerificationProfileFileSchema]);
export type VerificationProfileSource = z.infer<typeof VerificationProfileSourceSchema>;

export async function captureVerificationProfileFile(root: string, value: z.infer<typeof VerificationProfileFileSchema>, signal?: AbortSignal) {
  const pin = VerificationProfileFileSchema.parse(value);
  const cancelled = () => { if (signal?.aborted) throw new Error('planning_progress_cancelled'); };
  cancelled();
  const snapshot = await captureAiContext(root, [pin.ref], 4 * 1024 * 1024, cancelled);
  const entry = snapshot.entries[0];
  if (entry.sha256 !== pin.sha256) throw new Error('verification_profile_digest_mismatch');
  const profile = PhaseVerificationProfileSchema.parse(JSON.parse(entry.content));
  assertPlanningInputsCurrent([snapshot], [], signal);
  return { profile, snapshot, binding: { ref: entry.path, sha256: entry.sha256, profile_id: profile.profile_id } };
}
