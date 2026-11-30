const authScreen = document.querySelector('#auth-screen');
const appScreen = document.querySelector('#app-screen');
const authForm = document.querySelector('#auth-form');
const authMessage = document.querySelector('#auth-message');
const resourceSelect = document.querySelector('#resource-select');
const reservationForm = document.querySelector('#reservation-form');
const reservationMessage = document.querySelector('#reservation-message');
const reservationsList = document.querySelector('#reservation-list');
const emptyState = document.querySelector('#empty-state');
const resourceForm = document.querySelector('#resource-form');
const userForm = document.querySelector('#user-form');
const dateStartFilter = document.querySelector('#date-start-filter');
const dateEndFilter = document.querySelector('#date-end-filter');

let currentUser = null;
let resources = [];
let reservations = [];
let users = [];
let authMode = 'login';
let editingReservationId = null;
let editingResourceId = null;
let editingUserId = null;
let toastTimer;

async function api(url, options = {}) {
  const response = await fetch(url, {
    credentials: 'include',
    ...options,
    headers: { 'Content-Type': 'application/json', ...options.headers },
    body: options.body ? JSON.stringify(options.body) : undefined
  });
  const isJson = response.headers.get('content-type')?.includes('application/json');
  const payload = response.status === 204 ? {} : isJson ? await response.json() : {};
  if (!response.ok) {
    const error = new Error(payload.mensagem || 'Não foi possível concluir a solicitação.');
    error.status = response.status;
    error.payload = payload;
    throw error;
  }
  if (!isJson && response.status !== 204) {
    throw new Error('O servidor respondeu fora da API. Atualize a página e tente novamente.');
  }
  return payload;
}

function setMessage(element, text, success = false) {
  element.textContent = text;
  element.classList.toggle('is-success', success);
}

function showToast(message) {
  const toast = document.querySelector('#toast');
  toast.textContent = message;
  toast.classList.add('is-visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('is-visible'), 2800);
}

function formatDate(value, options = { day: '2-digit', month: 'short' }) {
  return new Intl.DateTimeFormat('pt-BR', options).format(new Date(value));
}

function formatTime(value) {
  return new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' }).format(new Date(value));
}

function csvValue(value) {
  const text = value === null || value === undefined ? '' : String(value);
  const safeText = /^[\s]*[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safeText.replace(/"/g, '""')}"`;
}

function exportReservations() {
  const filter = document.querySelector('#reservation-filter').value;
  const filtered = reservations
    .filter((reservation) => filter === 'todos' || reservation.tipo_recurso === filter)
    .sort((first, second) => new Date(first.inicio) - new Date(second.inicio));
  if (!filtered.length) {
    showToast('Não há reservas para exportar neste filtro.');
    return;
  }

  const columns = [
    ['ID', (reservation) => reservation.id],
    ['Solicitante', (reservation) => reservation.usuario],
    ['Recurso', (reservation) => reservation.recurso],
    ['Tipo', (reservation) => reservation.tipo_recurso],
    ['Número ou placa', (reservation) => reservation.numero],
    ['Início', (reservation) => formatDate(reservation.inicio, { day: '2-digit', month: '2-digit', year: 'numeric' }) + ` ${formatTime(reservation.inicio)}`],
    ['Fim', (reservation) => formatDate(reservation.fim, { day: '2-digit', month: '2-digit', year: 'numeric' }) + ` ${formatTime(reservation.fim)}`],
    ['Motorista', (reservation) => reservation.motorista],
    ['Destino', (reservation) => reservation.destino],
    ['Motivo', (reservation) => reservation.motivo],
    ['KM inicial', (reservation) => reservation.km_inicio],
    ['KM final', (reservation) => reservation.km_final],
    ['Combustível inicial (%)', (reservation) => reservation.combustivel_inicio],
    ['Combustível final (%)', (reservation) => reservation.combustivel_final]
  ];
  const rows = [columns.map(([heading]) => heading), ...filtered.map((reservation) =>
    columns.map(([, value]) => value(reservation))
  )];
  const csv = `\uFEFF${rows.map((row) => row.map(csvValue).join(';')).join('\r\n')}`;
  const downloadUrl = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = downloadUrl;
  link.download = `reservas-${new Date().toISOString().slice(0, 10)}.csv`;
  link.click();
  URL.revokeObjectURL(downloadUrl);
}

function escapeHtml(value = '') {
  return String(value).replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[character]);
}

function showAuth(mode = 'login') {
  authMode = mode;
  const registering = mode === 'register';
  document.querySelector('#name-field').hidden = !registering;
  document.querySelector('#name-field input').required = registering;
  document.querySelector('#auth-eyebrow').textContent = registering ? 'COMECE POR AQUI' : 'BEM-VINDO DE VOLTA';
  document.querySelector('#auth-title').textContent = registering ? 'Crie sua conta' : 'Acesse sua conta';
  document.querySelector('#auth-description').textContent = registering
    ? 'Seu cadastro libera acesso à agenda de reservas.'
    : 'Entre para consultar a agenda e fazer uma reserva.';
  document.querySelector('#auth-submit').innerHTML = registering
    ? 'Criar conta <span aria-hidden="true">↗</span>'
    : 'Entrar <span aria-hidden="true">↗</span>';
  document.querySelectorAll('[data-auth-mode]').forEach((button) => {
    button.classList.toggle('is-active', button.dataset.authMode === mode);
  });
  setMessage(authMessage, '');
}

function renderApp() {
  const isMaster = currentUser.tipo === 'master';
  authScreen.hidden = true;
  appScreen.hidden = false;
  document.querySelector('#account-name').textContent = currentUser.nome;
  document.querySelector('#account-avatar').textContent = currentUser.nome.trim().charAt(0).toUpperCase();
  document.querySelector('#account-role').textContent = isMaster ? 'Master' : 'Usuário';
  document.querySelectorAll('.admin-only').forEach((element) => { element.hidden = !isMaster; });
  document.querySelector('#today-label').textContent = new Intl.DateTimeFormat('pt-BR', {
    weekday: 'short', day: '2-digit', month: 'long'
  }).format(new Date());
}

function renderResources() {
  const selected = resourceSelect.value;
  resourceSelect.innerHTML = '<option value="">Selecione um recurso</option>' + resources.map((resource) => {
    const label = `${resource.nome}${resource.numero ? ` · ${resource.numero}` : ''}`;
    return `<option value="${resource.id}" data-type="${escapeHtml(resource.tipo)}">${escapeHtml(label)} · ${escapeHtml(resource.tipo)}</option>`;
  }).join('');
  if (resources.some((resource) => String(resource.id) === selected)) resourceSelect.value = selected;
  document.querySelector('#stat-resources').textContent = resources.length;
  renderResourceList();
  updateVehicleFields();
}

function updateVehicleFields() {
  const resource = resources.find((item) => String(item.id) === resourceSelect.value);
  const isVehicle = resource && resource.tipo !== 'sala';
  document.querySelector('#vehicle-fields').hidden = !isVehicle;
  reservationForm.elements.motorista.required = Boolean(isVehicle);
  reservationForm.elements.destino.required = Boolean(isVehicle);
}

async function fillSuggestedOdometer() {
  const resource = resources.find((item) => String(item.id) === resourceSelect.value);
  if (!resource || resource.tipo === 'sala' || editingReservationId) return;
  const resourceId = String(resource.id);
  const odometerField = reservationForm.elements.km_inicio;
  odometerField.value = '';
  odometerField.placeholder = 'Buscando último KM...';
  try {
    const startsAt = reservationForm.elements.inicio.value || new Date().toISOString();
    const result = await api(`/api/recursos/${resourceId}/odometro?inicio=${encodeURIComponent(startsAt)}`);
    if (resourceSelect.value !== resourceId || editingReservationId) return;
    odometerField.value = result.km_inicio_sugerido ?? '';
    odometerField.placeholder = result.km_inicio_sugerido === null
      ? 'Primeiro uso: informe o KM' : 'Último KM registrado';
  } catch (error) {
    odometerField.placeholder = 'Informe o KM de saída';
    showToast(error.message);
  }
}

function reservationEditAllowed() {
  return currentUser.tipo === 'master' || Number(currentUser.pode_editar) === 1;
}

function setReservationEditMode(reservation = null) {
  editingReservationId = reservation?.id ?? null;
  const title = document.querySelector('#booking-title');
  const description = document.querySelector('#booking-description');
  const submit = document.querySelector('#reservation-submit');
  const cancel = document.querySelector('#cancel-edit');
  if (!reservation) {
    reservationForm.reset();
    document.querySelectorAll('.completion-field').forEach((field) => { field.hidden = true; });
    title.textContent = 'Nova reserva';
    description.textContent = 'Escolha o recurso e o período.';
    submit.innerHTML = 'Confirmar reserva <span aria-hidden="true">↗</span>';
    cancel.hidden = true;
    updateVehicleFields();
    return;
  }
  reservationForm.reset();
  document.querySelectorAll('.completion-field').forEach((field) => { field.hidden = false; });
  resourceSelect.value = String(reservation.recurso_id);
  reservationForm.elements.inicio.value = toLocalDateTime(reservation.inicio);
  reservationForm.elements.fim.value = toLocalDateTime(reservation.fim);
  reservationForm.elements.motorista.value = reservation.motorista || '';
  reservationForm.elements.destino.value = reservation.destino || '';
  reservationForm.elements.motivo.value = reservation.motivo || '';
  reservationForm.elements.km_inicio.value = reservation.km_inicio ?? '';
  reservationForm.elements.km_final.value = reservation.km_final ?? '';
  reservationForm.elements.combustivel_final.value = reservation.combustivel_final ?? '';
  updateVehicleFields();
  title.textContent = 'Editar reserva';
  description.textContent = 'Atualize os dados e salve as alterações.';
  submit.innerHTML = 'Salvar alterações <span aria-hidden="true">↗</span>';
  cancel.hidden = false;
  document.querySelector('#agenda-view').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function toLocalDateTime(value) {
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

function renderReservations() {
  const filter = document.querySelector('#reservation-filter').value;
  const filtered = reservations.filter((reservation) => filter === 'todos' || reservation.tipo_recurso === filter);
  const now = Date.now();
  const upcoming = reservations.filter((reservation) => new Date(reservation.fim).getTime() >= now)
    .sort((a, b) => new Date(a.inicio) - new Date(b.inicio));
  const ownCount = reservations.filter((reservation) => reservation.usuario_id === currentUser.id).length;
  document.querySelector('#stat-mine').textContent = ownCount;
  document.querySelector('#stat-next').textContent = upcoming[0] ? formatDate(upcoming[0].inicio) : '—';
  document.querySelector('#stat-next-detail').textContent = upcoming[0]
    ? `${formatTime(upcoming[0].inicio)} · ${upcoming[0].recurso}` : 'Nenhuma reserva futura';

  reservationsList.innerHTML = filtered.map((reservation) => {
    const start = new Date(reservation.inicio);
    const month = new Intl.DateTimeFormat('pt-BR', { month: 'short' }).format(start).replace('.', '');
    const label = reservation.tipo_recurso === 'sala' ? 'Sala' : reservation.tipo_recurso === 'carro' ? 'Carro' : 'Caminhão';
    const details = [
      reservation.numero && `Nº ${reservation.numero}`,
      reservation.motorista && `Motorista: ${reservation.motorista}`,
      reservation.destino && `Destino: ${reservation.destino}`,
      reservation.motivo && `Motivo: ${reservation.motivo}`,
      reservation.km_inicio !== null && reservation.km_inicio !== undefined && `KM saída: ${reservation.km_inicio}`,
      reservation.km_final !== null && reservation.km_final !== undefined && `KM retorno: ${reservation.km_final}`,
      reservation.combustivel_final !== null && reservation.combustivel_final !== undefined && `Combustível retorno: ${reservation.combustivel_final}%`
    ].filter(Boolean).map(escapeHtml).join('<span aria-hidden="true">·</span>');

    const owner = reservationEditAllowed()
      ? `<span class="reservation-owner">Solicitante: ${escapeHtml(reservation.usuario)}</span>`
      : '';
    const editAction = reservationEditAllowed()
      ? `<button class="reservation-action" type="button" data-edit-reservation="${reservation.id}" title="Editar reserva">Editar</button>`
      : '';
    const canCancel = currentUser.tipo === 'master' || reservation.usuario_id === currentUser.id;
    const cancelAction = canCancel
      ? `<button class="cancel-button" type="button" data-cancel-reservation="${reservation.id}" aria-label="Cancelar reserva e liberar horário de ${escapeHtml(reservation.recurso)}" title="Cancelar reserva e liberar horário">×</button>`
      : '';

    return `<article class="reservation-item">
      <div class="date-tile"><strong>${String(start.getDate()).padStart(2, '0')}</strong><span>${escapeHtml(month)}</span></div>
      <div class="reservation-main">
        <div class="reservation-title-row">
          <strong class="reservation-title">${escapeHtml(reservation.recurso)}</strong>
          <span class="type-tag ${escapeHtml(reservation.tipo_recurso)}">${label}</span>
        </div>
        <p class="reservation-time">${formatDate(reservation.inicio, { day: '2-digit', month: 'short', year: 'numeric' })} · ${formatTime(reservation.inicio)}–${formatTime(reservation.fim)}</p>
        ${details ? `<div class="reservation-details">${details}</div>` : ''}
        ${owner}
      </div>
      <div class="reservation-actions">${editAction}${cancelAction}</div>
    </article>`;
  }).join('');
  emptyState.hidden = filtered.length > 0;
}

function renderResourceList() {
  const list = document.querySelector('#resource-list');
  if (!list || currentUser?.tipo !== 'master') return;
  list.innerHTML = resources.map((resource) => `<div class="management-row">
    <span class="row-symbol">${resource.tipo === 'sala' ? '⌂' : '↗'}</span>
    <div class="row-copy">
      <strong>${escapeHtml(resource.nome)}</strong>
      <span>${escapeHtml(resource.tipo)}${resource.numero ? ` · ${escapeHtml(resource.numero)}` : ''}</span>
    </div>
    <div class="management-actions">
      <button class="row-edit" type="button" data-edit-resource="${resource.id}" title="Editar recurso">Editar</button>
      <button class="row-delete" type="button" data-delete-resource="${resource.id}" aria-label="Excluir ${escapeHtml(resource.nome)}" title="Excluir recurso">×</button>
    </div>
  </div>`).join('');
}

function renderUsers() {
  const list = document.querySelector('#user-list');
  if (!list) return;
  document.querySelector('#admin-count').textContent = users.length;
  list.innerHTML = users.map((user) => `<div class="management-row">
    <span class="row-symbol">◎</span>
    <div class="row-copy">
      <strong>${escapeHtml(user.nome)}</strong>
      <span>${escapeHtml(user.email)} · ${user.tipo === 'master' ? 'Master' : Number(user.pode_editar) === 1 ? 'Pode editar reservas' : 'Somente reservas'}</span>
    </div>
    <div class="management-actions">
      ${user.tipo === 'master' ? '' : `<button class="permission-button" type="button" data-toggle-user-permission="${user.id}" data-enabled="${Number(user.pode_editar) === 1 ? '1' : '0'}">${Number(user.pode_editar) === 1 ? 'Retirar' : 'Permitir'}</button>`}
      <button class="row-edit" type="button" data-edit-user="${user.id}" title="Editar usuário">Editar</button>
      ${user.tipo === 'master' ? '' : `<button class="row-delete" type="button" data-delete-user="${user.id}" aria-label="Excluir ${escapeHtml(user.nome)}" title="Excluir usuário">×</button>`}
    </div>
  </div>`).join('');
}

async function loadDashboard() {
  const dataInicio = dateStartFilter ? dateStartFilter.value : '';
  const dataFim = dateEndFilter ? dateEndFilter.value : '';

  let reservationsUrl = '/api/reservas';
  const queryParams = [];
  if (dataInicio) queryParams.push(`data_inicio=${encodeURIComponent(dataInicio)}`);
  if (dataFim) queryParams.push(`data_fim=${encodeURIComponent(dataFim)}`);

  if (queryParams.length > 0) {
    reservationsUrl += `?${queryParams.join('&')}`;
  }

  const tasks = [api('/api/recursos'), api(reservationsUrl)];
  if (currentUser.tipo === 'master') tasks.push(api('/api/usuarios'));

  const results = await Promise.all(tasks);
  resources = results[0];
  reservations = results[1];
  users = results[2] || [];
  renderResources();
  renderReservations();
  if (currentUser.tipo === 'master') renderUsers();
}

function setView(view) {
  document.querySelectorAll('[data-view]').forEach((button) => button.classList.toggle('is-active', button.dataset.view === view));
  document.querySelectorAll('.view-panel').forEach((panel) => {
    const active = panel.id === `${view}-view`;
    panel.classList.toggle('is-visible', active);
    panel.hidden = !active;
  });
  const admin = view === 'cadastros';
  document.querySelector('#page-eyebrow').textContent = admin ? 'ADMINISTRAÇÃO MASTER' : 'CENTRAL DE RESERVAS';
  document.querySelector('#page-title').textContent = admin ? 'Tudo sob controle.' : 'Sua agenda, em ordem.';
  document.querySelector('#page-subtitle').textContent = admin
    ? 'Gerencie os acessos e os recursos disponíveis para reserva.'
    : 'Reserve uma sala ou veículo e veja os próximos compromissos.';
}

document.querySelectorAll('[data-auth-mode]').forEach((button) => button.addEventListener('click', () => showAuth(button.dataset.authMode)));

authForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const formData = new FormData(authForm);
  const submit = document.querySelector('#auth-submit');
  submit.disabled = true;
  setMessage(authMessage, '');
  try {
    if (authMode === 'register') {
      await api('/api/cadastro', { method: 'POST', body: Object.fromEntries(formData) });
      authForm.reset();
      showAuth('login');
      setMessage(authMessage, 'Conta criada. Entre com seu e-mail e senha.', true);
    } else {
      const result = await api('/api/login', { method: 'POST', body: Object.fromEntries(formData) });
      currentUser = result.usuario;
      renderApp();
      await loadDashboard();
    }
  } catch (error) {
    setMessage(authMessage, error.message);
  } finally {
    submit.disabled = false;
  }
});

resourceSelect.addEventListener('change', () => {
  updateVehicleFields();
  fillSuggestedOdometer();
});
reservationForm.elements.inicio.addEventListener('change', fillSuggestedOdometer);
document.querySelector('#reservation-filter').addEventListener('change', renderReservations);

if (dateStartFilter) dateStartFilter.addEventListener('change', loadDashboard);
if (dateEndFilter) dateEndFilter.addEventListener('change', loadDashboard);

document.querySelector('#export-reservations').addEventListener('click', exportReservations);
document.querySelectorAll('[data-view]').forEach((button) => button.addEventListener('click', () => setView(button.dataset.view)));
document.querySelector('#cancel-edit').addEventListener('click', () => setReservationEditMode());

reservationForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const submit = reservationForm.querySelector('button[type="submit"]');
  submit.disabled = true;
  setMessage(reservationMessage, '');
  try {
    const method = editingReservationId ? 'PUT' : 'POST';
    const endpoint = editingReservationId ? `/api/reservas/${editingReservationId}` : '/api/reservas';
    await api(endpoint, { method, body: Object.fromEntries(new FormData(reservationForm)) });
    const wasEditing = Boolean(editingReservationId);
    setReservationEditMode();
    await loadDashboard();
    showToast(wasEditing ? 'Reserva atualizada.' : 'Reserva adicionada à agenda.');
  } catch (error) {
    setMessage(reservationMessage, error.message);
  } finally {
    submit.disabled = false;
  }
});

resourceForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const message = document.querySelector('#resource-message');
  const wasEditing = Boolean(editingResourceId);
  try {
    const method = wasEditing ? 'PUT' : 'POST';
    const endpoint = wasEditing ? `/api/recursos/${editingResourceId}` : '/api/recursos';
    await api(endpoint, { method, body: Object.fromEntries(new FormData(resourceForm)) });
    resourceForm.reset();
    editingResourceId = null;
    resourceForm.querySelector('button[type="submit"]').innerHTML = 'Adicionar recurso <span aria-hidden="true">＋</span>';
    await loadDashboard();
    setMessage(message, wasEditing ? 'Recurso atualizado.' : 'Recurso adicionado.', true);
  } catch (error) {
    setMessage(message, error.message);
  }
});

userForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const message = document.querySelector('#user-message');
  const wasEditing = Boolean(editingUserId);
  try {
    const method = wasEditing ? 'PUT' : 'POST';
    const endpoint = wasEditing ? `/api/usuarios/${editingUserId}` : '/api/usuarios';
    await api(endpoint, { method, body: Object.fromEntries(new FormData(userForm)) });
    userForm.reset();
    editingUserId = null;
    userForm.elements.senha.placeholder = 'Mínimo de 6 caracteres';
    userForm.querySelector('button[type="submit"]').innerHTML = 'Adicionar usuário <span aria-hidden="true">＋</span>';
    await loadDashboard();
    setMessage(message, wasEditing ? 'Usuário atualizado com sucesso.' : 'Usuário adicionado com sucesso.', true);
  } catch (error) {
    setMessage(message, error.message);
  }
});

document.addEventListener('click', async (event) => {
  const reservationButton = event.target.closest('[data-cancel-reservation]');
  const resourceButton = event.target.closest('[data-delete-resource]');
  const userButton = event.target.closest('[data-delete-user]');
  const editResourceBtn = event.target.closest('[data-edit-resource]');
  const editUserBtn = event.target.closest('[data-edit-user]');

  try {
    if (editResourceBtn) {
      const resId = Number(editResourceBtn.dataset.editResource);
      const resource = resources.find((r) => r.id === resId);
      if (resource) {
        editingResourceId = resource.id;
        resourceForm.elements.tipo.value = resource.tipo;
        resourceForm.elements.nome.value = resource.nome;
        resourceForm.elements.numero.value = resource.numero || '';
        resourceForm.querySelector('button[type="submit"]').innerHTML = 'Salvar alteração <span aria-hidden="true">✓</span>';
        resourceForm.scrollIntoView({ behavior: 'smooth' });
      }
    }

    if (editUserBtn) {
      const uId = Number(editUserBtn.dataset.editUser);
      const user = users.find((u) => u.id === uId);
      if (user) {
        editingUserId = user.id;
        userForm.elements.nome.value = user.nome;
        userForm.elements.email.value = user.email;
        userForm.elements.senha.value = '';
        userForm.elements.senha.placeholder = 'Deixe em branco para manter';
        userForm.elements.pode_editar.value = user.pode_editar ? '1' : '0';
        userForm.querySelector('button[type="submit"]').innerHTML = 'Salvar alteração <span aria-hidden="true">✓</span>';
        userForm.scrollIntoView({ behavior: 'smooth' });
      }
    }

    if (reservationButton && window.confirm('Cancelar esta reserva e liberar o horário para outro agendamento?')) {
      const reservaId = reservationButton.dataset.cancelReservation;
      const result = await api(`/api/reservas/${reservaId}`, { method: 'DELETE' });
      if (Number(editingReservationId) === Number(reservaId)) {
        setReservationEditMode();
      }
      await loadDashboard();
      showToast(result.mensagem || 'Reserva cancelada e horário liberado.');
    }

    if (resourceButton && window.confirm('Excluir este recurso?')) {
      const resourceId = resourceButton.dataset.deleteResource;
      try {
        await api(`/api/recursos/${resourceId}`, { method: 'DELETE' });
        if (Number(editingResourceId) === Number(resourceId)) {
          editingResourceId = null;
          resourceForm.reset();
          resourceForm.querySelector('button[type="submit"]').innerHTML = 'Adicionar recurso <span aria-hidden="true">＋</span>';
        }
        await loadDashboard();
        showToast('Recurso excluído.');
      } catch (error) {
        const hasReservations = error.status === 409 || error.payload?.possui_reservas;
        if (
          currentUser?.tipo === 'master' &&
          hasReservations &&
          window.confirm('Este recurso possui reservas vinculadas. Deseja excluir mesmo assim e apagar todas as reservas dele?')
        ) {
          await api(`/api/recursos/${resourceId}?forcar=true`, {
            method: 'DELETE',
            body: { forcar: true }
          });
          if (Number(editingResourceId) === Number(resourceId)) {
            editingResourceId = null;
            resourceForm.reset();
            resourceForm.querySelector('button[type="submit"]').innerHTML = 'Adicionar recurso <span aria-hidden="true">＋</span>';
          }
          await loadDashboard();
          showToast('Recurso e reservas vinculadas excluídos.');
        } else {
          throw error;
        }
      }
    }

    if (userButton && window.confirm('Excluir este usuário e suas reservas?')) {
      await api(`/api/usuarios/${userButton.dataset.deleteUser}`, { method: 'DELETE' });
      await loadDashboard();
      showToast('Usuário excluído.');
    }

    const permissionButton = event.target.closest('[data-toggle-user-permission]');
    if (permissionButton) {
      const enable = permissionButton.dataset.enabled !== '1';
      await api(`/api/usuarios/${permissionButton.dataset.toggleUserPermission}/permissao`, {
        method: 'PATCH',
        body: { pode_editar: enable }
      });
      await loadDashboard();
      showToast(enable ? 'Permissão para editar ativada.' : 'Permissão para editar removida.');
    }

    const editButton = event.target.closest('[data-edit-reservation]');
    if (editButton) {
      const reservation = reservations.find((item) => item.id === Number(editButton.dataset.editReservation));
      if (reservation) setReservationEditMode(reservation);
    }
  } catch (error) {
    showToast(error.message);
  }
});

document.querySelector('#logout-button').addEventListener('click', async () => {
  await api('/api/logout', { method: 'POST' });
  currentUser = null;
  appScreen.hidden = true;
  authScreen.hidden = false;
  authForm.reset();
  showAuth('login');
});

(async function initialize() {
  try {
    const result = await api('/api/sessao');
    if (result.usuario) {
      currentUser = result.usuario;
      renderApp();
      await loadDashboard();
    }
  } catch (error) {
    setMessage(authMessage, error.message);
  }
})();
