import { imageValidationError } from '../utils/validation.js';

export function createImageUpload(api) {
    return async function upload(file, signal) {
        const message = imageValidationError(file);
        if (message) throw new Error(message);
        const data = new FormData();
        data.append('file', file);
        try {
            return await api('/api/images/upload', { method: 'POST', data, signal });
        } catch (error) {
            if (signal?.aborted) throw error;
            if (error.status === 413) throw new Error('The image must be 50 MB or smaller.', { cause: error });
            if (error.status === 415) throw new Error('Select a PNG, JPEG or WebP image with the matching file extension.', { cause: error });
            throw new Error('Image upload failed. Try again.', { cause: error });
        }
    };
}
