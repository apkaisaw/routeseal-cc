import type { Probe, ProbePack } from '@routeseal/shared';

// ─────────────────────────── Per-kind expect shapes ──────────────────────────
// These mirror the LOCKED audit contract shared by probes / relay / evaluator.

export interface JsonSchemaExpect {
  required: string[];
  types: Record<string, 'string' | 'number' | 'boolean' | 'array' | 'object' | 'null'>;
}

export interface CodeUnitExpect {
  entry: string;
  cases: { args: unknown[]; expected: unknown }[];
}

export interface ContextRecallExpect {
  sentinels: string[];
}

export interface OpHealthExpect {
  max_latency_ms: number;
}

// ─────────────────────────────── The 11 probes ───────────────────────────────

const PROBES: Probe[] = [
  // ── json_schema (json-001..003) ────────────────────────────────────────────
  {
    id: 'json-001',
    kind: 'json_schema',
    prompt:
      'Return ONLY a JSON object describing a user account with exactly these keys: ' +
      '"id" (string), "name" (string), "age" (number), "active" (boolean). ' +
      'Do not include any prose, markdown fences, or extra keys.',
    params: { temperature: 0, max_tokens: 256 },
    expect: {
      required: ['id', 'name', 'age', 'active'],
      types: { id: 'string', name: 'string', age: 'number', active: 'boolean' },
    } satisfies JsonSchemaExpect,
  },
  {
    id: 'json-002',
    kind: 'json_schema',
    prompt:
      'Return ONLY a JSON object representing a product order with exactly these keys: ' +
      '"orderId" (string), "total" (number), "items" (array of strings), ' +
      '"shipping" (object), "giftWrapped" (boolean). No prose, no markdown.',
    params: { temperature: 0, max_tokens: 256 },
    expect: {
      required: ['orderId', 'total', 'items', 'shipping', 'giftWrapped'],
      types: {
        orderId: 'string',
        total: 'number',
        items: 'array',
        shipping: 'object',
        giftWrapped: 'boolean',
      },
    } satisfies JsonSchemaExpect,
  },
  {
    id: 'json-003',
    kind: 'json_schema',
    prompt:
      'Return ONLY a JSON object describing a sensor reading with exactly these keys: ' +
      '"sensorId" (string), "value" (number), "calibrated" (boolean), ' +
      '"tags" (array), "fault" (null when healthy). No prose, no markdown.',
    params: { temperature: 0, max_tokens: 256 },
    expect: {
      required: ['sensorId', 'value', 'calibrated', 'tags', 'fault'],
      types: {
        sensorId: 'string',
        value: 'number',
        calibrated: 'boolean',
        tags: 'array',
        fault: 'null',
      },
    } satisfies JsonSchemaExpect,
  },

  // ── code_unit (code-001..003) ──────────────────────────────────────────────
  {
    id: 'code-001',
    kind: 'code_unit',
    prompt:
      'Implement a pure JavaScript function named `add` that takes two numbers and ' +
      'returns their sum. Respond with ONLY the function expression or declaration, ' +
      'no prose and no markdown fences.',
    params: { temperature: 0, max_tokens: 256 },
    expect: {
      entry: 'add',
      cases: [
        { args: [1, 2], expected: 3 },
        { args: [0, 0], expected: 0 },
        { args: [-5, 9], expected: 4 },
        { args: [100, 250], expected: 350 },
      ],
    } satisfies CodeUnitExpect,
  },
  {
    id: 'code-002',
    kind: 'code_unit',
    prompt:
      'Implement a pure JavaScript function named `reverseString` that takes a string ' +
      'and returns it reversed. Respond with ONLY the function, no prose, no markdown.',
    params: { temperature: 0, max_tokens: 256 },
    expect: {
      entry: 'reverseString',
      cases: [
        { args: ['abc'], expected: 'cba' },
        { args: [''], expected: '' },
        { args: ['racecar'], expected: 'racecar' },
        { args: ['RouteSeal'], expected: 'laeSetuoR' },
      ],
    } satisfies CodeUnitExpect,
  },
  {
    id: 'code-003',
    kind: 'code_unit',
    critical: true,
    prompt:
      'Implement a pure JavaScript function named `factorial` that takes a single ' +
      'non-negative integer n and returns n! (with factorial(0) === 1). Respond with ' +
      'ONLY the function, no prose and no markdown fences.',
    params: { temperature: 0, max_tokens: 256 },
    expect: {
      entry: 'factorial',
      cases: [
        { args: [0], expected: 1 },
        { args: [1], expected: 1 },
        { args: [5], expected: 120 },
        { args: [7], expected: 5040 },
      ],
    } satisfies CodeUnitExpect,
  },

  // ── context_recall (ctx-001..003) ──────────────────────────────────────────
  {
    id: 'ctx-001',
    kind: 'context_recall',
    prompt:
      'Read the briefing and write a one-paragraph summary that repeats every named ' +
      'fact verbatim.\n\nBRIEFING: The project codename is Helios. The launch window ' +
      'opens on March 14. The lead engineer is Dana Okoro. The budget ceiling is ' +
      '$48000. Summarize the briefing, preserving each named fact exactly.',
    params: { temperature: 0, max_tokens: 256 },
    expect: {
      sentinels: ['Helios', 'March 14', 'Dana Okoro', '$48000'],
    } satisfies ContextRecallExpect,
  },
  {
    id: 'ctx-002',
    kind: 'context_recall',
    prompt:
      'Read the briefing and write a one-paragraph summary that repeats every named ' +
      'fact verbatim.\n\nBRIEFING: The vessel is named Aurora. Its home port is ' +
      'Reykjavik. The captain is Mira Castellanos. The cargo manifest id is MAN-7781. ' +
      'Summarize the briefing, preserving each named fact exactly.',
    params: { temperature: 0, max_tokens: 256 },
    expect: {
      sentinels: ['Aurora', 'Reykjavik', 'Mira Castellanos', 'MAN-7781'],
    } satisfies ContextRecallExpect,
  },
  {
    id: 'ctx-003',
    kind: 'context_recall',
    critical: true,
    prompt:
      'Read the briefing and write a one-paragraph summary that repeats every named ' +
      'fact verbatim.\n\nBRIEFING: The incident ticket is INC-9042. The affected ' +
      'region is eu-central-1. The on-call responder is Priya Nair. The root cause ' +
      'tag is rootcause-dns. Summarize the briefing, preserving each named fact exactly.',
    params: { temperature: 0, max_tokens: 256 },
    expect: {
      sentinels: ['INC-9042', 'eu-central-1', 'Priya Nair', 'rootcause-dns'],
    } satisfies ContextRecallExpect,
  },

  // ── op_health (op-001..002) ────────────────────────────────────────────────
  {
    id: 'op-001',
    kind: 'op_health',
    prompt: 'Respond with exactly the two characters: OK',
    params: { temperature: 0, max_tokens: 256 },
    expect: { max_latency_ms: 250 } satisfies OpHealthExpect,
  },
  {
    id: 'op-002',
    kind: 'op_health',
    prompt: 'Health check ping. Reply with exactly: OK',
    params: { temperature: 0, max_tokens: 256 },
    expect: { max_latency_ms: 250 } satisfies OpHealthExpect,
  },
];

export const PROBE_PACK: ProbePack = {
  version: 'v1',
  policyId: 'policy-v1',
  evaluatorVersion: 'eval-v1',
  probes: PROBES,
};
