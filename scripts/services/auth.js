export function currentUser(token) {
    if (!token) return null;
    try {
        const base64Url = token.split('.')[1];
        const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
        const jsonPayload = decodeURIComponent(atob(base64).split('').map(function(c) {
            return '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2);
        }).join(''));

        const payload = JSON.parse(jsonPayload);
        if (payload.exp !== undefined && (!Number.isFinite(payload.exp) || payload.exp * 1000 <= Date.now())) {
            return null;
        }

        const idKey = Object.keys(payload).find(key => key.includes('nameid'));
        const userId = payload[idKey] || payload.sub || payload.id;

        const nameKey = Object.keys(payload).find(key => key.endsWith('/name'));
        const username = payload[nameKey] || payload.unique_name || payload.name || "User";
        return userId ? { userId, username } : null;
    } catch {
        return null;
    }
}

export function logout({ localStorage, window }, path) {
    localStorage.removeItem('authToken');
    window.location.href = path;
}

export function createAuth(api) {
    const post = (action, data) => api('/api/auth/' + action, { method: 'POST', data });
    return {
        login: (email, password) => post('login', { email, password }),
        register: (username, email, password) => post('register', { username, email, password }),
        resend: email => post('resend-code', { email }),
        verify: (email, code) => post('verify-code', { email, code })
    };
}
