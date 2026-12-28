# Changelog

## Unreleased

Brings the client in line with Searchcraft engine 0.12.0. Rule IDs refer to the
Searchcraft client specification.

### Added

- `SearchApi.searchFederationSummary(federationName, request, options?)` streams an AI summary of a federated search from `POST /federation/:federation/search/summary` (engine 0.12.0+), with the same events, cancellation and limit checks as `searchSummary()`. It uses the read key, which must be a key created for the federation that also carries the `AI` add-on (OPS-012, OPS-041).
- `FederationApi.getCapabilities(federationName)` returns the federation's own AI capability flags from `GET /federation/:federation/capabilities` (engine 0.12.0+), using the read key. New type: `FederationCapabilities` (OPS-033).
- The `semantic` query kind (engine 0.12.0+): `SemanticQuery` and `SemanticClause` types, `semantic` on `QueryWithOccur`, `'semantic'` in `QueryMode`, and `QueryBuilder.semantic()`, `semantic()` and `createSemanticQuery()` (OPS-010, QRY-010). A semantic search needs a read key with the `AI` add-on; the engine checks this.
- `SearchResponseData.semantic` (`SemanticSearchInfo`: `original_query`, `detected_intent`, `bm25_keywords`, `intent_cached`, each optional), present when the request had a `semantic` clause (OPS-011). The `facets` doc comment notes that the engine may omit `facets` when nothing matched.
- `facets` (boolean) and `facet_depth` (number) search options, sent only when set; the client does not check `facet_depth` (OPS-010).
- Optional `semanticSearchConfigured` and `intentDetectionModelConfigured` flags on `AICapabilities` (OPS-033).
- `AIConfig.intent_detection_model` (OPS-032).
- `ai_enabled` and `ai` on `FederationRequest` and `Federation` (`ai` may be `null` in responses) (OPS-040).
- `escapeSpecialChars()` is exported from the package root, for values from user input that go into a query (QRY-020).
- `SearchRequest.query` arrays accept any clause, with or without `occur`, so a `semantic` clause can sit in an array without one.
- **Request cancellation.** `SearchApi.searchIndex()`, `searchFederation()`, and `searchSummary()` accept an optional `{ signal }` (`RequestOptions`) argument. Aborting the `AbortSignal` cancels the request, and for `searchSummary()` also the stream while it is being read.
- `RequestAbortedError` (`code: 'REQUEST_ABORTED'`) is thrown when a request is cancelled by the caller. It is deliberately not a `NetworkError`, so timeouts and network failures remain distinguishable from intentional aborts. The signal's `reason` is exposed as `error.reason`.
- New types: `RequestOptions`. `HttpRequestOptions` gains an optional `signal`, so custom `HttpClient` implementations can honour it.
- `permissionPresets.AI` (`LLM_RAG_SUMMARIES`, `64`) and `permissionPresets.ANALYTICS` (`READ_ANALYTICS`, `256`). These are add-ons, combined with a level using bitwise OR, e.g. `permissionPresets.READ | permissionPresets.AI` for a public key that can request AI summaries.

### Changed

Key selection now follows the permissions engine 0.12.0 requires (KEY-010, KEY-011). The client never falls back to another key: a call whose key is not configured throws `ConfigurationError` before sending (KEY-002, KEY-003). Configure the key each call now uses before upgrading.

- **Breaking:** `indices.create()` always uses `adminKey` (it used `ingestKey` unless the config had `ai_enabled`). Engine 0.12.0 lets only a key holding every permission create an index, so the `adminKey` of a client that creates indexes must be a `SUPER_USER` key.
- **Breaking:** `indices.delete()` uses `adminKey` (was `ingestKey`, which the engine rejects).
- **Breaking:** `indices.replace()` and `indices.update()` use `adminKey` when the config or patch has an `ai` or `ai_enabled` member, whatever its value, and `ingestKey` otherwise. Previously only `ai_enabled` switched to the admin key, so a patch carrying only `ai` was rejected by the engine and a replace carrying only `ai` silently kept the stored AI settings.
- **Breaking:** `synonyms.get()`, `stopwords.get()`, `stopwords.getDefaults()` and `federations.listByOrganization()` use `ingestKey` (was `readKey`, which the engine rejects for these routes).
- **Breaking:** `federations.update()` and `federations.delete()` use `adminKey` (was `ingestKey`, which an unscoped key cannot use on these routes).
- **Breaking:** `measure.trackEvent()` and `measure.trackBatch()` use `readKey` (was `ingestKey`), so browser code holding only a read key can record events.
- `health.check()` and `measure.getStatus()` no longer require `readKey`: they send it when configured, and no `Authorization` header otherwise.
- **Breaking:** for custom `HttpClient` implementations, the `apiKey` argument of `request()` and `stream()` is now optional. `undefined` means send no `Authorization` header, which the client does only for the two public routes above.
- Summary requests set `Accept: text/event-stream` in the request options, and the default HTTP client's `stream()` replaces any other `Accept` header with it. From engine 0.12.0 a summary request that prefers `application/json` gets one JSON document instead of a stream (SSE-001).
- `AuthenticationError` keeps the status the server sent: `statusCode` is `403` for a 403 (it was always `401`). The constructor takes the status as an optional second argument.
- **Breaking (types only):** `federations.create()` and `federations.update()` resolve to `Federation`, typed as a `string` before. The engine has always answered with the stored federation, so the value at runtime is unchanged; code that treated it as a message no longer compiles (OPS-040). `FederationOperationResponse` now describes only `federations.delete()`.
- **Breaking (types only):** `AIConfig.llm_region`, `llm_base_url` and `intent_detection_model` may be `null`, which is what the engine sends for an unset member when you read an index (OPS-032).
- A configuration with only `adminKey` is valid, for clients that manage indexes and keys. It used to need a `readKey` or `ingestKey` as well, which `indices.create()`, `indices.delete()` and the other admin calls never use. Each call still fails before sending when its own key is missing (CFG-020).
- Doc comments: `indices.replace()` deletes every document in the index; index capabilities need the read key; `federations.create()` creates or updates; federation calls state the federation scoping rule (OPS-031, OPS-041); `SUPER_USER` and the permission bits describe engine 0.12.0 (PRM-013).

### Fixed

- **`documents.delete()` could delete more than one document.** The id was sent unescaped, so an id with a space or query syntax widened the delete (`a b` also matched `b` in the default search fields), and without a `limit` only the first 20 matches were removed. The id is now escaped and `limit: 10000` is sent (OPS-021).
- **`documents.batchDelete()` deleted nothing for text ids** such as `SKU-1`: it used the field-match route, which compares raw values with the indexed terms. It now sends `DELETE /index/:index/documents/query` with one escaped `should` clause per id and `limit: 10000`, splitting more than 1,000 ids into several requests whose results are added up (OPS-021).
- **`escapeSpecialChars()` left `<`, `>` and `'` unescaped**, so `documents.delete()` with the id `>10` sent `id:>10`, which the engine reads as an open range: on 0.12.0 it removed every document whose id sorts after `10`. An unescaped `'` opens a quoted phrase, so a value such as `O'Brien` was a 400. All three are now escaped, and the delete sends `id:\>10`, which is no longer a range (QRY-020).
- **`documents.batchDelete()` sends a repeated id once.** Ids are compared by their escaped clause text, so `3` and `'3'` are one id, and the first occurrence keeps its place. Until a commit, a later request counts a document an earlier one already deleted, so a repeated id in a later batch inflated `num_removed`. The doc comments of `delete()` and `batchDelete()` now say that one request removes at most 10,000 documents (when a result reports 10,000, commit and delete again), and that `batchDelete()`'s `num_removed` is the sum of its requests' counts (OPS-021).
- **`escapeSpecialChars()` escaped only the space among whitespace characters.** Any Unicode whitespace ends a term, so `documents.delete()` with the id `a<tab>b` sent `id:a<tab>b`, which on 0.12.0 matched the document `a` and not `a<tab>b`; a line feed did the same, and a no-break space or other Unicode space made the request a 400. Every character with the Unicode `White_Space` property is now escaped, and so is a `-` at the start of a value, which made the query a 400 (`id:-sku`). A value that is exactly `AND`, `OR`, `NOT` or `IN`, or that starts and ends with `/`, now gets a backslash before its first character: both were a 400, so one such id failed a whole `batchDelete()` request. Facet paths such as `/fiction/sci` are unchanged (QRY-020).
- **Leaving a summary stream early left the response open.** Breaking out of `for await` over `searchSummary()` or `searchFederationSummary()` released the reader without cancelling the body, so the connection stayed open and the engine kept generating. The body is now cancelled whenever iteration stops before the stream ends (CXL-012, CXL-013).
- `batchDelete()`'s doc comment states the limit for its summed result: a `num_removed` of 10,000 or more means one request may have reached the limit, since a check for exactly 10,000 misses a capped request followed by others. It also says that a failure does not report which ids were sent, and that each request matches the index as it is when the request arrives (OPS-021).
- The doc comments of `documents.delete()` and `batchDelete()`, and the README, say that on a `text` id field the delete matches by words, not the whole id: the tokenizer splits ids at spaces and punctuation and lower-cases them, so deleting `1` also removes `SKU-1`. They point to `deleteByInternalId()` for deleting one particular document (OPS-021).
- **Configured `headers` were never sent.** `createClient({ headers })` stored them, but no request carried them, so the documented `X-Sc-User-Id`, `X-Sc-Session-Id` and `X-Sc-User-Type` analytics headers had no effect. They now go out with every request, streamed summaries included, and custom `HttpClient` implementations receive them in `options.headers`. In browsers, the engine's CORS policy allows only those three, so remove any other header from the configuration unless a proxy allows it (REQ-012).
- **Breaking:** custom headers can no longer replace the ones the client manages. An `Authorization` header in the configuration, or a header name or value that is not valid HTTP, throws `ConfigurationError` when the client is created. A custom `Content-Type` is ignored, and on Node.js a custom `User-Agent` goes in front of the client's own instead of replacing it (REQ-012, CFG-004).
- **The request timeout stopped when the response headers arrived**, so a body that stalled was never cut off. `timeout` now covers the whole call, reading the body included, and throws `NetworkError`. A call that needs longer than `timeout` to download its response now fails; raise `timeout` if you rely on that. Streamed summaries are unchanged: there it covers only the wait for the headers (TMO-001, TMO-002).
- The `User-Agent` reported version `0.2.0` from the 0.3.0 package. A unit test now keeps it equal to the package version (VER-031, REQ-020).
- **Breaking:** `auth.checkKeyPermissions()` returns `false` only for a 403. A 401 (missing, unknown or inactive key) now throws `AuthenticationError` instead of returning `false`, so an invalid key no longer looks like a valid key without the permission (OPS-073).

### Removed

- **Breaking:** `fieldnorms` and `precision` are removed from `FieldConfig`. Both are engine internals that are not part of the documented Searchcraft API, so the client no longer exposes them. Omitting them leaves the engine's defaults in place, and existing indexes are unaffected.

## 0.3.0

- This is a breaking update as the TypeScript dependency and Node version have been increased.
- Support for Searchcraft engine 0.11.0.

### Fixes

- **API errors carried no message.** The error handler looked for a `message` field, but the engine reports failures through the same `{ status, data }` envelope, with the message as the `data` string. Every API error surfaced as the generic `"Request failed"`.
- **`limit` is no longer rejected above 200.** The engine clamps to `SEARCHCRAFT_MAX_RESULT_LIMIT` (200 by default) rather than rejecting, and operators can raise that ceiling, so a client-side cap broke otherwise-valid requests.
- **`DocumentApi` and `HealthApi` are now exported** from the package root, alongside the other eight API classes.
- `Federation.created_by`, `last_modified_by`, and `organization_id` are nullable; `AuthKey.name` and `allowed_indexes` are nullable, where a null `allowed_indexes` means the key may reach every index.
- `SearchResponseData.time_taken` is documented as **seconds**, not milliseconds.

### Added

- `IndexApi.replace()` — `PUT /index/:index`, whole-schema replacement of an existing index.
- `FederationApi.create()`, `update()`, `listIndices()`, and `listByOrganization()`.
- `StopwordsApi.getDefaults()` — the engine's built-in stopword list for the index language.
- `DocumentApi.deleteByInternalId()` — delete by Searchcraft's internal document id, as opposed to your own `id` field.
- `AuthApi.checkKeyPermissions()` — `GET /auth/key/check/:permission`, returning a boolean rather than throwing on 403.
- `MeasureApi.getDashboardConversion()` and `getDashboardUsage()`.
- `term` and `more-like-this` query kinds, and `'mustnot'` as an `OccurMode`.
- `fields` on query clauses (`FieldSelector`) to scope a fuzzy or term search to specific fields, optionally with per-field boosts.
- `minimum_number_should_match` (engine 0.11.0), `time_decay_field`, and `index_weighting` search options.
- `fieldnorms` on `FieldConfig`; `ingestion` on `IndexConfig`.
- New types: `FederationRequest`, `IngestionConfig`, `FieldSelector`, `TermQuery`, `MoreLikeThisQuery`, `MeasureDashboardParams`, `MeasureDashboardReport`, `MeasureQueryGranularity`, `HealthCheckData`.

### Dependencies

- Minimum supported Node version raised to > 20.19.0 || 22.12.0
- Raised TypeScript version to 6.0.3
- Supporting dev dependency version bumps for Vite and related packages.

## 0.2.1

- New: `MeasureApi.getStatus()` wraps the unauthenticated `GET /measure/status` and returns `{ enabled: boolean }`, indicating whether analytics are configured on the server. When `enabled` is `false`, the other `/measure/*` endpoints are no-ops.
- New: `MeasureStatus` type.

## 0.2.0

- Support for Searchcraft engine 0.10.0.
- New: `IndexApi.getCapabilities()` wraps `GET /index/:index/capabilities` and returns the index's AI capability flags.
- New: `SearchApi.searchSummary()` streams `POST /index/:index/search/summary` Server-Sent Events as an async iterable of tagged `metadata`, `delta`, `done`, and `error` events.
- New: `AuthApi.listIndexKeys()` wraps `GET /auth/index/:index_name`.
- New: `ai` and `ai_enabled` fields on `IndexConfig` for AI configuration on index create/update. Changing `ai_enabled` requires an admin-level key.
- New: `AIConfig`, `SearchSummaryConfig`, `PromptInstruction`, `KeywordRule`, `LLMProvider`, `IndexCapabilities`, `AICapabilities`, and `SummaryStreamEvent` types.
- New: `api_summary_requested` measure event and `ai_provider`, `search_kind`, `searchcraft_federation_name` properties on `MeasureRequestProperties`, plus `user_type` on `MeasureRequestUser`.
- New: `HttpClient.stream()` method for raw-body streaming responses, with a default `FetchHttpClient` implementation.

## 0.1.0

- Initial release!
