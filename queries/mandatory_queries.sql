-- 1. Вивести список усіх гільдій із кількістю їхніх членів.
SELECT g.guild_id, g.name AS guild_name, COUNT(m.member_id) AS member_count
FROM guilds AS g
LEFT JOIN members AS m
    ON g.guild_id = m.guild_id
GROUP BY g.guild_id, g.name
ORDER BY g.guild_id;


-- 2. Знайти гільдії, які володіють більше ніж трьома артефактами.
-- враховуються лише власні артефакти гільдій (не артефакти команд)
SELECT g.guild_id, g.name AS guild_name, COUNT(aa.artifact_id) AS artifact_count
FROM guilds AS g
JOIN artifact_awards AS aa
    ON g.guild_id = aa.guild_id
GROUP BY g.guild_id, g.name
HAVING COUNT(aa.artifact_id) > 3
ORDER BY artifact_count DESC, g.guild_id;


-- 3. Отримати список членів, які беруть участь у двох або більше командах.
-- сумуються і команди зі своєї гільдії і з інших в які входить учасник
SELECT m.member_id, m.full_name, COUNT(tm.team_id) AS team_count
FROM members AS m
JOIN team_members AS tm
    ON m.member_id = tm.member_id
GROUP BY m.member_id, m.full_name
HAVING COUNT(tm.team_id) >= 2
ORDER BY team_count DESC, m.member_id;


-- 4. Показати турніри, на яких брали участь щонайменше три команди з однієї гільдії.
-- лише завершені турніри
SELECT tr.tournament_id, tr.name AS tournament_name, tr.held_date
FROM tournaments AS tr
WHERE tr.status = 'Completed'
    AND tr.tournament_id IN (
        SELECT tt.tournament_id
        FROM tournament_teams AS tt
        JOIN teams AS t ON tt.team_id = t.team_id
        GROUP BY tt.tournament_id, t.guild_id
        HAVING COUNT(tt.team_id) >= 3
    )
ORDER BY tr.tournament_id;


-- 5. Знайти команди, які виграли хоча б один артефакт.
-- команди отримують артефакти лише за турніри
-- отримання артефакту не залежить від зайнятого місця
-- нагородження можливо лише за завершені турніри

SELECT t.team_id, t.name AS team_name, COUNT(aa.artifact_id) AS artifact_count
FROM teams AS t
JOIN artifact_awards AS aa 
	ON t.team_id = aa.team_id
JOIN tournaments AS tr 
	ON aa.tournament_id = tr.tournament_id
WHERE tr.status = 'Completed'
GROUP BY t.team_id, t.name
ORDER BY artifact_count DESC, t.team_id;


-- 6. Отримати список членів із найвищими відгуками за тренування.
-- члени можуть залишати відгуки про тренування будь-якої гільдії
-- враховуються лише завершені тренування

SELECT DISTINCT m.member_id, m.full_name, r.rating
FROM members AS m
JOIN training_reviews AS r ON m.member_id = r.member_id
JOIN training_sessions AS ts ON r.session_id = ts.session_id
WHERE ts.status = 'Completed'
    AND r.rating = (
        SELECT MAX(r2.rating)
        FROM training_reviews AS r2
        JOIN training_sessions AS ts2 ON r2.session_id = ts2.session_id
        WHERE ts2.status = 'Completed'
    )
ORDER BY m.member_id;


-- 7. Показати всі подорожі, організовані гільдіями у певний рік.
-- лише завершені подорожі
-- рік визначається за датою початку подорожі
-- для тестування в pgAdmin замінити @year на число року

SELECT e.expedition_id, e.title, g.name AS guild_name,
       e.start_date, e.end_date
FROM expeditions AS e
JOIN guilds AS g ON e.organizer_guild_id = g.guild_id
WHERE e.status = 'Completed'
    AND EXTRACT(YEAR FROM e.start_date) = @year
ORDER BY e.start_date, e.expedition_id;


-- 8. Знайти середню кількість учасників подорожей для кожної гільдії.
-- лише завершені подорожі
-- рахуються учасники з усіх гільдій
SELECT g.guild_id, g.name AS guild_name,
       ROUND(AVG(p.participant_count), 2) AS avg_participant_count
FROM guilds AS g
LEFT JOIN (
    SELECT e.expedition_id, e.organizer_guild_id,
           COUNT(ep.member_id) AS participant_count
    FROM expeditions AS e
    LEFT JOIN expedition_participants AS ep
        ON e.expedition_id = ep.expedition_id
    WHERE e.status = 'Completed'
    GROUP BY e.expedition_id, e.organizer_guild_id
) AS p ON g.guild_id = p.organizer_guild_id
GROUP BY g.guild_id, g.name
ORDER BY g.guild_id;


-- 9. Вивести назви команд із найбільшими колекціями артефактів.
-- якщо декілька команд мають однакову максимальну кількість артефактів, виводяться усі
SELECT t.team_id, t.name AS team_name,
       COUNT(aa.artifact_id) AS artifact_count
FROM teams AS t
JOIN artifact_awards AS aa 
	ON t.team_id = aa.team_id
GROUP BY t.team_id, t.name
HAVING COUNT(aa.artifact_id) >= ALL (
    SELECT COUNT(artifact_id)
    FROM artifact_awards
    WHERE team_id IS NOT NULL
    GROUP BY team_id
)
ORDER BY t.team_id;


-- 10. Отримати список турнірів із командами, що належать до різних гільдій.
-- завершені та заплановані турніри
SELECT tr.tournament_id, tr.name AS tournament_name,
       tr.held_date, tr.status,
       COUNT(DISTINCT t.guild_id) AS guild_count
FROM tournaments AS tr
JOIN tournament_teams AS tt
    ON tr.tournament_id = tt.tournament_id
JOIN teams AS t ON tt.team_id = t.team_id
WHERE tr.status IN ('Completed', 'Planned')
GROUP BY tr.tournament_id, tr.name, tr.held_date, tr.status
HAVING COUNT(DISTINCT t.guild_id) >= 2
ORDER BY tr.tournament_id;


-- 11. Знайти членів, які відвідали найбільше подорожей.
-- лише завершені подорожі
-- виводяться всі члени з максимальною кількістю відвіданих подорожей
SELECT m.member_id, m.full_name, COUNT(ep.expedition_id) AS expedition_count
FROM members AS m
JOIN expedition_participants AS ep 
	ON m.member_id = ep.member_id
JOIN expeditions AS e 
	ON ep.expedition_id = e.expedition_id
WHERE e.status = 'Completed'
GROUP BY m.member_id, m.full_name
HAVING COUNT(ep.expedition_id) >= ALL (
    SELECT COUNT(ep2.expedition_id)
    FROM expedition_participants AS ep2
    JOIN expeditions AS e2 
		ON ep2.expedition_id = e2.expedition_id
    WHERE e2.status = 'Completed'
    GROUP BY ep2.member_id
)
ORDER BY m.member_id;


-- 12. Вивести гільдії, які проводять більше трьох тренувань щомісяця.
-- лише завершені тренування
-- у кожному з 12 місяців вибраного року має бути >3 тренувань
-- для тестування в pgAdmin замінити @year на потрібний рік
SELECT g.guild_id, g.name AS guild_name
FROM guilds AS g
JOIN (
    SELECT ts.guild_id,
           EXTRACT(MONTH FROM ts.session_date) AS training_month
    FROM training_sessions AS ts
    WHERE ts.status = 'Completed'
        AND EXTRACT(YEAR FROM ts.session_date) = @year
    GROUP BY ts.guild_id, EXTRACT(MONTH FROM ts.session_date)
    HAVING COUNT(*) > 3
) AS mt ON g.guild_id = mt.guild_id
GROUP BY g.guild_id, g.name
HAVING COUNT(*) = 12
ORDER BY g.guild_id;


-- 13. Показати середній рейтинг тренувань для кожної гільдії.
-- лише завершені тренування
-- середній рейтинг гільдії обчислюється на основі середніх оцінок її тренувань
SELECT g.guild_id, g.name AS guild_name,
       ROUND(AVG(r.avg_rating), 2) AS avg_training_rating
FROM guilds AS g
LEFT JOIN (
    SELECT ts.session_id, ts.guild_id,
           AVG(tr.rating) AS avg_rating
    FROM training_sessions AS ts
    JOIN training_reviews AS tr ON ts.session_id = tr.session_id
    WHERE ts.status = 'Completed'
    GROUP BY ts.session_id, ts.guild_id
) AS r ON g.guild_id = r.guild_id
GROUP BY g.guild_id, g.name
ORDER BY g.guild_id;


-- 14. Знайти подорожі, в яких брали участь учасники з різних гільдій.
SELECT e.expedition_id, e.title, e.start_date, e.end_date,
       COUNT(DISTINCT m.guild_id) AS guild_count
FROM expeditions AS e
JOIN expedition_participants AS ep
    ON e.expedition_id = ep.expedition_id
JOIN members AS m 
	ON ep.member_id = m.member_id
WHERE e.status = 'Completed'
GROUP BY e.expedition_id, e.title, e.start_date, e.end_date
HAVING COUNT(DISTINCT m.guild_id) >= 2
ORDER BY e.expedition_id;


-- 15. Вивести список команд із загальною вартістю всіх здобутих артефактів.
-- для команд без артефактів загальна вартість дорівнює 0
SELECT t.team_id, t.name AS team_name,
       COALESCE(SUM(a.value), 0) AS total_artifact_value
FROM teams AS t
LEFT JOIN artifact_awards AS aa ON t.team_id = aa.team_id
LEFT JOIN artifacts AS a ON aa.artifact_id = a.artifact_id
GROUP BY t.team_id, t.name
ORDER BY total_artifact_value DESC, t.team_id;