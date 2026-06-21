import { STATUS_NAME } from './config';

export function StatusBadge({ status }: { status: number | string }) {
  const name = typeof status === 'number' ? STATUS_NAME[status] ?? `?${status}` : status;
  const cls =
    name === 'VERIFIED' ? 'badge ok' : name === 'DEGRADED' ? 'badge bad' : name === 'EXPIRED' ? 'badge warn' : 'badge muted';
  return <span className={cls}>{name}</span>;
}

export function Gate({ name, passed }: { name: string; passed: boolean }) {
  return <span className={passed ? 'gate ok' : 'gate bad'}>{passed ? '✓' : '✗'} {name}</span>;
}

export function suiAmount(mist: string | number): string {
  return (Number(mist) / 1e9).toFixed(3) + ' SUI';
}
