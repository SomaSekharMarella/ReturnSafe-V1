const TOKEN_KEY = 'returnsafe_token';

if (localStorage.getItem(TOKEN_KEY)) {
  window.location.replace('/dashboard.html');
}

const form = document.getElementById('login-form');
const errorBanner = document.getElementById('login-error');
const loginBtn = document.getElementById('login-btn');

function showError(message) {
  errorBanner.textContent = message;
  errorBanner.classList.remove('hidden');
}

document.getElementById('fill-manager').addEventListener('click', () => {
  document.getElementById('username').value = 'manager';
  document.getElementById('password').value = 'admin123';
});

document.getElementById('fill-cashier').addEventListener('click', () => {
  document.getElementById('username').value = 'cashier1';
  document.getElementById('password').value = 'pass123';
});

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  errorBanner.classList.add('hidden');
  loginBtn.disabled = true;
  loginBtn.textContent = 'Signing in…';

  try {
    const response = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: document.getElementById('username').value.trim(),
        password: document.getElementById('password').value
      })
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || 'Login failed.');
    }
    localStorage.setItem(TOKEN_KEY, data.token);
    window.location.replace('/dashboard.html');
  } catch (err) {
    showError(err.message);
  } finally {
    loginBtn.disabled = false;
    loginBtn.textContent = 'Sign in';
  }
});
