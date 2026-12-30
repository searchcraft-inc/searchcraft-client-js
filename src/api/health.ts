/**
 * Health check API operations
 */

import { getPublicApiKey } from '../core/config.js';
import type { HttpClient } from '../core/http.js';
import type { SearchcraftConfig } from '../types/index.js';

/**
 * Health check response data
 * The Searchcraft healthcheck endpoint returns { status: number, data: string }.
 * If this method returns without throwing, the service is reachable and healthy.
 */
export interface HealthCheckData {
  readonly status: number;
  readonly data: string;
}

/**
 * Health API class
 */
export class HealthApi {
  constructor(
    private readonly config: Readonly<SearchcraftConfig>,
    private readonly httpClient: HttpClient
  ) {}

  /**
   * Performs a health check on the Searchcraft instance.
   * Uses GET /healthcheck, a public route: the read key is sent when one is
   * configured, and no `Authorization` header otherwise, so this works with
   * any configuration.
   * @returns A promise resolving to the health check data with status and message.
   * @throws {ApiError} When the server returns a non-2xx response.
   * @throws {NetworkError} When the request times out or a network failure occurs.
   */
  async check(): Promise<HealthCheckData> {
    const apiKey = getPublicApiKey(this.config);
    const path = `${this.config.endpointUrl}/healthcheck`;

    const response = await this.httpClient.request<HealthCheckData>(
      {
        method: 'GET',
        path,
        timeout: this.config.timeout,
      },
      apiKey
    );

    return response.data;
  }
}
