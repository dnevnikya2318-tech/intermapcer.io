const maxImageBytes = 50_000_000;

export function imageValidationError(file) {
    if (file.size === 0) return 'Select a non-empty image.';
    if (file.size > maxImageBytes) return 'The image must be 50 MB or smaller.';
    if (!/\.(png|jpe?g|webp)$/i.test(file.name)) return 'Select a PNG, JPEG or WebP image.';
    return '';
}
