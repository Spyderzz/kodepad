/**
 * Provider Layer Index
 */
export * from './types.js';
export * from './geminiProvider.js';
export * from './groqProvider.js';
export * from './openrouterProvider.js';
export * from './openaiProvider.js';
export * from './anthropicProvider.js';

import type { AiProvider } from '@kodepad/shared';
import type { AiProviderClient } from './types.js';
import { GeminiProvider } from './geminiProvider.js';
import { GroqProvider } from './groqProvider.js';
import { OpenRouterProvider } from './openrouterProvider.js';
import { OpenAIProvider } from './openaiProvider.js';
import { AnthropicProvider } from './anthropicProvider.js';

export function createProviderClient(provider: AiProvider, apiKey: string): AiProviderClient {
  switch (provider) {
    case 'gemini':
      return new GeminiProvider(apiKey);
    case 'groq':
      return new GroqProvider(apiKey);
    case 'openrouter':
      return new OpenRouterProvider(apiKey);
    case 'openai':
      return new OpenAIProvider(apiKey);
    case 'anthropic':
      return new AnthropicProvider(apiKey);
    default:
      throw new Error(`Unsupported AI provider: ${provider}`);
  }
}
