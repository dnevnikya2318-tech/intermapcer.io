import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as flush } from 'node:timers/promises';
import { startLogin } from '../scripts/login.js';
import { startEditor } from '../scripts/index.js';
import { currentUser } from '../scripts/services/auth.js';

function loginPage(search = '') {
    const nodes = {};
    const el = id => nodes[id] ??= Object.assign(new EventTarget(), {
        value: '', style: {}, classList: new Set(), reset() {}, focus() {}
    });
    const requests = [];
    const storage = new Map();
    const location = { search };
    const replies = [];
    startLogin({
        document: { getElementById: el },
        window: { location, alert() {} },
        localStorage: { setItem: (key, value) => storage.set(key, value) },
        async fetch(url, options) {
            if (url === '../config.json') return Response.json({ API_BASE_URL: '/server' });
            requests.push({ url, ...options, body: JSON.parse(options.body) });
            return replies.shift();
        }
    });
    async function fire(id, type = 'submit') {
        el(id).dispatchEvent(new Event(type));
        await flush();
    }
    return { el, fire, requests, storage, location, replies };
}

test('only the registration link opens the sign-up form immediately', () => {
    const registration = loginPage('?mode=register').el('container');
    assert.equal(registration.hidden, false);
    assert.ok(registration.classList.has('active'));
    assert.ok(!loginPage().el('container').classList.has('active'));
});

test('login submitted during config loading uses the configured API and saves the session', async () => {
    const { el, fire, requests, storage, location, replies } = loginPage();
    el('emailLogin').value = 'user@example.org';
    el('passwordLogin').value = 'sample';
    replies.push(Response.json({ token: 'session' }));
    await fire('loginForm');
    assert.equal(requests[0].url, '/server/api/auth/login');
    assert.equal(requests[0].method, 'POST');
    assert.equal(requests[0].headers.Authorization, undefined);
    assert.deepEqual(requests[0].body, { email: 'user@example.org', password: 'sample' });
    assert.equal(storage.get('authToken'), 'session');
    assert.equal(location.href, '../');
});

test('login returns to the selected public map after a failed attempt', async () => {
    const { fire, location, replies, storage } = loginPage('?returnMap=map-B');
    replies.push(new Response('Invalid credentials', { status: 401 }), Response.json({ token: 'session' }));
    await fire('loginForm');
    assert.equal(location.href, undefined);
    await fire('loginForm');
    assert.equal(storage.get('authToken'), 'session');
    assert.equal(location.href, '../public/?map=map-B');
});

test('registration returns to the public map only after email verification', async () => {
    const { fire, location, replies, storage } = loginPage('?mode=register&returnMap=map-A');
    replies.push(Response.json({ message: 'Check email' }), Response.json({ token: 'verified', message: 'OK' }));
    await fire('registerForm');
    assert.equal(location.href, undefined);
    await fire('verificationForm');
    assert.equal(storage.get('authToken'), 'verified');
    assert.equal(location.href, '../public/?map=map-A');
});

test('the return parameter is a map ID, never a redirect destination', async () => {
    const { fire, location, replies } = loginPage('?returnMap=https%3A%2F%2Fexample.org%2F%3Fx%3D1%26y%3D2');
    replies.push(Response.json({ token: 'session' }));
    await fire('loginForm');
    assert.equal(location.href, '../public/?map=https%3A%2F%2Fexample.org%2F%3Fx%3D1%26y%3D2');
});

test('login ignores duplicate submits and unlocks after a rejected request', async () => {
    const { el, fire, requests, replies } = loginPage();
    const pending = Promise.withResolvers();
    replies.push(pending.promise);
    await fire('loginForm');
    assert.equal(el('loginForm').inert, true);
    await fire('loginForm');
    assert.equal(requests.length, 1);
    pending.resolve(new Response('Invalid credentials', { status: 401 }));
    await flush();
    assert.equal(el('loginForm').inert, false);
    assert.equal(el('messageLogin').innerText, 'Invalid credentials');
});

test('unconfirmed login supports resending and verifying a code', async () => {
    const { el, fire, requests, storage, replies } = loginPage();
    el('emailLogin').value = 'user@example.org';
    replies.push(Response.json({ code: 'email_not_confirmed' }, { status: 401 }),
        Response.json({ message: 'Sent', retryAfterSeconds: 0 }),
        Response.json({ token: 'verified', message: 'Confirmed' }));
    await fire('loginForm');
    assert.equal(el('verificationForm').style.display, 'flex');
    assert.equal(storage.size, 0);
    await fire('resendCode', 'click');
    assert.equal(requests[1].url, '/server/api/auth/resend-code');
    el('verificationInput').value = '123456';
    await fire('verificationForm');
    assert.equal(requests[2].url, '/server/api/auth/verify-code');
    assert.deepEqual(requests[2].body, { email: 'user@example.org', code: '123456' });
    assert.equal(storage.get('authToken'), 'verified');
});

test('registration displays a plain text server error and allows retry', async () => {
    const { el, fire, replies, requests } = loginPage();
    replies.push(new Response('Username taken', { status: 400 }), Response.json({ message: 'Check email' }));
    el('usernameRegister').value = ' User ';
    await fire('registerForm');
    assert.equal(requests[0].url, '/server/api/auth/register');
    assert.equal(requests[0].body.username, 'User');
    assert.equal(el('messageRegister').innerText, 'Username taken');
    await fire('registerForm');
    assert.equal(el('verificationForm').style.display, 'flex');
});

test('editor reads .NET name claims and handles a malformed session before requesting data', async () => {
    const claims = { 'claims/nameidentifier': 'me', 'claims/name': 'Антон' };
    const encoded = Buffer.from(JSON.stringify(claims)).toString('base64url');
    assert.deepEqual(currentUser('test.' + encoded + '.test'), { userId: 'me', username: 'Антон' });
    const location = {};
    const session = new Map([['authToken', 'invalid']]);
    await startEditor({
        window: { location },
        localStorage: { getItem: key => session.get(key), removeItem: key => session.delete(key) }
    });
    assert.equal(session.size, 0);
    assert.equal(location.href, 'login/');
});
