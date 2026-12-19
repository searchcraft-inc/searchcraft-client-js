/**
 * Federation management API operations
 *
 * Every route under `/federation/:federation` also checks the key's scope: it
 * must be a key created for that federation (`federation_name`) or hold
 * `MODIFY_AUTH`, and in both cases reach every member index. So the reads
 * here need a read key created for the federation, and `update` and `delete`
 * use the admin key. A federation that does not exist answers with an
 * authentication error, not "not found", when auth is on.
 */

import { getApiKey } from '../core/config.js';
import type { HttpClient } from '../core/http.js';
import { unwrapData } from '../core/http.js';
import type {
  ApiResponse,
  Federation,
  FederationCapabilities,
  FederationName,
  FederationOperationResponse,
  FederationRequest,
  FederationStats,
  SearchcraftConfig,
} from '../types/index.js';

/**
 * Federation API class
 */
export class FederationApi {
  constructor(
    private readonly config: Readonly<SearchcraftConfig>,
    private readonly httpClient: HttpClient
  ) {}

  /**
   * Lists the federations the read key can see.
   * Uses GET /federation. The engine returns only the federations the key
   * could read individually: a federation read key sees its own federation,
   * and an unscoped read key sees none (an empty list, not an error).
   * @returns A promise resolving to an array of federation configurations.
   * @throws {ConfigurationError} When `readKey` is not set in the client configuration.
   * @throws {AuthenticationError} When the API key is invalid or lacks read permissions.
   * @throws {ApiError} When the server returns a non-2xx response.
   * @throws {NetworkError} When the request times out or a network failure occurs.
   */
  async list(): Promise<Federation[]> {
    const apiKey = getApiKey(this.config, 'read');
    const path = `${this.config.endpointUrl}/federation`;

    const response = await this.httpClient.request<ApiResponse<Federation[]>>(
      { method: 'GET', path, timeout: this.config.timeout },
      apiKey
    );

    return unwrapData(response);
  }

  /**
   * Gets the configuration for a specific federation.
   * Uses GET /federation/:federation with the read key, which must be a key
   * created for that federation. `ai.llm_api_key` comes back redacted.
   * @param federationName - The name of the federation to retrieve.
   * @returns A promise resolving to the federation configuration.
   * @throws {ConfigurationError} When `readKey` is not set in the client configuration.
   * @throws {AuthenticationError} When the API key is invalid, is not scoped to the federation,
   *   or the federation does not exist.
   * @throws {NotFoundError} When the specified federation does not exist.
   * @throws {ApiError} When the server returns a non-2xx response.
   * @throws {NetworkError} When the request times out or a network failure occurs.
   */
  async get(federationName: FederationName): Promise<Federation> {
    const apiKey = getApiKey(this.config, 'read');
    const path = `${this.config.endpointUrl}/federation/${federationName}`;

    const response = await this.httpClient.request<ApiResponse<Federation>>(
      { method: 'GET', path, timeout: this.config.timeout },
      apiKey
    );

    return unwrapData(response);
  }

  /**
   * Lists the federations belonging to an organization.
   * Uses GET /federation/organization/:organization_id with the ingest key
   * (the route requires `MODIFY_DOCUMENTS`). Only works on an engine with auth
   * disabled: with auth on, the engine answers with an authentication error.
   * @param organizationId - The organization to list federations for.
   * @returns A promise resolving to the federations owned by the organization.
   * @throws {ConfigurationError} When `ingestKey` is not set in the client configuration.
   * @throws {AuthenticationError} When auth is enabled on the engine, or the key is invalid.
   * @throws {NotFoundError} When the organization does not exist.
   * @throws {ApiError} When the server returns a non-2xx response.
   * @throws {NetworkError} When the request times out or a network failure occurs.
   */
  async listByOrganization(organizationId: string): Promise<Federation[]> {
    const apiKey = getApiKey(this.config, 'write');
    const path = `${this.config.endpointUrl}/federation/organization/${organizationId}`;

    const response = await this.httpClient.request<ApiResponse<Federation[]>>(
      { method: 'GET', path, timeout: this.config.timeout },
      apiKey
    );

    return unwrapData(response);
  }

  /**
   * Lists the index names that make up a federation.
   * Uses GET /federation/:federation_name/indices with the read key, which
   * must be a key created for that federation.
   * @param federationName - The federation to inspect.
   * @returns A promise resolving to the federated index names.
   * @throws {ConfigurationError} When `readKey` is not set in the client configuration.
   * @throws {AuthenticationError} When the API key is invalid, is not scoped to the federation,
   *   or the federation does not exist.
   * @throws {NotFoundError} When the federation does not exist.
   * @throws {ApiError} When the server returns a non-2xx response.
   * @throws {NetworkError} When the request times out or a network failure occurs.
   */
  async listIndices(federationName: FederationName): Promise<string[]> {
    const apiKey = getApiKey(this.config, 'read');
    const path = `${this.config.endpointUrl}/federation/${federationName}/indices`;

    const response = await this.httpClient.request<ApiResponse<string[]>>(
      { method: 'GET', path, timeout: this.config.timeout },
      apiKey
    );

    return unwrapData(response);
  }

  /**
   * Creates a federation, or updates it if one of that name exists.
   * Uses POST /federation with the ingest key. Every named index must exist
   * and every `weight_multiplier` must be positive. `ai_enabled` and `ai`
   * (engine 0.12.0+) configure the federation's own AI features.
   * @param request - The federation to create.
   * @returns A promise resolving to the operation result.
   * @throws {ConfigurationError} When `ingestKey` is not set in the client configuration.
   * @throws {AuthenticationError} When the API key is invalid or lacks write permissions.
   * @throws {ApiError} When the server returns a non-2xx response, including when a named index does not exist.
   * @throws {NetworkError} When the request times out or a network failure occurs.
   */
  async create(request: FederationRequest): Promise<FederationOperationResponse> {
    const apiKey = getApiKey(this.config, 'write');
    const path = `${this.config.endpointUrl}/federation`;

    const response = await this.httpClient.request<ApiResponse<FederationOperationResponse>>(
      { method: 'POST', path, body: request, timeout: this.config.timeout },
      apiKey
    );

    return unwrapData(response);
  }

  /**
   * Updates an existing federation (self-hosted only).
   * Uses PUT /federation/:federation_name with the admin key: an unscoped key
   * passes the federation check only with `MODIFY_AUTH`.
   *
   * Every field is replaced, except `ai_enabled` and `ai`, which keep their
   * stored values when omitted. Sending `ai` replaces the stored block, and
   * `ai_enabled: false` turns AI off.
   * @param federationName - The federation to update.
   * @param request - The replacement federation configuration.
   * @returns A promise resolving to the operation result.
   * @throws {ConfigurationError} When `adminKey` is not set in the client configuration.
   * @throws {AuthenticationError} When the API key is invalid or lacks the permission,
   *   or the federation does not exist.
   * @throws {ApiError} When the server returns a non-2xx response.
   * @throws {NetworkError} When the request times out or a network failure occurs.
   */
  async update(
    federationName: FederationName,
    request: FederationRequest
  ): Promise<FederationOperationResponse> {
    const apiKey = getApiKey(this.config, 'admin');
    const path = `${this.config.endpointUrl}/federation/${federationName}`;

    const response = await this.httpClient.request<ApiResponse<FederationOperationResponse>>(
      { method: 'PUT', path, body: request, timeout: this.config.timeout },
      apiKey
    );

    return unwrapData(response);
  }

  /**
   * Deletes a federation (self-hosted only).
   * Uses DELETE /federation/:federation with the admin key: an unscoped key
   * passes the federation check only with `MODIFY_AUTH`.
   * @param federationName - The name of the federation to delete.
   * @returns A promise resolving to the operation result.
   * @throws {ConfigurationError} When `adminKey` is not set in the client configuration.
   * @throws {AuthenticationError} When the API key is invalid or lacks the permission,
   *   or the federation does not exist.
   * @throws {ApiError} When the server returns a non-2xx response.
   * @throws {NetworkError} When the request times out or a network failure occurs.
   */
  async delete(federationName: FederationName): Promise<FederationOperationResponse> {
    const apiKey = getApiKey(this.config, 'admin');
    const path = `${this.config.endpointUrl}/federation/${federationName}`;

    const response = await this.httpClient.request<ApiResponse<FederationOperationResponse>>(
      { method: 'DELETE', path, timeout: this.config.timeout },
      apiKey
    );

    return unwrapData(response);
  }

  /**
   * Gets statistics for a specific federation.
   * Uses GET /federation/:federation_name/stats with the read key, which
   * must be a key created for that federation.
   * @param federationName - The name of the federation to retrieve statistics for.
   * @returns A promise resolving to the federation statistics.
   * @throws {ConfigurationError} When `readKey` is not set in the client configuration.
   * @throws {AuthenticationError} When the API key is invalid, is not scoped to the federation,
   *   or the federation does not exist.
   * @throws {ApiError} When the server returns a non-2xx response.
   * @throws {NetworkError} When the request times out or a network failure occurs.
   */
  async getStats(federationName: FederationName): Promise<FederationStats> {
    const apiKey = getApiKey(this.config, 'read');
    const path = `${this.config.endpointUrl}/federation/${federationName}/stats`;

    const response = await this.httpClient.request<ApiResponse<FederationStats>>(
      { method: 'GET', path, timeout: this.config.timeout },
      apiKey
    );

    return unwrapData(response);
  }

  /**
   * Gets AI capability and configuration status for a federation.
   * Uses GET /federation/:federation_name/capabilities with the read key, which
   * must be a key created for that federation. Added in engine 0.12.0.
   * The flags describe the federation's own `ai_enabled` and `ai`
   * configuration, never its member indexes'.
   * @param federationName - The name of the federation to inspect.
   * @returns A promise resolving to the AI capability flags for the federation.
   * @throws {ConfigurationError} When `readKey` is not set in the client configuration.
   * @throws {AuthenticationError} When the API key is invalid, is not scoped to the federation,
   *   or the federation does not exist.
   * @throws {ApiError} When the server returns a non-2xx response.
   * @throws {NetworkError} When the request times out or a network failure occurs.
   * @example
   * const { ai } = await client.federations.getCapabilities(createFederationName('news'));
   * if (ai.enabled && ai.searchSummaryConfigured) {
   *   // federation summaries are available
   * }
   */
  async getCapabilities(federationName: FederationName): Promise<FederationCapabilities> {
    const apiKey = getApiKey(this.config, 'read');
    const path = `${this.config.endpointUrl}/federation/${federationName}/capabilities`;

    const response = await this.httpClient.request<ApiResponse<FederationCapabilities>>(
      { method: 'GET', path, timeout: this.config.timeout },
      apiKey
    );

    return unwrapData(response);
  }
}
