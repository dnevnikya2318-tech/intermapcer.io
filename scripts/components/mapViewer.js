import { initNavigation } from './mapNavigation.js';
import { initMapFullscreen } from './mapFullscreen.js';
import { renderMarker } from './marker.js';

export function createMapViewer({ document, window }, images, landmarks) {
    const fullPreview = document.getElementById('fullPreview');
    const imageWrapper = document.getElementById('imageWrapper');
    const markersLayer = document.getElementById('markersLayer');
    let editor;
    let mapReady = false;
    const fullscreen = initMapFullscreen(document, () => mapReady);
    const navigation = initNavigation(document, (x, y) => editor?.add(x, y), hidePopups);
    document.addEventListener('keydown', event => {
        if (event.key !== 'Escape' || event.defaultPrevented) return;
        const dialog = document.activeElement?.closest('[role="dialog"]');
        hidePopups();
        if (dialog) document.getElementById('mapViewport').focus({ preventScroll: true });
    });

    function hidePopups() {
        document.querySelectorAll('.marker-label').forEach(label => {
            label.style.display = 'none';
        });
        editor?.close();
        navigation.cancel();
    }

    function positionPopup(popupElement, x, y) {
        const rect = imageWrapper.getBoundingClientRect();
        const popupWidth = popupElement.offsetWidth;
        const popupHeight = popupElement.offsetHeight;

        const left = Math.min(rect.left + x + 8, window.innerWidth - popupWidth - 12);
        const top = Math.min(rect.top + y + 8, window.innerHeight - popupHeight - 12);
        popupElement.style.left = Math.max(12, left) + 'px';
        popupElement.style.top = Math.max(12, top) + 'px';
    }

    function createMarker(point, signal) {
        return renderMarker(point, signal, {
            document, imageWrapper, markersLayer, images, hidePopups, positionPopup, onSelect: editor?.select
        });
    }

    async function show(id, imageName, signal) {
        await images.loadImage(imageName, fullPreview, signal);
        signal.throwIfAborted();
        markersLayer.innerHTML = '';
        const points = await landmarks.list(id, signal);
        signal.throwIfAborted();
        await Promise.all(points.map(point => createMarker(point, signal)));
        signal.throwIfAborted();
        mapReady = true;
    }

    function clear() {
        mapReady = false;
        fullscreen.exit();
        hidePopups();
        navigation.reset();
        fullPreview.removeAttribute('src');
        markersLayer.innerHTML = '';
    }

    return {
        show, clear, hidePopups, positionPopup, createMarker,
        attachEditor(handlers) { editor = handlers; }
    };
}
