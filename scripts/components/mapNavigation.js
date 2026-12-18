const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

export function initNavigation(document, onPlace, dismiss) {
    const viewport = document.getElementById('mapViewport');
    const wrapper = document.getElementById('imageWrapper');
    const image = document.getElementById('fullPreview');
    const zoomIn = document.getElementById('zoomIn');
    const zoomOut = document.getElementById('zoomOut');
    const reset = document.getElementById('zoomReset');
    const place = document.getElementById('placePoint');
    const pointers = new Map();
    const cursor = document.createElement('span');
    cursor.className = 'aim';
    cursor.hidden = true;
    wrapper.appendChild(cursor);
    let scale = 1;
    let dragged = false;
    let x, y;

    // Preserve the image coordinate under the cursor or the pinch midpoint.
    function zoom(next, clientX, clientY) {
        const rect = viewport.getBoundingClientRect();
        const px = clientX === undefined ? rect.width / 2 : clientX - rect.left;
        const py = clientY === undefined ? rect.height / 2 : clientY - rect.top;
        const previous = scale;
        scale = clamp(next, 1, 5);
        wrapper.style.width = scale * 100 + '%';
        viewport.scrollLeft = ((viewport.scrollLeft || 0) + px) * scale / previous - px;
        viewport.scrollTop = ((viewport.scrollTop || 0) + py) * scale / previous - py;
        reset.textContent = Math.round(scale * 100) + '%';
        zoomIn.disabled = scale === 5;
        zoomOut.disabled = scale === 1;
    }

    zoomIn.addEventListener('click', () => zoom(scale * 1.25));
    zoomOut.addEventListener('click', () => zoom(scale / 1.25));
    reset.addEventListener('click', () => zoom(1));
    viewport.addEventListener('wheel', event => {
        if (event.ctrlKey || event.target.closest('.popup,.marker-label,.d-popup')) return;
        event.preventDefault();
        if (!event.deltaY || (scale === 1 && event.deltaY > 0) || (scale === 5 && event.deltaY < 0)) return;
        zoom(scale * (event.deltaY < 0 ? 1.15 : 1 / 1.15), event.clientX, event.clientY);
    }, { passive: false });

    function gesture() {
        const [a, b] = pointers.values();
        // Snapshot the coordinates before pointermove updates the tracked point.
        if (!b) return { x: a.x, y: a.y };
        return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, distance: Math.hypot(a.x - b.x, a.y - b.y) };
    }

    image.addEventListener('pointerdown', event => {
        if (event.button !== 0 || pointers.size >= 2) return;
        if (!pointers.size) dragged = false;
        pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
        image.setPointerCapture(event.pointerId);
        image.classList.add('active');
    });
    image.addEventListener('pointermove', event => {
        const point = pointers.get(event.pointerId);
        if (!point) return;
        if (!dragged && Math.hypot(event.clientX - point.x, event.clientY - point.y) < 5) return;
        dragged = true;
        const before = gesture();
        point.x = event.clientX;
        point.y = event.clientY;
        const after = gesture();
        if (before.distance) zoom(scale * after.distance / before.distance, before.x, before.y);
        viewport.scrollLeft += before.x - after.x;
        viewport.scrollTop += before.y - after.y;
    });
    function release(event) {
        pointers.delete(event.pointerId);
        if (!pointers.size) image.classList.remove('active');
    }
    image.addEventListener('pointerup', release);
    image.addEventListener('lostpointercapture', release);
    image.addEventListener('pointercancel', release);

    function aim(left, top) {
        x = clamp(left, 0, 100);
        y = clamp(top, 0, 100);
        cursor.style.left = x + '%';
        cursor.style.top = y + '%';
    }

    function placing(enabled) {
        cursor.hidden = !enabled;
        if (!place) return;
        place.setAttribute('aria-pressed', String(enabled));
        document.getElementById('placeHelp').hidden = !enabled;
        wrapper.classList.toggle('placing', enabled);
        if (enabled) {
            const rect = wrapper.getBoundingClientRect();
            const area = viewport.getBoundingClientRect();
            aim(100 * (area.left + area.width / 2 - rect.left) / rect.width,
                100 * (area.top + area.height / 2 - rect.top) / rect.height);
            viewport.focus();
        }
    }

    place?.addEventListener('click', () => {
        const enable = cursor.hidden;
        dismiss();
        placing(enable);
    });
    image.addEventListener('click', event => {
        if (dragged) return;
        if (cursor.hidden) return dismiss();
        const rect = wrapper.getBoundingClientRect();
        aim(100 * (event.clientX - rect.left) / rect.width, 100 * (event.clientY - rect.top) / rect.height);
        onPlace(x, y);
    });
    viewport.addEventListener('keydown', event => {
        if (event.target !== viewport) return;
        const step = event.shiftKey ? 5 : 1;
        switch (event.key) {
            case '+': case '=': zoom(scale * 1.25); break;
            case '-': zoom(scale / 1.25); break;
            case '0': zoom(1); break;
            default:
                if (cursor.hidden) return;
                if (event.key === 'Enter') onPlace(x, y);
                else if (event.key === 'ArrowLeft') aim(x - step, y);
                else if (event.key === 'ArrowRight') aim(x + step, y);
                else if (event.key === 'ArrowUp') aim(x, y - step);
                else if (event.key === 'ArrowDown') aim(x, y + step);
                else return;
                if (!cursor.hidden) cursor.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        }
        event.preventDefault();
    });
    zoom(1);
    return { cancel: () => placing(false), reset: () => zoom(1) };
}
