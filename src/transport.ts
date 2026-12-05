import { InitOptions, resolveApiKey } from './options';

const FLUSH_INTERVAL = 2000;
const MAX_BUFFER_SIZE = 50;
const RETRY_STORAGE_KEY = '__sw_retry_queue__';
const MAX_RETRY_QUEUE = 20;

type EventPayload = Record<string, unknown>;

let buffer: EventPayload[] = [];
let timer: ReturnType<typeof setInterval> | null = null;
let activeOptions: InitOptions | null = null;

export { resolveApiKey };

export function normalizeBatchDsn(dsn: string): string {
    if (dsn.endsWith('/batch')) {
        return dsn;
    }
    return dsn.replace(/\/ingest$/, '/ingest/batch');
}

function authHeaders(apiKey: string): Record<string, string> {
    return {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
        'X-FaultScope-Key': apiKey,
    };
}

// Browsers cap keepalive fetch bodies (and beacons) at 64 KB in total.
const KEEPALIVE_BODY_LIMIT = 60_000;

/**
 * POST a JSON body to a FaultScope ingest endpoint.
 *
 * fetch() is preferred because it can send the API key in headers. Only when
 * fetch is unavailable do we fall back to navigator.sendBeacon(), which cannot
 * set headers: the key then goes in ?_key= (accepted for ingest-only keys) and
 * the body is sent as text/plain, the only JSON-capable CORS-safelisted type.
 */
export function postJson(url: string, apiKey: string, body: string, onFailure?: () => void): void {
    if (typeof fetch !== 'undefined') {
        fetch(url, {
            method: 'POST',
            headers: authHeaders(apiKey),
            body,
            keepalive: body.length < KEEPALIVE_BODY_LIMIT,
        })
            .then((res) => {
                if (res.status >= 500) {
                    onFailure?.();
                }
            })
            .catch(() => onFailure?.());
        return;
    }

    if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
        const separator = url.includes('?') ? '&' : '?';
        const beaconUrl = `${url}${separator}_key=${encodeURIComponent(apiKey)}`;
        const blob = new Blob([body], { type: 'text/plain;charset=UTF-8' });
        if (!navigator.sendBeacon(beaconUrl, blob)) {
            onFailure?.();
        }
        return;
    }

    onFailure?.();
}

function flushBatch(options: InitOptions, events: EventPayload[]): void {
    if (events.length === 0) {
        return;
    }

    postJson(
        normalizeBatchDsn(options.dsn),
        resolveApiKey(options),
        JSON.stringify({ events }),
        () => persistToRetryQueue(events),
    );
}

function persistToRetryQueue(events: EventPayload[]): void {
    if (typeof localStorage === 'undefined') {
        return;
    }
    try {
        const stored = JSON.parse(localStorage.getItem(RETRY_STORAGE_KEY) || '[]') as EventPayload[];
        const merged = stored.concat(events).slice(-MAX_RETRY_QUEUE);
        localStorage.setItem(RETRY_STORAGE_KEY, JSON.stringify(merged));
    } catch (_) {
        // ignore storage failures
    }
}

export function drainRetryQueue(options: InitOptions): void {
    if (typeof localStorage === 'undefined') {
        return;
    }
    try {
        const stored = JSON.parse(localStorage.getItem(RETRY_STORAGE_KEY) || '[]') as EventPayload[];
        if (stored.length > 0) {
            localStorage.removeItem(RETRY_STORAGE_KEY);
            flushBatch(options, stored);
        }
    } catch (_) {
        // ignore
    }
}

export function queuePayload(options: InitOptions, payload: EventPayload): void {
    activeOptions = options;
    buffer.push(payload);

    if (buffer.length >= MAX_BUFFER_SIZE) {
        flushBuffer();
    }

    if (!timer && typeof setInterval !== 'undefined') {
        timer = setInterval(() => flushBuffer(), FLUSH_INTERVAL);
    }
}

export function flushBuffer(): void {
    if (!activeOptions || buffer.length === 0) {
        return;
    }
    const batch = buffer.splice(0, buffer.length);
    flushBatch(activeOptions, batch);
}

export function sendPayload(options: InitOptions, payload: EventPayload): void {
    queuePayload(options, payload);
}

export function shutdownTransport(): void {
    flushBuffer();
    if (timer) {
        clearInterval(timer);
        timer = null;
    }
    buffer = [];
    activeOptions = null;
}
