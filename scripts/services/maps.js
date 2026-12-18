export function createMaps(api) {
    const read = (id, signal) => api(`/maps/${id}`, { signal });
    return {
        read,
        publicMap: id => api(`/maps/public/${encodeURIComponent(id)}`),
        list: userId => api(`/maps/user/${userId}`),
        remove: id => api(`/maps/${id}`, { method: 'DELETE' }),
        create: image => api('/maps', {
            method: 'POST',
            data: { title: 'My Map', isPublic: false, imagePath: image.imageUrl, imageName: image.imageName }
        }),
        async update(id, changes) {
            // PUT replaces all fields. Preserve server values for untouched fields.
            const { title, isPublic, imagePath, imageName } = await read(id);
            const data = { title, isPublic, imagePath, imageName, ...changes };
            await api(`/maps/${id}`, { method: 'PUT', data });
            return data;
        }
    };
}
