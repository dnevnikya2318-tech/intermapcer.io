import { createFeedback } from './components/feedback.js';
import { createApi, loadConfig } from './services/api.js';
import { createAuth } from './services/auth.js';

export function startLogin({ document, window, localStorage, fetch }) {
    const feedback = createFeedback({ document, setTimeout, clearTimeout });
    const ready = loadConfig(fetch, '../config.json')
        .then(config => createApi(fetch, config.API_BASE_URL));
    ready.catch(() => feedback.error('Could not load configuration. Please reload the page.'));
    const auth = createAuth((path, options) => ready.then(request => request(path, options)));
    const container = document.getElementById('container');
    const registerBtn = document.getElementById('register');
    const loginBtn = document.getElementById('login');
    const verificationForm = document.getElementById('verificationForm');
    const verificationInput = document.getElementById('verificationInput');
    const verificationMessage = document.getElementById('verificationMessage');
    const resendCodeBtn = document.getElementById('resendCode');
    const registerForm = document.getElementById('registerForm');

    const params = new URLSearchParams(window.location.search);
    const returnMap = params.get('returnMap');
    if (params.get('mode') === 'register') {
        container.classList.add('active');
        container.classList.add('initial-registration');
    }
    container.hidden = false;

    function finishLogin(token) {
        localStorage.setItem('authToken', token);
        window.location.href = returnMap ? `../public/?map=${encodeURIComponent(returnMap)}` : '../';
    }

    let currEmail = null;

    let resendTimer = null;

    function lock(form, locked) {
        form.inert = locked;
        const button = form.querySelector?.('[type="submit"]');
        if (button) button.disabled = locked;
    }

    function setResendCooldown(seconds = 0) {
        clearInterval(resendTimer);
        const availableAt = Date.now() + seconds * 1000;

        function updateButton() {
            const remaining = Math.max(0, Math.ceil((availableAt - Date.now()) / 1000));
            resendCodeBtn.disabled = remaining > 0;
            resendCodeBtn.textContent = remaining > 0 ? `Resend code (${remaining}s)` : 'Resend code';
            if (remaining === 0) {
                clearInterval(resendTimer);
            }
        }

        if (seconds > 0) {
            resendTimer = setInterval(updateButton, 1000);
        }
        updateButton();
    }

    function showVerification(email, message, retryAfterSeconds) {
        currEmail = email;
        verificationForm.reset();
        verificationMessage.textContent = message;
        setResendCooldown(retryAfterSeconds);
        registerForm.style.display = 'none';
        verificationForm.style.display = 'flex';
        container.classList.add('active');
        verificationInput.focus();
    }

    registerBtn.addEventListener('click', () => {
        container.classList.add("active");
    });

    loginBtn.addEventListener('click', () => {
        container.classList.remove('initial-registration');
        container.classList.remove('active');
        currEmail = null;
        setResendCooldown();
        verificationForm.style.display = 'none';
        registerForm.style.display = 'flex';
    });

    document.getElementById('loginForm').addEventListener('submit', async (e) => {
        e.preventDefault();
        const form = e.currentTarget;
        if (form.inert) return;

        const emailLogin = document.getElementById('emailLogin').value;
        const passwordLogin = document.getElementById('passwordLogin').value;
        const messageElement = document.getElementById('messageLogin');

        lock(form, true);
        try {
            const data = await auth.login(emailLogin, passwordLogin);
            messageElement.style.color = 'green';
            messageElement.innerText = 'Login successful!';

            finishLogin(data.token);
        } catch (error) {
            if (error.status === 401 && error.details?.code === 'email_not_confirmed') {
                document.getElementById('loginForm').reset();
                messageElement.textContent = '';
                showVerification(emailLogin, 'Enter your verification code or request a new one.');
                return;
            }
            messageElement.innerText = error.status === 401 ? 'Invalid credentials' : error.message;
        } finally {
            lock(form, false);
        }
    });

    registerForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const form = e.currentTarget;
        if (form.inert) return;

        const usernameInput = document.getElementById('usernameRegister').value.trim();
        const emailInput = document.getElementById('emailRegister').value;
        const passwordInput = document.getElementById('passwordRegister').value;
        const confirmPasswordInput = document.getElementById('confirmPassword').value;
        const messageElement = document.getElementById('messageRegister');

        // Первичная проверка совпадения паролей на клиенте
        if (passwordInput !== confirmPasswordInput) {
            messageElement.innerText = 'Passwords do not match!';
            return;
        }

        lock(form, true);
        try {
            const data = await auth.register(usernameInput, emailInput, passwordInput);
            registerForm.reset();
            showVerification(emailInput, data.message, data.retryAfterSeconds);
        } catch (error) {
            // Выводим ошибку, которую прислал сервер
            messageElement.innerText = error.message;
        } finally {
            lock(form, false);
        }
    });

    resendCodeBtn.addEventListener('click', async () => {
        if (!currEmail || resendCodeBtn.disabled) return;

        const email = currEmail;
        resendCodeBtn.disabled = true;
        verificationMessage.textContent = 'Requesting a new code…';

        try {
            const data = await auth.resend(email);
            if (currEmail === email) {
                verificationMessage.textContent = data.message;
                setResendCooldown(data.retryAfterSeconds);
            }
        } catch {
            if (currEmail === email) {
                verificationMessage.textContent = 'Could not request a new code. Please try again.';
                setResendCooldown();
            }
        }
    });

    verificationForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const form = e.currentTarget;
        if (form.inert) return;
        lock(form, true);
        try {
            const data = await auth.verify(currEmail, verificationInput.value);
            feedback.notify(data.message);
            finishLogin(data.token);
        } catch (error) {
            feedback.error(error.message);
            verificationForm.reset();
        } finally {
            lock(form, false);
        }
    });
}

if (typeof document !== 'undefined') startLogin(globalThis);
