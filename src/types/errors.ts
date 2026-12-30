/**
 * Error types for the Searchcraft client
 */

/**
 * Base error class for all Searchcraft errors
 */
export class SearchcraftError extends Error {
  constructor(
    message: string,
    public readonly code?: string,
    public readonly statusCode?: number
  ) {
    super(message);
    this.name = 'SearchcraftError';
    Object.setPrototypeOf(this, SearchcraftError.prototype);
  }
}

/**
 * Error thrown when authentication fails: the server answered 401 (missing,
 * unknown or inactive key, or a key without the permission the route needs)
 * or 403. `statusCode` holds the status the server sent.
 */
export class AuthenticationError extends SearchcraftError {
  constructor(message = 'Authentication failed', statusCode = 401) {
    super(message, 'AUTHENTICATION_ERROR', statusCode);
    this.name = 'AuthenticationError';
    Object.setPrototypeOf(this, AuthenticationError.prototype);
  }
}

/**
 * Error thrown when a resource is not found
 */
export class NotFoundError extends SearchcraftError {
  constructor(message = 'Resource not found') {
    super(message, 'NOT_FOUND', 404);
    this.name = 'NotFoundError';
    Object.setPrototypeOf(this, NotFoundError.prototype);
  }
}

/**
 * Error thrown when validation fails
 */
export class ValidationError extends SearchcraftError {
  constructor(
    message: string,
    public readonly field?: string
  ) {
    super(message, 'VALIDATION_ERROR', 400);
    this.name = 'ValidationError';
    Object.setPrototypeOf(this, ValidationError.prototype);
  }
}

/**
 * Error thrown when a network request fails
 */
export class NetworkError extends SearchcraftError {
  constructor(message = 'Network request failed') {
    super(message, 'NETWORK_ERROR');
    this.name = 'NetworkError';
    Object.setPrototypeOf(this, NetworkError.prototype);
  }
}

/**
 * Error thrown when a request is cancelled by the caller through an
 * `AbortSignal`. This is distinct from {@link NetworkError}, which reports
 * timeouts and network failures: an abort is intentional, so callers will
 * usually want to ignore it rather than surface it as a failure.
 *
 * The signal's `reason` (if any) is available as {@link RequestAbortedError.reason}.
 */
export class RequestAbortedError extends SearchcraftError {
  constructor(
    message = 'Request aborted',
    public readonly reason?: unknown
  ) {
    super(message, 'REQUEST_ABORTED');
    this.name = 'RequestAbortedError';
    Object.setPrototypeOf(this, RequestAbortedError.prototype);
  }
}

/**
 * Error thrown when the API returns an error
 */
export class ApiError extends SearchcraftError {
  constructor(
    message: string,
    statusCode: number,
    public readonly response?: unknown
  ) {
    super(message, 'API_ERROR', statusCode);
    this.name = 'ApiError';
    Object.setPrototypeOf(this, ApiError.prototype);
  }
}

/**
 * Error thrown when configuration is invalid
 */
export class ConfigurationError extends SearchcraftError {
  constructor(message: string) {
    super(message, 'CONFIGURATION_ERROR');
    this.name = 'ConfigurationError';
    Object.setPrototypeOf(this, ConfigurationError.prototype);
  }
}
