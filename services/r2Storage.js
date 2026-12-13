const crypto = require('node:crypto');

function config() {
  const accountId = String(process.env.R2_ACCOUNT_ID || '').trim();
  const accessKeyId = String(process.env.R2_ACCESS_KEY_ID || '').trim();
  const secretAccessKey = String(process.env.R2_SECRET_ACCESS_KEY || '').trim();
  const bucket = String(process.env.R2_BUCKET_NAME || '').trim();
  if (!accountId || !accessKeyId || !secretAccessKey || !bucket) {
    const error = new Error('R2_CONFIGURATION_MISSING');
    error.code = 'R2_CONFIGURATION_MISSING';
    throw error;
  }
  return { accountId, accessKeyId, secretAccessKey, bucket };
}

function hmac(key, value, encoding) {
  return crypto.createHmac('sha256', key).update(value, 'utf8').digest(encoding);
}

function encodePath(value) {
  return String(value).split('/').map((part) => encodeURIComponent(part).replace(/[!'()*]/g,
    (char) => '%' + char.charCodeAt(0).toString(16).toUpperCase())).join('/');
}

function signedHeaders(method, key, extraHeaders = {}) {
  const cfg = config();
  const host = `${cfg.accountId}.r2.cloudflarestorage.com`;
  const url = `https://${host}/${encodeURIComponent(cfg.bucket)}/${encodePath(key)}`;
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const date = amzDate.slice(0, 8);
  const payloadHash = 'UNSIGNED-PAYLOAD';
  const headers = {
    host,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
    ...extraHeaders,
  };
  const names = Object.keys(headers).map((name) => name.toLowerCase()).sort();
  const canonicalHeaders = names.map((name) => `${name}:${String(headers[name]).trim().replace(/\s+/g, ' ')}\n`).join('');
  const signedNames = names.join(';');
  const canonicalRequest = [method, new URL(url).pathname, '', canonicalHeaders, signedNames, payloadHash].join('\n');
  const scope = `${date}/auto/s3/aws4_request`;
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, scope,
    crypto.createHash('sha256').update(canonicalRequest).digest('hex')].join('\n');
  const kDate = hmac('AWS4' + cfg.secretAccessKey, date);
  const kRegion = hmac(kDate, 'auto');
  const kService = hmac(kRegion, 's3');
  const kSigning = hmac(kService, 'aws4_request');
  const signature = hmac(kSigning, stringToSign, 'hex');
  headers.Authorization = `AWS4-HMAC-SHA256 Credential=${cfg.accessKeyId}/${scope}, SignedHeaders=${signedNames}, Signature=${signature}`;
  return { url, headers };
}

async function r2Request(method, key, extraHeaders = {}, body, duplex = false) {
  const signed = signedHeaders(method, key, extraHeaders);
  const response = await fetch(signed.url, {
    method,
    headers: signed.headers,
    ...(body ? { body, ...(duplex ? { duplex: 'half' } : {}) } : {}),
    cache: 'no-store',
  });
  return response;
}


function presignPut(key, contentType, expiresSeconds = 900) {
  const cfg = config();
  const host = `${cfg.accountId}.r2.cloudflarestorage.com`;
  const path = `/${encodeURIComponent(cfg.bucket)}/${encodePath(key)}`;
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const date = amzDate.slice(0, 8);
  const scope = `${date}/auto/s3/aws4_request`;
  const credential = `${cfg.accessKeyId}/${scope}`;
  const params = new URLSearchParams({
    'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
    'X-Amz-Credential': credential,
    'X-Amz-Date': amzDate,
    'X-Amz-Expires': String(expiresSeconds),
    'X-Amz-SignedHeaders': 'content-type;host',
  });
  const canonicalQuery = Array.from(params.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, value]) => `${encodeURIComponent(name)}=${encodeURIComponent(value)}`)
    .join('&');
  const canonicalHeaders = `content-type:${String(contentType).trim()}\nhost:${host}\n`;
  const canonicalRequest = ['PUT', path, canonicalQuery, canonicalHeaders, 'content-type;host', 'UNSIGNED-PAYLOAD'].join('\n');
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, scope,
    crypto.createHash('sha256').update(canonicalRequest).digest('hex')].join('\n');
  const kDate = hmac('AWS4' + cfg.secretAccessKey, date);
  const kRegion = hmac(kDate, 'auto');
  const kService = hmac(kRegion, 's3');
  const kSigning = hmac(kService, 'aws4_request');
  const signature = hmac(kSigning, stringToSign, 'hex');
  return `https://${host}${path}?${canonicalQuery}&X-Amz-Signature=${signature}`;
}

function presignGet(key, expiresSeconds = 3600, method = 'GET') {
  const cfg = config();
  const host = cfg.accountId + '.r2.cloudflarestorage.com';
  const path = '/' + encodeURIComponent(cfg.bucket) + '/' + encodePath(key);
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const date = amzDate.slice(0, 8);
  const scope = date + '/auto/s3/aws4_request';
  const credential = cfg.accessKeyId + '/' + scope;
  const params = new URLSearchParams({
    'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
    'X-Amz-Credential': credential,
    'X-Amz-Date': amzDate,
    'X-Amz-Expires': String(expiresSeconds),
    'X-Amz-SignedHeaders': 'host',
  });
  const canonicalQuery = Array.from(params.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, value]) => encodeURIComponent(name) + '=' + encodeURIComponent(value))
    .join('&');
  const canonicalHeaders = 'host:' + host + '\n';
  const requestMethod = method === 'HEAD' ? 'HEAD' : 'GET';
  const canonicalRequest = [requestMethod, path, canonicalQuery, canonicalHeaders, 'host', 'UNSIGNED-PAYLOAD'].join('\n');
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, scope,
    crypto.createHash('sha256').update(canonicalRequest).digest('hex')].join('\n');
  const kDate = hmac('AWS4' + cfg.secretAccessKey, date);
  const kRegion = hmac(kDate, 'auto');
  const kService = hmac(kRegion, 's3');
  const kSigning = hmac(kService, 'aws4_request');
  const signature = hmac(kSigning, stringToSign, 'hex');
  return 'https://' + host + path + '?' + canonicalQuery + '&X-Amz-Signature=' + signature;
}
module.exports = { config, r2Request, presignPut, presignGet };
