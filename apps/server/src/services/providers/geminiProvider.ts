/**
 * Gemini Provider Implementation
 */
import { GoogleGenAI } from '@google/genai';
import type { AiProviderClient, ProviderGenerateParams, ProviderStreamChunk } from './types.js';

export class GeminiProvider implements AiProviderClient {
  readonly provider = 'gemini' as const;
  private client: GoogleGenAI;

  constructor(apiKey: string) {
    if (!apiKey) {
      throw new Error('Gemini API key is required');
    }
    this.client = new GoogleGenAI({ apiKey });
  }

  async *generateStream(params: ProviderGenerateParams): AsyncIterable<ProviderStreamChunk> {
    const contents = params.prompt ?? '';
    const config: Record<string, unknown> = {
      temperature: params.temperature ?? 0.3,
      maxOutputTokens: params.maxOutputTokens ?? 2048,
    };

    if (params.systemInstruction) {
      config.systemInstruction = params.systemInstruction;
    }

    if (params.tools && params.tools.length > 0) {
      config.tools = [{
        functionDeclarations: params.tools.map((t) => ({
          name: t.name,
          description: t.description,
          parameters: t.parameters,
        })),
      }];
    }

    const responseStream = await this.client.models.generateContentStream({
      model: params.model,
      contents,
      config,
    });

    for await (const chunk of responseStream) {
      if (params.signal?.aborted) {
        break;
      }

      const totalTokens = chunk.usageMetadata?.totalTokenCount;
      const functionCalls = chunk.functionCalls?.map((fc) => ({
        name: fc.name ?? '',
        args: (fc.args ?? {}) as Record<string, unknown>,
      }));

      yield {
        text: chunk.text ?? undefined,
        functionCalls: functionCalls && functionCalls.length > 0 ? functionCalls : undefined,
        usageMetadata: typeof totalTokens === 'number' && totalTokens > 0 ? { totalTokenCount: totalTokens } : undefined,
      };
    }
  }

  async validateKey(apiKey: string): Promise<boolean> {
    try {
      const testClient = new GoogleGenAI({ apiKey });
      const res = await testClient.models.generateContent({
        model: 'gemini-2.0-flash',
        contents: 'Hi',
        config: { maxOutputTokens: 5 },
      });
      return Boolean(res.text);
    } catch {
      return false;
    }
  }
}
