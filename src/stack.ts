/**
 * Parse a JS Error stack string into structured frames for ingest.
 */
export function parseStackFrames(stack: string | undefined): Array<Record<string, unknown>> {
    if (!stack) {
        return [];
    }

    const frames: Array<Record<string, unknown>> = [];
    const lines = stack.split('\n').slice(1);

    for (const line of lines) {
        const chrome = line.match(/^\s*at\s+(?:(.+?)\s+\()?(?:(.+?):(\d+):(\d+)|\((.+?):(\d+):(\d+)\))\)?$/);
        if (chrome) {
            const fn = chrome[1] || 'anonymous';
            const file = chrome[2] || chrome[5] || '';
            const lineNo = parseInt(chrome[3] || chrome[6] || '0', 10);
            const column = parseInt(chrome[4] || chrome[7] || '0', 10);
            frames.push({
                function: fn,
                file,
                line: lineNo,
                column,
            });
            continue;
        }

        const firefox = line.match(/^(.*)@(.+?):(\d+):(\d+)$/);
        if (firefox) {
            frames.push({
                function: firefox[1] || 'anonymous',
                file: firefox[2],
                line: parseInt(firefox[3], 10),
                column: parseInt(firefox[4], 10),
            });
        }
    }

    return frames;
}
