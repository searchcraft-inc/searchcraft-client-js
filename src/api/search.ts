/**
 * Search API operations
 */

import { getApiKey } from '../core/config.js';
import type { HttpClient } from '../core/http.js';
import { throwIfAborted } from '../core/http.js';
import type {
  FederationName,
  IndexName,
  RequestOptions,
  SearchcraftConfig,
  SearchRequest,
  SearchResponse,
  SummaryStreamEvent,
} from '../types/index.js';
import { parseSseStream } from '../utils/sse.js';
import { validateLimit, validateOffset } from '../utils/validators.js';

type SummaryEventType = SummaryStreamEvent['type'];

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const validateSummaryEvent = (type: SummaryEventType, data: unknown): SummaryStreamEvent | null => {
  if (!isRecord(data)) return null;

  switch (type) {
    case 'metadata':
      if (typeof data.results_count === 'number' && typeof data.cached === 'boolean') {
        return { type, data: { results_count: data.results_count, cached: data.cached } };
      }
      return null;
    case 'delta':
      if (typeof data.content === 'string') {
        return { type, data: { content: data.content } };
      }
      return null;
    case 'done':
      if (typeof data.results_count === 'number') {
        return { type, data: { results_count: data.results_count } };
      }
      return null;
    case 'error':
      if (typeof data.message === 'string') {
        return { type, data: { message: data.message } };
      }
      return null;
  }
};

/**
 * Search API class
 */
export class SearchApi {
  constructor(
    private readonly config: Readonly<SearchcraftConfig>,
    private readonly httpClient: HttpClient
  ) {}

  /**
   * Performs a search on a specific index.
   *
   * A `semantic` clause (engine 0.12.0 and later) needs the read key to carry
   * the `AI` add-on (`READ | AI`); a plain read key gets an
   * {@link AuthenticationError}. The index needs `ai_enabled` and an `ai`
   * block with an `intent_detection_model`. At most one `semantic` clause is
   * allowed, it cannot be `mustnot`, and `offset + limit` must stay within the
   * engine's result limit; the engine checks these, not the client. The
   * response then carries a `semantic` block.
   * @param indexName - The name of the index to search.
   * @param request - The search request parameters including query, filters, limit, and offset.
   * @param options - Optional per-call options. Pass `signal` to cancel the request.
   * @returns A promise resolving to the search response containing hits and metadata.
   * @throws {ValidationError} When `limit` is not positive or `offset` is negative.
   * @throws {ConfigurationError} When `readKey` is not set in the client configuration.
   * @throws {AuthenticationError} When the API key is invalid or lacks read permissions,
   *   or the request has a `semantic` clause and the key lacks the `AI` add-on.
   * @throws {NotFoundError} When the specified index does not exist.
   * @throws {ApiError} When the server returns a non-2xx response.
   * @throws {NetworkError} When the request times out or a network failure occurs.
   * @throws {RequestAbortedError} When `options.signal` is aborted before the request completes.
   * @example
   * const results = await client.search.searchIndex('products', { query: 'laptop', limit: 10 });
   *
   * // Cancel a stale request, e.g. when the user keeps typing:
   * const controller = new AbortController();
   * const pending = client.search.searchIndex('products', { query: 'lap' }, { signal: controller.signal });
   * controller.abort();
   * await pending.catch((e) => { if (!(e instanceof RequestAbortedError)) throw e; });
   */
  async searchIndex<T = unknown>(
    indexName: IndexName,
    request: SearchRequest,
    options?: RequestOptions
  ): Promise<SearchResponse<T>> {
    // Validate pagination parameters
    if (request.limit !== undefined) {
      validateLimit(request.limit);
    }
    if (request.offset !== undefined) {
      validateOffset(request.offset);
    }

    const apiKey = getApiKey(this.config, 'read');
    const path = `${this.config.endpointUrl}/index/${indexName}/search`;

    const response = await this.httpClient.request<SearchResponse<T>>(
      {
        method: 'POST',
        path,
        body: request,
        timeout: this.config.timeout,
        signal: options?.signal,
      },
      apiKey
    );

    return response.data;
  }

  /**
   * Streams an AI-generated summary of search results for the given index.
   * Uses POST /index/:index_name/search/summary (Server-Sent Events, sent with
   * `Accept: text/event-stream`). Added in engine 0.10.0.
   *
   * The read key must carry the `AI` add-on (`READ | AI`); a plain read key
   * gets an {@link AuthenticationError}. The index needs `ai_enabled` and an
   * `ai.search_summary` block, otherwise the engine rejects the request before
   * the stream starts. A request with a `semantic` clause is rejected.
   *
   * The returned async iterable yields tagged events as the server produces
   * them: a single `metadata` event first, then zero or more `delta` events,
   * then a final `done`, or `error` if generation failed. A search with no
   * hits yields a single `delta` with the index's empty-state message instead
   * of calling the LLM. Malformed SSE frames are surfaced as synthetic `error`
   * events without ending the stream, so read until the iteration ends rather
   * than stopping at the first `error`.
   * @param indexName - The name of the index to summarise search results for.
   * @param request - The search request used to retrieve candidate documents.
   * @param options - Optional per-call options. Pass `signal` to cancel the request or the stream.
   * @returns An async iterable of {@link SummaryStreamEvent}s.
   * @throws {ValidationError} When `limit` is not positive or `offset` is negative.
   * @throws {ConfigurationError} When `readKey` is not set in the client configuration.
   * @throws {AuthenticationError} When the API key is invalid or lacks the `AI` add-on.
   * @throws {NotFoundError} When the specified index does not exist.
   * @throws {ApiError} When the server returns a non-2xx response.
   * @throws {NetworkError} When the initial request times out or a network failure occurs.
   * @throws {RequestAbortedError} When `options.signal` is aborted, either before the response
   *   arrives or while the stream is being read.
   * @example
   * for await (const event of client.search.searchSummary('products', { query: { fuzzy: { ctx: 'laptop' } } })) {
   *   if (event.type === 'delta') process.stdout.write(event.data.content);
   * }
   *
   * // Stop streaming early:
   * const controller = new AbortController();
   * for await (const event of client.search.searchSummary('products', request, { signal: controller.signal })) {
   *   if (event.type === 'delta' && enough()) controller.abort();
   * }
   */
  searchSummary(
    indexName: IndexName,
    request: SearchRequest,
    options?: RequestOptions
  ): AsyncIterable<SummaryStreamEvent> {
    return this.streamSummary(
      `${this.config.endpointUrl}/index/${indexName}/search/summary`,
      request,
      options
    );
  }

  /**
   * Streams an AI-generated summary of search results across a federation.
   * Uses POST /federation/:federation_name/search/summary (Server-Sent Events,
   * sent with `Accept: text/event-stream`). Added in engine 0.12.0.
   *
   * The read key must be a key created for the federation that also carries
   * the `AI` add-on (`READ | AI`, scoped with `federation_name`); a plain
   * federation read key gets an {@link AuthenticationError}. The federation
   * itself needs `ai_enabled` and an `ai.search_summary` block (its member
   * indexes' AI settings are not used), otherwise the engine rejects the
   * request before the stream starts. A request with a `semantic` clause is
   * rejected.
   *
   * Events and stream endings are the same as {@link searchSummary}: one
   * `metadata`, zero or more `delta`, then `done` or `error`; a search with
   * no hits yields a single `delta` with the federation's empty-state message;
   * malformed frames become `error` events without ending the stream.
   * @param federationName - The name of the federation to summarise search results for.
   * @param request - The search request used to retrieve candidate documents.
   * @param options - Optional per-call options. Pass `signal` to cancel the request or the stream.
   * @returns An async iterable of {@link SummaryStreamEvent}s.
   * @throws {ValidationError} When `limit` is not positive or `offset` is negative.
   * @throws {ConfigurationError} When `readKey` is not set in the client configuration.
   * @throws {AuthenticationError} When the API key is invalid, is not scoped to the federation,
   *   lacks the `AI` add-on, or the federation does not exist.
   * @throws {ApiError} When the server returns a non-2xx response.
   * @throws {NetworkError} When the initial request times out or a network failure occurs.
   * @throws {RequestAbortedError} When `options.signal` is aborted, either before the response
   *   arrives or while the stream is being read.
   * @example
   * const federation = createFederationName('news');
   * const request = fuzzy().term('election results').limit(5).buildRequest();
   * for await (const event of client.search.searchFederationSummary(federation, request)) {
   *   if (event.type === 'delta') process.stdout.write(event.data.content);
   * }
   */
  searchFederationSummary(
    federationName: FederationName,
    request: SearchRequest,
    options?: RequestOptions
  ): AsyncIterable<SummaryStreamEvent> {
    return this.streamSummary(
      `${this.config.endpointUrl}/federation/${federationName}/search/summary`,
      request,
      options
    );
  }

  /**
   * Sends a summary request and yields its events. Shared by
   * {@link searchSummary} and {@link searchFederationSummary}.
   * @param path - The full summary URL.
   * @param request - The search request to send.
   * @param options - Optional per-call options, including the cancellation signal.
   * @returns An async iterable of the stream's events.
   */
  private async *streamSummary(
    path: string,
    request: SearchRequest,
    options?: RequestOptions
  ): AsyncIterable<SummaryStreamEvent> {
    if (request.limit !== undefined) {
      validateLimit(request.limit);
    }
    if (request.offset !== undefined) {
      validateOffset(request.offset);
    }

    const apiKey = getApiKey(this.config, 'read');

    const response = await this.httpClient.stream(
      {
        method: 'POST',
        path,
        body: request,
        // A summary request that prefers JSON is answered with one JSON
        // document instead of a stream (engine 0.12.0+).
        headers: { Accept: 'text/event-stream' },
        timeout: this.config.timeout,
        signal: options?.signal,
      },
      apiKey
    );

    try {
      for await (const event of this.parseSummaryEvents(response.body)) {
        // Several events can arrive in one chunk and are yielded without
        // another read, so the cancelled body alone won't stop them.
        throwIfAborted(options?.signal);
        yield event;
      }
    } catch (error) {
      // Reading a cancelled body rejects with the fetch abort error; report it
      // as the same typed error used for the initial request.
      throwIfAborted(options?.signal);
      throw error;
    }
    // An abort during the final event must not look like a completed summary.
    throwIfAborted(options?.signal);
  }

  private async *parseSummaryEvents(
    body: ReadableStream<Uint8Array>
  ): AsyncIterable<SummaryStreamEvent> {
    for await (const event of parseSseStream(body)) {
      const eventType = event.event ?? 'message';
      if (
        eventType !== 'metadata' &&
        eventType !== 'delta' &&
        eventType !== 'done' &&
        eventType !== 'error'
      ) {
        continue;
      }

      let data: unknown;
      try {
        data = event.data ? JSON.parse(event.data) : {};
      } catch {
        yield {
          type: 'error',
          data: { message: `Invalid JSON in ${eventType} event: ${event.data}` },
        };
        continue;
      }

      const validated = validateSummaryEvent(eventType, data);
      if (validated === null) {
        yield {
          type: 'error',
          data: {
            message: `Malformed ${eventType} payload: ${JSON.stringify(data)}`,
          },
        };
        continue;
      }
      yield validated;
    }
  }

  /**
   * Performs a federated search across multiple indices grouped under a federation.
   *
   * The read key must be a key created for the federation (`federation_name`).
   * A `semantic` clause (engine 0.12.0 and later) also needs the key to carry
   * the `AI` add-on (`READ | AI`), and the federation itself, not its member
   * indexes, needs `ai_enabled` and an `ai` block with an
   * `intent_detection_model`. The engine enforces the other `semantic` rules
   * described on {@link searchIndex}.
   * @param federationName - The name of the federation to search.
   * @param request - The search request parameters including query, filters, limit, and offset.
   * @param options - Optional per-call options. Pass `signal` to cancel the request.
   * @returns A promise resolving to the search response containing hits and metadata.
   * @throws {ValidationError} When `limit` is not positive or `offset` is negative.
   * @throws {ConfigurationError} When `readKey` is not set in the client configuration.
   * @throws {AuthenticationError} When the API key is invalid, is not scoped to the federation,
   *   lacks the `AI` add-on for a `semantic` clause, or the federation does not exist.
   * @throws {ApiError} When the server returns a non-2xx response.
   * @throws {NetworkError} When the request times out or a network failure occurs.
   * @throws {RequestAbortedError} When `options.signal` is aborted before the request completes.
   * @example
   * const results = await client.search.searchFederation('global', { query: 'laptop', limit: 10 });
   */
  async searchFederation<T = unknown>(
    federationName: FederationName,
    request: SearchRequest,
    options?: RequestOptions
  ): Promise<SearchResponse<T>> {
    // Validate pagination parameters
    if (request.limit !== undefined) {
      validateLimit(request.limit);
    }
    if (request.offset !== undefined) {
      validateOffset(request.offset);
    }

    const apiKey = getApiKey(this.config, 'read');
    const path = `${this.config.endpointUrl}/federation/${federationName}/search`;

    const response = await this.httpClient.request<SearchResponse<T>>(
      {
        method: 'POST',
        path,
        body: request,
        timeout: this.config.timeout,
        signal: options?.signal,
      },
      apiKey
    );

    return response.data;
  }
}
