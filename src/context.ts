export function detectContext() {
    return {
        browser: typeof navigator !== 'undefined' ? navigator.userAgent : 'unknown',
        screen: typeof window !== 'undefined' ? `${window.screen.width}x${window.screen.height}` : 'unknown',
        url: typeof window !== 'undefined' ? window.location.href : 'unknown',
    };
}
