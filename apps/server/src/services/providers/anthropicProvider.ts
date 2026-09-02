/**
 * Anthropic Provider Implementation (for BYO Anthropic keys)
 *
 * Calls Anthropic's Messages API (https://api.anthropic.com/v1/messages) with streaming SSE.
 */
import type { AiProviderClient, ProviderGenerateParams, ProviderStreamChunk } from './types.js';

export class AnthropicProvider implements AiProviderClient {
  readonly provider = 'anthropic' as const;
  private apiKey: string;
  private baseUrl = 'https://api.anthropic.com/v1';

  constructor(apiKey: string) {
    if (!apiKey) {
      throw new Error('Anthropic API key is required');
    }
    this.apiKey = apiKey;
  }

  async *generateStream(params: ProviderGenerateParams): AsyncIterable<ProviderStreamChunk> {
    const payload: Record<string, unknown> = {
      model: params.model,
      max_tokens: params.maxOutputTokens ?? 2048,
      temperature: params.temperature ?? 0.3,
      messages: [{ role: 'user', content: params.prompt ?? '' }],
      stream: true,
    };

    if (params.systemInstruction) {
      payload.system = params.systemInstruction;
    }

    if (params.stop) {
      payload.stop_sequences = params.stop;
    }

    if (params.tools && params.tools.length > 0) {
      payload.tools = params.tools.map((t) => ({
        name: t.name,
        description: t.description ?? '',
        input_schema: t.parameters ?? { type: 'object', properties: {} },
      }));
    }

    const response = await fetch(`${this.baseUrl}/messages`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': this.apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify(payload),
      signal: params.signal,
    });

    if (!response.ok) {
      const errBody = await response.text();
      const err = new Error(`Anthropic API error (${response.status}): ${errBody}`);
      (err as unknown as Record<string, unknown>).status = response.status;
      throw err;
    }

    if (!response.body) {
      return;
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';
    let totalTokens = 0;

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

          try {
            const parsed = JSON.parse(dataStr);
            if (parsed.type === 'content_block_delta') {
              const text = parsed.delta?.text;
              if (text) {
                yield { text };
              }
            } else if (parsed.type === 'message_delta') {
              if (parsed.usage?.output_tokens) {
                totalTokens += parsed.usage.output_tokens;
              }
            } else if (parsed.type === 'message_start') {
              if (parsed.message?.usage?.input_tokens) {
                totalTokens += parsed.message.usage.input_tokens;
              }
            } else if (parsed.type === 'message_stop') {
              yield {
                usageMetadata: totalTokens > 0 ? { totalTokenCount: totalTokens } : undefined,
              };
            }
          } catch {
            // Ignore parse errors on SSE frame boundary
          }
        }
      }
    } finally {
      reader.releaseLock();
    }
  }

  async validateKey(apiKey: string): Promise<boolean> {
    try {
      const response = await fetch(`${this.baseUrl}/messages`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model: 'claude-3-5-haiku-20241022',
          max_tokens: 5,
          messages: [{ role: 'user', content: 'Hi' }],
        }),
      });
      return response.status !== 401 && response.status !== 403;
    } catch {
      return false;
    }
  }
}
