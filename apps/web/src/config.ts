export const NETWORK = 'testnet';
export const PACKAGE_ID = '0xccad394217b79f5f8fc647127cc060a585dffb6758f88518b9134ee847acd351';
export const MODULE = 'route_seal';
export const WALRUS_AGGREGATOR = 'https://aggregator.walrus-testnet.walrus.space';

/** Defaults from the recorded demo run (DEPLOYED.md) so the viewer shows something immediately. */
export const DEFAULTS = {
  endpointId: '0xdf9cd92f1ca5c4ca5f3bae11ff4392cc8b84bc1b9b25ef16a0eafe71d65e3797',
  certId: '0x8dca1af2d09e76759170a8f8284c8fdf5617f1e86a787a89f800430409815508',
  slaId: '0xf5a58172dfdd084232dfd6149001f7d7a558ea865ae7a915b779fed16c40f23d',
  evidenceVerified: 'DcEuULd7rXNAFenyJAjgR9KiWYlQftrKDwg_o5b6BPI',
  evidenceDegraded: 'CyhqammrmDAq6e3lwt4tq0-a6Zo65jkrFJx8QwH8ZdU',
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
