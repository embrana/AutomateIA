import { afterEach, describe, expect, it, vi } from 'vitest';
import { OpenAICompatibleAgentBackend } from '../../../src/core/runtime/agent-backends/backends/OpenAICompatibleAgentBackend.js';

describe('OpenAI-compatible caller cancellation', () => {
  afterEach(() => vi.restoreAllMocks());

  it('aborts the HTTP request when the caller cancels and does not serialize the signal', async () => {
    const controller = new AbortController();
    let captured!: RequestInit;
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
      captured = init!;
      return new Promise((_resolve, reject) => {
        init!.signal!.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true });
      });
    });
    const pending = new OpenAICompatibleAgentBackend().invoke(
      { mode: 'openai_compatible', base_url: 'https://example.invalid', model: 'test', timeout_ms: 1000 },
      {
        agent_name: 'planning_agent', backend_name: 'test', mode: 'openai_compatible',
        workspace_root: process.cwd(), input_refs: [], task_prompt: 'Return JSON', signal: controller.signal,
        constraints: { canReadJira: false, canEditSpecs: false, canEditCode: false, canRunValidation: false, canCommentJira: false, canArchive: false },
      }
    );
    const rejected = expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    controller.abort();
    await rejected;
    expect(captured.signal!.aborted).toBe(true);
    expect(JSON.parse(captured.body as string)).not.toHaveProperty('signal');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
