import { describe, expect, it, vi } from 'vitest';
import { HealthApi } from '../../src/api/health';
import type { HttpClient } from '../../src/core/http';
import { createApiKey, NetworkError } from '../../src/types/index';

describe('HealthApi', () => {
  const mockConfig = {
    endpointUrl: 'http://localhost:8000',
    readKey: createApiKey('test-read-key'),
    timeout: 30000,
  };

  const mockHttpClient: HttpClient = {
    request: vi.fn(),
    stream: vi.fn(),
  };

  describe('check', () => {
    it('should perform a health check', async () => {
      const mockData = {
        status: 200,
        data: 'Searchcraft is healthy.',
      };

      const mockResponse = {
        status: 200,
        headers: {},
        data: mockData,
      };

      vi.mocked(mockHttpClient.request).mockResolvedValueOnce(mockResponse);

      const api = new HealthApi(mockConfig, mockHttpClient);
      const result = await api.check();

      expect(result).toEqual(mockData);
      expect(mockHttpClient.request).toHaveBeenCalledWith(
        expect.objectContaining({
          method: 'GET',
          path: 'http://localhost:8000/healthcheck',
        }),
        'test-read-key'
      );
    });

    // fixtures/config/key-selection.json → KEY-010-health-without-read-key
    it('is public: with no read key it is sent without a key rather than failing', async () => {
      vi.mocked(mockHttpClient.request).mockResolvedValueOnce({
        status: 200,
        headers: {},
        data: { status: 200, data: 'Searchcraft is healthy.' },
      });

      const api = new HealthApi(
        { endpointUrl: 'http://localhost:8000', ingestKey: createApiKey('test-ingest-key') },
        mockHttpClient
      );
      const result = await api.check();

      expect(result.data).toBe('Searchcraft is healthy.');
      expect(mockHttpClient.request).toHaveBeenLastCalledWith(
        expect.objectContaining({ method: 'GET', path: 'http://localhost:8000/healthcheck' }),
        undefined
      );
    });

    it('propagates a network failure when sent without a key', async () => {
      const failure = new NetworkError('Network request failed');
      vi.mocked(mockHttpClient.request).mockRejectedValueOnce(failure);

      const api = new HealthApi(
        { endpointUrl: 'http://localhost:8000', ingestKey: createApiKey('test-ingest-key') },
        mockHttpClient
      );

      await expect(api.check()).rejects.toBe(failure);
      expect(mockHttpClient.request).toHaveBeenLastCalledWith(
        expect.objectContaining({ method: 'GET', path: 'http://localhost:8000/healthcheck' }),
        undefined
      );
    });
  });
});
