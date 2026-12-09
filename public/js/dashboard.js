const TOKEN_KEY = 'returnsafe_token';
const token = localStorage.getItem(TOKEN_KEY);

if (!token) {
  window.location.replace('/index.html');
}

function authHeaders() {
  return {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json'
  };
}

async function api(path, options = {}) {
  const response = await fetch(path, {
    ...options,
    headers: { ...authHeaders(), ...(options.headers || {}) }
  });
  const data = await response.json().catch(() => ({}));
  if (response.status === 401) {
    localStorage.removeItem(TOKEN_KEY);
    window.location.replace('/index.html');
    throw new Error(data.message || 'Session expired.');
  }
  if (!response.ok) {
    throw new Error(data.message || 'Request failed.');
  }
  return data;
}

function formatMoney(value) {
  return `₹${Number(value).toFixed(2)}`;
}

function formatDate(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value).slice(0, 10);
  return date.toLocaleString();
}

function formatDay(value) {
  if (!value) return '—';
  const raw = String(value);
  return raw.slice(0, 10);
}

function showBanner(el, message, kind) {
  el.textContent = message;
  el.className = `banner ${kind}`;
  el.classList.remove('hidden');
}

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function statusBadgeClass(status) {
  if (status === 'NOT_RETURNED') return 'badge badge-ok';
  if (status === 'PARTIALLY_RETURNED') return 'badge badge-partial';
  return 'badge badge-full';
}

let currentUser = null;
let currentPurchase = null;
let logFilter = 'All';

async function boot() {
  const me = await api('/api/auth/me');
  currentUser = me.user;
  document.getElementById('nav-username').textContent = currentUser.username;
  document.getElementById('nav-role').textContent = currentUser.role;
  document.getElementById('purchase_date').valueAsDate = new Date();

  if (currentUser.role === 'MANAGER') {
    document.querySelectorAll('.manager-only').forEach((el) => el.classList.remove('hidden'));
  }
}

document.getElementById('logout-btn').addEventListener('click', async () => {
  try {
    await api('/api/auth/logout', { method: 'POST' });
  } catch (err) {
    /* still clear local session */
  }
  localStorage.removeItem(TOKEN_KEY);
  window.location.replace('/index.html');
});

document.getElementById('tab-nav').addEventListener('click', (event) => {
  const button = event.target.closest('.tab');
  if (!button) return;
  const tab = button.dataset.tab;
  document.querySelectorAll('.tab').forEach((el) => el.classList.toggle('active', el === button));
  document.querySelectorAll('.tab-panel').forEach((panel) => {
    panel.classList.toggle('hidden', panel.id !== `tab-${tab}`);
  });
  if (tab === 'history') {
    if (historyView === 'rejected') loadRejectedHistory();
    else loadHistory();
  }
  if (tab === 'logs') loadLogs();
});

document.getElementById('register-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const msg = document.getElementById('register-msg');
  try {
    const data = await api('/api/purchases', {
      method: 'POST',
      body: JSON.stringify({
        product_name: document.getElementById('product_name').value.trim(),
        unit_price: Number(document.getElementById('unit_price').value),
        quantity: Number(document.getElementById('quantity').value),
        purchase_date: document.getElementById('purchase_date').value,
        allowed_return_days: Number(document.getElementById('allowed_return_days').value)
      })
    });
    const purchase = data.purchase;
    showBanner(msg, `Purchase ${purchase.purchase_id} registered.`, 'success');
    document.getElementById('receipt-wrap').classList.remove('hidden');
    document.getElementById('receipt-product').textContent = purchase.product_name;
    document.getElementById('receipt-id').textContent = purchase.purchase_id;
    document.getElementById('receipt-price').textContent = formatMoney(purchase.unit_price);
    document.getElementById('receipt-qty').textContent = purchase.total_quantity;
    document.getElementById('receipt-date').textContent = formatDay(purchase.purchase_date);
    document.getElementById('receipt-by').textContent = purchase.registered_by;
    document.getElementById('receipt-window').textContent =
      `Allowed Return Period: ${purchase.allowed_return_days} Days (Valid until: ${purchase.expiry_date})`;
    document.getElementById('copy-id-btn').dataset.id = purchase.purchase_id;
    event.target.reset();
    document.getElementById('purchase_date').valueAsDate = new Date();
    document.getElementById('allowed_return_days').value = 7;
  } catch (err) {
    showBanner(msg, err.message, 'error');
  }
});

document.getElementById('copy-id-btn').addEventListener('click', async (event) => {
  const id = event.currentTarget.dataset.id;
  if (!id) return;
  await navigator.clipboard.writeText(id);
  event.currentTarget.textContent = 'Copied';
  setTimeout(() => {
    event.currentTarget.textContent = 'Copy ID';
  }, 1400);
});

function resetRejectPanel() {
  document.getElementById('reject-panel').classList.add('hidden');
  document.getElementById('rejection_reason').value = 'Product physically damaged';
  document.getElementById('rejection_note').value = '';
}

function renderPurchaseCard(purchase) {
  currentPurchase = purchase;
  document.getElementById('verify-result').classList.remove('hidden');
  document.getElementById('v-product').textContent = purchase.product_name;
  document.getElementById('v-id').textContent = purchase.purchase_id;
  const statusEl = document.getElementById('v-status');
  statusEl.textContent = purchase.status.replaceAll('_', ' ');
  statusEl.className = statusBadgeClass(purchase.status);
  document.getElementById('v-total').textContent = purchase.total_quantity;
  document.getElementById('v-returned').textContent = purchase.returned_quantity;
  document.getElementById('v-remaining').textContent = purchase.remaining_quantity;
  document.getElementById('v-price').textContent = formatMoney(purchase.unit_price);
  document.getElementById('v-policy').textContent = `${purchase.allowed_return_days} Days`;
  document.getElementById('v-deadline').textContent = purchase.expiry_date;

  const eligibleEl = document.getElementById('v-eligible');
  eligibleEl.textContent = purchase.eligibility_reason;
  eligibleEl.className = `eligibility ${purchase.eligible ? 'ok' : 'no'}`;

  const returnForm = document.getElementById('return-form');
  resetRejectPanel();
  if (purchase.eligible) {
    returnForm.classList.remove('hidden');
    const qty = document.getElementById('return_quantity');
    qty.max = purchase.remaining_quantity;
    qty.value = 1;
  } else {
    returnForm.classList.add('hidden');
  }
}

function rejectionReasonText() {
  const preset = document.getElementById('rejection_reason').value;
  const note = document.getElementById('rejection_note').value.trim();
  if (preset === 'Other') {
    if (!note) {
      throw new Error('Please specify the rejection reason.');
    }
    return note;
  }
  return note ? `${preset} — ${note}` : preset;
}

document.getElementById('verify-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const msg = document.getElementById('verify-msg');
  msg.classList.add('hidden');
  document.getElementById('verify-result').classList.add('hidden');
  const id = document.getElementById('lookup_id').value.trim().toUpperCase();
  try {
    const data = await api(`/api/purchases/${encodeURIComponent(id)}`);
    renderPurchaseCard(data.purchase);
  } catch (err) {
    showBanner(msg, err.message, 'error');
  }
});

document.getElementById('return-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const msg = document.getElementById('verify-msg');
  if (!currentPurchase) return;
  try {
    const data = await api('/api/returns', {
      method: 'POST',
      body: JSON.stringify({
        purchase_id: currentPurchase.purchase_id,
        return_quantity: Number(document.getElementById('return_quantity').value)
      })
    });
    showBanner(
      msg,
      `Return processed. Refund ${formatMoney(data.returnRecord.refund_amount)}.`,
      'success'
    );
    renderPurchaseCard(data.purchase);
  } catch (err) {
    showBanner(msg, err.message, 'error');
  }
});

document.getElementById('show-reject-btn').addEventListener('click', () => {
  document.getElementById('reject-panel').classList.remove('hidden');
  document.getElementById('rejection_note').focus();
});

document.getElementById('confirm-reject-btn').addEventListener('click', async () => {
  const msg = document.getElementById('verify-msg');
  if (!currentPurchase) return;
  try {
    const data = await api('/api/returns/reject', {
      method: 'POST',
      body: JSON.stringify({
        purchase_id: currentPurchase.purchase_id,
        attempted_qty: Number(document.getElementById('return_quantity').value),
        rejection_reason: rejectionReasonText()
      })
    });
    showBanner(
      msg,
      `Return Cancelled & Logged. ${data.rejection.attempted_qty} unit(s) of ${data.rejection.product_name} — ${data.rejection.rejection_reason}.`,
      'cancelled'
    );
    resetRejectPanel();
  } catch (err) {
    showBanner(msg, err.message, 'error');
  }
});

let historyView = 'approved';

async function loadHistory() {
  const body = document.getElementById('history-body');
  body.innerHTML = '<tr><td colspan="6">Loading…</td></tr>';
  try {
    const data = await api('/api/manager/returns');
    if (!data.returns.length) {
      body.innerHTML = '<tr><td colspan="6">No returns processed yet.</td></tr>';
      return;
    }
    body.innerHTML = data.returns
      .map(
        (row) => `<tr>
          <td>${escapeHtml(formatDate(row.returned_at))}</td>
          <td>${escapeHtml(row.purchase_id)}</td>
          <td>${escapeHtml(row.product_name)}</td>
          <td>${escapeHtml(row.returned_qty)}</td>
          <td>${escapeHtml(formatMoney(row.refund_amount))}</td>
          <td>${escapeHtml(row.processed_by)}</td>
        </tr>`
      )
      .join('');
  } catch (err) {
    body.innerHTML = `<tr><td colspan="6">${escapeHtml(err.message)}</td></tr>`;
  }
}

async function loadRejectedHistory() {
  const body = document.getElementById('rejected-body');
  body.innerHTML = '<tr><td colspan="6">Loading…</td></tr>';
  try {
    const data = await api('/api/manager/rejected-returns');
    if (!data.rejected_returns.length) {
      body.innerHTML = '<tr><td colspan="6">No cancelled or rejected returns yet.</td></tr>';
      return;
    }
    body.innerHTML = data.rejected_returns
      .map(
        (row) => `<tr>
          <td>${escapeHtml(formatDate(row.rejected_at))}</td>
          <td>${escapeHtml(row.purchase_id)}</td>
          <td>${escapeHtml(row.product_name)}</td>
          <td>${escapeHtml(row.attempted_qty)}</td>
          <td>${escapeHtml(row.rejection_reason)}</td>
          <td>${escapeHtml(row.rejected_by)}</td>
        </tr>`
      )
      .join('');
  } catch (err) {
    body.innerHTML = `<tr><td colspan="6">${escapeHtml(err.message)}</td></tr>`;
  }
}

document.getElementById('history-tabs').addEventListener('click', (event) => {
  const button = event.target.closest('[data-history]');
  if (!button) return;
  historyView = button.dataset.history;
  document.querySelectorAll('#history-tabs .btn-chip').forEach((el) => {
    el.classList.toggle('active', el === button);
  });
  document.getElementById('history-approved').classList.toggle('hidden', historyView !== 'approved');
  document.getElementById('history-rejected').classList.toggle('hidden', historyView !== 'rejected');
  if (historyView === 'rejected') loadRejectedHistory();
  else loadHistory();
});

async function loadLogs() {
  const body = document.getElementById('logs-body');
  body.innerHTML = '<tr><td colspan="6">Loading…</td></tr>';
  try {
    const data = await api(`/api/manager/logs?status=${encodeURIComponent(logFilter)}`);
    if (!data.logs.length) {
      body.innerHTML = '<tr><td colspan="6">No log entries.</td></tr>';
      return;
    }
    body.innerHTML = data.logs
      .map(
        (row) => `<tr>
          <td>${formatDate(row.created_at)}</td>
          <td>${row.employee_username}</td>
          <td>${row.action_type}</td>
          <td>${row.reference_id || 'N/A'}</td>
          <td>${escapeHtml(row.details)}</td>
          <td><span class="badge badge-${row.status}">${row.status}</span></td>
        </tr>`
      )
      .join('');
  } catch (err) {
    body.innerHTML = `<tr><td colspan="6">${err.message}</td></tr>`;
  }
}

document.getElementById('log-filters').addEventListener('click', (event) => {
  const button = event.target.closest('[data-status]');
  if (!button) return;
  logFilter = button.dataset.status;
  document.querySelectorAll('#log-filters .btn-chip').forEach((el) => {
    el.classList.toggle('active', el === button);
  });
  loadLogs();
});

document.getElementById('staff-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const msg = document.getElementById('staff-msg');
  try {
    const data = await api('/api/manager/users', {
      method: 'POST',
      body: JSON.stringify({
        username: document.getElementById('new_username').value.trim(),
        password: document.getElementById('new_password').value,
        role: document.getElementById('new_role').value
      })
    });
    showBanner(msg, `Created ${data.user.role} account: ${data.user.username}.`, 'success');
    event.target.reset();
  } catch (err) {
    showBanner(msg, err.message, 'error');
  }
});

boot().catch((err) => {
  console.error(err);
  localStorage.removeItem(TOKEN_KEY);
  window.location.replace('/index.html');
});
