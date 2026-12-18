export function createMapState() {
    let controller;
    const writes = new Map();
    return {
        id: null,
        version: 0,
        get signal() { return controller?.signal; },
        select(id) {
            controller?.abort();
            controller = id ? new AbortController() : null;
            this.id = id;
            this.version++;
            return controller?.signal;
        },
        // Writes survive navigation. Reopening the same map waits for them.
        async track(mapId, request) {
            const pending = writes.get(mapId) ?? new Set();
            writes.set(mapId, pending);
            pending.add(request);
            try {
                return await request;
            } finally {
                pending.delete(request);
                if (!pending.size) writes.delete(mapId);
            }
        },
        async waitForWrites(mapId) {
            const pending = writes.get(mapId);
            if (pending) await Promise.allSettled(pending);
        }
    };
}
