import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FederationApi } from '../../src/api/federations';
import type { HttpClient } from '../../src/core/http';
import type { Federation, FederationRequest } from '../../src/types/index';
import { ConfigurationError, createApiKey, createFederationName } from '../../src/types/index';

describe('FederationApi', () => {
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

  beforeEach(() => {
    vi.mocked(mockHttpClient.request).mockReset();
  });

  const mockFederation: Federation = {
    name: 'test_federation',
    friendly_name: 'Test Federation',
    created_at: '2025-01-01T00:00:00Z',
    created_by: '1',
    last_modified: '2025-01-01T00:00:00Z',
    last_modified_by: '1',
    organization_id: '1',
    index_configurations: [
      { name: 'index_a', weight_multiplier: 1.0 },
      { name: 'index_b', weight_multiplier: 0.5 },
    ],
  };

  describe('list', () => {
    it('should list all federations', async () => {
      const mockData = [mockFederation];
      vi.mocked(mockHttpClient.request).mockResolvedValueOnce({
        status: 200,
        data: { status: 200, data: mockData },
        headers: {},
      });

      const api = new FederationApi(mockConfig, mockHttpClient);
      const result = await api.list();

      expect(result).toEqual(mockData);
      expect(mockHttpClient.request).toHaveBeenCalledWith(
        expect.objectContaining({ method: 'GET', path: 'http://localhost:8000/federation' }),
        'test-read-key'
      );
    });

    it('should return an empty array when there are no federations', async () => {
      vi.mocked(mockHttpClient.request).mockResolvedValueOnce({
        status: 200,
        data: { status: 200, data: [] },
        headers: {},
      });

      const api = new FederationApi(mockConfig, mockHttpClient);
      const result = await api.list();

      expect(result).toEqual([]);
    });
  });

  describe('get', () => {
    it('should get a specific federation', async () => {
      vi.mocked(mockHttpClient.request).mockResolvedValueOnce({
        status: 200,
        data: { status: 200, data: mockFederation },
        headers: {},
      });

      const api = new FederationApi(mockConfig, mockHttpClient);
      const federationName = createFederationName('test_federation');
      const result = await api.get(federationName);

      expect(result).toEqual(mockFederation);
      expect(mockHttpClient.request).toHaveBeenCalledWith(
        expect.objectContaining({
          method: 'GET',
          path: 'http://localhost:8000/federation/test_federation',
        }),
        'test-read-key'
      );
    });

    it('fails before sending when no read key is configured (no fallback to ingest)', async () => {
      const api = new FederationApi({ ...mockConfig, readKey: undefined }, mockHttpClient);

      await expect(api.get(createFederationName('test_federation'))).rejects.toThrow(
        new ConfigurationError('readKey is required for this operation')
      );
      expect(mockHttpClient.request).not.toHaveBeenCalled();
    });
  });

  describe('delete', () => {
    it('should delete a federation', async () => {
      vi.mocked(mockHttpClient.request).mockResolvedValueOnce({
        status: 200,
        data: { status: 200, data: 'federation deleted' },
        headers: {},
      });

      const api = new FederationApi(mockConfig, mockHttpClient);
      const federationName = createFederationName('old_federation');

      const result = await api.delete(federationName);

      expect(result).toBe('federation deleted');
      expect(mockHttpClient.request).toHaveBeenCalledWith(
        expect.objectContaining({
          method: 'DELETE',
          path: 'http://localhost:8000/federation/old_federation',
        }),
        'test-admin-key'
      );
    });

    it('fails before sending when no admin key is configured (no fallback to ingest)', async () => {
      const api = new FederationApi({ ...mockConfig, adminKey: undefined }, mockHttpClient);

      await expect(api.delete(createFederationName('news'))).rejects.toThrow(
        new ConfigurationError('adminKey is required for this operation')
      );
      expect(mockHttpClient.request).not.toHaveBeenCalled();
    });
  });

  describe('getStats', () => {
    it('should get stats for a specific federation', async () => {
      const mockData = {
        federation_name: 'test_federation',
        num_docs: 350,
        indices: [
          { index_name: 'index_a', num_docs: 100, space_usage: 2048 },
          { index_name: 'index_b', num_docs: 250, space_usage: 4096 },
        ],
      };
      vi.mocked(mockHttpClient.request).mockResolvedValueOnce({
        status: 200,
        data: { status: 200, data: mockData },
        headers: {},
      });

      const api = new FederationApi(mockConfig, mockHttpClient);
      const federationName = createFederationName('test_federation');
      const result = await api.getStats(federationName);

      expect(result).toEqual(mockData);
      expect(mockHttpClient.request).toHaveBeenCalledWith(
        expect.objectContaining({
          method: 'GET',
          path: 'http://localhost:8000/federation/test_federation/stats',
        }),
        'test-read-key'
      );
    });
  });

  describe('create', () => {
    it('should create a federation via POST /federation', async () => {
      // fixtures/requests/federations.json → OPS-040-create: the engine
      // answers with the stored federation, not a message.
      const stored: Federation = { ...mockFederation, name: 'global', friendly_name: 'Global' };
      vi.mocked(mockHttpClient.request).mockResolvedValueOnce({
        status: 200,
        data: { status: 200, data: stored },
        headers: {},
      });

      const api = new FederationApi(mockConfig, mockHttpClient);
      const request = {
        name: 'global',
        friendly_name: 'Global',
        index_configurations: [{ name: 'products', weight_multiplier: 1.0 }],
      };

      const result = await api.create(request);

      expect(result).toEqual(stored);
      expect(mockHttpClient.request).toHaveBeenCalledWith(
        expect.objectContaining({
          method: 'POST',
          path: 'http://localhost:8000/federation',
          body: request,
        }),
        'test-ingest-key'
      );
    });

    it('fails before sending when no ingest key is configured (no fallback to admin)', async () => {
      const api = new FederationApi({ ...mockConfig, ingestKey: undefined }, mockHttpClient);

      await expect(
        api.create({ name: 'news', friendly_name: 'News', index_configurations: [] })
      ).rejects.toThrow(new ConfigurationError('ingestKey is required for this operation'));
      expect(mockHttpClient.request).not.toHaveBeenCalled();
    });
  });

  describe('update', () => {
    it('should update a federation via PUT /federation/:name', async () => {
      // fixtures/requests/federations.json → OPS-040-update
      const stored: Federation = { ...mockFederation, name: 'global', friendly_name: 'Global' };
      vi.mocked(mockHttpClient.request).mockResolvedValueOnce({
        status: 200,
        data: { status: 200, data: stored },
        headers: {},
      });

      const api = new FederationApi(mockConfig, mockHttpClient);
      const request = {
        name: 'global',
        friendly_name: 'Global',
        index_configurations: [{ name: 'products', weight_multiplier: 2.0 }],
      };

      const result = await api.update(createFederationName('global'), request);

      expect(result).toEqual(stored);

      expect(mockHttpClient.request).toHaveBeenCalledWith(
        expect.objectContaining({
          method: 'PUT',
          path: 'http://localhost:8000/federation/global',
          body: request,
        }),
        'test-admin-key'
      );
    });

    it('fails before sending when no admin key is configured (no fallback to ingest)', async () => {
      const api = new FederationApi({ ...mockConfig, adminKey: undefined }, mockHttpClient);

      await expect(
        api.update(createFederationName('news'), {
          name: 'news',
          friendly_name: 'News',
          index_configurations: [],
        })
      ).rejects.toThrow(ConfigurationError);
      expect(mockHttpClient.request).not.toHaveBeenCalled();
    });

    it('sends ai_enabled as given, false included', async () => {
      vi.mocked(mockHttpClient.request).mockResolvedValueOnce({
        status: 200,
        data: { status: 200, data: 'federation updated' },
        headers: {},
      });

      const request: FederationRequest = {
        name: 'news',
        friendly_name: 'News',
        index_configurations: [{ name: 'articles', weight_multiplier: 1.0 }],
        ai_enabled: false,
      };
      await new FederationApi(mockConfig, mockHttpClient).update(
        createFederationName('news'),
        request
      );

      expect(mockHttpClient.request).toHaveBeenLastCalledWith(
        expect.objectContaining({ method: 'PUT', body: request }),
        'test-admin-key'
      );
    });
  });

  describe('listIndices', () => {
    it('should list the indexes in a federation', async () => {
      vi.mocked(mockHttpClient.request).mockResolvedValueOnce({
        status: 200,
        data: { status: 200, data: ['products', 'articles'] },
        headers: {},
      });

      const api = new FederationApi(mockConfig, mockHttpClient);
      const result = await api.listIndices(createFederationName('global'));

      expect(result).toEqual(['products', 'articles']);
      expect(mockHttpClient.request).toHaveBeenCalledWith(
        expect.objectContaining({
          method: 'GET',
          path: 'http://localhost:8000/federation/global/indices',
        }),
        'test-read-key'
      );
    });
  });

  describe('listByOrganization', () => {
    it('should list federations for an organization', async () => {
      vi.mocked(mockHttpClient.request).mockResolvedValueOnce({
        status: 200,
        data: { status: 200, data: [] },
        headers: {},
      });

      const api = new FederationApi(mockConfig, mockHttpClient);
      const result = await api.listByOrganization('org-1');

      expect(result).toEqual([]);
      expect(mockHttpClient.request).toHaveBeenCalledWith(
        expect.objectContaining({
          method: 'GET',
          path: 'http://localhost:8000/federation/organization/org-1',
        }),
        'test-ingest-key'
      );
    });
  });

  // fixtures/requests/federations.json → OPS-040-create-with-ai
  describe('federation AI configuration (engine 0.12.0)', () => {
    // Engine 0.12.0 answers with the stored federation; its ai block is the
    // one sent, and the ingest key may see llm_api_key.
    it('sends ai_enabled and ai with the ingest key and returns the stored federation', async () => {
      const stored: Federation = {
        name: 'news',
        friendly_name: 'News',
        created_at: '2026-12-01T12:00:00Z',
        created_by: null,
        last_modified: '2026-12-01T12:00:00Z',
        last_modified_by: null,
        organization_id: null,
        index_configurations: [{ name: 'articles', weight_multiplier: 1.0 }],
        ai_enabled: true,
        ai: {
          llm_provider: 'openai',
          llm_api_key: 'sk-test',
          intent_detection_model: 'gpt-4o-mini',
          search_summary: { model: 'gpt-4o-mini' },
        },
      };
      vi.mocked(mockHttpClient.request).mockResolvedValueOnce({
        status: 200,
        data: { status: 200, data: stored },
        headers: {},
      });

      const request: FederationRequest = {
        name: 'news',
        friendly_name: 'News',
        index_configurations: [{ name: 'articles', weight_multiplier: 1.0 }],
        ai_enabled: true,
        ai: {
          llm_provider: 'openai',
          llm_api_key: 'sk-test',
          intent_detection_model: 'gpt-4o-mini',
          search_summary: { model: 'gpt-4o-mini' },
        },
      };
      const result = await new FederationApi(mockConfig, mockHttpClient).create(request);

      expect(mockHttpClient.request).toHaveBeenLastCalledWith(
        expect.objectContaining({
          method: 'POST',
          path: 'http://localhost:8000/federation',
          body: request,
        }),
        'test-ingest-key'
      );
      expect(result).toEqual(stored);
    });

    it('types a federation read with ai null', async () => {
      const stored: Federation = { ...mockFederation, ai_enabled: false, ai: null };
      vi.mocked(mockHttpClient.request).mockResolvedValueOnce({
        status: 200,
        data: { status: 200, data: stored },
        headers: {},
      });

      const result = await new FederationApi(mockConfig, mockHttpClient).get(
        createFederationName('test_federation')
      );

      expect(result.ai_enabled).toBe(false);
      expect(result.ai).toBeNull();
    });
  });

  // fixtures/requests/federations.json → OPS-033-federation-capabilities,
  // fixtures/config/key-selection.json → KEY-010-federation-capabilities-uses-read-slot
  describe('getCapabilities', () => {
    it('GETs /federation/:name/capabilities with the read key and keeps every flag', async () => {
      const capabilities = {
        ai: {
          enabled: true,
          searchSummaryConfigured: true,
          llmProviderConfigured: true,
          llmModelConfigured: true,
          semanticSearchConfigured: false,
          intentDetectionModelConfigured: false,
        },
      };
      vi.mocked(mockHttpClient.request).mockResolvedValueOnce({
        status: 200,
        data: { status: 200, data: capabilities },
        headers: {},
      });

      const result = await new FederationApi(mockConfig, mockHttpClient).getCapabilities(
        createFederationName('news')
      );

      expect(result).toEqual(capabilities);
      expect(mockHttpClient.request).toHaveBeenLastCalledWith(
        {
          method: 'GET',
          path: 'http://localhost:8000/federation/news/capabilities',
          timeout: 30000,
        },
        'test-read-key'
      );
    });

    it('fails before sending when no read key is configured', async () => {
      const api = new FederationApi({ ...mockConfig, readKey: undefined }, mockHttpClient);

      await expect(api.getCapabilities(createFederationName('news'))).rejects.toThrow(
        new ConfigurationError('readKey is required for this operation')
      );
      expect(mockHttpClient.request).not.toHaveBeenCalled();
    });
  });
});
