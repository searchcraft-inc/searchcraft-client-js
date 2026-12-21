import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SearchApi } from '../../src/api/search';
import type { HttpClient } from '../../src/core/http';
import type { SearchRequest } from '../../src/types/index';
import {
  ConfigurationError,
  createApiKey,
  createFederationName,
  createIndexName,
  RequestAbortedError,
  ValidationError,
} from '../../src/types/index';

function stringsToStream(chunks: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(chunk));
      }
      controller.close();
    },
  });
}

describe('SearchApi', () => {
  const mockConfig = {
    endpointUrl: 'http://localhost:8000',
    readKey: createApiKey('test-read-key'),
    timeout: 30000,
  };

  const mockHttpClient: HttpClient = {
    request: vi.fn(),
    stream: vi.fn(),
  };

  beforeEach(() => {
    vi.mocked(mockHttpClient.request).mockReset();
    vi.mocked(mockHttpClient.stream).mockReset();
  });

  const collect = async <T>(iterable: AsyncIterable<T>): Promise<T[]> => {
    const items: T[] = [];
    for await (const item of iterable) items.push(item);
    return items;
  };

  describe('searchIndex', () => {
    it('should perform a search on an index', async () => {
      const mockData = {
        hits: [],
        count: 0,
        time_taken: 0.1,
      };

      const mockResponse = {
        status: 200,
        headers: {},
        data: mockData,
      };

      vi.mocked(mockHttpClient.request).mockResolvedValueOnce(mockResponse);

      const api = new SearchApi(mockConfig, mockHttpClient);
      const indexName = createIndexName('test-index');
      const request = {
        query: { fuzzy: { ctx: 'test' } },
        limit: 10,
      };

      const result = await api.searchIndex(indexName, request);

      expect(result).toEqual(mockData);
      expect(mockHttpClient.request).toHaveBeenCalledWith(
        expect.objectContaining({
          method: 'POST',
          path: 'http://localhost:8000/index/test-index/search',
          body: request,
        }),
        'test-read-key'
      );
    });

    it('should validate limit parameter', async () => {
      const api = new SearchApi(mockConfig, mockHttpClient);
      const indexName = createIndexName('test-index');
      const request = {
        query: { fuzzy: { ctx: 'test' } },
        limit: 201, // Over the limit
      };

      await expect(api.searchIndex(indexName, request)).rejects.toThrow();
    });

    it('should validate offset parameter', async () => {
      const api = new SearchApi(mockConfig, mockHttpClient);
      const indexName = createIndexName('test-index');
      const request = {
        query: { fuzzy: { ctx: 'test' } },
        offset: -1, // Invalid offset
      };

      await expect(api.searchIndex(indexName, request)).rejects.toThrow();
    });
  });

  describe('searchSummary', () => {
    it('should stream SSE events from POST /index/:index/search/summary', async () => {
      const sseBody =
        'event: metadata\ndata: {"results_count":3,"cached":false}\n\n' +
        'event: delta\ndata: {"content":"Hello"}\n\n' +
        'event: delta\ndata: {"content":" world"}\n\n' +
        'event: done\ndata: {"results_count":3}\n\n';

      vi.mocked(mockHttpClient.stream).mockResolvedValueOnce({
        status: 200,
        headers: { 'content-type': 'text/event-stream' },
        body: stringsToStream([sseBody]),
      });

      const api = new SearchApi(mockConfig, mockHttpClient);
      const request = { query: { fuzzy: { ctx: 'laptop' } }, limit: 5 };

      const events = [];
      for await (const event of api.searchSummary(createIndexName('products'), request)) {
        events.push(event);
      }

      expect(events).toEqual([
        { type: 'metadata', data: { results_count: 3, cached: false } },
        { type: 'delta', data: { content: 'Hello' } },
        { type: 'delta', data: { content: ' world' } },
        { type: 'done', data: { results_count: 3 } },
      ]);

      expect(mockHttpClient.stream).toHaveBeenCalledWith(
        expect.objectContaining({
          method: 'POST',
          path: 'http://localhost:8000/index/products/search/summary',
          body: request,
          headers: { Accept: 'text/event-stream' },
        }),
        'test-read-key'
      );
    });

    it('should emit an error event when the server sends one', async () => {
      const sseBody = 'event: error\ndata: {"message":"LLM unavailable"}\n\n';
      vi.mocked(mockHttpClient.stream).mockResolvedValueOnce({
        status: 200,
        headers: {},
        body: stringsToStream([sseBody]),
      });

      const api = new SearchApi(mockConfig, mockHttpClient);
      const events = [];
      for await (const event of api.searchSummary(createIndexName('products'), {
        query: { fuzzy: { ctx: 'x' } },
      })) {
        events.push(event);
      }
      expect(events).toEqual([{ type: 'error', data: { message: 'LLM unavailable' } }]);
    });

    it('should validate limit before streaming', async () => {
      const api = new SearchApi(mockConfig, mockHttpClient);
      const iter = api.searchSummary(createIndexName('products'), {
        query: { fuzzy: { ctx: 'x' } },
        limit: 201,
      });
      await expect(iter[Symbol.asyncIterator]().next()).rejects.toThrow();
    });
  });

  // fixtures/streaming/parsing.json → OPS-012-federation-summary-request,
  // fixtures/config/key-selection.json → KEY-010-federation-summary-uses-read-slot
  // spec CXL-013: breaking out of a summary stream closes the response body
  describe('leaving a summary stream early', () => {
    const openStream = (cancel: () => void): ReadableStream<Uint8Array> => {
      const encoder = new TextEncoder();
      return new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(encoder.encode('event: delta\ndata: {"content":"a"}\n\n'));
        },
        cancel,
      });
    };

    it('cancels the index summary body', async () => {
      const cancel = vi.fn();
      vi.mocked(mockHttpClient.stream).mockResolvedValueOnce({
        status: 200,
        headers: {},
        body: openStream(cancel),
      });

      for await (const event of new SearchApi(mockConfig, mockHttpClient).searchSummary(
        createIndexName('products'),
        { query: { fuzzy: { ctx: 'x' } } }
      )) {
        expect(event).toEqual({ type: 'delta', data: { content: 'a' } });
        break;
      }

      expect(cancel).toHaveBeenCalledTimes(1);
    });

    it('cancels the federation summary body', async () => {
      const cancel = vi.fn();
      vi.mocked(mockHttpClient.stream).mockResolvedValueOnce({
        status: 200,
        headers: {},
        body: openStream(cancel),
      });

      for await (const event of new SearchApi(mockConfig, mockHttpClient).searchFederationSummary(
        createFederationName('news'),
        { query: { fuzzy: { ctx: 'x' } } }
      )) {
        expect(event).toEqual({ type: 'delta', data: { content: 'a' } });
        break;
      }

      expect(cancel).toHaveBeenCalledTimes(1);
    });
  });

  describe('searchFederationSummary', () => {
    it('streams events from POST /federation/:name/search/summary with the read key', async () => {
      vi.mocked(mockHttpClient.stream).mockResolvedValueOnce({
        status: 200,
        headers: { 'content-type': 'text/event-stream; charset=utf-8' },
        body: stringsToStream([
          'event: metadata\ndata: {"results_count":2,"cached":false}\n\n',
          'event: delta\ndata: {"content":"Two reports cover the count."}\n\n',
          'event: done\ndata: {"results_count":2}\n\n',
        ]),
      });

      const request: SearchRequest = {
        query: { fuzzy: { ctx: 'election results' } },
        limit: 5,
        facets: false,
      };
      const events = await collect(
        new SearchApi(mockConfig, mockHttpClient).searchFederationSummary(
          createFederationName('news'),
          request
        )
      );

      expect(events).toEqual([
        { type: 'metadata', data: { results_count: 2, cached: false } },
        { type: 'delta', data: { content: 'Two reports cover the count.' } },
        { type: 'done', data: { results_count: 2 } },
      ]);
      expect(mockHttpClient.stream).toHaveBeenLastCalledWith(
        {
          method: 'POST',
          path: 'http://localhost:8000/federation/news/search/summary',
          body: { query: { fuzzy: { ctx: 'election results' } }, limit: 5, facets: false },
          headers: { Accept: 'text/event-stream' },
          timeout: 30000,
          signal: undefined,
        },
        'test-read-key'
      );
      expect(mockHttpClient.request).not.toHaveBeenCalled();
    });

    it('turns a malformed frame into an error event and keeps reading', async () => {
      vi.mocked(mockHttpClient.stream).mockResolvedValueOnce({
        status: 200,
        headers: {},
        body: stringsToStream([
          'event: delta\ndata: {"content":\n\n',
          'event: done\ndata: {"results_count":0}\n\n',
        ]),
      });

      const events = await collect(
        new SearchApi(mockConfig, mockHttpClient).searchFederationSummary(
          createFederationName('news'),
          { query: { fuzzy: { ctx: 'x' } } }
        )
      );

      expect(events.map((event) => event.type)).toEqual(['error', 'done']);
    });

    // fixtures/validation/search.json → VAL-003-federation-summary-limit
    it('checks limit before sending and delivers no events', async () => {
      const iter = new SearchApi(mockConfig, mockHttpClient).searchFederationSummary(
        createFederationName('news'),
        { query: { fuzzy: { ctx: 'x' } }, limit: 0 }
      );

      await expect(iter[Symbol.asyncIterator]().next()).rejects.toThrow(ValidationError);
      expect(mockHttpClient.stream).not.toHaveBeenCalled();
    });

    it('fails before sending when no read key is configured', async () => {
      const api = new SearchApi(
        { endpointUrl: 'http://localhost:8000', ingestKey: createApiKey('test-ingest-key') },
        mockHttpClient
      );
      const iter = api.searchFederationSummary(createFederationName('news'), {
        query: { fuzzy: { ctx: 'x' } },
      });

      await expect(iter[Symbol.asyncIterator]().next()).rejects.toThrow(
        new ConfigurationError('readKey is required for this operation')
      );
      expect(mockHttpClient.stream).not.toHaveBeenCalled();
    });

    it('forwards the signal and stops with RequestAbortedError when aborted mid-stream', async () => {
      const controller = new AbortController();
      const body = stringsToStream([
        'event: delta\ndata: {"content":"a"}\n\nevent: delta\ndata: {"content":"b"}\n\n',
      ]);
      vi.mocked(mockHttpClient.stream).mockResolvedValueOnce({ status: 200, headers: {}, body });

      const it = new SearchApi(mockConfig, mockHttpClient)
        .searchFederationSummary(
          createFederationName('news'),
          { query: { fuzzy: { ctx: 'x' } } },
          { signal: controller.signal }
        )
        [Symbol.asyncIterator]();

      expect((await it.next()).value).toEqual({ type: 'delta', data: { content: 'a' } });
      expect(mockHttpClient.stream).toHaveBeenLastCalledWith(
        expect.objectContaining({ signal: controller.signal }),
        'test-read-key'
      );
      controller.abort();
      await expect(it.next()).rejects.toThrow(RequestAbortedError);
    });
  });

  // fixtures/requests/search.json → OPS-010-facets-false, OPS-010-facet-depth,
  // OPS-010-facet-depth-unsupported, OPS-011-semantic
  describe('facets and semantic search (engine 0.12.0)', () => {
    const empty = { hits: [], count: 7, time_taken: 0.0004 };

    it('sends facets false as given and decodes a response without facets', async () => {
      vi.mocked(mockHttpClient.request).mockResolvedValueOnce({
        status: 200,
        headers: {},
        data: { status: 200, data: empty },
      });
      const request: SearchRequest = {
        query: { exact: { ctx: 'category:/fantasy' } },
        limit: 1,
        facets: false,
      };

      const response = await new SearchApi(mockConfig, mockHttpClient).searchIndex(
        createIndexName('products'),
        request
      );

      expect(response.data.count).toBe(7);
      expect(response.data.facets).toBeUndefined();
      expect(mockHttpClient.request).toHaveBeenLastCalledWith(
        expect.objectContaining({
          body: { query: { exact: { ctx: 'category:/fantasy' } }, limit: 1, facets: false },
        }),
        'test-read-key'
      );
    });

    it('sends facet_depth as given, unchecked, and decodes entries without children', async () => {
      const facets = [
        {
          category: [
            { path: '/fantasy', count: 7 },
            { path: '/mystery', count: 8 },
          ],
        },
      ];
      vi.mocked(mockHttpClient.request).mockResolvedValueOnce({
        status: 200,
        headers: {},
        data: { status: 200, data: { hits: [], count: 15, time_taken: 0.002, facets } },
      });

      const response = await new SearchApi(mockConfig, mockHttpClient).searchFederation(
        createFederationName('news'),
        { query: { fuzzy: { ctx: 'human' } }, facet_depth: 1 }
      );

      expect(response.data.facets).toEqual(facets);
      expect(response.data.facets?.[0]?.category?.[0]?.children).toBeUndefined();
      expect(mockHttpClient.request).toHaveBeenLastCalledWith(
        expect.objectContaining({
          path: 'http://localhost:8000/federation/news/search',
          body: { query: { fuzzy: { ctx: 'human' } }, facet_depth: 1 },
        }),
        'test-read-key'
      );
    });

    it('does not check facet_depth itself; the engine decides', async () => {
      vi.mocked(mockHttpClient.request).mockResolvedValueOnce({
        status: 200,
        headers: {},
        data: { status: 200, data: empty },
      });

      await new SearchApi(mockConfig, mockHttpClient).searchIndex(createIndexName('products'), {
        query: { fuzzy: { ctx: 'human' } },
        facet_depth: 2,
      });

      expect(mockHttpClient.request).toHaveBeenLastCalledWith(
        expect.objectContaining({ body: { query: { fuzzy: { ctx: 'human' } }, facet_depth: 2 } }),
        'test-read-key'
      );
    });

    it('omits facets and facet_depth when not set', async () => {
      vi.mocked(mockHttpClient.request).mockResolvedValueOnce({
        status: 200,
        headers: {},
        data: { status: 200, data: empty },
      });

      await new SearchApi(mockConfig, mockHttpClient).searchIndex(createIndexName('products'), {
        query: { fuzzy: { ctx: 'x' } },
      });

      const [options] = vi.mocked(mockHttpClient.request).mock.calls[0] ?? [];
      expect(JSON.parse(JSON.stringify(options?.body))).toEqual({
        query: { fuzzy: { ctx: 'x' } },
      });
    });

    it('sends a semantic clause with the read key and decodes the semantic block', async () => {
      const data = {
        hits: [
          {
            doc: { id: '77', title: 'Memento' },
            document_id: '9581601997514028734',
            score: 14.82,
            source_index: 'movies',
          },
        ],
        count: 37,
        time_taken: 0.214,
        semantic: {
          original_query: 'movies about a man who loses his memory',
          detected_intent: 'The user wants films whose protagonist has amnesia.',
          bm25_keywords: ['Memento', 'The Bourne Identity'],
          intent_cached: false,
        },
      };
      vi.mocked(mockHttpClient.request).mockResolvedValueOnce({
        status: 200,
        headers: {},
        data: { status: 200, data },
      });
      const request: SearchRequest = {
        query: [
          { semantic: { ctx: 'movies about a man who loses his memory' } },
          { occur: 'must', exact: { ctx: 'category:/movies' } },
        ],
        limit: 10,
      };

      const response = await new SearchApi(mockConfig, mockHttpClient).searchIndex(
        createIndexName('movies'),
        request
      );

      expect(response.data.count).toBe(37);
      expect(response.data.semantic).toEqual(data.semantic);
      expect(response.data.semantic?.bm25_keywords).toEqual(['Memento', 'The Bourne Identity']);
      expect(mockHttpClient.request).toHaveBeenLastCalledWith(
        expect.objectContaining({
          method: 'POST',
          path: 'http://localhost:8000/index/movies/search',
          body: request,
        }),
        'test-read-key'
      );
    });

    it('returns a semantic block that lacks a member instead of failing (OPS-011)', async () => {
      const data = {
        hits: [],
        count: 0,
        time_taken: 0.01,
        semantic: { original_query: 'films about amnesia', bm25_keywords: [] },
      };
      vi.mocked(mockHttpClient.request).mockResolvedValueOnce({
        status: 200,
        headers: {},
        data: { status: 200, data },
      });

      const response = await new SearchApi(mockConfig, mockHttpClient).searchIndex(
        createIndexName('movies'),
        { query: { semantic: { ctx: 'films about amnesia' } } }
      );

      expect(response.data.semantic?.original_query).toBe('films about amnesia');
      expect(response.data.semantic?.detected_intent).toBeUndefined();
      expect(response.data.semantic?.intent_cached).toBeUndefined();
    });
  });

  describe('searchFederation', () => {
    it('should validate offset parameter', async () => {
      const api = new SearchApi(mockConfig, mockHttpClient);
      const federationName = createFederationName('test-federation');
      const request = {
        query: { fuzzy: { ctx: 'test' } },
        offset: -1,
      };

      await expect(api.searchFederation(federationName, request)).rejects.toThrow();
    });

    it('should perform a federated search', async () => {
      const mockData = {
        hits: [],
        count: 0,
        time_taken: 0.1,
      };

      const mockResponse = {
        status: 200,
        headers: {},
        data: mockData,
      };

      vi.mocked(mockHttpClient.request).mockResolvedValueOnce(mockResponse);

      const api = new SearchApi(mockConfig, mockHttpClient);
      const federationName = createFederationName('test-federation');
      const request = {
        query: { fuzzy: { ctx: 'test' } },
        limit: 10,
      };

      const result = await api.searchFederation(federationName, request);

      expect(result).toEqual(mockData);
      expect(mockHttpClient.request).toHaveBeenCalledWith(
        expect.objectContaining({
          method: 'POST',
          path: 'http://localhost:8000/federation/test-federation/search',
          body: request,
        }),
        'test-read-key'
      );
    });
  });
  describe('abort signal', () => {
    const request = { query: { fuzzy: { ctx: 'laptop' } } };

    it('forwards the signal for searchIndex', async () => {
      vi.mocked(mockHttpClient.request).mockResolvedValueOnce({
        status: 200,
        headers: {},
        data: {},
      });
      const { signal } = new AbortController();
      await new SearchApi(mockConfig, mockHttpClient).searchIndex(
        createIndexName('products'),
        request,
        { signal }
      );
      expect(mockHttpClient.request).toHaveBeenLastCalledWith(
        expect.objectContaining({ signal }),
        expect.anything()
      );
    });

    it('forwards the signal for searchFederation', async () => {
      vi.mocked(mockHttpClient.request).mockResolvedValueOnce({
        status: 200,
        headers: {},
        data: {},
      });
      const { signal } = new AbortController();
      await new SearchApi(mockConfig, mockHttpClient).searchFederation(
        createFederationName('global'),
        request,
        { signal }
      );
      expect(mockHttpClient.request).toHaveBeenLastCalledWith(
        expect.objectContaining({ signal }),
        expect.anything()
      );
    });

    it('searchSummary throws RequestAbortedError when aborted mid-stream', async () => {
      const controller = new AbortController();
      const encoder = new TextEncoder();
      const body = new ReadableStream<Uint8Array>({
        start(c) {
          c.enqueue(encoder.encode('event: delta\ndata: {"content":"a"}\n\n'));
          controller.signal.addEventListener('abort', () => c.error(controller.signal.reason));
        },
      });
      vi.mocked(mockHttpClient.stream).mockResolvedValueOnce({ status: 200, headers: {}, body });

      const iter = new SearchApi(mockConfig, mockHttpClient).searchSummary(
        createIndexName('products'),
        request,
        { signal: controller.signal }
      );

      const first = await iter[Symbol.asyncIterator]().next();
      expect(first.value).toEqual({ type: 'delta', data: { content: 'a' } });

      const it = iter[Symbol.asyncIterator]();
      const next = it.next();
      controller.abort();
      await expect(next).rejects.toThrow(RequestAbortedError);
    });

    it('searchSummary does not yield buffered events after an abort', async () => {
      const controller = new AbortController();
      const body = stringsToStream([
        'event: delta\ndata: {"content":"a"}\n\nevent: delta\ndata: {"content":"b"}\n\n',
      ]);
      vi.mocked(mockHttpClient.stream).mockResolvedValueOnce({ status: 200, headers: {}, body });

      const it = new SearchApi(mockConfig, mockHttpClient)
        .searchSummary(createIndexName('products'), request, { signal: controller.signal })
        [Symbol.asyncIterator]();

      const first = await it.next();
      expect(first.value).toEqual({ type: 'delta', data: { content: 'a' } });

      controller.abort();
      await expect(it.next()).rejects.toThrow(RequestAbortedError);
    });

    it('searchSummary does not complete normally when aborted on the last event', async () => {
      const controller = new AbortController();
      const body = stringsToStream(['event: done\ndata: {"results_count":1}\n\n']);
      vi.mocked(mockHttpClient.stream).mockResolvedValueOnce({ status: 200, headers: {}, body });

      const it = new SearchApi(mockConfig, mockHttpClient)
        .searchSummary(createIndexName('products'), request, { signal: controller.signal })
        [Symbol.asyncIterator]();

      await it.next();
      controller.abort();
      await expect(it.next()).rejects.toThrow(RequestAbortedError);
    });
  });
});
