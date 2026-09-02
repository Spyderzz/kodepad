/**
 * Execute API client — wraps the /api/v1/execute endpoints.
 */

import { apiPost, apiGet } from './api.ts';
import type { SupportedLanguage, ExecutionResult } from '@kodepad/shared';

const MAX_POLL_TIME = 30_000;  // 30 seconds max

/** Statuses Judge0 reports for a submission that has not finished yet. */
const PENDING_STATUSES = ['Processing', 'In Queue'];

/**
 * Submit code for execution.
 *
 * The server holds the request open until the sandbox exits, so this normally
 * answers with the finished result. A deployment that will not wait answers with
 * a pending status and a token instead, which is what `runCode` polls on.
 */
export async function submitCode(
  language: SupportedLanguage,
  code: string,
  stdin?: string,
  roomNanoid?: string,
): Promise<ExecutionResult> {
  return apiPost<ExecutionResult>('/execute', { language, code, stdin, room_nanoid: roomNanoid });
}

/**
 * Poll for an execution result by token.
 * Returns the ExecutionResult if complete, or null if still processing.
 */
export async function getResult(token: string): Promise<ExecutionResult | null> {
  const result = await apiGet<ExecutionResult>(`/execute/${token}`);
  // When the server returns "Processing", result fields are null
  if (PENDING_STATUSES.includes(result.status)) {
    return null;
  }
  return result;
}

/**
 * Run code and return the final result.
 *
 * The submit response usually carries the result already; polling is the fallback
 * for a server that answered with a token before the sandbox finished.
 * Employs adaptive polling (100ms -> 1000ms) to minimize wait on fast runs.
 */
export async function executeCode(
  language: SupportedLanguage,
  code: string,
  stdin?: string,
  roomNanoid?: string,
): Promise<ExecutionResult> {
  const submitted = await submitCode(language, code, stdin, roomNanoid);
  if (!PENDING_STATUSES.includes(submitted.status)) {
    return submitted;
  }

  const { token } = submitted;
  let pollInterval = 100; // start fast
  const maxInterval = 1000;
  const startTime = Date.now();

  while (Date.now() - startTime < MAX_POLL_TIME) {
    await new Promise((resolve) => setTimeout(resolve, pollInterval));
    const result = await getResult(token);
    if (result !== null) {
      return result;
    }
    pollInterval = Math.min(Math.round(pollInterval * 1.5), maxInterval);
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
