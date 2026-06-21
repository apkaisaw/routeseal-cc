import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sha256Hex } from '@routeseal/shared';
import { parseWalrusPutResponse, MemoryWalrusStore } from './walrus.js';

test('parseWalrusPutResponse returns id for newlyCreated fixture', () => {
  const fixture = {
    newlyCreated: {
      blobObject: {
        id: '0xobject',
        blobId: 'NEWLY_CREATED_BLOB_ID',
        size: 123,
      },
    },
  };
  assert.equal(parseWalrusPutResponse(fixture), 'NEWLY_CREATED_BLOB_ID');
});

test('parseWalrusPutResponse returns id for alreadyCertified fixture', () => {
  const fixture = {
    alreadyCertified: {
      blobId: 'ALREADY_CERTIFIED_BLOB_ID',
      endEpoch: 42,
    },
  };
  assert.equal(parseWalrusPutResponse(fixture), 'ALREADY_CERTIFIED_BLOB_ID');
});

test('parseWalrusPutResponse throws on a bad shape', () => {
  assert.throws(() => parseWalrusPutResponse({ somethingElse: true }));
  assert.throws(() => parseWalrusPutResponse(null));
  assert.throws(() => parseWalrusPutResponse('not-an-object'));
  assert.throws(() => parseWalrusPutResponse({ newlyCreated: {} }));
  assert.throws(() => parseWalrusPutResponse({ newlyCreated: { blobObject: {} } }));
  assert.throws(() => parseWalrusPutResponse({ alreadyCertified: { blobId: '' } }));
});

test('MemoryWalrusStore round-trips bytes', async () => {
  const store = new MemoryWalrusStore();
  const data = new TextEncoder().encode('hello walrus');
  const { blobId } = await store.putBlob(data, 1);
  const got = await store.getBlob(blobId);
  assert.deepEqual(got, data);
});

test('MemoryWalrusStore yields identical blobId for identical content', async () => {
  const store = new MemoryWalrusStore();
  const a = new Uint8Array([9, 8, 7]);
  const b = new Uint8Array([9, 8, 7]);
  const r1 = await store.putBlob(a, 1);
  const r2 = await store.putBlob(b, 5);
  assert.equal(r1.blobId, r2.blobId);
  assert.equal(r1.blobId, `mem-${sha256Hex(a)}`);
});

test('MemoryWalrusStore getBlob throws when missing', async () => {
  const store = new MemoryWalrusStore();
  await assert.rejects(() => store.getBlob('mem-does-not-exist'));
});

test('MemoryWalrusStore is isolated from caller mutation', async () => {
  const store = new MemoryWalrusStore();
  const data = new Uint8Array([1, 2, 3]);
  const { blobId } = await store.putBlob(data, 1);
  data[0] = 99; // mutate caller buffer after storing
  const got = await store.getBlob(blobId);
  assert.deepEqual(got, new Uint8Array([1, 2, 3]));
  // mutating the returned copy must not corrupt the store
  got[0] = 42;
  const again = await store.getBlob(blobId);
  assert.deepEqual(again, new Uint8Array([1, 2, 3]));
});
