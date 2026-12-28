<img alt="Searchcraft" src="https://raw.githubusercontent.com/searchcraft-inc/searchcraft-client-js/main/header.png">

<h1 align="center">Searchcraft TypeScript Client</h1>

<p align="center">
A TypeScript client library for the <a href="https://searchcraft.io">Searchcraft</a> API.
</p>

<p align="center">
  <a href="https://docs.searchcraft.io"><strong>Documentation</strong></a> ·
  <a href="https://searchcraft.io"><strong>Website</strong></a> ·
  <a href="https://github.com/searchcraft-inc/searchcraft-client-js/issues"><strong>Issues</strong></a>
</p>

<p align="center">
  <a href="https://www.typescriptlang.org/">
    <img src="https://img.shields.io/badge/TypeScript-6.0-blue.svg?logo=typescript&style=flat" alt="TypeScript">
  </a>
  <a href="https://nodejs.org/en/">
    <img src="https://img.shields.io/badge/Node.js-20.19+-339933.svg?logo=node.js&style=flat" alt="Node.js">
  </a>
  <a href="https://github.com/searchcraft-inc/searchcraft-client-js/blob/main/LICENSE">
    <img src="https://img.shields.io/badge/License-Apache_2.0-blue.svg?style=flat" alt="License">
  </a>
</p>

---

## Features

- Full TypeScript support with comprehensive type definitions.
- Works with JavaScript projects as well.
- Functional, immutable API design.
- Composable query builder.
- Support for all Searchcraft query modes (fuzzy, exact, dynamic, semantic) and operations.
- Full index, federation, synonyms, and stopwords management.
- Complete query language support.
- Works in both Node.js and browser environments.
- Available via NPM and CDN.
- Zero runtime dependencies.

## Installation

### NPM

```bash
npm install @searchcraft/client
```

### Yarn

```bash
yarn add @searchcraft/client
```

### PNPM

```bash
pnpm add @searchcraft/client
```

### CDN (UMD)

```html
<script src="https://unpkg.com/@searchcraft/client/dist/index.umd.js"></script>
<script>
  const { createClient, createApiKey, createIndexName } = SearchcraftClient;
</script>
```

## Quick Start

```typescript
import { createClient, createApiKey, createIndexName, fuzzy } from '@searchcraft/client';

// Initialize the client
const client = createClient({
  endpointUrl: 'https://your-searchcraft-instance.com',
  readKey: createApiKey('your-read-key'),
});

// Perform a search
const indexName = createIndexName('your-index');
const request = fuzzy().term('search query').limit(10).buildRequest();

const response = await client.search.searchIndex(indexName, request);

console.log(`Found ${response.data.count} results`);
console.log(response.data.hits);
```

## Usage

### Client Initialization

```typescript
import { createClient, createApiKey } from '@searchcraft/client';

const client = createClient({
  endpointUrl: 'https://your-instance.com',
  readKey: createApiKey('your-read-key'),
  ingestKey: createApiKey('your-ingest-key'), // Optional, for document operations
  adminKey: createApiKey('your-admin-key'), // Optional, only needed for self-hosted clusters
  timeout: 30000, // Optional, in milliseconds for the whole call; default 30 seconds
  headers: {
    // Optional Searchcraft headers for analytics and tracking:
    'X-Sc-User-Id': 'user-123', // Unique identifier for the current user
    'X-Sc-Session-Id': 'session-abc', // Session identifier for tracking user sessions
    'X-Sc-User-Type': 'authenticated', // User type: 'authenticated' or 'anonymous'
  },
});
```

> **Note:** The `adminKey` is only required for self-hosted Searchcraft clusters. If you're using Searchcraft Cloud, you do not need to provide an admin key.

> **Runtime notes:** Streaming endpoints (e.g. [`searchSummary`](#ai-powered-search-summaries)) require a runtime with WHATWG `ReadableStream` support — Node.js 18+, Deno, Bun, or any modern browser. When running on Node.js the client automatically sets a `User-Agent: searchcraft-client-js/<version>` header; in browsers the header is suppressed because `User-Agent` is forbidden by the fetch specification.

> **Custom headers:** `headers` are sent with every request, streamed summaries included. They never replace the headers the client manages: an `Authorization` header throws `ConfigurationError`, `Content-Type` is ignored, and on Node.js a `User-Agent` is placed in front of the client's own. In browsers, the engine's CORS policy allows only the three `X-Sc-*` headers above, so any other custom header makes the browser block the request unless a proxy in front of the engine allows it.

#### Which key each call uses

The client picks the key for every call; you never pass one per call. If the
key a call needs is not configured, the call throws a `ConfigurationError`
before anything is sent. The client never falls back to a different key.
A client needs at least one key, and any one is enough: a client with only an
`adminKey`, for index and key management, is valid.

| Key | Permissions | Used for |
| --- | --- | --- |
| `readKey` | `READ` | Searching, index and federation reads (`get`, `list`, stats, capabilities), `documents.get`, `measure.trackEvent` / `trackBatch`, measure dashboards. Summaries and `semantic` queries need `READ \| AI`; dashboards need `READ \| ANALYTICS`. Federation calls need a read key created for that federation. |
| `ingestKey` | `INGEST` | Document writes, transactions, synonyms and stopwords (reads included), `federations.create`, and `indices.replace` / `indices.update` when the change carries no AI settings. |
| `adminKey` | `ADMIN`, or `SUPER_USER` to create indexes | `indices.create`, `indices.delete`, `indices.replace` / `indices.update` when the change carries `ai` or `ai_enabled`, `federations.update` / `delete`, and the `auth` calls. |

`health.check()` and `measure.getStatus()` are public: they send the read key
when one is configured, and no `Authorization` header otherwise.

Creating an index needs a key that holds every permission (engine 0.12.0 and
later), so a client that creates indexes is configured with a `SUPER_USER`
admin key:

```typescript
// Create the key once with an existing super-user key:
// await client.auth.createKey({ name: 'provisioning', permissions: permissionPresets.SUPER_USER, status: 'active' });
const provisioning = createClient({
  endpointUrl: 'https://your-instance.com',
  adminKey: createApiKey('your-super-user-key'),
});
```

### Basic Search

```typescript
import { fuzzy, exact, dynamic } from '@searchcraft/client';

// Fuzzy search (typo-tolerant, uses weight ranking, synonyms and stopwords)
const fuzzyQuery = fuzzy().term('search term').limit(20).buildRequest();

// Exact search
const exactQuery = exact().term('exact match').buildRequest();

// Dynamic search (adapts based on word count)
const dynamicQuery = dynamic().term('adaptive search').buildRequest();

const response = await client.search.searchIndex(indexName, fuzzyQuery);
```

### Cancelling Requests

The search methods (`searchIndex`, `searchFederation`, `searchSummary` and
`searchFederationSummary`) accept an optional last argument, `{ signal }`,
where `signal` is a standard
[`AbortSignal`](https://developer.mozilla.org/docs/Web/API/AbortSignal).
Aborting it cancels the in-flight request and rejects the call with a
`RequestAbortedError`.

This is most useful for search-as-you-type, where a slow response to an older
query must not overwrite the results of a newer one:

```typescript
import { RequestAbortedError } from '@searchcraft/client';

let controller: AbortController | undefined;

async function onInput(text: string) {
  controller?.abort(); // cancel the previous, now-stale request
  controller = new AbortController();

  try {
    const request = fuzzy().term(text).limit(10).buildRequest();
    const results = await client.search.searchIndex(indexName, request, {
      signal: controller.signal,
    });
    render(results);
  } catch (error) {
    if (error instanceof RequestAbortedError) return; // superseded, ignore
    throw error;
  }
}
```

Notes:

- An aborted request is **not** a `NetworkError`. `NetworkError` is reserved
  for timeouts and network failures, so a plain `catch` for those will not
  swallow intentional cancellations. Check for `RequestAbortedError`
  explicitly. The signal's `reason`, if you supplied one to `abort(reason)`,
  is available as `error.reason`.
- A signal that is already aborted rejects immediately without sending a request.
- Cancellation works alongside the client `timeout`. Whichever happens first
  wins: a timeout still throws `NetworkError`, an abort throws `RequestAbortedError`.
- Aborting cancels the request on the client; the server may still finish work
  it has already started.
- For `searchSummary` and `searchFederationSummary`, the signal also cancels the stream while you are
  iterating it, so you can stop an AI summary early. The pending `for await`
  then throws `RequestAbortedError`.
- `AbortSignal.timeout(ms)` and `AbortSignal.any([...])` work as signals too.
- Other API methods (documents, indices, and so on) do not yet accept a signal.

### Query Builder

The query builder provides a fluent, immutable API for constructing complex queries.

> **📚 Full Query Syntax Documentation:** For complete details on the Searchcraft query language, operators, and advanced features, see the [official documentation](https://docs.searchcraft.io).

```typescript
import { exact } from '@searchcraft/client';

const query = exact()
  .field('category', 'electronics')
  .and(exact().range('price', 10, 100))
  .not('discontinued')
  .orderBy('rating', 'desc')
  .limit(25)
  .buildRequest();

const response = await client.search.searchIndex(indexName, query);
```

### Field Queries

```typescript
// Simple field match
exact().field('title', 'laptop').buildRequest();

// IN query
exact().fieldIn('tags', ['tech', 'gadgets', 'mobile']).buildRequest();

// Range query
exact().range('price', 10, 100).buildRequest(); // Inclusive
exact().range('price', 10, 100, false).buildRequest(); // Exclusive

// Comparison queries
exact().compare('rating', '>', 4.5).buildRequest();
exact().compare('stock', '<=', 10).buildRequest();
```

### Date Queries

```typescript
const from = new Date('2024-01-01');
const to = new Date('2024-12-31');

exact().range('created_at', from, to).buildRequest();
exact().compare('updated_at', '>=', new Date('2024-06-01')).buildRequest();
```

### Boolean Operators

```typescript
// AND
exact().field('active', true).and(exact().compare('price', '<', 100)).buildRequest();

// OR
exact().field('brand', 'Apple').or(exact().field('brand', 'Samsung')).buildRequest();

// NOT (exclusion)
fuzzy().term('laptop').not('refurbished').buildRequest();

// Grouping
const subQuery = exact().field('category', 'tech').or('category:science');
exact().group(subQuery).and(exact().compare('rating', '>', 4)).buildRequest();
```

### Pagination and Sorting

```typescript
fuzzy()
  .term('query')
  .limit(20)
  .offset(40)
  .orderBy('created_at', 'desc')
  .buildRequest();
```

### Federated Search

Search across multiple indices:

```typescript
import { createFederationName } from '@searchcraft/client';

const federationName = createFederationName('my-federation');
const request = fuzzy().term('search term').buildRequest();

const response = await client.search.searchFederation(federationName, request);
```

### AI-Powered Search Summaries

When an index has AI enabled and a `search_summary` configuration, you can
stream an LLM-generated summary of the top hits for a query. The engine
responds with Server-Sent Events which the client surfaces as an async
iterable of tagged events.

```typescript
import { fuzzy } from '@searchcraft/client';

const request = fuzzy().term('wireless headphones').limit(5).buildRequest();

for await (const event of client.search.searchSummary(indexName, request)) {
  switch (event.type) {
    case 'metadata':
      console.log('Result count:', event.data.results_count, 'cached:', event.data.cached);
      break;
    case 'delta':
      process.stdout.write(event.data.content);
      break;
    case 'done':
      console.log('\nStream complete.');
      break;
    case 'error':
      console.error('Summary error:', event.data.message);
      break;
  }
}
```

Event shapes:

| Event type | Data shape                                   |
|------------|----------------------------------------------|
| `metadata` | `{ results_count: number; cached: boolean }` |
| `delta`    | `{ content: string }`                        |
| `done`     | `{ results_count: number }`                  |
| `error`    | `{ message: string }`                        |

Requires that the index has `ai_enabled: true` and an `ai` block with an
`llm_provider` and `search_summary.model`, and that the read key carries the
`AI` add-on (`permissionPresets.READ | permissionPresets.AI`). A plain read key
gets an `AuthenticationError`. A request with a `semantic` clause is rejected.

The event sequence is: one `metadata`, then zero or more `delta`, then `done`,
or `error` if generation failed. A search with no hits yields a single `delta`
with the configured empty-state message. A malformed frame from the server
becomes an `error` event without ending the stream, so read until the loop
ends rather than stopping at the first `error`.

#### Federation summaries

`searchFederationSummary()` (engine 0.12.0 and later) streams a summary of a
federated search, with the same events. The read key must be a key created
for the federation that also carries the `AI` add-on, and the federation
itself (not its member indexes) needs `ai_enabled` and an `ai.search_summary`
block; see [Federation Management](#federation-management).

```typescript
const federationName = createFederationName('news');
const request = fuzzy().term('election results').limit(5).buildRequest();

for await (const event of client.search.searchFederationSummary(federationName, request)) {
  if (event.type === 'delta') process.stdout.write(event.data.content);
}
```

### Semantic Search

A `semantic` clause (engine 0.12.0 and later) searches by the intent of a
natural-language request: the engine asks an LLM for the intent and keywords,
and returns how it read the request in `response.data.semantic`.

```typescript
import { semantic } from '@searchcraft/client';

const request = semantic().term('movies about a man who loses his memory').limit(10).buildRequest();
const response = await client.search.searchIndex(indexName, request);

console.log(response.data.semantic?.detected_intent);
console.log(response.data.semantic?.bm25_keywords);
```

A semantic clause can be combined with other clauses in an array, for example
`[{ semantic: { ctx: '…' } }, { occur: 'must', exact: { ctx: 'category:/movies' } }]`.

Requirements, which the engine checks:

- The read key carries the `AI` add-on (`READ | AI`); a plain read key gets an
  `AuthenticationError`.
- The index (or, for `searchFederation`, the federation itself) has
  `ai_enabled: true` and an `ai` block with an `intent_detection_model`.
  `indices.getCapabilities()` reports `semanticSearchConfigured`.
- At most one `semantic` clause per request, never `mustnot`, and summaries
  reject it.

On a semantic search `count` is the number of distinct documents in the fused
candidate set, and `time_taken` excludes intent detection.

### Facet Options

Two search options (engine 0.12.0 and later) control facet counting:

```typescript
// Skip facet counting; the response has no `facets`.
await client.search.searchIndex(indexName, { query: { fuzzy: { ctx: 'dragon' } }, facets: false });

// Top-level facet counts only, without `children`.
await client.search.searchIndex(indexName, { query: { fuzzy: { ctx: 'dragon' } }, facet_depth: 1 });
```

`facet_depth` accepts only `1`; the engine rejects other values, and the
client sends whatever you pass.

### Advanced: Raw Query Objects

For complex queries or when you need maximum control, you can construct request objects directly instead of using the query builder:

```typescript
const request = {
  query: [
    { occur: 'must', exact: { ctx: 'active:true' } },
    { occur: 'must', exact: { ctx: 'category:/electronics' } },
    { fuzzy: { ctx: 'wireless headphones' } },
  ],
  limit: 20,
};

const response = await client.search.searchIndex(indexName, request);
```

**Note:** The query builder (e.g., `fuzzy().term()...`) is recommended for most use cases. Use raw objects when you need to dynamically construct complex queries or have specific requirements the builder doesn't cover.

### Document Management

```typescript
import { createIndexName } from '@searchcraft/client';

const indexName = createIndexName('my-index');

// Insert a document
await client.documents.insert(indexName, {
  id: '123',
  title: 'Product Title',
  description: 'Product description',
  price: 99.99,
});

// Delete a document by its id (your own `id` field, not the internal document_id).
// On a `text` id field this matches by words: '123' also deletes 'SKU-123'.
// To delete one particular document, use deleteByInternalId().
await client.documents.delete(indexName, '123');

// Batch insert documents
await client.documents.batchInsert(indexName, [
  { id: '1', title: 'Product 1' },
  { id: '2', title: 'Product 2' },
]);

// Batch delete documents by their ids (a repeated id is sent once; more than 1,000 ids are sent in several requests)
await client.documents.batchDelete(indexName, ['1', '2']);

// Delete all documents from an index
await client.documents.deleteAll(indexName);
```

### Index Management

```typescript
import { createIndexName } from '@searchcraft/client';

const indexName = createIndexName('my-index');

// List all index names
const { index_names } = await client.indices.list();

// Get index configuration
const config = await client.indices.get(indexName);

// Create a new index (uses the admin key, which must be a SUPER_USER key)
await client.indices.create(indexName, {
  search_fields: ['title', 'body'],
  fields: {
    title: { type: 'text', indexed: true, stored: true },
    body: { type: 'text', indexed: true, stored: true },
    // json fields store nested objects and are queried via dotted paths
    // (e.g. metadata.author:tolkien). tokenizer/expand_dots are json-specific.
    metadata: {
      type: 'json',
      stored: true,
      indexed: true,
      tokenizer: 'raw',
      expand_dots: true,
    },
  },
});

// Update index configuration (partial, ingest key; keeps the documents)
await client.indices.update(indexName, {
  weight_multipliers: { title: 2.0, body: 0.7 },
});

// Replace the whole schema (ingest key). This deletes every document in the
// index, which must then be ingested again; use update() to keep them.
await client.indices.replace(indexName, {
  search_fields: ['title'],
  fields: { title: { type: 'text', indexed: true, stored: true } },
});

// Inspect AI capability flags for an index
const { ai } = await client.indices.getCapabilities(indexName);
console.log(ai.enabled, ai.searchSummaryConfigured, ai.semanticSearchConfigured);

// Delete an index (admin key)
await client.indices.delete(indexName);
```

#### Enabling AI on an Index

Indices created or updated against Searchcraft engine 0.10.0 or newer can
carry an `ai` configuration block plus a top-level `ai_enabled` flag. Only a
key with index permissions may change them, so `indices.replace()` and
`indices.update()` use the **admin key** whenever the config or patch has an
`ai` or `ai_enabled` member (any value, `false` included), and the ingest key
otherwise. If the admin key is not configured, such a call throws a
`ConfigurationError` instead of sending the ingest key.

A replace without `ai` or `ai_enabled` keeps the stored AI settings. A replace
that carries them replaces the stored `ai` block with the one sent, and removes
it when only `ai_enabled` is sent, so send the complete `ai` block to keep it.
A patch that omits them keeps the stored values; a patch with `ai` replaces the
whole block.

```typescript
await client.indices.create(indexName, {
  search_fields: ['title', 'body'],
  fields: {
    title: { type: 'text', indexed: true, stored: true },
    body: { type: 'text', indexed: true, stored: true },
  },
  ai_enabled: true,
  ai: {
    llm_provider: 'anthropic',
    llm_api_key: process.env.ANTHROPIC_API_KEY,
    search_summary: {
      model: 'claude-sonnet-4-6',
      temperature: 0.2,
      character_limit: 500,
    },
  },
});

// Partial updates send a flat body (no `{ index: ... }` wrapper).
// Carries ai_enabled, so this uses the admin key.
await client.indices.update(indexName, { ai_enabled: false });
```

Supported `llm_provider` values: `anthropic`, `bedrock`, `google`, `llamacpp`,
`mistral`, `ollama`, `openai`, `xai`.

Setting `ai.intent_detection_model` (engine 0.12.0 and later) enables
[semantic search](#semantic-search). It and `llm_provider` are for self-hosted
engines; Searchcraft Cloud configures AI features itself.

### Federation Management

```typescript
import { createFederationName } from '@searchcraft/client';

const federationName = createFederationName('my-federation');

// List all federations
const federations = await client.federations.list();

// Get a specific federation
const federation = await client.federations.get(federationName);

// Create a federation (ingest key); resolves to the stored federation.
// Engine 0.12.0 and later: a federation has its own AI configuration, used by
// federation summaries and semantic search.
const created = await client.federations.create({
  name: 'my-federation',
  friendly_name: 'My Federation',
  index_configurations: [{ name: 'products', weight_multiplier: 1.0 }],
  ai_enabled: true,
  ai: { llm_provider: 'anthropic', search_summary: { model: 'claude-sonnet-4-6' } },
});

// AI capability flags for the federation's own configuration
const { ai } = await client.federations.getCapabilities(federationName);

// Update (admin key). ai_enabled and ai keep their stored values when omitted.
await client.federations.update(federationName, {
  name: 'my-federation',
  friendly_name: 'My Federation',
  index_configurations: [{ name: 'products', weight_multiplier: 2.0 }],
});

// Delete a federation (admin key)
await client.federations.delete(federationName);
```

Every route under `/federation/:name` also checks the key's scope: reads
(`get`, `getStats`, `listIndices`, `getCapabilities`, `searchFederation`,
`searchFederationSummary`) need a read key created for that federation
(`federation_name` when creating the key), and a federation that does not
exist answers with an `AuthenticationError` when auth is on. `list()` returns
only the federations the read key can read this way.

### Synonyms

Every synonym call, reads included, uses the ingest key.

```typescript
// Get all synonyms for an index
const synonyms = await client.synonyms.get(indexName);

// Add synonyms — format: "synonym:original-term" or "many,synonyms:original,terms"
await client.synonyms.add(indexName, [
  'nyc:new york city',
  'usa:united states',
]);

// Delete specific synonyms by key
await client.synonyms.delete(indexName, ['nyc', 'usa']);

// Delete all synonyms
await client.synonyms.deleteAll(indexName);
```

### Stopwords

Every stopword call, reads included, uses the ingest key.

```typescript
// Get all stopwords for an index
const stopwords = await client.stopwords.get(indexName);

// Add custom stopwords
await client.stopwords.add(indexName, ['foo', 'bar']);

// Delete specific stopwords
await client.stopwords.delete(indexName, ['foo', 'bar']);

// Delete all custom stopwords
await client.stopwords.deleteAll(indexName);
```

### Authentication Management (self-hosted only)

The auth endpoints are only available on self-hosted Searchcraft clusters and
require an `adminKey` in the client config.

```typescript
// List every key on the cluster
const allKeys = await client.auth.listKeys();

// Scope lookups by owner
const appKeys = await client.auth.listApplicationKeys('42');
const orgKeys = await client.auth.listOrganizationKeys('7');
const fedKeys = await client.auth.listFederationKeys(createFederationName('my-federation'));

// New in engine 0.10.0: list every key that can access a given index
const indexKeys = await client.auth.listIndexKeys(createIndexName('products'));

// Create, update, and delete keys.
// Permissions are a bitmask, not a fixed set of levels - use the presets or
// combine individual bits yourself.
import { hasPermissions, permissionPresets, permissions } from '@searchcraft/client';

const created = await client.auth.createKey({
  name: 'my-read-key',
  permissions: permissionPresets.READ,
  allowed_indexes: ['products'],   // omit to grant access to every index
  status: 'active',
});
await client.auth.updateKey(created.token, { status: 'inactive' });
await client.auth.deleteKey(created.token);

// Build an exact mask, and test individual bits
const analyticsReader = permissions.SEARCH | permissions.READ_ANALYTICS;
hasPermissions(analyticsReader, permissions.READ_ANALYTICS);  // true

// Ask the server whether the configured admin key carries a permission.
// Resolves false when the key lacks it (403); throws AuthenticationError when
// the key itself is invalid (401).
await client.auth.checkKeyPermissions(permissions.READ_ANALYTICS);
```

### Health Check

The health check is public: it sends the read key when one is configured and
no `Authorization` header otherwise.

```typescript
// check() throws on error, so if it returns the service is healthy
const health = await client.health.check();
console.log('Status:', health.status);   // 200
console.log('Message:', health.data);    // "Searchcraft is healthy."
```

## API Reference

### Client

- `createClient(config: SearchcraftConfig): SearchcraftClient`

### Search API

- `searchIndex<T>(indexName: IndexName, request: SearchRequest, options?: RequestOptions): Promise<SearchResponse<T>>`
- `searchFederation<T>(federationName: FederationName, request: SearchRequest, options?: RequestOptions): Promise<SearchResponse<T>>`
- `searchSummary(indexName: IndexName, request: SearchRequest, options?: RequestOptions): AsyncIterable<SummaryStreamEvent>` — Streams an AI-generated summary as tagged `metadata` / `delta` / `done` / `error` events (engine 0.10.0+)
- `searchFederationSummary(federationName: FederationName, request: SearchRequest, options?: RequestOptions): AsyncIterable<SummaryStreamEvent>` — Streams an AI-generated summary of a federated search (engine 0.12.0+)

`RequestOptions` is `{ signal?: AbortSignal }`. See [Cancelling Requests](#cancelling-requests).

### Document API

- `insert(indexName: IndexName, document: DocumentWithId): Promise<DocumentOperationResponse>` - Insert a document
- `delete(indexName: IndexName, documentId: string | number): Promise<DocumentDeleteResponse>` - Delete documents by id; on a `text` id field the match is by words, not the whole id
- `batchInsert(indexName: IndexName, documents: DocumentWithId[]): Promise<DocumentOperationResponse>` - Batch insert documents
- `batchDelete(indexName: IndexName, documentIds: (string | number)[]): Promise<DocumentDeleteResponse>` - Batch delete documents by ids, matched as `delete()` matches one
- `deleteAll(indexName: IndexName): Promise<DocumentOperationResponse>` - Delete all documents from an index
- `get<T>(indexName: IndexName, internalId: string): Promise<SearchHit<T>>` - Get a document by its internal Searchcraft ID (_id)

### Index API

- `list(): Promise<IndexListResponse>` - List all index names
- `get(indexName: IndexName): Promise<IndexConfig>` - Get the configuration for a specific index
- `create(indexName: IndexName, indexConfig: IndexConfig, options?: { overrideIfExists?: boolean }): Promise<IndexOperationResponse>` - Create a new index (admin key, `SUPER_USER`)
- `replace(indexName: IndexName, indexConfig: IndexConfig): Promise<IndexOperationResponse>` - Replace the whole schema of an existing index, deleting its documents (ingest key, or admin key when the config carries `ai` / `ai_enabled`)
- `update(indexName: IndexName, indexConfig: Partial<IndexConfig>): Promise<IndexOperationResponse>` - Update an existing index (partial; ingest key, or admin key when the patch carries `ai` / `ai_enabled`)
- `delete(indexName: IndexName): Promise<IndexOperationResponse>` - Delete an index (admin key)
- `getStats(): Promise<AllIndexStatsResponse>` - Get document counts for every index on the cluster
- `getIndexStats(indexName: IndexName): Promise<IndexStats>` - Get the document count for a single index
- `getCapabilities(indexName: IndexName): Promise<IndexCapabilities>` - Inspect AI capability flags for an index (engine 0.10.0+)

### Federation API

- `list(): Promise<Federation[]>` - List the federations the read key can read
- `get(federationName: FederationName): Promise<Federation>` - Get a specific federation
- `getStats(federationName: FederationName): Promise<FederationStats>` - Get document counts for a federation
- `getCapabilities(federationName: FederationName): Promise<FederationCapabilities>` - Inspect AI capability flags for a federation (engine 0.12.0+)
- `listIndices(federationName: FederationName): Promise<string[]>` - List the federation's index names
- `listByOrganization(organizationId: string): Promise<Federation[]>` - List an organization's federations (ingest key; engines with auth disabled only)
- `create(request: FederationRequest): Promise<Federation>` - Create or update a federation (ingest key); resolves to the stored federation
- `update(federationName: FederationName, request: FederationRequest): Promise<Federation>` - Update a federation (admin key); resolves to the stored federation
- `delete(federationName: FederationName): Promise<FederationOperationResponse>` - Delete a federation (admin key)

### Synonyms API

All synonym calls use the ingest key.

- `get(indexName: IndexName): Promise<SynonymsMap>` - Get all synonyms for an index
- `add(indexName: IndexName, synonyms: string[]): Promise<SynonymOperationResponse>` - Add synonyms in `"synonym:original-term"` format
- `delete(indexName: IndexName, synonyms: string[]): Promise<SynonymOperationResponse>` - Delete specific synonyms by key
- `deleteAll(indexName: IndexName): Promise<SynonymOperationResponse>` - Delete all synonyms from an index

### Stopwords API

All stopword calls use the ingest key.

- `get(indexName: IndexName): Promise<string[]>` - Get all stopwords for an index
- `getDefaults(indexName: IndexName): Promise<string[]>` - Get the engine's default stopwords for the index language
- `add(indexName: IndexName, stopwords: string[]): Promise<StopwordOperationResponse>` - Add custom stopwords
- `delete(indexName: IndexName, stopwords: string[]): Promise<StopwordOperationResponse>` - Delete specific stopwords
- `deleteAll(indexName: IndexName): Promise<StopwordOperationResponse>` - Delete all stopwords from an index

### Auth API (self-hosted only)

Requires `adminKey` in the client config.

- `listKeys(): Promise<AuthKeyListResponse>` - List every authentication key on the cluster
- `getKey(key: string): Promise<AuthKey | null>` - Look up a single key by value, null when absent
- `createKey(request: CreateAuthKeyRequest): Promise<AuthKey>` - Create a new key
- `updateKey(key: string, request: UpdateAuthKeyRequest): Promise<AuthKey>` - Partially update a key
- `deleteKey(key: string): Promise<string>` - Delete a key
- `deleteAllKeys(): Promise<string>` - Delete every key on the cluster
- `listApplicationKeys(applicationId: number): Promise<AuthKeyListResponse>` - List keys for an application
- `listOrganizationKeys(organizationId: number): Promise<AuthKeyListResponse>` - List keys for an organization
- `listFederationKeys(federationName: FederationName): Promise<AuthKeyListResponse>` - List keys associated with a federation
- `listIndexKeys(indexName: IndexName): Promise<AuthKeyListResponse>` - List keys that can access an index (engine 0.10.0+)
- `checkKeyPermissions(permissionFlags: number): Promise<boolean>` - Whether the admin key holds every given bit: false on a 403, `AuthenticationError` on a 401

### Health API

- `check(): Promise<HealthCheckData>` - Public; sends the read key when configured

### Query Builder

- `fuzzy(): QueryBuilder` - Create a fuzzy query builder
- `exact(): QueryBuilder` - Create an exact query builder
- `dynamic(): QueryBuilder` - Create a dynamic query builder
- `semantic(): QueryBuilder` - Create a semantic query builder; only `term()` is meaningful (engine 0.12.0+)
- `escapeSpecialChars(value: string): string` - Escape the query language's reserved characters in a value from user input; builder steps insert values as given

#### QueryBuilder Methods

All methods return a new QueryBuilder instance (immutable):

- `term(term: string): QueryBuilder` - Add a search term
- `field(field: string, value: string | number | boolean): QueryBuilder` - Add field:value query
- `fieldIn(field: string, values: (string | number)[]): QueryBuilder` - Add field IN query
- `range(field: string, from: string | number | Date, to: string | number | Date, inclusive?: boolean): QueryBuilder` - Add range query
- `compare(field: string, operator: '>' | '<' | '>=' | '<=', value: number | Date): QueryBuilder` - Add comparison query
- `and(query: string | QueryBuilder): QueryBuilder` - Add AND operator
- `or(query: string | QueryBuilder): QueryBuilder` - Add OR operator
- `not(term: string): QueryBuilder` - Add NOT operator
- `group(query: string | QueryBuilder): QueryBuilder` - Group query with parentheses
- `limit(limit: number): QueryBuilder` - Set result limit
- `offset(offset: number): QueryBuilder` - Set result offset
- `orderBy(field: string, sort?: 'asc' | 'desc'): QueryBuilder` - Set ordering
- `occur(occur: 'should' | 'must'): QueryBuilder` - Set occur mode
- `build(): SearchQuery` - Build the query object
- `buildRequest(): SearchRequest` - Build the complete request object

## Type Safety

The library uses **branded types** for enhanced compile-time type safety. Branded types prevent you from accidentally mixing up different string-based identifiers.

### Benefits of Branded Types

- ✅ **Compile-time safety** - TypeScript catches type mismatches before runtime
- ✅ **Prevents mixing types** - Can't accidentally use an `IndexName` where a `FederationName` is expected
- ✅ **IDE support** - Better autocomplete and inline error detection
- ✅ **Zero runtime overhead** - Types are erased during compilation
- ✅ **Works in JavaScript** - Functions work normally, just without compile-time checks

### Usage

```typescript
import {
  createApiKey,
  createIndexName,
  createFederationName,
  createDocumentId
} from '@searchcraft/client';

const apiKey = createApiKey('key');                    // ApiKey type
const indexName = createIndexName('my-index');         // IndexName type
const federationName = createFederationName('my-fed'); // FederationName type
const docId = createDocumentId('123');                 // DocumentId type

// ✅ TypeScript ensures you use the correct type
await client.search.searchIndex(indexName, request);
await client.search.searchFederation(federationName, request);

// ❌ TypeScript error - prevents mistakes at compile time
await client.search.searchFederation(indexName, request); // Error!
```

## Error Handling

```typescript
import {
  SearchcraftError,
  AuthenticationError,
  NotFoundError,
  ValidationError,
  NetworkError,
  RequestAbortedError,
  ApiError,
} from '@searchcraft/client';

try {
  const response = await client.search.searchIndex(indexName, request);
} catch (error) {
  if (error instanceof AuthenticationError) {
    console.error('Authentication failed', error.statusCode); // 401 or 403
  } else if (error instanceof ValidationError) {
    console.error('Validation error:', error.field);
  } else if (error instanceof RequestAbortedError) {
    // The request was cancelled through an AbortSignal. Usually safe to ignore.
  } else if (error instanceof NetworkError) {
    console.error('Network error (timeout or connection failure)');
  }
}
```

## Documentation

For comprehensive documentation on Searchcraft, including:

- **Query Language Reference** - Complete syntax and operators
- **API Reference** - All endpoints and parameters
- **Search Guides** - Best practices and advanced techniques
- **Integration Examples** - Real-world use cases

Visit the official documentation at **[docs.searchcraft.io](https://docs.searchcraft.io)**

## Development

```bash
# Install dependencies
npm install

# Run tests
npm test

# Run tests with coverage
npm run test:coverage

# Build
npm run build

# Lint
npm run lint

# Format
npm run format
```

## Issues

Please file issues in the [Searchcraft Issues](https://github.com/searchcraft-inc/searchcraft-issues) repository.
