export const NETWORK = 'testnet';
export const PACKAGE_ID = '0x143841441ffb443e16b213b5e69af45827d6ef6d900fd6d8f32b2ad23345d3e3';
export const MODULE = 'route_seal';
export const WALRUS_AGGREGATOR = 'https://aggregator.walrus-testnet.walrus.space';

/** Defaults from the recorded demo run (DEPLOYED.md) so the viewer shows something immediately. */
export const DEFAULTS = {
  endpointId: '0x9c8b1921fb0984a105cd7eb662759300ce537eb589ae6012801962fb37760f5f',
  certId: '0x0bb7449707c68d53ff716396e4ed457a4e5a20354619e93fdb8c0dd2fd26918b',
  slaId: '0x5394a5dd74a72b05f53b11488b937adfb99ba3c88e19c2953a5daf27845eefbe',
  evidenceVerified: 'GE_qAakZ5F73NdSOetEO3F02oyhHIyA20KV9ySRXSvM',
  evidenceDegraded: 'Ws2NfH8CVEZSMpbjI2yxcEj9VRqk6l1zfpaCAQcbTII',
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
