import assert from 'node:assert/strict';
import test from 'node:test';
import { pickDownloadProfile, pickInfoParallel, ramClassGb } from '../src/profile.js';

const GIB = 2 ** 30;

test('lookup concurrency: 1 under 4 GB, 2 under 8 GB, 3 from 8 GB up', () => {
  assert.equal(pickInfoParallel(2 * GIB), 1);
  assert.equal(pickInfoParallel(3.4 * GIB), 1);
  assert.equal(pickInfoParallel(4 * GIB), 2);
  assert.equal(pickInfoParallel(6 * GIB), 2);
  assert.equal(pickInfoParallel(7.4 * GIB), 2);
  assert.equal(pickInfoParallel(8 * GIB), 3);
  assert.equal(pickInfoParallel(16 * GIB), 3);
  assert.equal(pickInfoParallel(64 * GIB), 3);
});

test('a PC sold as 8 GB (reports ~7.7 GiB) or 4 GB (~3.8 GiB) is treated by its label', () => {
  assert.equal(ramClassGb(7.7 * GIB), 8);
  assert.equal(pickInfoParallel(7.7 * GIB), 3);
  assert.equal(pickInfoParallel(3.8 * GIB), 2);
});

test('downloads: strong PCs keep 3 x 8, weak PCs (RAM < 8 GB or < 4 CPU threads) get 2 x 4', () => {
  assert.deepEqual(pickDownloadProfile(16 * GIB, 8), { maxConcurrent: 3, fragments: 8, weak: false });
  assert.deepEqual(pickDownloadProfile(8 * GIB, 4), { maxConcurrent: 3, fragments: 8, weak: false });
  assert.deepEqual(pickDownloadProfile(4 * GIB, 8), { maxConcurrent: 2, fragments: 4, weak: true });
  assert.deepEqual(pickDownloadProfile(16 * GIB, 2), { maxConcurrent: 2, fragments: 4, weak: true });
  assert.deepEqual(pickDownloadProfile(2 * GIB, 1), { maxConcurrent: 2, fragments: 4, weak: true });
});
