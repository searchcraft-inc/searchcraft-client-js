/**
 * Types for federation management
 */

import type { AIConfig } from './ai.js';

/**
 * Configuration for a single index within a federation
 */
export interface FederationIndexConfig {
  readonly name: string;
  readonly weight_multiplier: number;
}

/**
 * Request payload to create or update a federation.
 */
export interface FederationRequest {
  readonly name: string;
  readonly friendly_name: string;
  readonly created_by?: string;
  readonly last_modified_by?: string;
  readonly organization_id?: string;
  readonly index_configurations: ReadonlyArray<FederationIndexConfig>;
  /**
   * Whether AI features (federation summaries, semantic search on the
   * federation) are enabled for the federation itself. Engine 0.12.0+.
   * `federations.update` keeps the stored value when this is omitted.
   */
  readonly ai_enabled?: boolean;
  /**
   * The federation's own AI configuration, the same object as an index's
   * `ai`. Federation summaries and semantic searches use only this, never the
   * member indexes'. Engine 0.12.0+. `federations.update` keeps the stored
   * block when this is omitted and replaces it when it is sent.
   */
  readonly ai?: AIConfig;
}

/**
 * Full federation configuration as returned by the API
 */
export interface Federation {
  readonly name: string;
  readonly friendly_name: string;
  readonly created_at: string;
  /** Identifier of the creating principal, when known. */
  readonly created_by?: string | null;
  readonly last_modified: string;
  readonly last_modified_by?: string | null;
  /** Owning organization, when scoped to one. */
  readonly organization_id?: string | null;
  readonly index_configurations: FederationIndexConfig[];
  /** Whether AI features are enabled for the federation (engine 0.12.0+; `false` when never set). */
  readonly ai_enabled?: boolean;
  /**
   * The federation's AI configuration, or null when none is set (engine
   * 0.12.0+). `ai.llm_api_key` is redacted for keys without write access, so
   * a federation read key never sees it.
   */
  readonly ai?: AIConfig | null;
}

/**
 * Success message returned by `federations.delete`. `create` and `update`
 * return the stored {@link Federation} instead.
 */
export type FederationOperationResponse = string;

/**
 * Statistics for a specific federation, as returned by GET /federation/:federation_name/stats
 */
export interface FederationStats {
  readonly federation_name: string;
  readonly num_docs: number;
  readonly indices: ReadonlyArray<{
    readonly index_name: string;
    readonly num_docs: number;
    readonly space_usage: number;
  }>;
}
