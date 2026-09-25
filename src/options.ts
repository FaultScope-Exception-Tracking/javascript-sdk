export interface InitOptions {
    dsn: string;
    key?: string;
    apiKey?: string;
    release?: string;
    environment?: string;
    userId?: string | number;
    enableTracing?: boolean;
    enableReplay?: boolean;
    replaySampleRate?: number;
    debug?: boolean;
}

export function resolveApiKey(options: Pick<InitOptions, 'key' | 'apiKey'>): string {
    return options.apiKey || options.key || '';
}
