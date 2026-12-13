'use strict';

const assert = require('node:assert/strict');
const { after, before, test } = require('node:test');
const { presignGet } = require('./r2Storage');

const original = {
  account: process.env.R2_ACCOUNT_ID,
  access: process.env.R2_ACCESS_KEY_ID,
  secret: process.env.R2_SECRET_ACCESS_KEY,
  bucket: process.env.R2_BUCKET_NAME,
};

before(() => {
  process.env.R2_ACCOUNT_ID = 'test-account';
  process.env.R2_ACCESS_KEY_ID = 'test-access';
  process.env.R2_SECRET_ACCESS_KEY = 'test-secret-key-for-signature-test';
  process.env.R2_BUCKET_NAME = 'gesbx-media';
});

after(() => {
  if (original.account === undefined) delete process.env.R2_ACCOUNT_ID;
  else process.env.R2_ACCOUNT_ID = original.account;
  if (original.access === undefined) delete process.env.R2_ACCESS_KEY_ID;
  else process.env.R2_ACCESS_KEY_ID = original.access;
  if (original.secret === undefined) delete process.env.R2_SECRET_ACCESS_KEY;
  else process.env.R2_SECRET_ACCESS_KEY = original.secret;
  if (original.bucket === undefined) delete process.env.R2_BUCKET_NAME;
  else process.env.R2_BUCKET_NAME = original.bucket;
});

test('R2 GET URL is signed and supports a 1-hour media window', () => {
  const url = new URL(presignGet('posts/123/abc/video.mp4'));
  assert.equal(url.hostname, 'test-account.r2.cloudflarestorage.com');
  assert.equal(url.searchParams.get('X-Amz-Algorithm'), 'AWS4-HMAC-SHA256');
  assert.equal(url.searchParams.get('X-Amz-Expires'), '3600');
  assert.equal(url.searchParams.get('X-Amz-SignedHeaders'), 'host');
  assert.match(url.searchParams.get('X-Amz-Signature') || '', /^[a-f0-9]{64}$/);
});

test('R2 HEAD URL is signed for HEAD and differs from GET', () => {
  const getUrl = new URL(presignGet('posts/123/abc/video.mp4', 3600, 'GET'));
  const headUrl = new URL(presignGet('posts/123/abc/video.mp4', 3600, 'HEAD'));
  assert.notEqual(getUrl.searchParams.get('X-Amz-Signature'), headUrl.searchParams.get('X-Amz-Signature'));
});
