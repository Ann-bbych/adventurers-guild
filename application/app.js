const THEME_KEY = 'adventurers_guild_frieren_theme';
const API_BASE = '';

/* ==========================================================================
   1. ПОЧАТКОВА СТРУКТУРА ДАНИХ (ЗАВАНТАЖУЄТЬСЯ З БЕКЕНДУ ЧЕРЕЗ API)
   ========================================================================== */
function getEmptyData() {
  return {
    guilds: [],
    members: [],
    teams: [],
    team_members: [],
    tournaments: [],
    tournament_teams: [],
    expeditions: [],
    expedition_participants: [],
    training_sessions: [],
    training_reviews: [],
    artifacts: [],
    artifact_awards: []
  };
}

/* ==========================================================================
   2. СТАН ДОДАТКУ, ТЕМИ ТА 6 РОЛЕЙ
   ========================================================================== */
let db = getEmptyData();
let currentView = 'overview';
let currentRole = 'admin';
let activeTournamentId = null;
let activeReportId = 1;
let currentModalType = null;

const reportState = {
  loading: false,
  error: null,
  rows: []
};

const uiState = {
  search: '',
  filterGuild: 'all',
  filterRarity: 'all',
  filterStatus: 'all',
  artifactsTab: 'catalog',
  trainingTab: 'sessions',
  q7Year: '2026',
  q12Year: '2025',
  q19TeamId: 1,
  q20TournamentId: 1
};

const ROLES = {
  admin: {
    name: 'Адміністратор',
    short: 'Повний доступ до керування порталом',
    canAdd: ['guilds', 'members', 'teams', 'team_members', 'tournaments', 'tournament_teams', 'expeditions', 'expedition_participants', 'artifacts', 'artifact_awards', 'training', 'reviews'],
    canJudge: true
  },
  guild_leader: {
    name: 'Лідер гільдії',
    short: 'Керування членами, подіями та нагородами',
    canAdd: ['members', 'teams', 'tournaments', 'expeditions', 'expedition_participants', 'artifacts', 'artifact_awards'],
    canJudge: false
  },
  team_captain: {
    name: 'Капітан команди',
    short: 'Склад команди та реєстрація на турніри',
    canAdd: ['teams', 'team_members', 'tournament_teams'],
    canJudge: false
  },
  instructor: {
    name: 'Інструктор',
    short: 'Організація тренувань та перегляд оцінок',
    canAdd: ['training'],
    canJudge: false
  },
  adventurer: {
    name: 'Шукач пригод',
    short: 'Участь у подорожах та відгуки про тренування',
    canAdd: ['expedition_participants', 'reviews'],
    canJudge: false
  },
  judge: {
    name: 'Суддя',
    short: 'Внесення місць і підтвердження результатів турніру',
    canAdd: [],
    canJudge: true
  }
};

function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  const icon = document.getElementById('themeIcon');
  const lbl = document.getElementById('themeLabel');
  if (theme === 'memories') {
    icon.textContent = '🌠';
    lbl.textContent = 'Метеоритний дощ Ери';
  } else {
    icon.textContent = '🌿';
    lbl.textContent = 'Спогади Ельфійки';
  }
  try { localStorage.setItem(THEME_KEY, theme); } catch (e) {}
}

function toggleTheme() {
  const curr = document.documentElement.getAttribute('data-theme') || 'memories';
  const next = curr === 'memories' ? 'meteor' : 'memories';
  applyTheme(next);
  showToast(next === 'memories' ? 'Тема: Спогади Ельфійки (Світла)' : 'Тема: Метеоритний дощ Ери (Темна)');
}

async function loadFromServer() {
  try {
    const res = await fetch(`${API_BASE}/api/data`);
    const json = await res.json();
    if (!res.ok) throw new Error(json.error || 'Помилка завантаження даних');
    db = Object.assign(getEmptyData(), json);

    if (db.tournaments.length && !db.tournaments.some(t => t.tournament_id === activeTournamentId)) {
      const planned = db.tournaments.find(t => t.status === 'Planned');
      activeTournamentId = planned ? planned.tournament_id : db.tournaments[0].tournament_id;
    }
    if (db.teams.length && !db.teams.some(t => t.team_id === Number(uiState.q19TeamId))) {
      uiState.q19TeamId = db.teams[0].team_id;
    }
    const completedTours = db.tournaments.filter(t => t.status === 'Completed');
    if (completedTours.length && !completedTours.some(t => t.tournament_id === Number(uiState.q20TournamentId))) {
      uiState.q20TournamentId = completedTours[0].tournament_id;
    }

    renderAll();
    if (currentView === 'analytics') {
      fetchReportData(activeReportId);
    }
  } catch (err) {
    console.error(err);
    showToast('Помилка підключення до сервера: ' + err.message);
    return false;
  }
  return true;
}

async function refreshData() {
  if (await loadFromServer()) showToast('Дані оновлено.');
}

const canAdd = key => ROLES[currentRole].canAdd.includes(key);
const canJudge = () => ROLES[currentRole].canJudge;

/* ==========================================================================
   3. ДОПОМІЖНІ ФУНКЦІЇ ТА РОЗРАХУНОК РЕЙТИНГУ ГІЛЬДІЙ
   ========================================================================== */
const guildById = id => db.guilds.find(g => g.guild_id === Number(id));
const memberById = id => db.members.find(m => m.member_id === Number(id));
const teamById = id => db.teams.find(t => t.team_id === Number(id));
const artifactById = id => db.artifacts.find(a => a.artifact_id === Number(id));
const expeditionById = id => db.expeditions.find(e => e.expedition_id === Number(id));
const tournamentById = id => db.tournaments.find(t => t.tournament_id === Number(id));
const sessionById = id => db.training_sessions.find(s => s.session_id === Number(id));

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatGold(v) {
  return Number(v || 0).toLocaleString('uk-UA') + ' зол.';
}

function formatStatusLabel(status) {
  if (status === 'Completed') return 'Завершено';
  if (status === 'Planned') return 'Заплановано';
  if (status === 'Cancelled') return 'Скасовано';
  return status || '—';
}

function statusBadge(status) {
  if (status === 'Completed') return '<span class="badge badge-success">Завершено</span>';
  if (status === 'Planned') return '<span class="badge badge-gold">Заплановано</span>';
  if (status === 'Cancelled') return '<span class="badge badge-muted">Скасовано</span>';
  return `<span class="badge badge-muted">${escapeHtml(status || '—')}</span>`;
}

function rarityBadge(rarity) {
  if (rarity === 'Легендарний') return `<span class="badge badge-gold">✦ ${escapeHtml(rarity)}</span>`;
  if (rarity === 'Рідкісний') return `<span class="badge badge-lavender">❀ ${escapeHtml(rarity)}</span>`;
  return `<span class="badge badge-sage">• ${escapeHtml(rarity)}</span>`;
}

function starsHtml(rating) {
  const r = Math.round(Number(rating) || 0);
  let s = '<span class="stars">';
  for (let i = 1; i <= 5; i++) {
    s += `<svg width="14" height="14" viewBox="0 0 24 24" fill="${i <= r ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2" class="${i <= r ? '' : 'star-empty'}"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>`;
  }
  return s + '</span>';
}

function showToast(msg) {
  const box = document.getElementById('toastContainer');
  const el = document.createElement('div');
  el.className = 'toast';
  el.innerHTML = `<span style="color:#DFBC74; font-size:14px;">✦</span><span>${escapeHtml(msg)}</span>`;
  box.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transition = 'opacity 0.25s ease';
    setTimeout(() => el.remove(), 260);
  }, 3200);
}

function computeGuildRating(guildId) {
  const guildTeams = new Set(db.teams.filter(t => t.guild_id === Number(guildId)).map(t => t.team_id));
  let participations = 0;
  let points = 0;
  db.tournament_teams.forEach(tt => {
    if (!guildTeams.has(tt.team_id)) return;
    const tr = tournamentById(tt.tournament_id);
    if (!tr || tr.status !== 'Completed') return;
    participations += 1;
    if (tt.placement === 1) points += 5;
    else if (tt.placement === 2) points += 3;
    else if (tt.placement === 3) points += 1;
  });
  const maxPoints = 5 * participations;
  const rating = maxPoints > 0 ? +((points * 100) / maxPoints).toFixed(2) : 0;
  return { participations, points, maxPoints, rating };
}

function getTeamCaptain(teamId) {
  const cap = db.team_members.find(tm => tm.team_id === Number(teamId) && tm.is_captain);
  return cap ? memberById(cap.member_id) : null;
}

/* ==========================================================================
   4. НАВІГАЦІЯ (9 ПУНКТІВ)
   ========================================================================== */
const NAV_ITEMS = [
  { id: 'overview', label: 'Огляд', title: 'Огляд гільдій', subtitle: 'Єдине середовище для управління діяльністю гільдій', icon: 'grid', ctaKey: null },
  { id: 'guilds', label: 'Гільдії', title: 'Гільдії', subtitle: 'Облік гільдій, лідери та динамічний рейтинг за турнірами', icon: 'shield', ctaKey: 'guilds', ctaLabel: 'Додати гільдію' },
  { id: 'members', label: 'Учасники', title: 'Учасники гільдій', subtitle: 'Реєстр шукачів пригод та їхня участь у командах', icon: 'users', ctaKey: 'members', ctaLabel: 'Додати учасника' },
  { id: 'teams', label: 'Команди', title: 'Команди', subtitle: 'Склад команд, капітани та здобуті нагороди', icon: 'flag', ctaKey: 'teams', ctaLabel: 'Створити команду' },
  { id: 'tournaments', label: 'Турніри', title: 'Турніри та результати', subtitle: 'Заплановані та завершені турніри, розподіл призових місць', icon: 'trophy', ctaKey: 'tournaments', ctaLabel: 'Новий турнір' },
  { id: 'expeditions', label: 'Подорожі', title: 'Подорожі', subtitle: 'Планування пригод, статуси та учасники з різних гільдій', icon: 'compass', ctaKey: 'expeditions', ctaLabel: 'Нова подорож' },
  { id: 'artifacts', label: 'Артефакти', title: 'Артефакти та присудження', subtitle: 'Каталог знайдених артефактів та історія нагороджень', icon: 'gem', ctaKey: 'artifacts', ctaLabel: 'Додати артефакт' },
  { id: 'training', label: 'Тренування', title: 'Тренування та відгуки', subtitle: 'Розклад тренувань та відгуки учасників', icon: 'book', ctaKey: 'training', ctaLabel: 'Нове тренування' },
  { id: 'analytics', label: 'Аналітика', title: 'Аналітика та звіти', subtitle: 'Зведена статистика гільдій, турнірів, подорожей і тренувань', icon: 'chart', ctaKey: null }
];

function navIconSvg(name) {
  const paths = {
    grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/>',
    shield: '<path d="M12 2L4 5v6c0 5.55 3.84 10.74 8 12 4.16-1.26 8-6.45 8-12V5l-8-3z"/>',
    users: '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
    flag: '<path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><line x1="4" y1="22" x2="4" y2="15"/>',
    trophy: '<path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"/><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"/><path d="M4 22h16"/><path d="M18 2H6v7a6 6 0 0 0 12 0V2Z"/>',
    compass: '<circle cx="12" cy="12" r="10"/><polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76"/>',
    gem: '<polygon points="6 3 18 3 22 9 12 22 2 9 6 3"/><polyline points="2 9 22 9"/>',
    book: '<path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/>',
    chart: '<line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/>'
  };
  return `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${paths[name] || ''}</svg>`;
}

function getNavBadge(id) {
  const m = {
    guilds: db.guilds.length,
    members: db.members.length,
    teams: db.teams.length,
    tournaments: db.tournaments.length,
    expeditions: db.expeditions.length,
    artifacts: db.artifacts.length,
    training: db.training_sessions.length,
    analytics: '20'
  };
  return m[id] ?? '';
}

function renderSidebar() {
  const nav = document.getElementById('sidebarNav');
  nav.innerHTML = NAV_ITEMS.map(item => {
    const badge = getNavBadge(item.id);
    return `
      <button class="nav-item ${currentView === item.id ? 'active' : ''}" onclick="navigate('${item.id}')">
        ${navIconSvg(item.icon)}
        <span>${item.label}</span>
        ${badge !== '' ? `<span class="nav-count">${badge}</span>` : ''}
      </button>`;
  }).join('');
}

function navigate(viewId) {
  currentView = viewId;
  uiState.search = '';
  uiState.filterGuild = 'all';
  uiState.filterRarity = 'all';
  uiState.filterStatus = 'all';
  toggleSidebar(false);
  renderAll();
  if (viewId === 'analytics') {
    fetchReportData(activeReportId);
  }
}

function toggleSidebar(open) {
  document.getElementById('sidebar').classList.toggle('open', open);
  document.getElementById('sidebarOverlay').classList.toggle('open', open);
}

function changeRole(roleKey) {
  currentRole = roleKey;
  document.getElementById('roleSelect').value = roleKey;
  if (roleKey === 'judge') currentView = 'tournaments';
  showToast(`Активна роль: ${ROLES[roleKey].name}`);
  renderAll();
}

function updateTopbar() {
  const item = NAV_ITEMS.find(n => n.id === currentView) || NAV_ITEMS[0];
  document.getElementById('pageTitle').textContent = item.title;
  document.getElementById('pageSubtitle').textContent = item.subtitle;

  const role = ROLES[currentRole];
  document.getElementById('rolePermBadge').innerHTML = `<strong>${role.name}:</strong> ${role.short}`;

  const btn = document.getElementById('primaryCtaBtn');
  const lbl = document.getElementById('primaryCtaLabel');

  let ctaKey = item.ctaKey;
  let ctaLabel = item.ctaLabel || 'Додати запис';

  if (currentView === 'overview') {
    if (currentRole === 'judge') { ctaKey = 'open_judge'; ctaLabel = 'Робочий екран судді'; }
    else if (canAdd('expeditions')) { ctaKey = 'expeditions'; ctaLabel = 'Запланувати подорож'; }
    else if (canAdd('reviews')) { ctaKey = 'reviews'; ctaLabel = 'Залишити відгук'; }
    else if (canAdd('training')) { ctaKey = 'training'; ctaLabel = 'Нове тренування'; }
    else if (canAdd('teams')) { ctaKey = 'teams'; ctaLabel = 'Створити команду'; }
  } else if (currentView === 'training' && (uiState.trainingTab === 'reviews' || currentRole === 'adventurer')) {
    ctaKey = 'reviews';
    ctaLabel = 'Залишити відгук';
  } else if (currentView === 'tournaments' && currentRole === 'team_captain') {
    ctaKey = 'tournament_teams';
    ctaLabel = 'Зареєструвати команду';
  } else if (currentView === 'artifacts' && uiState.artifactsTab === 'awards') {
    ctaKey = 'artifact_awards';
    ctaLabel = 'Присудити артефакт';
  }

  if (ctaKey === 'open_judge') {
    btn.style.display = 'inline-flex';
    btn.dataset.cta = 'open_judge';
    lbl.textContent = ctaLabel;
  } else if (ctaKey && canAdd(ctaKey)) {
    btn.style.display = 'inline-flex';
    btn.dataset.cta = ctaKey;
    lbl.textContent = ctaLabel;
  } else {
    btn.style.display = 'none';
  }
}

function handlePrimaryCta() {
  const key = document.getElementById('primaryCtaBtn').dataset.cta;
  if (key === 'open_judge') return navigate('tournaments');
  if (key) openModal(key);
}

/* ==========================================================================
   5. КОНФІГУРАЦІЯ 20 АНАЛІТИЧНИХ ЗВІТІВ (ДАНІ ЗАВАНТАЖУЮТЬСЯ З /api/queries/<id>)
   ========================================================================== */
const REPORT_GROUPS = [
  { name: 'Гільдії та членство', ids: [1, 2, 3, 16] },
  { name: 'Турніри', ids: [4, 10, 20] },
  { name: 'Артефакти та нагороди', ids: [5, 9, 15, 17] },
  { name: 'Подорожі та події', ids: [7, 8, 11, 14, 18] },
  { name: 'Команди та тренування', ids: [6, 12, 13, 19] }
];

const REPORTS = {
  1: {
    id: 1,
    title: 'Список усіх гільдій із кількістю їхніх членів',
    columns: [
      { key: 'guild_id', label: 'ID' },
      { key: 'guild_name', label: 'Гільдія' },
      { key: 'member_count', label: 'Кількість членів', bar: true }
    ]
  },
  2: {
    id: 2,
    title: 'Гільдії, які володіють більше ніж трьома артефактами',
    columns: [
      { key: 'guild_id', label: 'ID' },
      { key: 'guild_name', label: 'Гільдія' },
      { key: 'artifact_count', label: 'Власних артефактів', bar: true }
    ]
  },
  3: {
    id: 3,
    title: 'Учасники, які беруть участь у двох або більше командах',
    columns: [
      { key: 'member_id', label: 'ID' },
      { key: 'full_name', label: 'Учасник' },
      { key: 'team_count', label: 'К-сть команд', bar: true }
    ]
  },
  4: {
    id: 4,
    title: 'Турніри, на яких брали участь щонайменше три команди з однієї гільдії',
    columns: [
      { key: 'tournament_id', label: 'ID' },
      { key: 'tournament_name', label: 'Турнір' },
      { key: 'held_date', label: 'Дата проведення' }
    ]
  },
  5: {
    id: 5,
    title: 'Команди, які виграли хоча б один артефакт',
    columns: [
      { key: 'team_id', label: 'ID' },
      { key: 'team_name', label: 'Команда' },
      { key: 'artifact_count', label: 'Здобуто артефактів', bar: true }
    ]
  },
  6: {
    id: 6,
    title: 'Учасники з найвищими оцінками за тренування',
    columns: [
      { key: 'member_id', label: 'ID' },
      { key: 'full_name', label: 'Учасник' },
      { key: 'rating', label: 'Оцінка', bar: true, max: 5 }
    ]
  },
  7: {
    id: 7,
    title: 'Усі подорожі, організовані гільдіями у вибраний рік',
    paramHtml: () => `
      <label class="form-label">Рік:</label>
      <select class="select" onchange="uiState.q7Year = this.value; fetchReportData(7);">
        <option value="2024" ${uiState.q7Year === '2024' ? 'selected' : ''}>2024</option>
        <option value="2025" ${uiState.q7Year === '2025' ? 'selected' : ''}>2025</option>
        <option value="2026" ${uiState.q7Year === '2026' ? 'selected' : ''}>2026</option>
      </select>`,
    getParams: () => ({ year: uiState.q7Year }),
    columns: [
      { key: 'title', label: 'Подорож' },
      { key: 'guild_name', label: 'Гільдія-організатор' },
      { key: 'start_date', label: 'Початок' },
      { key: 'end_date', label: 'Завершення' }
    ]
  },
  8: {
    id: 8,
    title: 'Середня кількість учасників подорожей для кожної гільдії',
    columns: [
      { key: 'guild_id', label: 'ID' },
      { key: 'guild_name', label: 'Гільдія' },
      { key: 'avg_participant_count', label: 'Середня к-сть учасників', bar: true, format: v => v ?? '0' }
    ]
  },
  9: {
    id: 9,
    title: 'Команди з найбільшими колекціями артефактів',
    columns: [
      { key: 'team_id', label: 'ID' },
      { key: 'team_name', label: 'Команда' },
      { key: 'artifact_count', label: 'К-сть артефактів', bar: true }
    ]
  },
  10: {
    id: 10,
    title: 'Турніри з командами, що належать до різних гільдій',
    columns: [
      { key: 'tournament_name', label: 'Турнір' },
      { key: 'held_date', label: 'Дата' },
      { key: 'status', label: 'Статус', format: formatStatusLabel },
      { key: 'guild_count', label: 'Різних гільдій', bar: true }
    ]
  },
  11: {
    id: 11,
    title: 'Учасники, які відвідали найбільше подорожей',
    columns: [
      { key: 'member_id', label: 'ID' },
      { key: 'full_name', label: 'Учасник' },
      { key: 'expedition_count', label: 'Завершених подорожей', bar: true }
    ]
  },
  12: {
    id: 12,
    title: 'Гільдії, які проводять більше трьох тренувань щомісяця (усі 12 місяців)',
    paramHtml: () => `
      <label class="form-label">Рік:</label>
      <select class="select" onchange="uiState.q12Year = this.value; fetchReportData(12);">
        <option value="2025" ${uiState.q12Year === '2025' ? 'selected' : ''}>2025</option>
        <option value="2026" ${uiState.q12Year === '2026' ? 'selected' : ''}>2026</option>
      </select>`,
    getParams: () => ({ year: uiState.q12Year }),
    columns: [
      { key: 'guild_id', label: 'ID' },
      { key: 'guild_name', label: 'Гільдія' }
    ]
  },
  13: {
    id: 13,
    title: 'Середній рейтинг тренувань для кожної гільдії',
    columns: [
      { key: 'guild_id', label: 'ID' },
      { key: 'guild_name', label: 'Гільдія' },
      { key: 'avg_training_rating', label: 'Середній рейтинг (1–5)', bar: true, max: 5, format: v => v ?? '—' }
    ]
  },
  14: {
    id: 14,
    title: 'Подорожі, в яких брали участь представники різних гільдій',
    columns: [
      { key: 'title', label: 'Подорож' },
      { key: 'start_date', label: 'Початок' },
      { key: 'end_date', label: 'Завершення' },
      { key: 'guild_count', label: 'Різних гільдій', bar: true }
    ]
  },
  15: {
    id: 15,
    title: 'Команди із загальною вартістю всіх здобутих артефактів',
    columns: [
      { key: 'team_id', label: 'ID' },
      { key: 'team_name', label: 'Команда' },
      { key: 'total_artifact_value', label: 'Загальна вартість', bar: true, format: formatGold }
    ]
  },
  16: {
    id: 16,
    bonus: true,
    title: 'Загальний рейтинг гільдій за результатами турнірів',
    columns: [
      { key: 'guild_name', label: 'Гільдія' },
      { key: 'participation_count', label: 'Виступів' },
      { key: 'total_points', label: 'Здобуто балів' },
      { key: 'guild_rating', label: 'Рейтинг (%)', bar: true, max: 100 }
    ]
  },
  17: {
    id: 17,
    bonus: true,
    title: 'Повний каталог артефактів (походження та власники)',
    columns: [
      { key: 'artifact_name', label: 'Артефакт' },
      { key: 'rarity', label: 'Рідкість' },
      { key: 'value', label: 'Вартість', format: formatGold },
      { key: 'owner_type', label: 'Тип власника' },
      { key: 'owner_name', label: 'Власник' },
      { key: 'award_event', label: 'Подія нагородження' }
    ]
  },
  18: {
    id: 18,
    bonus: true,
    title: 'Список запланованих подій, впорядкованих за датою',
    columns: [
      { key: 'event_type', label: 'Тип події' },
      { key: 'event_name', label: 'Назва' },
      { key: 'event_date', label: 'Дата' },
      { key: 'organizer_guild', label: 'Організатор' }
    ]
  },
  19: {
    id: 19,
    bonus: true,
    title: 'Склад вибраної команди (капітан — перший)',
    paramHtml: () => `
      <label class="form-label">Команда:</label>
      <select class="select" onchange="uiState.q19TeamId = Number(this.value); fetchReportData(19);">
        ${db.teams.map(t => `<option value="${t.team_id}" ${Number(uiState.q19TeamId) === t.team_id ? 'selected' : ''}>${escapeHtml(t.name)}</option>`).join('')}
      </select>`,
    getParams: () => ({ team_id: uiState.q19TeamId }),
    columns: [
      { key: 'full_name', label: 'Учасник' },
      { key: 'member_guild', label: 'Гільдія' },
      { key: 'team_role', label: 'Роль' },
      { key: 'joined_at', label: 'Дата приєднання' }
    ]
  },
  20: {
    id: 20,
    bonus: true,
    title: 'Результати вибраного завершеного турніру',
    paramHtml: () => `
      <label class="form-label">Завершений турнір:</label>
      <select class="select" onchange="uiState.q20TournamentId = Number(this.value); fetchReportData(20);">
        ${db.tournaments.filter(t => t.status === 'Completed').map(t => `<option value="${t.tournament_id}" ${Number(uiState.q20TournamentId) === t.tournament_id ? 'selected' : ''}>${escapeHtml(t.name)}</option>`).join('')}
      </select>`,
    getParams: () => ({ tournament_id: uiState.q20TournamentId }),
    columns: [
      { key: 'placement', label: 'Місце' },
      { key: 'team_name', label: 'Команда' },
      { key: 'guild_name', label: 'Гільдія' },
      { key: 'artifacts', label: 'Здобуті артефакти' }
    ]
  }
};

function selectReport(reportId) {
  activeReportId = reportId;
  fetchReportData(reportId);
}

async function fetchReportData(reportId) {
  const report = REPORTS[reportId] || REPORTS[1];
  reportState.loading = true;
  reportState.error = null;
  if (currentView === 'analytics') renderView();

  const params = report.getParams ? new URLSearchParams(report.getParams()).toString() : '';
  const url = `${API_BASE}/api/queries/${report.id}${params ? '?' + params : ''}`;

  try {
    const res = await fetch(url);
    const json = await res.json();
    if (!res.ok) throw new Error(json.error || 'Не вдалося завантажити звіт');
    reportState.rows = json.rows || [];
  } catch (err) {
    reportState.rows = [];
    reportState.error = err.message;
  } finally {
    reportState.loading = false;
    if (currentView === 'analytics') renderView();
  }
}

/* ==========================================================================
   6. РЕНДЕРИНГ УСІХ ЕКРАНІВ
   ========================================================================== */
function renderAll() {
  renderSidebar();
  updateTopbar();
  renderView();
}

function renderView() {
  const el = document.getElementById('viewContainer');
  const map = {
    overview: renderOverview,
    guilds: renderGuilds,
    members: renderMembers,
    teams: renderTeams,
    tournaments: renderTournaments,
    expeditions: renderExpeditions,
    artifacts: renderArtifacts,
    training: renderTraining,
    analytics: renderAnalytics
  };
  el.innerHTML = (map[currentView] || renderOverview)();
}

/* ---------- ЕКРАН 1: ОГЛЯД ---------- */
function renderOverview() {
  const completedExps = db.expeditions.filter(e => e.status === 'Completed').length;
  const guildStats = db.guilds.map(g => ({
    name: g.name,
    count: db.members.filter(m => m.guild_id === g.guild_id).length
  })).sort((a, b) => b.count - a.count).slice(0, 6);
  const maxMembers = Math.max(...guildStats.map(g => g.count), 1);

  const barColors = [
    'linear-gradient(90deg, #5B8CC4, #7EB2E6)',
    'linear-gradient(90deg, #7E7AA8, #B6AEE0)',
    'linear-gradient(90deg, #4E6E5D, #78A890)',
    'linear-gradient(90deg, #C5A059, #DFBC74)'
  ];

  const plannedEvents = [
    ...db.tournaments.filter(t => t.status === 'Planned').map(t => ({ type: 'Турнір', badge: 'badge-gold', name: t.name, date: t.held_date, guild: guildById(t.organizer_guild_id)?.name || '—', nav: 'tournaments' })),
    ...db.expeditions.filter(e => e.status === 'Planned').map(e => ({ type: 'Подорож', badge: 'badge-blue', name: e.title, date: e.start_date, guild: guildById(e.organizer_guild_id)?.name || '—', nav: 'expeditions' })),
    ...db.training_sessions.filter(s => s.status === 'Planned').map(s => ({ type: 'Тренування', badge: 'badge-sage', name: s.topic, date: s.session_date, guild: guildById(s.guild_id)?.name || '—', nav: 'training' }))
  ].sort((a, b) => String(a.date).localeCompare(String(b.date)));

  const topGuilds = db.guilds.map(g => ({ name: g.name, ...computeGuildRating(g.guild_id) }))
    .sort((a, b) => b.rating - a.rating).slice(0, 4);

  return `
    <section class="kpi-grid">
      <div class="kpi-card">
        <span class="kpi-ornament">❀</span>
        <div class="kpi-number">${db.guilds.length}</div>
        <div class="kpi-label">Гільдії</div>
        <div class="kpi-note">Активні об’єднання шукачів</div>
      </div>
      <div class="kpi-card gold-top">
        <span class="kpi-ornament">✦</span>
        <div class="kpi-number">${db.members.length}</div>
        <div class="kpi-label">Шукачі пригод</div>
        <div class="kpi-note">Зареєстровані учасники гільдій</div>
      </div>
      <div class="kpi-card lavender-top">
        <span class="kpi-ornament">✦</span>
        <div class="kpi-number">${db.teams.length}</div>
        <div class="kpi-label">Команди</div>
        <div class="kpi-note">Сформовані загони гільдій</div>
      </div>
      <div class="kpi-card sage-top">
        <span class="kpi-ornament">❀</span>
        <div class="kpi-number">${completedExps}</div>
        <div class="kpi-label">Завершені подорожі</div>
        <div class="kpi-note">Усього в архіві: ${db.expeditions.length}</div>
      </div>
    </section>

    <section class="overview-grid">
      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Члени гільдій</h2>
            <p class="card-subtitle">Топ гільдій за кількістю учасників</p>
          </div>
          <button class="btn btn-secondary btn-sm" onclick="navigate('guilds')">Усі гільдії →</button>
        </div>
        <div class="bar-chart">
          ${guildStats.map((g, i) => `
            <div class="bar-row">
              <div class="bar-row-meta">
                <span class="bar-row-name">${escapeHtml(g.name)}</span>
                <span class="bar-row-val">${g.count}</span>
              </div>
              <div class="bar-track">
                <div class="bar-fill" style="width:${Math.round((g.count / maxMembers) * 100)}%; background:${barColors[i % barColors.length]};"></div>
              </div>
            </div>`).join('')}
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Найближчі події</h2>
            <p class="card-subtitle">Заплановані турніри, подорожі й тренування</p>
          </div>
        </div>
        <div class="events-list">
          ${plannedEvents.map(ev => `
            <div class="event-item">
              <div>
                <div class="event-title">${escapeHtml(ev.name)}</div>
                <div class="event-meta">${escapeHtml(ev.guild)} · ${ev.date}</div>
              </div>
              <div style="display:flex; align-items:center; gap:8px;">
                <span class="badge ${ev.badge}">${ev.type}</span>
                <button class="btn btn-secondary btn-sm" onclick="navigate('${ev.nav}')">Відкрити</button>
              </div>
            </div>`).join('') || '<p style="color:var(--text-secondary)">Немає запланованих подій.</p>'}
        </div>
      </div>
    </section>

    <section class="workflow-strip">
      <div class="flow-banner">
        <div>
          <div style="font-size:11.5px; text-transform:uppercase; letter-spacing:0.1em; color:#B6C2C7; margin-bottom:6px;">
            ✦ Хроніки гільдій · Єдиний портал
          </div>
          <div class="flow-steps">
            <span>Учасники</span>
            <span class="flow-arrow">→</span>
            <span>Події</span>
            <span class="flow-arrow">→</span>
            <span>Артефакти</span>
          </div>
        </div>
        <div style="font-size:13.5px; color:#D5DCE0;">
          Усе життя гільдій в одному місці: формуйте команди, плануйте подорожі, підбивайте підсумки турнірів і відстежуйте історію здобутих артефактів.
        </div>
        <div>
          <button class="btn btn-gold btn-sm" onclick="navigate('analytics')">✦ Відкрити аналітику</button>
        </div>
      </div>

      <div class="card">
        <div class="card-header" style="margin-bottom:10px;">
          <div>
            <h2 class="card-title">Рейтинг гільдій</h2>
            <p class="card-subtitle">За результатами завершених турнірів</p>
          </div>
          <button class="btn btn-secondary btn-sm" onclick="activeReportId=16; navigate('analytics');">Повний рейтинг</button>
        </div>
        <div style="display:flex; flex-direction:column; gap:8px;">
          ${topGuilds.map((g, idx) => `
            <div style="display:flex; justify-content:space-between; align-items:center; padding:8px 12px; border-radius:8px; background:var(--bg-elevated); border:1px solid var(--border-subtle);">
              <span><strong class="font-serif" style="font-size:17px; color:${idx === 0 ? 'var(--accent-gold-dark)' : 'var(--accent-blue)'};">#${idx + 1}</strong> &nbsp;${escapeHtml(g.name)}</span>
              <span class="badge badge-gold">${g.rating}%</span>
            </div>`).join('')}
        </div>
      </div>
    </section>`;
}

/* ---------- ЕКРАН 2: ТУРНІРИ ---------- */
function renderTournaments() {
  const tour = tournamentById(activeTournamentId) || db.tournaments[0];
  const org = tour ? guildById(tour.organizer_guild_id) : null;
  const entries = tour
    ? db.tournament_teams.filter(tt => tt.tournament_id === tour.tournament_id)
        .sort((a, b) => (a.placement || 999) - (b.placement || 999))
    : [];
  const editable = canJudge() && tour?.status === 'Planned';

  return `
    <div class="toolbar">
      <div class="toolbar-filters">
        <label class="form-label" style="margin-right:4px;">Обраний турнір:</label>
        <select class="select" onchange="activeTournamentId=Number(this.value); renderView();">
          ${db.tournaments.map(t => `<option value="${t.tournament_id}" ${t.tournament_id === tour?.tournament_id ? 'selected' : ''}>${escapeHtml(t.name)} (${formatStatusLabel(t.status)})</option>`).join('')}
        </select>
        ${canAdd('tournament_teams') && tour?.status === 'Planned' ? `<button class="btn btn-secondary btn-sm" onclick="openModal('tournament_teams')">+ Зареєструвати команду</button>` : ''}
      </div>
      ${!canJudge() ? `<button class="btn btn-gold btn-sm" onclick="changeRole('judge')">✦ Режим Судді</button>` : `<span class="badge badge-dark">✦ Режим Судді активний</span>`}
    </div>

    <section class="card" style="margin-bottom:22px;">
      <div class="card-header">
        <div>
          <h2 class="card-title" style="font-size:26px;">${escapeHtml(tour?.name || 'Турнір')}</h2>
          <p class="card-subtitle">Організатор: <strong>${escapeHtml(org?.name || '—')}</strong> · Дата: ${tour?.held_date || '—'}</p>
        </div>
        ${statusBadge(tour?.status)}
      </div>

      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Команда</th>
              <th>Гільдія</th>
              <th>Місце</th>
              <th>Присуджені артефакти</th>
            </tr>
          </thead>
          <tbody>
            ${entries.map(e => {
              const t = teamById(e.team_id);
              const g = t ? guildById(t.guild_id) : null;
              const arts = db.artifact_awards
                .filter(aa => aa.team_id === e.team_id && aa.tournament_id === tour.tournament_id)
                .map(aa => artifactById(aa.artifact_id)?.name).filter(Boolean);
              return `
                <tr>
                  <td><strong>${escapeHtml(t?.name || '—')}</strong></td>
                  <td>${escapeHtml(g?.name || '—')}</td>
                  <td>
                    ${editable
                      ? `<input type="number" min="1" max="99" class="score-input" value="${e.placement ?? ''}" placeholder="—" onchange="updateLivePlacement(${e.tournament_team_id}, this.value)" />`
                      : `<strong class="font-serif" style="font-size:19px;">${e.placement ?? '—'}</strong>`}
                  </td>
                  <td>${arts.length ? `<span class="badge badge-gold">✦ ${escapeHtml(arts.join(', '))}</span>` : '<span style="color:var(--text-secondary)">—</span>'}</td>
                </tr>`;
            }).join('') || '<tr><td colspan="4" style="text-align:center; color:var(--text-secondary);">Команди ще не зареєстровані</td></tr>'}
          </tbody>
        </table>
      </div>

      ${editable ? `
        <div style="display:flex; gap:12px; flex-wrap:wrap; margin-top:16px;">
          <button class="btn btn-primary" onclick="confirmTournamentResults(${tour.tournament_id})">✦ Завершити турнір</button>
          <button class="btn btn-secondary" onclick="changeEventStatus('tournaments', ${tour.tournament_id}, 'Cancelled')">Скасувати</button>
        </div>
        <div class="footnote">* Щоб завершити турнір, необхідно вказати підсумкове місце для кожної команди-учасниці.</div>
      ` : ''}
    </section>

    <section class="card">
      <div class="card-header">
        <div><h2 class="card-title">Реєстр усіх турнірів</h2></div>
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Назва</th><th>Організатор</th><th>Дата</th><th>Команд</th><th>Статус</th><th>Дія</th></tr></thead>
          <tbody>
            ${db.tournaments.map(t => `
              <tr>
                <td><strong>${escapeHtml(t.name)}</strong></td>
                <td>${escapeHtml(guildById(t.organizer_guild_id)?.name || '—')}</td>
                <td>${t.held_date}</td>
                <td>${db.tournament_teams.filter(tt => tt.tournament_id === t.tournament_id).length}</td>
                <td>${statusBadge(t.status)}</td>
                <td><button class="btn btn-secondary btn-sm" onclick="activeTournamentId=${t.tournament_id}; renderView();">Обрати</button></td>
              </tr>`).join('')}
          </tbody>
        </table>
      </div>
    </section>`;
}

function updateLivePlacement(ttId, val) {
  const row = db.tournament_teams.find(tt => tt.tournament_team_id === Number(ttId));
  if (row) row.placement = val ? Math.max(1, Number(val)) : null;
}

async function confirmTournamentResults(tournamentId) {
  const entries = db.tournament_teams.filter(tt => tt.tournament_id === Number(tournamentId));
  if (!entries.length) return showToast('Немає команд для підтвердження.');
  if (entries.some(e => !e.placement || e.placement < 1)) {
    return showToast('Вкажіть місце (> 0) для кожної команди перед завершенням турніру!');
  }
  try {
    const res = await fetch(`${API_BASE}/api/tournaments/${tournamentId}/confirm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ entries: entries.map(e => ({ tournament_team_id: e.tournament_team_id, team_id: e.team_id, placement: e.placement })) })
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error || 'Помилка підтвердження');
    await loadFromServer();
    showToast('Результати турніру підтверджено!');
  } catch (err) {
    showToast('Помилка: ' + err.message);
  }
}

/* ---------- ЕКРАН 3: ГІЛЬДІЇ ---------- */
function renderGuilds() {
  const q = uiState.search.toLowerCase();
  const list = db.guilds.filter(g => g.name.toLowerCase().includes(q));
  return `
    <div class="toolbar">
      <div class="toolbar-filters">
        <input type="text" class="input search-input" placeholder="Пошук гільдії..." value="${escapeHtml(uiState.search)}" oninput="uiState.search=this.value; renderView();" />
      </div>
      <span class="badge badge-lavender">Усього гільдій: ${list.length}</span>
    </div>
    <div class="cards-grid">
      ${list.map(g => {
        const leader = memberById(g.leader_member_id);
        const mCnt = db.members.filter(m => m.guild_id === g.guild_id).length;
        const tCnt = db.teams.filter(t => t.guild_id === g.guild_id).length;
        const aCnt = db.artifact_awards.filter(aa => aa.guild_id === g.guild_id).length;
        const r = computeGuildRating(g.guild_id);
        return `
          <div class="entity-card">
            <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:10px;">
              <div>
                <h3 style="font-size:21px;">${escapeHtml(g.name)}</h3>
                <div style="font-size:12px; color:var(--text-secondary);">Заснована: ${g.founded_date}</div>
              </div>
              <span class="badge badge-gold">✦ ${r.rating}%</span>
            </div>
            <div style="font-size:13px; color:var(--text-secondary);">
              Лідер: <strong style="color:var(--text-primary);">${escapeHtml(leader?.full_name || 'Не призначено')}</strong>
            </div>
            <div style="display:flex; gap:8px; flex-wrap:wrap;">
              <span class="badge badge-blue">${mCnt} учасників</span>
              <span class="badge badge-sage">${tCnt} команд</span>
              <span class="badge badge-gold">${aCnt} артефактів</span>
            </div>
          </div>`;
      }).join('')}
    </div>`;
}

/* ---------- ЕКРАН 4: УЧАСНИКИ ---------- */
function renderMembers() {
  const q = uiState.search.toLowerCase();
  const list = db.members.filter(m => {
    const matchText = m.full_name.toLowerCase().includes(q);
    const matchGuild = uiState.filterGuild === 'all' || m.guild_id === Number(uiState.filterGuild);
    return matchText && matchGuild;
  });
  return `
    <div class="toolbar">
      <div class="toolbar-filters">
        <input type="text" class="input search-input" placeholder="Пошук за ім’ям..." value="${escapeHtml(uiState.search)}" oninput="uiState.search=this.value; renderView();" />
        <select class="select" onchange="uiState.filterGuild=this.value; renderView();">
          <option value="all">Усі гільдії</option>
          ${db.guilds.map(g => `<option value="${g.guild_id}" ${uiState.filterGuild == g.guild_id ? 'selected' : ''}>${escapeHtml(g.name)}</option>`).join('')}
        </select>
      </div>
      <span class="badge badge-blue">Учасників: ${list.length}</span>
    </div>
    <div class="table-wrap">
      <table>
        <thead>
          <tr><th>ID</th><th>ПІБ</th><th>Гільдія</th><th>Команд</th><th>Подорожей</th><th>Дата вступу</th></tr>
        </thead>
        <tbody>
          ${list.map(m => {
            const tCnt = db.team_members.filter(tm => tm.member_id === m.member_id).length;
            const eCnt = db.expedition_participants.filter(ep => ep.member_id === m.member_id).length;
            return `
              <tr>
                <td>${m.member_id}</td>
                <td><strong>${escapeHtml(m.full_name)}</strong></td>
                <td>${escapeHtml(guildById(m.guild_id)?.name || '—')}</td>
                <td><span class="badge ${tCnt >= 2 ? 'badge-gold' : 'badge-muted'}">${tCnt}</span></td>
                <td>${eCnt}</td>
                <td>${m.joined_date}</td>
              </tr>`;
          }).join('')}
        </tbody>
      </table>
    </div>`;
}

/* ---------- ЕКРАН 5: КОМАНДИ ---------- */
function renderTeams() {
  const q = uiState.search.toLowerCase();
  const list = db.teams.filter(t => {
    const matchText = t.name.toLowerCase().includes(q);
    const matchGuild = uiState.filterGuild === 'all' || t.guild_id === Number(uiState.filterGuild);
    return matchText && matchGuild;
  });
  return `
    <div class="toolbar">
      <div class="toolbar-filters">
        <input type="text" class="input search-input" placeholder="Пошук команди..." value="${escapeHtml(uiState.search)}" oninput="uiState.search=this.value; renderView();" />
        <select class="select" onchange="uiState.filterGuild=this.value; renderView();">
          <option value="all">Усі гільдії</option>
          ${db.guilds.map(g => `<option value="${g.guild_id}" ${uiState.filterGuild == g.guild_id ? 'selected' : ''}>${escapeHtml(g.name)}</option>`).join('')}
        </select>
      </div>
      ${canAdd('team_members') ? `<button class="btn btn-secondary btn-sm" onclick="openModal('team_members')">+ Додати учасника в команду</button>` : ''}
    </div>
    <div class="cards-grid">
      ${list.map(t => {
        const roster = db.team_members.filter(tm => tm.team_id === t.team_id)
          .sort((a, b) => (b.is_captain ? 1 : 0) - (a.is_captain ? 1 : 0));
        const cap = getTeamCaptain(t.team_id);
        const arts = db.artifact_awards.filter(aa => aa.team_id === t.team_id);
        return `
          <div class="entity-card">
            <div style="display:flex; justify-content:space-between; align-items:flex-start;">
              <div>
                <h3 style="font-size:20px;">${escapeHtml(t.name)}</h3>
                <div style="font-size:12.5px; color:var(--accent-blue); font-weight:700;">${escapeHtml(guildById(t.guild_id)?.name || '—')}</div>
              </div>
              <span class="badge badge-gold">✦ ${arts.length} нагород</span>
            </div>
            <div style="font-size:12.5px; color:var(--text-secondary);">
              Капітан: <strong style="color:var(--text-primary);">${escapeHtml(cap?.full_name || 'Не призначено')}</strong> · Створена: ${t.created_date}
            </div>
            <div style="background:var(--bg-elevated); border:1px solid var(--border-subtle); border-radius:var(--radius-sm); padding:10px 12px; display:flex; flex-direction:column; gap:6px;">
              <div style="font-size:11px; text-transform:uppercase; color:var(--text-secondary); font-weight:700;">Склад команди (${roster.length}):</div>
              ${roster.map(tm => `
                <div style="display:flex; justify-content:space-between; align-items:center; font-size:12.5px;">
                  <span>${escapeHtml(memberById(tm.member_id)?.full_name || '—')} ${tm.is_captain ? '<span class="badge badge-gold" style="margin-left:4px;">Капітан</span>' : ''}</span>
                  ${canAdd('team_members') ? `<button class="btn-danger-link" onclick="removeTeamMember(${tm.team_member_id})">Прибрати</button>` : ''}
                </div>`).join('') || '<span style="font-size:12px; color:var(--text-secondary)">Немає учасників</span>'}
            </div>
          </div>`;
      }).join('')}
    </div>`;
}

async function removeTeamMember(tmId) {
  try {
    const res = await fetch(`${API_BASE}/api/team_members/${tmId}`, { method: 'DELETE' });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error || 'Помилка видалення');
    await loadFromServer();
    showToast('Учасника вилучено зі складу команди.');
  } catch (err) {
    showToast('Помилка: ' + err.message);
  }
}

/* ---------- ЕКРАН 6: ПОДОРОЖІ ---------- */
function renderExpeditions() {
  const list = db.expeditions.filter(e => {
    const mt = e.title.toLowerCase().includes(uiState.search.toLowerCase());
    const ms = uiState.filterStatus === 'all' || e.status === uiState.filterStatus;
    return mt && ms;
  });
  return `
    <div class="toolbar">
      <div class="toolbar-filters">
        <input type="text" class="input search-input" placeholder="Пошук подорожі..." value="${escapeHtml(uiState.search)}" oninput="uiState.search=this.value; renderView();" />
        <select class="select" onchange="uiState.filterStatus=this.value; renderView();">
          <option value="all">Усі статуси</option>
          <option value="Planned" ${uiState.filterStatus === 'Planned' ? 'selected' : ''}>Заплановані</option>
          <option value="Completed" ${uiState.filterStatus === 'Completed' ? 'selected' : ''}>Завершені</option>
          <option value="Cancelled" ${uiState.filterStatus === 'Cancelled' ? 'selected' : ''}>Скасовані</option>
        </select>
      </div>
      ${canAdd('expedition_participants') ? `<button class="btn btn-secondary btn-sm" onclick="openModal('expedition_participants')">+ Зареєструвати учасника</button>` : ''}
    </div>
    <div class="table-wrap">
      <table>
        <thead>
          <tr><th>Назва подорожі</th><th>Гільдія-організатор</th><th>Період</th><th>Статус</th><th>Учасники</th><th>Склад</th><th>Дії</th></tr>
        </thead>
        <tbody>
          ${list.map(e => {
            const eps = db.expedition_participants.filter(ep => ep.expedition_id === e.expedition_id);
            const gCnt = new Set(eps.map(ep => memberById(ep.member_id)?.guild_id).filter(Boolean)).size;
            return `
              <tr>
                <td><strong>${escapeHtml(e.title)}</strong></td>
                <td>${escapeHtml(guildById(e.organizer_guild_id)?.name || '—')}</td>
                <td>${e.start_date} — ${e.end_date || '—'}</td>
                <td>${statusBadge(e.status)}</td>
                <td>${eps.length} уч.</td>
                <td>${gCnt > 1 ? `<span class="badge badge-gold">✦ Міжгільдійна (${gCnt})</span>` : `<span class="badge badge-muted">Одна гільдія</span>`}</td>
                <td>${e.status === 'Planned' && ['admin','guild_leader'].includes(currentRole) ? eventButtons('expeditions', e.expedition_id) : '—'}</td>
              </tr>`;
          }).join('')}
        </tbody>
      </table>
    </div>`;
}

/* ---------- ЕКРАН 7: АРТЕФАКТИ ---------- */
function renderArtifacts() {
  const tab = uiState.artifactsTab;
  let content = '';
  if (tab === 'catalog') {
    const list = db.artifacts.filter(a => {
      const mt = a.name.toLowerCase().includes(uiState.search.toLowerCase());
      const mr = uiState.filterRarity === 'all' || a.rarity === uiState.filterRarity;
      return mt && mr;
    });
    content = `
      <div class="table-wrap">
        <table>
          <thead><tr><th>Назва</th><th>Рідкість</th><th>Вартість</th><th>Знайдено в подорожі</th><th>Власник</th></tr></thead>
          <tbody>
            ${list.map(a => {
              const aa = db.artifact_awards.find(x => x.artifact_id === a.artifact_id);
              const owner = aa
                ? (aa.guild_id ? `<span class="badge badge-blue">Гільдія: ${escapeHtml(guildById(aa.guild_id)?.name || '—')}</span>`
                               : `<span class="badge badge-gold">Команда: ${escapeHtml(teamById(aa.team_id)?.name || '—')}</span>`)
                : '<span class="badge badge-muted">Без власника</span>';
              return `
                <tr>
                  <td><strong>${escapeHtml(a.name)}</strong></td>
                  <td>${rarityBadge(a.rarity)}</td>
                  <td><strong style="color:var(--accent-gold-dark);">${formatGold(a.value)}</strong></td>
                  <td>${escapeHtml(expeditionById(a.discovered_expedition_id)?.title || '—')}</td>
                  <td>${owner}</td>
                </tr>`;
            }).join('')}
          </tbody>
        </table>
      </div>`;
  } else {
    content = `
      <div class="table-wrap">
        <table>
          <thead><tr><th>Артефакт</th><th>Тип власника</th><th>Власник</th><th>Подія</th><th>Дата присудження</th></tr></thead>
          <tbody>
            ${db.artifact_awards.map(aa => {
              const a = artifactById(aa.artifact_id);
              const isGuild = Boolean(aa.guild_id);
              const owner = isGuild ? guildById(aa.guild_id)?.name : teamById(aa.team_id)?.name;
              const event = isGuild ? expeditionById(aa.expedition_id)?.title : tournamentById(aa.tournament_id)?.name;
              return `
                <tr>
                  <td><strong>${escapeHtml(a?.name || '—')}</strong></td>
                  <td>${isGuild ? '<span class="badge badge-blue">Гільдія</span>' : '<span class="badge badge-gold">Команда</span>'}</td>
                  <td>${escapeHtml(owner || '—')}</td>
                  <td>${escapeHtml(event || '—')}</td>
                  <td>${aa.awarded_date}</td>
                </tr>`;
            }).join('')}
          </tbody>
        </table>
      </div>`;
  }

  return `
    <div class="tabs">
      <button class="tab-btn ${tab === 'catalog' ? 'active' : ''}" onclick="uiState.artifactsTab='catalog'; renderView(); updateTopbar();">Каталог (${db.artifacts.length})</button>
      <button class="tab-btn ${tab === 'awards' ? 'active' : ''}" onclick="uiState.artifactsTab='awards'; renderView(); updateTopbar();">Історія нагороджень (${db.artifact_awards.length})</button>
    </div>
    ${tab === 'catalog' ? `
      <div class="toolbar">
        <div class="toolbar-filters">
          <input type="text" class="input search-input" placeholder="Пошук артефакту..." value="${escapeHtml(uiState.search)}" oninput="uiState.search=this.value; renderView();" />
          <select class="select" onchange="uiState.filterRarity=this.value; renderView();">
            <option value="all">Усі рідкості</option>
            <option value="Звичайний" ${uiState.filterRarity === 'Звичайний' ? 'selected' : ''}>Звичайний</option>
            <option value="Рідкісний" ${uiState.filterRarity === 'Рідкісний' ? 'selected' : ''}>Рідкісний</option>
            <option value="Легендарний" ${uiState.filterRarity === 'Легендарний' ? 'selected' : ''}>Легендарний</option>
          </select>
        </div>
      </div>` : ''}
    ${content}`;
}

/* ---------- ЕКРАН 8: ТРЕНУВАННЯ ТА ВІДГУКИ ---------- */
function renderTraining() {
  const tab = uiState.trainingTab;
  return `
    <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:12px;">
      <div class="tabs">
        <button class="tab-btn ${tab === 'sessions' ? 'active' : ''}" onclick="uiState.trainingTab='sessions'; renderView(); updateTopbar();">Сесії тренувань (${db.training_sessions.length})</button>
        <button class="tab-btn ${tab === 'reviews' ? 'active' : ''}" onclick="uiState.trainingTab='reviews'; renderView(); updateTopbar();">Відгуки (${db.training_reviews.length})</button>
      </div>
      ${canAdd('reviews') ? `<button class="btn btn-secondary btn-sm" onclick="openModal('reviews')">+ Залишити відгук</button>` : ''}
    </div>
    ${tab === 'sessions' ? `
      <div class="table-wrap">
        <table>
          <thead><tr><th>Тема</th><th>Гільдія</th><th>Дата</th><th>Статус</th><th>Середня оцінка</th><th>Дії</th></tr></thead>
          <tbody>
            ${db.training_sessions.map(s => {
              const revs = db.training_reviews.filter(r => r.session_id === s.session_id);
              const avg = revs.length ? (revs.reduce((acc, r) => acc + r.rating, 0) / revs.length).toFixed(1) : null;
              return `
                <tr>
                  <td><strong>${escapeHtml(s.topic)}</strong></td>
                  <td>${escapeHtml(guildById(s.guild_id)?.name || '—')}</td>
                  <td>${s.session_date}</td>
                  <td>${statusBadge(s.status)}</td>
                  <td>${avg ? `${starsHtml(avg)} <span style="font-size:12px; color:var(--text-secondary)">(${avg})</span>` : '<span style="color:var(--text-secondary)">—</span>'}</td>
                  <td>${s.status === 'Planned' && ['admin','instructor'].includes(currentRole) ? eventButtons('training', s.session_id) : '—'}</td>
                </tr>`;
            }).join('')}
          </tbody>
        </table>
      </div>` : `
      <div class="cards-grid">
        ${[...db.training_reviews].reverse().map(r => `
          <div class="entity-card">
            <div style="display:flex; justify-content:space-between; align-items:center;">
              <strong>${escapeHtml(memberById(r.member_id)?.full_name || '—')}</strong>
              ${starsHtml(r.rating)}
            </div>
            <div style="font-size:12.5px; color:var(--accent-blue); font-weight:700;">${escapeHtml(sessionById(r.session_id)?.topic || '—')}</div>
            <p style="font-size:13px; color:var(--text-secondary);">«${escapeHtml(r.comment)}»</p>
          </div>`).join('')}
      </div>`}`;
}

/* ---------- ЕКРАН 9: АНАЛІТИКА ТА ЗВІТИ (ЧЕРЕЗ API БЕКЕНДУ) ---------- */
function renderAnalytics() {
  const report = REPORTS[activeReportId] || REPORTS[1];
  const rows = reportState.rows || [];

  const colMax = {};
  report.columns.forEach(c => {
    if (c.bar) colMax[c.key] = c.max || Math.max(...rows.map(r => Number(r[c.key]) || 0), 1);
  });

  let bodyHtml = '';
  if (reportState.loading) {
    bodyHtml = '<div style="padding:28px; text-align:center; color:var(--text-secondary);">Завантаження даних звіту...</div>';
  } else if (reportState.error) {
    bodyHtml = `<div style="padding:20px; text-align:center; color:var(--danger);">Помилка: ${escapeHtml(reportState.error)}</div>`;
  } else if (!rows.length) {
    bodyHtml = '<div style="padding:28px; text-align:center; color:var(--text-secondary);">За заданими параметрами записів не знайдено.</div>';
  } else {
    bodyHtml = `
      <div class="table-wrap">
        <table>
          <thead><tr>${report.columns.map(c => `<th>${escapeHtml(c.label)}</th>`).join('')}</tr></thead>
          <tbody>
            ${rows.map(row => `
              <tr>
                ${report.columns.map(c => {
                  const raw = row[c.key];
                  const disp = c.format ? c.format(raw) : escapeHtml(raw ?? '—');
                  if (c.bar) {
                    const pct = Math.min(100, Math.round(((Number(raw) || 0) / colMax[c.key]) * 100));
                    return `<td>
                      <div class="inline-bar-wrap">
                        <strong style="min-width:46px;">${disp}</strong>
                        <div class="inline-bar"><div class="inline-bar-fill" style="width:${pct}%"></div></div>
                      </div>
                    </td>`;
                  }
                  return `<td>${disp}</td>`;
                }).join('')}
              </tr>`).join('')}
          </tbody>
        </table>
      </div>
      <div style="font-size:12px; color:var(--text-secondary); margin-top:10px;">
        Рядків у результаті: <strong>${rows.length}</strong>
      </div>`;
  }

  return `
    <div class="analytics-layout">
      <div class="card query-sidebar">
        ${REPORT_GROUPS.map(grp => `
          <div class="query-cat-title">❀ ${grp.name}</div>
          ${grp.ids.map(id => {
            const item = REPORTS[id];
            const numLabel = String(id).padStart(2, '0');
            return `
              <button class="query-btn ${id === activeReportId ? 'active' : ''} ${item.bonus ? 'bonus' : ''}" onclick="selectReport(${id})">
                <span class="query-num">${numLabel}</span>
                <span>${escapeHtml(item.title)}</span>
              </button>`;
          }).join('')}
        `).join('')}
      </div>

      <div class="card">
        <div class="card-header">
          <div>
            <div style="display:flex; gap:6px; flex-wrap:wrap; margin-bottom:6px;">
              <span class="badge ${report.bonus ? 'badge-gold' : 'badge-blue'}">${report.bonus ? `✦ Розширений звіт №${report.id}` : `Звіт №${String(report.id).padStart(2, '0')}`}</span>
            </div>
            <h2 class="card-title">${escapeHtml(report.title)}</h2>
          </div>
          <div style="display:flex; gap:8px; flex-wrap:wrap;">
            <button class="btn btn-outline btn-sm" onclick="exportReportCSV()">Експорт CSV</button>
          </div>
        </div>

        ${report.paramHtml ? `
          <div style="display:flex; align-items:center; gap:12px; flex-wrap:wrap; padding:11px 14px; border-radius:var(--radius-sm); background:var(--bg-elevated); border:1px solid var(--border-subtle); margin-bottom:14px;">
            ${report.paramHtml()}
          </div>` : ''}

        <div style="margin-top:14px;">${bodyHtml}</div>
      </div>
    </div>`;
}

function exportReportCSV() {
  const report = REPORTS[activeReportId];
  if (!report || !reportState.rows.length) return showToast('Немає даних для експорту.');
  const header = report.columns.map(c => `"${c.label}"`).join(',');
  const lines = reportState.rows.map(r => report.columns.map(c => {
    const val = c.format ? c.format(r[c.key]) : (r[c.key] ?? '');
    return `"${String(val).replace(/"/g, '""')}"`;
  }).join(','));
  const blob = new Blob(['\uFEFF' + [header, ...lines].join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `adventurers_guild_report_${report.id}.csv`;
  a.click();
  URL.revokeObjectURL(url);
  showToast(`Звіт №${report.id} експортовано у CSV.`);
}

/* ==========================================================================
   7. МОДАЛЬНІ ФОРМИ ДОДАВАННЯ ЗАПИСІВ
   ========================================================================== */
function openModal(type) {
  if (!canAdd(type)) return showToast('Поточна роль не має прав для цієї дії.');
  currentModalType = type;
  const err = document.getElementById('formError');
  err.style.display = 'none';
  err.textContent = '';

  const today = new Date().toISOString().slice(0, 10);
  const guildOpts = db.guilds.map(g => `<option value="${g.guild_id}">${escapeHtml(g.name)}</option>`).join('');
  const memberOpts = db.members.map(m => `<option value="${m.member_id}">${escapeHtml(m.full_name)} (${escapeHtml(guildById(m.guild_id)?.name || '')})</option>`).join('');
  const teamOpts = db.teams.map(t => `<option value="${t.team_id}">${escapeHtml(t.name)} (${escapeHtml(guildById(t.guild_id)?.name || '')})</option>`).join('');
  const plannedTourOpts = db.tournaments.filter(t => t.status === 'Planned').map(t => `<option value="${t.tournament_id}">${escapeHtml(t.name)}</option>`).join('');
  const completedTourOpts = db.tournaments.filter(t => t.status === 'Completed').map(t => `<option value="${t.tournament_id}">${escapeHtml(t.name)}</option>`).join('');
  const plannedExpOpts = db.expeditions.filter(e => e.status === 'Planned').map(e => `<option value="${e.expedition_id}">${escapeHtml(e.title)}</option>`).join('');
  const completedExpOpts = db.expeditions.filter(e => e.status === 'Completed').map(e => `<option value="${e.expedition_id}">${escapeHtml(e.title)}</option>`).join('');
  const completedSessOpts = db.training_sessions.filter(s => s.status === 'Completed').map(s => `<option value="${s.session_id}">${escapeHtml(s.topic)} (${s.session_date})</option>`).join('');
  const awardedIds = new Set(db.artifact_awards.map(aa => aa.artifact_id));
  const freeArtOpts = db.artifacts.filter(a => !awardedIds.has(a.artifact_id)).map(a => `<option value="${a.artifact_id}">${escapeHtml(a.name)}</option>`).join('');

  const titles = {
    guilds: 'Нова гільдія',
    members: 'Новий учасник',
    teams: 'Нова команда',
    team_members: 'Додати учасника в команду',
    tournaments: 'Новий турнір',
    tournament_teams: 'Реєстрація команди на турнір',
    expeditions: 'Нова подорож',
    expedition_participants: 'Реєстрація учасника в подорож',
    artifacts: 'Новий артефакт',
    artifact_awards: 'Нагородження артефактом',
    training: 'Нове тренування',
    reviews: 'Відгук про тренування'
  };
  document.getElementById('modalTitle').textContent = titles[type] || 'Новий запис';

  const forms = {
    guilds: `
      <div class="form-group full"><label class="form-label">Назва гільдії *</label><input name="name" class="input" required placeholder="Наприклад: Орден Світанку" /></div>
      <div class="form-group full"><label class="form-label">Дата заснування *</label><input name="founded_date" type="date" value="${today}" class="input" required /></div>`,
    members: `
      <div class="form-group full"><label class="form-label">ПІБ учасника *</label><input name="full_name" class="input" required placeholder="Наприклад: Андрій Соколов" /></div>
      <div class="form-group"><label class="form-label">Гільдія *</label><select name="guild_id" class="select" required>${guildOpts}</select></div>
      <div class="form-group"><label class="form-label">Дата вступу *</label><input name="joined_date" type="date" value="${today}" class="input" required /></div>`,
    teams: `
      <div class="form-group full"><label class="form-label">Назва команди *</label><input name="name" class="input" required placeholder="Наприклад: Срібні Крила" /></div>
      <div class="form-group"><label class="form-label">Гільдія *</label><select name="guild_id" class="select" required>${guildOpts}</select></div>
      <div class="form-group"><label class="form-label">Дата створення *</label><input name="created_date" type="date" value="${today}" class="input" required /></div>`,
    team_members: `
      <div class="form-group full"><label class="form-label">Команда *</label><select name="team_id" class="select" required>${teamOpts}</select></div>
      <div class="form-group full"><label class="form-label">Учасник *</label><select name="member_id" class="select" required>${memberOpts}</select></div>
      <div class="form-group"><label class="form-label">Роль у команді</label><select name="is_captain" class="select"><option value="false">Учасник</option><option value="true">Капітан</option></select></div>
      <div class="form-group"><label class="form-label">Дата приєднання *</label><input name="joined_at" type="date" value="${today}" class="input" required /></div>`,
    tournaments: `
      <div class="form-group full"><label class="form-label">Назва турніру *</label><input name="name" class="input" required placeholder="Наприклад: Осінній Кубок Гільдій" /></div>
      <div class="form-group"><label class="form-label">Гільдія-організатор *</label><select name="organizer_guild_id" class="select" required>${guildOpts}</select></div>
      <div class="form-group"><label class="form-label">Дата проведення *</label><input name="held_date" type="date" value="${today}" class="input" required /></div>`,
    tournament_teams: `
      <div class="form-group full"><label class="form-label">Турнір *</label><select name="tournament_id" class="select" required>${plannedTourOpts}</select></div>
      <div class="form-group full"><label class="form-label">Команда *</label><select name="team_id" class="select" required>${teamOpts}</select></div>`,
    expeditions: `
      <div class="form-group full"><label class="form-label">Назва подорожі *</label><input name="title" class="input" required placeholder="Наприклад: Долина Забутих Веж" /></div>
      <div class="form-group"><label class="form-label">Гільдія-організатор *</label><select name="organizer_guild_id" class="select" required>${guildOpts}</select></div>
      <div class="form-group"><label class="form-label">Дата початку *</label><input name="start_date" type="date" value="${today}" class="input" required /></div>`,
    expedition_participants: `
      <div class="form-group full"><label class="form-label">Подорож *</label><select name="expedition_id" class="select" required>${plannedExpOpts}</select></div>
      <div class="form-group full"><label class="form-label">Учасник *</label><select name="member_id" class="select" required>${memberOpts}</select></div>`,
    artifacts: `
      <div class="form-group full"><label class="form-label">Назва артефакту *</label><input name="name" class="input" required placeholder="Наприклад: Сфера Світанку" /></div>
      <div class="form-group"><label class="form-label">Рідкість *</label><select name="rarity" class="select"><option>Звичайний</option><option>Рідкісний</option><option>Легендарний</option></select></div>
      <div class="form-group"><label class="form-label">Вартість (зол.) *</label><input name="value" type="number" min="0" value="4500" class="input" required /></div>
      <div class="form-group full"><label class="form-label">Знайдено в подорожі *</label><select name="discovered_expedition_id" class="select" required>${completedExpOpts}</select></div>`,
    artifact_awards: `
      <div class="form-group full"><label class="form-label">Вільний артефакт *</label><select name="artifact_id" class="select" required>${freeArtOpts}</select></div>
      <div class="form-group"><label class="form-label">Кому присудити *</label><select name="award_target" class="select" onchange="toggleAwardTarget(this.value)"><option value="team">Команді (за турнір)</option><option value="guild">Гільдії (за подорож походження)</option></select></div>
      <div class="form-group"><label class="form-label">Дата присудження *</label><input name="awarded_date" type="date" value="${today}" class="input" required /></div>
      <div id="awardTeamFields" class="form-group full" style="display:grid; grid-template-columns:1fr 1fr; gap:14px;">
        <div class="form-group"><label class="form-label">Команда *</label><select name="team_id" class="select">${teamOpts}</select></div>
        <div class="form-group"><label class="form-label">Завершений турнір *</label><select name="tournament_id" class="select">${completedTourOpts}</select></div>
      </div>`,
    training: `
      <div class="form-group full"><label class="form-label">Тема тренування *</label><input name="topic" class="input" required placeholder="Наприклад: Тактика оборони перевалів" /></div>
      <div class="form-group"><label class="form-label">Гільдія *</label><select name="guild_id" class="select" required>${guildOpts}</select></div>
      <div class="form-group"><label class="form-label">Дата проведення *</label><input name="session_date" type="date" value="${today}" class="input" required /></div>`,
    reviews: `
      <div class="form-group full"><label class="form-label">Тренування *</label><select name="session_id" class="select" required>${completedSessOpts}</select></div>
      <div class="form-group"><label class="form-label">Учасник *</label><select name="member_id" class="select" required>${memberOpts}</select></div>
      <div class="form-group"><label class="form-label">Оцінка (1–5) *</label><input name="rating" type="number" min="1" max="5" value="5" class="input" required /></div>
      <div class="form-group full"><label class="form-label">Коментар</label><textarea name="comment" rows="3" class="textarea" placeholder="Ваші враження від заняття..."></textarea></div>`
  };

  document.getElementById('modalFields').innerHTML = forms[type] || '';
  document.getElementById('modalBackdrop').classList.add('open');
}

function toggleAwardTarget(val) {
  const el = document.getElementById('awardTeamFields');
  if (el) el.style.display = val === 'team' ? 'grid' : 'none';
}

function closeModal() {
  document.getElementById('modalBackdrop').classList.remove('open');
}

function showFormError(msg) {
  const el = document.getElementById('formError');
  el.textContent = msg;
  el.style.display = 'block';
}

async function handleModalSubmit(e) {
  e.preventDefault();
  const data = Object.fromEntries(new FormData(e.target).entries());

  try {
    const res = await fetch(`${API_BASE}/api/records/${currentModalType}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data)
    });
    const json = await res.json();
    if (!res.ok) {
      return showFormError(json.error || 'Помилка збереження запису.');
    }
    if (currentModalType === 'tournaments' && json.id) {
      activeTournamentId = json.id;
    }
    closeModal();
    await loadFromServer();
    showToast('Запис успішно збережено!');
  } catch (err) {
    showFormError('Не вдалося зв’язатися із сервером: ' + err.message);
  }
}

window.addEventListener('DOMContentLoaded', () => {
  let savedTheme = 'memories';
  try { savedTheme = localStorage.getItem(THEME_KEY) || 'memories'; } catch (e) {}
  applyTheme(savedTheme);
  loadFromServer();
});


// Операції життєвого циклу, які вже передбачені SQL-скриптом operations.sql.
function eventButtons(kind, id) {
  return `<button class="btn btn-secondary btn-sm" onclick="changeEventStatus('${kind}', ${id}, 'Completed')">Завершити</button> <button class="btn btn-secondary btn-sm" onclick="changeEventStatus('${kind}', ${id}, 'Cancelled')">Скасувати</button>`;
}
async function changeEventStatus(kind, id, status) {
  if (!confirm(status === 'Completed' ? 'Завершити подію?' : 'Скасувати подію?')) return;
  const data = {status};
  if (kind === 'expeditions' && status === 'Completed') {
    const end = prompt('Дата завершення (РРРР-ММ-ДД):', new Date().toISOString().slice(0,10));
    if (end === null) return;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(end)) return showToast('Некоректний формат дати.');
    data.end_date = end;
  }
  try {
    const res = await fetch(`${API_BASE}/api/events/${kind}/${id}/status`, {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(data)});
    const json = await res.json();
    if (!res.ok) throw new Error(json.error || 'Помилка зміни статусу');
    if (await loadFromServer()) showToast('Статус оновлено.');
  } catch (err) { showToast('Помилка: ' + err.message); }
}
