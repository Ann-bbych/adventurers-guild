-- для вибору гільдії в операційних запитах
SELECT guild_id, name AS guild_name
FROM guilds
ORDER BY name;

-- для вибору члена в операційних запитах
SELECT m.member_id, m.full_name, g.name AS guild_name
FROM members AS m
JOIN guilds AS g ON m.guild_id = g.guild_id
ORDER BY m.full_name;

-- для призначення лідера гільдії
SELECT member_id, full_name
FROM members
WHERE guild_id = @guild_id
ORDER BY full_name;

-- для запиту №19 та операцій із командами
SELECT t.team_id, t.name AS team_name, g.name AS guild_name
FROM teams AS t
JOIN guilds AS g ON t.guild_id = g.guild_id
ORDER BY t.name;


-- для запиту №20 та операцій із турнірами
SELECT tournament_id, name AS tournament_name, held_date
FROM tournaments
WHERE status = @status
ORDER BY held_date;

-- для операцій із подорожами та реєстрації артефактів
SELECT expedition_id, title, start_date, end_date
FROM expeditions
WHERE status = @status
ORDER BY start_date;

-- для операцій із тренуваннями та відгуками
SELECT session_id, topic, session_date
FROM training_sessions
WHERE status = @status
ORDER BY session_date;


-- для додавання члена до команди
SELECT member_id, full_name
FROM members
WHERE member_id NOT IN (
    SELECT member_id
    FROM team_members
    WHERE team_id = @team_id
)
ORDER BY full_name;

-- для реєстрації команди на турнір
SELECT team_id, name AS team_name
FROM teams
WHERE team_id NOT IN (
    SELECT team_id
    FROM tournament_teams
    WHERE tournament_id = @tournament_id
)
ORDER BY name;

-- для реєстрації члена на подорож
SELECT member_id, full_name
FROM members
WHERE member_id NOT IN (
    SELECT member_id
    FROM expedition_participants
    WHERE expedition_id = @expedition_id
)
ORDER BY full_name;

-- для внесення результатів турніру, скасування реєстрації
-- та присудження артефактів командам
SELECT t.team_id, t.name AS team_name, tt.placement
FROM tournament_teams AS tt
JOIN teams AS t ON tt.team_id = t.team_id
WHERE tt.tournament_id = @tournament_id
ORDER BY t.name;

-- для коригування складу учасників перед завершенням подорожі
SELECT m.member_id, m.full_name
FROM expedition_participants AS ep
JOIN members AS m ON ep.member_id = m.member_id
WHERE ep.expedition_id = @expedition_id
ORDER BY m.full_name;


-- для додавання відгуку без повторного оцінювання тренування
SELECT member_id, full_name
FROM members
WHERE member_id NOT IN (
    SELECT member_id
    FROM training_reviews
    WHERE session_id = @session_id
)
ORDER BY full_name;

-- для детального перегляду відгуків про тренування
SELECT tr.review_id, m.full_name, tr.rating, tr.comment
FROM training_reviews AS tr
JOIN members AS m ON tr.member_id = m.member_id
WHERE tr.session_id = @session_id
ORDER BY m.full_name;


-- для присудження та редагування неприсуджених артефактів
SELECT artifact_id, name AS artifact_name
FROM artifacts
WHERE artifact_id NOT IN (
    SELECT artifact_id
    FROM artifact_awards
)
ORDER BY name;

-- для визначення отримувача при присудженні артефакту гільдії
SELECT a.artifact_id, a.name AS artifact_name,
       e.expedition_id, e.title,
       g.guild_id, g.name AS guild_name
FROM artifacts AS a
JOIN expeditions AS e
    ON a.discovered_expedition_id = e.expedition_id
JOIN guilds AS g ON e.organizer_guild_id = g.guild_id
WHERE a.artifact_id = @artifact_id;

-- для вибору артефакту з урахуванням дати присудження
SELECT a.artifact_id, a.name AS artifact_name
FROM artifacts AS a
JOIN expeditions AS e
    ON a.discovered_expedition_id = e.expedition_id
WHERE e.status = 'Completed'
    AND e.end_date <= @awarded_date
    AND a.artifact_id NOT IN (
        SELECT artifact_id
        FROM artifact_awards
    )
ORDER BY a.name;