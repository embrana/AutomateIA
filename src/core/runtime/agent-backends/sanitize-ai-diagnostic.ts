import type { AgentBackendRoutingConfig } from './config.js';

export function configuredAiSecrets(config: AgentBackendRoutingConfig | undefined): string[] {
  return Object.values(config?.backends ?? {}).flatMap(backend => [
    backend.api_key, backend.access_token,
    backend.api_key_env ? process.env[backend.api_key_env] : undefined,
    backend.access_token_env ? process.env[backend.access_token_env] : undefined,
    ...Object.entries(backend.headers ?? {}).filter(([key]) => /authorization|token|key|secret/i.test(key))
      .flatMap(([, value]) => [value, value.replace(/^Bearer\s+/i, '')]),
  ]).filter((value): value is string => Boolean(value));
}

/** Redact known values even when embedded in free text, in addition to labeled secrets. */
export function sanitizeAiDiagnostic(value: unknown, secrets: readonly string[] = []): unknown {
  if (Array.isArray(value)) return value.map(item => sanitizeAiDiagnostic(item, secrets));
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [
      sanitizeAiDiagnostic(key, secrets) as string, /^(?:authorization|api[_-]?key|access[_-]?token|password|secret)$/i.test(key)
        ? '[REDACTED]' : sanitizeAiDiagnostic(item, secrets),
    ]));
  }
  if (typeof value === 'string') {
    const redacted = [...new Set(secrets)].filter(Boolean).sort((a, b) => b.length - a.length)
      .reduce((text, secret) => text.split(secret).join('[REDACTED]'), value);
    return redacted
      .replace(/\bBearer\s+[^\s"'<>]+/gi, 'Bearer [REDACTED]')
      .replace(/\b(api[_-]?key|access[_-]?token|password|secret)\s*[:=]\s*["']?[^\s"',;]+/gi, '$1=[REDACTED]');
  }
  return value;
}
