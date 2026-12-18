const colors = {
    '☠': 'rgb(139, 26, 26)',
    '⚗': 'rgb(201, 148, 26)',
    '⌂': 'rgb(196, 169, 106)',
    '★': 'rgb(232, 213, 163)',
    '⚔': 'rgb(204, 51, 51)',
    '📜': 'rgb(255, 255, 255)',
    '◆': 'rgb(122, 106, 74)',
    '⌖': 'rgb(106, 158, 181)',
    '▲': 'rgb(74, 103, 65)',
    '⊕': 'rgb(122, 74, 154)'
};

export const markerColor = type => colors[type] ?? 'rgb(255, 255, 255)';

export async function renderMarker(point, signal, context) {
    const { document, imageWrapper, images, markersLayer, hidePopups, positionPopup, onSelect } = context;
    const id = point.id;

    const marker = document.createElement('button');
    marker.setAttribute('aria-label', point.title || 'Point');
    marker.setAttribute('aria-haspopup', 'dialog');
    marker.className = 'marker';
    marker.dataset.id = id;
    marker.style.left = `${point.x}%`;
    marker.style.top = `${point.y}%`;
    marker.textContent = point.markType;
    marker.style.color = markerColor(point.markType);
    marker.style.width = `${9 + point.size}px`;
    marker.style.height = `${9 + point.size}px`;
    marker.style.fontSize = `${point.size}px`;

    if (point.markType == "⌖"){
        marker.style.fontWeight = 500;
    }

    const label = document.createElement('div');
    const pointTitle = document.createElement('h1');
    const pointDescription = document.createElement('p');
    const hr = document.createElement('hr');


    pointTitle.className = 'point-title';
    pointDescription.className = 'point-description';
    pointTitle.textContent = `${point.title}`;
    pointDescription.textContent = point.description ?? '';
    label.appendChild(pointTitle);
    label.appendChild(hr);
    label.appendChild(pointDescription);
    if (point.imageName) await images.appendMarkerImage(label, point.imageName, signal);
    if (signal.aborted) return;

    label.className = 'marker-label';
    label.dataset.id = id;
    label.style.left = `${point.x}%`;
    label.style.top = `${point.y}%`;
    label.style.display = 'none';

    label.setAttribute('role', 'dialog');
    label.setAttribute('aria-label', point.title || 'Point');
    const close = document.createElement('button');
    close.className = 'close-popup';
    close.textContent = '✕';
    close.setAttribute('aria-label', 'Close point');
    close.addEventListener('click', () => { hidePopups(); marker.focus(); });
    label.appendChild(close);
    if (onSelect) {
        const select = event => {
            event.preventDefault();
            event.stopPropagation();
            hidePopups();
            onSelect(id, event);
        };
        const actions = document.createElement('button');
        actions.className = 'point-actions';
        actions.textContent = 'Point actions';
        actions.addEventListener('click', select);
        label.appendChild(actions);
        marker.addEventListener('contextmenu', select);
        label.addEventListener('contextmenu', select);
    }

    // Показывает данные точки при нажатии на неё
    marker.addEventListener('click', (e) => {
        hidePopups();
        e.stopPropagation();
        const rect = imageWrapper.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const y = e.clientY - rect.top;

        label.style.display = 'flex';

        positionPopup(label, e.detail === 0 ? rect.width * point.x / 100 : x,
            e.detail === 0 ? rect.height * point.y / 100 : y);
        close.focus({ preventScroll: true });

    });

    markersLayer.appendChild(marker);
    markersLayer.appendChild(label);
}
