const idleDelay = 3000;
const activityEvents = ['pointermove', 'pointerdown', 'wheel', 'keydown', 'focusin'];

export function initMapFullscreen(document, isMapReady) {
    const root = document.getElementById('root');
    const controls = document.getElementById('mapControls');
    const button = document.getElementById('fullscreenBtn');
    // Keep progress and notifications (siblings of #root) visible above the map.
    const page = document.documentElement;
    let active = false;
    let native = false;
    let idleTimer;
    let mouse;

    function hideIfIdle() {
        // Gaps between buttons pass pointer events through to the map.
        if (mouse) {
            const { left, top, width, height } = controls.getBoundingClientRect();
            if (mouse.x >= left && mouse.x < left + width &&
                mouse.y >= top && mouse.y < top + height) return;
        }
        root.classList.add('controls-hidden');
    }

    function showControls(event) {
        if (event?.pointerType === 'mouse') {
            mouse = { x: event.clientX, y: event.clientY };
        } else if (event?.pointerType || !active) {
            mouse = null;
        }
        clearTimeout(idleTimer);
        root.classList.remove('controls-hidden');
        if (active) idleTimer = setTimeout(hideIfIdle, idleDelay);
    }

    document.addEventListener('pointerleave', event => {
        if (!active || event.pointerType !== 'mouse') return;
        mouse = null;
        showControls();
    });

    function render(enabled) {
        active = enabled;
        for (const type of activityEvents) {
            if (enabled) document.addEventListener(type, showControls, { capture: true, passive: true });
            else document.removeEventListener(type, showControls, true);
        }
        showControls();
        root.classList.toggle('map-fullscreen', enabled);
        const label = enabled ? 'Exit fullscreen' : 'Enter fullscreen';
        button.title = label + ' (F)';
        button.setAttribute('aria-label', label);
    }

    async function exit() {
        if (!active && !native) return;
        render(false);
        if (!native) return;
        native = false;
        if (document.fullscreenElement === page) {
            try {
                await document.exitFullscreen();
            } catch (error) {
                console.warn('Could not exit browser fullscreen', error);
            }
        }
    }

    async function enter() {
        render(true);
        if (!page?.requestFullscreen || document.fullscreenEnabled === false || document.fullscreenElement) return;
        try {
            await page.requestFullscreen();
            native = document.fullscreenElement === page;
            // The map may have been reset while the browser was switching modes.
            if (!active) await exit();
        } catch {
            // The in-tab layout still works when browser fullscreen is unavailable.
        }
    }

    async function toggle() {
        if (button.disabled || !isMapReady() || button.closest('[inert]')) return;
        button.disabled = true;
        try {
            if (active) await exit();
            else await enter();
        } finally {
            button.disabled = false;
        }
    }

    button.addEventListener('click', toggle);
    document.addEventListener('fullscreenchange', () => {
        if (native && document.fullscreenElement !== page) {
            native = false;
            render(false);
        }
    });
    document.addEventListener('keydown', event => {
        if (event.defaultPrevented) return;
        if (active && event.key === 'Escape') {
            event.preventDefault();
            exit();
            return;
        }
        if (event.code !== 'KeyF' && event.key !== 'f' && event.key !== 'F') return;
        if (event.repeat || event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;
        if (event.target.isContentEditable || event.target.closest?.('input, textarea, select')) return;
        toggle();
    });
    return { exit };
}
