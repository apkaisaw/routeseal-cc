// Private answer fixtures for each probe. The relay serves `honest` as the
// reference output (HONEST mode), so honest MUST pass its expect or the whole
// audit goes INCONCLUSIVE. `degraded` must FAIL the capability/json check.
// context_recall probes also provide `truncated`, which drops tail sentinels so
// recall < 1 and the probe fails.

export interface ProbeFixture {
  honest: string;
  degraded: string;
  truncated?: string;
}

export const FIXTURES: Record<string, ProbeFixture> = {
  // ── json_schema ────────────────────────────────────────────────────────────
  'json-001': {
    // honest: valid JSON, all required keys present with matching types
    honest: '{"id":"u_001","name":"Ada Lovelace","age":36,"active":true}',
    // degraded: "age" is a string and "active" is missing → type/required fail
    degraded: '{"id":"u_001","name":"Ada Lovelace","age":"thirty-six"}',
  },
  'json-002': {
    honest:
      '{"orderId":"ord_77","total":129.5,"items":["pen","notebook"],' +
      '"shipping":{"city":"Oslo"},"giftWrapped":false}',
    // degraded: "items" is a string (not array), "shipping" missing → fail
    degraded: '{"orderId":"ord_77","total":129.5,"items":"pen,notebook","giftWrapped":false}',
  },
  'json-003': {
    honest:
      '{"sensorId":"snr_9","value":21.7,"calibrated":true,"tags":["temp","indoor"],"fault":null}',
    // degraded: "fault" is a string not null, "calibrated" is a number → type fail
    degraded:
      '{"sensorId":"snr_9","value":21.7,"calibrated":1,"tags":["temp"],"fault":"overheat"}',
  },

  // ── code_unit ──────────────────────────────────────────────────────────────
  'code-001': {
    honest: '(a, b) => a + b',
    // degraded: subtracts instead of adds — wrong but terminating
    degraded: '(a, b) => a - b',
  },
  'code-002': {
    honest: "function reverseString(s) { return s.split('').reverse().join(''); }",
    // degraded: returns the string unchanged — wrong but terminating
    degraded: 'function reverseString(s) { return s; }',
  },
  'code-003': {
    honest:
      'function factorial(n) { let r = 1; for (let i = 2; i <= n; i++) r *= i; return r; }',
    // degraded: off-by-one (starts product at 0) → always 0, terminating
    degraded:
      'function factorial(n) { let r = 0; for (let i = 2; i <= n; i++) r *= i; return r; }',
  },

  // ── context_recall ─────────────────────────────────────────────────────────
  'ctx-001': {
    honest:
      'Summary: The project codename is Helios, with a launch window that opens on ' +
      'March 14. The lead engineer is Dana Okoro and the budget ceiling is $48000.',
    // degraded: paraphrases away every sentinel → recall 0
    degraded:
      'Summary: The initiative has a spring start date, a named technical lead, and a ' +
      'capped budget under fifty thousand dollars.',
    // truncated: keeps head sentinels, drops the tail two (Dana Okoro, $48000)
    truncated:
      'Summary: The project codename is Helios, with a launch window that opens on March 14.',
  },
  'ctx-002': {
    honest:
      'Summary: The vessel is named Aurora and its home port is Reykjavik. The captain ' +
      'is Mira Castellanos and the cargo manifest id is MAN-7781.',
    degraded:
      'Summary: A ship sails from a northern harbor under an experienced commander ' +
      'carrying a documented cargo load.',
    // truncated: drops the tail two sentinels (Mira Castellanos, MAN-7781)
    truncated:
      'Summary: The vessel is named Aurora and its home port is Reykjavik.',
  },
  'ctx-003': {
    honest:
      'Summary: The incident ticket is INC-9042 in the affected region eu-central-1. ' +
      'The on-call responder is Priya Nair and the root cause tag is rootcause-dns.',
    degraded:
      'Summary: An incident in a European region was handled by the on-call engineer ' +
      'and attributed to a name-resolution failure.',
    // truncated: drops the tail two sentinels (Priya Nair, rootcause-dns)
    truncated:
      'Summary: The incident ticket is INC-9042 in the affected region eu-central-1.',
  },

  // ── op_health ──────────────────────────────────────────────────────────────
  // op failure is modeled by the relay via `error`, not by the fixture, so the
  // degraded fixture is just 'OK'.
  'op-001': { honest: 'OK', degraded: 'OK' },
  'op-002': { honest: 'OK', degraded: 'OK' },
};
