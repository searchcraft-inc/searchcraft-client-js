import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HttpClient } from '../../src/core/http';
import {
  AuthenticationError,
  ConfigurationError,
  createApiKey,
  createClient,
  createFederationName,
  createIndexName,
} from '../../src/index';
import type { SearchcraftConfig } from '../../src/types/index';

/** Shape of the private fields these tests assert are wired up. */
interface ClientInternals {
  readonly config: SearchcraftConfig;
  readonly httpClient: HttpClient;
}

describe('SearchcraftClient', () => {
  it('should create a client with valid configuration', () => {
    const client = createClient({
      endpointUrl: 'http://localhost:8000',
      readKey: createApiKey('test-read-key'),
    });

    expect(client).toBeDefined();
    expect(client.search).toBeDefined();
    expect(client.documents).toBeDefined();
    expect(client.health).toBeDefined();
    expect(client.indices).toBeDefined();
    expect(client.federations).toBeDefined();
    expect(client.synonyms).toBeDefined();
    expect(client.stopwords).toBeDefined();
    expect(client.transactions).toBeDefined();
    expect(client.measure).toBeDefined();
    expect(client.auth).toBeDefined();
  });

  it('should create a client with both read and ingest keys', () => {
    const client = createClient({
      endpointUrl: 'http://localhost:8000',
      readKey: createApiKey('test-read-key'),
      ingestKey: createApiKey('test-ingest-key'),
    });

    expect(client).toBeDefined();
  });

  it('should create a client with custom timeout', () => {
    const client = createClient({
      endpointUrl: 'http://localhost:8000',
      readKey: createApiKey('test-read-key'),
      timeout: 60000,
    });

    expect(client).toBeDefined();
  });

  it('should create a client with custom headers', () => {
    const client = createClient({
      endpointUrl: 'http://localhost:8000',
      readKey: createApiKey('test-read-key'),
      headers: { 'X-Custom': 'value' },
    });

    expect(client).toBeDefined();
  });

  it('should expose config getter', () => {
    const client = createClient({
      endpointUrl: 'http://localhost:8000',
      readKey: createApiKey('test-read-key'),
    });

    // `config` is private; reach past the access modifier to assert internal wiring.
    const internals = client as unknown as ClientInternals;
    expect(internals.config).toBeDefined();
    expect(internals.config.endpointUrl).toBe('http://localhost:8000');
  });

  it('should expose httpClient getter', () => {
    const client = createClient({
      endpointUrl: 'http://localhost:8000',
      readKey: createApiKey('test-read-key'),
    });

    const internals = client as unknown as ClientInternals;
    expect(internals.httpClient).toBeDefined();
  });

  it('should return frozen config via getConfig()', () => {
    const client = createClient({
      endpointUrl: 'http://localhost:8000',
      readKey: createApiKey('test-read-key'),
    });

    const config = client.getConfig();
    expect(config).toBeDefined();
    expect(config.endpointUrl).toBe('http://localhost:8000');
  });
});

/**
 * Contract tests: the whole client, including the default fetch-based HTTP
 * client, against a stubbed `fetch`. Each case mirrors a case in the shared
 * fixtures and checks the request on the wire.
 */
describe('wire contract (default HTTP client)', () => {
  const fetchMock = vi.fn<typeof fetch>();

  const keys = {
    readKey: createApiKey('read-key'),
    ingestKey: createApiKey('ingest-key'),
    adminKey: createApiKey('admin-key'),
  };
  const client = (overrides: Partial<SearchcraftConfig> = {}) =>
    createClient({ endpointUrl: 'https://sc.test', ...keys, ...overrides });

  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    });

  /** The single request fetch received: URL, method, headers and parsed body. */
  const sentRequest = () => {
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    const headers = new Headers(init?.headers);
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : null;
    return { url: String(url), method: init?.method, headers, body };
  };

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  // fixtures/streaming/parsing.json → OPS-012-federation-summary-request
  it('federation summary: POSTs to the federation route asking for an event stream', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(
        'event: metadata\ndata: {"results_count":2,"cached":false}\n\n' +
          'event: delta\ndata: {"content":"Two reports cover the count."}\n\n' +
          'event: done\ndata: {"results_count":2}\n\n',
        { headers: { 'Content-Type': 'text/event-stream; charset=utf-8' } }
      )
    );

    const events = [];
    for await (const event of client().search.searchFederationSummary(
      createFederationName('news'),
      { query: { fuzzy: { ctx: 'election results' } }, limit: 5, facets: false }
    )) {
      events.push(event);
    }

    const request = sentRequest();
    expect(request.method).toBe('POST');
    expect(request.url).toBe('https://sc.test/federation/news/search/summary');
    expect(request.headers.get('accept')).toBe('text/event-stream');
    expect(request.headers.get('authorization')).toBe('read-key');
    expect(request.body).toEqual({
      query: { fuzzy: { ctx: 'election results' } },
      limit: 5,
      facets: false,
    });
    expect(events).toEqual([
      { type: 'metadata', data: { results_count: 2, cached: false } },
      { type: 'delta', data: { content: 'Two reports cover the count.' } },
      { type: 'done', data: { results_count: 2 } },
    ]);
  });

  // fixtures/streaming/parsing.json → SSE-001-request
  it('index summary: asks for an event stream', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response('event: done\ndata: {"results_count":0}\n\n', {
        headers: { 'Content-Type': 'text/event-stream' },
      })
    );

    for await (const _event of client().search.searchSummary(createIndexName('products'), {
      query: { fuzzy: { ctx: 'wireless headphones' } },
    })) {
      // drain
    }

    expect(sentRequest().headers.get('accept')).toBe('text/event-stream');
  });

  // fixtures/config/key-selection.json → KEY-010-health-without-read-key
  it('health check without a read key: sent with no Authorization header', async () => {
    fetchMock.mockResolvedValueOnce(json({ status: 200, data: 'Searchcraft is healthy.' }));

    const health = await client({ readKey: undefined }).health.check();

    expect(health.data).toBe('Searchcraft is healthy.');
    expect(sentRequest().headers.has('authorization')).toBe(false);
  });

  // fixtures/config/key-selection.json → KEY-010-measure-status-without-read-key
  it('measure status without a read key: sent with no Authorization header', async () => {
    fetchMock.mockResolvedValueOnce(json({ status: 200, data: { enabled: false } }));

    const status = await client({ readKey: undefined }).measure.getStatus();

    expect(status).toEqual({ enabled: false });
    const request = sentRequest();
    expect(request.url).toBe('https://sc.test/measure/status');
    expect(request.headers.has('authorization')).toBe(false);
  });

  // fixtures/requests/indexes.json → KEY-011-update-with-ai
  it('index update with ai: PATCH with the admin key, block at the top level', async () => {
    fetchMock.mockResolvedValueOnce(json({ status: 200, data: 'index updated' }));
    const ai = {
      llm_provider: 'bedrock',
      llm_region: 'us-east-1',
      intent_detection_model: 'global.anthropic.claude-haiku-4-5-20251001-v1:0',
      search_summary: { model: 'global.anthropic.claude-haiku-4-5-20251001-v1:0' },
    };

    const result = await client().indices.update(createIndexName('products'), { ai });

    expect(result).toBe('index updated');
    const request = sentRequest();
    expect(request.method).toBe('PATCH');
    expect(request.url).toBe('https://sc.test/index/products');
    expect(request.headers.get('authorization')).toBe('admin-key');
    expect(request.body).toEqual({ ai });
  });

  // fixtures/requests/indexes.json → KEY-011-update-ai-rejected-without-modify-index
  it("index update with ai: the engine's 401 is an authentication error with status 401", async () => {
    fetchMock.mockResolvedValueOnce(
      json({ status: 401, data: 'changing ai_enabled or ai requires admin index permissions' }, 401)
    );

    const error = await client()
      .indices.update(createIndexName('products'), { ai: { llm_provider: 'ollama' } })
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(AuthenticationError);
    expect(error).toMatchObject({
      statusCode: 401,
      message: 'changing ai_enabled or ai requires admin index permissions',
    });
    expect(sentRequest().headers.get('authorization')).toBe('admin-key');
  });

  // fixtures/config/construction.json → CFG-020-admin-only
  it('a client with only an admin key deletes an index with it', async () => {
    fetchMock.mockResolvedValueOnce(json({ status: 200, data: 'index deleted' }));

    await client({ readKey: undefined, ingestKey: undefined }).indices.delete(
      createIndexName('products')
    );

    const request = sentRequest();
    expect(request.url).toBe('https://sc.test/index/products');
    expect(request.method).toBe('DELETE');
    expect(request.headers.get('authorization')).toBe('admin-key');
  });

  it('a client with only an admin key still refuses a search before sending', async () => {
    await expect(
      client({ readKey: undefined, ingestKey: undefined }).search.searchIndex(
        createIndexName('products'),
        { query: { fuzzy: { ctx: 'x' } } }
      )
    ).rejects.toThrow(new ConfigurationError('readKey is required for this operation'));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  // fixtures/requests/indexes.json → KEY-011-update-with-ai-without-admin-key
  it('index update with AI settings and no admin key: configuration error, nothing sent', async () => {
    await expect(
      client({ adminKey: undefined }).indices.update(createIndexName('products'), {
        ai_enabled: true,
      })
    ).rejects.toThrow(ConfigurationError);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  // fixtures/requests/indexes.json → OPS-031-replace
  it('index replace without AI settings: PUT with the ingest key', async () => {
    fetchMock.mockResolvedValueOnce(json({ status: 200, data: 'index schema replaced' }));

    await client().indices.replace(createIndexName('products'), {
      fields: { title: { type: 'text' } },
      search_fields: ['title'],
    });

    const request = sentRequest();
    expect(request.method).toBe('PUT');
    expect(request.headers.get('authorization')).toBe('ingest-key');
    expect(request.body).toEqual({
      index: { name: 'products', fields: { title: { type: 'text' } }, search_fields: ['title'] },
      override_if_exists: true,
    });
  });

  // fixtures/requests/documents.json → OPS-021-delete-by-ids
  it('delete by ids: one escaped should clause per id and the page limit', async () => {
    fetchMock.mockResolvedValueOnce(
      json({ status: 200, data: { num_removed: 3, detail: 'documents deleted.' } })
    );

    const result = await client().documents.batchDelete(createIndexName('products'), [
      'SKU-1',
      'SKU 2',
      3,
    ]);

    expect(result).toEqual({ num_removed: 3, detail: 'documents deleted.' });
    const request = sentRequest();
    expect(request.method).toBe('DELETE');
    expect(request.url).toBe('https://sc.test/index/products/documents/query');
    expect(request.headers.get('authorization')).toBe('ingest-key');
    expect(request.body).toEqual({
      query: [
        { occur: 'should', exact: { ctx: 'id:SKU-1' } },
        { occur: 'should', exact: { ctx: 'id:SKU\\ 2' } },
        { occur: 'should', exact: { ctx: 'id:3' } },
      ],
      limit: 10000,
    });
  });

  // fixtures/requests/documents.json → OPS-021-delete-by-id-comparison
  it('delete by id: a comparison sign is escaped, so the id is not read as a range', async () => {
    fetchMock.mockResolvedValueOnce(
      json({ status: 200, data: { num_removed: 1, detail: 'documents deleted.' } })
    );

    await client().documents.delete(createIndexName('products'), '>10');

    const request = sentRequest();
    expect(request.method).toBe('DELETE');
    expect(request.url).toBe('https://sc.test/index/products/documents/query');
    expect(request.headers.get('authorization')).toBe('ingest-key');
    expect(fetchMock.mock.calls[0]?.[1]?.body).toBe(
      String.raw`{"query":{"exact":{"ctx":"id:\\>10"}},"limit":10000}`
    );
    expect(request.body).toEqual({ query: { exact: { ctx: 'id:\\>10' } }, limit: 10000 });
  });

  // fixtures/requests/documents.json → OPS-021-delete-by-ids-repeated
  it('delete by ids: a repeated id is sent once; 3 and "3" are the same id', async () => {
    fetchMock.mockResolvedValueOnce(
      json({ status: 200, data: { num_removed: 2, detail: 'documents deleted.' } })
    );

    const result = await client().documents.batchDelete(createIndexName('products'), [
      'SKU-1',
      3,
      'SKU-1',
      '3',
    ]);

    expect(result).toEqual({ num_removed: 2, detail: 'documents deleted.' });
    expect(sentRequest().body).toEqual({
      query: [
        { occur: 'should', exact: { ctx: 'id:SKU-1' } },
        { occur: 'should', exact: { ctx: 'id:3' } },
      ],
      limit: 10000,
    });
  });

  // fixtures/requests/auth.json → OPS-073-check-insufficient
  it('check permissions: a 403 is false', async () => {
    fetchMock.mockResolvedValueOnce(
      json({ status: 403, data: 'Key has insufficient permissions.' }, 403)
    );

    await expect(client().auth.checkKeyPermissions(256)).resolves.toBe(false);
    expect(sentRequest().url).toBe('https://sc.test/auth/key/check/256');
  });

  // fixtures/requests/auth.json → OPS-073-check-invalid-key
  it('check permissions: a 401 is an authentication error, not false', async () => {
    fetchMock.mockResolvedValueOnce(json({ status: 401, data: 'invalid key provided' }, 401));

    const error = await client()
      .auth.checkKeyPermissions(1)
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(AuthenticationError);
    expect(error).toMatchObject({ statusCode: 401, message: 'invalid key provided' });
  });

  // fixtures/requests/search.json → OPS-011-semantic
  it('semantic search: sent with the read key, semantic block decoded', async () => {
    const semantic = {
      original_query: 'movies about a man who loses his memory',
      detected_intent: 'The user wants films whose protagonist has amnesia.',
      bm25_keywords: ['Memento', 'The Bourne Identity'],
      intent_cached: false,
    };
    fetchMock.mockResolvedValueOnce(
      json({ status: 200, data: { hits: [], count: 37, time_taken: 0.214, semantic } })
    );

    const response = await client().search.searchIndex(createIndexName('movies'), {
      query: [
        { semantic: { ctx: 'movies about a man who loses his memory' } },
        { occur: 'must', exact: { ctx: 'category:/movies' } },
      ],
      limit: 10,
    });

    expect(response.data.semantic).toEqual(semantic);
    const request = sentRequest();
    expect(request.headers.get('authorization')).toBe('read-key');
    expect(request.body).toEqual({
      query: [
        { semantic: { ctx: 'movies about a man who loses his memory' } },
        { occur: 'must', exact: { ctx: 'category:/movies' } },
      ],
      limit: 10,
    });
  });

  // fixtures/requests/federations.json → OPS-033-federation-capabilities
  it('federation capabilities: GET with the read key', async () => {
    const ai = {
      enabled: true,
      searchSummaryConfigured: true,
      llmProviderConfigured: true,
      llmModelConfigured: true,
      semanticSearchConfigured: false,
      intentDetectionModelConfigured: false,
    };
    fetchMock.mockResolvedValueOnce(json({ status: 200, data: { ai } }));

    const capabilities = await client().federations.getCapabilities(createFederationName('news'));

    expect(capabilities).toEqual({ ai });
    const request = sentRequest();
    expect(request.method).toBe('GET');
    expect(request.url).toBe('https://sc.test/federation/news/capabilities');
    expect(request.headers.get('authorization')).toBe('read-key');
    expect(request.body).toBeNull();
  });
});
