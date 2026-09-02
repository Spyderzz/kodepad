/**
 * OpenRouter Provider Implementation
 *
 * Calls OpenRouter's OpenAI-compatible API endpoint (https://openrouter.ai/api/v1/chat/completions)
 * with streaming SSE response handling, token usage tracking, and tool calling support.
 */
import type { AiProviderClient, ProviderGenerateParams, ProviderStreamChunk } from './types.js';

export class OpenRouterProvider implements AiProviderClient {
  readonly provider = 'openrouter' as const;
  private apiKey: string;
  private baseUrl = 'https://openrouter.ai/api/v1';

  constructor(apiKey: string) {
    if (!apiKey) {
      throw new Error('OpenRouter API key is required');
    }
    this.apiKey = apiKey;
  }

  async *generateStream(params: ProviderGenerateParams): AsyncIterable<ProviderStreamChunk> {
    const messages: Array<{ role: 'system' | 'user'; content: string }> = [];

    if (params.systemInstruction) {
      messages.push({ role: 'system', content: params.systemInstruction });
    }

    if (params.prompt) {
      messages.push({ role: 'user', content: params.prompt });
    }

    const payload: Record<string, unknown> = {
      model: params.model,
      messages,
      temperature: params.temperature ?? 0.3,
      max_tokens: params.maxOutputTokens ?? 2048,
      stream: true,
      stream_options: { include_usage: true },
    };

    if (params.stop) {
      payload.stop = params.stop;
    }

    if (params.tools && params.tools.length > 0) {
      payload.tools = params.tools.map((t) => ({
        type: 'function',
        function: {
          name: t.name,
          description: t.description ?? '',
          parameters: t.parameters ?? { type: 'object', properties: {} },
        },
      }));
    }

    const response = await fetch(`${this.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.apiKey}`,
        'HTTP-Referer': 'https://kodepad.ar07xd.com',
        'X-Title': 'Kodepad',
      },
      body: JSON.stringify(payload),
      signal: params.signal,
    });

    if (!response.ok) {
      const errBody = await response.text();
      const err = new Error(`OpenRouter API error (${response.status}): ${errBody}`);
      (err as unknown as Record<string, unknown>).status = response.status;
      throw err;
    }

    if (!response.body) {
      return;
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';

    try {
      while (true) {
        if (params.signal?.aborted) break;

        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';

        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed || !trimmed.startsWith('data:')) continue;
          const dataStr = trimmed.slice(5).trim();
          if (dataStr === '[DONE]') continue;

          try {
            const parsed = JSON.parse(dataStr);
            const choice = parsed.choices?.[0];
            const delta = choice?.delta;
            const text = delta?.content ?? undefined;

            let functionCalls: Array<{ name: string; args: Record<string, unknown> }> | undefined;
            if (delta?.tool_calls && Array.isArray(delta.tool_calls)) {
              functionCalls = delta.tool_calls.map((tc: { function?: { name?: string; arguments?: string } }) => {
                let argsObj = {};
                try {
                  if (tc.function?.arguments) {
                    argsObj = JSON.parse(tc.function.arguments);
                  }
                } catch {
                  // Partial streaming arguments
                }
                return {
                  name: tc.function?.name ?? '',
                  args: argsObj,
                };
              });
            }

            const totalTokens = parsed.usage?.total_tokens;

            yield {
              text,
              functionCalls,
              usageMetadata: typeof totalTokens === 'number' && totalTokens > 0 ? { totalTokenCount: totalTokens } : undefined,
            };
          } catch {
            // Ignore malformed JSON chunks in stream
          }
        }
      }
    } finally {
      reader.releaseLock();
    }
  }

  async validateKey(apiKey: string): Promise<boolean> {
    try {
      const response = await fetch(`${this.baseUrl}/models`, {
        headers: {
          Authorization: `Bearer ${apiKey}`,
        },
      });
      return response.ok;
    } catch {
      return false;
    }
  }
}
