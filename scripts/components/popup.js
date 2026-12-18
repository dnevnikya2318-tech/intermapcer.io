import { markerColor } from './marker.js';
import { imageValidationError } from '../utils/validation.js';

export function initMarkerPopup({ document }, { feedback, state, viewer, landmarks, images, uploadImage }) {
    const { hidePopups, positionPopup, createMarker } = viewer;
    const { displayBlob, loadImage } = images;
    const fullPreview = document.getElementById('fullPreview');

    const imageWrapper = document.getElementById('imageWrapper');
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

    const putLabelBtn = document.getElementById('putLabelBtn');
    const updateLabelBtn = document.getElementById('updateLabelBtn');

    let markerDraft = null;
    let selectedMarkerId = null;

    const busyMarkers = new Set();

    const sizeIncrement = document.getElementById("sizeIncrement");
    const sizeDecrement = document.getElementById("sizeDecrement");
    const sizeResult = document.getElementById("sizeResult");
    const sizePreview = document.getElementById("sizePreview");

    const uploadMarkImageBox = document.getElementById('uploadMarkImageBox');
    const markImageInput = document.getElementById('markImageInput');
    const previewMarkImage = document.getElementById('previewMarkImage');
    const uploadPlusIcon = document.getElementById('uploadPlusIcon');
    const removeMarkImageBtn = document.getElementById('removeMarkImageBtn');

    titleInput.addEventListener('input', () => {
        const remaining = titleInputMaxChar - titleInput.value.length;
        titleInputCount.textContent = remaining;
    });

    descriptionInput.addEventListener('input', () => {
        const remaining = descriptionInputMaxChar - descriptionInput.value.length;
        descriptionInputCount.textContent = remaining;
    });

    function close() {
        popup.classList.remove('show');
        deletePopup.classList.remove('show');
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

    function select(id, event) {
        selectedMarkerId = id;
        updateLabelBtn.disabled = deleteLabelBtn.disabled = busyMarkers.has(id);
        const rect = imageWrapper.getBoundingClientRect();
        deletePopup.classList.add('show');
        positionPopup(deletePopup, event.clientX - rect.left, event.clientY - rect.top);
        updateLabelBtn.focus({ preventScroll: true });
    }

    function add(x, y) {
        hidePopups();
        const rect = imageWrapper.getBoundingClientRect();
        beginDraft({ x, y });
        popup.classList.add('show');
        positionPopup(popup, rect.width * x / 100, rect.height * y / 100);
        titleInput.focus({ preventScroll: true });
    }

    viewer.attachEditor({ close, select, add });
    document.getElementById('closeEditor').addEventListener('click', hidePopups);
    document.getElementById('closeActions').addEventListener('click', hidePopups);
    fullPreview.addEventListener('contextmenu', event => {
        event.preventDefault();
        const rect = imageWrapper.getBoundingClientRect();
        add((event.clientX - rect.left) / rect.width * 100, (event.clientY - rect.top) / rect.height * 100);
    });

    addLabelBtn.addEventListener('click', () => saveMarker(false));
    putLabelBtn.addEventListener('click', () => saveMarker(true));

    function removeMarker(id) {
        document.querySelectorAll(`[data-id="${id}"]`).forEach(node => node.remove());
    }

    async function saveMarker(editing) {
        const draft = markerDraft;
        if (!draft || draft.busy || Boolean(draft.id) !== editing) return;
        if (editing && busyMarkers.has(draft.id)) return;
        const signal = state.signal;
        const data = {
            mapId: state.id, x: draft.x, y: draft.y,
            title: titleInput.value, description: descriptionInput.value,
            size: Number(sizeResult.textContent), markType: sizePreview.textContent,
            imageName: draft.imageName, imagePath: draft.imagePath
        };
        setDraftBusy(true);
        const finish = feedback.start(draft.file ? 'Uploading image…' : 'Saving point…', signal);
        if (editing) busyMarkers.add(draft.id);
        try {
            if (draft.file) {
                const upload = await uploadImage(draft.file, draft.controller.signal);
                if (draft !== markerDraft) return;
                // Keep the uploaded reference on retry, even if the subsequent PUT fails.
                draft.file = null;
                data.imageName = draft.imageName = upload.imageName;
                data.imagePath = draft.imagePath = upload.imageUrl;
            }
            const request = editing ? landmarks.update(draft.id, data) : landmarks.create(data);
            const id = await state.track(data.mapId, request);
            if (signal.aborted) return;
            if (editing) removeMarker(draft.id);
            await createMarker({ ...data, id }, signal);
            feedback.notify(editing ? 'Point updated' : 'Point added');
            if (draft === markerDraft) hidePopups();
        } catch (error) {
            if (signal.aborted) return;
            console.error(error);
            if (draft.file && draft !== markerDraft) return;
            feedback.error(draft.file ? error.message : 'Could not save the point. Please try again.');
        } finally {
            finish();
            if (editing) busyMarkers.delete(draft.id);
            if (draft === markerDraft) setDraftBusy(false);
        }
    }

    deleteLabelBtn.addEventListener('click', async () => {
        const id = selectedMarkerId;
        if (!id || busyMarkers.has(id)) return;
        const signal = state.signal;
        busyMarkers.add(id);
        deleteLabelBtn.disabled = updateLabelBtn.disabled = true;
        const finish = feedback.start('Deleting point…', signal);
        try {
            await state.track(state.id, landmarks.remove(id));
            if (signal.aborted) return;
            removeMarker(id);
            feedback.notify('Point deleted');
            if (selectedMarkerId === id) hidePopups();
        } catch (error) {
            if (signal.aborted) return;
            console.error(error);
            feedback.error('Could not delete the point. Please try again.');
        } finally {
            finish();
            if (selectedMarkerId === id) deleteLabelBtn.disabled = updateLabelBtn.disabled = false;
            busyMarkers.delete(id);
        }
    });

    function setSize(value) {
        const size = Math.max(10, Math.min(25, value));
        sizeResult.textContent = size;
        sizePreview.style.width = sizePreview.style.height = size + 9 + 'px';
        sizePreview.style.fontSize = size + 'px';
    }

    sizeIncrement.addEventListener('click', () => setSize(Number(sizeResult.textContent) + 1));
    sizeDecrement.addEventListener('click', () => setSize(Number(sizeResult.textContent) - 1));

    const types = document.querySelectorAll('.mark-type-btn');
    function chooseType(type) {
        sizePreview.textContent = type;
        sizePreview.style.color = markerColor(type);
        for (const button of types) button.setAttribute('aria-pressed', String(button.textContent === type));
    }
    for (const button of types) button.addEventListener('click', () => chooseType(button.textContent));
    chooseType(sizePreview.textContent);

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
        if (error) return feedback.error(error);
        const finish = feedback.start('Loading image…', draft.controller.signal);
        setDraftBusy(true);
        try {
            await displayBlob(file, previewMarkImage);
            if (draft !== markerDraft) return;
            draft.file = file;
            displayPreview(true);
        } catch {
            if (draft !== markerDraft) return;
            displayPreview(false, Boolean(draft.imageName || draft.file));
            feedback.error('Could not display this image.');
        } finally {
            finish();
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

    updateLabelBtn.addEventListener('click', async event => {
        event.preventDefault();
        const id = selectedMarkerId;
        if (!id || busyMarkers.has(id)) return;
        hidePopups();
        const draft = beginDraft({ id });
        const { signal } = draft.controller;
        const finish = feedback.start('Loading point and image…', signal);
        const rect = imageWrapper.getBoundingClientRect();
        popup.classList.add('show');
        positionPopup(popup, event.clientX - rect.left, event.clientY - rect.top);
        try {
            const point = await landmarks.read(id, signal);
            if (signal.aborted) return;
            if (point.id !== id || point.mapId !== state.id) throw new Error('Unexpected point');
            draft.x = point.x;
            draft.y = point.y;
            draft.imageName = point.imageName ?? null;
            draft.imagePath = point.imagePath ?? null;
            titleInput.value = point.title;
            descriptionInput.value = point.description ?? '';
            titleInputCount.textContent = titleInputMaxChar - titleInput.value.length;
            descriptionInputCount.textContent = descriptionInputMaxChar - descriptionInput.value.length;
            chooseType(point.markType);
            setSize(point.size);
            if (draft.imageName) {
                try {
                    await loadImage(draft.imageName, previewMarkImage, signal);
                    if (!signal.aborted) displayPreview(true);
                } catch (error) {
                    if (signal.aborted) return;
                    displayPreview(false, true);
                    console.warn('Point preview unavailable', error);
                }
            }
            if (!signal.aborted) {
                setDraftBusy(false);
                titleInput.focus({ preventScroll: true });
            }
        } catch (error) {
            if (signal.aborted) return;
            hidePopups();
            console.error(error);
            feedback.error('Could not load the point. Please try again.');
        } finally {
            finish();
        }
    });
}
