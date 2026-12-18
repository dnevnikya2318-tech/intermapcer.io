export function initSidebar({ document }, { feedback, userId, state, maps, openMap, resetMap }) {
    const menuBtn = document.getElementById('mainEmblem');
    const sidebar = document.getElementById('sidebar');
    const overlay = document.getElementById('overlay');

    const main = document.getElementById('main');
    const header = document.getElementById('appHeader');
    const close = document.getElementById('closeSidebar');
    let listVersion = 0;
    let open = false;

    function setMenu(visible) {
        open = visible;
        sidebar.inert = !visible;
        main.inert = header.inert = visible;
        menuBtn.setAttribute('aria-expanded', String(visible));
        sidebar.classList.toggle('active', visible);
        overlay.classList.toggle('active', visible);
        (visible ? close : menuBtn).focus();
    }
    function closeMenu() { setMenu(false); }
    close.addEventListener('click', closeMenu);
    menuBtn.addEventListener('click', () => {
        setMenu(!open);
        if (open) loadMapsList();
    });

    async function loadMapsList() {
        const sidebarContent = document.getElementById('sidebarContent');

        const version = ++listVersion;
        sidebarContent.textContent = 'Loading maps…';
        try {
            const data = await maps.list(userId);
            if (version !== listVersion) return;
            sidebarContent.innerHTML = '';
            if (!data.length) sidebarContent.textContent = 'No maps yet. Upload a map to get started.';
            data.forEach(element => {
                const div = document.createElement('button');
                div.className = 'map-entry';
                div.textContent = element.title;
                if (state.id === element.id) div.setAttribute('aria-current', 'true');
                div.addEventListener('click', async () => {
                    if (div.disabled) return;
                    closeMenu();
                    div.disabled = true;
                    try {
                        await openMap(element.id, element.imageName);
                    } catch (error) {
                        console.error(error);
                        feedback.error('Could not load the map. Please try again.');
                    } finally {
                        div.disabled = false;
                    }
                });
                sidebarContent.append(div);
                // Add Delete Button item
                const delButton = document.createElement('button');
                delButton.setAttribute('aria-label', 'Delete ' + element.title);
                delButton.textContent = '🗑';
                delButton.addEventListener('click', () => deleteMap(element.id, element.title));
                sidebarContent.append(delButton);
            });

        } catch (error) {
            if (version !== listVersion) return;
            console.error('Failed to load maps', error);
            sidebarContent.textContent = 'Could not load your maps. Reopen the menu to retry.';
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

    function deleteMap(id, title) {
        if (deleting) return;
        closeMenu();
        pendingDeleteMapId = id;
        document.getElementById('deleteMapName').textContent = title;
        document.getElementById('root').inert = true;
        popupOverlay.inert = false;
        popupOverlay.classList.add('active');
        confirmInput.focus();
    }

    function closeDeletePopup() {
        if (deleting) return;
        pendingDeleteMapId = null;
        popupOverlay.inert = true;
        document.getElementById('root').inert = false;
        menuBtn.focus();
        popupOverlay.classList.remove('active');
        deleteForm.reset();
        confirmBtn.disabled = true;
    }

    document.addEventListener('keydown', event => {
        if (event.key !== 'Escape') return;
        if (pendingDeleteMapId) closeDeletePopup();
        else if (open) closeMenu();
        else return;
        event.preventDefault();
    }, true);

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
        const finish = feedback.start('Deleting map…');
        confirmInput.disabled = cancelBtn.disabled = confirmBtn.disabled = true;
        try {
            await maps.remove(id);
            feedback.notify('Map deleted');
            if (state.id === id) resetMap();
        } catch (error) {
            console.error(error);
            feedback.error('Could not delete the map. Please try again.');
        } finally {
            finish();
            deleting = false;
            confirmInput.disabled = cancelBtn.disabled = false;
            closeDeletePopup();
        }
    });
}
