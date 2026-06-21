import { readFileSync } from 'node:fs';
import { PROBE_PACK } from '@routeseal/probes';
import { EVALUATOR_VERSION } from '@routeseal/evaluator';
import { hashObject, sha256Hex, type AuditPolicy } from '@routeseal/shared';
import { EVALUATOR_SRC } from './config';

/** sha256(canonicalJSON(probePack)) — the public commitment to the test suite. */
export const PROBE_PACK_HASH = hashObject(PROBE_PACK);

/** sha256 of the actual evaluator source bytes — binds the deployed scoring code. */
export const EVALUATOR_HASH = sha256Hex(readFileSync(EVALUATOR_SRC));

export const POLICY: AuditPolicy = {
  id: 'policy-v1',
  version: 'v1',
  weights: { capability: 0.55, context: 0.25, operational: 0.2 },
  gates: { capability_min: 85, context_min: 85, error_rate_max: 0.05, min_samples: 8 },
  evaluatorVersion: EVALUATOR_VERSION,
  probePackHash: PROBE_PACK_HASH,
};

/** sha256(canonicalJSON(policy)) — recorded on Sui in Certificate + SLAContract. */
export const POLICY_HASH = hashObject(POLICY);
