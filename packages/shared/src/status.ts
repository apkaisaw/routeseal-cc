/// Certificate status — mirrored on-chain as u8 in `route_seal::route_seal`.
export const STATUS = {
  VERIFIED: 0,
  DEGRADED: 1,
  INCONCLUSIVE: 2,
  EXPIRED: 3,
} as const;

export type StatusName = keyof typeof STATUS;
export type StatusCode = (typeof STATUS)[StatusName];

/// Audit evaluation can only produce these three; EXPIRED is a chain/time concept.
export type AuditStatus = 'VERIFIED' | 'DEGRADED' | 'INCONCLUSIVE';

export function statusCode(name: StatusName): number {
  return STATUS[name];
}

export function statusName(code: number): StatusName {
  const found = (Object.keys(STATUS) as StatusName[]).find((k) => STATUS[k] === code);
  if (!found) throw new Error(`unknown status code: ${code}`);
  return found;
}
