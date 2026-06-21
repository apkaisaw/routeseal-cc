import type { Probe, RelayMode } from '@routeseal/shared';
import { PROBE_PACK } from '@routeseal/probes';
import { relay } from './relay.js';

/**
 * Tiny CLI: `node --import tsx src/cli.ts <probeId> <mode> <seed>`
 * Looks the probe up in PROBE_PACK and prints the RelayResponse as JSON.
 */
function main(): void {
  const [probeId, modeArg, seedArg] = process.argv.slice(2);

  if (probeId === undefined || modeArg === undefined || seedArg === undefined) {
    console.error('usage: cli <probeId> <mode:HONEST|MIXED|TRUNCATED> <seed:number>');
    process.exitCode = 1;
    return;
  }

  const probe: Probe | undefined = PROBE_PACK.probes.find((p) => p.id === probeId);
  if (probe === undefined) {
    console.error(
      `unknown probeId "${probeId}". known: ${PROBE_PACK.probes.map((p) => p.id).join(', ')}`,
    );
    process.exitCode = 1;
    return;
  }

  const mode = modeArg as RelayMode;
  const seed = Number(seedArg);
  if (!Number.isFinite(seed)) {
    console.error(`seed must be a number, got "${seedArg}"`);
    process.exitCode = 1;
    return;
  }

  console.log(JSON.stringify(relay({ probe, mode, seed }), null, 2));
}

main();
