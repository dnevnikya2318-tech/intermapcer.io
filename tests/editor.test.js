import test from 'node:test';
import assert from 'node:assert/strict';
import { startEditor } from '../scripts/index.js';
import { startPublic } from '../scripts/public.js';
import { setImmediate as flush } from 'node:timers/promises';

class Element extends EventTarget {
    dataset = {};
    maxLength = 100;
    textContent = '';
    set innerHTML(value) { this.children = []; this.html = value; }
    get innerHTML() { return this.html; }
    appendChild(child) { child.parent = this; this.children.push(child); }
    remove() { this.parent.children = this.parent.children.filter(c => c !== this); }
    removeAttribute(key) { delete this[key]; }
    getBoundingClientRect() { return { left: 0, top: 0, width: 100, height: 100 }; }
    async decode() { if (this.src === 'broken.png') throw new Error('Bad image'); }
    style = {};
    children = [];
    value = '';
    classList = new Set();
    constructor() {
        super();
        this.classList.remove = this.classList.delete;
        this.classList.toggle = (name, force = !this.classList.has(name)) => {
            if (force) this.classList.add(name);
            else this.classList.delete(name);
            return force;
        };
    }
    append(child) { this.children.push(child); }
    focus() {}
    closest() { return null; }
    setPointerCapture() {}
    blur() {}
    setAttribute(name, value) { this[name] = value; }
    fire(type = 'click') {
        this.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), { clientX: 20, clientY: 40 }));
    }
}

async function editor(publicPage = false) {
    const elements = {};
    const el = id => elements[id] ??= new Element();
    el('deletePopupForm').reset = () => { el('confirmInput').value = ''; };
    const calls = [];
    const links = [];
    const alerts = [];
    Object.defineProperty(el('notice'), 'textContent', {
        set(message) {
            this.message = message;
            if (message && this.className === 'error') alerts.push(message);
        },
        get() { return this.message; }
    });
    const urls = [];
    const revoked = [];
    const markers = () => el('markersLayer').children.filter(child => child.className === 'marker');
    const querySelectorAll = selector => el('markersLayer').children.filter(child =>
        selector === '.marker-label' ? child.className === 'marker-label' : selector === `[data-id="${child.dataset.id}"]`);
    const maps = ['A', 'B'].map(id => ({
        id, title: id, isPublic: false, imageName: id + '.png', imagePath: '/' + id
    }));
    const api = {
        points: [],
        requests: new Map(),
        headers: new Map(),
        async fetch(url, { method = 'GET', body, signal, headers } = {}) {
            api.headers.set(url, headers);
            api.requests.set(url, signal);
            const payload = typeof body === 'string' ? JSON.parse(body) : undefined;
            calls.push([method, url, payload]);
            await api.delay?.(method, url);
            const id = url.split('/').at(-1);
            let data = maps.find(map => map.id === id);
            if (url.includes('/user/')) data = maps;
            if (url.includes('config.json')) data = { API_BASE_URL: '', S3_BASE_URL: '', FRONT_BASE_URL: '' };
            if (url.includes('/landmarks/map/')) data = api.points.filter(p => p.mapId === id);
            else if (url.includes('/landmarks/')) data = api.points.find(p => p.id === id);
            if (url === '/api/images/upload') data = { imageName: 'new.png', imageUrl: '/new.png' };
            if (url === '/landmarks') data = 'created';
            if (url === '/maps') data = 'created-map';
            const ok = !api.fail?.(method, url);
            if (ok && method === 'PUT') { Object.assign(data, payload); data = id; }
            return { ok, status: ok ? 200 : 500, json: async () => data, blob: async () => url };
        }
    };
    const storage = new Map([['authToken', 'test.' + btoa(JSON.stringify({ sub: 'me' })) + '.test']]);
    const context = {
        document: Object.assign(new EventTarget(), {
            documentElement: new Element(), getElementById: el, createElement: () => new Element(), querySelectorAll
        }),
        window: Object.assign(new EventTarget(), { alert: msg => alerts.push(msg), location: { search: '?map=A' } }),
        localStorage: { getItem: key => storage.get(key) ?? null, removeItem: key => storage.delete(key) },
        AbortController, URLSearchParams, FormData,
        navigator: { clipboard: { writeText: async url => { links.push(url); } } },
        URL: {
            createObjectURL(blob) { const url = blob.name || blob; urls.push(url); return url; },
            revokeObjectURL(url) { revoked.push(url); }
        },
        fetch: api.fetch, setTimeout: () => {}, clearTimeout: () => {}
    };
    const state = { el, api, calls, markers, alerts, urls, revoked, document: context.document };
    if (publicPage) {
        context.document.addEventListener('DOMContentLoaded', () => startPublic(context));
        return { ...state, storage, window: context.window };
    }
    await startEditor(context);
    el('mainEmblem').fire();
    await flush();
    const [a, deleteA, b, deleteB] = el('sidebarContent').children;
    const open = async item => { item.fire(); await flush(); };
    return { ...state, links, a, b, deleteA, deleteB, open };
}

test('cancel A, confirm B twice: delete only B once and keep A open', async () => {
    const { el, calls, a, open, deleteA, deleteB } = await editor();
    await open(a);
    deleteA.fire();
    el('deleteMapCancelBtn').fire();
    deleteB.fire();
    el('confirmInput').value = 'delete';
    el('confirmInput').fire('input');
    el('deletePopupForm').fire('submit');
    el('deletePopupForm').fire('submit');
    await flush();
    assert.deepEqual(calls.filter(([m]) => m === 'DELETE').map(c => c[1]), ['/maps/B']);
    assert.equal(el('mapTitleInput').value, 'A');
});

test('one toggle after opening A and B sends one update and copies one link', async () => {
    const { el, calls, links, a, b, open } = await editor();
    await open(a);
    await open(b);
    el('toggleAccess').fire();
    await flush();
    assert.deepEqual(calls.filter(([m]) => m === 'PUT').map(([, url, body]) =>
        [url, body.isPublic]), [['/maps/B', true]]);
    el('copyLinkBtn').fire();
    assert.deepEqual(links, ['/public/?map=B']);
});

test('switching to B during rename keeps both the request and its data on A', async () => {
    const { el, calls, api, a, b, open } = await editor();
    await open(a);
    const gate = Promise.withResolvers();
    api.delay = (_, url) => url === '/maps/A' ? gate.promise : undefined;
    el('mapTitleInput').value = 'New A';
    el('mapTitleForm').fire('submit');
    await open(b);
    gate.resolve();
    await flush();
    assert.deepEqual(calls.filter(([m]) => m === 'PUT'), [['PUT', '/maps/A',
        { title: 'New A', isPublic: false, imageName: 'A.png', imagePath: '/A' }]]);
    assert.equal(el('mapTitleInput').value, 'B');
});

test('a late response for A cannot replace the header of B', async () => {
    const { el, api, a, b, open } = await editor();
    const gate = Promise.withResolvers();
    api.delay = (_, url) => url === '/maps/A' ? gate.promise : undefined;
    await open(a);
    await open(b);
    gate.resolve();
    await flush();
    assert.equal(el('mapTitleInput').value, 'B');
});

test('failed publication keeps private state and ignores repeated clicks during save', async () => {
    const { el, api, a, open, calls } = await editor();
    await open(a);
    api.fail = method => method === 'PUT';
    el('toggleAccess').fire();
    el('toggleAccess').fire();
    await flush();
    assert.equal(calls.filter(([m]) => m === 'PUT').length, 1);
    assert.equal(el('toggleAccess').classList.has('is-public'), false);
    assert.equal(el('copyLinkBtn').classList.has('show'), false);
});

test('a failed delete keeps the current map and allows retry', async () => {
    const { el, api, a, open, deleteA } = await editor();
    await open(a);
    for (const fail of [true, false]) {
        api.fail = method => fail && method === 'DELETE';
        deleteA.fire();
        el('confirmInput').value = 'delete';
        el('confirmInput').fire('input');
        el('deletePopupForm').fire('submit');
        await flush();
        assert.equal(el('mapTitleInput').value, fail ? 'A' : '');
    }
});

test('reopening A waits for its pending publication after switching to B', async () => {
    const { el, api, a, b, open, calls } = await editor();
    await open(a);
    const gate = Promise.withResolvers();
    api.delay = method => method === 'PUT' ? gate.promise : undefined;
    el('toggleAccess').fire();
    await open(b);
    assert.equal(el('mapTitleInput').disabled, false);
    await open(a);
    gate.resolve();
    await flush();
    assert.deepEqual(calls.filter(([m]) => m === 'PUT').map(c => c[1]), ['/maps/A']);
    assert.equal(el('mapTitleInput').value, 'A');
    assert.equal(el('copyLinkBtn').classList.has('show'), true);
});

test('late preview of A cannot replace B or request its landmarks again', async () => {
    const { el, api, a, b, open, calls } = await editor();
    const gate = Promise.withResolvers();
    api.delay = (_, url) => url === 'A.png' ? gate.promise : undefined;
    await open(a);
    await open(b);
    gate.resolve();
    await flush();
    assert.equal(el('fullPreview').src, 'B.png');
    assert.deepEqual(calls.map(c => c[1]).filter(url => url.includes('/landmarks/')), ['/landmarks/map/B']);
});

function point(id = 'p', imageName = 'p.png') {
    return { id, mapId: 'A', title: id, description: 'text', x: 15, y: 30, size: 16,
        markType: '*', imageName, imagePath: imageName && '/' + imageName };
}

async function withPoints(...points) {
    const state = await editor();
    state.api.points = points;
    await state.open(state.a);
    return state;
}

function edit({ markers, el }, id = 'p') {
    markers().find(marker => marker.dataset.id === id).fire('contextmenu');
    el('updateLabelBtn').fire();
}

test('failed marker delete keeps both nodes and allows retry', async () => {
    const { api, el, markers, alerts } = await withPoints(point());
    markers()[0].fire('contextmenu');
    api.fail = method => method === 'DELETE';
    el('deleteLabelBtn').fire();
    await flush();
    assert.equal(el('markersLayer').children.length, 2);
    assert.equal(alerts.length, 1);
    api.fail = null;
    el('deleteLabelBtn').fire();
    await flush();
    assert.equal(markers().length, 0);
});

test('delayed delete removes the requested marker only', async () => {
    const { api, el, markers } = await withPoints(point(), point('q'));
    const gate = Promise.withResolvers();
    api.delay = m => m === 'DELETE' ? gate.promise : undefined;
    markers()[0].fire('contextmenu');
    el('deleteLabelBtn').fire();
    markers()[1].fire('contextmenu');
    gate.resolve();
    await flush();
    assert.deepEqual(markers().map(m => m.dataset.id), ['q']);
    assert.ok(el('deletePopup').classList.has('show'));
});

test('edit is locked during GET and a stale response cannot overwrite another draft', async () => {
    const state = await withPoints(point(), point('q', null));
    const { api, el } = state;
    const gate = Promise.withResolvers();
    api.delay = (_, url) => url === '/landmarks/p' ? gate.promise : undefined;
    edit(state);
    const locked = el('putLabelBtn').disabled;
    edit(state, 'q');
    await flush();
    gate.resolve();
    await flush();
    assert.equal(el('titleInput').value, 'q');
    assert.equal(locked, true);
    assert.equal(el('putLabelBtn').disabled, false);
});

test('failed marker GET never enables a save', async () => {
    const state = await withPoints(point());
    state.api.fail = (_, url) => url === '/landmarks/p';
    edit(state);
    await flush();
    assert.equal(state.alerts.length, 1);
    assert.equal(state.el('putLabelBtn').disabled, true);
});

test('image metadata survives failed preview and double submit', async () => {
    const state = await withPoints(point());
    const { el, api, calls } = state;
    api.fail = (_, url) => url === 'p.png';
    edit(state);
    await flush();
    el('putLabelBtn').fire();
    el('putLabelBtn').fire();
    await flush();
    assert.deepEqual(calls.filter(([m]) => m === 'PUT').map(c => c[2].imageName), ['p.png']);
    assert.equal(state.markers().length, 1);
});

test('explicit removal clears image metadata even if the plus icon is hidden', async () => {
    const state = await withPoints(point());
    edit(state);
    await flush();
    state.el('removeMarkImageBtn').fire();
    state.el('uploadPlusIcon').style.display = 'none';
    state.el('putLabelBtn').fire();
    await flush();
    const data = state.calls.find(([m]) => m === 'PUT')[2];
    assert.equal(data.imageName, null);
    assert.equal(data.imagePath, null);
});

test('marker loading waits for images and tolerates a failed download', async () => {
    const { el, api, a, open, markers } = await editor();
    const gate = Promise.withResolvers();
    api.points = [point(), point('q', 'bad.png')];
    api.delay = (_, url) => url === 'p.png' ? gate.promise : undefined;
    api.fail = (_, url) => url === 'bad.png';
    await open(a);
    const earlyTitle = el('mapTitleInput').value;
    gate.resolve();
    await flush();
    assert.equal(markers().length, 2);
    assert.equal(earlyTitle, '');
    assert.equal(el('mapTitleInput').value, 'A');
});

test('switch and reset release all blob URLs, including a late marker image', async () => {
    const { api, el, a, b, open, markers, urls, revoked } = await editor();
    const gate = Promise.withResolvers();
    api.points = [point()];
    api.delay = (_, url) => url === 'p.png' ? gate.promise : undefined;
    await open(a);
    await open(b);
    gate.resolve();
    await flush();
    assert.equal(markers().length, 0);
    el('resetBtn').fire();
    assert.ok(urls.length >= 2);
    assert.deepEqual(revoked.sort(), urls.sort());
});

test('public viewer keeps marker text when an image fails and releases URLs', async () => {
    const { document, api, el, markers, urls, revoked } = await editor(true);
    api.points = [point(), point('q', 'broken.png')];
    api.fail = (_, url) => url === 'p.png';
    document.dispatchEvent(new Event('DOMContentLoaded'));
    await flush();
    assert.equal(markers().length, 2);
    assert.ok(el('pagePreloader').classList.has('done'));
    assert.deepEqual(revoked.sort(), urls.sort());
});

async function selectImage(el) {
    el('markImageInput').files = [new File(['test'], 'new.png', { type: 'image/png' })];
    el('markImageInput').fire('change');
    await flush();
}

test('failed PUT preserves draft and retry does not upload the same image twice', async () => {
    const state = await withPoints(point());
    const { el, api, calls, markers, urls, revoked } = state;
    edit(state);
    await flush();
    el('titleInput').value = 'New title';
    await selectImage(el);
    api.fail = m => m === 'PUT';
    el('putLabelBtn').fire();
    await flush();
    assert.equal(el('titleInput').value, 'New title');
    assert.equal(el('putLabelBtn').disabled, false);
    assert.equal(markers().length, 1);
    api.fail = null;
    el('putLabelBtn').fire();
    await flush();
    assert.equal(calls.filter(c => c[1] === '/api/images/upload').length, 1);
    assert.deepEqual(calls.filter(c => c[0] === 'PUT').map(c => c[2].imageName), ['new.png', 'new.png']);
    assert.equal(api.points[0].title, 'New title');
    assert.equal(markers().length, 1);
    assert.deepEqual(revoked.sort(), urls.sort());
});

test('changing maps during a file upload cannot create a marker on the next map', async () => {
    const { el, api, calls, b, open } = await withPoints();
    el('fullPreview').fire('contextmenu');
    await selectImage(el);
    const gate = Promise.withResolvers();
    api.delay = (_, url) => url === '/api/images/upload' ? gate.promise : undefined;
    el('addLabelBtn').fire();
    await open(b);
    gate.resolve();
    await flush();
    assert.ok(calls.some(c => c[1] === '/api/images/upload'));
    assert.ok(!calls.some(c => c[1] === '/landmarks'));
    assert.equal(el('mapTitleInput').value, 'B');
});

test('late POST cannot render a marker on another map or clear its draft', async () => {
    const { el, api, calls, b, open, markers } = await withPoints();
    const gate = Promise.withResolvers();
    api.delay = (_, url) => url === '/landmarks' ? gate.promise : undefined;
    el('fullPreview').fire('contextmenu');
    el('titleInput').value = 'A point';
    el('addLabelBtn').fire();
    el('addLabelBtn').fire();
    await open(b);
    el('fullPreview').fire('contextmenu');
    el('titleInput').value = 'B draft';
    gate.resolve();
    await flush();
    assert.deepEqual(calls.filter(c => c[1] === '/landmarks').map(c => c[2].mapId), ['A']);
    assert.equal(markers().length, 0);
    assert.equal(el('titleInput').value, 'B draft');
});

test('failed landmark list is not presented as an empty map in either viewer', async () => {
    const state = await editor();
    state.api.fail = (_, url) => url === '/landmarks/map/A';
    await state.open(state.a);
    assert.equal(state.alerts.length, 1);
    assert.equal(state.el('viewArea').style.display, 'none');
    const viewer = await editor(true);
    viewer.api.fail = state.api.fail;
    viewer.document.dispatchEvent(new Event('DOMContentLoaded'));
    await flush();
    assert.match(viewer.el('pagePreloader').innerHTML, /Loading error/);
});

test('late map creation does not replace a map selected while uploading', async () => {
    const { el, api, b, open, calls } = await editor();
    const gate = Promise.withResolvers();
    api.delay = (_, url) => url === '/maps' ? gate.promise : undefined;
    el('fileInput').files = [new File(['test'], 'map.png')];
    el('fileInput').fire('change');
    el('fileInput').fire('change');
    await open(b);
    gate.resolve();
    await flush();
    assert.equal(calls.filter(c => c[1] === '/maps').length, 1);
    assert.equal(el('mapTitleInput').value, 'B');
    assert.equal(el('dropArea').inert, false);
});

test('reopening a map waits for the pending marker update', async () => {
    const state = await withPoints(point());
    const { el, api, a, b, open, calls } = state;
    const gate = Promise.withResolvers();
    api.delay = m => m === 'PUT' ? gate.promise : undefined;
    edit(state);
    await flush();
    el('titleInput').value = 'Saved title';
    el('putLabelBtn').fire();
    await open(b);
    await open(a);
    const beforeSave = calls.filter(c => c[1] === '/landmarks/map/A').length;
    gate.resolve();
    await flush();
    assert.equal(beforeSave, 1);
    assert.equal(el('markersLayer').children.length, 2);
    assert.equal(el('markersLayer').children[1].children[0].textContent, 'Saved title');
});

test('switching maps aborts a pending list and ignores its late response', async () => {
    const { api, a, b, open, markers, calls, el } = await editor();
    const gate = Promise.withResolvers();
    api.points = [point()];
    api.delay = (_, url) => url === '/landmarks/map/A' ? gate.promise : undefined;
    await open(a);
    await open(b);
    const aborted = api.requests.get('/landmarks/map/A').aborted;
    gate.resolve();
    await flush();
    assert.ok(aborted);
    assert.equal(markers().length, 0);
    assert.equal(el('mapTitleInput').value, 'B');
    assert.ok(!calls.some(c => c[1] === 'p.png'));
});

test('public account links the signed-in name to home and logs out to login', async () => {
    const { document, el, storage, window, api } = await editor(true);
    const claims = { nameid: 'me', unique_name: 'Антон', exp: Math.floor(Date.now() / 1000) + 600 };
    storage.set('authToken', 'test.' + Buffer.from(JSON.stringify(claims)).toString('base64url') + '.test');
    document.dispatchEvent(new Event('DOMContentLoaded'));
    await flush();
    assert.equal(el('userName').textContent, 'Антон');
    assert.equal(el('userName').href, '../');
    assert.equal(el('userName').title, 'Go to home page');
    assert.equal(el('logoutBtn').textContent, 'Log Out');
    assert.equal(el('loginBtn').hidden, true);
    for (const headers of api.headers.values()) assert.equal(headers?.Authorization, undefined);
    el('logoutBtn').fire();
    assert.equal(storage.has('authToken'), false);
    assert.equal(window.location.href, '../login/');
    window.dispatchEvent(new Event('pageshow'));
    assert.equal(el('userName').textContent, 'Reader');
    assert.equal(el('userName').href, undefined);
    assert.equal(el('userName').title, undefined);
    assert.equal(el('loginBtn').hidden, false);
});

test('public guests and malformed or expired sessions can read and open registration', async () => {
    const expired = 'test.' + btoa(JSON.stringify({ sub: 'me', name: 'Old', exp: 1 })) + '.test';
    for (const token of [null, 'invalid', expired]) {
        const { document, el, storage, window } = await editor(true);
        if (token) storage.set('authToken', token);
        else storage.clear();
        document.dispatchEvent(new Event('DOMContentLoaded'));
        await flush();
        assert.ok(el('pagePreloader').classList.has('done'));
        assert.equal(el('userName').textContent, 'Reader');
        assert.equal(el('userName').href, undefined);
        assert.equal(el('logoutBtn').textContent, 'Register');
        assert.equal(el('loginBtn').hidden, false);
        assert.equal(el('loginBtn').href, '../login/?returnMap=A');
        el('logoutBtn').fire();
        assert.equal(window.location.href, '../login/?mode=register&returnMap=A');
    }
});

test('public viewer displays labels without editor controls or credentials', async () => {
    const { api, document, markers, el } = await editor(true);
    api.points = [point()];
    document.dispatchEvent(new Event('DOMContentLoaded'));
    await flush();
    const marker = markers()[0];
    marker.fire();
    assert.equal(el('markersLayer').children[1].style.display, 'flex');
    marker.fire('contextmenu');
    assert.equal(el('deletePopup').classList.has('show'), false);
    assert.ok(api.headers.has('/maps/public/A'));
    for (const headers of api.headers.values()) assert.equal(headers?.Authorization, undefined);
});

test('editor sends the token only to its API and reloads the sidebar without duplicates', async () => {
    const { el, api, a, open } = await editor();
    await open(a);
    el('mainEmblem').fire();
    el('mainEmblem').fire();
    await flush();
    assert.equal(el('sidebarContent').children.length, 4);
    assert.match(api.headers.get('/maps/A').Authorization, /^Bearer test\./);
    assert.equal(api.headers.get('A.png').Authorization, undefined);
});

function key(target, key) {
    target.dispatchEvent(Object.assign(new Event('keydown', { cancelable: true }), { key }));
}

test('map loading and title saving announce progress and release controls', async () => {
    const { api, el, a, open } = await editor();
    const load = Promise.withResolvers();
    api.delay = (_, url) => url === 'A.png' ? load.promise : undefined;
    await open(a);
    assert.match(el('activity').textContent, /Loading map/);
    load.resolve();
    await flush();
    assert.equal(el('activity').textContent, '');
    const save = Promise.withResolvers();
    api.delay = method => method === 'PUT' ? save.promise : undefined;
    el('mapTitleInput').value = 'New title';
    el('mapTitleForm').fire('submit');
    assert.equal(el('mapTitleSubmit').disabled, true);
    assert.equal(el('toggleAccess').disabled, true);
    save.resolve();
    await flush();
    assert.equal(el('mapTitleSubmit').disabled, false);
    assert.equal(el('activity').textContent, '');
    assert.equal(el('notice').textContent, 'Title saved');
});

test('named deletion dialog and sidebar close on Escape without a DELETE', async () => {
    const { el, a, open, document, calls } = await editor();
    await open(a);
    el('mainEmblem').fire();
    await flush();
    const [active, , , removeB] = el('sidebarContent').children;
    assert.equal(active['aria-current'], 'true');
    removeB.fire();
    assert.equal(el('deleteMapName').textContent, 'B');
    assert.equal(el('root').inert, true);
    key(document, 'Escape');
    assert.equal(el('root').inert, false);
    assert.equal(el('deletePopupOverlay').inert, true);
    el('mainEmblem').fire();
    key(document, 'Escape');
    assert.equal(el('sidebar').inert, true);
    assert.ok(!calls.some(([method]) => method === 'DELETE'));
});

test('keyboard placement opens the editor and Escape cancels the draft', async () => {
    const { el, document, calls } = await withPoints();
    el('placePoint').fire();
    assert.equal(el('placePoint')['aria-pressed'], 'true');
    key(el('mapViewport'), 'Enter');
    assert.ok(el('labelPopup').classList.has('show'));
    key(document, 'Escape');
    assert.equal(el('labelPopup').classList.has('show'), false);
    assert.equal(el('placePoint')['aria-pressed'], 'false');
    assert.ok(!calls.some(([method]) => method === 'POST'));
});

test('zoom buttons, keyboard and wheel preserve marker coordinates and reset on map change', async () => {
    const { el, b, open, markers } = await withPoints(point());
    el('zoomIn').fire();
    assert.equal(el('imageWrapper').style.width, '125%');
    assert.equal(markers()[0].style.left, '15%');
    key(el('mapViewport'), '-');
    assert.equal(el('zoomReset').textContent, '100%');
    const wheel = Object.assign(new Event('wheel', { cancelable: true }), { deltaY: -120, clientX: 40, clientY: 40 });
    el('mapViewport').dispatchEvent(wheel);
    assert.ok(wheel.defaultPrevented);
    assert.equal(el('zoomReset').textContent, '115%');
    await open(b);
    assert.equal(el('zoomReset').textContent, '100%');
    assert.equal(el('zoomOut').disabled, true);
});

function mockFullscreen(document) {
    document.documentElement.requestFullscreen = async () => {
        document.fullscreenElement = document.documentElement;
        document.dispatchEvent(new Event('fullscreenchange'));
    };
    document.exitFullscreen = async () => {
        document.fullscreenElement = null;
        document.dispatchEvent(new Event('fullscreenchange'));
    };
}

test('fullscreen toggles without resetting the map or zoom and follows browser exit', async () => {
    const { document, el } = await withPoints(point());
    mockFullscreen(document);
    el('zoomIn').fire();
    const button = el('fullscreenBtn');
    button.fire();
    await flush();
    assert.equal(document.fullscreenElement, document.documentElement);
    assert.ok(el('root').classList.has('map-fullscreen'));
    assert.equal(button['aria-label'], 'Exit fullscreen');
    button.fire();
    await flush();
    assert.equal(document.fullscreenElement, null);
    assert.equal(el('zoomReset').textContent, '125%');
    assert.equal(el('viewArea').style.display, 'block');
    button.fire();
    await flush();
    await document.exitFullscreen();
    assert.equal(button['aria-label'], 'Enter fullscreen');
    assert.ok(!el('root').classList.has('map-fullscreen'));
});

test('F toggles fullscreen on both pages and updates the tooltip', async () => {
    for (const publicPage of [false, true]) {
        const { document, el, open, a } = await editor(publicPage);
        mockFullscreen(document);
        if (publicPage) {
            document.dispatchEvent(new Event('DOMContentLoaded'));
            await flush();
        } else {
            await open(a);
        }
        key(document, 'f');
        await flush();
        assert.equal(document.fullscreenElement, document.documentElement);
        assert.equal(el('fullscreenBtn').title, 'Exit fullscreen (F)');
        key(document, 'F');
        await flush();
        assert.equal(document.fullscreenElement, null);
        assert.equal(el('fullscreenBtn').title, 'Enter fullscreen (F)');
    }
});

test('fullscreen shortcut requires an open map and ignores repeats, typing and browser shortcuts', async () => {
    const { document, el, open, a } = await editor();
    const press = options => document.dispatchEvent(Object.assign(new Event('keydown'), { key: 'f', ...options }));
    press();
    assert.ok(!el('root').classList.has('map-fullscreen'));
    await open(a);
    for (const flag of ['ctrlKey', 'metaKey', 'altKey', 'repeat', 'isComposing']) {
        press({ [flag]: true });
        assert.ok(!el('root').classList.has('map-fullscreen'));
    }
    document.closest = () => el('titleInput');
    press();
    assert.ok(!el('root').classList.has('map-fullscreen'));
    delete document.closest;
    press({ key: 'а', code: 'KeyF' });
    await flush();
    assert.ok(el('root').classList.has('map-fullscreen'));
    el('resetBtn').fire();
    press();
    assert.ok(!el('root').classList.has('map-fullscreen'));
});

test('fullscreen controls hide after three idle seconds and wake without changing zoom', async t => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const { el, document } = await withPoints();
    mockFullscreen(document);
    const hidden = () => el('root').classList.has('controls-hidden');
    el('zoomIn').fire();
    el('fullscreenBtn').fire();
    await flush();
    t.mock.timers.tick(2999);
    assert.equal(hidden(), false);
    document.dispatchEvent(new Event('pointermove'));
    t.mock.timers.tick(2999);
    assert.equal(hidden(), false);
    t.mock.timers.tick(1);
    assert.equal(hidden(), true);
    for (const type of ['pointermove', 'pointerdown', 'keydown', 'wheel']) {
        document.dispatchEvent(new Event(type));
        assert.equal(hidden(), false);
        t.mock.timers.tick(3000);
        assert.equal(hidden(), true);
    }
    assert.equal(el('zoomReset').textContent, '125%');
    await document.exitFullscreen();
    assert.equal(hidden(), false);
    document.dispatchEvent(new Event('pointermove'));
    t.mock.timers.tick(4000);
    assert.equal(hidden(), false);
});

test('mouse over fullscreen controls prevents hiding until three seconds after leaving', async t => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const { el, document } = await withPoints();
    const hidden = () => el('root').classList.has('controls-hidden');
    const move = y => document.dispatchEvent(Object.assign(new Event('pointermove'), {
        pointerType: 'mouse', clientX: 50, clientY: y
    }));
    el('fullscreenBtn').fire();
    await flush();
    move(20);
    t.mock.timers.tick(6000);
    assert.equal(hidden(), false);
    document.dispatchEvent(new Event('wheel'));
    t.mock.timers.tick(3000);
    assert.equal(hidden(), false);
    move(150);
    t.mock.timers.tick(2999);
    assert.equal(hidden(), false);
    t.mock.timers.tick(1);
    assert.equal(hidden(), true);
    move(20);
    t.mock.timers.tick(4000);
    assert.equal(hidden(), false);
    document.dispatchEvent(Object.assign(new Event('pointerleave'), { pointerType: 'mouse' }));
    t.mock.timers.tick(3000);
    assert.equal(hidden(), true);
    key(document, 'Escape');
});

test('public viewer cancels the idle timer on leaving in-tab fullscreen', async t => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const { el, document } = await editor(true);
    document.dispatchEvent(new Event('DOMContentLoaded'));
    await flush();
    el('fullscreenBtn').fire();
    await flush();
    t.mock.timers.tick(3000);
    assert.ok(el('root').classList.has('controls-hidden'));
    document.dispatchEvent(Object.assign(new Event('pointerdown'), { pointerType: 'touch' }));
    assert.ok(!el('root').classList.has('controls-hidden'));
    key(document, 'Escape');
    t.mock.timers.tick(3000);
    assert.ok(!el('root').classList.has('controls-hidden'));
});

test('reset exits fullscreen even when the browser is still entering it', async () => {
    for (const delayed of [false, true]) {
        const { document, el } = await withPoints();
        mockFullscreen(document);
        const gate = Promise.withResolvers();
        const page = document.documentElement;
        const enter = page.requestFullscreen.bind(page);
        if (delayed) page.requestFullscreen = () => gate.promise.then(enter);
        el('fullscreenBtn').fire();
        await flush();
        el('resetBtn').fire();
        gate.resolve();
        await flush();
        assert.equal(document.fullscreenElement, null);
        assert.ok(!el('root').classList.has('map-fullscreen'));
        assert.equal(el('viewArea').style.display, 'none');
        assert.equal(el('dropArea').style.display, 'flex');
    }
});

test('public viewer falls back to in-tab fullscreen and Escape restores normal layout', async () => {
    const { document, el } = await editor(true);
    document.documentElement = { async requestFullscreen() { throw new Error('Unavailable'); } };
    document.dispatchEvent(new Event('DOMContentLoaded'));
    await flush();
    el('fullscreenBtn').fire();
    await flush();
    assert.ok(el('root').classList.has('map-fullscreen'));
    key(document, 'Escape');
    assert.ok(!el('root').classList.has('map-fullscreen'));
});

test('wheel at either zoom limit cannot scroll the map or the page', async () => {
    const { el } = await withPoints();
    const viewport = el('mapViewport');
    function checkLimit(deltaY, expectedZoom) {
        viewport.scrollTop = 90;
        const event = Object.assign(new Event('wheel', { cancelable: true }), { deltaY, clientX: 40, clientY: 40 });
        viewport.dispatchEvent(event);
        assert.ok(event.defaultPrevented);
        assert.equal(viewport.scrollTop, 90);
        assert.equal(el('zoomReset').textContent, expectedZoom);
    }
    checkLimit(120, '100%');
    for (let i = 0; i < 8; i++) el('zoomIn').fire();
    checkLimit(-120, '500%');
});

test('left drag pans the map until release without placing a point', async () => {
    const { el } = await withPoints();
    const image = el('fullPreview');
    const viewport = el('mapViewport');
    const pointer = (type, clientX, clientY) => image.dispatchEvent(Object.assign(new Event(type),
        { button: 0, pointerType: 'mouse', pointerId: 1, clientX, clientY }));
    el('zoomIn').fire();
    el('placePoint').fire();
    viewport.scrollLeft = 100;
    viewport.scrollTop = 100;
    pointer('pointerdown', 70, 50);
    pointer('pointermove', 40, 30);
    assert.deepEqual([viewport.scrollLeft, viewport.scrollTop], [130, 120]);
    pointer('pointermove', 50, 45);
    pointer('pointerup', 50, 45);
    pointer('pointermove', 80, 90);
    image.fire();
    assert.deepEqual([viewport.scrollLeft, viewport.scrollTop], [120, 105]);
    assert.ok(!el('labelPopup').classList.has('show'));
});

test('pinch zoom uses both pointers and does not create a point during the gesture', async () => {
    const { el } = await withPoints();
    const image = el('fullPreview');
    const pointer = (type, pointerId, clientX) => image.dispatchEvent(Object.assign(new Event(type),
        { button: 0, pointerId, clientX, clientY: 40 }));
    el('placePoint').fire();
    pointer('pointerdown', 1, 10);
    pointer('pointerdown', 2, 30);
    pointer('pointermove', 2, 50);
    pointer('pointerup', 2, 50);
    pointer('pointerup', 1, 10);
    image.fire();
    assert.equal(el('zoomReset').textContent, '200%');
    assert.ok(!el('labelPopup').classList.has('show'));
});
