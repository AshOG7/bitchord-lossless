import {
  BLACKLIST_ERROR_COOLDOWN_MS,
  BLACKLIST_PREVIEW_COOLDOWN_MS,
  UPSTREAM_HEADERS,
  UPSTREAM_TIMEOUT_MS
} from '../config.js';
import { InstancePool } from './instancePool.js';

export interface ValidationResult {
  valid: boolean;
  reason?: string;
  isPreview?: boolean;
}

export type ResponseValidator = (data: any, response: Response) => ValidationResult;

export async function fetchFromPool(
  pool: InstancePool,
  pathAndQuery: string,
  options: RequestInit = {},
  validator?: ResponseValidator
): Promise<{ data: any; instance: string }> {
  const candidates = pool.getActiveInstances();

  if (!candidates || candidates.length === 0) {
    throw new Error('All upstream instances are currently blacklisted or unavailable');
  }

  let lastError: Error | null = null;

  // Try at most two nodes simultaneously so a stalled primary does not block playback.
  const requestCandidate = async (candidate: string): Promise<{ data: any; instance: string }> => {
    const cleanBase = candidate.replace(/[/]+$/, '');
    const url = `${cleanBase}${pathAndQuery.startsWith('/') ? '' : '/'}${pathAndQuery}`;

    try {
      const timeoutSignal = AbortSignal.timeout(UPSTREAM_TIMEOUT_MS);
      const signal = options.signal
        ? AbortSignal.any([timeoutSignal, options.signal])
        : timeoutSignal;
      const headers = {
        ...UPSTREAM_HEADERS,
        ...(options.headers as Record<string, string> | undefined)
      };
      const response = await fetch(url, { ...options, headers, signal });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }

      const json = await response.json();
      if (validator) {
        const validation = validator(json, response);
        if (!validation.valid) {
          pool.markUnhealthy(
            cleanBase,
            validation.isPreview ? BLACKLIST_PREVIEW_COOLDOWN_MS : BLACKLIST_ERROR_COOLDOWN_MS
          );
          console.warn(`[Failover] Node ${cleanBase} rejected by validator (${validation.reason || 'unspecified'}).`);
          throw new Error(validation.reason || 'Validation failed');
        }
      }
      return { data: json, instance: cleanBase };
    } catch (err: any) {
      // Caller cancellation does not imply an unhealthy upstream node.
      if (!options.signal?.aborted) {
        if (!pool.isBlacklisted(cleanBase)) {
          pool.markUnhealthy(cleanBase, BLACKLIST_ERROR_COOLDOWN_MS);
        }
        console.warn(`[Failover] Node ${cleanBase} failed: ${err.message}.`);
      }
      lastError = err;
      throw err;
    }
  };

  for (let i = 0; i < candidates.length; i += 2) {
    try {
      return await Promise.any(candidates.slice(i, i + 2).map(requestCandidate));
    } catch {
      // Both attempted nodes failed: move on to the next pair.
    }
  }

  throw new Error(
    `All upstream candidates failed. Last error: ${lastError ? lastError.message : 'Unknown error'}`
  );
}
