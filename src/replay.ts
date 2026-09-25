import { record } from 'rrweb';
import { InitOptions, resolveApiKey } from './options';

export type ReplayOptions = InitOptions;

let stopRecording: (() => void) | undefined;
let sessionId: string | null = null;
let segmentBuffer: unknown[] = [];
let flushTimer: ReturnType<typeof setInterval> | null = null;

function ensureSessionId(): string {
    if (!sessionId) {
        sessionId = 'replay_' + Math.random().toString(36).slice(2, 14);
    }
    return sessionId;
}

function replayIngestUrl(dsn: string): string {
    return dsn.replace(/\/api\/ingest.*$/, '/api/ingest/replay');
}

function shouldRecord(sampleRate: number): boolean {
    return Math.random() < sampleRate;
}

function flushSegments(options: ReplayOptions) {
    if (segmentBuffer.length === 0) return;

    const segments = segmentBuffer.splice(0, segmentBuffer.length);
    const apiKey = resolveApiKey(options);
    const url = replayIngestUrl(options.dsn);
    const body = JSON.stringify({
        session_id: ensureSessionId(),
        start_url: typeof window !== 'undefined' ? window.location.href : null,
        segments,
    });

    try {
        navigator.sendBeacon?.(url, body) || fetch(url, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${apiKey}`,
                'X-FaultScope-Key': apiKey,
            },
            body,
            keepalive: true,
        });
    } catch (_) {}
}

export function startReplay(options: ReplayOptions, sampleRate = 0.1): void {
    if (typeof window === 'undefined' || stopRecording) return;
    if (!shouldRecord(sampleRate)) return;

    stopRecording = record({
        emit(event) {
            segmentBuffer.push(event);
            if (segmentBuffer.length >= 50) {
                flushSegments(options);
            }
        },
        maskAllInputs: true,
        maskTextSelector: '[data-FaultScope-mask], input, textarea',
        blockSelector: '[data-FaultScope-block]',
    });

    flushTimer = setInterval(() => flushSegments(options), 10000);

    window.addEventListener('pagehide', () => flushSegments(options));
    window.addEventListener('beforeunload', () => flushSegments(options));
}

export function stopReplay(options: ReplayOptions): void {
    if (flushTimer) {
        clearInterval(flushTimer);
        flushTimer = null;
    }
    if (stopRecording) {
        stopRecording();
        stopRecording = undefined;
    }
    flushSegments(options);
}
