// Runs against the built bundle: `npm run build && node --test test/`.
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { postJson, normalizeBatchDsn, resolveApiKey } from '../dist/index.mjs';

const realFetch = globalThis.fetch;
let calls;

beforeEach(() => {
    calls = [];
});

afterEach(() => {
    globalThis.fetch = realFetch;
    delete globalThis.navigator;
});

function stubFetch(status = 202) {
    globalThis.fetch = (url, init) => {
        calls.push({ url, init });
        return Promise.resolve({ status });
    };
}

const tick = () => new Promise((r) => setTimeout(r, 0));

test('normalizeBatchDsn maps /ingest to /ingest/batch and leaves /batch alone', () => {
    assert.equal(normalizeBatchDsn('https://x.test/api/ingest'), 'https://x.test/api/ingest/batch');
    assert.equal(normalizeBatchDsn('https://x.test/api/ingest/batch'), 'https://x.test/api/ingest/batch');
});

test('resolveApiKey prefers apiKey over key', () => {
    assert.equal(resolveApiKey({ apiKey: 'a', key: 'b' }), 'a');
    assert.equal(resolveApiKey({ key: 'b' }), 'b');
    assert.equal(resolveApiKey({}), '');
});

test('fetch is used with the key in headers, not the URL', async () => {
    stubFetch();
    postJson('https://x.test/api/ingest', 'pk_123', '{"a":1}');
    assert.equal(calls.length, 1);
    const { url, init } = calls[0];
    assert.equal(url, 'https://x.test/api/ingest');
    assert.equal(init.method, 'POST');
    assert.equal(init.headers.Authorization, 'Bearer pk_123');
    assert.equal(init.headers['X-FaultScope-Key'], 'pk_123');
    assert.equal(init.headers['Content-Type'], 'application/json');
    assert.equal(init.keepalive, true);
});

test('keepalive is disabled for bodies near the 64 KB browser cap', () => {
    stubFetch();
    postJson('https://x.test/api/ingest', 'k', 'x'.repeat(60_000));
    assert.equal(calls[0].init.keepalive, false);
});

test('5xx responses and network errors call onFailure; 4xx does not', async () => {
    let failures = 0;
    const onFailure = () => failures++;

    stubFetch(503);
    postJson('u', 'k', '{}', onFailure);
    await tick();
    assert.equal(failures, 1);

    stubFetch(401);
    postJson('u', 'k', '{}', onFailure);
    await tick();
    assert.equal(failures, 1);

    globalThis.fetch = () => Promise.reject(new Error('offline'));
    postJson('u', 'k', '{}', onFailure);
    await tick();
    assert.equal(failures, 2);
});

test('without fetch, sendBeacon carries the key in ?_key= as text/plain', async () => {
    globalThis.fetch = undefined;
    const beacons = [];
    globalThis.navigator = { sendBeacon: (url, blob) => (beacons.push({ url, blob }), true) };

    postJson('https://x.test/api/ingest?env=prod', 'pk /&=', '{"a":1}');

    assert.equal(beacons.length, 1);
    assert.equal(beacons[0].url, 'https://x.test/api/ingest?env=prod&_key=pk%20%2F%26%3D');
    assert.equal(beacons[0].blob.type, 'text/plain;charset=utf-8');
    assert.equal(await beacons[0].blob.text(), '{"a":1}');
});

test('a rejected beacon calls onFailure', () => {
    globalThis.fetch = undefined;
    globalThis.navigator = { sendBeacon: () => false };
    let failed = false;
    postJson('https://x.test/api/ingest', 'k', '{}', () => (failed = true));
    assert.equal(failed, true);
});

test('with neither fetch nor beacon, onFailure is called', () => {
    globalThis.fetch = undefined;
    let failed = false;
    postJson('https://x.test/api/ingest', 'k', '{}', () => (failed = true));
    assert.equal(failed, true);
});
