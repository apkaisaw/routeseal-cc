import type { ProbePack } from '@routeseal/shared';
import { PROBE_PACK } from './pack.js';
import { FIXTURES, type ProbeFixture } from './fixtures.js';

export type {
  JsonSchemaExpect,
  CodeUnitExpect,
  ContextRecallExpect,
  OpHealthExpect,
} from './pack.js';
export { PROBE_PACK } from './pack.js';
export { FIXTURES } from './fixtures.js';
export type { ProbeFixture } from './fixtures.js';

/** Returns a fresh deep copy of the probe pack (safe to mutate by callers). */
export function loadProbePack(): ProbePack {
  return structuredClone(PROBE_PACK);
}

/** Returns a fresh deep copy of the fixtures keyed by probe id. */
export function loadFixtures(): Record<string, ProbeFixture> {
  return structuredClone(FIXTURES);
}
