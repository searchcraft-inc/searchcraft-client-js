/**
 * HTTP client for making requests to the Searchcraft API
 */

import type {
  ApiKey,
  ApiResponse,
  HttpRequestOptions,
  HttpResponse,
  HttpStreamResponse,
} from '../types/index.js';
import {
  ApiError,
  AuthenticationError,
  NetworkError,
  NotFoundError,
  RequestAbortedError,
} from '../types/index.js';
import { CLIENT_USER_AGENT, isNodeRuntime } from './version.js';

/**
 * HTTP client interface for dependency injection
 */
export interface HttpClient {
  /**
   * Executes an HTTP request against the Searchcraft API.
   * The timeout, when provided, is one deadline for the whole call, reading the
   * response body included.
   * @param options - Request options including method, path, optional body, headers, and timeout.
   * @param apiKey - The API key to send as the `Authorization` header. `undefined` means
   *   send no `Authorization` header at all; the client does this only for the public
   *   routes (`GET /healthcheck`, `GET /measure/status`) when no read key is configured.
   * @returns A promise resolving to the typed HTTP response.
   * @throws {AuthenticationError} When the server responds with 401 or 403.
   * @throws {NotFoundError} When the server responds with 404.
   * @throws {ApiError} When the server responds with any other non-2xx status.
   * @throws {NetworkError} When the request times out or a network-level failure occurs.
   * @throws {RequestAbortedError} When `options.signal` is aborted before the request completes.
   */
  request<T>(options: HttpRequestOptions, apiKey?: ApiKey): Promise<HttpResponse<T>>;

  /**
   * Executes an HTTP request and returns the raw body as a readable stream.
   * Intended for Server-Sent Events endpoints such as search summary streaming.
   * The timeout, when provided, bounds only the initial response - not the
   * duration of the stream - so callers may safely read long-running streams.
   *
   * Implementations must send `Accept: text/event-stream` and nothing that
   * prefers `application/json`: from engine 0.12.0 a summary request whose
   * `Accept` prefers JSON is answered with one JSON document instead of a stream.
   * @param options - Request options including method, path, optional body, headers, and timeout.
   * @param apiKey - The API key to send as the `Authorization` header, or `undefined` for none.
   * @returns A promise resolving to a {@link HttpStreamResponse} with the body stream.
   * @throws {AuthenticationError} When the server responds with 401 or 403.
   * @throws {NotFoundError} When the server responds with 404.
   * @throws {ApiError} When the server responds with any other non-2xx status.
   * @throws {NetworkError} When the initial response times out or a network-level failure occurs.
   * @throws {RequestAbortedError} When `options.signal` is aborted before the response arrives.
   *   Aborting later cancels the body stream, which errors while being read.
   */
  stream(options: HttpRequestOptions, apiKey?: ApiKey): Promise<HttpStreamResponse>;
}

/**
 * Returns an HTTP client that sends `headers` with every request and stream it
 * passes on to `httpClient`. Wrapping the client once means no API module has to
 * remember the configured headers, and custom {@link HttpClient}
 * implementations receive them in `options.headers`.
 * @param httpClient - The client that sends the requests.
 * @param headers - The configured headers. A header set on a single request wins
 *   over a configured one of the same name, in any letter case.
 * @returns The wrapped client, or `httpClient` itself when there are no headers to add.
 */
export const withDefaultHeaders = (
  httpClient: HttpClient,
  headers: Readonly<Record<string, string>> | undefined
): HttpClient => {
  if (!headers || Object.keys(headers).length === 0) return httpClient;

  const merge = (options: HttpRequestOptions): HttpRequestOptions => {
    const requestNames = new Set(
      Object.keys(options.headers ?? {}).map((name) => name.toLowerCase())
    );
    const defaults = Object.entries(headers).filter(
      ([name]) => !requestNames.has(name.toLowerCase())
    );
    return { ...options, headers: { ...Object.fromEntries(defaults), ...options.headers } };
  };

  return {
    request: <T>(options: HttpRequestOptions, apiKey?: ApiKey) =>
      httpClient.request<T>(merge(options), apiKey),
    stream: (options, apiKey) => httpClient.stream(merge(options), apiKey),
  };
};

/**
 * Creates headers for the request. Custom headers never replace the ones the
 * client manages: `Authorization` and `Content-Type` are dropped from
 * `customHeaders` in any letter case, and on Node.js a custom `User-Agent` goes
 * in front of the client's own.
 * @param apiKey - The API key used for the `Authorization` header; `undefined` omits the header.
 * @param customHeaders - Optional additional headers to merge in.
 * @returns A headers record with `Content-Type` and, when a key is given, `Authorization` set.
 */
const createHeaders = (
  apiKey: ApiKey | undefined,
  customHeaders?: Readonly<Record<string, string>>
): Record<string, string> => {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (apiKey !== undefined) {
    headers.Authorization = apiKey;
  }
  // `User-Agent` is a forbidden header in browsers and setting it has no
  // effect, so only emit one when running server-side on Node.js.
  const isNode = isNodeRuntime();
  if (isNode) {
    headers['User-Agent'] = CLIENT_USER_AGENT;
  }
  for (const [name, value] of Object.entries(customHeaders ?? {})) {
    const lowerName = name.toLowerCase();
    if (lowerName === 'authorization' || lowerName === 'content-type') continue;
    if (lowerName === 'user-agent' && isNode) {
      headers['User-Agent'] = `${value} ${CLIENT_USER_AGENT}`.trim();
    } else {
      headers[name] = value;
    }
  }
  return headers;
};

/**
 * Creates headers for a Server-Sent Events request: the usual headers with
 * `Accept: text/event-stream`, replacing any `Accept` (in any letter case)
 * from `customHeaders`, so the engine never answers with JSON instead.
 * @param apiKey - The API key used for the `Authorization` header; `undefined` omits the header.
 * @param customHeaders - Optional additional headers to merge in.
 * @returns A headers record whose only `Accept` header is `text/event-stream`.
 */
const createStreamHeaders = (
  apiKey: ApiKey | undefined,
  customHeaders?: Readonly<Record<string, string>>
): Record<string, string> => {
  const headers = Object.entries(createHeaders(apiKey, customHeaders)).filter(
    ([name]) => name.toLowerCase() !== 'accept'
  );
  return { ...Object.fromEntries(headers), Accept: 'text/event-stream' };
};

/**
 * Extracts the human-readable message from an error body.
 *
 * The engine reports failures through the same `{ status, data }` envelope it
 * uses for successes, with the message as the `data` string. A `message` field
 * is also accepted for proxies and older deployments.
 * @param body - The parsed response body.
 * @returns The error message, falling back to a generic string.
 */
const extractErrorMessage = (body: unknown): string => {
  if (typeof body === 'string' && body !== '') return body;
  if (typeof body === 'object' && body !== null) {
    const record = body as Record<string, unknown>;
    if (typeof record.data === 'string' && record.data !== '') return record.data;
    if (typeof record.message === 'string' && record.message !== '') return record.message;
  }
  return 'Request failed';
};

/**
 * Unwraps the `{ status, data }` envelope every Searchcraft endpoint returns.
 * @param response - The HTTP response whose body is an enveloped payload.
 * @returns The endpoint payload.
 */
export const unwrapData = <T>(response: HttpResponse<ApiResponse<T>>): T => response.data.data;

/**
 * Throws a {@link RequestAbortedError} if the caller's signal has been aborted.
 * @param signal - The caller-supplied signal, if any.
 * @throws {RequestAbortedError} When `signal` is already aborted.
 */
export const throwIfAborted = (signal: AbortSignal | undefined): void => {
  if (signal?.aborted) {
    throw new RequestAbortedError('Request aborted', signal.reason);
  }
};

/**
 * Combines the internal timeout signal with the caller's signal so that
 * either one cancels the request.
 * @param timeoutSignal - The signal driven by the request timeout.
 * @param signal - The caller-supplied signal, if any.
 * @returns A signal that aborts when either input aborts.
 */
const combineSignals = (
  timeoutSignal: AbortSignal,
  signal: AbortSignal | undefined
): AbortSignal => (signal ? AbortSignal.any([timeoutSignal, signal]) : timeoutSignal);

/**
 * Reports whether the caller's signal, rather than the timeout, cancelled the
 * request. The combined signal keeps the reason of whichever input aborted
 * first, so a caller abort that lands after the timeout is not misreported.
 * @param fetchSignal - The combined signal passed to fetch.
 * @param signal - The caller-supplied signal, if any.
 * @returns `true` when the caller's signal aborted first.
 */
const abortedByCaller = (
  fetchSignal: AbortSignal,
  signal: AbortSignal | undefined
): signal is AbortSignal =>
  signal !== undefined && fetchSignal.aborted && fetchSignal.reason === signal.reason;

/**
 * Handles HTTP errors and throws the appropriate typed error.
 * @param status - The HTTP response status code.
 * @param data - The parsed response body, used to extract the error message.
 * @throws {AuthenticationError} When `status` is 401 or 403.
 * @throws {NotFoundError} When `status` is 404.
 * @throws {ApiError} For all other non-2xx status codes.
 */
const handleHttpError = (status: number, data: unknown): never => {
  const errorMessage = extractErrorMessage(data);

  switch (status) {
    case 401:
    case 403:
      throw new AuthenticationError(errorMessage, status);
    case 404:
      throw new NotFoundError(errorMessage);
    default:
      throw new ApiError(errorMessage, status, data);
  }
};

/**
 * Default fetch-based HTTP client implementation
 */
export class FetchHttpClient implements HttpClient {
  /**
   * Executes an HTTP request using the browser/Node.js Fetch API.
   * @param options - Request options including method, path, optional body, headers, and timeout.
   * @param apiKey - The API key to send as the `Authorization` header, or `undefined` for none.
   * @returns A promise resolving to the typed HTTP response.
   * @throws {AuthenticationError} When the server responds with 401 or 403.
   * @throws {NotFoundError} When the server responds with 404.
   * @throws {ApiError} When the server responds with any other non-2xx status.
   * @throws {NetworkError} When the request times out or a network-level failure occurs.
   * @throws {RequestAbortedError} When `options.signal` is aborted before the request completes.
   */
  async request<T>(options: HttpRequestOptions, apiKey?: ApiKey): Promise<HttpResponse<T>> {
    const { method, path, body, headers: customHeaders, timeout = 30000, signal } = options;

    throwIfAborted(signal);

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeout);
    const fetchSignal = combineSignals(controller.signal, signal);

    try {
      const response = await fetch(path, {
        method,
        headers: createHeaders(apiKey, customHeaders),
        body: body ? JSON.stringify(body) : undefined,
        signal: fetchSignal,
      });

      // The timeout keeps running here: it covers reading the body too.
      const data = (await response.json()) as T;

      if (!response.ok) {
        handleHttpError(response.status, data);
      }

      // Extract headers
      const responseHeaders: Record<string, string> = {};
      response.headers.forEach((value, key) => {
        responseHeaders[key] = value;
      });

      return {
        status: response.status,
        data,
        headers: Object.freeze(responseHeaders),
      };
    } catch (error) {
      // Re-throw our custom errors, even if the caller aborted after they occurred
      if (
        error instanceof ApiError ||
        error instanceof AuthenticationError ||
        error instanceof NotFoundError
      ) {
        throw error;
      }

      if (abortedByCaller(fetchSignal, signal)) {
        throw new RequestAbortedError('Request aborted', signal.reason);
      }

      if (error instanceof Error) {
        if (error.name === 'AbortError') {
          throw new NetworkError('Request timeout');
        }
        throw new NetworkError(error.message);
      }

      throw new NetworkError('Unknown error occurred');
    } finally {
      clearTimeout(timeoutId);
    }
  }

  async stream(options: HttpRequestOptions, apiKey?: ApiKey): Promise<HttpStreamResponse> {
    const { method, path, body, headers: customHeaders, timeout = 30000, signal } = options;

    throwIfAborted(signal);

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeout);
    const fetchSignal = combineSignals(controller.signal, signal);

    try {
      const response = await fetch(path, {
        method,
        headers: createStreamHeaders(apiKey, customHeaders),
        body: body ? JSON.stringify(body) : undefined,
        signal: fetchSignal,
      });

      clearTimeout(timeoutId);

      if (!response.ok) {
        let errorBody: unknown = null;
        try {
          const text = await response.text();
          if (text) {
            try {
              errorBody = JSON.parse(text);
            } catch {
              errorBody = { message: text };
            }
          }
        } catch {
          errorBody = null;
        }
        handleHttpError(response.status, errorBody);
      }

      if (!response.body) {
        throw new NetworkError('Response body is not a readable stream');
      }

      const responseHeaders: Record<string, string> = {};
      response.headers.forEach((value, key) => {
        responseHeaders[key] = value;
      });

      return {
        status: response.status,
        body: response.body,
        headers: Object.freeze(responseHeaders),
      };
    } catch (error) {
      clearTimeout(timeoutId);

      if (
        error instanceof ApiError ||
        error instanceof AuthenticationError ||
        error instanceof NotFoundError ||
        error instanceof NetworkError
      ) {
        throw error;
      }

      if (abortedByCaller(fetchSignal, signal)) {
        throw new RequestAbortedError('Request aborted', signal.reason);
      }

      if (error instanceof Error) {
        if (error.name === 'AbortError') {
          throw new NetworkError('Request timeout');
        }
        throw new NetworkError(error.message);
      }

      throw new NetworkError('Unknown error occurred');
    }
  }
}

/**
 * Creates a default fetch-based HTTP client.
 * @returns A new {@link FetchHttpClient} instance.
 */
export const createHttpClient = (): HttpClient => {
  return new FetchHttpClient();
};
