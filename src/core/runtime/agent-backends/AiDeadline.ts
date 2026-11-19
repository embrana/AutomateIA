import { performance } from 'node:perf_hooks';

export class AiExecutionStopped extends Error {
  constructor(readonly outcome: 'cancelled' | 'timed_out' | 'budget_exceeded') {
    super('ai_execution_' + outcome);
  }
}

/** One absolute deadline for preflight, invocation, postflight and recovery. */
export class AiDeadline {
  private readonly controller = new AbortController();
  private readonly expiresAt: number;
  private readonly expiredOutcome: 'timed_out' | 'budget_exceeded';
  private readonly stopped: Promise<never>;
  private rejectStop!: (error: AiExecutionStopped) => void;
  private failure?: AiExecutionStopped;
  private readonly timer: ReturnType<typeof setTimeout>;
  private readonly onAbort = () => this.stop('cancelled');

  constructor(start: number, timeoutMs: number, remainingMs?: number, private readonly caller?: AbortSignal) {
    this.expiredOutcome = remainingMs !== undefined && remainingMs <= timeoutMs ? 'budget_exceeded' : 'timed_out';
    this.expiresAt = start + Math.min(timeoutMs, remainingMs ?? Infinity);
    this.stopped = new Promise<never>((_, reject) => { this.rejectStop = reject; });
    // A stop between bounded operations must not become an unhandled rejection.
    void this.stopped.catch(() => {});
    this.timer = setTimeout(() => this.stop(this.expiredOutcome), Math.max(0, this.expiresAt - performance.now()));
    caller?.addEventListener('abort', this.onAbort, { once: true });
    if (caller?.aborted) this.onAbort();
  }

  get signal(): AbortSignal { return this.controller.signal; }

  check(): void {
    if (this.caller?.aborted) this.stop('cancelled');
    if (performance.now() >= this.expiresAt) this.stop(this.expiredOutcome);
    if (this.failure) throw this.failure;
  }

  async run<T>(operation: () => T | Promise<T>): Promise<T> {
    this.check();
    const value = await Promise.race([Promise.resolve().then(() => { this.check(); return operation(); }), this.stopped]);
    this.check();
    return value;
  }

  dispose(): void {
    clearTimeout(this.timer);
    this.caller?.removeEventListener('abort', this.onAbort);
  }

  private stop(outcome: AiExecutionStopped['outcome']): void {
    if (this.failure) return;
    this.failure = new AiExecutionStopped(outcome);
    this.controller.abort();
    this.rejectStop(this.failure);
  }
}
