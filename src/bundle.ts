import { captureException, flushBuffer, init, setUser, shutdown, type InitOptions } from './index';
import { resolveApiKey } from './options';

function normalizeInitOptions(opts: InitOptions): InitOptions {
    const apiKey = resolveApiKey(opts);
    return {
        ...opts,
        key: apiKey,
        apiKey,
    };
}

const vuePlugin = {
    install(app: any) {
        if (!app?.config) return;
        const prev = app.config.errorHandler;
        app.config.errorHandler = (err: unknown, instance: unknown, info: string) => {
            captureException(err, {
                framework: 'vue',
                context_type: 'vue_error_handler',
                component_info: info,
                component_name: (instance as any)?.$options?.name || (instance as any)?.$options?.__name,
            });
            if (typeof prev === 'function') {
                prev(err, instance, info);
            }
        };
    },
};

const FaultScope = {
    init(opts: InitOptions) {
        init(normalizeInitOptions(opts));
    },
    capture(err: Error | string | unknown, extra?: Record<string, unknown>) {
        if (typeof err === 'string') {
            captureException(new Error(err), extra);
            return;
        }
        captureException(err, extra);
    },
    captureException(err: Error | string | unknown, extra?: Record<string, unknown>) {
        if (typeof err === 'string') {
            captureException(new Error(err), extra);
            return;
        }
        captureException(err, extra);
    },
    vuePlugin,
    createVuePlugin() {
        return vuePlugin;
    },
    reportReactError(error: unknown, info?: { componentStack?: string } | any) {
        captureException(error, {
            framework: 'react',
            context_type: 'error_boundary',
            component_stack: info?.componentStack,
        });
    },
    setUser,
    flush: flushBuffer,
    shutdown,
};

export default FaultScope;

if (typeof window !== 'undefined') {
    (window as any).FaultScope = FaultScope;
}
