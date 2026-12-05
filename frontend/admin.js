/* ═══════════════════════════════════════════════
   ADMIN — User and coffre management
   ═══════════════════════════════════════════════ */
'use strict';

let _adminUsers = [];
let _adminCoffres = [];

async function loadAdmin() {
  if (!isAdmin()) { navigate('dashboard'); return; }
  try {
    [_adminUsers, _adminCoffres] = await Promise.all([
      apiGet('/api/admin/users'),
      apiGet('/api/admin/coffres'),
    ]);
    renderAdminPage();
  } catch (err) {
    showToast('Erreur admin: ' + err.message, 'error');
  }
}

function renderAdminPage() {
  const page = document.getElementById('page-admin');
  if (!page) return;

  page.innerHTML = `
    <div class="db-head">
      <div>
        <h1 class="db-title">Administration</h1>
        <div class="db-subtitle">${_adminUsers.length} utilisateur${_adminUsers.length > 1 ? 's' : ''} · ${_adminCoffres.length} coffre${_adminCoffres.length > 1 ? 's' : ''}</div>
      </div>
    </div>

    <div class="db-seg ad-tabs" id="adminTabs" role="tablist" aria-label="Sections">
      <button class="tab-btn db-seg-btn active" role="tab" onclick="switchAdminTab('users')">Utilisateurs</button>
      <button class="tab-btn db-seg-btn" role="tab" onclick="switchAdminTab('coffres')">Coffres</button>
      <button class="tab-btn db-seg-btn" role="tab" onclick="switchAdminTab('logs')">Journal d’audit</button>
      <button class="tab-btn db-seg-btn" role="tab" onclick="switchAdminTab('mcp')">Connecteur MCP</button>
    </div>

    <!-- Users -->
    <div id="admin-tab-users">
      <section class="card pf-table-card">
        <div class="pf-toolbar">
          <div class="db-card-title" style="margin:0">Utilisateurs</div>
          <button class="btn btn-primary" style="margin-left:auto" onclick="openAddUserModal()">+ Utilisateur</button>
        </div>
        <div class="table-wrap"><table class="data-table pf-table">
          <thead><tr>
            <th class="left">Utilisateur</th><th>Rôle</th><th>Statut</th><th>2FA</th><th>Créé le</th><th><span class="sr-only">Actions</span></th>
          </tr></thead>
          <tbody>${renderUserRows()}</tbody>
        </table></div>
      </section>
    </div>

    <!-- Coffres -->
    <div id="admin-tab-coffres" style="display:none">
      <section class="card pf-table-card">
        <div class="pf-toolbar">
          <div class="db-card-title" style="margin:0">Coffres</div>
          <button class="btn btn-primary" style="margin-left:auto" onclick="openAddCoffreModal()">+ Coffre</button>
        </div>
        <div class="table-wrap"><table class="data-table pf-table">
          <thead><tr>
            <th class="left">Coffre</th><th>Statut</th><th>Créé le</th><th><span class="sr-only">Actions</span></th>
          </tr></thead>
          <tbody>${renderCoffreRows()}</tbody>
        </table></div>
      </section>
    </div>

    <!-- Logs -->
    <div id="admin-tab-logs" style="display:none">
      <section class="card pf-table-card">
        <div class="pf-toolbar">
          <div class="db-card-title" style="margin:0">100 dernières actions</div>
          <input type="search" class="form-input pf-search" placeholder="Filtrer (utilisateur, action, IP…)" aria-label="Filtrer le journal" oninput="filterAuditLogs(this.value)">
        </div>
        <div id="logsContainer"><div class="db-muted" style="padding:20px;text-align:center">Chargement…</div></div>
      </section>
    </div>

    <!-- Connecteur MCP -->
    <div id="admin-tab-mcp" style="display:none">
      <div class="card" style="margin-bottom:16px">
        <div class="db-card-title">Jetons de lecture</div>
        <div class="cr-note ad-note-ok">
          <b>Lecture, plus les billets des coffres.</b>
          Un jeton permet d'interroger ton patrimoine depuis Claude ou Grok Bot, sans
          ouvrir l'application. La seule écriture possible est une entrée ou une sortie
          de billets dans un coffre : le bot affiche d'abord un récapitulatif et
          n'enregistre qu'après ton accord ; une sortie supérieure au contenu du coffre
          est refusée. Rien d'autre ne peut être modifié ni supprimé. Le coffre à mots
          de passe et les combinaisons de coffres ne sont accessibles par aucun outil.
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
          <input type="text" class="form-input" id="mcpTokenLabel" style="flex:1;min-width:200px"
                 placeholder="Nom du jeton (ex. Claude sur mon Mac)"/>
          <button class="btn btn-primary btn-sm" onclick="createApiToken()">Créer un jeton</button>
        </div>
        <div id="mcpNewToken" style="display:none;margin-top:14px"></div>
      </div>
      <div class="card">
        <div class="db-card-title">Jetons actifs</div>
        <div id="mcpTokenList"></div>
      </div>
    </div>

    <!-- Modals -->
    <div id="adminModals">${buildAdminModals()}</div>`;
}

const ADMIN_TABS = ['users', 'coffres', 'logs', 'mcp'];

function switchAdminTab(tab) {
  ADMIN_TABS.forEach(t => {
    const el = document.getElementById(`admin-tab-${t}`);
    if (el) el.style.display = t === tab ? '' : 'none';
  });
  document.querySelectorAll('#page-admin .tab-btn').forEach((b, i) => {
    b.classList.toggle('active', ADMIN_TABS[i] === tab);
  });
  if (tab === 'logs') loadAuditLogs();
  if (tab === 'mcp') loadApiTokens();
}

// ── Connecteur MCP : jetons de lecture ────────────────────

let _apiTokens = [];

async function loadApiTokens() {
  try {
    _apiTokens = await apiGet('/api/tokens');
    renderApiTokens();
  } catch (err) { showToast(err.message, 'error'); }
}

function renderApiTokens() {
  const el = document.getElementById('mcpTokenList');
  if (!el) return;
  if (!_apiTokens.length) {
    el.innerHTML = `<div class="empty-state"><div class="empty-icon">🔑</div>
      <div class="empty-text">Aucun jeton actif</div></div>`;
    return;
  }
  el.innerHTML = _apiTokens.map(t => `
    <div class="cr-account" style="margin-bottom:10px">
      <div style="min-width:0">
        <div style="font-weight:600;display:flex;align-items:center;gap:8px">
          ${escHtml(t.label)}
          <span class="db-chip is-gain">lecture + billets</span>
        </div>
        <div style="font-size:12px;color:var(--text-muted);margin-top:3px">
          Créé le ${fmtDate(t.created_at)} ·
          ${t.last_used_at ? `dernier usage ${fmtDateTime(t.last_used_at)}` : 'jamais utilisé'}
        </div>
      </div>
      <button class="btn btn-danger btn-sm" onclick="revokeApiToken(${t.id})">Révoquer</button>
    </div>`).join('');
}

function createApiToken() {
  const input = document.getElementById('mcpTokenLabel');
  const label = (input?.value || '').trim();
  if (!label) { showToast('Donne un nom à ce jeton', 'info'); return; }
  apiPost('/api/tokens', { label })
    .then(t => {
      input.value = '';
      // Le jeton brut n'est renvoyé qu'à la création : il est irrécupérable ensuite.
      const box = document.getElementById('mcpNewToken');
      box.style.display = '';
      box.innerHTML = `
        <div style="font-size:13px;color:var(--accent-gold);font-weight:600;margin-bottom:8px">
          Copie ce jeton maintenant — il ne sera plus jamais affiché
        </div>
        <code style="display:block;word-break:break-all;background:var(--bg-tertiary);
                     border:1px solid var(--border);border-radius:8px;padding:12px;
                     font-size:12px;color:var(--text-primary)">${escHtml(t.token)}</code>`;
      showToast('Jeton créé', 'success');
      loadApiTokens();
    })
    .catch(err => showToast(err.message, 'error'));
}

function revokeApiToken(id) {
  const t = _apiTokens.find(x => x.id === id);
  confirm('Révoquer le jeton',
    `Révoquer « ${t ? t.label : 'ce jeton'} » ? Le connecteur MCP qui l'utilise `
    + `perdra l'accès immédiatement.`,
    async () => {
      try {
        await apiDelete(`/api/tokens/${id}`);
        showToast('Jeton révoqué', 'success');
        await loadApiTokens();
      } catch (err) { showToast(err.message, 'error'); }
    });
}

function renderUserRows() {
  if (!_adminUsers.length) return `<tr><td colspan="6"><div class="db-muted" style="padding:20px;text-align:center">Aucun utilisateur</div></td></tr>`;
  const me = currentUser();
  return _adminUsers.map(u => `
    <tr class="no-cursor position-row">
      <td class="left" data-label="">
        <div class="asset-name-cell">
          <span class="pf-badge ad-avatar">${escHtml(u.name.split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase())}</span>
          <div style="min-width:0"><div class="asset-name">${escHtml(u.name)}${u.id === me?.id ? ' <span class="pf-sub">(vous)</span>' : ''}</div>
          <div class="asset-sub">${escHtml(u.email)}</div></div>
        </div>
      </td>
      <td data-label="Rôle"><span class="db-chip is-muted">${u.role === 'ADMIN' ? 'Administrateur' : 'Utilisateur'}</span></td>
      <td data-label="Statut"><span class="db-chip ${u.is_active ? 'is-gain' : 'is-muted'}">${u.is_active ? 'Actif' : 'Inactif'}</span></td>
      <td data-label="2FA"><span class="db-chip ${u.two_factor_enabled ? 'is-gain' : 'is-warn'}">${u.two_factor_enabled ? 'Activée' : 'Non activée'}</span></td>
      <td data-label="Créé le">${fmtDate(u.created_at)}</td>
      <td class="pf-actions">${u.id !== me?.id ? `<button type="button" class="pf-menu-btn row-menu-btn" aria-haspopup="menu"
        aria-label="Actions sur ${escHtml(u.name)}" onclick="openUserMenu(this, ${u.id})">⋯</button>` : ''}</td>
    </tr>`).join('');
}

function openUserMenu(btn, userId) {
  const u = _adminUsers.find(x => x.id === userId);
  if (!u) return;
  openRowMenu(btn, [
    [u.is_active ? 'Désactiver' : 'Activer', () => toggleUserActive(u.id, u.is_active)],
    ['Réinitialiser le mot de passe', () => openResetPasswordModal(u.id, u.name)],
    ['Supprimer', () => deleteUserConfirm(u.id, u.name), true],
  ]);
}

function renderCoffreRows() {
  if (!_adminCoffres.length) return `<tr><td colspan="4"><div class="db-muted" style="padding:20px;text-align:center">Aucun coffre</div></td></tr>`;
  return _adminCoffres.map(c => `
    <tr class="no-cursor position-row">
      <td class="left" data-label="">
        <div class="asset-name">${escHtml(c.name)}${c.is_favorite ? ' <span class="db-chip is-muted">favori</span>' : ''}</div>
        <div class="asset-sub">${escHtml(c.description || 'Sans description')}</div>
      </td>
      <td data-label="Statut"><span class="db-chip ${c.is_active ? 'is-gain' : 'is-muted'}">${c.is_active ? 'Actif' : 'Inactif'}</span></td>
      <td data-label="Créé le">${fmtDate(c.created_at)}</td>
      <td class="pf-actions"><button type="button" class="pf-menu-btn row-menu-btn" aria-haspopup="menu"
        aria-label="Actions sur ${escHtml(c.name)}" onclick="openAdminCoffreMenu(this, ${c.id})">⋯</button></td>
    </tr>`).join('');
}

function openAdminCoffreMenu(btn, coffreId) {
  const c = _adminCoffres.find(x => x.id === coffreId);
  if (!c) return;
  openRowMenu(btn, [
    [c.is_favorite ? 'Retirer des favoris' : 'Définir comme favori', () => toggleAdminFavorite(c.id)],
    ['Modifier', () => openEditCoffreModal(c.id)],
    ['Supprimer', () => deleteCoffreConfirm(c.id, c.name), true],
  ]);
}

async function loadAuditLogs() {
  try {
    const logs = await apiGet('/api/admin/logs?limit=100');
    const userMap = Object.fromEntries(_adminUsers.map(u => [u.id, u.name]));
    document.getElementById('logsContainer').innerHTML = `
      <div class="table-wrap"><table class="data-table pf-table ad-logs">
        <thead><tr><th class="left">Date</th><th class="left">Utilisateur</th><th class="left">Action</th><th class="left">Description</th><th class="left">IP</th></tr></thead>
        <tbody>${logs.map(l => `<tr class="no-cursor position-row">
          <td class="left" data-label="Date">${fmtDateTime(l.created_at)}</td>
          <td class="left" data-label="Utilisateur">${escHtml(userMap[l.user_id] || `#${l.user_id}`)}</td>
          <td class="left" data-label="Action"><span class="db-chip is-muted">${escHtml(l.action)}</span></td>
          <td class="left" data-label="Description" style="color:var(--text-secondary)">${escHtml(l.description || '—')}</td>
          <td class="left" data-label="IP" style="color:var(--text-muted)">${escHtml(l.ip_address || '—')}</td>
        </tr>`).join('')}</tbody>
      </table></div>`;
  } catch (err) { showToast(err.message, 'error'); }
}

// Filtre côté navigateur du journal affiché
function filterAuditLogs(q) {
  const needle = q.trim().toLowerCase();
  document.querySelectorAll('#logsContainer tbody tr').forEach(tr => {
    tr.hidden = needle && !tr.textContent.toLowerCase().includes(needle);
  });
}

// ── User actions ──────────────────────────────────────────

function openAddUserModal() {
  document.getElementById('userModalTitle').textContent = 'Créer un utilisateur';
  document.getElementById('userModalId').value = '';
  document.getElementById('newUserName').value = '';
  document.getElementById('newUserEmail').value = '';
  document.getElementById('newUserPassword').value = '';
  document.getElementById('newUserRole').value = 'USER';
  document.getElementById('userPasswordGroup').style.display = '';
  openModal('adminUserModal');
}

async function submitUserModal(e) {
  e.preventDefault();
  const id = document.getElementById('userModalId').value;
  const body = {
    name: document.getElementById('newUserName').value,
    email: document.getElementById('newUserEmail').value,
    password: document.getElementById('newUserPassword').value,
    role: document.getElementById('newUserRole').value,
  };
  try {
    if (id) { await apiPut(`/api/admin/users/${id}`, { name: body.name, role: body.role }); showToast('Utilisateur mis à jour', 'success'); }
    else { await apiPost('/api/admin/users', body); showToast('Utilisateur créé', 'success'); }
    closeModal('adminUserModal');
    await loadAdmin();
  } catch (err) { showToast(err.message, 'error'); }
}

async function toggleUserActive(userId, isActive) {
  try {
    await apiPut(`/api/admin/users/${userId}`, { is_active: !isActive });
    showToast(isActive ? 'Utilisateur désactivé' : 'Utilisateur activé', 'success');
    await loadAdmin();
  } catch (err) { showToast(err.message, 'error'); }
}

function openResetPasswordModal(userId, name) {
  document.getElementById('resetPwUserId').value = userId;
  document.getElementById('resetPwTitle').textContent = `Réinitialiser le mot de passe — ${name}`;
  document.getElementById('resetPwValue').value = '';
  openModal('resetPwModal');
}

async function submitResetPassword(e) {
  e.preventDefault();
  const userId = document.getElementById('resetPwUserId').value;
  try {
    await apiPost(`/api/admin/users/${userId}/reset-password`, { password: document.getElementById('resetPwValue').value });
    showToast('Mot de passe réinitialisé', 'success');
    closeModal('resetPwModal');
  } catch (err) { showToast(err.message, 'error'); }
}

function deleteUserConfirm(userId, name) {
  confirm('Supprimer l\'utilisateur', `Supprimer "${name}" définitivement ?`, async () => {
    try { await apiDelete(`/api/admin/users/${userId}`); showToast('Utilisateur supprimé', 'success'); await loadAdmin(); }
    catch (err) { showToast(err.message, 'error'); }
  });
}

// ── Coffre actions ────────────────────────────────────────

async function toggleAdminFavorite(coffreId) {
  try {
    await apiPut(`/api/coffres/${coffreId}/favorite`, {});
    const wasFav = _adminCoffres.find(c => c.id === coffreId)?.is_favorite;
    _adminCoffres.forEach(c => { c.is_favorite = false; });
    const target = _adminCoffres.find(c => c.id === coffreId);
    if (target) target.is_favorite = !wasFav;
    document.getElementById('admin-tab-coffres').querySelector('tbody').innerHTML = renderCoffreRows();
    showToast(target?.is_favorite ? `⭐ ${target.name} défini comme favori` : 'Favori retiré', 'success');
  } catch (err) {
    showToast('Erreur : ' + err.message, 'error');
  }
}

function openAddCoffreModal() {
  document.getElementById('coffreModalTitle').textContent = 'Créer un coffre';
  document.getElementById('coffreModalId').value = '';
  document.getElementById('coffreName').value = '';
  document.getElementById('coffreDesc').value = '';
  document.getElementById('coffreCombination').value = '';
  document.getElementById('coffreHint').value = '';
  document.getElementById('coffreComboStatus').textContent = '';
  openModal('adminCoffreModal');
}

function openEditCoffreModal(coffreId) {
  const c = _adminCoffres.find(x => x.id === coffreId);
  if (!c) return;
  document.getElementById('coffreModalTitle').textContent = 'Modifier le coffre';
  document.getElementById('coffreModalId').value = coffreId;
  document.getElementById('coffreName').value = c.name;
  document.getElementById('coffreDesc').value = c.description || '';
  document.getElementById('coffreCombination').value = '';
  document.getElementById('coffreHint').value = c.combination_hint || '';
  document.getElementById('coffreComboStatus').innerHTML = c.has_combination
    ? `<span style="color:var(--accent-green)">✓ Code enregistré${c.combination_hint ? ` — indice : "${escHtml(c.combination_hint)}"` : ''}</span>`
    : `<span style="color:var(--text-muted)">Aucun code enregistré</span>`;
  openModal('adminCoffreModal');
}

async function submitCoffreModal(e) {
  e.preventDefault();
  const id = document.getElementById('coffreModalId').value;
  const body = { name: document.getElementById('coffreName').value, description: document.getElementById('coffreDesc').value || null };
  const combination = document.getElementById('coffreCombination').value.trim();
  const hint = document.getElementById('coffreHint').value.trim();
  try {
    let coffreId = id;
    if (id) {
      await apiPut(`/api/admin/coffres/${id}`, body);
    } else {
      const res = await apiPost('/api/admin/coffres', body);
      coffreId = res.id;
    }
    // Si un code est saisi, l'enregistrer via l'endpoint dédié (chiffré AES-256)
    if (combination && coffreId) {
      await apiPut(`/api/coffres/${coffreId}/combination`, { combination, hint: hint || null });
    }
    showToast(id ? 'Coffre mis à jour' : 'Coffre créé', 'success');
    closeModal('adminCoffreModal');
    await loadAdmin();
  } catch (err) { showToast(err.message, 'error'); }
}

function deleteCoffreConfirm(id, name) {
  confirm('Supprimer le coffre', `Supprimer "${name}" ? Le solde doit être à zéro.`, async () => {
    try { await apiDelete(`/api/admin/coffres/${id}`); showToast('Coffre supprimé', 'success'); await loadAdmin(); }
    catch (err) { showToast(err.message, 'error'); }
  });
}

// ── Modal HTML ────────────────────────────────────────────

function buildAdminModals() {
  return `
    <div class="modal-overlay" id="adminUserModal">
      <div class="modal">
        <div class="modal-header"><span class="modal-title" id="userModalTitle">Créer un utilisateur</span><button class="modal-close" onclick="closeModal('adminUserModal')">✕</button></div>
        <form onsubmit="submitUserModal(event)" class="form-grid">
          <div class="form-group"><label class="form-label">Nom</label><input type="text" class="form-input" id="newUserName" required/></div>
          <div class="form-group"><label class="form-label">Email</label><input type="email" class="form-input" id="newUserEmail" required/></div>
          <div class="form-group" id="userPasswordGroup"><label class="form-label">Mot de passe</label><input type="password" class="form-input" id="newUserPassword" minlength="8"/></div>
          <div class="form-group"><label class="form-label">Rôle</label>
            <select class="form-select" id="newUserRole"><option value="USER">Utilisateur (lecture seule)</option><option value="ADMIN">Administrateur</option></select>
          </div>
          <input type="hidden" id="userModalId"/>
          <div class="form-actions"><button type="button" class="btn btn-secondary" onclick="closeModal('adminUserModal')">Annuler</button><button type="submit" class="btn btn-primary">Enregistrer</button></div>
        </form>
      </div>
    </div>
    <div class="modal-overlay" id="resetPwModal">
      <div class="modal" style="max-width:380px">
        <div class="modal-header"><span class="modal-title" id="resetPwTitle">Réinitialiser</span><button class="modal-close" onclick="closeModal('resetPwModal')">✕</button></div>
        <form onsubmit="submitResetPassword(event)">
          <div class="form-group" style="margin-bottom:20px"><label class="form-label">Nouveau mot de passe</label><input type="password" class="form-input" id="resetPwValue" minlength="8" required/></div>
          <input type="hidden" id="resetPwUserId"/>
          <div class="form-actions"><button type="button" class="btn btn-secondary" onclick="closeModal('resetPwModal')">Annuler</button><button type="submit" class="btn btn-danger">Réinitialiser</button></div>
        </form>
      </div>
    </div>
    <div class="modal-overlay" id="adminCoffreModal">
      <div class="modal">
        <div class="modal-header"><span class="modal-title" id="coffreModalTitle">Créer un coffre</span><button class="modal-close" onclick="closeModal('adminCoffreModal')">✕</button></div>
        <form onsubmit="submitCoffreModal(event)" class="form-grid">
          <div class="form-group full"><label class="form-label">Nom</label><input type="text" class="form-input" id="coffreName" required/></div>
          <div class="form-group full"><label class="form-label">Description</label><textarea class="form-textarea" id="coffreDesc" rows="2"></textarea></div>
          <div class="form-group full" style="border-top:1px solid var(--border);padding-top:14px;margin-top:4px">
            <div style="font-size:11px;font-weight:600;color:var(--text-secondary);text-transform:uppercase;letter-spacing:.08em;margin-bottom:10px">🔑 Code d'accès (chiffré AES-256)</div>
            <div id="coffreComboStatus" style="font-size:12px;color:var(--text-muted);margin-bottom:8px"></div>
          </div>
          <div class="form-group full"><label class="form-label">Code / Combinaison <span style="color:var(--text-muted);font-weight:400">(laisser vide pour ne pas modifier)</span></label><input type="text" class="form-input" id="coffreCombination" placeholder="ex: A-23-B-07" autocomplete="off"/></div>
          <div class="form-group full"><label class="form-label">Indice mémo <span style="color:var(--text-muted);font-weight:400">(stocké en clair)</span></label><input type="text" class="form-input" id="coffreHint" placeholder="ex: Date d'anniversaire"/></div>
          <input type="hidden" id="coffreModalId"/>
          <div class="form-actions"><button type="button" class="btn btn-secondary" onclick="closeModal('adminCoffreModal')">Annuler</button><button type="submit" class="btn btn-primary">Enregistrer</button></div>
        </form>
      </div>
    </div>`;
}
