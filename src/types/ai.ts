/**
 * AI configuration and capability types for Searchcraft indices.
 *
 * Added in engine 0.10.0 for AI-powered features like search summary generation.
 */

/**
 * Supported LLM providers for AI-powered features.
 */
export type LLMProvider =
  | 'anthropic'
  | 'bedrock'
  | 'google'
  | 'llamacpp'
  | 'mistral'
  | 'ollama'
  | 'openai'
  | 'xai';

/**
 * A single custom prompt instruction appended to the summary prompt.
 */
export interface PromptInstruction {
  readonly custom_instruction: string;
  /** Lower numbers appear first in the prompt ordering */
  readonly order: number;
}

/**
 * A keyword-based rule for dynamic prompt modification during summary generation.
 */
export interface KeywordRule {
  readonly rule_name: string;
  readonly detect_keywords: string[];
  /** Optional replacement term used in the prompt in place of the original query */
  readonly replacement_term?: string;
  /** Optional custom instruction added when this rule matches */
  readonly custom_instruction?: string;
  /** Optional custom empty-state message emitted when a matched summary returns zero results */
  readonly empty_state_message?: string;
  /** Lower numbers appear first in the prompt ordering */
  readonly order: number;
}

/**
 * Search summary generation configuration.
 */
export interface SearchSummaryConfig {
  /** The LLM model to use for summary generation */
  readonly model: string;
  /** Role/persona the LLM should adopt */
  readonly role?: string;
  /** Maximum character limit for the generated summary */
  readonly character_limit?: number;
  /** Maximum number of search results to include in the prompt */
  readonly max_results?: number;
  /** Maximum length to trim each document to (in characters) */
  readonly document_trim_length?: number;
  /** Temperature parameter for LLM generation (0.0 to 1.0) */
  readonly temperature?: number;
  /** Default empty-state message when a summary search returns zero results.
   *  Supports the `${searchTopic}` placeholder. */
  readonly empty_state_message?: string;
  /** Additional prompt instructions to include */
  readonly additional_prompt_instructions?: PromptInstruction[];
  /** Keyword-based rules for dynamic prompt modification */
  readonly keyword_rules?: KeywordRule[];
}

/**
 * AI configuration attached to an index or, from engine 0.12.0, a federation.
 */
export interface AIConfig {
  /** Configuration for search summary generation */
  readonly search_summary?: SearchSummaryConfig;
  /** The LLM provider to use */
  readonly llm_provider: LLMProvider | (string & {});
  /** AWS region for Bedrock provider. The engine sends `null` when unset. */
  readonly llm_region?: string | null;
  /**
   * Base URL for Ollama, llama.cpp server mode, or OpenAI-compatible APIs.
   * The engine sends `null` when unset.
   */
  readonly llm_base_url?: string | null;
  /**
   * API key for OpenAI or compatible APIs that require one. Reads redact it
   * unless the key used holds the permission to see it.
   */
  readonly llm_api_key?: string;
  /**
   * The model used to detect the intent of a `semantic` query; setting it
   * enables `semantic` clauses (engine 0.12.0 and later). Self-hosted only:
   * Searchcraft Cloud configures semantic search itself. The engine sends
   * `null` when unset.
   */
  readonly intent_detection_model?: string | null;
}

/**
 * AI capability/configuration status for an index or federation.
 * Returned from GET /index/:index_name/capabilities and
 * GET /federation/:federation_name/capabilities (camelCased by the server).
 */
export interface AICapabilities {
  /** Whether AI features are enabled for this index */
  readonly enabled: boolean;
  /** Whether search summary is configured */
  readonly searchSummaryConfigured: boolean;
  /** Whether an LLM provider is configured */
  readonly llmProviderConfigured: boolean;
  /** Whether an LLM model is configured */
  readonly llmModelConfigured: boolean;
  /**
   * Whether `semantic` clauses can be used. Sent from engine 0.12.0; absent
   * on older engines.
   */
  readonly semanticSearchConfigured?: boolean;
  /**
   * Whether an `intent_detection_model` is configured. Sent from engine
   * 0.12.0; absent on older engines.
   */
  readonly intentDetectionModelConfigured?: boolean;
}

/**
 * Response from GET /index/:index_name/capabilities.
 */
export interface IndexCapabilities {
  readonly ai: AICapabilities;
}

/**
 * Response from GET /federation/:federation_name/capabilities (engine 0.12.0+).
 * Same shape as {@link IndexCapabilities}; it reports the federation's own AI
 * configuration, never its member indexes'.
 */
export type FederationCapabilities = IndexCapabilities;

/**
 * A single SSE event emitted by POST /index/:index_name/search/summary and
 * POST /federation/:federation_name/search/summary.
 */
export type SummaryStreamEvent =
  | { readonly type: 'metadata'; readonly data: SummaryMetadata }
  | { readonly type: 'delta'; readonly data: SummaryDelta }
  | { readonly type: 'done'; readonly data: SummaryDone }
  | { readonly type: 'error'; readonly data: SummaryError };

export interface SummaryMetadata {
  readonly results_count: number;
  readonly cached: boolean;
}

export interface SummaryDelta {
  readonly content: string;
}

export interface SummaryDone {
  readonly results_count: number;
}

export interface SummaryError {
  readonly message: string;
}
