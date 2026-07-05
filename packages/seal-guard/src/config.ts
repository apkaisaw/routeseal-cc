/** Mysten-run Seal key servers on Sui testnet (open, no allowlist needed). */
export const TESTNET_KEY_SERVERS = [
  '0x73d05d62c18d9374e3ea529e8e0ed6161da1a141a94d3f76ae3fe4e99356db75',
  '0xf5d14a81a982144ae441cd7d64b09027f116a468bd36e7eca494f750591623c8',
] as const;

/** 2-of-2: both testnet servers must agree to reconstruct the key. */
export const TESTNET_THRESHOLD = 2;
