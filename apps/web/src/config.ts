export const NETWORK = 'testnet';
export const PACKAGE_ID = '0x3f3f89f09eba31431b10791768f36ef8e6c951924499ef4511be818519fe6875';
export const MODULE = 'route_seal';
export const WALRUS_AGGREGATOR = 'https://aggregator.walrus-testnet.walrus.space';

/** Defaults from the recorded demo run (DEPLOYED.md) so the viewer shows something immediately. */
export const DEFAULTS = {
  endpointId: '0x403e4bd6126785535b200d183523b54a9fa677c562cdce2ce59065ce65eba31d',
  certId: '0xd8597aff733c68d44bd9c52a6fd1e6727cffe6b450fafba09f2f7cc60ac4009c',
  slaId: '0x35e842c828e9f82da12dfb88713f9d445cf9ce45e9452d7d0749bc0e7df01637',
  evidenceVerified: 'VfPR5ty_YNV5DeL7tnYQQBN4JyeuNIz2Kb3g4R3f_8A',
  evidenceDegraded: 'wUnoSb9ofIkXoTVEwpYhmuQgAu1Ek9aRhm_AyoM6lZs',
};

export const STATUS_NAME = ['VERIFIED', 'DEGRADED', 'INCONCLUSIVE', 'EXPIRED'] as const;

export function explorerObj(id: string): string {
  return `https://suiscan.xyz/testnet/object/${id}`;
}
export function explorerTx(d: string): string {
  return `https://suiscan.xyz/testnet/tx/${d}`;
}
export function walrusUrl(blobId: string): string {
  return `${WALRUS_AGGREGATOR}/v1/blobs/${blobId}`;
}
export function short(id: string): string {
  return id.length > 14 ? `${id.slice(0, 8)}…${id.slice(-4)}` : id;
}
