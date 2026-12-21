import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DocumentApi } from '../../src/api/documents';
import type { HttpClient } from '../../src/core/http';
import type { DocumentWithId } from '../../src/types/index';
import { createApiKey, createIndexName, ValidationError } from '../../src/types/index';

describe('DocumentApi', () => {
  const mockConfig = {
    endpointUrl: 'http://localhost:8000',
    readKey: createApiKey('test-read-key'),
    ingestKey: createApiKey('test-ingest-key'),
    timeout: 30000,
  };

  const mockHttpClient: HttpClient = {
    request: vi.fn(),
    stream: vi.fn(),
  };

  const deleted = (num_removed: number) => ({
    status: 200,
    headers: {},
    data: { status: 200, data: { num_removed, detail: 'documents deleted.' } },
  });

  beforeEach(() => {
    vi.mocked(mockHttpClient.request).mockReset();
  });

  describe('insert', () => {
    it('should insert a document', async () => {
      const mockPayload = 'changes accepted. make sure to commit or rollback.';
      const mockResponse = {
        status: 200,
        headers: {},
        data: { status: 200, data: mockPayload },
      };

      vi.mocked(mockHttpClient.request).mockResolvedValueOnce(mockResponse);

      const api = new DocumentApi(mockConfig, mockHttpClient);
      const indexName = createIndexName('test-index');
      const document = { id: '123', title: 'Test' };

      const result = await api.insert(indexName, document);

      expect(result).toEqual(mockPayload);
      expect(mockHttpClient.request).toHaveBeenCalledWith(
        expect.objectContaining({
          method: 'POST',
          path: 'http://localhost:8000/index/test-index/documents',
          body: [document],
        }),
        'test-ingest-key'
      );
    });

    it('should throw ValidationError if document has no id', async () => {
      const api = new DocumentApi(mockConfig, mockHttpClient);
      const indexName = createIndexName('test-index');
      // Intentionally create an invalid document without id to test validation
      const document = { title: 'Test' } as unknown as DocumentWithId;

      await expect(api.insert(indexName, document)).rejects.toThrow(ValidationError);
    });
  });

  describe('delete', () => {
    it('should delete a document by query', async () => {
      const mockPayload = {
        detail: 'deletion request accepted. make sure to commit or rollback.',
        num_removed: 1,
      };
      const mockResponse = {
        status: 200,
        headers: {},
        data: { status: 200, data: mockPayload },
      };

      vi.mocked(mockHttpClient.request).mockResolvedValueOnce(mockResponse);

      const api = new DocumentApi(mockConfig, mockHttpClient);
      const indexName = createIndexName('test-index');

      const result = await api.delete(indexName, '123');

      expect(result).toEqual(mockPayload);
      expect(mockHttpClient.request).toHaveBeenCalledWith(
        expect.objectContaining({
          method: 'DELETE',
          path: 'http://localhost:8000/index/test-index/documents/query',
          body: {
            query: {
              exact: {
                ctx: 'id:123',
              },
            },
            limit: 10000,
          },
        }),
        'test-ingest-key'
      );
    });

    // fixtures/requests/documents.json → OPS-021-delete-by-id-string
    it('sends an exact query on a text id with the page limit', async () => {
      vi.mocked(mockHttpClient.request).mockResolvedValueOnce(deleted(1));

      const result = await new DocumentApi(mockConfig, mockHttpClient).delete(
        createIndexName('products'),
        'SKU-1'
      );

      expect(result).toEqual({ num_removed: 1, detail: 'documents deleted.' });
      expect(mockHttpClient.request).toHaveBeenLastCalledWith(
        {
          method: 'DELETE',
          path: 'http://localhost:8000/index/products/documents/query',
          body: { query: { exact: { ctx: 'id:SKU-1' } }, limit: 10000 },
          timeout: 30000,
        },
        'test-ingest-key'
      );
    });

    // fixtures/requests/documents.json → OPS-021-delete-by-id-number
    it('writes a numeric id as its decimal digits', async () => {
      vi.mocked(mockHttpClient.request).mockResolvedValueOnce(deleted(1));

      await new DocumentApi(mockConfig, mockHttpClient).delete(createIndexName('products'), 42);

      expect(mockHttpClient.request).toHaveBeenLastCalledWith(
        expect.objectContaining({
          body: { query: { exact: { ctx: 'id:42' } }, limit: 10000 },
        }),
        'test-ingest-key'
      );
    });

    // fixtures/requests/documents.json → OPS-021-delete-by-id-with-query-syntax
    it('escapes spaces and query syntax so they cannot widen the delete', async () => {
      vi.mocked(mockHttpClient.request).mockResolvedValueOnce(deleted(0));

      await new DocumentApi(mockConfig, mockHttpClient).delete(
        createIndexName('products'),
        'a b:(c)'
      );

      expect(mockHttpClient.request).toHaveBeenLastCalledWith(
        expect.objectContaining({
          body: { query: { exact: { ctx: 'id:a\\ b\\:\\(c\\)' } }, limit: 10000 },
        }),
        'test-ingest-key'
      );
    });

    // fixtures/requests/documents.json → OPS-021-delete-by-id-comparison
    it('escapes a comparison sign so the id is not read as a range', async () => {
      vi.mocked(mockHttpClient.request).mockResolvedValueOnce(deleted(1));

      await new DocumentApi(mockConfig, mockHttpClient).delete(createIndexName('products'), '>10');

      expect(mockHttpClient.request).toHaveBeenLastCalledWith(
        expect.objectContaining({
          body: { query: { exact: { ctx: 'id:\\>10' } }, limit: 10000 },
        }),
        'test-ingest-key'
      );
    });

    // fixtures/requests/documents.json → OPS-021-delete-by-id-tab
    it('escapes a tab so the id is not split into two terms', async () => {
      vi.mocked(mockHttpClient.request).mockResolvedValueOnce(deleted(1));

      await new DocumentApi(mockConfig, mockHttpClient).delete(createIndexName('products'), 'a\tb');

      expect(mockHttpClient.request).toHaveBeenLastCalledWith(
        expect.objectContaining({
          body: { query: { exact: { ctx: 'id:a\\\tb' } }, limit: 10000 },
        }),
        'test-ingest-key'
      );
    });

    // fixtures/requests/documents.json → OPS-021-delete-by-ids-reserved-word-and-regex-shape
    it('escapes ids the parser would read as an operator or a regular expression', async () => {
      vi.mocked(mockHttpClient.request).mockResolvedValueOnce(deleted(3));

      await new DocumentApi(mockConfig, mockHttpClient).batchDelete(createIndexName('products'), [
        'OR',
        '/sku/',
        'IN-7',
      ]);

      expect(mockHttpClient.request).toHaveBeenLastCalledWith(
        expect.objectContaining({
          body: {
            query: [
              { occur: 'should', exact: { ctx: 'id:\\OR' } },
              { occur: 'should', exact: { ctx: 'id:\\/sku/' } },
              { occur: 'should', exact: { ctx: 'id:IN-7' } },
            ],
            limit: 10000,
          },
        }),
        'test-ingest-key'
      );
    });

    // fixtures/requests/documents.json → OPS-021-delete-by-id-leading-minus
    it('escapes a leading minus so the query is not a 400', async () => {
      vi.mocked(mockHttpClient.request).mockResolvedValueOnce(deleted(1));

      await new DocumentApi(mockConfig, mockHttpClient).delete(createIndexName('products'), '-sku');

      expect(mockHttpClient.request).toHaveBeenLastCalledWith(
        expect.objectContaining({
          body: { query: { exact: { ctx: 'id:\\-sku' } }, limit: 10000 },
        }),
        'test-ingest-key'
      );
    });

    it('should throw ValidationError if documentId is empty', async () => {
      const api = new DocumentApi(mockConfig, mockHttpClient);
      const indexName = createIndexName('test-index');

      await expect(api.delete(indexName, '')).rejects.toThrow(ValidationError);
    });
  });

  describe('batchInsert', () => {
    it('should batch insert documents', async () => {
      const mockPayload = 'changes accepted. make sure to commit or rollback.';
      const mockResponse = {
        status: 200,
        headers: {},
        data: { status: 200, data: mockPayload },
      };

      vi.mocked(mockHttpClient.request).mockResolvedValueOnce(mockResponse);

      const api = new DocumentApi(mockConfig, mockHttpClient);
      const indexName = createIndexName('test-index');
      const documents = [
        { id: '1', title: 'Test 1' },
        { id: '2', title: 'Test 2' },
      ];

      const result = await api.batchInsert(indexName, documents);

      expect(result).toEqual(mockPayload);
      expect(mockHttpClient.request).toHaveBeenCalledWith(
        expect.objectContaining({
          method: 'POST',
          path: 'http://localhost:8000/index/test-index/documents',
          body: documents,
        }),
        'test-ingest-key'
      );
    });

    it('should throw ValidationError if documents array is empty', async () => {
      const api = new DocumentApi(mockConfig, mockHttpClient);
      const indexName = createIndexName('test-index');

      await expect(api.batchInsert(indexName, [])).rejects.toThrow(ValidationError);
    });

    it('should throw ValidationError if any document has no id', async () => {
      const api = new DocumentApi(mockConfig, mockHttpClient);
      const indexName = createIndexName('test-index');
      // Intentionally create an array with one invalid document (missing id) to test validation
      const documents = [
        { id: '1', title: 'Test 1' },
        { title: 'Test 2' },
      ] as unknown as ReadonlyArray<DocumentWithId>;

      await expect(api.batchInsert(indexName, documents)).rejects.toThrow(ValidationError);
    });
  });

  describe('batchDelete', () => {
    // fixtures/requests/documents.json → OPS-021-delete-by-ids
    it('sends one escaped should clause per id with the page limit', async () => {
      vi.mocked(mockHttpClient.request).mockResolvedValueOnce(deleted(3));

      const result = await new DocumentApi(mockConfig, mockHttpClient).batchDelete(
        createIndexName('products'),
        ['SKU-1', 'SKU 2', 3]
      );

      expect(result).toEqual({ num_removed: 3, detail: 'documents deleted.' });
      expect(mockHttpClient.request).toHaveBeenCalledTimes(1);
      expect(mockHttpClient.request).toHaveBeenLastCalledWith(
        {
          method: 'DELETE',
          path: 'http://localhost:8000/index/products/documents/query',
          body: {
            query: [
              { occur: 'should', exact: { ctx: 'id:SKU-1' } },
              { occur: 'should', exact: { ctx: 'id:SKU\\ 2' } },
              { occur: 'should', exact: { ctx: 'id:3' } },
            ],
            limit: 10000,
          },
          timeout: 30000,
        },
        'test-ingest-key'
      );
    });

    // fixtures/requests/documents.json → OPS-021-delete-by-ids-repeated
    it('sends a repeated id once, comparing the escaped clause text', async () => {
      vi.mocked(mockHttpClient.request).mockResolvedValueOnce(deleted(2));

      const result = await new DocumentApi(mockConfig, mockHttpClient).batchDelete(
        createIndexName('products'),
        ['SKU-1', 3, 'SKU-1', '3']
      );

      expect(result).toEqual({ num_removed: 2, detail: 'documents deleted.' });
      expect(mockHttpClient.request).toHaveBeenCalledTimes(1);
      expect(mockHttpClient.request).toHaveBeenLastCalledWith(
        expect.objectContaining({
          body: {
            query: [
              { occur: 'should', exact: { ctx: 'id:SKU-1' } },
              { occur: 'should', exact: { ctx: 'id:3' } },
            ],
            limit: 10000,
          },
        }),
        'test-ingest-key'
      );
    });

    it('removes repeated ids before splitting, so a repeat never reaches a later request', async () => {
      vi.mocked(mockHttpClient.request).mockResolvedValueOnce(deleted(1000));
      const ids = [...Array.from({ length: 1000 }, (_, i) => `doc-${i}`), 'doc-0', 'doc-999'];

      const result = await new DocumentApi(mockConfig, mockHttpClient).batchDelete(
        createIndexName('products'),
        ids
      );

      expect(result).toEqual({ num_removed: 1000, detail: 'documents deleted.' });
      expect(mockHttpClient.request).toHaveBeenCalledTimes(1);
      const [options] = vi.mocked(mockHttpClient.request).mock.calls[0] ?? [];
      const body = options?.body as { query: unknown[] };
      expect(body.query).toHaveLength(1000);
      expect(body.query[999]).toEqual({ occur: 'should', exact: { ctx: 'id:doc-999' } });
    });

    it('splits more than 1,000 ids into requests of at most 1,000 and adds up the results', async () => {
      vi.mocked(mockHttpClient.request)
        .mockResolvedValueOnce(deleted(1000))
        .mockResolvedValueOnce(deleted(1000))
        .mockResolvedValueOnce(deleted(1));
      const ids = Array.from({ length: 2001 }, (_, i) => `doc-${i}`);

      const result = await new DocumentApi(mockConfig, mockHttpClient).batchDelete(
        createIndexName('products'),
        ids
      );

      expect(result).toEqual({ num_removed: 2001, detail: 'documents deleted.' });
      const calls = vi.mocked(mockHttpClient.request).mock.calls;
      expect(calls).toHaveLength(3);
      const sent = calls.map(([options]) => options.body as { query: unknown[]; limit: number });
      expect(sent.map((body) => body.query.length)).toEqual([1000, 1000, 1]);
      expect(sent.every((body) => body.limit === 10000)).toBe(true);
      expect(sent[0]?.query[0]).toEqual({ occur: 'should', exact: { ctx: 'id:doc-0' } });
      expect(sent[2]?.query[0]).toEqual({ occur: 'should', exact: { ctx: 'id:doc-2000' } });
    });

    it('stops at the first failed request and throws its error', async () => {
      vi.mocked(mockHttpClient.request)
        .mockResolvedValueOnce(deleted(1000))
        .mockRejectedValueOnce(new Error('boom'));
      const ids = Array.from({ length: 2500 }, (_, i) => i);

      await expect(
        new DocumentApi(mockConfig, mockHttpClient).batchDelete(createIndexName('products'), ids)
      ).rejects.toThrow('boom');
      expect(mockHttpClient.request).toHaveBeenCalledTimes(2);
    });

    it('should throw ValidationError if documentIds array is empty', async () => {
      const api = new DocumentApi(mockConfig, mockHttpClient);
      const indexName = createIndexName('test-index');

      await expect(api.batchDelete(indexName, [])).rejects.toThrow(ValidationError);
    });
  });

  describe('deleteAll', () => {
    it('should delete all documents from an index', async () => {
      const mockPayload = 'deletion request accepted. make sure to commit or rollback.';
      const mockResponse = {
        status: 200,
        headers: {},
        data: { status: 200, data: mockPayload },
      };

      vi.mocked(mockHttpClient.request).mockResolvedValueOnce(mockResponse);

      const api = new DocumentApi(mockConfig, mockHttpClient);
      const indexName = createIndexName('test-index');

      const result = await api.deleteAll(indexName);

      expect(result).toEqual(mockPayload);
      expect(mockHttpClient.request).toHaveBeenCalledWith(
        expect.objectContaining({
          method: 'DELETE',
          path: 'http://localhost:8000/index/test-index/documents/all',
        }),
        'test-ingest-key'
      );
    });
  });

  describe('get', () => {
    it('should get a document by internal ID and return a SearchHit', async () => {
      const mockHit = {
        doc: { id: '123', title: 'Test' },
        document_id: 'internal-id',
        score: 1.0,
        source_index: 'test-index',
      };
      const mockPayload = mockHit;
      const mockResponse = {
        status: 200,
        headers: {},
        data: { status: 200, data: mockPayload },
      };

      vi.mocked(mockHttpClient.request).mockResolvedValueOnce(mockResponse);

      const api = new DocumentApi(mockConfig, mockHttpClient);
      const indexName = createIndexName('test-index');

      const result = await api.get(indexName, 'internal-id');

      expect(result).toEqual(mockHit);
      expect(result.doc).toEqual({ id: '123', title: 'Test' });
      expect(result.document_id).toBe('internal-id');
      expect(mockHttpClient.request).toHaveBeenCalledWith(
        expect.objectContaining({
          method: 'GET',
          path: 'http://localhost:8000/index/test-index/documents/internal-id',
        }),
        'test-read-key'
      );
    });
  });

  describe('deleteByInternalId', () => {
    it('should delete a document by its internal Searchcraft id', async () => {
      vi.mocked(mockHttpClient.request).mockResolvedValueOnce({
        status: 200,
        data: { status: 200, data: 'deleted' },
        headers: {},
      });

      const api = new DocumentApi(mockConfig, mockHttpClient);
      const result = await api.deleteByInternalId(createIndexName('test-index'), '12345');

      expect(result).toBe('deleted');
      expect(mockHttpClient.request).toHaveBeenCalledWith(
        expect.objectContaining({
          method: 'DELETE',
          path: 'http://localhost:8000/index/test-index/documents/12345',
        }),
        'test-ingest-key'
      );
    });
  });
});
