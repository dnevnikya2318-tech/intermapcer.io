export function createLandmarks(api) {
    return {
        list: (mapId, signal) => api(`/landmarks/map/${mapId}`, { signal }),
        read: (id, signal) => api(`/landmarks/${id}`, { signal }),
        create: data => api('/landmarks', { method: 'POST', data }),
        update: (id, data) => api(`/landmarks/${id}`, { method: 'PUT', data }),
        remove: id => api(`/landmarks/${id}`, { method: 'DELETE' })
    };
}
