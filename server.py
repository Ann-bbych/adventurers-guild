import os
import hmac
from contextlib import contextmanager
from pathlib import Path
from datetime import date, datetime
from decimal import Decimal, InvalidOperation
from flask import Flask, jsonify, request, send_from_directory, Response
from werkzeug.exceptions import BadRequest
import psycopg2
from psycopg2.extras import RealDictCursor
from psycopg2 import errors

APP_DIR = Path(__file__).resolve().parent / "application"
app = Flask(__name__, static_folder=None)
app.config["MAX_CONTENT_LENGTH"] = 64 * 1024

# На хостингу без пароля доступний лише перегляд. Локально запис дозволено.
DATABASE_URL = os.getenv("DATABASE_URL")
DEMO_USERNAME = os.getenv("DEMO_USERNAME", "demo")
DEMO_PASSWORD = os.getenv("DEMO_PASSWORD", "")
PUBLIC_READ_ONLY = bool(DATABASE_URL) and not DEMO_PASSWORD

@app.before_request
def protect_demo():
    if DEMO_PASSWORD:
        auth = request.authorization
        if not auth or auth.type.lower() != "basic" or not hmac.compare_digest((auth.username or "").encode(), DEMO_USERNAME.encode()) or not hmac.compare_digest((auth.password or "").encode(), DEMO_PASSWORD.encode()):
            return Response("Authentication required", 401, {"WWW-Authenticate": 'Basic realm="Guild demo", charset="UTF-8"'})
    if request.method in ("POST", "PATCH", "PUT", "DELETE"):
        if PUBLIC_READ_ONLY:
            return jsonify(error="Публічна демоверсія доступна лише для перегляду."), 403
        if request.headers.get("Sec-Fetch-Site") == "cross-site":
            return jsonify(error="Сторонній запит заборонено."), 403
        if request.method != "DELETE" and not request.is_json:
            return jsonify(error="Очікується JSON."), 415

@app.after_request
def security_headers(response):
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    if request.path.startswith("/api/"):
        response.headers["Cache-Control"] = "no-store"
    return response

@app.errorhandler(BadRequest)
def invalid_json(exc):
    return jsonify(error="Некоректний JSON."), 400


def json_object():
    data = request.get_json()
    if not isinstance(data, dict):
        raise BadRequest()
    return data


def positive_int(value):
    if isinstance(value, bool) or not str(value).isdigit() or not 1 <= int(value) <= 2147483647:
        raise ValueError("Очікується додатне ціле число.")
    return int(value)


def money(value):
    amount = Decimal(str(value))
    if not amount.is_finite() or amount < 0:
        raise ValueError("Некоректна вартість.")
    return amount


def db_error(exc):
    if isinstance(exc, (KeyError, ValueError, TypeError, AttributeError, InvalidOperation)):
        return jsonify(error="Некоректні або відсутні параметри."), 400
    if isinstance(exc, errors.RaiseException):
        return jsonify(error=exc.diag.message_primary), 400
    if isinstance(exc, (errors.CheckViolation, errors.ForeignKeyViolation, errors.NotNullViolation, errors.DataException)):
        return jsonify(error="Дані порушують правила бази даних."), 400
    if isinstance(exc, errors.UniqueViolation):
        return jsonify(error="Такий запис уже існує."), 409
    app.logger.exception("Backend error")
    return jsonify(error="Внутрішня помилка сервера або бази даних."), 500


# ==============================================================================
# НАЛАШТУВАННЯ ПІДКЛЮЧЕННЯ ДО POSTGRESQL
# Пароль передається через змінну середовища PGPASSWORD.
# ==============================================================================
DB_CONFIG = {
    "dbname": os.environ.get("PGDATABASE", "adventurers_guild"),
    "user": os.environ.get("PGUSER", "postgres"),
    "password": os.environ.get("PGPASSWORD", ""),
    "host": os.environ.get("PGHOST", "localhost"),
    "port": os.environ.get("PGPORT", "5432"),
}


@contextmanager
def get_conn():
    if DATABASE_URL:
        conn = psycopg2.connect(DATABASE_URL, connect_timeout=5, options="-c search_path=public -c statement_timeout=15000")
    else:
        conn = psycopg2.connect(**DB_CONFIG, connect_timeout=5, options="-c search_path=public -c statement_timeout=15000")
    try:
        with conn:
            yield conn
    finally:
        conn.close()


def serialize_row(row):
    out = {}
    for k, v in row.items():
        if isinstance(v, (date, datetime)):
            out[k] = v.isoformat()
        elif isinstance(v, Decimal):
            out[k] = float(v)
        else:
            out[k] = v
    return out


def fetch_all(cur, query, params=None):
    cur.execute(query, params or ())
    return [serialize_row(r) for r in cur.fetchall()]


# ==============================================================================
# РОЗДАЧА ФРОНТЕНДУ (index.html, styles.css, app.js)
# ==============================================================================
@app.route("/")
def serve_index():
    return send_from_directory(APP_DIR, "index.html")

@app.route("/app.js")
def serve_js():
    return send_from_directory(APP_DIR, "app.js")

@app.route("/styles.css")
def serve_css():
    return send_from_directory(APP_DIR, "styles.css")

@app.route("/api/health")
def health():
    try:
        with get_conn() as conn:
            with conn.cursor() as cur:
                cur.execute("SELECT 1 FROM public.guilds LIMIT 1")
        return jsonify(ok=True, database="connected", read_only=PUBLIC_READ_ONLY)
    except Exception:
        app.logger.exception("Database health check failed")
        return jsonify(ok=False, database="unavailable"), 503


# ==============================================================================
# 1. ЗАВАНТАЖЕННЯ ВСІХ 12 ТАБЛИЦЬ ІЗ POSTGRESQL
# ==============================================================================
@app.route("/api/data", methods=["GET"])
def api_get_all_data():
    tables_order = [
        ("guilds", "SELECT * FROM guilds ORDER BY guild_id"),
        ("members", "SELECT * FROM members ORDER BY member_id"),
        ("teams", "SELECT * FROM teams ORDER BY team_id"),
        ("team_members", "SELECT * FROM team_members ORDER BY team_member_id"),
        ("tournaments", "SELECT * FROM tournaments ORDER BY tournament_id"),
        ("tournament_teams", "SELECT * FROM tournament_teams ORDER BY tournament_team_id"),
        ("expeditions", "SELECT * FROM expeditions ORDER BY expedition_id"),
        ("expedition_participants", "SELECT * FROM expedition_participants ORDER BY expedition_participant_id"),
        ("training_sessions", "SELECT * FROM training_sessions ORDER BY session_id"),
        ("training_reviews", "SELECT * FROM training_reviews ORDER BY review_id"),
        ("artifacts", "SELECT * FROM artifacts ORDER BY artifact_id"),
        ("artifact_awards", "SELECT * FROM artifact_awards ORDER BY award_id"),
    ]
    try:
        with get_conn() as conn:
            with conn.cursor(cursor_factory=RealDictCursor) as cur:
                payload = {name: fetch_all(cur, sql) for name, sql in tables_order}
        return jsonify(payload)
    except Exception as e:
        return db_error(e)


# ==============================================================================
# 2. ДОДАВАННЯ НОВИХ ЗАПИСІВ (operations.sql)
# ==============================================================================
@app.route("/api/records/<entity>", methods=["POST"])
def api_create_record(entity):
    data = json_object()
    for key, value in data.items():
        if key not in ("comment", "team_id", "tournament_id") and isinstance(value, str) and not value.strip():
            return jsonify(error="Обов’язкове поле не може бути порожнім."), 400

    try:
        with get_conn() as conn:
            with conn.cursor(cursor_factory=RealDictCursor) as cur:
                new_id = None

                if entity == "guilds":
                    cur.execute(
                        "INSERT INTO guilds (name, founded_date) VALUES (%s, %s) RETURNING guild_id",
                        (data["name"].strip(), data["founded_date"])
                    )
                    new_id = cur.fetchone()["guild_id"]

                elif entity == "members":
                    cur.execute(
                        "INSERT INTO members (guild_id, full_name, joined_date) VALUES (%s, %s, %s) RETURNING member_id",
                        (positive_int(data["guild_id"]), data["full_name"].strip(), data["joined_date"])
                    )
                    new_id = cur.fetchone()["member_id"]

                elif entity == "teams":
                    cur.execute(
                        "INSERT INTO teams (guild_id, name, created_date) VALUES (%s, %s, %s) RETURNING team_id",
                        (positive_int(data["guild_id"]), data["name"].strip(), data["created_date"])
                    )
                    new_id = cur.fetchone()["team_id"]

                elif entity == "team_members":
                    is_cap = str(data.get("is_captain", "false")).lower() == "true"
                    cur.execute(
                        """INSERT INTO team_members (team_id, member_id, is_captain, joined_at)
                           VALUES (%s, %s, %s, %s) RETURNING team_member_id""",
                        (positive_int(data["team_id"]), positive_int(data["member_id"]), is_cap, data["joined_at"])
                    )
                    new_id = cur.fetchone()["team_member_id"]

                elif entity == "tournaments":
                    cur.execute(
                        """INSERT INTO tournaments (organizer_guild_id, name, held_date, status)
                           VALUES (%s, %s, %s, 'Planned') RETURNING tournament_id""",
                        (positive_int(data["organizer_guild_id"]), data["name"].strip(), data["held_date"])
                    )
                    new_id = cur.fetchone()["tournament_id"]

                elif entity == "tournament_teams":
                    cur.execute(
                        """INSERT INTO tournament_teams (tournament_id, team_id)
                           SELECT %s, %s FROM tournaments
                           WHERE tournament_id = %s AND status = 'Planned'
                           RETURNING tournament_team_id""",
                        (positive_int(data["tournament_id"]), positive_int(data["team_id"]), positive_int(data["tournament_id"]))
                    )
                    row = cur.fetchone()
                    if not row:
                        return jsonify({"error": "Реєструвати команди можна лише на запланований (Planned) турнір."}), 400
                    new_id = row["tournament_team_id"]

                elif entity == "expeditions":
                    cur.execute(
                        """INSERT INTO expeditions (organizer_guild_id, title, start_date, status)
                           VALUES (%s, %s, %s, 'Planned') RETURNING expedition_id""",
                        (positive_int(data["organizer_guild_id"]), data["title"].strip(), data["start_date"])
                    )
                    new_id = cur.fetchone()["expedition_id"]

                elif entity == "expedition_participants":
                    cur.execute(
                        """INSERT INTO expedition_participants (expedition_id, member_id)
                           SELECT %s, %s FROM expeditions
                           WHERE expedition_id = %s AND status = 'Planned'
                           RETURNING expedition_participant_id""",
                        (positive_int(data["expedition_id"]), positive_int(data["member_id"]), positive_int(data["expedition_id"]))
                    )
                    row = cur.fetchone()
                    if not row:
                        return jsonify({"error": "Реєструвати учасників можна лише на заплановану (Planned) подорож."}), 400
                    new_id = row["expedition_participant_id"]

                elif entity == "artifacts":
                    cur.execute(
                        """INSERT INTO artifacts (name, rarity, value, discovered_expedition_id)
                           SELECT %s, %s, %s, expedition_id FROM expeditions
                           WHERE expedition_id = %s AND status = 'Completed'
                           RETURNING artifact_id""",
                        (data["name"].strip(), data["rarity"], money(data["value"]), positive_int(data["discovered_expedition_id"]))
                    )
                    row = cur.fetchone()
                    if not row:
                        return jsonify({"error": "Артефакт можна прив’язати лише до завершеної (Completed) подорожі."}), 400
                    new_id = row["artifact_id"]

                elif entity == "artifact_awards":
                    target = data.get("award_target", "team")
                    if target not in ("guild", "team"):
                        return jsonify(error="Невідомий тип власника артефакту."), 400
                    if target == "guild":
                        cur.execute(
                            """INSERT INTO artifact_awards (artifact_id, guild_id, expedition_id, awarded_date)
                               SELECT a.artifact_id, e.organizer_guild_id, e.expedition_id, %s
                               FROM artifacts a
                               JOIN expeditions e ON a.discovered_expedition_id = e.expedition_id
                               WHERE a.artifact_id = %s
                               RETURNING award_id""",
                            (data["awarded_date"], positive_int(data["artifact_id"]))
                        )
                    else:
                        cur.execute(
                            """INSERT INTO artifact_awards (artifact_id, team_id, tournament_id, awarded_date)
                               VALUES (%s, %s, %s, %s) RETURNING award_id""",
                            (positive_int(data["artifact_id"]), positive_int(data["team_id"]), positive_int(data["tournament_id"]), data["awarded_date"])
                        )
                    row = cur.fetchone()
                    if not row:
                        return jsonify(error="Артефакт не знайдено."), 404
                    new_id = row["award_id"]

                elif entity == "training":
                    cur.execute(
                        """INSERT INTO training_sessions (guild_id, topic, session_date, status)
                           VALUES (%s, %s, %s, 'Planned') RETURNING session_id""",
                        (positive_int(data["guild_id"]), data["topic"].strip(), data["session_date"])
                    )
                    new_id = cur.fetchone()["session_id"]

                elif entity == "reviews":
                    cur.execute(
                        """INSERT INTO training_reviews (session_id, member_id, rating, comment)
                           SELECT %s, %s, %s, %s FROM training_sessions
                           WHERE session_id = %s AND status = 'Completed'
                           RETURNING review_id""",
                        (positive_int(data["session_id"]), positive_int(data["member_id"]), positive_int(data["rating"]), data.get("comment", "").strip(), positive_int(data["session_id"]))
                    )
                    row = cur.fetchone()
                    if not row:
                        return jsonify({"error": "Залишати відгуки можна лише на завершені (Completed) тренування."}), 400
                    new_id = row["review_id"]

                else:
                    return jsonify({"error": f"Невідома сутність: {entity}"}), 400

            conn.commit()
        return jsonify({"ok": True, "id": new_id}), 201

    except errors.UniqueViolation:
        return jsonify({"error": "Порушення унікальності (UNIQUE): такий запис уже існує."}), 409
    except errors.CheckViolation:
        return jsonify({"error": "Порушення обмеження (CHECK): перевірте коректність даних."}), 400
    except errors.ForeignKeyViolation:
        return jsonify({"error": "Порушення зовнішнього ключа (FK): пов’язаний запис не знайдено."}), 400
    except Exception as e:
        return db_error(e)


# ==============================================================================
# 3. ВИДАЛЕННЯ УЧАСНИКА З КОМАНДИ ТА ЗАВЕРШЕННЯ ТУРНІРУ
# ==============================================================================
@app.route("/api/team_members/<int:tm_id>", methods=["DELETE"])
def api_delete_team_member(tm_id):
    try:
        with get_conn() as conn:
            with conn.cursor() as cur:
                cur.execute("DELETE FROM team_members WHERE team_member_id = %s", (tm_id,))
                if not cur.rowcount:
                    return jsonify(error="Запис не знайдено."), 404
            conn.commit()
        return jsonify({"ok": True})
    except Exception as e:
        return db_error(e)


@app.route("/api/tournaments/<int:tournament_id>/confirm", methods=["POST"])
def api_confirm_tournament(tournament_id):
    entries = json_object().get("entries", [])
    try:
        if not isinstance(entries, list) or not entries or any(not isinstance(e, dict) for e in entries):
            return jsonify(error="Потрібні результати всіх команд."), 400
        placements = {positive_int(e["tournament_team_id"]): positive_int(e["placement"]) for e in entries}
        if len(placements) != len(entries):
            return jsonify(error="Команди не повинні повторюватися."), 400
        with get_conn() as conn:
            with conn.cursor() as cur:
                cur.execute("SELECT status FROM tournaments WHERE tournament_id = %s FOR UPDATE", (tournament_id,))
                row = cur.fetchone()
                if row is None:
                    return jsonify(error="Турнір не знайдено."), 404
                if row[0] != "Planned":
                    return jsonify(error="Турнір уже завершений або скасований."), 409
                cur.execute("SELECT tournament_team_id FROM tournament_teams WHERE tournament_id = %s FOR UPDATE", (tournament_id,))
                expected = {r[0] for r in cur.fetchall()}
                if set(placements) != expected:
                    return jsonify(error="Вкажіть результати всіх зареєстрованих команд."), 400
                for entry_id, placement in placements.items():
                    cur.execute("UPDATE tournament_teams SET placement = %s WHERE tournament_team_id = %s AND tournament_id = %s", (placement, entry_id, tournament_id))
                cur.execute("UPDATE tournaments SET status = 'Completed' WHERE tournament_id = %s", (tournament_id,))
        return jsonify(ok=True)
    except Exception as e:
        return db_error(e)


# Завершення та скасування запланованих подій (з operations.sql).
@app.route("/api/events/<kind>/<int:event_id>/status", methods=["POST"])
def change_event_status(kind, event_id):
    data = json_object()
    status = data.get("status")
    queries = {
        "expeditions": ("UPDATE expeditions SET status=%s WHERE expedition_id=%s AND status='Planned' RETURNING expedition_id", "UPDATE expeditions SET status=%s, end_date=%s WHERE expedition_id=%s AND status='Planned' RETURNING expedition_id"),
        "training": ("UPDATE training_sessions SET status=%s WHERE session_id=%s AND status='Planned' RETURNING session_id", None),
        "tournaments": ("UPDATE tournaments SET status=%s WHERE tournament_id=%s AND status='Planned' RETURNING tournament_id", None),
    }
    if kind not in queries or status not in ("Completed", "Cancelled") or (kind == "tournaments" and status == "Completed"):
        return jsonify(error="Недопустима зміна статусу."), 400
    try:
        sql, complete_sql = queries[kind]
        params = (status, event_id)
        if kind == "expeditions" and status == "Completed":
            end_date = date.fromisoformat(data["end_date"])
            sql, params = complete_sql, (status, end_date, event_id)
        with get_conn() as conn:
            with conn.cursor() as cur:
                cur.execute(sql, params)
                if not cur.fetchone():
                    return jsonify(error="Заплановану подію не знайдено."), 409
        return jsonify(ok=True)
    except Exception as e:
        return db_error(e)


# ==============================================================================
# 4. ВИКОНАННЯ ВСІХ 20 SQL-ЗАПИТІВ НАПРЯМУ В POSTGRESQL (GET /api/queries/<id>)
# ==============================================================================
SQL_QUERIES = {
    1: """SELECT g.guild_id, g.name AS guild_name, COUNT(m.member_id) AS member_count
          FROM guilds AS g LEFT JOIN members AS m ON g.guild_id = m.guild_id
          GROUP BY g.guild_id, g.name ORDER BY g.guild_id;""",
    2: """SELECT g.guild_id, g.name AS guild_name, COUNT(aa.artifact_id) AS artifact_count
          FROM guilds AS g JOIN artifact_awards AS aa ON g.guild_id = aa.guild_id
          GROUP BY g.guild_id, g.name HAVING COUNT(aa.artifact_id) > 3
          ORDER BY artifact_count DESC, g.guild_id;""",
    3: """SELECT m.member_id, m.full_name, COUNT(tm.team_id) AS team_count
          FROM members AS m JOIN team_members AS tm ON m.member_id = tm.member_id
          GROUP BY m.member_id, m.full_name HAVING COUNT(tm.team_id) >= 2
          ORDER BY team_count DESC, m.member_id;""",
    4: """SELECT tr.tournament_id, tr.name AS tournament_name, tr.held_date
          FROM tournaments AS tr
          WHERE tr.status = 'Completed' AND tr.tournament_id IN (
              SELECT tt.tournament_id FROM tournament_teams AS tt
              JOIN teams AS t ON tt.team_id = t.team_id
              GROUP BY tt.tournament_id, t.guild_id HAVING COUNT(tt.team_id) >= 3
          ) ORDER BY tr.tournament_id;""",
    5: """SELECT t.team_id, t.name AS team_name, COUNT(aa.artifact_id) AS artifact_count
          FROM teams AS t JOIN artifact_awards AS aa ON t.team_id = aa.team_id
          JOIN tournaments AS tr ON aa.tournament_id = tr.tournament_id
          WHERE tr.status = 'Completed'
          GROUP BY t.team_id, t.name ORDER BY artifact_count DESC, t.team_id;""",
    6: """SELECT DISTINCT m.member_id, m.full_name, r.rating
          FROM members AS m JOIN training_reviews AS r ON m.member_id = r.member_id
          JOIN training_sessions AS ts ON r.session_id = ts.session_id
          WHERE ts.status = 'Completed' AND r.rating = (
              SELECT MAX(r2.rating) FROM training_reviews AS r2
              JOIN training_sessions AS ts2 ON r2.session_id = ts2.session_id
              WHERE ts2.status = 'Completed'
          ) ORDER BY m.member_id;""",
    7: """SELECT e.expedition_id, e.title, g.name AS guild_name, e.start_date, e.end_date
          FROM expeditions AS e JOIN guilds AS g ON e.organizer_guild_id = g.guild_id
          WHERE e.status = 'Completed' AND EXTRACT(YEAR FROM e.start_date) = %s
          ORDER BY e.start_date, e.expedition_id;""",
    8: """SELECT g.guild_id, g.name AS guild_name,
                 ROUND(AVG(p.participant_count), 2) AS avg_participant_count
          FROM guilds AS g
          LEFT JOIN (
              SELECT e.expedition_id, e.organizer_guild_id, COUNT(ep.member_id) AS participant_count
              FROM expeditions AS e LEFT JOIN expedition_participants AS ep ON e.expedition_id = ep.expedition_id
              WHERE e.status = 'Completed' GROUP BY e.expedition_id, e.organizer_guild_id
          ) AS p ON g.guild_id = p.organizer_guild_id
          GROUP BY g.guild_id, g.name ORDER BY g.guild_id;""",
    9: """SELECT t.team_id, t.name AS team_name, COUNT(aa.artifact_id) AS artifact_count
          FROM teams AS t JOIN artifact_awards AS aa ON t.team_id = aa.team_id
          GROUP BY t.team_id, t.name
          HAVING COUNT(aa.artifact_id) >= ALL (
              SELECT COUNT(artifact_id) FROM artifact_awards WHERE team_id IS NOT NULL GROUP BY team_id
          ) ORDER BY t.team_id;""",
    10: """SELECT tr.tournament_id, tr.name AS tournament_name, tr.held_date, tr.status,
                  COUNT(DISTINCT t.guild_id) AS guild_count
           FROM tournaments AS tr JOIN tournament_teams AS tt ON tr.tournament_id = tt.tournament_id
           JOIN teams AS t ON tt.team_id = t.team_id
           WHERE tr.status IN ('Completed', 'Planned')
           GROUP BY tr.tournament_id, tr.name, tr.held_date, tr.status
           HAVING COUNT(DISTINCT t.guild_id) >= 2 ORDER BY tr.tournament_id;""",
    11: """SELECT m.member_id, m.full_name, COUNT(ep.expedition_id) AS expedition_count
           FROM members AS m JOIN expedition_participants AS ep ON m.member_id = ep.member_id
           JOIN expeditions AS e ON ep.expedition_id = e.expedition_id
           WHERE e.status = 'Completed'
           GROUP BY m.member_id, m.full_name
           HAVING COUNT(ep.expedition_id) >= ALL (
               SELECT COUNT(ep2.expedition_id) FROM expedition_participants AS ep2
               JOIN expeditions AS e2 ON ep2.expedition_id = e2.expedition_id
               WHERE e2.status = 'Completed' GROUP BY ep2.member_id
           ) ORDER BY m.member_id;""",
    12: """SELECT g.guild_id, g.name AS guild_name
           FROM guilds AS g
           JOIN (
               SELECT ts.guild_id, EXTRACT(MONTH FROM ts.session_date) AS training_month
               FROM training_sessions AS ts
               WHERE ts.status = 'Completed' AND EXTRACT(YEAR FROM ts.session_date) = %s
               GROUP BY ts.guild_id, EXTRACT(MONTH FROM ts.session_date)
               HAVING COUNT(*) > 3
           ) AS mt ON g.guild_id = mt.guild_id
           GROUP BY g.guild_id, g.name HAVING COUNT(*) = 12 ORDER BY g.guild_id;""",
    13: """SELECT g.guild_id, g.name AS guild_name, ROUND(AVG(r.avg_rating), 2) AS avg_training_rating
           FROM guilds AS g
           LEFT JOIN (
               SELECT ts.session_id, ts.guild_id, AVG(tr.rating) AS avg_rating
               FROM training_sessions AS ts JOIN training_reviews AS tr ON ts.session_id = tr.session_id
               WHERE ts.status = 'Completed' GROUP BY ts.session_id, ts.guild_id
           ) AS r ON g.guild_id = r.guild_id
           GROUP BY g.guild_id, g.name ORDER BY g.guild_id;""",
    14: """SELECT e.expedition_id, e.title, e.start_date, e.end_date,
                  COUNT(DISTINCT m.guild_id) AS guild_count
           FROM expeditions AS e JOIN expedition_participants AS ep ON e.expedition_id = ep.expedition_id
           JOIN members AS m ON ep.member_id = m.member_id
           WHERE e.status = 'Completed'
           GROUP BY e.expedition_id, e.title, e.start_date, e.end_date
           HAVING COUNT(DISTINCT m.guild_id) >= 2 ORDER BY e.expedition_id;""",
    15: """SELECT t.team_id, t.name AS team_name, COALESCE(SUM(a.value), 0) AS total_artifact_value
           FROM teams AS t LEFT JOIN artifact_awards AS aa ON t.team_id = aa.team_id
           LEFT JOIN artifacts AS a ON aa.artifact_id = a.artifact_id
           GROUP BY t.team_id, t.name ORDER BY total_artifact_value DESC, t.team_id;""",
    16: """WITH guild_results AS (
               SELECT g.guild_id, g.name AS guild_name,
                      COUNT(tr.tournament_id) AS participation_count,
                      SUM(CASE WHEN tr.status='Completed' AND tt.placement=1 THEN 5
                               WHEN tr.status='Completed' AND tt.placement=2 THEN 3
                               WHEN tr.status='Completed' AND tt.placement=3 THEN 1 ELSE 0 END) AS total_points
               FROM guilds AS g LEFT JOIN teams AS t ON g.guild_id = t.guild_id
               LEFT JOIN tournament_teams AS tt ON t.team_id = tt.team_id
               LEFT JOIN tournaments AS tr ON tt.tournament_id = tr.tournament_id AND tr.status = 'Completed'
               GROUP BY g.guild_id, g.name
           )
           SELECT guild_id, guild_name, participation_count, total_points,
                  5 * participation_count AS max_possible_points,
                  COALESCE(ROUND(total_points * 100.0 / NULLIF(5 * participation_count, 0), 2), 0) AS guild_rating
           FROM guild_results ORDER BY guild_rating DESC, guild_id;""",
    17: """SELECT a.artifact_id, a.name AS artifact_name, a.rarity, a.value,
                  de.title AS discovered_in,
                  CASE WHEN aa.guild_id IS NOT NULL THEN 'Гільдія'
                       WHEN aa.team_id IS NOT NULL THEN 'Команда'
                       ELSE 'Без власника' END AS owner_type,
                  COALESCE(g.name, t.name, '-') AS owner_name,
                  COALESCE(tr.name, e.title, '-') AS award_event, aa.awarded_date
           FROM artifacts AS a
           LEFT JOIN expeditions AS de ON a.discovered_expedition_id = de.expedition_id
           LEFT JOIN artifact_awards AS aa ON a.artifact_id = aa.artifact_id
           LEFT JOIN guilds AS g ON aa.guild_id = g.guild_id
           LEFT JOIN teams AS t ON aa.team_id = t.team_id
           LEFT JOIN tournaments AS tr ON aa.tournament_id = tr.tournament_id
           LEFT JOIN expeditions AS e ON aa.expedition_id = e.expedition_id
           ORDER BY owner_type, owner_name, a.artifact_id;""",
    18: """SELECT 'Турнір' AS event_type, tr.name AS event_name, tr.held_date AS event_date, g.name AS organizer_guild
           FROM tournaments AS tr JOIN guilds AS g ON tr.organizer_guild_id = g.guild_id WHERE tr.status = 'Planned'
           UNION ALL
           SELECT 'Подорож', e.title, e.start_date, g.name
           FROM expeditions AS e JOIN guilds AS g ON e.organizer_guild_id = g.guild_id WHERE e.status = 'Planned'
           UNION ALL
           SELECT 'Тренування', ts.topic, ts.session_date, g.name
           FROM training_sessions AS ts JOIN guilds AS g ON ts.guild_id = g.guild_id WHERE ts.status = 'Planned'
           ORDER BY event_date, event_type, event_name;""",
    19: """SELECT m.member_id, m.full_name, g.name AS member_guild,
                  CASE WHEN tm.is_captain THEN 'Капітан' ELSE 'Учасник' END AS team_role, tm.joined_at
           FROM team_members AS tm JOIN members AS m ON tm.member_id = m.member_id
           JOIN guilds AS g ON m.guild_id = g.guild_id
           WHERE tm.team_id = %s ORDER BY tm.is_captain DESC, m.full_name;""",
    20: """SELECT t.team_id, t.name AS team_name, g.name AS guild_name, tt.placement,
                  COUNT(a.artifact_id) AS artifact_count,
                  COALESCE(STRING_AGG(a.name, ', '), '-') AS artifacts
           FROM tournament_teams AS tt JOIN tournaments AS tr ON tt.tournament_id = tr.tournament_id
           JOIN teams AS t ON tt.team_id = t.team_id JOIN guilds AS g ON t.guild_id = g.guild_id
           LEFT JOIN artifact_awards AS aa ON t.team_id = aa.team_id AND tt.tournament_id = aa.tournament_id
           LEFT JOIN artifacts AS a ON aa.artifact_id = a.artifact_id
           WHERE tt.tournament_id = %s AND tr.status = 'Completed'
           GROUP BY t.team_id, t.name, g.name, tt.placement ORDER BY tt.placement, t.team_id;""",
}


@app.route("/api/queries/<int:query_id>", methods=["GET"])
def api_run_query(query_id):
    sql = SQL_QUERIES.get(query_id)
    if not sql:
        return jsonify({"error": f"Запит №{query_id} не знайдено."}), 404

    params = ()
    param_spec = {7: ("year", 2026), 12: ("year", 2025), 19: ("team_id", 1), 20: ("tournament_id", 1)}
    if query_id in param_spec:
        name, default = param_spec[query_id]
        try:
            value = positive_int(request.args.get(name, default))
            if name == "year" and value > 9999:
                raise ValueError()
            params = (value,)
        except ValueError:
            return jsonify(error=f"Некоректний параметр: {name}"), 400

    try:
        with get_conn() as conn:
            with conn.cursor(cursor_factory=RealDictCursor) as cur:
                rows = fetch_all(cur, sql, params)
        return jsonify({"query_id": query_id, "rows": rows})
    except Exception as e:
        return db_error(e)


if __name__ == "__main__":
    print(f"Сервер запущено: http://{os.getenv('HOST', '127.0.0.1')}:{os.getenv('PORT', '5000')}")
    app.run(host=os.getenv("HOST", "127.0.0.1"), port=int(os.getenv("PORT", "5000")), debug=False)