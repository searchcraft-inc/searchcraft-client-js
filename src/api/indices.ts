/**
 * Index configuration management API operations
 */

import { getApiKey } from '../core/config.js';
import type { HttpClient } from '../core/http.js';
import type {
  AllIndexStatsResponse,
  ApiResponse,
  IndexCapabilities,
  IndexConfig,
  IndexListResponse,
  IndexName,
  IndexOperationResponse,
  IndexStats,
  SearchcraftConfig,
} from '../types/index.js';

/**
 * Reports whether an index config or patch carries AI settings: an `ai` or
 * `ai_enabled` member with any value (`null` and `false` included). A member
 * set to `undefined` is not sent, so it does not count.
 * @param settings - The config or patch the caller passed.
 * @returns `true` when the request body will contain `ai` or `ai_enabled`.
 */
const carriesAiSettings = (settings: Partial<IndexConfig>): boolean =>
  settings.ai !== undefined || settings.ai_enabled !== undefined;

/**
 * Picks the key for `PUT` / `PATCH /index/:index`. The engine accepts an
 * ingest key for both, but only a key holding `MODIFY_INDEX` may change AI
 * settings: from any other key a `PUT` silently keeps the stored ones and a
 * `PATCH` carrying them is rejected. A change carrying AI settings therefore
 * uses the admin key, and any other change the ingest key. There is no
 * fallback between the two.
 * @param settings - The config or patch the caller passed.
 * @returns The key slot to use.
 */
const indexWriteSlot = (settings: Partial<IndexConfig>): 'write' | 'admin' =>
  carriesAiSettings(settings) ? 'admin' : 'write';

/**
 * Index configuration API class
 */
export class IndexApi {
  constructor(
    private readonly config: Readonly<SearchcraftConfig>,
    private readonly httpClient: HttpClient
  ) {}

  /**
   * Lists all index names.
   * Uses GET /index
   * @returns A promise resolving to the list of index names.
   * @throws {ConfigurationError} When `readKey` is not set in the client configuration.
   * @throws {AuthenticationError} When the API key is invalid or lacks read permissions.
   * @throws {ApiError} When the server returns a non-2xx response.
   * @throws {NetworkError} When the request times out or a network failure occurs.
   */
  async list(): Promise<IndexListResponse> {
    const apiKey = getApiKey(this.config, 'read');
    const path = `${this.config.endpointUrl}/index`;

    const response = await this.httpClient.request<ApiResponse<IndexListResponse>>(
      { method: 'GET', path, timeout: this.config.timeout },
      apiKey
    );

    return response.data.data;
  }

  /**
   * Gets the configuration for a specific index.
   * Uses GET /index/:index
   * @param indexName - The name of the index to retrieve.
   * @returns A promise resolving to the index configuration.
   * @throws {ConfigurationError} When `readKey` is not set in the client configuration.
   * @throws {AuthenticationError} When the API key is invalid or lacks read permissions.
   * @throws {NotFoundError} When the specified index does not exist.
   * @throws {ApiError} When the server returns a non-2xx response.
   * @throws {NetworkError} When the request times out or a network failure occurs.
   */
  async get(indexName: IndexName): Promise<IndexConfig> {
    const apiKey = getApiKey(this.config, 'read');
    const path = `${this.config.endpointUrl}/index/${indexName}`;

    const response = await this.httpClient.request<ApiResponse<IndexConfig>>(
      { method: 'GET', path, timeout: this.config.timeout },
      apiKey
    );

    return response.data.data;
  }

  /**
   * Creates a new index with the given configuration (self-hosted only).
   * Uses POST /index with body `{ index: { name, ...config }, override_if_exists }`;
   * PUT /index/:index is a replace and 404s for an index that does not exist
   * yet (see {@link replace}). The `name` field is populated from `indexName`.
   *
   * Always uses the admin key. From engine 0.12.0 only a key holding every
   * permission may create an index, so the `adminKey` must be a
   * `SUPER_USER` key; an `ADMIN` key gets an {@link AuthenticationError}.
   * @param indexName - The name of the new index.
   * @param indexConfig - The configuration for the new index.
   * @param options - Pass `{ overrideIfExists: true }` to replace an existing index of
   *   the same name, which deletes its documents. Without it, creating an index that
   *   exists fails.
   * @returns A promise resolving to the operation result.
   * @throws {ConfigurationError} When `adminKey` is not set in the client configuration.
   * @throws {AuthenticationError} When the admin key is invalid or is not a `SUPER_USER` key.
   * @throws {ApiError} When the server returns a non-2xx response, including when the index exists.
   * @throws {NetworkError} When the request times out or a network failure occurs.
   */
  async create(
    indexName: IndexName,
    indexConfig: IndexConfig,
    options: { readonly overrideIfExists?: boolean } = {}
  ): Promise<IndexOperationResponse> {
    const apiKey = getApiKey(this.config, 'admin');
    const path = `${this.config.endpointUrl}/index`;

    const response = await this.httpClient.request<ApiResponse<IndexOperationResponse>>(
      {
        method: 'POST',
        path,
        body: {
          index: { name: indexName, ...indexConfig },
          override_if_exists: options.overrideIfExists ?? false,
        },
        timeout: this.config.timeout,
      },
      apiKey
    );

    return response.data.data;
  }

  /**
   * Replaces the full schema of an index that already exists.
   * Uses PUT /index/:index. Unlike {@link update} this is a whole-schema
   * replacement: **it deletes every document in the index**, which must then
   * be ingested again, and any setting absent from `indexConfig` reverts to
   * its default. Use {@link update} for changes that keep the documents. An
   * invalid replacement is rejected and leaves the index as it was (engine
   * 0.12.0 and later).
   *
   * Which key is used depends on whether the config carries AI settings:
   * - Without `ai` and `ai_enabled`, the ingest key is used and the stored AI
   *   settings are kept as they are.
   * - With `ai` or `ai_enabled` (any value), the admin key is used. The stored
   *   `ai` block is then replaced by the one sent, and removed when only
   *   `ai_enabled` is sent, so send the complete `ai` block to keep it.
   *
   * The chosen key must be configured; the client never falls back to the other one.
   * @param indexName - The name of the index to replace. It must already exist.
   * @param indexConfig - The replacement configuration.
   * @returns A promise resolving to the operation result.
   * @throws {ConfigurationError} When the config carries no AI settings and `ingestKey` is not set,
   *   or carries `ai` or `ai_enabled` and `adminKey` is not set.
   * @throws {AuthenticationError} When the API key is invalid or lacks the permission.
   * @throws {NotFoundError} When the specified index does not exist - use {@link create} for a new one.
   * @throws {ApiError} When the server returns a non-2xx response.
   * @throws {NetworkError} When the request times out or a network failure occurs.
   */
  async replace(indexName: IndexName, indexConfig: IndexConfig): Promise<IndexOperationResponse> {
    const apiKey = getApiKey(this.config, indexWriteSlot(indexConfig));
    const path = `${this.config.endpointUrl}/index/${indexName}`;

    const response = await this.httpClient.request<ApiResponse<IndexOperationResponse>>(
      {
        method: 'PUT',
        path,
        body: {
          index: { name: indexName, ...indexConfig },
          override_if_exists: true,
        },
        timeout: this.config.timeout,
      },
      apiKey
    );

    return response.data.data;
  }

  /**
   * Updates an existing index with partial configuration changes.
   * Uses PATCH /index/:index with the partial config sent as the raw body,
   * not wrapped in an `index` object.
   *
   * A patch without `ai` and `ai_enabled` uses the ingest key. A patch with
   * either (any value, `false` included) uses the admin key, because only a
   * key holding `MODIFY_INDEX` may change AI settings; the engine rejects such
   * a patch from an ingest key. The chosen key must be configured; the client
   * never falls back to the other one. Omitting `ai` or `ai_enabled` keeps the
   * stored value; sending `ai` replaces the whole stored block.
   *
   * Only `search_fields`, `weight_multipliers`, `language`, `time_decay_field`,
   * `auto_commit_delay`, `exclude_stop_words`, `enable_language_stemming`,
   * `ingestion`, `ai_enabled` and `ai` are patchable. Two further limits come
   * from the engine's patch semantics:
   * - `fields` is **not patchable**. The engine carries the existing schema
   *   fields over verbatim, so a `fields` key here is accepted and silently
   *   ignored. Use {@link replace} to change the schema.
   * - `search_fields`, `weight_multipliers` and `language` cannot be *cleared*.
   *   The engine treats an empty value as "leave unchanged", so passing `[]`,
   *   `{}` or `''` is a no-op rather than a reset. Use {@link replace} to drop
   *   them.
   *
   * Everything else follows normal patch semantics: omit a field to leave it
   * alone. `time_decay_field` can be cleared by passing an empty string.
   * @param indexName - The name of the index to update.
   * @param indexConfig - A partial configuration object with the fields to update.
   * @returns A promise resolving to the operation result.
   * @throws {ConfigurationError} When the patch carries no AI settings and `ingestKey` is not set,
   *   or carries `ai` or `ai_enabled` and `adminKey` is not set.
   * @throws {AuthenticationError} When the API key is invalid or lacks the permission.
   * @throws {NotFoundError} When the specified index does not exist.
   * @throws {ApiError} When the server returns a non-2xx response.
   * @throws {NetworkError} When the request times out or a network failure occurs.
   */
  async update(
    indexName: IndexName,
    indexConfig: Partial<IndexConfig>
  ): Promise<IndexOperationResponse> {
    const apiKey = getApiKey(this.config, indexWriteSlot(indexConfig));
    const path = `${this.config.endpointUrl}/index/${indexName}`;

    const response = await this.httpClient.request<ApiResponse<IndexOperationResponse>>(
      {
        method: 'PATCH',
        path,
        body: indexConfig,
        timeout: this.config.timeout,
      },
      apiKey
    );

    return response.data.data;
  }

  /**
   * Deletes an index (self-hosted only).
   * Uses DELETE /index/:index with the admin key; the engine requires `MODIFY_INDEX`.
   * @param indexName - The name of the index to delete.
   * @returns A promise resolving to the operation result.
   * @throws {ConfigurationError} When `adminKey` is not set in the client configuration.
   * @throws {AuthenticationError} When the API key is invalid or lacks index permissions.
   * @throws {NotFoundError} When the specified index does not exist.
   * @throws {ApiError} When the server returns a non-2xx response.
   * @throws {NetworkError} When the request times out or a network failure occurs.
   */
  async delete(indexName: IndexName): Promise<IndexOperationResponse> {
    const apiKey = getApiKey(this.config, 'admin');
    const path = `${this.config.endpointUrl}/index/${indexName}`;

    const response = await this.httpClient.request<ApiResponse<IndexOperationResponse>>(
      { method: 'DELETE', path, timeout: this.config.timeout },
      apiKey
    );

    return response.data.data;
  }

  /**
   * Gets statistics for all indices.
   * Uses GET /index/stats
   * @returns A promise resolving to statistics for every index on the cluster.
   * @throws {ConfigurationError} When `readKey` is not set in the client configuration.
   * @throws {AuthenticationError} When the API key is invalid or lacks read permissions.
   * @throws {ApiError} When the server returns a non-2xx response.
   * @throws {NetworkError} When the request times out or a network failure occurs.
   */
  async getStats(): Promise<AllIndexStatsResponse> {
    const apiKey = getApiKey(this.config, 'read');
    const path = `${this.config.endpointUrl}/index/stats`;

    const response = await this.httpClient.request<ApiResponse<AllIndexStatsResponse>>(
      { method: 'GET', path, timeout: this.config.timeout },
      apiKey
    );

    return response.data.data;
  }

  /**
   * Gets statistics for a specific index.
   * Uses GET /index/:index_name/stats
   * @param indexName - The name of the index to retrieve statistics for.
   * @returns A promise resolving to the statistics for the specified index.
   * @throws {ConfigurationError} When `readKey` is not set in the client configuration.
   * @throws {AuthenticationError} When the API key is invalid or lacks read permissions.
   * @throws {NotFoundError} When the specified index does not exist.
   * @throws {ApiError} When the server returns a non-2xx response.
   * @throws {NetworkError} When the request times out or a network failure occurs.
   */
  async getIndexStats(indexName: IndexName): Promise<IndexStats> {
    const apiKey = getApiKey(this.config, 'read');
    const path = `${this.config.endpointUrl}/index/${indexName}/stats`;

    const response = await this.httpClient.request<ApiResponse<IndexStats>>(
      { method: 'GET', path, timeout: this.config.timeout },
      apiKey
    );

    return response.data.data;
  }

  /**
   * Gets AI capability and configuration status for an index.
   * Uses GET /index/:index_name/capabilities with the read key.
   * Added in engine 0.10.0. The semantic search flags
   * (`semanticSearchConfigured`, `intentDetectionModelConfigured`) are sent
   * from engine 0.12.0 and absent on older engines.
   * @param indexName - The name of the index to inspect.
   * @returns A promise resolving to the AI capability flags for the index.
   * @throws {ConfigurationError} When `readKey` is not set in the client configuration.
   * @throws {AuthenticationError} When the API key is invalid or lacks read permissions.
   * @throws {NotFoundError} When the specified index does not exist.
   * @throws {ApiError} When the server returns a non-2xx response.
   * @throws {NetworkError} When the request times out or a network failure occurs.
   */
  async getCapabilities(indexName: IndexName): Promise<IndexCapabilities> {
    const apiKey = getApiKey(this.config, 'read');
    const path = `${this.config.endpointUrl}/index/${indexName}/capabilities`;

    const response = await this.httpClient.request<ApiResponse<IndexCapabilities>>(
      { method: 'GET', path, timeout: this.config.timeout },
      apiKey
    );

    return response.data.data;
  }
}
