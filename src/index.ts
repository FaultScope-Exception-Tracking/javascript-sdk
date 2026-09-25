import { detectContext } from './context';
import { setupBreadcrumbs, breadcrumbs } from './breadcrumbs';
import { drainRetryQueue, flushBuffer, resolveApiKey, sendPayload, shutdownTransport } from './transport';
import { parseStackFrames } from './stack';
import { startReplay, stopReplay } from './replay';
import { InitOptions } from './options';

export * from './options';
export * from './context';
export * from './breadcrumbs';
export * from './transport';
export * from './stack';
export * from './replay';

let globalOptions: InitOptions | null = null;
let traceId: string | null = null;

function ensureTraceId(): string {
    if (!traceId) {
        traceId = 'trace_' + Math.random().toString(36).slice(2, 12);
    }
    return traceId;
}

function instrumentFetch() {
    if (typeof window === 'undefined' || !(window as any).fetch) return;
    const original = window.fetch.bind(window);
    window.fetch = async (...args: Parameters<typeof fetch>) => {
        const started = performance.now();
        const url = typeof args[0] === 'string' ? args[0] : (args[0] as Request).url;
        try {
            const response = await original(...args);
            postSpan(`${args[1]?.method || 'GET'} ${url}`, performance.now() - started, response.ok ? 'ok' : 'error');
            return response;
        } catch (e) {
            postSpan(`${args[1]?.method || 'GET'} ${url}`, performance.now() - started, 'error');
            throw e;
        }
    };
}

function instrumentXHR() {
    if (typeof window === 'undefined' || !(window as any).XMLHttpRequest) return;

    const XHR = window.XMLHttpRequest;
    const originalOpen = XHR.prototype.open;
    const originalSend = XHR.prototype.send;

    XHR.prototype.open = function (method: string, url: string | URL, ...rest: unknown[]) {
        (this as any).__fs_method = method;
        (this as any).__fs_url = String(url);
        (this as any).__fs_started = 0;
        return originalOpen.apply(this, [method, url, ...rest] as Parameters<typeof originalOpen>);
    };

    XHR.prototype.send = function (...args: Parameters<typeof originalSend>) {
        (this as any).__fs_started = performance.now();

        const finalize = (status: string) => {
            const started = (this as any).__fs_started as number;
            if (!started) return;
            const method = (this as any).__fs_method || 'GET';
            const url = (this as any).__fs_url || 'unknown';
            postSpan(`${method} ${url}`, performance.now() - started, status);
        };

        this.addEventListener('loadend', () => {
            finalize(this.status >= 400 ? 'error' : 'ok');
        });

        this.addEventListener('error', () => finalize('error'));
        this.addEventListener('abort', () => finalize('error'));

        return originalSend.apply(this, args);
    };
}

function postSpan(operation: string, durationMs: number, status: string) {
    if (!globalOptions?.enableTracing) return;
    const apiKey = resolveApiKey(globalOptions);
    const spansUrl = globalOptions.dsn.replace(/\/api\/ingest.*$/, '/api/ingest/spans');
    const body = JSON.stringify({
        spans: [{
            trace_id: ensureTraceId(),
            span_id: 'js_' + Math.random().toString(36).slice(2, 10),
            parent_span_id: 'root',
            operation_name: operation.slice(0, 255),
            duration_ms: durationMs,
            status,
            service_name: 'browser',
        }],
    });
    try {
        fetch(spansUrl, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${apiKey}`,
                'X-FaultScope-Key': apiKey,
            },
            body,
            keepalive: true,
        }).catch(() => {});
    } catch (_) {}
}

function getSessionId(): string {
    if (typeof sessionStorage === 'undefined') {
        return 'sess_fallback_' + Math.random().toString(36).slice(2, 12);
    }
    try {
        let sessionId = sessionStorage.getItem('__fs_session_id__') || sessionStorage.getItem('__sw_session_id__');
        if (!sessionId) {
            sessionId = 'sess_' + Math.random().toString(36).slice(2, 15) + Math.random().toString(36).slice(2, 15);
            sessionStorage.setItem('__fs_session_id__', sessionId);
        }
        return sessionId;
    } catch (_) {
        return 'sess_fallback_' + Math.random().toString(36).slice(2, 12);
    }
}

export function init(options: InitOptions) {
    if (!options.dsn || !resolveApiKey(options)) {
        console.warn('[FaultScope] Missing dsn or apiKey — FaultScope not initialized.');
        return;
    }

    globalOptions = options;
    setupBreadcrumbs();
    drainRetryQueue(options);

    if (options.enableTracing) {
        instrumentFetch();
        instrumentXHR();
    }

    if (options.enableReplay) {
        startReplay(options, options.replaySampleRate ?? 0.1);
    }

    if (typeof window !== 'undefined') {
        window.addEventListener('error', (event) => {
            captureException(event.error || new Error(event.message));
        });

        window.addEventListener('unhandledrejection', (event) => {
            captureException(event.reason);
        });

        window.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'hidden') {
                flushBuffer();
            }
        });
        window.addEventListener('pagehide', () => flushBuffer());
        window.addEventListener('beforeunload', () => flushBuffer());
    }
}

export function setUser(userId: string | number): void {
    if (globalOptions) {
        globalOptions.userId = userId;
    }
}

export function captureException(error: Error | any, extra: Record<string, unknown> = {}) {
    if (!globalOptions) return;

    const payload = {
        type: 'javascript',
        message: error?.message || String(error),
        exception_class: error?.name || 'Error',
        stack_trace: error?.stack || '',
        stack_frames: parseStackFrames(error?.stack),
        context_type: 'browser',
        breadcrumbs: breadcrumbs,
        environment: globalOptions.environment,
        release: globalOptions.release,
        user_id: globalOptions.userId,
        url: typeof location !== 'undefined' ? location.href : undefined,
        user_agent: typeof navigator !== 'undefined' ? navigator.userAgent : undefined,
        session_id: getSessionId(),
        context: detectContext(),
        ...extra,
    };

    sendPayload(globalOptions, payload);
}

export function shutdown() {
    if (globalOptions?.enableReplay) {
        stopReplay(globalOptions);
    }
    shutdownTransport();
    globalOptions = null;
    traceId = null;
}

export { flushBuffer };
