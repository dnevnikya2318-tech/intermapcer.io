export async function loadConfig(fetch, path) {
    const response = await fetch(path);
    if (!response.ok) throw new Error('Failed to load configuration');
    return response.json();
}

export class ApiError extends Error {
    constructor(status, details) {
        super(details?.message || (typeof details === 'string' && details) || `Request failed: ${status}`);
        this.status = status;
        this.details = details;
    }
}

export function createApi(fetch, baseUrl, token) {
    return async function request(path, { method = 'GET', data, signal } = {}) {
        const headers = {
            'bypass-tunnel-reminder': 'true',
            'tuna-skip-browser-warning': 'true'
        };
        if (token) headers.Authorization = `Bearer ${token}`;
        let body = data;
        if (data !== undefined && !(data instanceof FormData)) {
            headers['Content-Type'] = 'application/json';
            body = JSON.stringify(data);
        }
        const response = await fetch(baseUrl + path, { method, headers, body, signal });
        if (!response.ok) {
            const json = response.headers?.get('content-type')?.includes('json');
            let details;
            try {
                details = json ? await response.json() : await response.text?.();
            } catch {
                // Keep the HTTP status when an error body cannot be decoded.
            }
            throw new ApiError(response.status, details);
        }
        if (response.status !== 204 && method !== 'DELETE') return response.json();
    };
}
