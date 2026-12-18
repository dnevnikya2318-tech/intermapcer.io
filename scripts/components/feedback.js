export function createFeedback({ document, setTimeout, clearTimeout }) {
    const notice = document.getElementById('notice');
    const activity = document.getElementById('activity');
    const tasks = new Set();
    let timer;

    function notify(message, type = 'success') {
        clearTimeout(timer);
        notice.className = type;
        notice.textContent = message;
        timer = setTimeout(() => { notice.textContent = ''; }, type === 'error' ? 6500 : 3000);
        timer?.unref?.();
    }

    function start(message, signal) {
        const task = { message };
        tasks.add(task);
        activity.textContent = message;
        function finish() {
            signal?.removeEventListener('abort', finish);
            tasks.delete(task);
            activity.textContent = [...tasks].at(-1)?.message ?? '';
        }
        signal?.addEventListener('abort', finish, { once: true });
        return finish;
    }

    return { start, notify, error: message => notify(message, 'error') };
}
