import type { StatusName } from '@routeseal/shared';

const COLORS: Record<StatusName, string> = {
  VERIFIED: '#2ea043',
  DEGRADED: '#da3633',
  INCONCLUSIVE: '#8b8b8b',
  EXPIRED: '#c9a227',
};

/** Shields.io-style flat badge, self-contained (no fonts/external refs) so it can be
 *  embedded as a data: URI with no server to keep rendering it. */
export function badgeSvg(status: StatusName, asOf: string): string {
  const color = COLORS[status];
  const left = 'RouteSeal';
  const right = `${status} · ${asOf}`;
  const leftW = 9 * left.length + 20;
  const rightW = 7 * right.length + 20;
  const w = leftW + rightW;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="20" role="img" aria-label="${left}: ${right}">
  <linearGradient id="s" x2="0" y2="100%">
    <stop offset="0" stop-color="#bbb" stop-opacity=".1"/>
    <stop offset="1" stop-opacity=".1"/>
  </linearGradient>
  <clipPath id="r"><rect width="${w}" height="20" rx="3" fill="#fff"/></clipPath>
  <g clip-path="url(#r)">
    <rect width="${leftW}" height="20" fill="#555"/>
    <rect x="${leftW}" width="${rightW}" height="20" fill="${color}"/>
    <rect width="${w}" height="20" fill="url(#s)"/>
  </g>
  <g fill="#fff" text-anchor="middle" font-family="Verdana,Geneva,DejaVu Sans,sans-serif" font-size="11">
    <text x="${leftW / 2}" y="14">${left}</text>
    <text x="${leftW + rightW / 2}" y="14">${right}</text>
  </g>
</svg>`;
}

export function badgeDataUri(status: StatusName, asOf: string): string {
  const svg = badgeSvg(status, asOf);
  const b64 = typeof btoa === 'function' ? btoa(svg) : Buffer.from(svg).toString('base64');
  return `data:image/svg+xml;base64,${b64}`;
}
