// Decides the honest label of every result, and checks engine format versions.
// One place, so no screen can label something Live on its own.

import { ApiError } from './client';
import { ENGINE_CONTRACTS, type EngineContractType, type ResultKind, type ResultMeta } from './types';

const isContractType = (v: unknown): v is EngineContractType =>
  typeof v === 'string' && Object.prototype.hasOwnProperty.call(ENGINE_CONTRACTS, v);

/** Reads `type` and `version` from data that follows an engine format; null otherwise. */
export function contractOf(data: unknown): { type: EngineContractType | null; version: number | null } {
  if (data && typeof data === 'object' && !Array.isArray(data)) {
    const d = data as { type?: unknown; version?: unknown };
    if (isContractType(d.type)) return { type: d.type, version: typeof d.version === 'number' ? d.version : null };
  }
  return { type: null, version: null };
}

/**
 * Refuses data whose engine format is unknown or a different version.
 * `expected` is the format an endpoint must return (when it has one).
 */
export function assertContract(data: unknown, expected?: EngineContractType): void {
  if (data === null || data === undefined) return; // "nothing yet" is allowed
  const d = data as { type?: unknown; version?: unknown };
  const hasType = data !== null && typeof data === 'object' && 'type' in (data as object);
  if (expected) {
    if (d.type !== expected) throw new ApiError(`Expected engine format "${expected}", got "${String(d.type)}".`, 'version-mismatch');
  } else if (hasType && typeof d.type === 'string' && d.type.startsWith('ai-collector-') && !isContractType(d.type)) {
    throw new ApiError(`Unknown engine format "${d.type}".`, 'version-mismatch');
  }
  if (isContractType(d.type) && d.version !== ENGINE_CONTRACTS[d.type]) {
    throw new ApiError(`Engine format "${d.type}" version ${String(d.version)} is not supported (expected ${ENGINE_CONTRACTS[d.type]}).`, 'version-mismatch');
  }
}

export interface LiveEvidence {
  source: 'mock' | 'engine';
  /** The bridge's x-ai-collector-live header was exactly "true". */
  liveHeader: boolean;
  /** The result body itself says live: true. */
  bodyLive: boolean;
  /** The engine's approved stage reported with the answer, if any. */
  approvedStage: number | null;
  /** The data is a saved engine sample (engine code, placeholder agents). */
  engineSample?: boolean;
}

/** The only function that can return 'live'. All three conditions are required. */
export function classifyResult(e: LiveEvidence): ResultKind {
  // The app's offline client can never be Live. A saved engine sample is engine
  // output with placeholder agents; everything else from it is demo data.
  if (e.source === 'mock') return e.engineSample ? 'engine-placeholder' : 'demo';
  const stageAllowsLive = typeof e.approvedStage === 'number' && e.approvedStage >= 2;
  if (e.liveHeader && e.bodyLive && stageAllowsLive) return 'live';
  return 'engine-placeholder';
}

/** Builds the metadata of a result from its data and its evidence. */
export function buildMeta(data: unknown, e: LiveEvidence): { kind: ResultKind; meta: ResultMeta } {
  const kind = classifyResult(e);
  const { type, version } = contractOf(data);
  return { kind, meta: { type, version, approvedStage: e.source === 'mock' ? null : e.approvedStage, live: kind === 'live', engineSample: e.source === 'mock' && !!e.engineSample } };
}
