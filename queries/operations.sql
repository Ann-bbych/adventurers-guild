-- 1. Управління гільдіями та членами

INSERT INTO guilds (name, founded_date)
VALUES (@name, @founded_date);

INSERT INTO members (guild_id, full_name, joined_date)
VALUES (@guild_id, @full_name, @joined_date);

UPDATE guilds
SET leader_member_id = @member_id
WHERE guild_id = @guild_id;

UPDATE guilds
SET name = @name
WHERE guild_id = @guild_id;


-- 2. Управління командами

INSERT INTO teams (guild_id, name, created_date)
VALUES (@guild_id, @name, @created_date);

INSERT INTO team_members (team_id, member_id, joined_at)
VALUES (@team_id, @member_id, @joined_at);

DELETE FROM team_members
WHERE team_id = @team_id
    AND member_id = @member_id;

BEGIN;

UPDATE team_members
SET is_captain = FALSE
WHERE team_id = @team_id
    AND is_captain = TRUE
    AND EXISTS (
        SELECT 1
        FROM team_members
        WHERE team_id = @team_id
            AND member_id = @member_id
    );

UPDATE team_members
SET is_captain = TRUE
WHERE team_id = @team_id
    AND member_id = @member_id;

COMMIT;

UPDATE teams
SET name = @name
WHERE team_id = @team_id;


-- 3. Управління турнірами

INSERT INTO tournaments (organizer_guild_id, name, held_date, status)
VALUES (@guild_id, @name, @held_date, 'Planned');

INSERT INTO tournament_teams (tournament_id, team_id)
SELECT @tournament_id, @team_id
FROM tournaments
WHERE tournament_id = @tournament_id
    AND status = 'Planned';

DELETE FROM tournament_teams
WHERE tournament_id = @tournament_id
    AND team_id = @team_id
    AND tournament_id IN (
        SELECT tournament_id
        FROM tournaments
        WHERE status = 'Planned'
    );

BEGIN;

-- Виконати для кожної команди-учасниці турніру.
UPDATE tournament_teams
SET placement = @placement
WHERE tournament_id = @tournament_id
    AND team_id = @team_id
    AND tournament_id IN (
        SELECT tournament_id
        FROM tournaments
        WHERE status = 'Planned'
    );

UPDATE tournaments
SET status = 'Completed'
WHERE tournament_id = @tournament_id
    AND status = 'Planned';

COMMIT;

UPDATE tournaments
SET status = 'Cancelled'
WHERE tournament_id = @tournament_id
    AND status = 'Planned';

UPDATE tournaments
SET name = @name, held_date = @held_date
WHERE tournament_id = @tournament_id
    AND status = 'Planned';


-- 4. Управління подорожами

INSERT INTO expeditions (organizer_guild_id, title, start_date, status)
VALUES (@guild_id, @title, @start_date, 'Planned');

INSERT INTO expedition_participants (expedition_id, member_id)
SELECT @expedition_id, @member_id
FROM expeditions
WHERE expedition_id = @expedition_id
    AND status = 'Planned';

DELETE FROM expedition_participants
WHERE expedition_id = @expedition_id
    AND member_id = @member_id
    AND expedition_id IN (
        SELECT expedition_id
        FROM expeditions
        WHERE status = 'Planned'
    );

UPDATE expeditions
SET end_date = @end_date, status = 'Completed'
WHERE expedition_id = @expedition_id
    AND status = 'Planned';

UPDATE expeditions
SET status = 'Cancelled'
WHERE expedition_id = @expedition_id
    AND status = 'Planned';

UPDATE expeditions
SET title = @title, start_date = @start_date
WHERE expedition_id = @expedition_id
    AND status = 'Planned';


-- 5. Управління тренуваннями та відгуками

INSERT INTO training_sessions (guild_id, topic, session_date, status)
VALUES (@guild_id, @topic, @session_date, 'Planned');

UPDATE training_sessions
SET status = 'Completed'
WHERE session_id = @session_id
    AND status = 'Planned';

UPDATE training_sessions
SET status = 'Cancelled'
WHERE session_id = @session_id
    AND status = 'Planned';

INSERT INTO training_reviews (session_id, member_id, rating, comment)
SELECT @session_id, @member_id, @rating, @comment
FROM training_sessions
WHERE session_id = @session_id
    AND status = 'Completed';

UPDATE training_sessions
SET topic = @topic, session_date = @session_date
WHERE session_id = @session_id
    AND status = 'Planned';


-- 6. Управління артефактами

INSERT INTO artifacts (name, rarity, value, discovered_expedition_id)
SELECT @name, @rarity, @value, expedition_id
FROM expeditions
WHERE expedition_id = @expedition_id
    AND status = 'Completed';

INSERT INTO artifact_awards (artifact_id, guild_id, expedition_id, awarded_date)
SELECT a.artifact_id, e.organizer_guild_id, e.expedition_id, @awarded_date
FROM artifacts AS a
JOIN expeditions AS e
    ON a.discovered_expedition_id = e.expedition_id
WHERE a.artifact_id = @artifact_id;

INSERT INTO artifact_awards (artifact_id, team_id, tournament_id, awarded_date)
VALUES (@artifact_id, @team_id, @tournament_id, @awarded_date);

UPDATE artifacts
SET name = @name, rarity = @rarity, value = @value
WHERE artifact_id = @artifact_id
    AND artifact_id NOT IN (
        SELECT artifact_id
        FROM artifact_awards
    );
