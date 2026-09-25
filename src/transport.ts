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

function flushBatch(options: InitOptions, events: EventPayload[]): void {
    if (events.length === 0) {
        return;
    }

    const apiKey = resolveApiKey(options);
    const dsn = normalizeBatchDsn(options.dsn);
    const body = JSON.stringify({ events });

    if (typeof navigator !== 'undefined' && navigator.sendBeacon) {
        const blob = new Blob([body], { type: 'application/json' });
        const beaconUrl = `${dsn}?_key=${encodeURIComponent(apiKey)}`;
        if (navigator.sendBeacon(beaconUrl, blob)) {
            return;
        }
    }

    if (typeof fetch !== 'undefined') {
        fetch(dsn, {
            method: 'POST',
            headers: authHeaders(apiKey),
            body,
            keepalive: true,
        }).catch(() => {
            persistToRetryQueue(events);
        });
    }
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
