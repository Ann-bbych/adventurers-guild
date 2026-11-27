const THEME_KEY = 'adventurers_guild_frieren_theme';
const API_BASE = '';

/* ========================================================================
   1. ПОРОЖНЯ СТРУКТУРА БД (УСІ ДАНІ ЗАВАНТАЖУЮТЬСЯ З POSTGRESQL ЧЕРЕЗ API)
   ======================================================================== */
function getEmptyData() {
  return {
    guilds: [],
    members: [],
    teams: [],
    team_members: [],
    artifacts: [],
    guild_artifacts: [],
    team_artifacts: [],
    expeditions: [],
    expedition_participants: [],
    tournaments: [],
    tournament_teams: [],
    training_sessions: [],
    training_reviews: []
  };
}

    /* ========================================================================
       2. СТАН ДОДАТКУ, ТЕМИ ТА 6 РОЛЕЙ
       ======================================================================== */
    let db = getEmptyData();
    let currentView = 'overview';
    let currentRole = 'admin';
    let activeTournamentId = 1;
    let activeQueryId = 1;
    let showSqlCode = false;
    let currentModalType = null;

    const uiState = {
      search: '',
      filterGuild: 'all',
      filterRarity: 'all',
      artifactsTab: 'catalog',
      trainingTab: 'sessions',
      q2MinArtifacts: 3,
      q3MinTeams: 2,
      q4MinTeamsPerGuild: 3,
      q7Year: '2026',
      q12MinMonthly: 3
    };

    const ROLES = {
      admin: {
        name: 'Адміністратор',
        short: 'Повний доступ до всіх таблиць',
        canAdd: ['guilds', 'members', 'teams', 'team_members', 'tournaments', 'tournament_teams', 'expeditions', 'expedition_participants', 'artifacts', 'training', 'reviews'],
        canJudge: true
      },
      guild_leader: {
        name: 'Лідер гільдії',
        short: 'Керування членами, подіями та результатами',
        canAdd: ['members', 'teams', 'tournaments', 'expeditions', 'expedition_participants', 'artifacts'],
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
        short: 'Введення балів і підтвердження підсумків турніру',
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
        db = json;
        if (db.tournaments.length && !db.tournaments.some(t => t.tournament_id === activeTournamentId)) {
          activeTournamentId = db.tournaments[0].tournament_id;
        }
        renderAll();
      } catch (err) {
        console.error(err);
        showToast('Помилка підключення до PostgreSQL: ' + err.message);
      }
    }

    async function resetDemoData() {
      await loadFromServer();
      showToast('Дані оновлено з PostgreSQL.');
    }

    const canAdd = key => ROLES[currentRole].canAdd.includes(key);
    const canJudge = () => ROLES[currentRole].canJudge;

    /* ========================================================================
       3. ДОПОМІЖНІ ФУНКЦІЇ ТА РАНГИ КОНТИНЕНТАЛЬНОЇ АСОЦІАЦІЇ МАГІВ
       ======================================================================== */
    const guildById = id => db.guilds.find(g => g.guild_id === Number(id));
    const memberById = id => db.members.find(m => m.member_id === Number(id));
    const teamById = id => db.teams.find(t => t.team_id === Number(id));
    const artifactById = id => db.artifacts.find(a => a.artifact_id === Number(id));
    const expeditionById = id => db.expeditions.find(e => e.expedition_id === Number(id));
    const tournamentById = id => db.tournaments.find(t => t.tournament_id === Number(id));
    const sessionById = id => db.training_sessions.find(s => s.session_id === Number(id));
    const nextId = (arr, field) => arr.length ? Math.max(...arr.map(x => Number(x[field]) || 0)) + 1 : 1;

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

    function mageClassBadgeHtml(rankTitle) {
      if (rankTitle === 'Грандмайстер') {
        return `<span class="badge badge-gold">✦ Перший клас · ${escapeHtml(rankTitle)}</span>`;
      }
      if (rankTitle === 'Ветеран') {
        return `<span class="badge badge-blue">❀ Другий клас · ${escapeHtml(rankTitle)}</span>`;
      }
      if (rankTitle === 'Новачок') {
        return `<span class="badge badge-muted">Учень · ${escapeHtml(rankTitle)}</span>`;
      }
      return `<span class="badge badge-sage">Третій клас · ${escapeHtml(rankTitle)}</span>`;
    }

    function starsHtml(rating) {
      const r = Math.round(Number(rating) || 0);
      let s = '<span class="stars">';
      for (let i = 1; i <= 5; i++) {
        s += `<svg width="14" height="14" viewBox="0 0 24 24" fill="${i <= r ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2" class="${i <= r ? '' : 'star-empty'}"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>`;
      }
      return s + '</span>';
    }

    function rarityBadge(rarity) {
      if (rarity === 'Легендарний') return `<span class="badge badge-gold">✦ ${escapeHtml(rarity)}</span>`;
      if (rarity === 'Рідкісний') return `<span class="badge badge-lavender">❀ ${escapeHtml(rarity)}</span>`;
      return `<span class="badge badge-sage">• ${escapeHtml(rarity)}</span>`;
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

    /* Стандартне спортивне ранжування (1, 2, 2, 4) для екрану Судді */
    function computeCompetitionRanks(entries) {
      const sorted = [...entries].sort((a, b) => (Number(b.score) || 0) - (Number(a.score) || 0));
      let currentRank = 1;
      sorted.forEach((entry, idx) => {
        if (idx > 0 && (Number(entry.score) || 0) < (Number(sorted[idx - 1].score) || 0)) {
          currentRank = idx + 1;
        }
        entry.computedRank = currentRank;
      });
      const rankCounts = {};
      sorted.forEach(e => { rankCounts[e.computedRank] = (rankCounts[e.computedRank] || 0) + 1; });
      sorted.forEach(e => { e.isTie = rankCounts[e.computedRank] > 1; });
      return sorted;
    }

    /* ========================================================================
       4. НАВІГАЦІЯ (9 ПУНКТІВ)
       ======================================================================== */
    const NAV_ITEMS = [
      { id: 'overview', label: 'Огляд', title: 'Огляд гільдій', subtitle: 'Єдине середовище для управління діяльністю гільдій', icon: 'grid', ctaKey: null },
      { id: 'guilds', label: 'Гільдії', title: 'Гільдії', subtitle: 'Облік гільдій, рейтинги, лідери та дати заснування', icon: 'shield', ctaKey: 'guilds', ctaLabel: 'Додати гільдію' },
      { id: 'members', label: 'Учасники', title: 'Учасники та наставники', subtitle: 'Профілі шукачів пригод та ієрархія наставництва (mentor_id)', icon: 'users', ctaKey: 'members', ctaLabel: 'Додати учасника' },
      { id: 'teams', label: 'Команди', title: 'Команди', subtitle: 'Склад команд, капітани та участь у змаганнях', icon: 'flag', ctaKey: 'teams', ctaLabel: 'Створити команду' },
      { id: 'tournaments', label: 'Турніри', title: 'Турніри та робочий екран судді', subtitle: 'Введення балів, автоматичне визначення місць і розподіл нагород', icon: 'trophy', ctaKey: 'tournaments', ctaLabel: 'Новий турнір' },
      { id: 'expeditions', label: 'Подорожі', title: 'Подорожі', subtitle: 'Планування пригод та реєстрація учасників із різних гільдій', icon: 'compass', ctaKey: 'expeditions', ctaLabel: 'Нова подорож' },
      { id: 'artifacts', label: 'Артефакти', title: 'Артефакти та нагороди', subtitle: 'Каталог знахідок, скарбниці гільдій та нагороди команд', icon: 'gem', ctaKey: 'artifacts', ctaLabel: 'Додати артефакт' },
      { id: 'training', label: 'Тренування', title: 'Тренування та відгуки', subtitle: 'Сесії інструкторів та оцінювання ефективності навчання', icon: 'book', ctaKey: 'training', ctaLabel: 'Нове тренування' },
      { id: 'analytics', label: 'Аналітика', title: 'Інформаційні запити (SQL)', subtitle: '15 обов’язкових запитів + додатковий запит №18 про наставників', icon: 'chart', ctaKey: null }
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
        analytics: '16'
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
      toggleSidebar(false);
      renderAll();
    }

    function toggleSidebar(open) {
      document.getElementById('sidebar').classList.toggle('open', open);
      document.getElementById('sidebarOverlay').classList.toggle('open', open);
    }

    function changeRole(roleKey) {
      currentRole = roleKey;
      document.getElementById('roleSelect').value = roleKey;
      if (roleKey === 'judge') {
        currentView = 'tournaments';
        activeTournamentId = 1;
      }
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

    /* ========================================================================
       5. 15 ОБОВ'ЯЗКОВИХ + БОНУСНИЙ №18 SQL-ЗАПИТІВ
       ======================================================================== */
    const QUERY_GROUPS = [
      { name: 'Гільдії та членство', ids: [1, 2, 3, 18] },
      { name: 'Турніри', ids: [4, 10] },
      { name: 'Артефакти та нагороди', ids: [5, 9, 15] },
      { name: 'Подорожі', ids: [7, 8, 11, 14] },
      { name: 'Тренування', ids: [6, 12, 13] }
    ];

    const SQL_QUERIES = {
      1: {
        id: 1,
        title: 'Вивести список усіх гільдій із кількістю їхніх членів.',
        tables: ['guilds', 'members'],
        sql: `SELECT g.name AS guild_name, g.rating,
       COUNT(m.member_id) AS member_count
FROM guilds g
LEFT JOIN members m ON m.guild_id = g.guild_id
GROUP BY g.guild_id, g.name, g.rating
ORDER BY member_count DESC;`,
        execute: () => ({
          columns: [
            { key: 'guild', label: 'Гільдія' },
            { key: 'rating', label: 'Рейтинг' },
            { key: 'count', label: 'Кількість членів', bar: true }
          ],
          rows: db.guilds.map(g => ({
            guild: g.name,
            rating: g.rating,
            count: db.members.filter(m => m.guild_id === g.guild_id).length
          })).sort((a, b) => b.count - a.count)
        })
      },
      2: {
        id: 2,
        title: 'Знайти гільдії, які володіють більше ніж трьома артефактами.',
        tables: ['guilds', 'guild_artifacts'],
        paramHtml: () => `
          <label class="form-label">Мінімальний поріг (більше ніж N):</label>
          <input type="number" min="0" max="20" class="input" style="width:88px" value="${uiState.q2MinArtifacts}"
            onchange="uiState.q2MinArtifacts = Number(this.value); renderView();" />`,
        sql: () => `SELECT g.name AS guild_name,
       COUNT(ga.artifact_id) AS artifact_count
FROM guilds g
JOIN guild_artifacts ga ON ga.guild_id = g.guild_id
GROUP BY g.guild_id, g.name
HAVING COUNT(ga.artifact_id) > ${uiState.q2MinArtifacts}
ORDER BY artifact_count DESC;`,
        execute: () => ({
          columns: [
            { key: 'guild', label: 'Гільдія' },
            { key: 'count', label: 'Кількість артефактів', bar: true },
            { key: 'value', label: 'Сумарна вартість' }
          ],
          rows: db.guilds.map(g => {
            const list = db.guild_artifacts.filter(ga => ga.guild_id === g.guild_id);
            const sum = list.reduce((s, ga) => s + (artifactById(ga.artifact_id)?.value || 0), 0);
            return { guild: g.name, count: list.length, value: formatGold(sum) };
          }).filter(r => r.count > uiState.q2MinArtifacts).sort((a, b) => b.count - a.count)
        })
      },
      3: {
        id: 3,
        title: 'Отримати список членів, які беруть участь у двох або більше командах.',
        tables: ['members', 'team_members', 'guilds'],
        paramHtml: () => `
          <label class="form-label">Мінімум команд (N):</label>
          <input type="number" min="1" max="10" class="input" style="width:88px" value="${uiState.q3MinTeams}"
            onchange="uiState.q3MinTeams = Number(this.value); renderView();" />`,
        sql: () => `SELECT m.full_name, g.name AS guild_name,
       COUNT(DISTINCT tm.team_id) AS teams_count
FROM members m
JOIN guilds g ON g.guild_id = m.guild_id
JOIN team_members tm ON tm.member_id = m.member_id
GROUP BY m.member_id, m.full_name, g.name
HAVING COUNT(DISTINCT tm.team_id) >= ${uiState.q3MinTeams}
ORDER BY teams_count DESC;`,
        execute: () => ({
          columns: [
            { key: 'member', label: 'Учасник' },
            { key: 'guild', label: 'Гільдія' },
            { key: 'count', label: 'К-сть команд', bar: true },
            { key: 'teams', label: 'Команди' }
          ],
          rows: db.members.map(m => {
            const ids = [...new Set(db.team_members.filter(tm => tm.member_id === m.member_id).map(tm => tm.team_id))];
            return {
              member: m.full_name,
              guild: guildById(m.guild_id)?.name || '—',
              count: ids.length,
              teams: ids.map(id => teamById(id)?.name).join(', ')
            };
          }).filter(r => r.count >= uiState.q3MinTeams).sort((a, b) => b.count - a.count)
        })
      },
      4: {
        id: 4,
        title: 'Показати турніри, на яких брали участь щонайменше три команди з однієї гільдії.',
        tables: ['tournaments', 'tournament_teams', 'teams', 'guilds'],
        paramHtml: () => `
          <label class="form-label">Мін. команд з однієї гільдії:</label>
          <input type="number" min="1" max="10" class="input" style="width:88px" value="${uiState.q4MinTeamsPerGuild}"
            onchange="uiState.q4MinTeamsPerGuild = Number(this.value); renderView();" />`,
        sql: () => `SELECT tr.name AS tournament_name, tr.held_date,
       g.name AS guild_name, COUNT(tt.team_id) AS teams_from_guild
FROM tournaments tr
JOIN tournament_teams tt ON tt.tournament_id = tr.tournament_id
JOIN teams t ON t.team_id = tt.team_id
JOIN guilds g ON g.guild_id = t.guild_id
GROUP BY tr.tournament_id, tr.name, tr.held_date, g.guild_id, g.name
HAVING COUNT(tt.team_id) >= ${uiState.q4MinTeamsPerGuild};`,
        execute: () => {
          const rows = [];
          db.tournaments.forEach(tr => {
            const byGuild = {};
            db.tournament_teams.filter(tt => tt.tournament_id === tr.tournament_id).forEach(tt => {
              const t = teamById(tt.team_id);
              if (t) byGuild[t.guild_id] = (byGuild[t.guild_id] || 0) + 1;
            });
            Object.entries(byGuild).forEach(([gid, cnt]) => {
              if (cnt >= uiState.q4MinTeamsPerGuild) {
                rows.push({ tournament: tr.name, date: tr.held_date, guild: guildById(gid)?.name || '—', count: cnt });
              }
            });
          });
          return {
            columns: [
              { key: 'tournament', label: 'Турнір' },
              { key: 'date', label: 'Дата' },
              { key: 'guild', label: 'Гільдія' },
              { key: 'count', label: 'Команд від гільдії', bar: true }
            ],
            rows
          };
        }
      },
      5: {
        id: 5,
        title: 'Знайти команди, які виграли хоча б один артефакт.',
        tables: ['teams', 'team_artifacts', 'guilds'],
        sql: `SELECT t.name AS team_name, g.name AS guild_name,
       COUNT(ta.artifact_id) AS artifacts_won
FROM teams t
JOIN guilds g ON g.guild_id = t.guild_id
JOIN team_artifacts ta ON ta.team_id = t.team_id
GROUP BY t.team_id, t.name, g.name
HAVING COUNT(ta.artifact_id) >= 1
ORDER BY artifacts_won DESC;`,
        execute: () => ({
          columns: [
            { key: 'team', label: 'Команда' },
            { key: 'guild', label: 'Гільдія' },
            { key: 'count', label: 'Здобуто артефактів', bar: true },
            { key: 'names', label: 'Назви нагород' }
          ],
          rows: db.teams.map(t => {
            const tas = db.team_artifacts.filter(ta => ta.team_id === t.team_id);
            return {
              team: t.name,
              guild: guildById(t.guild_id)?.name || '—',
              count: tas.length,
              names: tas.map(ta => artifactById(ta.artifact_id)?.name).join(', ')
            };
          }).filter(r => r.count >= 1).sort((a, b) => b.count - a.count)
        })
      },
      6: {
        id: 6,
        title: 'Отримати список членів із найвищими відгуками за тренування.',
        tables: ['members', 'training_reviews', 'guilds'],
        sql: `SELECT m.full_name, g.name AS guild_name,
       ROUND(AVG(tr.rating), 2) AS avg_rating,
       COUNT(tr.review_id) AS reviews_count
FROM members m
JOIN guilds g ON g.guild_id = m.guild_id
JOIN training_reviews tr ON tr.member_id = m.member_id
GROUP BY m.member_id, m.full_name, g.name
ORDER BY avg_rating DESC, reviews_count DESC;`,
        execute: () => ({
          columns: [
            { key: 'member', label: 'Шукач пригод' },
            { key: 'guild', label: 'Гільдія' },
            { key: 'avg', label: 'Середня оцінка', bar: true, max: 5 },
            { key: 'count', label: 'К-сть відгуків' }
          ],
          rows: db.members.map(m => {
            const revs = db.training_reviews.filter(r => r.member_id === m.member_id);
            if (!revs.length) return null;
            return {
              member: m.full_name,
              guild: guildById(m.guild_id)?.name || '—',
              avg: +(revs.reduce((s, r) => s + r.rating, 0) / revs.length).toFixed(2),
              count: revs.length
            };
          }).filter(Boolean).sort((a, b) => b.avg - a.avg || b.count - a.count)
        })
      },
      7: {
        id: 7,
        title: 'Показати всі подорожі, організовані гільдіями у певний рік.',
        tables: ['expeditions', 'guilds', 'members'],
        paramHtml: () => `
          <label class="form-label">Рік подорожі:</label>
          <select class="select" onchange="uiState.q7Year = this.value; renderView();">
            <option value="2024" ${uiState.q7Year === '2024' ? 'selected' : ''}>2024</option>
            <option value="2025" ${uiState.q7Year === '2025' ? 'selected' : ''}>2025</option>
            <option value="2026" ${uiState.q7Year === '2026' ? 'selected' : ''}>2026</option>
          </select>`,
        sql: () => `SELECT e.title, g.name AS organizer_guild,
       m.full_name AS leader, e.start_date, e.end_date
FROM expeditions e
JOIN guilds g ON g.guild_id = e.organizer_guild_id
JOIN members m ON m.member_id = e.leader_member_id
WHERE EXTRACT(YEAR FROM e.start_date) = ${uiState.q7Year}
ORDER BY e.start_date;`,
        execute: () => ({
          columns: [
            { key: 'title', label: 'Подорож' },
            { key: 'guild', label: 'Гільдія-організатор' },
            { key: 'leader', label: 'Керівник' },
            { key: 'period', label: 'Період' }
          ],
          rows: db.expeditions
            .filter(e => String(e.start_date).startsWith(uiState.q7Year))
            .map(e => ({
              title: e.title,
              guild: guildById(e.organizer_guild_id)?.name || '—',
              leader: memberById(e.leader_member_id)?.full_name || '—',
              period: `${e.start_date} — ${e.end_date || 'Триває'}`
            }))
        })
      },
      8: {
        id: 8,
        title: 'Знайти середню кількість учасників подорожей для кожної гільдії.',
        tables: ['guilds', 'expeditions', 'expedition_participants'],
        sql: `SELECT g.name AS guild_name,
       COUNT(DISTINCT e.expedition_id) AS expeditions_cnt,
       ROUND(AVG(sub.part_cnt), 2) AS avg_participants
FROM guilds g
JOIN expeditions e ON e.organizer_guild_id = g.guild_id
JOIN (
  SELECT expedition_id, COUNT(member_id) AS part_cnt
  FROM expedition_participants GROUP BY expedition_id
) sub ON sub.expedition_id = e.expedition_id
GROUP BY g.guild_id, g.name
ORDER BY avg_participants DESC;`,
        execute: () => ({
          columns: [
            { key: 'guild', label: 'Гільдія' },
            { key: 'exps', label: 'Подорожей' },
            { key: 'avg', label: 'Середня к-сть учасників', bar: true }
          ],
          rows: db.guilds.map(g => {
            const exps = db.expeditions.filter(e => e.organizer_guild_id === g.guild_id);
            const total = exps.reduce((s, e) => s + db.expedition_participants.filter(ep => ep.expedition_id === e.expedition_id).length, 0);
            return { guild: g.name, exps: exps.length, avg: exps.length ? +(total / exps.length).toFixed(2) : 0 };
          }).sort((a, b) => b.avg - a.avg)
        })
      },
      9: {
        id: 9,
        title: 'Вивести назви команд із найбільшими колекціями артефактів.',
        tables: ['teams', 'team_artifacts', 'guilds'],
        sql: `SELECT t.name AS team_name, g.name AS guild_name,
       COUNT(ta.artifact_id) AS collection_size
FROM teams t
JOIN guilds g ON g.guild_id = t.guild_id
LEFT JOIN team_artifacts ta ON ta.team_id = t.team_id
GROUP BY t.team_id, t.name, g.name
ORDER BY collection_size DESC;`,
        execute: () => ({
          columns: [
            { key: 'team', label: 'Команда' },
            { key: 'guild', label: 'Гільдія' },
            { key: 'count', label: 'Розмір колекції', bar: true }
          ],
          rows: db.teams.map(t => ({
            team: t.name,
            guild: guildById(t.guild_id)?.name || '—',
            count: db.team_artifacts.filter(ta => ta.team_id === t.team_id).length
          })).sort((a, b) => b.count - a.count)
        })
      },
      10: {
        id: 10,
        title: 'Отримати список турнірів із командами, що належать до різних гільдій.',
        tables: ['tournaments', 'tournament_teams', 'teams'],
        sql: `SELECT tr.name AS tournament_name, tr.held_date,
       COUNT(DISTINCT t.guild_id) AS distinct_guilds
FROM tournaments tr
JOIN tournament_teams tt ON tt.tournament_id = tr.tournament_id
JOIN teams t ON t.team_id = tt.team_id
GROUP BY tr.tournament_id, tr.name, tr.held_date
HAVING COUNT(DISTINCT t.guild_id) > 1
ORDER BY distinct_guilds DESC;`,
        execute: () => ({
          columns: [
            { key: 'tournament', label: 'Турнір' },
            { key: 'date', label: 'Дата' },
            { key: 'guilds', label: 'Різних гільдій', bar: true },
            { key: 'teams', label: 'Команд усього' }
          ],
          rows: db.tournaments.map(tr => {
            const tts = db.tournament_teams.filter(tt => tt.tournament_id === tr.tournament_id);
            const gSet = new Set(tts.map(tt => teamById(tt.team_id)?.guild_id).filter(Boolean));
            return { tournament: tr.name, date: tr.held_date, guilds: gSet.size, teams: tts.length };
          }).filter(r => r.guilds > 1).sort((a, b) => b.guilds - a.guilds)
        })
      },
      11: {
        id: 11,
        title: 'Знайти членів, які відвідали найбільше подорожей.',
        tables: ['members', 'expedition_participants', 'guilds'],
        sql: `SELECT m.full_name, g.name AS guild_name,
       COUNT(DISTINCT ep.expedition_id) AS expeditions_count
FROM members m
JOIN guilds g ON g.guild_id = m.guild_id
JOIN expedition_participants ep ON ep.member_id = m.member_id
GROUP BY m.member_id, m.full_name, g.name
ORDER BY expeditions_count DESC;`,
        execute: () => ({
          columns: [
            { key: 'member', label: 'Учасник' },
            { key: 'guild', label: 'Гільдія' },
            { key: 'count', label: 'Відвідано подорожей', bar: true }
          ],
          rows: db.members.map(m => ({
            member: m.full_name,
            guild: guildById(m.guild_id)?.name || '—',
            count: new Set(db.expedition_participants.filter(ep => ep.member_id === m.member_id).map(ep => ep.expedition_id)).size
          })).filter(r => r.count > 0).sort((a, b) => b.count - a.count)
        })
      },
      12: {
        id: 12,
        title: 'Вивести гільдії, які проводять більше трьох тренувань щомісяця.',
        tables: ['guilds', 'training_sessions'],
        paramHtml: () => `
          <label class="form-label">Поріг тренувань на місяць (> N):</label>
          <input type="number" min="0" max="15" class="input" style="width:88px" value="${uiState.q12MinMonthly}"
            onchange="uiState.q12MinMonthly = Number(this.value); renderView();" />`,
        sql: () => `SELECT g.name AS guild_name,
       TO_CHAR(ts.session_date, 'YYYY-MM') AS month_key,
       COUNT(ts.session_id) AS sessions_count
FROM guilds g
JOIN training_sessions ts ON ts.guild_id = g.guild_id
GROUP BY g.guild_id, g.name, TO_CHAR(ts.session_date, 'YYYY-MM')
HAVING COUNT(ts.session_id) > ${uiState.q12MinMonthly}
ORDER BY sessions_count DESC;`,
        execute: () => {
          const map = {};
          db.training_sessions.forEach(ts => {
            const k = `${ts.guild_id}|${String(ts.session_date).slice(0, 7)}`;
            map[k] = (map[k] || 0) + 1;
          });
          return {
            columns: [
              { key: 'guild', label: 'Гільдія' },
              { key: 'month', label: 'Місяць' },
              { key: 'count', label: 'К-сть тренувань', bar: true }
            ],
            rows: Object.entries(map)
              .filter(([, cnt]) => cnt > uiState.q12MinMonthly)
              .map(([k, cnt]) => {
                const [gid, month] = k.split('|');
                return { guild: guildById(gid)?.name || '—', month, count: cnt };
              }).sort((a, b) => b.count - a.count)
          };
        }
      },
      13: {
        id: 13,
        title: 'Показати середній рейтинг тренувань для кожної гільдії.',
        tables: ['guilds', 'training_sessions', 'training_reviews'],
        sql: `SELECT g.name AS guild_name,
       COUNT(tr.review_id) AS reviews_count,
       ROUND(AVG(tr.rating), 2) AS avg_rating
FROM guilds g
JOIN training_sessions ts ON ts.guild_id = g.guild_id
JOIN training_reviews tr ON tr.session_id = ts.session_id
GROUP BY g.guild_id, g.name
ORDER BY avg_rating DESC;`,
        execute: () => ({
          columns: [
            { key: 'guild', label: 'Гільдія' },
            { key: 'reviews', label: 'Відгуків' },
            { key: 'avg', label: 'Середній рейтинг (1–5)', bar: true, max: 5 }
          ],
          rows: db.guilds.map(g => {
            const sIds = new Set(db.training_sessions.filter(s => s.guild_id === g.guild_id).map(s => s.session_id));
            const revs = db.training_reviews.filter(r => sIds.has(r.session_id));
            return {
              guild: g.name,
              reviews: revs.length,
              avg: revs.length ? +(revs.reduce((s, r) => s + r.rating, 0) / revs.length).toFixed(2) : 0
            };
          }).sort((a, b) => b.avg - a.avg)
        })
      },
      14: {
        id: 14,
        title: 'Знайти подорожі, в яких брали участь учасники з різних гільдій.',
        tables: ['expeditions', 'expedition_participants', 'members'],
        sql: `SELECT e.title, e.start_date,
       COUNT(DISTINCT m.guild_id) AS guilds_count,
       COUNT(ep.member_id) AS participants_count
FROM expeditions e
JOIN expedition_participants ep ON ep.expedition_id = e.expedition_id
JOIN members m ON m.member_id = ep.member_id
GROUP BY e.expedition_id, e.title, e.start_date
HAVING COUNT(DISTINCT m.guild_id) > 1
ORDER BY guilds_count DESC;`,
        execute: () => ({
          columns: [
            { key: 'title', label: 'Подорож' },
            { key: 'date', label: 'Дата початку' },
            { key: 'guilds', label: 'Різних гільдій', bar: true },
            { key: 'participants', label: 'Учасників' }
          ],
          rows: db.expeditions.map(e => {
            const eps = db.expedition_participants.filter(ep => ep.expedition_id === e.expedition_id);
            const gSet = new Set(eps.map(ep => memberById(ep.member_id)?.guild_id).filter(Boolean));
            return { title: e.title, date: e.start_date, guilds: gSet.size, participants: eps.length };
          }).filter(r => r.guilds > 1).sort((a, b) => b.guilds - a.guilds)
        })
      },
      15: {
        id: 15,
        title: 'Вивести список команд із загальною вартістю всіх здобутих артефактів.',
        tables: ['teams', 'team_artifacts', 'artifacts', 'guilds'],
        sql: `SELECT t.name AS team_name, g.name AS guild_name,
       COUNT(ta.artifact_id) AS artifacts_cnt,
       COALESCE(SUM(a.value), 0) AS total_value
FROM teams t
JOIN guilds g ON g.guild_id = t.guild_id
LEFT JOIN team_artifacts ta ON ta.team_id = t.team_id
LEFT JOIN artifacts a ON a.artifact_id = ta.artifact_id
GROUP BY t.team_id, t.name, g.name
ORDER BY total_value DESC;`,
        execute: () => ({
          columns: [
            { key: 'team', label: 'Команда' },
            { key: 'guild', label: 'Гільдія' },
            { key: 'count', label: 'Артефактів' },
            { key: 'val', label: 'Загальна вартість', bar: true, format: formatGold }
          ],
          rows: db.teams.map(t => {
            const tas = db.team_artifacts.filter(ta => ta.team_id === t.team_id);
            const val = tas.reduce((s, ta) => s + (artifactById(ta.artifact_id)?.value || 0), 0);
            return { team: t.name, guild: guildById(t.guild_id)?.name || '—', count: tas.length, val };
          }).sort((a, b) => b.val - a.val)
        })
      },
      18: {
        id: 18,
        bonus: true,
        title: 'Список наставників із кількістю їхніх підопічних (members.mentor_id).',
        tables: ['members', 'guilds'],
        sql: `SELECT mentor.full_name AS mentor_name,
       g.name AS guild_name,
       COUNT(mentee.member_id) AS mentees_count
FROM members mentor
JOIN members mentee ON mentee.mentor_id = mentor.member_id
JOIN guilds g ON g.guild_id = mentor.guild_id
GROUP BY mentor.member_id, mentor.full_name, g.name
ORDER BY mentees_count DESC;`,
        execute: () => ({
          columns: [
            { key: 'mentor', label: 'Наставник' },
            { key: 'guild', label: 'Гільдія' },
            { key: 'count', label: 'К-сть підопічних', bar: true },
            { key: 'mentees', label: 'Підопічні' }
          ],
          rows: db.members.map(mentor => {
            const mentees = db.members.filter(m => m.mentor_id === mentor.member_id);
            if (!mentees.length) return null;
            return {
              mentor: mentor.full_name,
              guild: guildById(mentor.guild_id)?.name || '—',
              count: mentees.length,
              mentees: mentees.map(m => m.full_name).join(', ')
            };
          }).filter(Boolean).sort((a, b) => b.count - a.count)
        })
      }
    };

    /* ========================================================================
       6. РЕНДЕРИНГ УСІХ ЕКРАНІВ
       ======================================================================== */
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
      const thisYearExps = db.expeditions.filter(e => String(e.start_date).startsWith('2026')).length;
      const guildStats = db.guilds.map(g => ({
        name: g.name,
        count: db.members.filter(m => m.guild_id === g.guild_id).length,
        rating: g.rating
      })).sort((a, b) => b.count - a.count);
      const maxMembers = Math.max(...guildStats.map(g => g.count), 1);

      const barColors = [
        'linear-gradient(90deg, #5B8CC4, #7EB2E6)',
        'linear-gradient(90deg, #7E7AA8, #B6AEE0)',
        'linear-gradient(90deg, #4E6E5D, #78A890)',
        'linear-gradient(90deg, #C5A059, #DFBC74)'
      ];

      const mainTour = tournamentById(1) || db.tournaments[0];
      const podium = mainTour
        ? computeCompetitionRanks(db.tournament_teams.filter(tt => tt.tournament_id === mainTour.tournament_id))
        : [];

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
            <div class="kpi-note">Зареєстровані учасники хронік</div>
          </div>
          <div class="kpi-card lavender-top">
            <span class="kpi-ornament">✦</span>
            <div class="kpi-number">${db.teams.length}</div>
            <div class="kpi-label">Команди</div>
            <div class="kpi-note">Сформовані бойові та дослідницькі загони</div>
          </div>
          <div class="kpi-card sage-top">
            <span class="kpi-ornament">❀</span>
            <div class="kpi-number">${thisYearExps}</div>
            <div class="kpi-label">Подорожі цього року</div>
            <div class="kpi-note">Усього в архіві: ${db.expeditions.length}</div>
          </div>
        </section>

        <section class="overview-grid">
          <!-- Члени гільдій -->
          <div class="card">
            <div class="card-header">
              <div>
                <h2 class="card-title">Члени гільдій</h2>
                <p class="card-subtitle">Розподіл учасників за гільдіями (таблиці guilds, members)</p>
              </div>
              <button class="btn btn-secondary btn-sm" onclick="navigate('guilds')">Усі гільдії →</button>
            </div>
            <div class="bar-chart">
              ${guildStats.map((g, i) => {
                const pct = Math.round((g.count / maxMembers) * 100);
                return `
                  <div class="bar-row">
                    <div class="bar-row-meta">
                      <span class="bar-row-name">${escapeHtml(g.name)}</span>
                      <span class="bar-row-val">${g.count}</span>
                    </div>
                    <div class="bar-track">
                      <div class="bar-fill" style="width:${pct}%; background:${barColors[i % barColors.length]};"></div>
                    </div>
                  </div>`;
              }).join('')}
            </div>
          </div>

          <!-- Заплановані події -->
          <div class="card">
            <div class="card-header">
              <div>
                <h2 class="card-title">Заплановані події</h2>
                <p class="card-subtitle">Найближчі турніри та експедиції</p>
              </div>
            </div>
            <div class="events-list">
              ${db.tournaments.slice(0, 2).map(tr => `
                <div class="event-item">
                  <div>
                    <div class="event-title">${escapeHtml(tr.name)}</div>
                    <div class="event-meta">${escapeHtml(guildById(tr.organizer_guild_id)?.name || '—')} · ${tr.held_date}</div>
                  </div>
                  <div style="display:flex; align-items:center; gap:8px;">
                    <span class="badge badge-gold">Турнір</span>
                    <button class="btn btn-secondary btn-sm" onclick="activeTournamentId=${tr.tournament_id}; navigate('tournaments');">Відкрити</button>
                  </div>
                </div>`).join('')}
              ${db.expeditions.slice(0, 2).map(ex => `
                <div class="event-item">
                  <div>
                    <div class="event-title">${escapeHtml(ex.title)}</div>
                    <div class="event-meta">${escapeHtml(guildById(ex.organizer_guild_id)?.name || '—')} · ${ex.start_date}</div>
                  </div>
                  <div style="display:flex; align-items:center; gap:8px;">
                    <span class="badge badge-blue">Подорож</span>
                    <button class="btn btn-secondary btn-sm" onclick="navigate('expeditions')">Деталі</button>
                  </div>
                </div>`).join('')}
            </div>
          </div>
        </section>

        <section class="workflow-strip">
          <div class="flow-banner">
            <div>
              <div style="font-size:11.5px; text-transform:uppercase; letter-spacing:0.1em; color:#B6C2C7; margin-bottom:6px;">
                ✦ Учасники, події та досягнення — в одному гримуарі
              </div>
              <div class="flow-steps">
                <span>Учасники</span>
                <span class="flow-arrow">→</span>
                <span>Події</span>
                <span class="flow-arrow">→</span>
                <span>Результати</span>
              </div>
            </div>
            <div style="font-size:13.5px; color:#D5DCE0;">
              Спокійний та впорядкований облік гільдій: жодних загублених сувоїв, прозоре підбиття підсумків турнірів і 16 готових аналітичних запитів.
            </div>
            <div>
              <button class="btn btn-gold btn-sm" onclick="navigate('analytics')">✦ Перейти до аналітики (16 запитів)</button>
            </div>
          </div>

          <div class="card">
            <div class="card-header" style="margin-bottom:10px;">
              <div>
                <h2 class="card-title">${escapeHtml(mainTour?.name || 'Турнір')}</h2>
                <p class="card-subtitle">${escapeHtml(mainTour?.status || '')}</p>
              </div>
              <button class="btn btn-secondary btn-sm" onclick="activeTournamentId=${mainTour?.tournament_id || 1}; navigate('tournaments');">Екран судді</button>
            </div>
            <div style="display:flex; flex-direction:column; gap:8px;">
              ${podium.map(p => `
                <div style="display:flex; justify-content:space-between; align-items:center; padding:8px 12px; border-radius:8px; background:var(--bg-elevated); border:1px solid var(--border-subtle);">
                  <span><strong class="font-serif" style="font-size:17px; color:${p.computedRank === 1 ? 'var(--accent-gold-dark)' : 'var(--accent-blue)'};">#${p.computedRank}</strong> &nbsp;${escapeHtml(teamById(p.team_id)?.name || '—')}</span>
                  <span class="badge ${p.isTie ? 'badge-gold' : 'badge-blue'}">${p.score} балів</span>
                </div>`).join('')}
            </div>
          </div>
        </section>`;
    }

    /* ---------- ЕКРАН 2: ТУРНІРИ + РОБОЧИЙ ЕКРАН СУДДІ ---------- */
    function renderTournaments() {
      const tour = tournamentById(activeTournamentId) || db.tournaments[0];
      const org = tour ? guildById(tour.organizer_guild_id) : null;
      const entries = tour
        ? computeCompetitionRanks(db.tournament_teams.filter(tt => tt.tournament_id === tour.tournament_id))
        : [];
      const maxScore = Math.max(...entries.map(e => Number(e.score) || 0), 100);
      const rewardArt = tour?.reward_artifact_id ? artifactById(tour.reward_artifact_id) : null;
      const editable = canJudge();
      const isConfirmed = tour?.status === 'Результати підтверджено';

      const firstPlaceTeams = entries.filter(e => e.computedRank === 1);
      const hasTie = entries.some(e => e.isTie);
      const hasFirstTie = firstPlaceTeams.length > 1;

      return `
        <div class="toolbar">
          <div class="toolbar-filters">
            <label class="form-label" style="margin-right:4px;">Обраний турнір:</label>
            <select class="select" onchange="activeTournamentId=Number(this.value); renderView();">
              ${db.tournaments.map(t => `<option value="${t.tournament_id}" ${t.tournament_id === tour?.tournament_id ? 'selected' : ''}>${escapeHtml(t.name)} (${t.held_date})</option>`).join('')}
            </select>
            ${canAdd('tournament_teams') ? `<button class="btn btn-secondary btn-sm" onclick="openModal('tournament_teams')">+ Зареєструвати команду</button>` : ''}
          </div>
          ${!editable ? `<button class="btn btn-gold btn-sm" onclick="changeRole('judge')">✦ Перемкнутись у режим Судді</button>` : `<span class="badge badge-dark">✦ Режим Судді активний</span>`}
        </div>

        <!-- 4 кроки автоматизації турнірів -->
        <section class="steps-strip">
          <div class="step-box ${!isConfirmed ? 'active-step' : 'done-step'}">
            <div class="step-num">01</div>
            <div><div class="step-title">Введення балів</div><div class="step-sub">Суддя</div></div>
          </div>
          <div class="step-box ${!isConfirmed ? 'active-step' : 'done-step'}">
            <div class="step-num">02</div>
            <div><div class="step-title">Визначення місць</div><div class="step-sub">За балами (1, 2, 2, 4)</div></div>
          </div>
          <div class="step-box ${isConfirmed ? 'done-step' : ''}">
            <div class="step-num">03</div>
            <div><div class="step-title">Розподіл нагород</div><div class="step-sub">За правилами</div></div>
          </div>
          <div class="step-box ${isConfirmed ? 'done-step' : ''}">
            <div class="step-num">04</div>
            <div><div class="step-title">Рейтинг гільдій</div><div class="step-sub">За формулою</div></div>
          </div>
        </section>

        <!-- Головна картка робочого екрану Судді -->
        <section class="card" style="margin-bottom:22px;">
          <div class="card-header">
            <div>
              <h2 class="card-title" style="font-size:26px;">${escapeHtml(tour?.name || 'Турнір')}</h2>
              <p class="card-subtitle">Організатор: <strong>${escapeHtml(org?.name || '—')}</strong> · Дата: ${tour?.held_date || '—'}</p>
            </div>
            <span class="badge ${isConfirmed ? 'badge-success' : 'badge-gold'}" style="font-size:12.5px; padding:5px 13px;">
              ${escapeHtml(tour?.status || 'Підбиття підсумків')}
            </span>
          </div>

          <div class="judge-grid">
            <div>
              <div class="table-wrap">
                <table style="min-width:440px;">
                  <thead>
                    <tr>
                      <th>Команда</th>
                      <th>Гільдія</th>
                      <th>Бали*</th>
                      <th>Місце*</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${entries.map(e => {
                      const t = teamById(e.team_id);
                      const g = t ? guildById(t.guild_id) : null;
                      return `
                        <tr>
                          <td><strong>${escapeHtml(t?.name || '—')}</strong></td>
                          <td>${escapeHtml(g?.name || '—')}</td>
                          <td>
                            <input type="number" min="0" max="999" class="score-input"
                              value="${e.score}"
                              ${editable ? '' : 'disabled'}
                              onchange="updateLiveScore(${e.tournament_team_id}, this.value)" />
                          </td>
                          <td>
                            <strong class="font-serif" style="font-size:19px; color:${e.computedRank === 1 ? 'var(--accent-gold-dark)' : 'var(--text-primary)'};">${e.computedRank}</strong>
                            ${e.isTie ? `<span class="badge badge-gold" style="margin-left:6px;">Нічия</span>` : ''}
                          </td>
                        </tr>`;
                    }).join('') || '<tr><td colspan="4" style="text-align:center; color:var(--text-secondary);">Команди ще не зареєстровані</td></tr>'}
                  </tbody>
                </table>
              </div>

              <div class="reward-callout">
                <div class="reward-callout-title">
                  ✦ План нагород: ${escapeHtml(rewardArt?.name || 'Не призначено')} · перше місце
                </div>
                <div class="reward-callout-note">
                  ${firstPlaceTeams.length
                    ? `Поточний лідер: <strong>${firstPlaceTeams.map(f => escapeHtml(teamById(f.team_id)?.name)).join(', ')}</strong>.`
                    : 'Додайте команди для визначення переможця.'}
                  ${hasFirstTie
                    ? ' Увага: зафіксовано нічию за 1-ше місце — нагородження при нічиїй потребує узгодження.'
                    : (hasTie ? ' Зафіксовано нічию за призове місце (однакові бали).' : '')}
                </div>
              </div>

              <div style="display:flex; gap:12px; flex-wrap:wrap; margin-top:16px;">
                <button class="btn btn-outline" ${editable ? '' : 'disabled style="opacity:0.5; cursor:not-allowed;"'} onclick="saveJudgeScores(${tour?.tournament_id})">
                  Зберегти бали
                </button>
                <button class="btn btn-primary" ${editable ? '' : 'disabled style="opacity:0.5; cursor:not-allowed;"'} onclick="confirmTournamentResults(${tour?.tournament_id})">
                  ✦ Підтвердити результати
                </button>
              </div>

              <div class="footnote">
                * Місця розраховуються автоматично за балами; після підтвердження оновлюється рейтинг гільдій та нагороди.
              </div>
            </div>

            <!-- Візуальне порівняння балів -->
            <div style="background:var(--bg-elevated); border:1px solid var(--border-subtle); border-radius:var(--radius-md); padding:18px;">
              <h3 style="font-size:18px; margin-bottom:14px;">Порівняння балів команд</h3>
              <div class="bar-chart">
                ${entries.map(e => {
                  const t = teamById(e.team_id);
                  const pct = Math.min(100, Math.round(((Number(e.score) || 0) / maxScore) * 100));
                  const grad = e.computedRank === 1
                    ? 'linear-gradient(90deg, #C5A059, #DFBC74)'
                    : 'linear-gradient(90deg, #5B8CC4, #7E7AA8)';
                  return `
                    <div class="bar-row">
                      <div class="bar-row-meta">
                        <span class="bar-row-name">${escapeHtml(t?.name || '—')}</span>
                        <span class="bar-row-val">${e.score}</span>
                      </div>
                      <div class="bar-track">
                        <div class="bar-fill" style="width:${pct}%; background:${grad};"></div>
                      </div>
                    </div>`;
                }).join('')}
              </div>
            </div>
          </div>
        </section>

        <!-- Повний реєстр усіх турнірів -->
        <section class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">Реєстр усіх турнірів</h2>
              <p class="card-subtitle">Оберіть будь-який турнір для перегляду або оцінювання</p>
            </div>
          </div>
          <div class="table-wrap">
            <table>
              <thead><tr><th>Назва</th><th>Організатор</th><th>Дата</th><th>Команд</th><th>Статус</th><th>Дія</th></tr></thead>
              <tbody>
                ${db.tournaments.map(t => {
                  const cnt = db.tournament_teams.filter(tt => tt.tournament_id === t.tournament_id).length;
                  return `
                    <tr>
                      <td><strong>${escapeHtml(t.name)}</strong></td>
                      <td>${escapeHtml(guildById(t.organizer_guild_id)?.name || '—')}</td>
                      <td>${t.held_date}</td>
                      <td>${cnt}</td>
                      <td><span class="badge ${t.status === 'Результати підтверджено' ? 'badge-success' : 'badge-gold'}">${escapeHtml(t.status || 'Підбиття підсумків')}</span></td>
                      <td><button class="btn btn-secondary btn-sm" onclick="activeTournamentId=${t.tournament_id}; renderView();">Обрати</button></td>
                    </tr>`;
                }).join('')}
              </tbody>
            </table>
          </div>
        </section>`;
    }

    function updateLiveScore(ttId, val) {
      const row = db.tournament_teams.find(tt => tt.tournament_team_id === Number(ttId));
      if (!row) return;
      row.score = Math.max(0, Number(val) || 0);
      const entries = computeCompetitionRanks(db.tournament_teams.filter(tt => tt.tournament_id === row.tournament_id));
      entries.forEach(e => { e.placement = e.computedRank; });
      renderView();
    }

    async function saveJudgeScores(tournamentId) {
      const entries = computeCompetitionRanks(db.tournament_teams.filter(tt => tt.tournament_id === Number(tournamentId)));
      const payload = entries.map(e => ({
        tournament_team_id: e.tournament_team_id,
        team_id: e.team_id,
        score: Number(e.score) || 0,
        placement: e.computedRank
      }));
      try {
        const res = await fetch(`${API_BASE}/api/tournaments/${tournamentId}/scores`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ entries: payload })
        });
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || 'Помилка збереження');
        await loadFromServer();
        showToast('Бали та попередні місця збережено в PostgreSQL.');
      } catch (err) {
        showToast('Помилка: ' + err.message);
      }
    }

    async function confirmTournamentResults(tournamentId) {
      const tour = tournamentById(tournamentId);
      if (!tour) return;
      const entries = computeCompetitionRanks(db.tournament_teams.filter(tt => tt.tournament_id === tour.tournament_id));
      if (!entries.length) return showToast('Немає команд для підтвердження.');

      const payload = entries.map(e => ({
        tournament_team_id: e.tournament_team_id,
        team_id: e.team_id,
        score: Number(e.score) || 0,
        placement: e.computedRank
      }));
      try {
        const res = await fetch(`${API_BASE}/api/tournaments/${tour.tournament_id}/confirm`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ entries: payload })
        });
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || 'Помилка підтвердження');
        await loadFromServer();
        showToast(`Результати «${tour.name}» підтверджено в PostgreSQL! Рейтинги та нагороди оновлено.`);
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
            const aCnt = db.guild_artifacts.filter(ga => ga.guild_id === g.guild_id).length;
            return `
              <div class="entity-card">
                <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:10px;">
                  <div>
                    <h3 style="font-size:21px;">${escapeHtml(g.name)}</h3>
                    <div style="font-size:12px; color:var(--text-secondary);">Заснована: ${g.founded_date}</div>
                  </div>
                  <span class="badge badge-gold">✦ ${g.rating}</span>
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
        const matchText = m.full_name.toLowerCase().includes(q) || m.rank_title.toLowerCase().includes(q);
        const matchGuild = uiState.filterGuild === 'all' || m.guild_id === Number(uiState.filterGuild);
        return matchText && matchGuild;
      });
      return `
        <div class="toolbar">
          <div class="toolbar-filters">
            <input type="text" class="input search-input" placeholder="Пошук за ім’ям або рангом..." value="${escapeHtml(uiState.search)}" oninput="uiState.search=this.value; renderView();" />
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
              <tr>
                <th>ПІБ</th>
                <th>Гільдія</th>
                <th>Клас / Ранг</th>
                <th>Наставник (mentor_id)</th>
                <th>Команд</th>
                <th>Дата вступу</th>
              </tr>
            </thead>
            <tbody>
              ${list.map(m => {
                const mentor = m.mentor_id ? memberById(m.mentor_id) : null;
                const tCnt = db.team_members.filter(tm => tm.member_id === m.member_id).length;
                return `
                  <tr>
                    <td><strong>${escapeHtml(m.full_name)}</strong></td>
                    <td>${escapeHtml(guildById(m.guild_id)?.name || '—')}</td>
                    <td>${mageClassBadgeHtml(m.rank_title)}</td>
                    <td>${mentor ? escapeHtml(mentor.full_name) : '<span style="color:var(--text-secondary)">—</span>'}</td>
                    <td><span class="badge ${tCnt >= 2 ? 'badge-gold' : 'badge-muted'}">${tCnt}</span></td>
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
            const roster = db.team_members.filter(tm => tm.team_id === t.team_id);
            const arts = db.team_artifacts.filter(ta => ta.team_id === t.team_id);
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
                  Капітан: <strong style="color:var(--text-primary);">${escapeHtml(memberById(t.captain_id)?.full_name || '—')}</strong> · Створена: ${t.created_date}
                </div>
                <div style="background:var(--bg-elevated); border:1px solid var(--border-subtle); border-radius:var(--radius-sm); padding:10px 12px; display:flex; flex-direction:column; gap:6px;">
                  <div style="font-size:11px; text-transform:uppercase; color:var(--text-secondary); font-weight:700;">Склад команди (${roster.length}):</div>
                  ${roster.map(tm => `
                    <div style="display:flex; justify-content:space-between; align-items:center; font-size:12.5px;">
                      <span>${escapeHtml(memberById(tm.member_id)?.full_name || '—')} <span style="color:var(--text-secondary)">· ${escapeHtml(tm.role_in_team)}</span></span>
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
        showToast('Учасника вилучено зі складу команди в PostgreSQL.');
      } catch (err) {
        showToast('Помилка: ' + err.message);
      }
    }

    /* ---------- ЕКРАН 6: ПОДОРОЖІ ---------- */
    function renderExpeditions() {
      return `
        <div class="toolbar">
          <div class="toolbar-filters">
            <input type="text" class="input search-input" placeholder="Пошук подорожі..." value="${escapeHtml(uiState.search)}" oninput="uiState.search=this.value; renderView();" />
          </div>
          ${canAdd('expedition_participants') ? `<button class="btn btn-secondary btn-sm" onclick="openModal('expedition_participants')">+ Зареєструвати учасника</button>` : ''}
        </div>
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Назва подорожі</th>
                <th>Гільдія-організатор</th>
                <th>Керівник</th>
                <th>Період</th>
                <th>Учасники</th>
                <th>Склад</th>
              </tr>
            </thead>
            <tbody>
              ${db.expeditions.filter(e => e.title.toLowerCase().includes(uiState.search.toLowerCase())).map(e => {
                const eps = db.expedition_participants.filter(ep => ep.expedition_id === e.expedition_id);
                const gCnt = new Set(eps.map(ep => memberById(ep.member_id)?.guild_id).filter(Boolean)).size;
                return `
                  <tr>
                    <td><strong>${escapeHtml(e.title)}</strong></td>
                    <td>${escapeHtml(guildById(e.organizer_guild_id)?.name || '—')}</td>
                    <td>${escapeHtml(memberById(e.leader_member_id)?.full_name || '—')}</td>
                    <td>${e.start_date} — ${e.end_date || 'Триває'}</td>
                    <td>${eps.length} уч.</td>
                    <td>${gCnt > 1 ? `<span class="badge badge-gold">✦ Міжгільдійна (${gCnt})</span>` : `<span class="badge badge-muted">Одна гільдія</span>`}</td>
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
              <thead><tr><th>Назва</th><th>Рідкість</th><th>Вартість</th><th>Знайдено в подорожі</th></tr></thead>
              <tbody>
                ${list.map(a => `
                  <tr>
                    <td><strong>${escapeHtml(a.name)}</strong></td>
                    <td>${rarityBadge(a.rarity)}</td>
                    <td><strong style="color:var(--accent-gold-dark);">${formatGold(a.value)}</strong></td>
                    <td>${escapeHtml(expeditionById(a.discovered_expedition_id)?.title || '—')}</td>
                  </tr>`).join('')}
              </tbody>
            </table>
          </div>`;
      } else if (tab === 'guild') {
        content = `
          <div class="table-wrap">
            <table>
              <thead><tr><th>Гільдія</th><th>Артефакт</th><th>Рідкість</th><th>Дата отримання</th></tr></thead>
              <tbody>
                ${db.guild_artifacts.map(ga => {
                  const a = artifactById(ga.artifact_id);
                  return `<tr><td><strong>${escapeHtml(guildById(ga.guild_id)?.name || '—')}</strong></td><td>${escapeHtml(a?.name || '—')}</td><td>${a ? rarityBadge(a.rarity) : '—'}</td><td>${ga.acquired_date}</td></tr>`;
                }).join('')}
              </tbody>
            </table>
          </div>`;
      } else {
        content = `
          <div class="table-wrap">
            <table>
              <thead><tr><th>Команда</th><th>Артефакт</th><th>Вартість</th><th>Турнір</th><th>Дата</th></tr></thead>
              <tbody>
                ${db.team_artifacts.map(ta => {
                  const a = artifactById(ta.artifact_id);
                  return `<tr><td><strong>${escapeHtml(teamById(ta.team_id)?.name || '—')}</strong></td><td>${escapeHtml(a?.name || '—')}</td><td>${formatGold(a?.value || 0)}</td><td>${escapeHtml(tournamentById(ta.tournament_id)?.name || '—')}</td><td>${ta.awarded_date}</td></tr>`;
                }).join('')}
              </tbody>
            </table>
          </div>`;
      }

      return `
        <div class="tabs">
          <button class="tab-btn ${tab === 'catalog' ? 'active' : ''}" onclick="uiState.artifactsTab='catalog'; renderView();">Каталог (${db.artifacts.length})</button>
          <button class="tab-btn ${tab === 'guild' ? 'active' : ''}" onclick="uiState.artifactsTab='guild'; renderView();">Скарбниці гільдій (${db.guild_artifacts.length})</button>
          <button class="tab-btn ${tab === 'team' ? 'active' : ''}" onclick="uiState.artifactsTab='team'; renderView();">Нагороди команд (${db.team_artifacts.length})</button>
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
              <thead><tr><th>Тема</th><th>Гільдія</th><th>Інструктор</th><th>Дата</th><th>Середня оцінка</th></tr></thead>
              <tbody>
                ${db.training_sessions.map(s => {
                  const revs = db.training_reviews.filter(r => r.session_id === s.session_id);
                  const avg = revs.length ? (revs.reduce((acc, r) => acc + r.rating, 0) / revs.length).toFixed(1) : null;
                  return `
                    <tr>
                      <td><strong>${escapeHtml(s.topic)}</strong></td>
                      <td>${escapeHtml(guildById(s.guild_id)?.name || '—')}</td>
                      <td>${escapeHtml(memberById(s.instructor_id)?.full_name || '—')}</td>
                      <td>${s.session_date}</td>
                      <td>${avg ? `${starsHtml(avg)} <span style="font-size:12px; color:var(--text-secondary)">(${avg})</span>` : '<span style="color:var(--text-secondary)">—</span>'}</td>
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

    /* ---------- ЕКРАН 9: АНАЛІТИКА (15 + №18 SQL-ЗАПИТІВ) ---------- */
    function renderAnalytics() {
      const q = SQL_QUERIES[activeQueryId] || SQL_QUERIES[1];
      const result = q.execute();
      const sqlText = typeof q.sql === 'function' ? q.sql() : q.sql;

      const colMax = {};
      result.columns.forEach(c => {
        if (c.bar) colMax[c.key] = c.max || Math.max(...result.rows.map(r => Number(r[c.key]) || 0), 1);
      });

      return `
        <div class="analytics-layout">
          <div class="card query-sidebar">
            ${QUERY_GROUPS.map(grp => `
              <div class="query-cat-title">❀ ${grp.name}</div>
              ${grp.ids.map(id => {
                const item = SQL_QUERIES[id];
                const numLabel = String(id).padStart(2, '0');
                return `
                  <button class="query-btn ${id === activeQueryId ? 'active' : ''} ${item.bonus ? 'bonus' : ''}" onclick="activeQueryId=${id}; renderView();">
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
                  <span class="badge ${q.bonus ? 'badge-gold' : 'badge-blue'}">${q.bonus ? '✦ Додатково · Запит №18' : `Запит №${String(q.id).padStart(2, '0')}`}</span>
                  ${q.tables.map(t => `<span class="badge badge-muted">${t}</span>`).join('')}
                </div>
                <h2 class="card-title">${escapeHtml(q.title)}</h2>
              </div>
              <div style="display:flex; gap:8px; flex-wrap:wrap;">
                <button class="btn btn-secondary btn-sm" onclick="showSqlCode=!showSqlCode; renderView();">
                  ${showSqlCode ? 'Сховати SQL' : 'Показати SQL (PostgreSQL)'}
                </button>
                <button class="btn btn-outline btn-sm" onclick="exportQueryCSV()">Експорт CSV</button>
              </div>
            </div>

            ${q.paramHtml ? `
              <div style="display:flex; align-items:center; gap:12px; flex-wrap:wrap; padding:11px 14px; border-radius:var(--radius-sm); background:var(--bg-elevated); border:1px solid var(--border-subtle); margin-bottom:14px;">
                ${q.paramHtml()}
              </div>` : ''}

            ${showSqlCode ? `<pre class="sql-code-box">${highlightSql(sqlText)}</pre>` : ''}

            <div style="margin-top:14px;">
              ${result.rows.length ? `
                <div class="table-wrap">
                  <table>
                    <thead><tr>${result.columns.map(c => `<th>${escapeHtml(c.label)}</th>`).join('')}</tr></thead>
                    <tbody>
                      ${result.rows.map(row => `
                        <tr>
                          ${result.columns.map(c => {
                            const raw = row[c.key];
                            const disp = c.format ? c.format(raw) : escapeHtml(raw);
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
                  Рядків у результаті: <strong>${result.rows.length}</strong>
                </div>` : '<div style="padding:28px; text-align:center; color:var(--text-secondary);">За заданими параметрами записів не знайдено.</div>'}
            </div>
          </div>
        </div>`;
    }

    function highlightSql(sql) {
      return escapeHtml(sql)
        .replace(/\b(SELECT|FROM|LEFT JOIN|JOIN|ON|WHERE|GROUP BY|HAVING|ORDER BY|DESC|ASC|AS|DISTINCT|EXTRACT|YEAR)\b/g, '<span class="sql-kw">$1</span>')
        .replace(/\b(COUNT|AVG|SUM|ROUND|COALESCE|TO_CHAR)\b/g, '<span class="sql-fn">$1</span>');
    }

    function exportQueryCSV() {
      const q = SQL_QUERIES[activeQueryId];
      if (!q) return;
      const { columns, rows } = q.execute();
      const header = columns.map(c => `"${c.label}"`).join(',');
      const lines = rows.map(r => columns.map(c => `"${String(r[c.key] ?? '').replace(/"/g, '""')}"`).join(','));
      const blob = new Blob(['\uFEFF' + [header, ...lines].join('\n')], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `adventurers_guild_query_${q.id}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      showToast(`Результат запиту №${q.id} експортовано у CSV.`);
    }

    /* ========================================================================
       7. МОДАЛЬНІ ФОРМИ CRUD + ПЕРЕВІРКА ОБМЕЖЕНЬ БД
       ======================================================================== */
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
      const tourOpts = db.tournaments.map(t => `<option value="${t.tournament_id}">${escapeHtml(t.name)}</option>`).join('');
      const expOpts = db.expeditions.map(e => `<option value="${e.expedition_id}">${escapeHtml(e.title)}</option>`).join('');
      const artOpts = db.artifacts.map(a => `<option value="${a.artifact_id}">${escapeHtml(a.name)}</option>`).join('');
      const sessOpts = db.training_sessions.map(s => `<option value="${s.session_id}">${escapeHtml(s.topic)} (${s.session_date})</option>`).join('');

      const titles = {
        guilds: 'Додати гільдію (guilds)',
        members: 'Додати учасника (members)',
        teams: 'Створити команду (teams)',
        team_members: 'Додати учасника в команду (team_members)',
        tournaments: 'Створити турнір (tournaments)',
        tournament_teams: 'Зареєструвати команду на турнір',
        expeditions: 'Запланувати подорож (expeditions)',
        expedition_participants: 'Реєстрація учасника в подорож',
        artifacts: 'Додати артефакт (artifacts)',
        training: 'Створити сесію тренування',
        reviews: 'Залишити відгук про тренування'
      };
      document.getElementById('modalTitle').textContent = titles[type] || 'Новий запис';

      const forms = {
        guilds: `
          <div class="form-group full"><label class="form-label">Назва гільдії (UNIQUE) *</label><input name="name" class="input" required placeholder="Наприклад: Орден Світанку" /></div>
          <div class="form-group"><label class="form-label">Початковий рейтинг (>= 0) *</label><input name="rating" type="number" min="0" value="800" class="input" required /></div>
          <div class="form-group"><label class="form-label">Дата заснування *</label><input name="founded_date" type="date" value="${today}" class="input" required /></div>
          <div class="form-group full"><label class="form-label">Лідер гільдії</label><select name="leader_member_id" class="select"><option value="">— Не призначено —</option>${memberOpts}</select></div>`,
        members: `
          <div class="form-group full"><label class="form-label">ПІБ учасника *</label><input name="full_name" class="input" required placeholder="Наприклад: Андрій Соколов" /></div>
          <div class="form-group"><label class="form-label">Гільдія *</label><select name="guild_id" class="select" required>${guildOpts}</select></div>
          <div class="form-group"><label class="form-label">Ранг *</label><select name="rank_title" class="select"><option>Новачок</option><option>Слідопит</option><option>Тактик</option><option>Ветеран</option><option>Грандмайстер</option></select></div>
          <div class="form-group"><label class="form-label">Дата вступу *</label><input name="joined_date" type="date" value="${today}" class="input" required /></div>
          <div class="form-group"><label class="form-label">Наставник (mentor_id)</label><select name="mentor_id" class="select"><option value="">— Без наставника —</option>${memberOpts}</select></div>`,
        teams: `
          <div class="form-group full"><label class="form-label">Назва команди *</label><input name="name" class="input" required placeholder="Наприклад: Срібні Крила" /></div>
          <div class="form-group"><label class="form-label">Гільдія *</label><select name="guild_id" class="select" required>${guildOpts}</select></div>
          <div class="form-group"><label class="form-label">Капітан *</label><select name="captain_id" class="select" required>${memberOpts}</select></div>
          <div class="form-group full"><label class="form-label">Дата створення *</label><input name="created_date" type="date" value="${today}" class="input" required /></div>`,
        team_members: `
          <div class="form-group full"><label class="form-label">Команда *</label><select name="team_id" class="select" required>${teamOpts}</select></div>
          <div class="form-group full"><label class="form-label">Учасник *</label><select name="member_id" class="select" required>${memberOpts}</select></div>
          <div class="form-group"><label class="form-label">Роль у команді *</label><input name="role_in_team" class="input" required placeholder="Розвідник / Тактик" /></div>
          <div class="form-group"><label class="form-label">Дата приєднання *</label><input name="joined_at" type="date" value="${today}" class="input" required /></div>`,
        tournaments: `
          <div class="form-group full"><label class="form-label">Назва турніру *</label><input name="name" class="input" required placeholder="Наприклад: Осінній Кубок Гільдій" /></div>
          <div class="form-group"><label class="form-label">Гільдія-організатор *</label><select name="organizer_guild_id" class="select" required>${guildOpts}</select></div>
          <div class="form-group"><label class="form-label">Дата проведення *</label><input name="held_date" type="date" value="${today}" class="input" required /></div>
          <div class="form-group full"><label class="form-label">Нагорода за 1-ше місце</label><select name="reward_artifact_id" class="select"><option value="">— Без артефакту —</option>${artOpts}</select></div>`,
        tournament_teams: `
          <div class="form-group full"><label class="form-label">Турнір *</label><select name="tournament_id" class="select" required>${tourOpts}</select></div>
          <div class="form-group full"><label class="form-label">Команда (UNIQUE в межах турніру) *</label><select name="team_id" class="select" required>${teamOpts}</select></div>`,
        expeditions: `
          <div class="form-group full"><label class="form-label">Назва подорожі *</label><input name="title" class="input" required placeholder="Наприклад: Долина Забутих Веж" /></div>
          <div class="form-group"><label class="form-label">Гільдія-організатор *</label><select name="organizer_guild_id" class="select" required>${guildOpts}</select></div>
          <div class="form-group"><label class="form-label">Керівник *</label><select name="leader_member_id" class="select" required>${memberOpts}</select></div>
          <div class="form-group"><label class="form-label">Дата початку *</label><input name="start_date" type="date" value="${today}" class="input" required /></div>
          <div class="form-group"><label class="form-label">Дата завершення (>= початку)</label><input name="end_date" type="date" class="input" /></div>`,
        expedition_participants: `
          <div class="form-group full"><label class="form-label">Подорож *</label><select name="expedition_id" class="select" required>${expOpts}</select></div>
          <div class="form-group full"><label class="form-label">Учасник *</label><select name="member_id" class="select" required>${memberOpts}</select></div>
          <div class="form-group full"><label class="form-label">Роль у подорожі *</label><input name="role_in_expedition" class="input" required placeholder="Провідник / Картограф" /></div>`,
        artifacts: `
          <div class="form-group full"><label class="form-label">Назва артефакту (UNIQUE) *</label><input name="name" class="input" required placeholder="Наприклад: Сфера Світанку" /></div>
          <div class="form-group"><label class="form-label">Рідкість *</label><select name="rarity" class="select"><option>Звичайний</option><option>Рідкісний</option><option>Легендарний</option></select></div>
          <div class="form-group"><label class="form-label">Вартість (>= 0) *</label><input name="value" type="number" min="0" value="4500" class="input" required /></div>
          <div class="form-group full"><label class="form-label">Знайдено в подорожі</label><select name="discovered_expedition_id" class="select"><option value="">— Невідомо —</option>${expOpts}</select></div>`,
        training: `
          <div class="form-group full"><label class="form-label">Тема тренування *</label><input name="topic" class="input" required placeholder="Наприклад: Тактика оборони перевалів" /></div>
          <div class="form-group"><label class="form-label">Гільдія *</label><select name="guild_id" class="select" required>${guildOpts}</select></div>
          <div class="form-group"><label class="form-label">Інструктор *</label><select name="instructor_id" class="select" required>${memberOpts}</select></div>
          <div class="form-group full"><label class="form-label">Дата проведення *</label><input name="session_date" type="date" value="${today}" class="input" required /></div>`,
        reviews: `
          <div class="form-group full"><label class="form-label">Сесія тренування *</label><select name="session_id" class="select" required>${sessOpts}</select></div>
          <div class="form-group"><label class="form-label">Учасник (UNIQUE на сесію) *</label><select name="member_id" class="select" required>${memberOpts}</select></div>
          <div class="form-group"><label class="form-label">Оцінка (1–5) *</label><input name="rating" type="number" min="1" max="5" value="5" class="input" required /></div>
          <div class="form-group full"><label class="form-label">Коментар *</label><textarea name="comment" rows="3" class="textarea" required placeholder="Ваші враження від заняття..."></textarea></div>`
      };

      document.getElementById('modalFields').innerHTML = forms[type] || '';
      document.getElementById('modalBackdrop').classList.add('open');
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
          return showFormError(json.error || 'Помилка збереження запису в БД.');
        }
        if (currentModalType === 'tournaments' && json.id) {
          activeTournamentId = json.id;
        }
        closeModal();
        await loadFromServer();
        showToast('Запис успішно збережено в PostgreSQL!');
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
