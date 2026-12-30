import { beforeEach, describe, expect, it, vi } from 'vitest';
import { IndexApi } from '../../src/api/indices';
import type { HttpClient } from '../../src/core/http';
import type { IndexConfig } from '../../src/types/index';
import { ConfigurationError, createApiKey, createIndexName } from '../../src/types/index';

describe('IndexApi', () => {
  const mockConfig = {
    endpointUrl: 'http://localhost:8000',
    readKey: createApiKey('test-read-key'),
    ingestKey: createApiKey('test-ingest-key'),
    adminKey: createApiKey('test-admin-key'),
    timeout: 30000,
  };

  const mockHttpClient: HttpClient = {
    request: vi.fn(),
    stream: vi.fn(),
  };

  const ok = (data: string) => ({ status: 200, data: { status: 200, data }, headers: {} });

  beforeEach(() => {
    vi.mocked(mockHttpClient.request).mockReset();
  });

  describe('list', () => {
    it('should list all index names', async () => {
      const mockData = { index_names: ['index_a', 'index_b'] };
      vi.mocked(mockHttpClient.request).mockResolvedValueOnce({
        status: 200,
        data: { status: 200, data: mockData },
        headers: {},
      });

      const api = new IndexApi(mockConfig, mockHttpClient);
      const result = await api.list();

      expect(result).toEqual(mockData);
      expect(mockHttpClient.request).toHaveBeenCalledWith(
        expect.objectContaining({ method: 'GET', path: 'http://localhost:8000/index' }),
        'test-read-key'
      );
    });
  });

  describe('get', () => {
    it('should get index configuration', async () => {
      const mockData = { search_fields: ['title'], fields: {}, weight_multipliers: {} };
      vi.mocked(mockHttpClient.request).mockResolvedValueOnce({
        status: 200,
        data: { status: 200, data: mockData },
        headers: {},
      });

      const api = new IndexApi(mockConfig, mockHttpClient);
      const indexName = createIndexName('test-index');
      const result = await api.get(indexName);

      expect(result).toEqual(mockData);
      expect(mockHttpClient.request).toHaveBeenCalledWith(
        expect.objectContaining({ method: 'GET', path: 'http://localhost:8000/index/test-index' }),
        'test-read-key'
      );
    });

    // spec OPS-032: unset optional ai members come back as null (engine 0.12.0)
    it('types the null ai members the engine sends for unset settings', async () => {
      const stored: IndexConfig = {
        search_fields: ['title'],
        fields: { title: { type: 'text' } },
        ai_enabled: true,
        ai: {
          llm_provider: 'openai',
          llm_region: null,
          llm_base_url: null,
          intent_detection_model: null,
          search_summary: { model: 'gpt-4o-mini' },
        },
      };
      vi.mocked(mockHttpClient.request).mockResolvedValueOnce({
        status: 200,
        data: { status: 200, data: stored },
        headers: {},
      });

      const result = await new IndexApi(mockConfig, mockHttpClient).get(
        createIndexName('test-index')
      );

      expect(result.ai?.llm_region).toBeNull();
      expect(result.ai?.llm_base_url).toBeNull();
      expect(result.ai?.intent_detection_model).toBeNull();
    });
  });

  describe('create', () => {
    it('should create an index via POST /index with the name in the body', async () => {
      vi.mocked(mockHttpClient.request).mockResolvedValueOnce({
        status: 200,
        data: { status: 200, data: 'index created' },
        headers: {},
      });

      const api = new IndexApi(mockConfig, mockHttpClient);
      const indexName = createIndexName('new-index');
      const indexConfig = { search_fields: ['title', 'body'], fields: {} };

      const result = await api.create(indexName, indexConfig);

      expect(result).toBe('index created');
      // Creation is POST /index - PUT /index/:index is a replace and 404s for
      // an index that does not exist yet.
      expect(mockHttpClient.request).toHaveBeenCalledWith(
        expect.objectContaining({
          method: 'POST',
          path: 'http://localhost:8000/index',
          body: {
            index: { name: 'new-index', ...indexConfig },
            override_if_exists: false,
          },
        }),
        'test-admin-key'
      );
    });

    // fixtures/config/key-selection.json → KEY-010-create-index-uses-admin-slot
    it('fails before sending when no admin key is configured, even with an ingest key', async () => {
      const api = new IndexApi({ ...mockConfig, adminKey: undefined }, mockHttpClient);

      await expect(api.create(createIndexName('new-index'), { fields: {} })).rejects.toThrow(
        new ConfigurationError('adminKey is required for this operation')
      );
      expect(mockHttpClient.request).not.toHaveBeenCalled();
    });

    it('should set override_if_exists when asked to overwrite', async () => {
      vi.mocked(mockHttpClient.request).mockResolvedValueOnce({
        status: 200,
        data: { status: 200, data: 'index created' },
        headers: {},
      });

      const api = new IndexApi(mockConfig, mockHttpClient);
      const indexName = createIndexName('new-index');

      await api.create(indexName, {}, { overrideIfExists: true });

      expect(mockHttpClient.request).toHaveBeenCalledWith(
        expect.objectContaining({
          method: 'POST',
          path: 'http://localhost:8000/index',
          body: { index: { name: 'new-index' }, override_if_exists: true },
        }),
        'test-admin-key'
      );
    });
  });

  describe('replace', () => {
    it('should replace an index schema via PUT /index/:index', async () => {
      vi.mocked(mockHttpClient.request).mockResolvedValueOnce({
        status: 200,
        data: { status: 200, data: 'index schema replaced' },
        headers: {},
      });

      const api = new IndexApi(mockConfig, mockHttpClient);
      const indexName = createIndexName('existing-index');
      const indexConfig = { language: 'en' };

      const result = await api.replace(indexName, indexConfig);

      expect(result).toBe('index schema replaced');
      expect(mockHttpClient.request).toHaveBeenCalledWith(
        expect.objectContaining({
          method: 'PUT',
          path: 'http://localhost:8000/index/existing-index',
          body: {
            index: { name: 'existing-index', ...indexConfig },
            override_if_exists: true,
          },
        }),
        'test-ingest-key'
      );
    });
  });

  describe('update', () => {
    it('should update an index with partial configuration', async () => {
      vi.mocked(mockHttpClient.request).mockResolvedValueOnce({
        status: 200,
        data: { status: 200, data: 'index updated' },
        headers: {},
      });

      const api = new IndexApi(mockConfig, mockHttpClient);
      const indexName = createIndexName('test-index');
      const partialConfig = { search_fields: ['title', 'body', 'tags'] };

      const result = await api.update(indexName, partialConfig);

      expect(result).toBe('index updated');
      expect(mockHttpClient.request).toHaveBeenCalledWith(
        expect.objectContaining({
          method: 'PATCH',
          path: 'http://localhost:8000/index/test-index',
          body: partialConfig,
        }),
        'test-ingest-key'
      );
    });

    it('should accept an empty object as partial config', async () => {
      vi.mocked(mockHttpClient.request).mockResolvedValueOnce({
        status: 200,
        data: { status: 200, data: 'index updated' },
        headers: {},
      });

      const api = new IndexApi(mockConfig, mockHttpClient);
      const indexName = createIndexName('test-index');

      const result = await api.update(indexName, {});

      expect(result).toBe('index updated');
      expect(mockHttpClient.request).toHaveBeenCalledWith(
        expect.objectContaining({ method: 'PATCH', body: {} }),
        'test-ingest-key'
      );
    });
  });

  describe('delete', () => {
    it('should delete an index', async () => {
      vi.mocked(mockHttpClient.request).mockResolvedValueOnce({
        status: 200,
        data: { status: 200, data: 'index deleted' },
        headers: {},
      });

      const api = new IndexApi(mockConfig, mockHttpClient);
      const indexName = createIndexName('old-index');

      const result = await api.delete(indexName);

      expect(result).toBe('index deleted');
      expect(mockHttpClient.request).toHaveBeenCalledWith(
        expect.objectContaining({
          method: 'DELETE',
          path: 'http://localhost:8000/index/old-index',
        }),
        'test-admin-key'
      );
    });

    it('fails before sending when no admin key is configured, even with an ingest key', async () => {
      const api = new IndexApi({ ...mockConfig, adminKey: undefined }, mockHttpClient);

      await expect(api.delete(createIndexName('old-index'))).rejects.toThrow(ConfigurationError);
      expect(mockHttpClient.request).not.toHaveBeenCalled();
    });
  });

  describe('getStats', () => {
    it('should get stats for all indices', async () => {
      const mockData = {
        index_count: 2,
        indices: [{ index_a: { document_count: 100 } }, { index_b: { document_count: 250 } }],
        total_document_count: 350,
      };
      vi.mocked(mockHttpClient.request).mockResolvedValueOnce({
        status: 200,
        data: { status: 200, data: mockData },
        headers: {},
      });

      const api = new IndexApi(mockConfig, mockHttpClient);
      const result = await api.getStats();

      expect(result).toEqual(mockData);
      expect(mockHttpClient.request).toHaveBeenCalledWith(
        expect.objectContaining({ method: 'GET', path: 'http://localhost:8000/index/stats' }),
        'test-read-key'
      );
    });
  });

  describe('getIndexStats', () => {
    it('should get stats for a specific index', async () => {
      const mockData = { document_count: 100 };
      vi.mocked(mockHttpClient.request).mockResolvedValueOnce({
        status: 200,
        data: { status: 200, data: mockData },
        headers: {},
      });

      const api = new IndexApi(mockConfig, mockHttpClient);
      const indexName = createIndexName('test-index');
      const result = await api.getIndexStats(indexName);

      expect(result).toEqual(mockData);
      expect(mockHttpClient.request).toHaveBeenCalledWith(
        expect.objectContaining({
          method: 'GET',
          path: 'http://localhost:8000/index/test-index/stats',
        }),
        'test-read-key'
      );
    });
  });

  describe('getCapabilities', () => {
    // fixtures/requests/indexes.json → OPS-033-capabilities
    it('should GET /index/:index/capabilities and return AI capability flags', async () => {
      const mockData = {
        ai: {
          enabled: true,
          searchSummaryConfigured: true,
          llmProviderConfigured: true,
          llmModelConfigured: false,
          semanticSearchConfigured: true,
          intentDetectionModelConfigured: true,
          futureFlag: true,
        },
      };
      vi.mocked(mockHttpClient.request).mockResolvedValueOnce({
        status: 200,
        data: { status: 200, data: mockData },
        headers: {},
      });

      const api = new IndexApi(mockConfig, mockHttpClient);
      const result = await api.getCapabilities(createIndexName('products'));

      expect(result).toEqual(mockData);
      expect(mockHttpClient.request).toHaveBeenCalledWith(
        expect.objectContaining({
          method: 'GET',
          path: 'http://localhost:8000/index/products/capabilities',
        }),
        'test-read-key'
      );
    });

    it('should propagate errors from the http client', async () => {
      vi.mocked(mockHttpClient.request).mockRejectedValueOnce(new Error('not found'));

      const api = new IndexApi(mockConfig, mockHttpClient);
      await expect(api.getCapabilities(createIndexName('missing'))).rejects.toThrow('not found');
      expect(mockHttpClient.request).toHaveBeenCalledWith(
        expect.objectContaining({
          method: 'GET',
          path: 'http://localhost:8000/index/missing/capabilities',
        }),
        'test-read-key'
      );
    });
  });

  // fixtures/requests/indexes.json → KEY-011-*, fixtures/config/key-selection.json → KEY-011-*
  describe('key choice for AI settings (KEY-011)', () => {
    const aiBlock = {
      llm_provider: 'bedrock' as const,
      llm_region: 'us-east-1',
      intent_detection_model: 'global.anthropic.claude-haiku-4-5-20251001-v1:0',
      search_summary: { model: 'global.anthropic.claude-haiku-4-5-20251001-v1:0' },
    };

    it('create always uses the admin key, with or without AI settings', async () => {
      vi.mocked(mockHttpClient.request).mockResolvedValueOnce(ok('index created.'));
      const indexConfig: IndexConfig = { search_fields: ['title'], ai_enabled: true, ai: aiBlock };

      await new IndexApi(mockConfig, mockHttpClient).create(
        createIndexName('ai-index'),
        indexConfig
      );

      expect(mockHttpClient.request).toHaveBeenLastCalledWith(
        expect.objectContaining({
          method: 'POST',
          path: 'http://localhost:8000/index',
          body: { index: { name: 'ai-index', ...indexConfig }, override_if_exists: false },
        }),
        'test-admin-key'
      );
    });

    it('replace with ai_enabled and ai uses the admin key and sends them inside index', async () => {
      vi.mocked(mockHttpClient.request).mockResolvedValueOnce(ok('index schema replaced'));
      const indexConfig: IndexConfig = {
        fields: { title: { type: 'text' } },
        ai_enabled: true,
        ai: aiBlock,
      };

      const result = await new IndexApi(mockConfig, mockHttpClient).replace(
        createIndexName('products'),
        indexConfig
      );

      expect(result).toBe('index schema replaced');
      expect(mockHttpClient.request).toHaveBeenLastCalledWith(
        expect.objectContaining({
          method: 'PUT',
          path: 'http://localhost:8000/index/products',
          body: { index: { name: 'products', ...indexConfig }, override_if_exists: true },
        }),
        'test-admin-key'
      );
    });

    it('replace with only ai (no ai_enabled) uses the admin key', async () => {
      vi.mocked(mockHttpClient.request).mockResolvedValueOnce(ok('index schema replaced'));

      await new IndexApi(mockConfig, mockHttpClient).replace(createIndexName('products'), {
        fields: { title: { type: 'text' } },
        ai: aiBlock,
      });

      expect(mockHttpClient.request).toHaveBeenLastCalledWith(
        expect.objectContaining({ method: 'PUT' }),
        'test-admin-key'
      );
    });

    it('update with ai uses the admin key and sends the block at the top level', async () => {
      vi.mocked(mockHttpClient.request).mockResolvedValueOnce(ok('index updated'));

      const result = await new IndexApi(mockConfig, mockHttpClient).update(
        createIndexName('products'),
        { ai: aiBlock }
      );

      expect(result).toBe('index updated');
      expect(mockHttpClient.request).toHaveBeenLastCalledWith(
        expect.objectContaining({
          method: 'PATCH',
          path: 'http://localhost:8000/index/products',
          body: { ai: aiBlock },
        }),
        'test-admin-key'
      );
    });

    it('presence decides, not value: update with ai_enabled false uses the admin key', async () => {
      vi.mocked(mockHttpClient.request).mockResolvedValueOnce(ok('index updated'));

      await new IndexApi(mockConfig, mockHttpClient).update(createIndexName('products'), {
        ai_enabled: false,
      });

      expect(mockHttpClient.request).toHaveBeenLastCalledWith(
        expect.objectContaining({ method: 'PATCH', body: { ai_enabled: false } }),
        'test-admin-key'
      );
    });

    it('a member set to undefined is not sent, so it does not switch to the admin key', async () => {
      vi.mocked(mockHttpClient.request).mockResolvedValueOnce(ok('index updated'));

      await new IndexApi(mockConfig, mockHttpClient).update(createIndexName('products'), {
        search_fields: ['title'],
        ai: undefined,
        ai_enabled: undefined,
      });

      expect(mockHttpClient.request).toHaveBeenLastCalledWith(
        expect.objectContaining({ method: 'PATCH' }),
        'test-ingest-key'
      );
    });

    it('update with AI settings and no admin key fails before sending, even with an ingest key', async () => {
      const api = new IndexApi({ ...mockConfig, adminKey: undefined }, mockHttpClient);

      await expect(api.update(createIndexName('products'), { ai_enabled: true })).rejects.toThrow(
        new ConfigurationError('adminKey is required for this operation')
      );
      expect(mockHttpClient.request).not.toHaveBeenCalled();
    });

    it('replace with AI settings and no admin key fails before sending', async () => {
      const api = new IndexApi({ ...mockConfig, adminKey: undefined }, mockHttpClient);

      await expect(
        api.replace(createIndexName('products'), { fields: {}, ai: aiBlock })
      ).rejects.toThrow(ConfigurationError);
      expect(mockHttpClient.request).not.toHaveBeenCalled();
    });

    it('replace without AI settings and no ingest key fails before sending, even with an admin key', async () => {
      const api = new IndexApi({ ...mockConfig, ingestKey: undefined }, mockHttpClient);

      await expect(
        api.replace(createIndexName('products'), { fields: { title: { type: 'text' } } })
      ).rejects.toThrow(new ConfigurationError('ingestKey is required for this operation'));
      expect(mockHttpClient.request).not.toHaveBeenCalled();
    });

    it('update without AI settings and no ingest key fails before sending, even with an admin key', async () => {
      const api = new IndexApi({ ...mockConfig, ingestKey: undefined }, mockHttpClient);

      await expect(
        api.update(createIndexName('products'), { search_fields: ['title'] })
      ).rejects.toThrow(ConfigurationError);
      expect(mockHttpClient.request).not.toHaveBeenCalled();
    });
  });
});
