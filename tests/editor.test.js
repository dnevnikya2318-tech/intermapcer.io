import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { setImmediate as flush } from 'node:timers/promises';

const script = readFileSync(new URL('../scripts/index.js', import.meta.url), 'utf8');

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
        async fetch(url, { method = 'GET', body, signal } = {}) {
            api.requests.set(url, signal);
            const payload = typeof body === 'string' ? JSON.parse(body) : undefined;
            calls.push([method, url, payload]);
            await api.delay?.(method, url);
            const id = url.split('/').at(-1);
            let data = maps.find(map => map.id === id);
            if (url.includes('/user/')) data = maps;
            if (url.includes('config.json')) data = { API_BASE_URL: '', S3_BASE_URL: '' };
            if (url.includes('/landmarks/map/')) data = api.points.filter(p => p.mapId === id);
            else if (url.includes('/landmarks/')) data = api.points.find(p => p.id === id);
            if (url === '/api/images/upload') data = { imageName: 'new.png', imageUrl: '/new.png' };
            if (url === '/landmarks') data = 'created';
            if (url === '/maps') data = 'created-map';
            const ok = !api.fail?.(method, url);
            if (ok && method === 'PUT') { Object.assign(data, payload); data = id; }
            return { ok, json: async () => data, blob: async () => url };
        }
    };
    const context = {
        document: Object.assign(new EventTarget(), {
            getElementById: el, createElement: () => new Element(), querySelectorAll
        }),
        window: Object.assign(new EventTarget(), { alert: msg => alerts.push(msg), location: { search: '?map=A' } }),
        localStorage: { getItem: () => 'token' }, AbortController, URLSearchParams, FormData,
        navigator: { clipboard: { writeText: async url => { links.push(url); } } },
        URL: {
            createObjectURL(blob) { const url = blob.name || blob; urls.push(url); return url; },
            revokeObjectURL(url) { revoked.push(url); }
        },
        fetch: api.fetch, setTimeout: () => {}, clearTimeout: () => {}
    };
    const state = { el, api, calls, markers, alerts, urls, revoked, document: context.document };
    runInNewContext(readFileSync(new URL('../scripts/mapImages.js', import.meta.url), 'utf8'), context);
    if (publicPage) {
        runInNewContext(readFileSync(new URL('../scripts/public.js', import.meta.url), 'utf8'), context);
        return state;
    }
    runInNewContext(script, context);
    await runInNewContext("apiBaseUrl = ''; s3BaseUrl = ''; frontBaseUrl = ''; loadMapsList('me')", context);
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
