/**
 * Groq Provider Implementation
 */
import Groq from 'groq-sdk';
import type { AiProviderClient, ProviderGenerateParams, ProviderStreamChunk } from './types.js';

export class GroqProvider implements AiProviderClient {
  readonly provider = 'groq' as const;
  private client: Groq;

  constructor(apiKey: string) {
    if (!apiKey) {
      throw new Error('Groq API key is required');
    }
    this.client = new Groq({ apiKey });
  }

  async *generateStream(params: ProviderGenerateParams): AsyncIterable<ProviderStreamChunk> {
    const messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [];

    if (params.systemInstruction) {
      messages.push({ role: 'system', content: params.systemInstruction });
    }

    if (params.prompt) {
      messages.push({ role: 'user', content: params.prompt });
    }

    const stream = await this.client.chat.completions.create({
      model: params.model,
      messages,
      temperature: params.temperature ?? 0.2,
      max_tokens: params.maxOutputTokens ?? 96,
      stop: params.stop ?? ['```', '\n\n\n'],
      stream: true,
    });

    for await (const chunk of stream) {
      if (params.signal?.aborted) {
        break;
      }

      const totalTokens = chunk.x_groq?.usage?.total_tokens;
      const text = chunk.choices[0]?.delta?.content ?? undefined;

      yield {
        text,
        usageMetadata: typeof totalTokens === 'number' && totalTokens > 0 ? { totalTokenCount: totalTokens } : undefined,
      };
    }
  }

  async validateKey(apiKey: string): Promise<boolean> {
    try {
      const testClient = new Groq({ apiKey });
      const res = await testClient.chat.completions.create({
        model: 'llama3-70b-8192',
        messages: [{ role: 'user', content: 'Hi' }],
        max_tokens: 5,
      });
      return Boolean(res.choices[0]?.message?.content);
    } catch {
      return false;
    }
  }
}
