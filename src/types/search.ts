/**
 * Search-related types
 */

import type { DocumentId, IndexName, OccurMode, QueryMode, SortDirection } from './common.js';

/**
 * Which fields a `fuzzy` or `term` clause searches.
 * Defaults to the index's configured `search_fields` when omitted.
 */
export type FieldSelector = string | ReadonlyArray<string> | Readonly<Record<string, number>>;

/**
 * Base query structure
 */
export interface BaseQuery {
  readonly ctx: string;
  /** Fields to search. Applies to `fuzzy` and `term` clauses only. */
  readonly fields?: FieldSelector;
}

/**
 * Fuzzy query
 */
export interface FuzzyQuery {
  readonly fuzzy: BaseQuery;
}

/**
 * Exact query
 */
export interface ExactQuery {
  readonly exact: BaseQuery;
}

/**
 * Dynamic query
 */
export interface DynamicQuery {
  readonly dynamic: BaseQuery;
}

/**
 * Term query: matches a single term against a specific field without
 * query-syntax parsing. Useful for programmatic filters.
 */
export interface TermQuery {
  readonly term: BaseQuery;
}

/**
 * More-like-this query: finds documents similar to a reference document,
 * identified by its internal Searchcraft `document_id`.
 */
export interface MoreLikeThisQuery {
  readonly 'more-like-this': { readonly ctx: string };
}

/**
 * The body of a `semantic` clause: natural language, not query syntax.
 */
export interface SemanticClause {
  readonly ctx: string;
}

/**
 * Semantic query (engine 0.12.0 and later): finds documents matching the
 * intent of a natural-language request, which an LLM turns into keywords.
 *
 * The read key must carry the `AI` add-on (`READ | AI`), otherwise the engine
 * answers with an authentication error, and the index (or, on a federation
 * search, the federation itself) needs `ai_enabled` and an `ai` block with an
 * `intent_detection_model`. At most one `semantic` clause is allowed per
 * request, it cannot be `mustnot`, and summaries reject it. The engine
 * enforces these rules; the client sends the request as given.
 */
export interface SemanticQuery {
  readonly semantic: SemanticClause;
}

/**
 * Query with occur parameter
 */
export interface QueryWithOccur {
  readonly occur: OccurMode;
  readonly fuzzy?: BaseQuery;
  readonly exact?: BaseQuery;
  readonly dynamic?: BaseQuery;
  readonly term?: BaseQuery;
  readonly 'more-like-this'?: { readonly ctx: string };
  readonly semantic?: SemanticClause;
}

/**
 * Union type for all query types
 */
export type SearchQuery =
  | FuzzyQuery
  | ExactQuery
  | DynamicQuery
  | TermQuery
  | MoreLikeThisQuery
  | SemanticQuery
  | QueryWithOccur
  | (FuzzyQuery & { readonly occur?: OccurMode })
  | (ExactQuery & { readonly occur?: OccurMode })
  | (DynamicQuery & { readonly occur?: OccurMode })
  | (TermQuery & { readonly occur?: OccurMode })
  | (MoreLikeThisQuery & { readonly occur?: OccurMode })
  | (SemanticQuery & { readonly occur?: OccurMode });

/**
 * Search options for pagination and sorting
 */
export interface SearchOptions {
  /**
   * Maximum results to return. Defaults to 20 server-side.
   *
   * The engine clamps this to its configured maximum (200 unless the operator
   * raised it) rather than rejecting the request.
   */
  readonly limit?: number;
  readonly offset?: number;
  /**
   * Field to order results by. Ordering by a field means hits come back with
   * a null `score`.
   */
  readonly order_by?: string;
  readonly sort?: SortDirection;
  /**
   * Datetime field used to decay relevance for older documents, overriding
   * the index's own setting for this query.
   */
  readonly time_decay_field?: string;
  /** Relevance weight for this index within a federation search. Defaults to 1.0. */
  readonly index_weighting?: number;
  /**
   * The minimum number of optional (`should`) clauses a document must match.
   *
   * When omitted the engine applies its Elasticsearch-compatible default: a
   * query of only `should` clauses requires 1, and a query containing any
   * `must` or `mustnot` clause requires 0. Added in engine 0.11.0.
   */
  readonly minimum_number_should_match?: number;
  /**
   * Set to `false` to skip facet counting; the response then has no
   * `facets`. Omit it to count facets as usual. Engine 0.12.0 and later.
   */
  readonly facets?: boolean;
  /**
   * How deep facet counts go. `1` returns top-level counts without
   * `children`; omit it to include children. The engine accepts no other
   * value and rejects one with a validation error; the client sends what it
   * is given. Engine 0.12.0 and later.
   */
  readonly facet_depth?: number;
}

/**
 * Complete search request payload
 */
export interface SearchRequest extends SearchOptions {
  /** One clause, or an array of clauses combined by their `occur`. */
  readonly query: SearchQuery | ReadonlyArray<SearchQuery>;
}

/**
 * Facet path with count
 */
export interface FacetPath {
  readonly path: string;
  readonly count: number;
  readonly children?: ReadonlyArray<FacetPath>;
}

/**
 * Facet object
 */
export type Facet = Readonly<Record<string, ReadonlyArray<FacetPath>>>;

/**
 * Search hit document
 */
export interface SearchHit<T = unknown> {
  readonly doc: T;
  /**
   * Searchcraft's internal document ID, distinct from your own `id` field.
   * Pass this to `documents.get()`.
   */
  readonly document_id: DocumentId;
  /**
   * The relevance score, or null when results were ordered by a field rather
   * than by relevance — an `order_by` query carries no score.
   */
  readonly score: number | null;
  readonly source_index: IndexName;
}

/**
 * How the engine interpreted a `semantic` clause (engine 0.12.0 and later).
 *
 * Engine 0.12.0 sends all four members. They are optional so that code
 * reading a block that lacks one checks for it instead of trusting a value
 * that is not there.
 */
export interface SemanticSearchInfo {
  /** The natural-language text the request sent. */
  readonly original_query?: string;
  /** The intent the LLM detected. */
  readonly detected_intent?: string;
  /** The keywords the intent was turned into for the keyword search. */
  readonly bm25_keywords?: ReadonlyArray<string>;
  /** Whether the detected intent came from the engine's cache. */
  readonly intent_cached?: boolean;
}

/**
 * Search response data
 */
export interface SearchResponseData<T = unknown> {
  readonly hits: ReadonlyArray<SearchHit<T>>;
  /**
   * Total number of matches, not the page size. On a semantic search it is
   * the number of distinct documents in the fused candidate set.
   */
  readonly count: number;
  /**
   * Time the search took, in seconds. On a semantic search it excludes
   * intent detection.
   */
  readonly time_taken: number;
  /**
   * Facet counts. Absent when the index has no facet fields or the request
   * set `facets: false`, and may be absent when nothing matched; entries have
   * no `children` with `facet_depth: 1`.
   */
  readonly facets?: ReadonlyArray<Facet>;
  /** Present only when the request had a `semantic` clause (engine 0.12.0+). */
  readonly semantic?: SemanticSearchInfo;
}

/**
 * Complete search response
 */
export interface SearchResponse<T = unknown> {
  readonly status: number;
  readonly data: SearchResponseData<T>;
}

/**
 * Query builder field operations
 */
export interface FieldQuery {
  readonly field: string;
  readonly value: string | number | boolean | ReadonlyArray<string | number>;
  readonly operator?: 'IN' | 'TO' | '>' | '<' | '>=' | '<=';
}

/**
 * Query builder options
 */
export interface QueryBuilderOptions {
  readonly mode?: QueryMode;
  readonly occur?: OccurMode;
}
