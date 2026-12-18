export function createImageLoader({ document, fetch, URL }, baseUrl) {
    // Decode on the destination element before releasing the temporary URL.
    async function displayBlob(blob, image) {
        const url = URL.createObjectURL(blob);
        try {
            image.src = url;
            await image.decode();
        } finally {
            URL.revokeObjectURL(url);
        }
    }

    async function loadImage(url, image, signal) {
        const response = await fetch(baseUrl + url, {
            method: 'GET',
            headers: { 'bypass-tunnel-reminder': 'true' },
            signal
        });
        if (!response.ok) throw new Error(`Image download failed: ${response.status}`);
        const blob = await response.blob();
        signal?.throwIfAborted();
        await displayBlob(blob, image);
        signal?.throwIfAborted();
    }

    async function appendMarkerImage(label, url, signal) {
        const image = document.createElement('img');
        try {
            await loadImage(url, image, signal);
            label.appendChild(image);
        } catch (error) {
            if (signal?.aborted) return;
            console.warn('Marker image unavailable', error);
            const message = document.createElement('p');
            message.textContent = 'Image unavailable';
            label.appendChild(message);
        }
    }

    return { loadImage, displayBlob, appendMarkerImage };
}
