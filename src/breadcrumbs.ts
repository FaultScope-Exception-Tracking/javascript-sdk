export interface Breadcrumb {
    category: string;
    message: string;
    level: string;
    timestamp: number;
    metadata?: Record<string, any>;
}

export const breadcrumbs: Breadcrumb[] = [];
const MAX_BREADCRUMBS = 100;

export function addBreadcrumb(crumb: Omit<Breadcrumb, 'timestamp'>) {
    breadcrumbs.push({
        ...crumb,
        timestamp: Date.now()
    });
    if (breadcrumbs.length > MAX_BREADCRUMBS) {
        breadcrumbs.shift();
    }
}

export function setupBreadcrumbs() {
    // Console proxy
    const originalConsoleLog = console.log;
    console.log = function (...args) {
        addBreadcrumb({
            category: 'console',
            message: args.map(String).join(' '),
            level: 'info'
        });
        originalConsoleLog.apply(console, args);
    };

    // Click proxy
    if (typeof window !== 'undefined') {
        window.addEventListener('click', (e) => {
            const target = e.target as HTMLElement;
            addBreadcrumb({
                category: 'click',
                message: target.tagName,
                level: 'info',
                metadata: {
                    id: target.id,
                    className: target.className
                }
            });
        });
    }
}
