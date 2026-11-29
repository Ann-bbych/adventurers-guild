-- 16. Вивести загальний рейтинг гільдій за результатами турнірів.
-- 1 місце - 5 балів, 2 місце - 3 бали, 3 місце - 1 бал, інші - 0 балів
-- рейтинг = (здобуті бали / максимально можливі бали) * 100.
-- максимально можливі бали = 5 * кількість виступів команд гільдії
-- рейтинг гільдій без виступів = 0

WITH guild_results AS (
    SELECT g.guild_id, g.name AS guild_name,
           COUNT(tr.tournament_id) AS participation_count,
           SUM(
               CASE
                   WHEN tr.status = 'Completed' AND tt.placement = 1 THEN 5
                   WHEN tr.status = 'Completed' AND tt.placement = 2 THEN 3
                   WHEN tr.status = 'Completed' AND tt.placement = 3 THEN 1
                   ELSE 0
               END
           ) AS total_points
    FROM guilds AS g
    LEFT JOIN teams AS t ON g.guild_id = t.guild_id
    LEFT JOIN tournament_teams AS tt ON t.team_id = tt.team_id
    LEFT JOIN tournaments AS tr ON tt.tournament_id = tr.tournament_id
                               AND tr.status = 'Completed'
    GROUP BY g.guild_id, g.name
)

SELECT guild_id, guild_name, participation_count, total_points,
       5 * participation_count AS max_possible_points,
       COALESCE(
           ROUND(total_points * 100.0 /
                 NULLIF(5 * participation_count, 0), 2), 0
       ) AS guild_rating
FROM guild_results
ORDER BY guild_rating DESC, guild_id;


-- 17. Вивести список усіх артефактів та даних про них.
-- кожен артефакт знаходять під час подорожі
-- артефакт може залишатися без власника, бути переданий гільдії, 
-- або подарований команді за результати турніру

SELECT a.artifact_id, a.name AS artifact_name,
       a.rarity, a.value,
       de.title AS discovered_in,
       CASE
           WHEN aa.guild_id IS NOT NULL THEN 'Гільдія'
           WHEN aa.team_id IS NOT NULL THEN 'Команда'
           ELSE 'Без власника'
       END AS owner_type,
       COALESCE(g.name, t.name, '-') AS owner_name,
       COALESCE(tr.name, e.title, '-') AS award_event,
       aa.awarded_date
FROM artifacts AS a
LEFT JOIN expeditions AS de
    ON a.discovered_expedition_id = de.expedition_id
LEFT JOIN artifact_awards AS aa
    ON a.artifact_id = aa.artifact_id
LEFT JOIN guilds AS g ON aa.guild_id = g.guild_id
LEFT JOIN teams AS t ON aa.team_id = t.team_id
LEFT JOIN tournaments AS tr ON aa.tournament_id = tr.tournament_id
LEFT JOIN expeditions AS e ON aa.expedition_id = e.expedition_id
ORDER BY owner_type, owner_name, a.artifact_id;


-- 18. Вивести список запланованих подій, впорядкованих за датою проведення.
SELECT 'Турнір' AS event_type,
       tr.name AS event_name,
       tr.held_date AS event_date,
       g.name AS organizer_guild
FROM tournaments AS tr
JOIN guilds AS g ON tr.organizer_guild_id = g.guild_id
WHERE tr.status = 'Planned'

UNION ALL

SELECT 'Подорож', e.title, e.start_date, g.name
FROM expeditions AS e
JOIN guilds AS g ON e.organizer_guild_id = g.guild_id
WHERE e.status = 'Planned'

UNION ALL

SELECT 'Тренування', ts.topic, ts.session_date, g.name
FROM training_sessions AS ts
JOIN guilds AS g ON ts.guild_id = g.guild_id
WHERE ts.status = 'Planned'

ORDER BY event_date, event_type, event_name;


-- 19. Вивести склад вибраної команди.
-- параметр @team_id - ідентифікатор вибраної команди
-- капітан - перший, інші учасники впорядковані за іменем

SELECT m.member_id, m.full_name,
       g.name AS member_guild,
       CASE
           WHEN tm.is_captain THEN 'Капітан'
           ELSE 'Учасник'
       END AS team_role,
       tm.joined_at
FROM team_members AS tm
JOIN members AS m ON tm.member_id = m.member_id
JOIN guilds AS g ON m.guild_id = g.guild_id
WHERE tm.team_id = @team_id
ORDER BY tm.is_captain DESC, m.full_name;


-- 20. Вивести результати вибраного завершеного турніру
-- параметр @tournament_id - ідентифікатор турніру
-- команди впорядковані за здобутими місцями

SELECT t.team_id, t.name AS team_name,
       g.name AS guild_name,
       tt.placement,
       COUNT(a.artifact_id) AS artifact_count,
       COALESCE(STRING_AGG(a.name, ', '), '-') AS artifacts
FROM tournament_teams AS tt
JOIN tournaments AS tr ON tt.tournament_id = tr.tournament_id
JOIN teams AS t ON tt.team_id = t.team_id
JOIN guilds AS g ON t.guild_id = g.guild_id
LEFT JOIN artifact_awards AS aa ON t.team_id = aa.team_id
    AND tt.tournament_id = aa.tournament_id
LEFT JOIN artifacts AS a ON aa.artifact_id = a.artifact_id
WHERE tt.tournament_id = @tournament_id
    AND tr.status = 'Completed'
GROUP BY t.team_id, t.name, g.name, tt.placement
ORDER BY tt.placement, t.team_id;

