/**
 * Document management API operations
 */

import { getApiKey } from '../core/config.js';
import type { HttpClient } from '../core/http.js';
import { unwrapData } from '../core/http.js';
import type {
  ApiResponse,
  DocumentDeleteResponse,
  DocumentOperationResponse,
  DocumentWithId,
  IndexName,
  SearchcraftConfig,
  SearchHit,
} from '../types/index.js';
import { ValidationError } from '../types/index.js';
import { escapeSpecialChars } from '../utils/validators.js';

/**
 * `limit` sent with deletes by your own `id`. The engine deletes only the first
 * `limit` matches of a query (20 when omitted); 10,000 is the page size it uses
 * for field-match deletes, and covers a document inserted more than once
 * under the same id.
 */
const DELETE_BY_ID_LIMIT = 10000;

/** Most ids {@link DocumentApi.batchDelete} sends in one request. */
const DELETE_BY_IDS_BATCH_SIZE = 1000;

/**
 * Builds the `exact` clause text matching your own `id` field. The id is
 * written as text and escaped, so spaces and query syntax in it cannot widen
 * the delete to other documents.
 * @param documentId - The source `id` value.
 * @returns The clause text, e.g. `id:a\ b`.
 */
const idMatch = (documentId: string | number): string =>
  `id:${escapeSpecialChars(String(documentId))}`;

/**
 * Document API class
 */
export class DocumentApi {
  constructor(
    private readonly config: Readonly<SearchcraftConfig>,
    private readonly httpClient: HttpClient
  ) {}

  /**
   * Inserts a document into an index.
   * Note: This will always create a new document, even if one exists with the same id.
   * Uses POST /index/:index/documents with array body
   * @param indexName - The name of the index to insert the document into.
   * @param document - The document to insert. Must include an `id` field.
   * @returns A promise resolving to the operation result.
   * @throws {ValidationError} When the document is missing the `id` field.
   * @throws {ConfigurationError} When `ingestKey` is not set in the client configuration.
   * @throws {AuthenticationError} When the API key is invalid or lacks write permissions.
   * @throws {NotFoundError} When the specified index does not exist.
   * @throws {ApiError} When the server returns a non-2xx response.
   * @throws {NetworkError} When the request times out or a network failure occurs.
   */
  async insert(indexName: IndexName, document: DocumentWithId): Promise<DocumentOperationResponse> {
    if (!document.id) {
      throw new ValidationError('Document must have an id field', 'id');
    }

    const apiKey = getApiKey(this.config, 'write');
    const path = `${this.config.endpointUrl}/index/${indexName}/documents`;

    const response = await this.httpClient.request<ApiResponse<DocumentOperationResponse>>(
      {
        method: 'POST',
        path,
        body: [document],
        timeout: this.config.timeout,
      },
      apiKey
    );

    return unwrapData(response);
  }

  /**
   * Deletes a document from an index by its source ID (your own `id` field).
   * Uses DELETE /index/:index/documents/query with an escaped `exact` query on
   * `id` and `limit: 10000`, so copies of a document inserted more than once
   * under the same id are removed too, and whitespace or query syntax in the
   * id cannot widen the query (see {@link escapeSpecialChars}).
   *
   * On a `text` id field (the usual case) the match is by words, not the
   * whole id: the field's tokenizer splits ids at spaces and punctuation and
   * lower-cases them, and the query matches every document whose id contains
   * the given id's words in order. So `delete(index, '1')` also removes
   * `SKU-1`, and `delete(index, 'OR')` also removes `Or-1`. To delete one
   * particular document, use {@link deleteByInternalId}.
   *
   * One request removes at most 10,000 documents. When the result reports a
   * `num_removed` of 10,000, more copies may remain: commit, then delete again.
   * @param indexName - The name of the index to delete the document from.
   * @param documentId - The source `id` value of the document to delete.
   * @returns A promise resolving to the delete operation result.
   * @throws {ValidationError} When `documentId` is falsy.
   * @throws {ConfigurationError} When `ingestKey` is not set in the client configuration.
   * @throws {AuthenticationError} When the API key is invalid or lacks write permissions.
   * @throws {NotFoundError} When the specified index does not exist.
   * @throws {ApiError} When the server returns a non-2xx response.
   * @throws {NetworkError} When the request times out or a network failure occurs.
   */
  async delete(indexName: IndexName, documentId: string | number): Promise<DocumentDeleteResponse> {
    if (!documentId) {
      throw new ValidationError('Document ID is required', 'id');
    }

    const apiKey = getApiKey(this.config, 'write');
    const path = `${this.config.endpointUrl}/index/${indexName}/documents/query`;

    const response = await this.httpClient.request<ApiResponse<DocumentDeleteResponse>>(
      {
        method: 'DELETE',
        path,
        body: {
          query: { exact: { ctx: idMatch(documentId) } },
          limit: DELETE_BY_ID_LIMIT,
        },
        timeout: this.config.timeout,
      },
      apiKey
    );

    return unwrapData(response);
  }

  /**
   * Batch inserts multiple documents into an index.
   * Note: This will always create new documents, even if documents exist with the same ids.
   * Uses POST /index/:index/documents with array body
   * @param indexName - The name of the index to insert documents into.
   * @param documents - A non-empty array of documents to insert. Each must include an `id` field.
   * @returns A promise resolving to the operation result.
   * @throws {ValidationError} When `documents` is empty or any document is missing the `id` field.
   * @throws {ConfigurationError} When `ingestKey` is not set in the client configuration.
   * @throws {AuthenticationError} When the API key is invalid or lacks write permissions.
   * @throws {NotFoundError} When the specified index does not exist.
   * @throws {ApiError} When the server returns a non-2xx response.
   * @throws {NetworkError} When the request times out or a network failure occurs.
   */
  async batchInsert(
    indexName: IndexName,
    documents: ReadonlyArray<DocumentWithId>
  ): Promise<DocumentOperationResponse> {
    if (documents.length === 0) {
      throw new ValidationError('Documents array cannot be empty', 'documents');
    }

    // Validate all documents have IDs
    for (const doc of documents) {
      if (!doc.id) {
        throw new ValidationError('All documents must have an id field', 'id');
      }
    }

    const apiKey = getApiKey(this.config, 'write');
    const path = `${this.config.endpointUrl}/index/${indexName}/documents`;

    const response = await this.httpClient.request<ApiResponse<DocumentOperationResponse>>(
      {
        method: 'POST',
        path,
        body: [...documents],
        timeout: this.config.timeout,
      },
      apiKey
    );

    return unwrapData(response);
  }

  /**
   * Batch deletes multiple documents by their source IDs (your own `id` field).
   * Uses DELETE /index/:index/documents/query with one escaped `should` `exact`
   * clause per id and `limit: 10000`, as {@link delete} does for one id. A
   * repeated id is sent once, in the position of its first occurrence; ids are
   * compared by their escaped clause text, so `3` and `'3'` are the same id.
   *
   * On a `text` id field each id matches by words, not the whole id, as
   * described for {@link delete}: `batchDelete(index, ['1'])` also removes
   * `SKU-1`.
   *
   * One request removes at most 10,000 documents, counting every copy of
   * every id in it.
   *
   * More than 1,000 ids are sent as several requests of at most 1,000 ids
   * each, one after another; the result then adds up `num_removed` and keeps
   * the last `detail`. Because `num_removed` is the sum of the requests'
   * counts:
   *
   * - a `num_removed` of 10,000 or more means one request may have reached
   *   the limit and more may remain: commit, then delete again. Checking for
   *   exactly 10,000 misses a capped request followed by others;
   * - a document matched by two different ids in different requests counts
   *   twice until the deletes are committed.
   *
   * If a request fails, the error is thrown and the batches sent before it
   * have already been deleted; the error does not say which ids were sent.
   * Each request matches the index as it is when the request arrives, so a
   * document inserted under one of the ids while earlier requests run is
   * deleted too. To delete particular documents rather than whatever carries
   * the ids at the time, delete them by internal ID with
   * {@link deleteByInternalId}.
   * @param indexName - The name of the index to delete documents from.
   * @param documentIds - A non-empty array of source `id` values to delete.
   * @returns A promise resolving to the delete operation result.
   * @throws {ValidationError} When `documentIds` is empty.
   * @throws {ConfigurationError} When `ingestKey` is not set in the client configuration.
   * @throws {AuthenticationError} When the API key is invalid or lacks write permissions.
   * @throws {NotFoundError} When the specified index does not exist.
   * @throws {ApiError} When the server returns a non-2xx response.
   * @throws {NetworkError} When the request times out or a network failure occurs.
   */
  async batchDelete(
    indexName: IndexName,
    documentIds: ReadonlyArray<string | number>
  ): Promise<DocumentDeleteResponse> {
    if (documentIds.length === 0) {
      throw new ValidationError('Document IDs array cannot be empty', 'documentIds');
    }

    const apiKey = getApiKey(this.config, 'write');
    const path = `${this.config.endpointUrl}/index/${indexName}/documents/query`;

    // A Set keeps first-occurrence order. Until a commit, a later request
    // counts a document an earlier one already deleted, so a repeated id in a
    // later batch would inflate `num_removed`.
    const clauses = [...new Set(documentIds.map(idMatch))];

    const deleteBatch = async (batch: ReadonlyArray<string>): Promise<DocumentDeleteResponse> => {
      const response = await this.httpClient.request<ApiResponse<DocumentDeleteResponse>>(
        {
          method: 'DELETE',
          path,
          body: {
            query: batch.map((ctx) => ({ occur: 'should', exact: { ctx } })),
            limit: DELETE_BY_ID_LIMIT,
          },
          timeout: this.config.timeout,
        },
        apiKey
      );
      return unwrapData(response);
    };

    let result = await deleteBatch(clauses.slice(0, DELETE_BY_IDS_BATCH_SIZE));
    for (
      let start = DELETE_BY_IDS_BATCH_SIZE;
      start < clauses.length;
      start += DELETE_BY_IDS_BATCH_SIZE
    ) {
      const next = await deleteBatch(clauses.slice(start, start + DELETE_BY_IDS_BATCH_SIZE));
      result = { num_removed: result.num_removed + next.num_removed, detail: next.detail };
    }
    return result;
  }

  /**
   * Deletes a document by Searchcraft's internal ID.
   * Uses DELETE /index/:index/documents/:document_id
   * The internal ID is the `document_id` on a search hit, as opposed to
   * {@link delete}, which matches on your own `id` field.
   * @param indexName - The name of the index to delete from.
   * @param internalId - Searchcraft's internal document ID.
   * @returns A promise resolving to the operation result.
   * @throws {ConfigurationError} When `ingestKey` is not set in the client configuration.
   * @throws {AuthenticationError} When the API key is invalid or lacks write permissions.
   * @throws {NotFoundError} When the specified index does not exist.
   * @throws {ApiError} When the server returns a non-2xx response.
   * @throws {NetworkError} When the request times out or a network failure occurs.
   */
  async deleteByInternalId(
    indexName: IndexName,
    internalId: string
  ): Promise<DocumentOperationResponse> {
    const apiKey = getApiKey(this.config, 'write');
    const path = `${this.config.endpointUrl}/index/${indexName}/documents/${internalId}`;

    const response = await this.httpClient.request<ApiResponse<DocumentOperationResponse>>(
      { method: 'DELETE', path, timeout: this.config.timeout },
      apiKey
    );

    return unwrapData(response);
  }

  /**
   * Deletes all documents from an index.
   * Uses DELETE /index/:index/documents/all
   * @param indexName - The name of the index to clear.
   * @returns A promise resolving to the operation result.
   * @throws {ConfigurationError} When `ingestKey` is not set in the client configuration.
   * @throws {AuthenticationError} When the API key is invalid or lacks write permissions.
   * @throws {NotFoundError} When the specified index does not exist.
   * @throws {ApiError} When the server returns a non-2xx response.
   * @throws {NetworkError} When the request times out or a network failure occurs.
   */
  async deleteAll(indexName: IndexName): Promise<DocumentOperationResponse> {
    const apiKey = getApiKey(this.config, 'write');
    const path = `${this.config.endpointUrl}/index/${indexName}/documents/all`;

    const response = await this.httpClient.request<ApiResponse<DocumentOperationResponse>>(
      {
        method: 'DELETE',
        path,
        timeout: this.config.timeout,
      },
      apiKey
    );

    return unwrapData(response);
  }

  /**
   * Gets a document by its internal Searchcraft ID (`_id`).
   * Uses GET /index/:index/documents/:document_id
   * @param indexName - The name of the index to retrieve the document from.
   * @param internalId - The internal Searchcraft `_id` of the document (not the source `id`).
   * @returns A promise resolving to a {@link SearchHit} containing the document, internal ID, score, and source index.
   * @throws {ConfigurationError} When `readKey` is not set in the client configuration.
   * @throws {AuthenticationError} When the API key is invalid or lacks read permissions.
   * @throws {NotFoundError} When the document or index does not exist.
   * @throws {ApiError} When the server returns a non-2xx response.
   * @throws {NetworkError} When the request times out or a network failure occurs.
   */
  async get<T = unknown>(indexName: IndexName, internalId: string): Promise<SearchHit<T>> {
    const apiKey = getApiKey(this.config, 'read');
    const path = `${this.config.endpointUrl}/index/${indexName}/documents/${internalId}`;

    const response = await this.httpClient.request<ApiResponse<SearchHit<T>>>(
      {
        method: 'GET',
        path,
        timeout: this.config.timeout,
      },
      apiKey
    );

    return unwrapData(response);
  }
}
