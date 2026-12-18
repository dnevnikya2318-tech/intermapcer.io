import { createApi, loadConfig } from './services/api.js';
import { currentUser, logout } from './services/auth.js';
import { createMaps } from './services/maps.js';
import { createLandmarks } from './services/landmarks.js';
import { createImageLoader } from './utils/imageLoader.js';
import { createMapViewer } from './components/mapViewer.js';

function initPublicAccount(env, mapId) {
    const { document, window } = env;
    const name = document.getElementById('userName');
    const login = document.getElementById('loginBtn');
    const action = document.getElementById('logoutBtn');
    const returnMap = encodeURIComponent(mapId);
    login.href = `../login/?returnMap=${returnMap}`;

    function refresh() {
        let user = null;
        try {
            user = currentUser(env.localStorage.getItem('authToken'));
        } catch {
            // Public maps remain available when the browser blocks storage.
        }
        name.textContent = user ? user.username : 'Reader';
        login.hidden = Boolean(user);
        action.textContent = user ? 'Log Out' : 'Register';
        if (user) {
            name.setAttribute('href', '../');
            name.setAttribute('title', 'Go to home page');
        } else {
            name.removeAttribute('href');
            name.removeAttribute('title');
        }
        return user;
    }

    refresh();
    window.addEventListener('pageshow', refresh);
    window.addEventListener('storage', event => {
        if (event.key === 'authToken' || event.key === null) refresh();
    });
    action.addEventListener('click', () => {
        if (refresh()) logout(env, '../login/');
        else window.location.href = `../login/?mode=register&returnMap=${returnMap}`;
    });
}

export async function startPublic(env) {
    const { document, window, fetch } = env;
    const id = new URLSearchParams(window.location.search).get('map');
    const preloader = document.getElementById('pagePreloader');
    if (!id) {
        window.location.href = '../login/';
        return;
    }
    initPublicAccount(env, id);
    try {
        const config = await loadConfig(fetch, '../config.json');
        const api = createApi(fetch, config.API_BASE_URL);
        const map = await createMaps(api).publicMap(id);
        const images = createImageLoader(env, config.S3_BASE_URL);
        const viewer = createMapViewer(env, images, createLandmarks(api));
        document.getElementById('mapTitleInput').value = map.title;
        await viewer.show(map.id, map.imageName, new AbortController().signal);
        preloader?.classList.add('done');
    } catch (error) {
        console.error('Could not load public map', error);
        if (preloader) preloader.innerHTML = '<div class="error-msg">Loading error. Please, try again later.</div>';
    }
}

if (typeof document !== 'undefined') startPublic(globalThis);
