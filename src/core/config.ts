/**
 * Configuration management for Searchcraft client
 */

import type { ApiKey, SearchcraftConfig } from '../types/index.js';
import { ConfigurationError } from '../types/index.js';

/**
 * Validates the configuration object.
 * @param config - The configuration object to validate.
 * @throws {ConfigurationError} When `endpointUrl` is missing or not a valid URL.
 * @throws {ConfigurationError} When none of `readKey`, `ingestKey` and `adminKey` is provided.
 * @throws {ConfigurationError} When `timeout` is provided but is not a positive number.
 * @throws {ConfigurationError} When `headers` has an `Authorization` header, or a name or value
 *   that is not valid in an HTTP header.
 */
export const validateConfig = (config: SearchcraftConfig): void => {
  if (!config.endpointUrl) {
    throw new ConfigurationError('endpointUrl is required');
  }

  // Validate URL format
  try {
    new URL(config.endpointUrl);
  } catch {
    throw new ConfigurationError('endpointUrl must be a valid URL');
  }

  // Any one slot is enough: a client with only an admin key, for index and
  // key management, is valid. Each call still checks for the key it needs.
  if (!config.readKey && !config.ingestKey && !config.adminKey) {
    throw new ConfigurationError('At least one of readKey, ingestKey or adminKey must be provided');
  }

  // Validate timeout if provided
  if (config.timeout !== undefined && config.timeout <= 0) {
    throw new ConfigurationError('timeout must be a positive number');
  }

  for (const [name, value] of Object.entries(config.headers ?? {})) {
    if (name.toLowerCase() === 'authorization') {
      throw new ConfigurationError(
        'headers must not contain Authorization: set readKey, ingestKey or adminKey instead'
      );
    }
    try {
      new Headers([[name, value]]);
    } catch {
      // The value is left out of the message, since it may be a secret.
      throw new ConfigurationError(`headers has an invalid name or value: ${JSON.stringify(name)}`);
    }
  }
};

/**
 * Creates a normalized, immutable configuration object.
 * Validates the input, strips trailing slashes from `endpointUrl`, and applies defaults.
 * @param config - The raw configuration supplied by the caller.
 * @returns A frozen {@link SearchcraftConfig} with defaults applied.
 * @throws {ConfigurationError} When validation fails (see {@link validateConfig}).
 */
export const createConfig = (config: SearchcraftConfig): Readonly<SearchcraftConfig> => {
  validateConfig(config);

  // Remove trailing slash from endpoint URL
  const endpointUrl = config.endpointUrl.replace(/\/$/, '');

  return Object.freeze({
    ...config,
    endpointUrl,
    timeout: config.timeout ?? 30000, // Default 30 seconds
    headers: config.headers ? Object.freeze({ ...config.headers }) : undefined,
  });
};

/**
 * Gets the appropriate API key for the given operation type.
 * @param config - The client configuration containing the API keys.
 * @param operation - The operation type: `'read'` uses `readKey`, `'write'` uses `ingestKey`, `'admin'` uses `adminKey`.
 * @returns The API key string for the requested operation.
 * @throws {ConfigurationError} When the required key for the operation is not set in the configuration.
 */
export const getApiKey = (
  config: Readonly<SearchcraftConfig>,
  operation: 'read' | 'write' | 'admin'
): ApiKey => {
  let key: ApiKey | undefined;
  let keyName: string;

  if (operation === 'read') {
    key = config.readKey;
    keyName = 'readKey';
  } else if (operation === 'write') {
    key = config.ingestKey;
    keyName = 'ingestKey';
  } else {
    key = config.adminKey;
    keyName = 'adminKey';
  }

  if (!key) {
    throw new ConfigurationError(`${keyName} is required for this operation`);
  }

  return key;
};

/**
 * Gets the key to send to a public route (`GET /healthcheck`, `GET /measure/status`).
 * These routes need no key: the read key is sent when one is configured, and no
 * `Authorization` header otherwise. It never raises a missing-key error.
 * @param config - The client configuration containing the API keys.
 * @returns The read key, or `undefined` when none is configured.
 */
export const getPublicApiKey = (config: Readonly<SearchcraftConfig>): ApiKey | undefined =>
  config.readKey || undefined;
