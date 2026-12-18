import { createFeedback } from './components/feedback.js';
import { createApi, loadConfig } from './services/api.js';
import { currentUser, logout } from './services/auth.js';
import { createMaps } from './services/maps.js';
import { createLandmarks } from './services/landmarks.js';
import { createImageUpload } from './services/images.js';
import { createImageLoader } from './utils/imageLoader.js';
import { createMapState } from './state/mapState.js';
import { createMapViewer } from './components/mapViewer.js';
import { createMapHeader } from './components/mapHeader.js';
import { initMarkerPopup } from './components/popup.js';
import { initMapUpload } from './components/mapUpload.js';
import { initSidebar } from './components/sidebar.js';

export async function startEditor(env) {
    const { document, localStorage, fetch } = env;
    const token = localStorage.getItem('authToken');
    const user = currentUser(token);
    const signOut = () => logout(env, 'login/');
    if (!user) return signOut();
    document.getElementById('userInfo').innerText = `You are: ${user.username}`;
    document.getElementById('logoutBtn').addEventListener('click', signOut);

    const feedback = createFeedback(env);
    let config;
    try {
        config = await loadConfig(fetch, './config.json');
    } catch (error) {
        console.error(error);
        feedback.error('Could not load configuration. Please reload the page.');
        return;
    }

    const api = createApi(fetch, config.API_BASE_URL, token);
    const maps = createMaps(api);
    const landmarks = createLandmarks(api);
    const upload = createImageUpload(api);
    const images = createImageLoader(env, config.S3_BASE_URL);
    const state = createMapState();
    const viewer = createMapViewer(env, images, landmarks);
    const header = createMapHeader(env, maps, config.FRONT_BASE_URL, feedback);
    const viewArea = document.getElementById('viewArea');
    const main = document.getElementById('main');
    const mainTitle = document.getElementById('mainTitle');
    const dropArea = document.getElementById('dropArea');

    function resetMap() {
        state.select(null);
        main.classList.remove('viewing');
        viewer.clear();
        header.clear();
        viewArea.style.display = 'none';
        mainTitle.style.display = 'block';
        dropArea.style.display = 'flex';
    }

    async function openMap(id, imageName) {
        const signal = state.select(id);
        header.clear();
        viewer.clear();
        viewArea.style.display = 'none';
        const finish = feedback.start('Loading map and images…', signal);
        try {
            await state.waitForWrites(id);
            if (signal.aborted) return;
            await viewer.show(id, imageName, signal);
            if (signal.aborted) return;
            mainTitle.style.display = 'none';
            main.classList.add('viewing');
            dropArea.style.display = 'none';
            viewArea.style.display = 'block';
            await header.load(id, signal);
        } catch (error) {
            if (signal.aborted) return;
            resetMap();
            throw error;
        } finally {
            finish();
        }
    }

    initMarkerPopup(env, { feedback, state, viewer, landmarks, images, uploadImage: upload });
    initMapUpload(document, { feedback, state, maps, upload, openMap });
    initSidebar(env, { feedback, userId: user.userId, state, maps, openMap, resetMap });
    document.getElementById('resetBtn').addEventListener('click', resetMap);
}

if (typeof document !== 'undefined') startEditor(globalThis);
