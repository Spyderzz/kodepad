/**
 * Judge0 CE Service
 *
 * Self-hosted code execution engine client.
 * Proxies code submissions to Judge0 CE, handles polling, and returns results.
 *
 * Judge0 API: https://github.com/judge0/judge0/blob/master/docs/api/submissions.md
 */

import { config } from '../lib/config.js';
import { logger } from '../lib/logger.js';
import { AppError } from '../middleware/errorHandler.js';
import { JUDGE0_LANGUAGE_IDS } from '@kodepad/shared';
import type { SupportedLanguage, ExecutionResult } from '@kodepad/shared';

// ─── Types ─────────────────────────────────────────────────

interface Judge0SubmissionRequest {
  source_code: string;
  language_id: number;
  stdin?: string;
  redirect_stderr_to_stdout?: boolean;
  enable_per_process_and_per_thread_time_limit?: boolean;
  enable_per_process_and_per_thread_memory_limit?: boolean;
  max_cpu_time_limit?: number;
  max_real_time_limit?: number;
  max_memory_limit?: number;
  max_stack_limit?: number;
  max_processes_and_or_threads?: number;
}

interface Judge0SubmissionResponse {
  token: string;
}

interface Judge0Status {
  id: number;
  description: string;
}

interface Judge0Result {
  stdout: string | null;
  stderr: string | null;
  compile_output: string | null;
  message: string | null;
  time: string | null;
  memory: number | null;
  exit_code: number | null;
  exit_signal: number | null;
  status: Judge0Status;
  token: string;
}

// ─── Helpers ────────────────────────────────────────────────

function getJudge0Headers(): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };

  if (config.judge0.auth_token) {
    headers['X-Auth-Token'] = config.judge0.auth_token;
  }

  return headers;
}

function buildJudge0Url(path: string): string {
  const base = config.judge0.url.replace(/\/+$/, '');
  return `${base}${path}`;
}

async function judge0Fetch<T>(path: string, options: RequestInit = {}): Promise<T> {
  const url = buildJudge0Url(path);
  const headers = { ...getJudge0Headers(), ...(options.headers as Record<string, string> ?? {}) };

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), config.judge0.timeout);

  try {
    const response = await fetch(url, {
      ...options,
      headers,
      signal: controller.signal,
    });

    if (!response.ok) {
      const errorBody = await response.text().catch(() => '');
      logger.error('Judge0 API error', {
        status: response.status,
        path,
        body: errorBody.slice(0, 500),
      });

      if (response.status === 401 || response.status === 403) {
        throw new AppError(502, 'JUDGE0_AUTH_ERROR', 'Judge0 authentication failed — check JUDGE0_AUTH_TOKEN');
      }

      // The upstream status travels in `details` so callers can tell a rejected
      // request from an unavailable service — `executeCode` needs it to recognise
      // a deployment that refuses `wait=true`.
      throw new AppError(
        502,
        'JUDGE0_ERROR',
        `Judge0 returned ${response.status}: ${response.statusText}`,
        { status: response.status, body: errorBody.slice(0, 200) },
      );
    }

    return (await response.json()) as T;
  } catch (err) {
    if (err instanceof AppError) throw err;

    if ((err as Error).name === 'AbortError') {
      throw new AppError(504, 'JUDGE0_TIMEOUT', `Judge0 request timed out after ${config.judge0.timeout}ms`);
    }

    logger.error('Judge0 connection error', { error: (err as Error).message });
    throw new AppError(502, 'JUDGE0_UNAVAILABLE', 'Judge0 is unavailable — check if the service is running');
  } finally {
    clearTimeout(timeoutId);
  }
}

function buildSubmission(
  language: SupportedLanguage,
  code: string,
  stdin?: string,
): Judge0SubmissionRequest {
  const languageId = JUDGE0_LANGUAGE_IDS[language];
  if (!languageId) {
    throw new AppError(400, 'UNSUPPORTED_LANGUAGE', `Language "${language}" is not supported`);
  }

  return {
    source_code: code,
    language_id: languageId,
    stdin: stdin || '',
    // ── Resource limits ──────────────────────────────────────
    // These bound what Judge0 allows a single submission to consume.
    // Without them, a malicious or buggy program could exhaust the
    // host (CPU, memory, fork bomb). Values are generous enough for
    // legitimate code while preventing resource exhaustion.
    enable_per_process_and_per_thread_time_limit: true,
    enable_per_process_and_per_thread_memory_limit: true,
    max_cpu_time_limit: 5,                            // seconds
    max_real_time_limit: 10,                           // seconds
    max_memory_limit: 262_144,                         // KB (256 MB)
    max_stack_limit: 65_536,                           // KB (64 MB)
    max_processes_and_or_threads: 30,                 // prevents fork bombs
  };
}

/** Map a finished Judge0 submission onto the shared result shape. */
function toExecutionResult(result: Judge0Result): ExecutionResult {
  // Compile output is folded into stdout: a compile error is what the user needs
  // to read, and the client renders one output pane.
  const stdout = [result.stdout ?? '', result.compile_output ?? '']
    .filter(Boolean)
    .join('\n') || null;

  return {
    stdout,
    stderr: result.stderr,
    exit_code: result.exit_code,
    time: result.time,
    memory: result.memory,
    status: result.status.description,
    token: result.token,
  };
}

// ─── Public API ─────────────────────────────────────────────

/**
 * Submit code to Judge0 and return immediately with a token.
 * Does NOT wait for execution to complete.
 */
export async function submitCode(
  language: SupportedLanguage,
  code: string,
  stdin?: string,
): Promise<string> {
  const body = buildSubmission(language, code, stdin);

  const result = await judge0Fetch<Judge0SubmissionResponse>(
    '/submissions?base64_encoded=false&wait=false',
    {
      method: 'POST',
      body: JSON.stringify(body),
    },
  );

  logger.debug('Judge0 submission created', { token: result.token, language });
  return result.token;
}

/**
 * Poll Judge0 for a submission result by token.
 * Returns null if still processing (status 1 or 2).
 */
export async function getSubmission(token: string): Promise<ExecutionResult | null> {
  // BUG-045 fix: URL-encode the token to prevent path traversal or URL breakage
  const result = await judge0Fetch<Judge0Result>(
    `/submissions/${encodeURIComponent(token)}?base64_encoded=false`,
    { method: 'GET' },
  );

  // Status 1 = In Queue, 2 = Processing — still waiting
  if (result.status.id === 1 || result.status.id === 2) {
    return null;
  }

  logger.debug('Judge0 submission completed', {
    token,
    status: result.status.description,
    time: result.time,
    memory: result.memory,
  });

  return toExecutionResult(result);
}

/**
 * Poll an existing submission until Judge0 reports a terminal status.
 *
 * The fallback path, for deployments that will not hold a request open.
 * Uses adaptive polling starting fast (100ms) and backing off up to 1000ms
 * to reduce turnaround latency on short-lived scripts.
 */
async function pollUntilComplete(token: string): Promise<ExecutionResult> {
  let pollInterval = 100; // start at 100ms for fast feedback
  const maxInterval = 1000;
  const startTime = Date.now();

  while (Date.now() - startTime < config.judge0.timeout) {
    const result = await getSubmission(token);
    if (result !== null) {
      return result;
    }

    await new Promise((resolve) => setTimeout(resolve, pollInterval));
    pollInterval = Math.min(Math.round(pollInterval * 1.5), maxInterval);
  }

  // Timeout — execution did not complete within the configured window
  throw new AppError(504, 'EXECUTION_TIMEOUT', `Code execution timed out after ${config.judge0.timeout}ms`);
}

/**
 * Set to false the first time Judge0 refuses `wait=true`.
 *
 * `wait` is gated by `ENABLE_WAIT_RESULT` in Judge0's own configuration, so a
 * deployment can reject it. Remembering the refusal costs one wasted request per
 * process instead of one per execution.
 */
let waitSupported = true;

/** Judge0 answers 4xx — not 5xx — when `wait=true` is disabled. */
function isWaitRejected(err: unknown): boolean {
  if (!(err instanceof AppError)) return false;
  const status = err.details?.status;
  return typeof status === 'number' && status >= 400 && status < 500;
}

/**
 * Submit code and return the finished result.
 *
 * Prefers `wait=true`, which holds the Judge0 request open until the sandbox
 * exits and answers with the result directly. Polling instead cost one POST plus
 * a GET every second — 10-20 extra HTTP round trips per run, each one also a
 * rate-limiter hit and a Redis lookup on our side — and it added up to a second
 * of latency after the code had already finished, since the result only surfaced
 * on the next tick of the poll.
 */
export async function executeCode(
  language: SupportedLanguage,
  code: string,
  stdin?: string,
): Promise<ExecutionResult> {
  if (waitSupported) {
    const body = buildSubmission(language, code, stdin);
    try {
      const result = await judge0Fetch<Judge0Result>(
        '/submissions?base64_encoded=false&wait=true',
        { method: 'POST', body: JSON.stringify(body) },
      );
      logger.debug('Judge0 synchronous submission completed', {
        token: result.token,
        status: result.status.description,
      });
      return toExecutionResult(result);
    } catch (err) {
      if (!isWaitRejected(err)) throw err;
      waitSupported = false;
      logger.warn('Judge0 rejected wait=true; polling for the rest of this process', {
        error: (err as Error).message,
      });
    }
  }

  return pollUntilComplete(await submitCode(language, code, stdin));
}
