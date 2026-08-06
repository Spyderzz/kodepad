/**
 * Execute API client — wraps the /api/v1/execute endpoints.
 */

import { apiPost, apiGet } from './api.ts';
import type { SupportedLanguage, ExecutionResult } from '@kodepad/shared';

const POLL_INTERVAL = 1000;   // 1 second between polls
const MAX_POLL_TIME = 30_000;  // 30 seconds max

/**
 * Submit code for execution and return immediately with a token.
 */
export async function submitCode(
  language: SupportedLanguage,
  code: string,
  stdin?: string,
  roomNanoid?: string,
): Promise<{ token: string }> {
  return apiPost<{ token: string }>('/execute', { language, code, stdin, room_nanoid: roomNanoid });
}

/**
 * Poll for an execution result by token.
 * Returns the ExecutionResult if complete, or null if still processing.
 */
export async function getResult(token: string): Promise<ExecutionResult | null> {
  const result = await apiGet<ExecutionResult>(`/execute/${token}`);
  // When the server returns "Processing", result fields are null
  if (result.status === 'Processing' || result.status === 'In Queue') {
    return null;
  }
  return result;
}

/**
 * Submit code and poll until execution completes or times out.
 * Returns the final ExecutionResult.
 */
export async function executeCode(
  language: SupportedLanguage,
  code: string,
  stdin?: string,
  roomNanoid?: string,
): Promise<ExecutionResult> {
  const { token } = await submitCode(language, code, stdin, roomNanoid);

  const maxAttempts = Math.floor(MAX_POLL_TIME / POLL_INTERVAL);
  let attempts = 0;

  while (attempts < maxAttempts) {
    const result = await getResult(token);
    if (result !== null) {
      return result;
    }
    attempts++;
    await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL));
  }

  return {
    token,
    status: 'Execution Timeout',
    stdout: null,
    stderr: 'Execution did not complete within the timeout period.',
    exit_code: null,
    time: null,
    memory: null,
  };
}
