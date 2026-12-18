const mainTitle = document.getElementById('mainTitle');
const dropArea = document.getElementById('dropArea');
const fileInput = document.getElementById('fileInput');
const mapUploadError = document.getElementById('mapUploadError');
const maxImageBytes = 50_000_000;
const viewArea = document.getElementById('viewArea');
const fullPreview = document.getElementById('fullPreview');
const resetBtn = document.getElementById('resetBtn');
const imageWrapper = document.getElementById('imageWrapper');
const markersLayer = document.getElementById('markersLayer');
const popup = document.getElementById('labelPopup');
const addLabelBtn = document.getElementById('addLabelBtn');
const deletePopup = document.getElementById('deletePopup');
const deleteLabelBtn = document.getElementById('deleteLabelBtn');

// Label input counter logic
const titleInput = document.getElementById('titleInput');
const titleInputCount = document.getElementById('titleInputCount');
const titleInputMaxChar = titleInput.maxLength;

const descriptionInput = document.getElementById('descriptionInput');
const descriptionInputCount = document.getElementById('descriptionInputCount');
const descriptionInputMaxChar = descriptionInput.maxLength;
const token = localStorage.getItem('authToken');
const putLabelBtn = document.getElementById('putLabelBtn');
const updateLabelBtn = document.getElementById('updateLabelBtn');

const toggleAccess = document.getElementById('toggleAccess');
const copyLinkBtn = document.getElementById('copyLinkBtn');


let currMapId = null;
let mapVersion = 0;
let mapController;
let markerDraft = null;
let selectedMarkerId = null;

let configResponse = null;
let config = null;
let apiBaseUrl = null;
let s3BaseUrl = null;
let frontBaseUrl = null;

// Variables for scroll by grabbing the map feature
let isDown = false;
let startX, startY;
let scrollLeft, scrollTop;


document.addEventListener('DOMContentLoaded', async () => {
    try {
        configResponse = await fetch('./config.json');
        if (!configResponse.ok) throw new Error('Failed to load configuration');
        config = await configResponse.json();
    } catch (error) {
        console.error(error);
        window.alert('Could not load configuration. Please reload the page.');
        return;
    }
    apiBaseUrl = config.API_BASE_URL;
    s3BaseUrl = config.S3_BASE_URL;
    frontBaseUrl = config.FRONT_BASE_URL;

    const userInfoElement = document.getElementById('userInfo');
    const logoutBtn = document.getElementById('logoutBtn');
    
    // Authentification 
    if (!token)
    {
        window.location.href = 'login/';
        return;
    }

    // Getting data from token
    try {
        const base64Url = token.split('.')[1];
        const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
        const jsonPayload = decodeURIComponent(atob(base64).split('').map(function(c) {
            return '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2);
        }).join(''));

        const payload = JSON.parse(jsonPayload);

        const idKey = Object.keys(payload).find(key => key.includes('nameid'));
        const userId = payload[idKey] || payload.sub || payload.id;

        const nameKey = Object.keys(payload).find(key => key.endsWith('/name'));
        const username = payload[nameKey] || payload.unique_name || payload.name || "User";

        userInfoElement.innerText = `You are: ${username}`;
    } catch (e) {
        console.error('Error occured while reading token:', e);
        localStorage.removeItem('authToken');
        window.location.href = 'login/';
        return;
    }

    logoutBtn.addEventListener('click', () => {
        localStorage.removeItem('authToken');
        window.location.href = 'login/';
    })

})

titleInput.addEventListener('input', () => {
    const remaining = titleInputMaxChar - titleInput.value.length;
    titleInputCount.textContent = remaining;
});

descriptionInput.addEventListener('input', () => {
    const remaining = descriptionInputMaxChar - descriptionInput.value.length;
    descriptionInputCount.textContent = remaining;
});

function hidePopups() {
    const labelPopups = document.querySelectorAll('.marker-label');
    popup.classList.remove('show');
    deletePopup.classList.remove('show');
    labelPopups.forEach(el => {
        el.style.display = 'none';
    });
    selectedMarkerId = null;
    markerDraft?.controller.abort();
    markerDraft = null;
    popup.inert = false;
    addLabelBtn.disabled = putLabelBtn.disabled = true;
    titleInput.value = descriptionInput.value = markImageInput.value = '';
    titleInputCount.textContent = titleInputMaxChar;
    descriptionInputCount.textContent = descriptionInputMaxChar;
    displayPreview(false);
}

function positionPopup(popupElement, x, y) {
    const rect = imageWrapper.getBoundingClientRect();
    const popupWidth = popupElement.offsetWidth;
    const popupHeight = popupElement.offsetHeight;

    const maxLeft = rect.width - popupWidth - 6;
    const maxTop = rect.height - popupHeight - 6;

    const left = Math.min(Math.max(x + 6, 4), maxLeft);
    const top = Math.min(Math.max(y + 6, 4), maxTop);

    popupElement.style.left = `${left}px`;
    popupElement.style.top = `${top}px`;
}

// При вызове функция создаёт на карте маркеры и соответствующие им описания
async function createMarker(point, signal) {
    const id = point.id;

    const marker = document.createElement('div');
    marker.className = 'marker';
    marker.dataset.id = id;
    marker.style.left = `${point.x}%`;
    marker.style.top = `${point.y}%`;
    marker.textContent = point.markType;
    marker.style.color = markerColorSelection(point.markType);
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
    pointDescription.textContent = `${point.description}`;
    label.appendChild(pointTitle);
    label.appendChild(hr);
    label.appendChild(pointDescription);
    if (point.imageName) await appendMarkerImage(label, s3BaseUrl + point.imageName, signal);
    if (signal.aborted) return;

    label.className = 'marker-label';
    label.dataset.id = id;
    label.style.left = `${point.x}%`;
    label.style.top = `${point.y}%`;
    label.style.display = 'none';

    const showDeleteHandler = (e) => {
        hidePopups();
        e.preventDefault();
        e.stopPropagation();
        selectedMarkerId = id;

        const rect = imageWrapper.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const y = e.clientY - rect.top;

        deletePopup.classList.add('show');
        positionPopup(deletePopup, x, y);

        popup.classList.remove('show');
    };

    marker.addEventListener('contextmenu', showDeleteHandler);
    label.addEventListener('contextmenu', showDeleteHandler);
    // Показывает данные точки при нажатии на неё
    marker.addEventListener('click', (e) => {
        hidePopups();
        e.stopPropagation();
        const rect = imageWrapper.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const y = e.clientY - rect.top;

        label.style.display = 'flex';

        positionPopup(label, x, y);
        
    });


    markersLayer.appendChild(marker);
    markersLayer.appendChild(label);
}

dropArea.addEventListener('click', () => fileInput.click());

fileInput.addEventListener('change', async () => {
    const file = fileInput.files[0];
    fileInput.value = '';
    if (file) await uploadMap(file);
});

dropArea.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropArea.classList.add('drop-zone--over');
});

['dragleave', 'dragend'].forEach(type => {
    dropArea.addEventListener(type, () => {
        dropArea.classList.remove('drop-zone--over')
    });
});

dropArea.addEventListener('drop', async (e) => {
    e.preventDefault();
    dropArea.classList.remove('drop-zone--over');

    if (e.dataTransfer.files.length) {
        const file = e.dataTransfer.files[0];

        await uploadMap(file);
    }
});

async function showMap(filePath, id, signal) {
    await loadImage(filePath, fullPreview, signal);
    signal.throwIfAborted();
    mainTitle.style.display = 'none';
    dropArea.style.display = 'none';
    viewArea.style.display = 'block';
    viewArea.inert = true;
    markersLayer.innerHTML = '';

    if (markerWrites.has(id)) await Promise.allSettled(markerWrites.get(id));
    signal.throwIfAborted();
    const response = await fetch(`${apiBaseUrl}/landmarks/map/${id}`, {
        method: 'GET', headers: mapHeaders(), signal
    });
    if (!response.ok) throw new Error(`Failed to load landmarks: ${response.status}`);
    const points = await response.json();
    signal.throwIfAborted();
    await Promise.all(points.map(point => createMarker(point, signal)));
    if (!signal.aborted) viewArea.inert = false;
}

const mapTitleInput = document.getElementById('mapTitleInput');
const mapTitleForm = document.getElementById('mapTitleForm');
const pendingUpdates = new Map();
let activeHeader = null;
let copyTimer;

function clearHeader() {
    activeHeader = null;
    mapTitleInput.disabled = false;
    toggleAccess.setAttribute('aria-disabled', 'false');
    mapTitleInput.style.visibility = 'hidden';
    mapTitleInput.value = '';
    toggleAccess.style.display = 'none';
    copyLinkBtn.classList.remove('show');
    clearTimeout(copyTimer);
    copyLinkBtn.textContent = 'Copy link';
}

function renderAccess(isPublic) {
    toggleAccess.classList.toggle('is-public', isPublic);
    copyLinkBtn.classList.toggle('show', isPublic);
}

async function readMap(id, signal) {
    const response = await fetch(`${apiBaseUrl}/maps/${id}`, {
        method: 'GET', signal,
        headers: mapHeaders()
    });
    if (!response.ok) throw new Error(`Failed to load map: ${response.status}`);
    return response.json();
}

function mapHeaders() {
    return {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`,
        'bypass-tunnel-reminder': 'true',
        'tuna-skip-browser-warning': 'true'
    };
}

async function openMap(id, filePath) {
    clearHeader();
    hidePopups();
    viewArea.style.display = 'none';
    currMapId = id;
    mapController?.abort();
    mapController = new AbortController();
    mapVersion++;
    const { signal } = mapController;
    try {
        await showMap(filePath, id, signal);
        await loadHeader(id, signal);
    } catch (error) {
        if (signal.aborted) return;
        resetMap();
        throw error;
    }
}

async function loadHeader(id, signal) {
    if (signal.aborted) return;
    // Reopening a map must show the result of its last pending save.
    if (pendingUpdates.has(id)) await pendingUpdates.get(id);
    if (signal.aborted) return;
    const map = await readMap(id, signal);
    if (signal.aborted) return;
    activeHeader = { id, title: map.title, isPublic: map.isPublic };
    mapTitleInput.value = map.title;
    mapTitleInput.style.visibility = 'visible';
    toggleAccess.style.display = 'flex';
    renderAccess(map.isPublic);
}

async function saveMap(header, changes) {
    const { id } = header;
    try {
        // PUT replaces all fields. Keep the latest server values for untouched fields.
        const { title, isPublic, imagePath, imageName } = await readMap(id);
        const data = { title, isPublic, imagePath, imageName, ...changes };
        const response = await fetch(`${apiBaseUrl}/maps/${id}`, {
            method: 'PUT',
            headers: mapHeaders(),
            body: JSON.stringify(data)
        });
        if (!response.ok) throw new Error(`Failed to save map: ${response.status}`);
        if (header !== activeHeader) return;
        header.title = data.title;
        header.isPublic = data.isPublic;
        renderAccess(data.isPublic);
    } catch (error) {
        console.error(error);
        if (header === activeHeader) {
            if ('title' in changes) mapTitleInput.value = header.title;
            window.alert('Could not save the map. Please try again.');
        }
    }
}

async function updateHeader(changes) {
    const header = activeHeader;
    if (!header || pendingUpdates.has(header.id)) return;
    mapTitleInput.disabled = true;
    toggleAccess.setAttribute('aria-disabled', 'true');
    const update = saveMap(header, changes);
    pendingUpdates.set(header.id, update);
    try {
        await update;
    } finally {
        pendingUpdates.delete(header.id);
        if (header === activeHeader) {
            mapTitleInput.disabled = false;
            toggleAccess.setAttribute('aria-disabled', 'false');
        }
    }
}

mapTitleForm.addEventListener('submit', event => {
    event.preventDefault();
    mapTitleInput.blur();
    updateHeader({ title: mapTitleInput.value });
});

toggleAccess.addEventListener('click', () => {
    if (activeHeader) updateHeader({ isPublic: !activeHeader.isPublic });
});

copyLinkBtn.addEventListener('click', async () => {
    const header = activeHeader;
    if (!header?.isPublic) return;
    try {
        await navigator.clipboard.writeText(`${frontBaseUrl}/public/?map=${header.id}`);
        if (header !== activeHeader) return;
        clearTimeout(copyTimer);
        copyLinkBtn.textContent = 'Copied!';
        copyTimer = setTimeout(() => { copyLinkBtn.textContent = 'Copy link'; }, 1500);
    } catch (error) {
        console.error(error);
    }
});

function resetMap() {
    fileInput.value = ''; // Очищаем выбранный файл в инпуте
    mapController?.abort();
    fullPreview.removeAttribute('src');
    markersLayer.innerHTML = '';
    currMapId = null;
    mapVersion++;
    hidePopups();
    clearHeader();
    
    // Переключаем видимость обратно
    viewArea.style.display = 'none';
    mainTitle.style.display = 'block';
    dropArea.style.display = 'flex';
}

// Возврат к загрузке при клике на "Отмена"
resetBtn.addEventListener('click', () => resetMap());

fullPreview.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    hidePopups();

    const rect = imageWrapper.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    beginDraft({ x: x / rect.width * 100, y: y / rect.height * 100 });
    popup.classList.add('show');

    positionPopup(popup, x, y);
});

// При нажатии левой кнопкой мыши на свободное место карты убирается всплывающее окно
fullPreview.addEventListener('click', (e) => {
    hidePopups();
});

addLabelBtn.addEventListener('click', () => saveMarker(false));
putLabelBtn.addEventListener('click', () => saveMarker(true));

function removeMarker(id) {
    document.querySelectorAll(`[data-id="${id}"]`).forEach(node => node.remove());
}

// A reopened map must wait for writes already sent to the server.
const markerWrites = new Map();
const busyMarkers = new Set();
async function writeMarker(mapId, path, method, data) {
    const writes = markerWrites.get(mapId) ?? new Set();
    markerWrites.set(mapId, writes);
    const request = fetch(`${apiBaseUrl}/landmarks${path}`, {
        method, headers: mapHeaders(), body: JSON.stringify(data)
    });
    writes.add(request);
    try {
        const response = await request;
        if (!response.ok) throw new Error(`Marker ${method} failed: ${response.status}`);
        if (method !== 'DELETE') return await response.json();
    } finally {
        writes.delete(request);
        if (!writes.size) markerWrites.delete(mapId);
    }
}

async function saveMarker(editing) {
    const draft = markerDraft;
    if (!draft || draft.busy || Boolean(draft.id) !== editing) return;
    if (editing && busyMarkers.has(draft.id)) return;
    const signal = mapController.signal;
    const data = {
        mapId: currMapId, x: draft.x, y: draft.y,
        title: titleInput.value, description: descriptionInput.value,
        size: Number(sizeResult.textContent), markType: sizePreview.textContent,
        imageName: draft.imageName, imagePath: draft.imagePath
    };
    setDraftBusy(true);
    if (editing) busyMarkers.add(draft.id);
    try {
        if (draft.file) {
            const upload = await s3Response(draft.file, draft.controller.signal);
            if (draft !== markerDraft) return;
            // Keep the uploaded reference on retry, even if the subsequent PUT fails.
            draft.file = null;
            data.imageName = draft.imageName = upload.imageName;
            data.imagePath = draft.imagePath = upload.imageUrl;
        }
        const id = await writeMarker(data.mapId, editing ? '/' + draft.id : '', editing ? 'PUT' : 'POST', data);
        if (signal.aborted) return;
        if (editing) removeMarker(draft.id);
        await createMarker({ ...data, id }, signal);
        if (draft === markerDraft) hidePopups();
    } catch (error) {
        if (signal.aborted) return;
        console.error(error);
        if (draft.file && draft !== markerDraft) return;
        window.alert(draft.file ? error.message : 'Could not save the point. Please try again.');
    } finally {
        if (editing) busyMarkers.delete(draft.id);
        if (draft === markerDraft) setDraftBusy(false);
    }
}

deleteLabelBtn.addEventListener('click', async () => {
    const id = selectedMarkerId;
    if (!id || busyMarkers.has(id)) return;
    const signal = mapController.signal;
    busyMarkers.add(id);
    try {
        await writeMarker(currMapId, '/' + id, 'DELETE');
        if (signal.aborted) return;
        removeMarker(id);
        if (selectedMarkerId === id) hidePopups();
    } catch (error) {
        if (signal.aborted) return;
        console.error(error);
        window.alert('Could not delete the point. Please try again.');
    } finally {
        busyMarkers.delete(id);
    }
});

const getUserId = (token) => {
    try {
        const base64Url = token.split('.')[1];
        const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
        const jsonPayload = decodeURIComponent(atob(base64).split('').map(function(c) {
            return '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2);
        }).join(''));

        const payload = JSON.parse(jsonPayload);

        const idKey = Object.keys(payload).find(key => key.includes('nameid'));
        const userId = payload[idKey] || payload.sub || payload.id;
        return userId;
    } catch (e) {
        console.error('Error occured while reading token:', e);
        localStorage.removeItem('authToken');
        window.location.href = 'login/';
        return;
    }
}

function imageValidationError(file) {
    if (file.size === 0) return 'Select a non-empty image.';
    if (file.size > maxImageBytes) return 'The image must be 50 MB or smaller.';
    if (!/\.(png|jpe?g|webp)$/i.test(file.name)) return 'Select a PNG, JPEG or WebP image.';
    return '';
}

const s3Response = async (fileObject, signal) => {
    const validationError = imageValidationError(fileObject);
    if (validationError) throw new Error(validationError);

    const formData = new FormData();

    formData.append('file', fileObject);

    let response;
    try {
        response = await fetch(`${apiBaseUrl}/api/images/upload`, {
            method: 'POST',
            headers: {
                    'Authorization': `Bearer ${token}`,
                    'bypass-tunnel-reminder': 'true',
                    'tuna-skip-browser-warning': 'true'
                },
            body: formData, signal
        });

    } catch {
        throw new Error('Image upload failed. Try again.');
    }

    if (response.status === 413) throw new Error('The image must be 50 MB or smaller.');
    if (response.status === 415) throw new Error('Select a PNG, JPEG or WebP image with the matching file extension.');
    if (!response.ok) throw new Error('Image upload failed. Try again.');

    try {
        return await response.json();
    } catch {
        throw new Error('Image upload failed. Try again.');
    }
}

//sidebar logic
const menuBtn = document.getElementById('mainEmblem');
const sidebar = document.getElementById('sidebar');
const overlay = document.getElementById('overlay');


function toggleMenu() {
    sidebar.classList.toggle('active');
    overlay.classList.toggle('active');
}

function closeMenu() {
    sidebar.classList.remove('active');
    overlay.classList.remove('active');
}

menuBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    toggleMenu();
    loadMapsList(getUserId(token));
});

async function loadMapsList(userId) {
    const sidebarContent = document.getElementById('sidebarContent');

    try {
        const response = await fetch(`${apiBaseUrl}/maps/user/${userId}`, {
        method: 'GET',
        headers: { 
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${token}`,
            'bypass-tunnel-reminder': 'true',
            'tuna-skip-browser-warning': 'true'
         }
        });

        if (!response.ok) {
            throw new Error(`Connection error: ${response.status}`);
        }

        const data = await response.json();

        sidebarContent.innerHTML = '';

        data.forEach(element => {
            // Add Title item
            const div = document.createElement('div');
            div.textContent = element.title;
            div.addEventListener('click', async () => {
                try {
                    await openMap(element.id, s3BaseUrl + element.imageName);
                } catch (error) {
                    console.error(error);
                    window.alert('Could not load the map. Please try again.');
                }
            });
            sidebarContent.append(div);
            // Add Delete Button item
            const delButton = document.createElement('button');
            delButton.textContent = '🗑';
            delButton.addEventListener('click', () => deleteMap(element.id));
            sidebarContent.append(delButton);
        });

    } catch (error) {
        console.error('Failed to load maps', error);
        sidebarContent.textContent = 'Could not load your maps. Reopen the menu to retry.';
    }
    
}

async function uploadMap(file) {
    if (dropArea.inert) return;
    dropArea.inert = true;
    const version = mapVersion;
    try {
        await createMapFromFile(file, version);
    } finally {
        dropArea.inert = false;
    }
}

async function createMapFromFile(file, version) {
    mapUploadError.textContent = '';
    let s3Data, id;
    try {
        s3Data = await s3Response(file);
    } catch (error) {
        mapUploadError.textContent = error.message;
        return;
    }

    try {
        const response = await fetch(`${apiBaseUrl}/maps`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`,
                'bypass-tunnel-reminder': 'true',
                'tuna-skip-browser-warning': 'true'
            },
            body: JSON.stringify({ title: "My Map", isPublic: false, imagePath: s3Data.imageUrl, imageName: s3Data.imageName })
        });
        if (!response.ok) {
            throw new Error('Unexpected error.');
        }
        id = await response.json();
    } catch (error) {
        mapUploadError.textContent = 'Could not create the map. Try again.';
        console.error(error);
        return;
    }

    try {
        if (version === mapVersion) await openMap(id, s3BaseUrl + s3Data.imageName);
    } catch (error) {
        mapUploadError.textContent = 'The map was created, but its preview could not be loaded.';
        console.error(error);
    }
}

overlay.addEventListener('click', closeMenu);


// Map delete popup logic
const popupOverlay = document.getElementById('deletePopupOverlay');
const cancelBtn = document.getElementById('deleteMapCancelBtn');
const confirmInput = document.getElementById('confirmInput');
const confirmBtn = document.getElementById('deleteMapConfirmBtn');
const deleteForm = document.getElementById('deletePopupForm');
let pendingDeleteMapId = null;
let deleting = false;

function deleteMap(id) {
    if (deleting) return;
    closeMenu();
    pendingDeleteMapId = id;
    popupOverlay.classList.add('active');
    confirmInput.focus();
}

function closeDeletePopup() {
    if (deleting) return;
    pendingDeleteMapId = null;
    popupOverlay.classList.remove('active');
    deleteForm.reset();
    confirmBtn.disabled = true;
}

cancelBtn.addEventListener('click', closeDeletePopup);
popupOverlay.addEventListener('click', event => {
    if (event.target === popupOverlay) closeDeletePopup();
});
confirmInput.addEventListener('input', () => {
    confirmBtn.disabled = deleting || confirmInput.value.trim() !== 'delete';
});

deleteForm.addEventListener('submit', async event => {
    event.preventDefault();
    const id = pendingDeleteMapId;
    if (!id || deleting || confirmInput.value.trim() !== 'delete') return;
    deleting = true;
    confirmInput.disabled = cancelBtn.disabled = confirmBtn.disabled = true;
    try {
        const response = await fetch(`${apiBaseUrl}/maps/${id}`, {
            method: 'DELETE',
            headers: mapHeaders()
        });
        if (!response.ok) throw new Error(`Failed to delete map: ${response.status}`);
        if (currMapId === id) resetMap();
    } catch (error) {
        console.error(error);
        window.alert('Could not delete the map. Please try again.');
    } finally {
        deleting = false;
        confirmInput.disabled = cancelBtn.disabled = false;
        closeDeletePopup();
    }
});


// Mark change logic
const sizeIncrement = document.getElementById("sizeIncrement");
const sizeDecrement = document.getElementById("sizeDecrement");
const sizeResult = document.getElementById("sizeResult");
const sizePreview = document.getElementById("sizePreview");

sizeIncrement.addEventListener('click', () => {
    let currentFontSize = parseInt(sizeResult.textContent, 10);
    
    if(currentFontSize < 25) {
        currentFontSize++;

        sizeResult.textContent = currentFontSize;

        sizePreview.style.width = currentFontSize + 9 + 'px';
        sizePreview.style.height = currentFontSize + 9 + 'px';
        sizePreview.style.fontSize = currentFontSize + 'px';

    }
})

sizeDecrement.addEventListener('click', () => {
    let currentFontSize = parseInt(sizeResult.textContent, 10);
    
    if(currentFontSize > 10) {
        currentFontSize--;

        sizeResult.textContent = currentFontSize;

        sizePreview.style.width = currentFontSize + 9 + 'px';
        sizePreview.style.height = currentFontSize + 9 + 'px';
        sizePreview.style.fontSize = currentFontSize + 'px';

    }
})

// Mark image upload logic
const uploadMarkImageBox = document.getElementById('uploadMarkImageBox');
const markImageInput = document.getElementById('markImageInput');
const previewMarkImage = document.getElementById('previewMarkImage');
const uploadPlusIcon = document.getElementById('uploadPlusIcon');
const removeMarkImageBtn = document.getElementById('removeMarkImageBtn');

function setDraftBusy(busy) {
    markerDraft.busy = busy;
    popup.inert = busy;
    addLabelBtn.disabled = busy || Boolean(markerDraft.id);
    putLabelBtn.disabled = busy || !markerDraft.id;
}

function beginDraft(data) {
    markerDraft = { imageName: null, imagePath: null, ...data, controller: new AbortController() };
    addLabelBtn.style.display = data.id ? 'none' : 'block';
    putLabelBtn.style.display = data.id ? 'block' : 'none';
    setDraftBusy(Boolean(data.id));
    return markerDraft;
}

function displayPreview(visible, attached = visible) {
    if (!visible) previewMarkImage.removeAttribute('src');
    previewMarkImage.style.display = visible ? 'block' : 'none';
    uploadPlusIcon.style.display = attached ? 'none' : 'block';
    removeMarkImageBtn.style.display = attached ? 'flex' : 'none';
    uploadMarkImageBox.style.borderStyle = attached ? 'solid' : 'dashed';
    uploadMarkImageBox.title = attached && !visible ? 'Image unavailable' : '';
}

uploadMarkImageBox.addEventListener('click', () => {
    if (markerDraft && !markerDraft.busy) markImageInput.click();
});

markImageInput.addEventListener('change', async () => {
    const file = markImageInput.files[0];
    const draft = markerDraft;
    if (!file || !draft || draft.busy) return;
    markImageInput.value = '';
    const error = imageValidationError(file);
    if (error) return window.alert(error);
    setDraftBusy(true);
    try {
        await displayBlob(file, previewMarkImage);
        if (draft !== markerDraft) return;
        draft.file = file;
        displayPreview(true);
    } catch {
        if (draft !== markerDraft) return;
        displayPreview(false, Boolean(draft.imageName || draft.file));
        window.alert('Could not display this image.');
    } finally {
        if (draft === markerDraft) setDraftBusy(false);
    }
});

removeMarkImageBtn.addEventListener('click', event => {
    event.stopPropagation();
    if (!markerDraft || markerDraft.busy) return;
    markerDraft.file = null;
    markerDraft.imagePath = markerDraft.imageName = null;
    displayPreview(false);
});

const markerColorSelection = (markType) => {
    let rgb = null;
    switch (markType) {
        case "☠":
            rgb = "rgb(139, 26, 26)";
            break;
        case "⚗":
            rgb = "rgb(201, 148, 26)";
            break;
        case "⌂":
            rgb = "rgb(196, 169, 106)";
            break;
        case "★":
            rgb = "rgb(232, 213, 163)";
            break;
        case "⚔":
            rgb = "rgb(204, 51, 51)";
            break;
        case "📜":
            rgb = "rgb(255, 255, 255)";
            break;
        case "◆":
            rgb = "rgb(122, 106, 74)";
            break;
        case "⌖":
            rgb = "rgb(106, 158, 181)";
            break;
        case "▲":
            rgb = "rgb(74, 103, 65)";
            break;
        case "⊕":
            rgb = "rgb(122, 74, 154)";
            break;
        default:
            rgb = "rgb(255, 255, 255)"
            break;
    }
    return rgb;
}

const markType1 = document.getElementById('markType1');
const markType2 = document.getElementById('markType2');
const markType3 = document.getElementById('markType3');
const markType4 = document.getElementById('markType4');
const markType5 = document.getElementById('markType5');
const markType6 = document.getElementById('markType6');
const markType7 = document.getElementById('markType7');
const markType8 = document.getElementById('markType8');
const markType9 = document.getElementById('markType9');
const markType10 = document.getElementById('markType10');
markType1.addEventListener('click', () => {
    sizePreview.textContent = markType1.textContent;
    sizePreview.style.color = markerColorSelection(sizePreview.textContent);
})
markType2.addEventListener('click', () => {
    sizePreview.textContent = markType2.textContent;
    sizePreview.style.color = markerColorSelection(sizePreview.textContent);
})
markType3.addEventListener('click', () => {
    sizePreview.textContent = markType3.textContent;
    sizePreview.style.color = markerColorSelection(sizePreview.textContent);
})
markType4.addEventListener('click', () => {
    sizePreview.textContent = markType4.textContent;
    sizePreview.style.color = markerColorSelection(sizePreview.textContent);
})
markType5.addEventListener('click', () => {
    sizePreview.textContent = markType5.textContent;
    sizePreview.style.color = markerColorSelection(sizePreview.textContent);
})
markType6.addEventListener('click', () => {
    sizePreview.textContent = markType6.textContent;
    sizePreview.style.color = markerColorSelection(sizePreview.textContent);
})
markType7.addEventListener('click', () => {
    sizePreview.textContent = markType7.textContent;
    sizePreview.style.color = markerColorSelection(sizePreview.textContent);
})
markType8.addEventListener('click', () => {
    sizePreview.textContent = markType8.textContent;
    sizePreview.style.color = markerColorSelection(sizePreview.textContent);
})
markType9.addEventListener('click', () => {
    sizePreview.textContent = markType9.textContent;
    sizePreview.style.color = markerColorSelection(sizePreview.textContent);
})
markType10.addEventListener('click', () => {
    sizePreview.textContent = markType10.textContent;
    sizePreview.style.color = markerColorSelection(sizePreview.textContent);
})

updateLabelBtn.addEventListener('click', async event => {
    event.preventDefault();
    const id = selectedMarkerId;
    if (!id || busyMarkers.has(id)) return;
    hidePopups();
    const draft = beginDraft({ id });
    const { signal } = draft.controller;
    const rect = imageWrapper.getBoundingClientRect();
    popup.classList.add('show');
    positionPopup(popup, event.clientX - rect.left, event.clientY - rect.top);
    try {
        const response = await fetch(`${apiBaseUrl}/landmarks/${id}`, {
            method: 'GET', headers: mapHeaders(), signal
        });
        if (!response.ok) throw new Error(`Failed to load point: ${response.status}`);
        const point = await response.json();
        if (signal.aborted) return;
        if (point.id !== id || point.mapId !== currMapId) throw new Error('Unexpected point');
        draft.x = point.x;
        draft.y = point.y;
        draft.imageName = point.imageName ?? null;
        draft.imagePath = point.imagePath ?? null;
        titleInput.value = point.title;
        descriptionInput.value = point.description ?? '';
        titleInputCount.textContent = titleInputMaxChar - titleInput.value.length;
        descriptionInputCount.textContent = descriptionInputMaxChar - descriptionInput.value.length;
        sizePreview.textContent = point.markType;
        sizeResult.textContent = point.size;
        sizePreview.style.width = sizePreview.style.height = point.size + 9 + 'px';
        sizePreview.style.fontSize = point.size + 'px';
        sizePreview.style.color = markerColorSelection(point.markType);
        if (draft.imageName) {
            try {
                await loadImage(s3BaseUrl + draft.imageName, previewMarkImage, signal);
                if (!signal.aborted) displayPreview(true);
            } catch (error) {
                if (signal.aborted) return;
                displayPreview(false, true);
                console.warn('Point preview unavailable', error);
            }
        }
        if (!signal.aborted) setDraftBusy(false);
    } catch (error) {
        if (signal.aborted) return;
        hidePopups();
        console.error(error);
        window.alert('Could not load the point. Please try again.');
    }
});

fullPreview.addEventListener('mousedown', (e) => {
    e.preventDefault();
    if (e.button !== 0) return;

    isDown = true;
    fullPreview.classList.add('active');

    startX = e.clientX;
    startY = e.clientY;

    scrollLeft = window.scrollX || window.pageXOffset;
    scrollTop = window.scrollY || window.pageYOffset;
});

window.addEventListener('mouseleave', () => {
    isDown = false;
    fullPreview.classList.remove('active');
});

window.addEventListener('mouseup', () => {
    isDown = false;
    fullPreview.classList.remove('active');
});

window.addEventListener('mousemove', (e) => {
    if (!isDown) return;

    e.preventDefault();

    const walkX = e.clientX - startX;
    const walkY = e.clientY - startY;

    window.scrollTo(scrollLeft - walkX, scrollTop - walkY);
});
