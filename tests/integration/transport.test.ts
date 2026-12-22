/**
 * Runs the client over real HTTP against a local server, to cover what a mocked
 * `fetch` cannot: the headers on the wire and a body that arrives slowly.
 */
import type { IncomingHttpHeaders, ServerResponse } from 'node:http';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  createApiKey,
  createClient,
  createIndexName,
  NetworkError,
  RequestAbortedError,
} from '../../src/index';
import type { SearchcraftConfig } from '../../src/types/index';

const JSON_TYPE = { 'Content-Type': 'application/json' };
const query = { query: { fuzzy: { ctx: 'laptop' } } };
const products = createIndexName('products');

describe('client over HTTP', () => {
  let respond: (res: ServerResponse) => void;
  let received: IncomingHttpHeaders[];
  let endpointUrl: string;

  const server = createServer((req, res) => {
    received.push(req.headers);
    req.resume();
    respond(res);
  });

  beforeEach(async () => {
    received = [];
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    endpointUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterEach(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  });

  const connect = (config: Partial<SearchcraftConfig> = {}) =>
    createClient({ endpointUrl, readKey: createApiKey('read-key'), ...config });

  describe('configured headers', () => {
    const headers = {
      'X-Sc-User-Id': 'user-42',
      'User-Agent': 'my-app/1.0',
      'content-type': 'text/plain',
      accept: 'application/json',
    };

    // fixtures/requests/headers.json → REQ-012-*
    it('are sent on ordinary requests', async () => {
      respond = (res) => res.writeHead(200, JSON_TYPE).end('{"status":200,"data":{}}');
      const client = connect({ headers });

      await client.indices.list();
      await client.search.searchIndex(products, query);
      await client.health.check();

      expect(received).toHaveLength(3);
      for (const sent of received) {
        expect(sent).toMatchObject({
          'x-sc-user-id': 'user-42',
          authorization: 'read-key',
          'content-type': 'application/json',
        });
        expect(sent['user-agent']).toMatch(/^my-app\/1\.0 searchcraft-client-js\/\d+\.\d+\.\d+/);
      }
    });

    it('are sent on streamed summaries, which still ask for an event stream', async () => {
      respond = (res) =>
        res
          .writeHead(200, { 'Content-Type': 'text/event-stream' })
          .end('event: done\ndata: {}\n\n');

      for await (const _ of connect({ headers }).search.searchSummary(products, query)) {
        // Drain the stream.
      }

      expect(received).toHaveLength(1);
      expect(received[0]).toMatchObject({
        'x-sc-user-id': 'user-42',
        authorization: 'read-key',
        accept: 'text/event-stream',
      });
    });
  });

  describe('a response body that stalls', () => {
    beforeEach(() => {
      respond = (res) => res.writeHead(200, JSON_TYPE).write('{"status":200,');
    });

    // fixtures/network/timeouts.json → TMO-001-slow-body
    it('fails with a timeout', async () => {
      const error = await connect({ timeout: 100 })
        .indices.list()
        .catch((e: unknown) => e);

      expect(error).toBeInstanceOf(NetworkError);
      expect(error).toMatchObject({ message: 'Request timeout' });
    });

    it('reports an abort by the caller as a cancellation, not a timeout', async () => {
      const controller = new AbortController();
      setTimeout(() => controller.abort(), 50);

      await expect(
        connect({ timeout: 5000 }).search.searchIndex(products, query, {
          signal: controller.signal,
        })
      ).rejects.toBeInstanceOf(RequestAbortedError);
    });
  });

  // fixtures/network/timeouts.json → TMO-002-stream-outlives-timeout
  it('does not cut off a summary stream that outlives the timeout', async () => {
    respond = (res) => {
      res.writeHead(200, { 'Content-Type': 'text/event-stream' }).flushHeaders();
      setTimeout(() => res.end('event: done\ndata: {}\n\n'), 300);
    };

    const types: string[] = [];
    for await (const event of connect({ timeout: 100 }).search.searchSummary(products, query)) {
      types.push(event.type);
    }
    expect(types).toHaveLength(1);
  });
});
