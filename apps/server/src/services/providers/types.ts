/**
 * AI Provider Types & Normalized Client Interface
 *
 * Defines standard parameters and streaming chunk shapes across providers:
 * - Gemini
 * - Groq
 * - OpenRouter (supports free models like Nemotron, DeepSeek, MiniMax)
 * - OpenAI (BYO)
 * - Anthropic (BYO)
 */
import type { AiProvider } from '@kodepad/shared';

export interface ProviderToolDeclaration {
  name: string;
  description?: string;
  parameters?: Record<string, unknown>;
}

export interface ProviderGenerateParams {
  model: string;
  prompt?: string;
  systemInstruction?: string;
  temperature?: number;
  maxOutputTokens?: number;
  tools?: ProviderToolDeclaration[];
  signal?: AbortSignal;
  stop?: string[];
}

export interface ProviderStreamChunk {
  text?: string;
  functionCalls?: Array<{ name: string; args: Record<string, unknown> }>;
  usageMetadata?: { totalTokenCount?: number };
}

export interface AiProviderClient {
  readonly provider: AiProvider;
  generateStream(params: ProviderGenerateParams): AsyncIterable<ProviderStreamChunk>;
  validateKey?(apiKey: string): Promise<boolean>;
}
