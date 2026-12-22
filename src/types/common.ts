/**
 * Common types and branded types for type safety
 */

/**
 * Branded type for API keys to prevent mixing with regular strings
 */
export type ApiKey = string & { readonly __brand: 'ApiKey' };

/**
 * Branded type for index names
 */
export type IndexName = string & { readonly __brand: 'IndexName' };

/**
 * Branded type for federation names
 */
export type FederationName = string & { readonly __brand: 'FederationName' };

/**
 * Branded type for document IDs
 */
export type DocumentId = string & { readonly __brand: 'DocumentId' };

/**
 * Helper to create branded types
 */
export const createApiKey = (key: string): ApiKey => key as ApiKey;
export const createIndexName = (name: string): IndexName => name as IndexName;
export const createFederationName = (name: string): FederationName => name as FederationName;
export const createDocumentId = (id: string): DocumentId => id as DocumentId;

/**
 * Query mode types
 */
export type QueryMode = 'fuzzy' | 'exact' | 'dynamic' | 'semantic';

/**
 * Occur parameter for boolean queries
 */
export type OccurMode = 'should' | 'must' | 'mustnot';

/**
 * Sort direction
 */
export type SortDirection = 'asc' | 'desc';

/**
 * HTTP methods
 */
export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'DELETE' | 'PATCH';

/**
 * Base API response structure
 */
export interface ApiResponse<T> {
  readonly status: number;
  readonly data: T;
}

/**
 * Error response structure
 */
export interface ApiErrorResponse {
  readonly status: number;
  readonly error?: string;
  readonly message?: string;
}

/**
 * Configuration for the Searchcraft client
 */
export interface SearchcraftConfig {
  readonly endpointUrl: string;
  /**
   * Key for searching and reading: searches, summaries, index and federation
   * reads and capabilities, document reads by internal ID, measure event
   * tracking and dashboards. A `READ` key; summaries and `semantic` queries
   * need it to carry the `AI` add-on (`READ | AI`), dashboards the `ANALYTICS`
   * add-on. Federation operations need a read key created for that federation.
   * Also sent, when set, to the public health and measure status routes.
   */
  readonly readKey?: ApiKey;
  /**
   * Key for writes: documents, transactions, synonyms and stop words (reads
   * included), creating federations, and replacing or patching an index when
   * the change carries no AI settings (`ai` / `ai_enabled`). An `INGEST` key.
   */
  readonly ingestKey?: ApiKey;
  /**
   * Key for administration (self-hosted only): creating and deleting indexes,
   * replacing or patching an index when the change carries `ai` or
   * `ai_enabled`, updating and deleting federations, and key management.
   * An `ADMIN` key, except that creating an index needs a `SUPER_USER` key.
   * Not needed for Searchcraft Cloud.
   */
  readonly adminKey?: ApiKey;
  /**
   * Milliseconds allowed for a whole call, reading the response body included.
   * For streamed summaries it covers only the wait for the response headers.
   * Defaults to 30000.
   */
  readonly timeout?: number;
  /**
   * Extra headers sent with every request, such as `X-Sc-User-Id` for
   * analytics. They never replace the headers the client manages:
   * `Authorization` is rejected with a `ConfigurationError`, `Content-Type`
   * (and `Accept` on streamed summaries) is ignored, and on Node.js a
   * `User-Agent` is placed in front of the client's own.
   */
  readonly headers?: Readonly<Record<string, string>>;
}

/**
 * Per-call options accepted as the optional last argument of API methods
 * that support cancellation.
 */
export interface RequestOptions {
  /**
   * An `AbortSignal` that cancels the request when aborted, e.g. from an
   * `AbortController`. Aborting rejects the call with a
   * {@link RequestAbortedError}. For streaming methods the signal also
   * cancels the stream while it is being read.
   */
  readonly signal?: AbortSignal;
}

/**
 * HTTP request options
 */
export interface HttpRequestOptions {
  readonly method: HttpMethod;
  readonly path: string;
  readonly body?: unknown;
  readonly headers?: Readonly<Record<string, string>>;
  readonly timeout?: number;
  /** Caller-supplied signal that cancels the request when aborted */
  readonly signal?: AbortSignal;
}

/**
 * HTTP response
 */
export interface HttpResponse<T = unknown> {
  readonly status: number;
  readonly data: T;
  readonly headers: Readonly<Record<string, string>>;
}

/**
 * Streaming HTTP response with a raw body stream.
 * Used for Server-Sent Events endpoints like /index/:index/search/summary.
 */
export interface HttpStreamResponse {
  readonly status: number;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: ReadableStream<Uint8Array>;
}
