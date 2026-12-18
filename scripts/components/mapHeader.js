export function createMapHeader({ document, navigator, setTimeout, clearTimeout }, maps, frontBaseUrl, feedback) {
    const toggleAccess = document.getElementById('toggleAccess');
    const copyLinkBtn = document.getElementById('copyLinkBtn');

    const mapTitleInput = document.getElementById('mapTitleInput');
    const mapTitleForm = document.getElementById('mapTitleForm');
    const pendingUpdates = new Map();
    let activeHeader = null;
    let copyTimer;
    const submit = document.getElementById('mapTitleSubmit');
    const controls = document.getElementById('headerMid');
    function lock(locked) {
        mapTitleInput.disabled = submit.disabled = toggleAccess.disabled = copyLinkBtn.disabled = locked;
        toggleAccess.setAttribute('aria-disabled', String(locked));
    }

    function clearHeader() {
        controls.hidden = true;
        activeHeader = null;
        lock(false);
        mapTitleInput.style.visibility = 'hidden';
        mapTitleInput.value = '';
        toggleAccess.style.display = 'none';
        copyLinkBtn.classList.remove('show');
        clearTimeout(copyTimer);
        copyLinkBtn.textContent = 'Copy link';
    }

    function renderAccess(isPublic) {
        toggleAccess.setAttribute('aria-checked', String(isPublic));
        toggleAccess.classList.toggle('is-public', isPublic);
        copyLinkBtn.classList.toggle('show', isPublic);
    }

    async function loadHeader(id, signal) {
        if (signal.aborted) return;
        // Reopening a map must show the result of its last pending save.
        if (pendingUpdates.has(id)) await pendingUpdates.get(id);
        if (signal.aborted) return;
        const map = await maps.read(id, signal);
        if (signal.aborted) return;
        activeHeader = { id, title: map.title, isPublic: map.isPublic };
        controls.hidden = false;
        mapTitleInput.value = map.title;
        mapTitleInput.style.visibility = 'visible';
        toggleAccess.style.display = 'flex';
        renderAccess(map.isPublic);
    }

    async function saveMap(header, changes) {
        const { id } = header;
        try {
            const data = await maps.update(id, changes);
            if (header !== activeHeader) return;
            header.title = data.title;
            header.isPublic = data.isPublic;
            renderAccess(data.isPublic);
            feedback.notify('title' in changes ? 'Title saved' : data.isPublic ? 'Map is public' : 'Map is private');
        } catch (error) {
            console.error(error);
            if (header === activeHeader) {
                if ('title' in changes) mapTitleInput.value = header.title;
                feedback.error('Could not save the map. Please try again.');
            }
        }
    }

    async function updateHeader(changes) {
        const header = activeHeader;
        if (!header || pendingUpdates.has(header.id)) return;
        lock(true);
        const finish = feedback.start('Saving map…');
        const update = saveMap(header, changes);
        pendingUpdates.set(header.id, update);
        try {
            await update;
        } finally {
            finish();
            pendingUpdates.delete(header.id);
            if (header === activeHeader) {
                lock(false);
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
            copyLinkBtn.disabled = true;
            await navigator.clipboard.writeText(`${frontBaseUrl ?? ''}/public/?map=${header.id}`);
            if (header !== activeHeader) return;
            clearTimeout(copyTimer);
            copyLinkBtn.textContent = 'Copied!';
            copyTimer = setTimeout(() => { copyLinkBtn.textContent = 'Copy link'; }, 1500);
        } catch (error) {
            console.error(error);
            feedback.error('Could not copy the link.');
        } finally {
            if (header === activeHeader && !pendingUpdates.has(header.id)) copyLinkBtn.disabled = false;
        }
    });

    return { clear: clearHeader, load: loadHeader };
}
