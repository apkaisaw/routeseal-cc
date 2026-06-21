import type { WalrusStore } from '@routeseal/shared';
import { sha256Hex } from '@routeseal/shared';

const DEFAULT_PUBLISHER = 'https://publisher.walrus-testnet.walrus.space';
const DEFAULT_AGGREGATOR = 'https://aggregator.walrus-testnet.walrus.space';
const DEFAULT_EPOCHS = 1;

export interface WalrusHttpClientOptions {
  publisher?: string;
  aggregator?: string;
  epochs?: number;
}

/**
 * Parse the Walrus publisher PUT response and extract the blobId. Walrus returns
 * either { newlyCreated: { blobObject: { blobId } } } when the blob is freshly
 * stored, or { alreadyCertified: { blobId } } when it was already on chain.
 * Throws if neither shape is present.
 */
export function parseWalrusPutResponse(json: unknown): string {
  if (json && typeof json === 'object') {
    const obj = json as Record<string, unknown>;

    const newlyCreated = obj.newlyCreated;
    if (newlyCreated && typeof newlyCreated === 'object') {
      const blobObject = (newlyCreated as Record<string, unknown>).blobObject;
      if (blobObject && typeof blobObject === 'object') {
        const blobId = (blobObject as Record<string, unknown>).blobId;
        if (typeof blobId === 'string' && blobId.length > 0) return blobId;
      }
    }

    const alreadyCertified = obj.alreadyCertified;
    if (alreadyCertified && typeof alreadyCertified === 'object') {
      const blobId = (alreadyCertified as Record<string, unknown>).blobId;
      if (typeof blobId === 'string' && blobId.length > 0) return blobId;
    }
  }
  throw new Error(`unrecognized Walrus PUT response shape: ${JSON.stringify(json)}`);
}

/**
 * HTTP client for the Walrus publisher/aggregator REST API.
 * Uses global fetch (Node 25). Network only — never invoked from tests.
 */
export class WalrusHttpClient implements WalrusStore {
  private readonly publisher: string;
  private readonly aggregator: string;
  private readonly epochs: number;

  constructor(opts: WalrusHttpClientOptions = {}) {
    this.publisher = stripTrailingSlash(opts.publisher ?? DEFAULT_PUBLISHER);
    this.aggregator = stripTrailingSlash(opts.aggregator ?? DEFAULT_AGGREGATOR);
    this.epochs = opts.epochs ?? DEFAULT_EPOCHS;
  }

  async putBlob(data: Uint8Array, epochs?: number): Promise<{ blobId: string }> {
    const n = epochs ?? this.epochs;
    const url = `${this.publisher}/v1/blobs?epochs=${encodeURIComponent(String(n))}`;
    const res = await fetch(url, {
      method: 'PUT',
      body: toBodyInit(data),
    });
    if (!res.ok) {
      throw new Error(`Walrus PUT failed: ${res.status} ${res.statusText}`);
    }
    const json: unknown = await res.json();
    const blobId = parseWalrusPutResponse(json);
    return { blobId };
  }

  async getBlob(blobId: string): Promise<Uint8Array> {
    const url = `${this.aggregator}/v1/blobs/${encodeURIComponent(blobId)}`;
    const res = await fetch(url);
    if (!res.ok) {
      throw new Error(`Walrus GET failed: ${res.status} ${res.statusText}`);
    }
    const buf = await res.arrayBuffer();
    return new Uint8Array(buf);
  }
}

/**
 * Content-addressed OFFLINE WalrusStore. blobId = 'mem-' + sha256Hex(data).
 * Identical content yields an identical blobId (deterministic). Useful for
 * tests and an offline demo fallback.
 */
export class MemoryWalrusStore implements WalrusStore {
  private readonly store = new Map<string, Uint8Array>();

  async putBlob(data: Uint8Array, _epochs?: number): Promise<{ blobId: string }> {
    void _epochs;
    const blobId = `mem-${sha256Hex(data)}`;
    // Store a copy so later mutation of the caller's buffer cannot corrupt it.
    this.store.set(blobId, data.slice());
    return { blobId };
  }

  async getBlob(blobId: string): Promise<Uint8Array> {
    const found = this.store.get(blobId);
    if (!found) throw new Error(`blob not found: ${blobId}`);
    return found.slice();
  }
}

function stripTrailingSlash(url: string): string {
  return url.endsWith('/') ? url.slice(0, -1) : url;
}

/**
 * Produce a fetch BodyInit from raw bytes. We copy into a fresh ArrayBuffer to
 * avoid SharedArrayBuffer-backed views which BodyInit does not accept.
 */
function toBodyInit(data: Uint8Array): ArrayBuffer {
  const out = new ArrayBuffer(data.byteLength);
  new Uint8Array(out).set(data);
  return out;
}
