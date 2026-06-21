/**
 * OPTIONAL smoke test for the live Walrus testnet — NOT part of the test suite
 * (filename does not match *.test.ts). Run manually:
 *
 *   node --import tsx packages/evidence/src/smoke-walrus.ts
 *
 * It uploads a tiny blob via the publisher and reads it back from the aggregator.
 * Requires network access; do not invoke from automated tests.
 */
import { WalrusHttpClient } from './walrus.js';

async function main(): Promise<void> {
  const client = new WalrusHttpClient();
  const payload = new TextEncoder().encode(
    `routeseal-smoke ${new Date().toISOString()}`,
  );

  console.log('uploading', payload.byteLength, 'bytes to Walrus publisher...');
  const { blobId } = await client.putBlob(payload, 1);
  console.log('stored blobId =', blobId);

  console.log('fetching back from aggregator...');
  const got = await client.getBlob(blobId);
  const ok =
    got.byteLength === payload.byteLength &&
    got.every((b, i) => b === payload[i]);
  console.log('round-trip', ok ? 'OK' : 'MISMATCH', `(${got.byteLength} bytes)`);
  if (!ok) process.exitCode = 1;
}

main().catch((err) => {
  console.error('smoke failed:', err);
  process.exitCode = 1;
});
