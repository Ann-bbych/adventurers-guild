--
-- PostgreSQL database dump
--

\restrict ZI4dbfZcKbk4PHCN5rAVdrGUgWmsykNkPplTolIZN24XD6aoChN9ycFmxUkcXnu

-- Dumped from database version 18.6
-- Dumped by pg_dump version 18.6

-- Started on 2026-11-29 17:59:49

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET transaction_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

--
-- TOC entry 263 (class 1255 OID 17188)
-- Name: check_artifact_award(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.check_artifact_award() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
    v_disc_exp_id INT;
    v_disc_exp_status VARCHAR(20);
    v_disc_exp_end DATE;
    v_event_status VARCHAR(20);
    v_event_date DATE;
    v_org_guild_id INT;
BEGIN
    SELECT a.discovered_expedition_id, e.status, e.end_date
    INTO v_disc_exp_id, v_disc_exp_status, v_disc_exp_end
    FROM artifacts a
    JOIN expeditions e ON a.discovered_expedition_id = e.expedition_id
    WHERE a.artifact_id = NEW.artifact_id;

    IF v_disc_exp_status <> 'Completed' THEN
        RAISE EXCEPTION 'Подорож походження артефакту має мати статус Completed';
    END IF;

    IF NEW.awarded_date < v_disc_exp_end THEN
        RAISE EXCEPTION 'Дата присудження (%) не може передувати даті завершення подорожі походження (%)', NEW.awarded_date, v_disc_exp_end;
    END IF;

    IF NEW.guild_id IS NOT NULL THEN
        IF NEW.expedition_id <> v_disc_exp_id THEN
            RAISE EXCEPTION 'Гільдія може отримати артефакт лише за ту подорож, у якій його знайшли';
        END IF;

        SELECT organizer_guild_id, status, end_date
        INTO v_org_guild_id, v_event_status, v_event_date
        FROM expeditions WHERE expedition_id = NEW.expedition_id;

        IF v_org_guild_id <> NEW.guild_id THEN
            RAISE EXCEPTION 'Отримати артефакт може лише гільдія-організатор подорожі';
        END IF;

        IF v_event_status <> 'Completed' THEN
            RAISE EXCEPTION 'Подорож присудження має мати статус Completed';
        END IF;

        IF NEW.awarded_date < v_event_date THEN
            RAISE EXCEPTION 'Дата присудження не може передувати даті завершення подорожі';
        END IF;

    ELSIF NEW.team_id IS NOT NULL THEN
        IF NOT EXISTS (
            SELECT 1 FROM tournament_teams 
            WHERE tournament_id = NEW.tournament_id AND team_id = NEW.team_id
        ) THEN
            RAISE EXCEPTION 'Команда не брала участі у вказаному турнірі';
        END IF;

        SELECT status, held_date
        INTO v_event_status, v_event_date
        FROM tournaments WHERE tournament_id = NEW.tournament_id;

        IF v_event_status <> 'Completed' THEN
            RAISE EXCEPTION 'Турнір присудження має мати статус Completed';
        END IF;

        IF NEW.awarded_date < v_event_date THEN
            RAISE EXCEPTION 'Дата присудження (%) не може передувати даті проведення турніру (%)', NEW.awarded_date, v_event_date;
        END IF;
    END IF;

    RETURN NEW;
END;
$$;


ALTER FUNCTION public.check_artifact_award() OWNER TO postgres;

--
-- TOC entry 262 (class 1255 OID 17186)
-- Name: check_artifact_discovery(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.check_artifact_discovery() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
    v_exp_status VARCHAR(20);
    v_exp_end DATE;
    v_award RECORD;
BEGIN
    SELECT status, end_date INTO v_exp_status, v_exp_end
    FROM expeditions WHERE expedition_id = NEW.discovered_expedition_id;

    IF v_exp_status <> 'Completed' THEN
        RAISE EXCEPTION 'Артефакт може бути пов’язаний лише із завершеною (Completed) подорожжю';
    END IF;

    IF TG_OP = 'UPDATE' THEN
        SELECT * INTO v_award FROM artifact_awards WHERE artifact_id = NEW.artifact_id;
        IF FOUND THEN
            IF v_award.expedition_id IS NOT NULL AND NEW.discovered_expedition_id <> v_award.expedition_id THEN
                RAISE EXCEPTION 'Не можна змінити подорож походження, оскільки артефакт уже присуджено за іншу подорож';
            END IF;
            IF v_award.awarded_date < v_exp_end THEN
                RAISE EXCEPTION 'Нова дата завершення подорожі походження (%) пізніша за дату присудження артефакту (%)', v_exp_end, v_award.awarded_date;
            END IF;
        END IF;
    END IF;

    RETURN NEW;
END;
$$;


ALTER FUNCTION public.check_artifact_discovery() OWNER TO postgres;

--
-- TOC entry 260 (class 1255 OID 17184)
-- Name: check_guild_leader(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.check_guild_leader() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
    v_member_guild_id INT;
BEGIN
    IF NEW.leader_member_id IS NOT NULL THEN
        SELECT guild_id INTO v_member_guild_id 
        FROM members WHERE member_id = NEW.leader_member_id;

        IF v_member_guild_id IS DISTINCT FROM NEW.guild_id THEN
            RAISE EXCEPTION 'Лідером гільдії може бути лише учасник цієї самої гільдії';
        END IF;
    END IF;
    RETURN NEW;
END;
$$;


ALTER FUNCTION public.check_guild_leader() OWNER TO postgres;

--
-- TOC entry 265 (class 1255 OID 17192)
-- Name: check_tournament_placements_deferred(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.check_tournament_placements_deferred() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
    v_t_id INT;
    v_status VARCHAR(20);
    v_null_placements INT;
    v_not_null_placements INT;
BEGIN
    v_t_id := COALESCE(NEW.tournament_id, OLD.tournament_id);
    
    SELECT status INTO v_status FROM tournaments WHERE tournament_id = v_t_id;
    IF NOT FOUND THEN
        RETURN NULL;
    END IF;

    SELECT 
        COUNT(*) FILTER (WHERE placement IS NULL),
        COUNT(*) FILTER (WHERE placement IS NOT NULL)
    INTO v_null_placements, v_not_null_placements
    FROM tournament_teams WHERE tournament_id = v_t_id;

    IF v_status = 'Completed' AND v_null_placements > 0 THEN
        RAISE EXCEPTION 'У завершеному турнірі (ID=%) усі команди-учасниці повинні мати визначене місце', v_t_id;
    END IF;

    IF v_status IN ('Planned', 'Cancelled') AND v_not_null_placements > 0 THEN
        RAISE EXCEPTION 'У запланованому або скасованому турнірі (ID=%) усі місця повинні мати значення NULL', v_t_id;
    END IF;

    RETURN NULL;
END;
$$;


ALTER FUNCTION public.check_tournament_placements_deferred() OWNER TO postgres;

--
-- TOC entry 246 (class 1255 OID 17207)
-- Name: check_training_review_status(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.check_training_review_status() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
    v_status VARCHAR(20);
BEGIN
    SELECT status INTO v_status FROM training_sessions WHERE session_id = NEW.session_id;
    IF v_status <> 'Completed' THEN
        RAISE EXCEPTION 'Залишати відгуки можна лише на завершені (Completed) тренування';
    END IF;
    RETURN NEW;
END;
$$;


ALTER FUNCTION public.check_training_review_status() OWNER TO postgres;

--
-- TOC entry 243 (class 1255 OID 17181)
-- Name: prevent_guild_change(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.prevent_guild_change() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    IF NEW.guild_id IS DISTINCT FROM OLD.guild_id THEN
        RAISE EXCEPTION 'Зміна гільдійної належності (guild_id) заборонена для збереження історії';
    END IF;
    RETURN NEW;
END;
$$;


ALTER FUNCTION public.prevent_guild_change() OWNER TO postgres;

--
-- TOC entry 264 (class 1255 OID 17190)
-- Name: protect_artifact_award(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.protect_artifact_award() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'Видалення запису про присудження артефакту заборонено';
    END IF;

    IF TG_OP = 'UPDATE' THEN
        IF NEW.artifact_id IS DISTINCT FROM OLD.artifact_id 
           OR NEW.guild_id IS DISTINCT FROM OLD.guild_id 
           OR NEW.team_id IS DISTINCT FROM OLD.team_id THEN
            RAISE EXCEPTION 'Зміна артефакту або його власника після присудження заборонена';
        END IF;
    END IF;

    RETURN NEW;
END;
$$;


ALTER FUNCTION public.protect_artifact_award() OWNER TO postgres;

--
-- TOC entry 245 (class 1255 OID 17205)
-- Name: protect_completed_expedition_participants(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.protect_completed_expedition_participants() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
    v_old_status VARCHAR(20);
    v_new_status VARCHAR(20);
BEGIN
    IF TG_OP IN ('UPDATE', 'DELETE') THEN
        SELECT status INTO v_old_status FROM expeditions WHERE expedition_id = OLD.expedition_id;
        IF v_old_status = 'Completed' THEN
            RAISE EXCEPTION 'Заборонено змінювати або видаляти учасників завершеної подорожі';
        END IF;
    END IF;

    IF TG_OP IN ('INSERT', 'UPDATE') THEN
        SELECT status INTO v_new_status FROM expeditions WHERE expedition_id = NEW.expedition_id;
        IF v_new_status = 'Completed' THEN
            RAISE EXCEPTION 'Заборонено додавати або переносити учасників до вже завершеної подорожі';
        END IF;
    END IF;

    RETURN COALESCE(NEW, OLD);
END;
$$;


ALTER FUNCTION public.protect_completed_expedition_participants() OWNER TO postgres;

--
-- TOC entry 244 (class 1255 OID 17203)
-- Name: protect_completed_tournament_teams(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.protect_completed_tournament_teams() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
DECLARE
    v_old_status VARCHAR(20);
    v_new_status VARCHAR(20);
BEGIN
    IF TG_OP IN ('UPDATE', 'DELETE') THEN
        SELECT status INTO v_old_status FROM tournaments WHERE tournament_id = OLD.tournament_id;
        IF v_old_status = 'Completed' THEN
            RAISE EXCEPTION 'Заборонено змінювати або видаляти результати завершеного турніру';
        END IF;
    END IF;

    IF TG_OP IN ('INSERT', 'UPDATE') THEN
        SELECT status INTO v_new_status FROM tournaments WHERE tournament_id = NEW.tournament_id;
        IF v_new_status = 'Completed' THEN
            RAISE EXCEPTION 'Заборонено додавати або переносити команди до вже завершеного турніру';
        END IF;
    END IF;

    RETURN COALESCE(NEW, OLD);
END;
$$;


ALTER FUNCTION public.protect_completed_tournament_teams() OWNER TO postgres;

--
-- TOC entry 267 (class 1255 OID 17199)
-- Name: protect_expeditions(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.protect_expeditions() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        IF OLD.status = 'Completed' THEN
            RAISE EXCEPTION 'Видалення завершеної подорожі заборонено';
        END IF;
        RETURN OLD;
    END IF;

    IF TG_OP = 'UPDATE' THEN
        IF OLD.status = 'Completed' AND NEW.status <> 'Completed' THEN
            RAISE EXCEPTION 'Заборонено змінювати статус завершеної подорожі';
        END IF;
        IF NEW.organizer_guild_id IS DISTINCT FROM OLD.organizer_guild_id THEN
            IF EXISTS (SELECT 1 FROM artifact_awards WHERE expedition_id = NEW.expedition_id) THEN
                RAISE EXCEPTION 'Заборонено змінювати організатора подорожі, за яку вже присуджено артефакт';
            END IF;
        END IF;
        IF NEW.end_date IS DISTINCT FROM OLD.end_date AND NEW.end_date IS NOT NULL THEN
            IF EXISTS (
                SELECT 1 FROM artifact_awards aa
                JOIN artifacts a ON aa.artifact_id = a.artifact_id
                WHERE (aa.expedition_id = NEW.expedition_id OR a.discovered_expedition_id = NEW.expedition_id)
                  AND aa.awarded_date < NEW.end_date
            ) THEN
                RAISE EXCEPTION 'Нова дата завершення подорожі пізніша за дату присудження пов’язаного артефакту';
            END IF;
        END IF;
    END IF;
    RETURN NEW;
END;
$$;


ALTER FUNCTION public.protect_expeditions() OWNER TO postgres;

--
-- TOC entry 247 (class 1255 OID 17209)
-- Name: protect_member_history_on_delete(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.protect_member_history_on_delete() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM expedition_participants ep
        JOIN expeditions e ON ep.expedition_id = e.expedition_id
        WHERE ep.member_id = OLD.member_id AND e.status = 'Completed'
    ) THEN
        RAISE EXCEPTION 'Заборонено видаляти члена гільдії, який брав участь у завершених подорожах';
    END IF;

    IF EXISTS (
        SELECT 1 FROM training_reviews WHERE member_id = OLD.member_id
    ) THEN
        RAISE EXCEPTION 'Заборонено видаляти члена гільдії, який залишав відгуки про тренування';
    END IF;

    RETURN OLD;
END;
$$;


ALTER FUNCTION public.protect_member_history_on_delete() OWNER TO postgres;

--
-- TOC entry 248 (class 1255 OID 17211)
-- Name: protect_team_history_on_delete(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.protect_team_history_on_delete() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM tournament_teams tt
        JOIN tournaments t ON tt.tournament_id = t.tournament_id
        WHERE tt.team_id = OLD.team_id AND t.status = 'Completed'
    ) THEN
        RAISE EXCEPTION 'Заборонено видаляти команду, яка брала участь у завершених турнірах';
    END IF;

    RETURN OLD;
END;
$$;


ALTER FUNCTION public.protect_team_history_on_delete() OWNER TO postgres;

--
-- TOC entry 266 (class 1255 OID 17197)
-- Name: protect_tournaments(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.protect_tournaments() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        IF OLD.status = 'Completed' THEN
            RAISE EXCEPTION 'Видалення завершеного турніру заборонено';
        END IF;
        RETURN OLD;
    END IF;

    IF TG_OP = 'UPDATE' THEN
        IF OLD.status = 'Completed' AND NEW.status <> 'Completed' THEN
            RAISE EXCEPTION 'Заборонено змінювати статус завершеного турніру';
        END IF;
        IF NEW.held_date IS DISTINCT FROM OLD.held_date THEN
            IF EXISTS (SELECT 1 FROM artifact_awards WHERE tournament_id = NEW.tournament_id AND awarded_date < NEW.held_date) THEN
                RAISE EXCEPTION 'Нова дата турніру пізніша за дату вже виданого на ньому артефакту';
            END IF;
        END IF;
    END IF;
    RETURN NEW;
END;
$$;


ALTER FUNCTION public.protect_tournaments() OWNER TO postgres;

--
-- TOC entry 261 (class 1255 OID 17201)
-- Name: protect_training_sessions(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.protect_training_sessions() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        IF OLD.status = 'Completed' THEN
            RAISE EXCEPTION 'Видалення завершеного тренування заборонено';
        END IF;
        RETURN OLD;
    END IF;

    IF TG_OP = 'UPDATE' THEN
        IF OLD.status = 'Completed' AND NEW.status <> 'Completed' THEN
            RAISE EXCEPTION 'Заборонено змінювати статус завершеного тренування';
        END IF;
    END IF;
    RETURN NEW;
END;
$$;


ALTER FUNCTION public.protect_training_sessions() OWNER TO postgres;

SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- TOC entry 242 (class 1259 OID 17083)
-- Name: artifact_awards; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.artifact_awards (
    award_id integer NOT NULL,
    artifact_id integer NOT NULL,
    guild_id integer,
    team_id integer,
    tournament_id integer,
    expedition_id integer,
    awarded_date date NOT NULL,
    CONSTRAINT chk_award_owner_event CHECK ((((guild_id IS NOT NULL) AND (expedition_id IS NOT NULL) AND (team_id IS NULL) AND (tournament_id IS NULL)) OR ((team_id IS NOT NULL) AND (tournament_id IS NOT NULL) AND (guild_id IS NULL) AND (expedition_id IS NULL))))
);


ALTER TABLE public.artifact_awards OWNER TO postgres;

--
-- TOC entry 241 (class 1259 OID 17082)
-- Name: artifact_awards_award_id_seq; Type: SEQUENCE; Schema: public; Owner: postgres
--

CREATE SEQUENCE public.artifact_awards_award_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE public.artifact_awards_award_id_seq OWNER TO postgres;

--
-- TOC entry 5157 (class 0 OID 0)
-- Dependencies: 241
-- Name: artifact_awards_award_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: postgres
--

ALTER SEQUENCE public.artifact_awards_award_id_seq OWNED BY public.artifact_awards.award_id;


--
-- TOC entry 234 (class 1259 OID 16993)
-- Name: artifacts; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.artifacts (
    artifact_id integer NOT NULL,
    name character varying(120) NOT NULL,
    rarity character varying(40) NOT NULL,
    value numeric(10,2) NOT NULL,
    discovered_expedition_id integer NOT NULL,
    CONSTRAINT artifacts_value_check CHECK ((value >= (0)::numeric))
);


ALTER TABLE public.artifacts OWNER TO postgres;

--
-- TOC entry 233 (class 1259 OID 16992)
-- Name: artifacts_artifact_id_seq; Type: SEQUENCE; Schema: public; Owner: postgres
--

CREATE SEQUENCE public.artifacts_artifact_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE public.artifacts_artifact_id_seq OWNER TO postgres;

--
-- TOC entry 5158 (class 0 OID 0)
-- Dependencies: 233
-- Name: artifacts_artifact_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: postgres
--

ALTER SEQUENCE public.artifacts_artifact_id_seq OWNED BY public.artifacts.artifact_id;


--
-- TOC entry 238 (class 1259 OID 17035)
-- Name: expedition_participants; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.expedition_participants (
    expedition_participant_id integer NOT NULL,
    expedition_id integer NOT NULL,
    member_id integer NOT NULL
);


ALTER TABLE public.expedition_participants OWNER TO postgres;

--
-- TOC entry 237 (class 1259 OID 17034)
-- Name: expedition_participants_expedition_participant_id_seq; Type: SEQUENCE; Schema: public; Owner: postgres
--

CREATE SEQUENCE public.expedition_participants_expedition_participant_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE public.expedition_participants_expedition_participant_id_seq OWNER TO postgres;

--
-- TOC entry 5159 (class 0 OID 0)
-- Dependencies: 237
-- Name: expedition_participants_expedition_participant_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: postgres
--

ALTER SEQUENCE public.expedition_participants_expedition_participant_id_seq OWNED BY public.expedition_participants.expedition_participant_id;


--
-- TOC entry 228 (class 1259 OID 16931)
-- Name: expeditions; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.expeditions (
    expedition_id integer NOT NULL,
    organizer_guild_id integer CONSTRAINT expeditions_organiser_guild_id_not_null NOT NULL,
    title character varying(150) NOT NULL,
    start_date date NOT NULL,
    end_date date,
    status character varying(20) NOT NULL,
    CONSTRAINT chk_completed_expedition_end_date CHECK ((((status)::text <> 'Completed'::text) OR (end_date IS NOT NULL))),
    CONSTRAINT expeditions_check CHECK (((end_date IS NULL) OR (end_date >= start_date))),
    CONSTRAINT expeditions_status_check CHECK (((status)::text = ANY ((ARRAY['Planned'::character varying, 'Completed'::character varying, 'Cancelled'::character varying])::text[])))
);


ALTER TABLE public.expeditions OWNER TO postgres;

--
-- TOC entry 227 (class 1259 OID 16930)
-- Name: expeditions_expedition_id_seq; Type: SEQUENCE; Schema: public; Owner: postgres
--

CREATE SEQUENCE public.expeditions_expedition_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE public.expeditions_expedition_id_seq OWNER TO postgres;

--
-- TOC entry 5160 (class 0 OID 0)
-- Dependencies: 227
-- Name: expeditions_expedition_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: postgres
--

ALTER SEQUENCE public.expeditions_expedition_id_seq OWNED BY public.expeditions.expedition_id;


--
-- TOC entry 220 (class 1259 OID 16844)
-- Name: guilds; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.guilds (
    guild_id integer NOT NULL,
    name character varying(100) NOT NULL,
    founded_date date NOT NULL,
    leader_member_id integer
);


ALTER TABLE public.guilds OWNER TO postgres;

--
-- TOC entry 219 (class 1259 OID 16843)
-- Name: guilds_guild_id_seq; Type: SEQUENCE; Schema: public; Owner: postgres
--

CREATE SEQUENCE public.guilds_guild_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE public.guilds_guild_id_seq OWNER TO postgres;

--
-- TOC entry 5161 (class 0 OID 0)
-- Dependencies: 219
-- Name: guilds_guild_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: postgres
--

ALTER SEQUENCE public.guilds_guild_id_seq OWNED BY public.guilds.guild_id;


--
-- TOC entry 222 (class 1259 OID 16856)
-- Name: members; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.members (
    member_id integer NOT NULL,
    guild_id integer NOT NULL,
    full_name character varying(120) NOT NULL,
    joined_date date NOT NULL
);


ALTER TABLE public.members OWNER TO postgres;

--
-- TOC entry 221 (class 1259 OID 16855)
-- Name: members_member_id_seq; Type: SEQUENCE; Schema: public; Owner: postgres
--

CREATE SEQUENCE public.members_member_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE public.members_member_id_seq OWNER TO postgres;

--
-- TOC entry 5162 (class 0 OID 0)
-- Dependencies: 221
-- Name: members_member_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: postgres
--

ALTER SEQUENCE public.members_member_id_seq OWNED BY public.members.member_id;


--
-- TOC entry 232 (class 1259 OID 16968)
-- Name: team_members; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.team_members (
    team_member_id integer NOT NULL,
    team_id integer NOT NULL,
    member_id integer NOT NULL,
    is_captain boolean DEFAULT false NOT NULL,
    joined_at date NOT NULL
);


ALTER TABLE public.team_members OWNER TO postgres;

--
-- TOC entry 231 (class 1259 OID 16967)
-- Name: team_members_team_member_id_seq; Type: SEQUENCE; Schema: public; Owner: postgres
--

CREATE SEQUENCE public.team_members_team_member_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE public.team_members_team_member_id_seq OWNER TO postgres;

--
-- TOC entry 5163 (class 0 OID 0)
-- Dependencies: 231
-- Name: team_members_team_member_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: postgres
--

ALTER SEQUENCE public.team_members_team_member_id_seq OWNED BY public.team_members.team_member_id;


--
-- TOC entry 224 (class 1259 OID 16877)
-- Name: teams; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.teams (
    team_id integer NOT NULL,
    guild_id integer NOT NULL,
    name character varying(100) NOT NULL,
    created_date date CONSTRAINT teams_create_date_not_null NOT NULL
);


ALTER TABLE public.teams OWNER TO postgres;

--
-- TOC entry 223 (class 1259 OID 16876)
-- Name: teams_team_id_seq; Type: SEQUENCE; Schema: public; Owner: postgres
--

CREATE SEQUENCE public.teams_team_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE public.teams_team_id_seq OWNER TO postgres;

--
-- TOC entry 5164 (class 0 OID 0)
-- Dependencies: 223
-- Name: teams_team_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: postgres
--

ALTER SEQUENCE public.teams_team_id_seq OWNED BY public.teams.team_id;


--
-- TOC entry 236 (class 1259 OID 17012)
-- Name: tournament_teams; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.tournament_teams (
    tournament_team_id integer NOT NULL,
    tournament_id integer NOT NULL,
    team_id integer NOT NULL,
    placement integer,
    CONSTRAINT tournament_teams_placement_check CHECK ((placement > 0))
);


ALTER TABLE public.tournament_teams OWNER TO postgres;

--
-- TOC entry 235 (class 1259 OID 17011)
-- Name: tournament_teams_tournament_team_id_seq; Type: SEQUENCE; Schema: public; Owner: postgres
--

CREATE SEQUENCE public.tournament_teams_tournament_team_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE public.tournament_teams_tournament_team_id_seq OWNER TO postgres;

--
-- TOC entry 5165 (class 0 OID 0)
-- Dependencies: 235
-- Name: tournament_teams_tournament_team_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: postgres
--

ALTER SEQUENCE public.tournament_teams_tournament_team_id_seq OWNED BY public.tournament_teams.tournament_team_id;


--
-- TOC entry 226 (class 1259 OID 16893)
-- Name: tournaments; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.tournaments (
    tournament_id integer NOT NULL,
    organizer_guild_id integer NOT NULL,
    name character varying(150) NOT NULL,
    held_date date NOT NULL,
    status character varying(20) NOT NULL,
    CONSTRAINT tournaments_status_check CHECK (((status)::text = ANY ((ARRAY['Planned'::character varying, 'Completed'::character varying, 'Cancelled'::character varying])::text[])))
);


ALTER TABLE public.tournaments OWNER TO postgres;

--
-- TOC entry 225 (class 1259 OID 16892)
-- Name: tournaments_tournament_id_seq; Type: SEQUENCE; Schema: public; Owner: postgres
--

CREATE SEQUENCE public.tournaments_tournament_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE public.tournaments_tournament_id_seq OWNER TO postgres;

--
-- TOC entry 5166 (class 0 OID 0)
-- Dependencies: 225
-- Name: tournaments_tournament_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: postgres
--

ALTER SEQUENCE public.tournaments_tournament_id_seq OWNED BY public.tournaments.tournament_id;


--
-- TOC entry 240 (class 1259 OID 17057)
-- Name: training_reviews; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.training_reviews (
    review_id integer NOT NULL,
    session_id integer NOT NULL,
    member_id integer NOT NULL,
    rating integer NOT NULL,
    comment text,
    CONSTRAINT training_reviews_rating_check CHECK (((rating >= 1) AND (rating <= 5)))
);


ALTER TABLE public.training_reviews OWNER TO postgres;

--
-- TOC entry 239 (class 1259 OID 17056)
-- Name: training_reviews_review_id_seq; Type: SEQUENCE; Schema: public; Owner: postgres
--

CREATE SEQUENCE public.training_reviews_review_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE public.training_reviews_review_id_seq OWNER TO postgres;

--
-- TOC entry 5167 (class 0 OID 0)
-- Dependencies: 239
-- Name: training_reviews_review_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: postgres
--

ALTER SEQUENCE public.training_reviews_review_id_seq OWNED BY public.training_reviews.review_id;


--
-- TOC entry 230 (class 1259 OID 16950)
-- Name: training_sessions; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.training_sessions (
    session_id integer NOT NULL,
    guild_id integer NOT NULL,
    topic character varying(150) NOT NULL,
    session_date date NOT NULL,
    status character varying(20) NOT NULL,
    CONSTRAINT training_sessions_status_check CHECK (((status)::text = ANY ((ARRAY['Planned'::character varying, 'Completed'::character varying, 'Cancelled'::character varying])::text[])))
);


ALTER TABLE public.training_sessions OWNER TO postgres;

--
-- TOC entry 229 (class 1259 OID 16949)
-- Name: training_sessions_session_id_seq; Type: SEQUENCE; Schema: public; Owner: postgres
--

CREATE SEQUENCE public.training_sessions_session_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE public.training_sessions_session_id_seq OWNER TO postgres;

--
-- TOC entry 5168 (class 0 OID 0)
-- Dependencies: 229
-- Name: training_sessions_session_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: postgres
--

ALTER SEQUENCE public.training_sessions_session_id_seq OWNED BY public.training_sessions.session_id;


--
-- TOC entry 4890 (class 2604 OID 17086)
-- Name: artifact_awards award_id; Type: DEFAULT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.artifact_awards ALTER COLUMN award_id SET DEFAULT nextval('public.artifact_awards_award_id_seq'::regclass);


--
-- TOC entry 4886 (class 2604 OID 16996)
-- Name: artifacts artifact_id; Type: DEFAULT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.artifacts ALTER COLUMN artifact_id SET DEFAULT nextval('public.artifacts_artifact_id_seq'::regclass);


--
-- TOC entry 4888 (class 2604 OID 17038)
-- Name: expedition_participants expedition_participant_id; Type: DEFAULT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.expedition_participants ALTER COLUMN expedition_participant_id SET DEFAULT nextval('public.expedition_participants_expedition_participant_id_seq'::regclass);


--
-- TOC entry 4882 (class 2604 OID 16934)
-- Name: expeditions expedition_id; Type: DEFAULT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.expeditions ALTER COLUMN expedition_id SET DEFAULT nextval('public.expeditions_expedition_id_seq'::regclass);


--
-- TOC entry 4878 (class 2604 OID 16847)
-- Name: guilds guild_id; Type: DEFAULT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.guilds ALTER COLUMN guild_id SET DEFAULT nextval('public.guilds_guild_id_seq'::regclass);


--
-- TOC entry 4879 (class 2604 OID 16859)
-- Name: members member_id; Type: DEFAULT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.members ALTER COLUMN member_id SET DEFAULT nextval('public.members_member_id_seq'::regclass);


--
-- TOC entry 4884 (class 2604 OID 16971)
-- Name: team_members team_member_id; Type: DEFAULT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.team_members ALTER COLUMN team_member_id SET DEFAULT nextval('public.team_members_team_member_id_seq'::regclass);


--
-- TOC entry 4880 (class 2604 OID 16880)
-- Name: teams team_id; Type: DEFAULT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.teams ALTER COLUMN team_id SET DEFAULT nextval('public.teams_team_id_seq'::regclass);


--
-- TOC entry 4887 (class 2604 OID 17015)
-- Name: tournament_teams tournament_team_id; Type: DEFAULT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.tournament_teams ALTER COLUMN tournament_team_id SET DEFAULT nextval('public.tournament_teams_tournament_team_id_seq'::regclass);


--
-- TOC entry 4881 (class 2604 OID 16896)
-- Name: tournaments tournament_id; Type: DEFAULT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.tournaments ALTER COLUMN tournament_id SET DEFAULT nextval('public.tournaments_tournament_id_seq'::regclass);


--
-- TOC entry 4889 (class 2604 OID 17060)
-- Name: training_reviews review_id; Type: DEFAULT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.training_reviews ALTER COLUMN review_id SET DEFAULT nextval('public.training_reviews_review_id_seq'::regclass);


--
-- TOC entry 4883 (class 2604 OID 16953)
-- Name: training_sessions session_id; Type: DEFAULT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.training_sessions ALTER COLUMN session_id SET DEFAULT nextval('public.training_sessions_session_id_seq'::regclass);


--
-- TOC entry 5151 (class 0 OID 17083)
-- Dependencies: 242
-- Data for Name: artifact_awards; Type: TABLE DATA; Schema: public; Owner: postgres
--

COPY public.artifact_awards (award_id, artifact_id, guild_id, team_id, tournament_id, expedition_id, awarded_date) FROM stdin;
1	1	1	\N	\N	1	2024-07-19
5	3	2	\N	\N	2	2025-02-16
14	14	\N	9	5	\N	2025-10-19
2	2	1	\N	\N	1	2024-07-19
4	9	9	\N	\N	8	2026-08-26
6	13	2	\N	\N	2	2025-02-16
7	4	3	\N	\N	3	2025-05-21
11	8	6	\N	\N	7	2026-06-11
3	6	4	\N	\N	5	2025-11-20
10	5	\N	9	5	\N	2025-10-19
8	7	\N	11	7	\N	2026-04-15
12	10	\N	10	6	\N	2026-01-31
13	11	\N	1	8	\N	2026-06-26
9	12	\N	7	10	\N	2026-10-31
15	15	\N	5	8	\N	2026-06-26
16	17	1	\N	\N	1	2024-07-19
17	18	1	\N	\N	4	2025-09-09
\.


--
-- TOC entry 5143 (class 0 OID 16993)
-- Dependencies: 234
-- Data for Name: artifacts; Type: TABLE DATA; Schema: public; Owner: postgres
--

COPY public.artifacts (artifact_id, name, rarity, value, discovered_expedition_id) FROM stdin;
1	Клинок Світанку	Легендарний	5000.00	1
2	Кришталеве Око Дракона	Легендарний	7500.00	1
3	Щит Вічної Мерзлоти	Рідкісний	2400.00	2
4	Перо Вогняного Фенікса	Легендарний	6200.00	3
5	Амулет Туманних Боліт	Звичайний	850.00	4
6	Корона Підземного Короля	Легендарний	9000.00	5
7	Молот Гірських Гномів	Рідкісний	3100.00	6
8	Компас Зоряних Шляхів	Рідкісний	2800.00	7
9	Сувій Стародавніх Заклять	Легендарний	5400.00	8
10	Плащ Нічної Тіні	Рідкісний	1950.00	5
11	Перстень Вітру	Звичайний	700.00	7
12	Чаша Мудрості Древніх	Рідкісний	3300.00	8
13	Сфера Грозової Хмари	Звичайний	1100.00	2
15	Спис Крижаного Дракона	Легендарний	4800.00	2
16	Загублена Сфера Часу	Рідкісний	2200.00	6
14	Кинжал Слідопита	Звичайний	600.00	4
17	Медальйон Першого Світанку	Рідкісний	2900.00	1
18	Сфера Туманних Глибин	Легендарний	4500.00	4
\.


--
-- TOC entry 5147 (class 0 OID 17035)
-- Dependencies: 238
-- Data for Name: expedition_participants; Type: TABLE DATA; Schema: public; Owner: postgres
--

COPY public.expedition_participants (expedition_participant_id, expedition_id, member_id) FROM stdin;
1	1	1
2	1	4
3	1	7
4	2	4
5	2	5
6	2	1
7	2	11
8	3	7
9	3	8
10	3	2
11	3	13
12	4	1
13	4	2
14	4	9
15	5	9
16	5	10
17	5	4
18	5	18
19	6	11
20	6	12
21	6	1
22	6	15
23	7	13
24	7	14
25	7	7
26	7	20
27	8	18
28	8	19
29	8	17
30	8	6
31	9	15
32	9	16
33	10	1
34	10	2
35	10	4
36	6	4
\.


--
-- TOC entry 5137 (class 0 OID 16931)
-- Dependencies: 228
-- Data for Name: expeditions; Type: TABLE DATA; Schema: public; Owner: postgres
--

COPY public.expeditions (expedition_id, organizer_guild_id, title, start_date, end_date, status) FROM stdin;
1	1	Шлях до Кришталевих Печер	2024-07-10	2024-07-18	Completed
2	2	Експедиція в Крижану Пустку	2025-02-05	2025-02-15	Completed
3	3	Пошуки Загубленого Храму Фенікса	2025-05-12	2025-05-20	Completed
4	1	Перехід через Туманні Болота	2025-09-01	2025-09-08	Completed
5	4	Таємниці Підземного Міста	2025-11-10	2025-11-19	Completed
6	5	Розвідка Залізних Гір	2026-03-14	2026-03-22	Completed
7	6	Сходження на Зоряний Пік	2026-06-01	2026-06-10	Completed
8	9	Руїни Стародавньої Імперії	2026-08-15	2026-08-25	Completed
9	7	Політ над Вітряним Каньйоном	2026-10-05	2026-10-09	Cancelled
10	1	Зимовий Похід у Незвідані Землі	2026-12-15	\N	Planned
\.


--
-- TOC entry 5129 (class 0 OID 16844)
-- Dependencies: 220
-- Data for Name: guilds; Type: TABLE DATA; Schema: public; Owner: postgres
--

COPY public.guilds (guild_id, name, founded_date, leader_member_id) FROM stdin;
1	Срібний Клинок	2020-03-15	1
2	Вартові Півночі	2019-08-22	4
3	Орден Фенікса	2021-01-10	7
4	Тіні Сутінків	2021-06-04	9
5	Залізний Бастіон	2020-11-19	11
6	Шукачі Зірок	2022-02-28	13
7	Крила Вітру	2022-07-14	15
8	Багряний Світанок	2023-04-01	17
9	Хранителі Древніх	2018-12-05	18
10	Мисливці на Чудовиськ	2023-09-12	20
11	Самотні Мандрівники	2026-11-01	\N
\.


--
-- TOC entry 5131 (class 0 OID 16856)
-- Dependencies: 222
-- Data for Name: members; Type: TABLE DATA; Schema: public; Owner: postgres
--

COPY public.members (member_id, guild_id, full_name, joined_date) FROM stdin;
1	1	Артур Вершник	2020-03-15
2	1	Олена Яструб	2020-05-10
3	1	Богдан Коваль	2021-02-14
4	2	Тарас Вовк	2019-08-22
5	2	Софія Лісова	2020-01-18
6	2	Максим Грім	2021-09-03
7	3	Ірина Вогняна	2021-01-10
8	3	Дмитро Сокіл	2021-04-25
9	4	Катерина Ніч	2021-06-04
10	4	Назар Тінь	2022-03-11
11	5	Роман Молот	2020-11-19
12	5	Вікторія Сталь	2021-08-30
13	6	Данило Зоряний	2022-02-28
14	6	Марія Місячна	2022-06-15
15	7	Олег Буревій	2022-07-14
16	7	Анна Вихор	2023-01-20
17	8	Юрій Світанок	2023-04-01
18	9	Святослав Мудрий	2018-12-05
19	9	Дарина Літописець	2020-10-12
20	10	Андрій Слідопит	2023-09-12
\.


--
-- TOC entry 5141 (class 0 OID 16968)
-- Dependencies: 232
-- Data for Name: team_members; Type: TABLE DATA; Schema: public; Owner: postgres
--

COPY public.team_members (team_member_id, team_id, member_id, is_captain, joined_at) FROM stdin;
1	1	1	t	2020-06-01
2	1	2	f	2020-06-05
3	1	3	f	2021-02-20
4	2	2	t	2020-09-15
5	2	1	f	2020-09-20
6	3	3	t	2021-03-10
7	3	1	f	2021-03-12
8	4	1	t	2021-11-20
9	4	5	f	2021-12-01
10	5	4	t	2020-02-10
11	5	5	f	2020-02-15
12	5	6	f	2021-09-10
13	6	6	t	2021-10-05
14	6	4	f	2021-10-06
15	7	7	t	2021-05-12
16	7	8	f	2021-05-15
17	8	9	t	2022-04-01
18	8	10	f	2022-04-03
19	9	11	t	2021-09-15
20	9	12	f	2021-09-20
21	10	13	t	2022-07-01
22	10	14	f	2022-07-05
23	11	15	t	2023-02-10
24	11	16	f	2023-02-12
25	12	18	t	2020-12-01
26	12	19	f	2020-12-05
27	13	5	t	2022-01-15
28	14	4	t	2023-05-10
\.


--
-- TOC entry 5133 (class 0 OID 16877)
-- Dependencies: 224
-- Data for Name: teams; Type: TABLE DATA; Schema: public; Owner: postgres
--

COPY public.teams (team_id, guild_id, name, created_date) FROM stdin;
1	1	Авангард Срібла	2020-06-01
2	1	Сталь і Полум’я	2020-09-15
3	1	Клинки Світанку	2021-03-10
4	1	Орлиний Політ	2021-11-20
5	2	Північні Вовки	2020-02-10
6	2	Крижаний Щит	2021-10-05
7	3	Вогняні Крила	2021-05-12
8	4	Нічні Клинки	2022-04-01
9	5	Незламний Молот	2021-09-15
10	6	Зоряні Мандрівники	2022-07-01
11	7	Штормовий Вітер	2023-02-10
12	9	Вартові Руїн	2020-12-01
13	2	Снігові Барси	2022-01-15
14	2	Північне Сяйво	2023-05-10
\.


--
-- TOC entry 5145 (class 0 OID 17012)
-- Dependencies: 236
-- Data for Name: tournament_teams; Type: TABLE DATA; Schema: public; Owner: postgres
--

COPY public.tournament_teams (tournament_team_id, tournament_id, team_id, placement) FROM stdin;
1	1	1	1
2	1	2	2
3	1	3	3
4	1	4	4
5	2	5	1
6	2	1	2
7	2	9	3
8	3	7	1
9	3	6	2
10	3	10	3
11	4	8	1
12	4	2	2
13	4	11	3
14	5	9	1
15	5	7	2
16	5	12	3
17	6	10	1
18	6	8	2
19	6	3	3
20	7	11	1
21	7	9	2
22	8	1	1
23	8	5	2
24	9	12	1
25	9	10	2
26	10	7	1
27	10	8	2
28	8	7	2
29	11	1	\N
30	11	2	\N
31	11	3	\N
32	11	5	\N
33	11	6	\N
34	11	13	\N
\.


--
-- TOC entry 5135 (class 0 OID 16893)
-- Dependencies: 226
-- Data for Name: tournaments; Type: TABLE DATA; Schema: public; Owner: postgres
--

COPY public.tournaments (tournament_id, organizer_guild_id, name, held_date, status) FROM stdin;
1	1	Великий Кубок Срібного Клинка	2024-09-15	Completed
2	2	Битва Північних Фйордів	2025-01-20	Completed
3	3	Турнір Вогняного Фенікса	2025-04-10	Completed
4	4	Сутінковий Поєдинок Тіней	2025-07-22	Completed
5	5	Ігри Залізного Бастіону	2025-10-18	Completed
6	6	Зоряна Арена Шукачів	2026-01-30	Completed
7	7	Повітряні Перегони Вітрів	2026-04-14	Completed
8	8	Світанковий Турнір Честі	2026-06-25	Completed
9	9	Випробування Древніх Руїн	2026-09-05	Completed
10	10	Осіннє Полювання Чемпіонів	2026-10-30	Completed
11	1	Зимовий Кубок Крижаної Вежі	2026-12-20	Planned
12	3	Весняний Турнір Попелу	2026-03-15	Cancelled
\.


--
-- TOC entry 5149 (class 0 OID 17057)
-- Dependencies: 240
-- Data for Name: training_reviews; Type: TABLE DATA; Schema: public; Owner: postgres
--

COPY public.training_reviews (review_id, session_id, member_id, rating, comment) FROM stdin;
1	1	1	5	Чудове тренування, відпрацювали нові прийоми захисту.
2	1	2	5	Дуже інтенсивно і корисно для всієї команди.
3	2	3	4	Гарна практика орієнтування в темряві.
4	2	1	5	Ідеальна підготовка перед наступною експедицією.
5	3	2	5	Злагодженість команди помітно зросла.
6	4	3	4	Складна тема, але інструктор пояснив доступно.
7	5	4	5	Найкращий курс із виживання на морозі.
8	5	5	4	Багато корисних порад щодо спорядження.
9	6	6	3	Було занадто вітряно, хотілося б більше практики.
10	7	7	5	Навчилися варити базові еліксири без помилок.
11	7	8	4	Цікавий матеріал, але трохи затягнута теорія.
12	8	9	5	Відмінне тренування зі скритності в нічному лісі.
13	8	10	5	Максимально практично та динамічно.
14	9	11	4	Корисно для підтримки зброї в бойовому стані.
15	10	13	2	Мало часу приділили роботі з реальними картами.
\.


--
-- TOC entry 5139 (class 0 OID 16950)
-- Dependencies: 230
-- Data for Name: training_sessions; Type: TABLE DATA; Schema: public; Owner: postgres
--

COPY public.training_sessions (session_id, guild_id, topic, session_date, status) FROM stdin;
1	1	Фехтування на довгих мечах	2026-10-03	Completed
2	1	Тактика бою в закритих підземеллях	2026-10-10	Completed
3	1	Командна взаємодія та прикриття	2026-10-18	Completed
4	1	Захист від магічних атак	2026-10-25	Completed
5	2	Виживання в суворих зимових умовах	2026-02-12	Completed
6	2	Стрільба з лука на великі дистанції	2026-09-14	Completed
7	3	Основи алхімії та зілля лікування	2026-05-20	Completed
8	4	Маскування та безшумне пересування	2026-07-08	Completed
9	5	Ковальська справа та ремонт спорядження	2026-08-19	Completed
10	6	Орієнтування за зірками та картографія	2026-09-22	Completed
11	7	Повітряна розвідка та акробатика	2026-10-11	Cancelled
12	9	Читання стародавніх рун	2026-12-05	Planned
13	2	Маскування в осінньому лісі	2026-09-20	Completed
14	2	Нічне орієнтування без смолоскипів	2026-09-28	Completed
15	1	Планова підготовка гільдії (Місяць 1, заняття 1)	2025-01-05	Completed
16	1	Планова підготовка гільдії (Місяць 2, заняття 1)	2025-02-05	Completed
17	1	Планова підготовка гільдії (Місяць 3, заняття 1)	2025-03-05	Completed
18	1	Планова підготовка гільдії (Місяць 4, заняття 1)	2025-04-05	Completed
19	1	Планова підготовка гільдії (Місяць 5, заняття 1)	2025-05-05	Completed
20	1	Планова підготовка гільдії (Місяць 6, заняття 1)	2025-06-05	Completed
21	1	Планова підготовка гільдії (Місяць 7, заняття 1)	2025-07-05	Completed
22	1	Планова підготовка гільдії (Місяць 8, заняття 1)	2025-08-05	Completed
23	1	Планова підготовка гільдії (Місяць 9, заняття 1)	2025-09-05	Completed
24	1	Планова підготовка гільдії (Місяць 10, заняття 1)	2025-10-05	Completed
25	1	Планова підготовка гільдії (Місяць 11, заняття 1)	2025-11-05	Completed
26	1	Планова підготовка гільдії (Місяць 12, заняття 1)	2025-12-05	Completed
27	1	Планова підготовка гільдії (Місяць 1, заняття 2)	2025-01-10	Completed
28	1	Планова підготовка гільдії (Місяць 2, заняття 2)	2025-02-10	Completed
29	1	Планова підготовка гільдії (Місяць 3, заняття 2)	2025-03-10	Completed
30	1	Планова підготовка гільдії (Місяць 4, заняття 2)	2025-04-10	Completed
31	1	Планова підготовка гільдії (Місяць 5, заняття 2)	2025-05-10	Completed
32	1	Планова підготовка гільдії (Місяць 6, заняття 2)	2025-06-10	Completed
33	1	Планова підготовка гільдії (Місяць 7, заняття 2)	2025-07-10	Completed
34	1	Планова підготовка гільдії (Місяць 8, заняття 2)	2025-08-10	Completed
35	1	Планова підготовка гільдії (Місяць 9, заняття 2)	2025-09-10	Completed
36	1	Планова підготовка гільдії (Місяць 10, заняття 2)	2025-10-10	Completed
37	1	Планова підготовка гільдії (Місяць 11, заняття 2)	2025-11-10	Completed
38	1	Планова підготовка гільдії (Місяць 12, заняття 2)	2025-12-10	Completed
39	1	Планова підготовка гільдії (Місяць 1, заняття 3)	2025-01-15	Completed
40	1	Планова підготовка гільдії (Місяць 2, заняття 3)	2025-02-15	Completed
41	1	Планова підготовка гільдії (Місяць 3, заняття 3)	2025-03-15	Completed
42	1	Планова підготовка гільдії (Місяць 4, заняття 3)	2025-04-15	Completed
43	1	Планова підготовка гільдії (Місяць 5, заняття 3)	2025-05-15	Completed
44	1	Планова підготовка гільдії (Місяць 6, заняття 3)	2025-06-15	Completed
45	1	Планова підготовка гільдії (Місяць 7, заняття 3)	2025-07-15	Completed
46	1	Планова підготовка гільдії (Місяць 8, заняття 3)	2025-08-15	Completed
47	1	Планова підготовка гільдії (Місяць 9, заняття 3)	2025-09-15	Completed
48	1	Планова підготовка гільдії (Місяць 10, заняття 3)	2025-10-15	Completed
49	1	Планова підготовка гільдії (Місяць 11, заняття 3)	2025-11-15	Completed
50	1	Планова підготовка гільдії (Місяць 12, заняття 3)	2025-12-15	Completed
51	1	Планова підготовка гільдії (Місяць 1, заняття 4)	2025-01-20	Completed
52	1	Планова підготовка гільдії (Місяць 2, заняття 4)	2025-02-20	Completed
53	1	Планова підготовка гільдії (Місяць 3, заняття 4)	2025-03-20	Completed
54	1	Планова підготовка гільдії (Місяць 4, заняття 4)	2025-04-20	Completed
55	1	Планова підготовка гільдії (Місяць 5, заняття 4)	2025-05-20	Completed
56	1	Планова підготовка гільдії (Місяць 6, заняття 4)	2025-06-20	Completed
57	1	Планова підготовка гільдії (Місяць 7, заняття 4)	2025-07-20	Completed
58	1	Планова підготовка гільдії (Місяць 8, заняття 4)	2025-08-20	Completed
59	1	Планова підготовка гільдії (Місяць 9, заняття 4)	2025-09-20	Completed
60	1	Планова підготовка гільдії (Місяць 10, заняття 4)	2025-10-20	Completed
61	1	Планова підготовка гільдії (Місяць 11, заняття 4)	2025-11-20	Completed
62	1	Планова підготовка гільдії (Місяць 12, заняття 4)	2025-12-20	Completed
\.


--
-- TOC entry 5169 (class 0 OID 0)
-- Dependencies: 241
-- Name: artifact_awards_award_id_seq; Type: SEQUENCE SET; Schema: public; Owner: postgres
--

SELECT pg_catalog.setval('public.artifact_awards_award_id_seq', 17, true);


--
-- TOC entry 5170 (class 0 OID 0)
-- Dependencies: 233
-- Name: artifacts_artifact_id_seq; Type: SEQUENCE SET; Schema: public; Owner: postgres
--

SELECT pg_catalog.setval('public.artifacts_artifact_id_seq', 18, true);


--
-- TOC entry 5171 (class 0 OID 0)
-- Dependencies: 237
-- Name: expedition_participants_expedition_participant_id_seq; Type: SEQUENCE SET; Schema: public; Owner: postgres
--

SELECT pg_catalog.setval('public.expedition_participants_expedition_participant_id_seq', 36, true);


--
-- TOC entry 5172 (class 0 OID 0)
-- Dependencies: 227
-- Name: expeditions_expedition_id_seq; Type: SEQUENCE SET; Schema: public; Owner: postgres
--

SELECT pg_catalog.setval('public.expeditions_expedition_id_seq', 10, true);


--
-- TOC entry 5173 (class 0 OID 0)
-- Dependencies: 219
-- Name: guilds_guild_id_seq; Type: SEQUENCE SET; Schema: public; Owner: postgres
--

SELECT pg_catalog.setval('public.guilds_guild_id_seq', 11, true);


--
-- TOC entry 5174 (class 0 OID 0)
-- Dependencies: 221
-- Name: members_member_id_seq; Type: SEQUENCE SET; Schema: public; Owner: postgres
--

SELECT pg_catalog.setval('public.members_member_id_seq', 20, true);


--
-- TOC entry 5175 (class 0 OID 0)
-- Dependencies: 231
-- Name: team_members_team_member_id_seq; Type: SEQUENCE SET; Schema: public; Owner: postgres
--

SELECT pg_catalog.setval('public.team_members_team_member_id_seq', 28, true);


--
-- TOC entry 5176 (class 0 OID 0)
-- Dependencies: 223
-- Name: teams_team_id_seq; Type: SEQUENCE SET; Schema: public; Owner: postgres
--

SELECT pg_catalog.setval('public.teams_team_id_seq', 14, true);


--
-- TOC entry 5177 (class 0 OID 0)
-- Dependencies: 235
-- Name: tournament_teams_tournament_team_id_seq; Type: SEQUENCE SET; Schema: public; Owner: postgres
--

SELECT pg_catalog.setval('public.tournament_teams_tournament_team_id_seq', 34, true);


--
-- TOC entry 5178 (class 0 OID 0)
-- Dependencies: 225
-- Name: tournaments_tournament_id_seq; Type: SEQUENCE SET; Schema: public; Owner: postgres
--

SELECT pg_catalog.setval('public.tournaments_tournament_id_seq', 12, true);


--
-- TOC entry 5179 (class 0 OID 0)
-- Dependencies: 239
-- Name: training_reviews_review_id_seq; Type: SEQUENCE SET; Schema: public; Owner: postgres
--

SELECT pg_catalog.setval('public.training_reviews_review_id_seq', 15, true);


--
-- TOC entry 5180 (class 0 OID 0)
-- Dependencies: 229
-- Name: training_sessions_session_id_seq; Type: SEQUENCE SET; Schema: public; Owner: postgres
--

SELECT pg_catalog.setval('public.training_sessions_session_id_seq', 62, true);


--
-- TOC entry 4941 (class 2606 OID 17094)
-- Name: artifact_awards artifact_awards_artifact_id_key; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.artifact_awards
    ADD CONSTRAINT artifact_awards_artifact_id_key UNIQUE (artifact_id);


--
-- TOC entry 4943 (class 2606 OID 17092)
-- Name: artifact_awards artifact_awards_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.artifact_awards
    ADD CONSTRAINT artifact_awards_pkey PRIMARY KEY (award_id);


--
-- TOC entry 4924 (class 2606 OID 17005)
-- Name: artifacts artifacts_name_key; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.artifacts
    ADD CONSTRAINT artifacts_name_key UNIQUE (name);


--
-- TOC entry 4926 (class 2606 OID 17003)
-- Name: artifacts artifacts_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.artifacts
    ADD CONSTRAINT artifacts_pkey PRIMARY KEY (artifact_id);


--
-- TOC entry 4932 (class 2606 OID 17045)
-- Name: expedition_participants expedition_participants_expedition_id_member_id_key; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.expedition_participants
    ADD CONSTRAINT expedition_participants_expedition_id_member_id_key UNIQUE (expedition_id, member_id);


--
-- TOC entry 4934 (class 2606 OID 17043)
-- Name: expedition_participants expedition_participants_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.expedition_participants
    ADD CONSTRAINT expedition_participants_pkey PRIMARY KEY (expedition_participant_id);


--
-- TOC entry 4912 (class 2606 OID 16943)
-- Name: expeditions expeditions_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.expeditions
    ADD CONSTRAINT expeditions_pkey PRIMARY KEY (expedition_id);


--
-- TOC entry 4901 (class 2606 OID 16854)
-- Name: guilds guilds_name_key; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.guilds
    ADD CONSTRAINT guilds_name_key UNIQUE (name);


--
-- TOC entry 4903 (class 2606 OID 16852)
-- Name: guilds guilds_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.guilds
    ADD CONSTRAINT guilds_pkey PRIMARY KEY (guild_id);


--
-- TOC entry 4906 (class 2606 OID 16865)
-- Name: members members_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.members
    ADD CONSTRAINT members_pkey PRIMARY KEY (member_id);


--
-- TOC entry 4919 (class 2606 OID 16979)
-- Name: team_members team_members_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.team_members
    ADD CONSTRAINT team_members_pkey PRIMARY KEY (team_member_id);


--
-- TOC entry 4921 (class 2606 OID 16981)
-- Name: team_members team_members_team_id_member_id_key; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.team_members
    ADD CONSTRAINT team_members_team_id_member_id_key UNIQUE (team_id, member_id);


--
-- TOC entry 4908 (class 2606 OID 16886)
-- Name: teams teams_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.teams
    ADD CONSTRAINT teams_pkey PRIMARY KEY (team_id);


--
-- TOC entry 4928 (class 2606 OID 17021)
-- Name: tournament_teams tournament_teams_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.tournament_teams
    ADD CONSTRAINT tournament_teams_pkey PRIMARY KEY (tournament_team_id);


--
-- TOC entry 4930 (class 2606 OID 17023)
-- Name: tournament_teams tournament_teams_tournament_id_team_id_key; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.tournament_teams
    ADD CONSTRAINT tournament_teams_tournament_id_team_id_key UNIQUE (tournament_id, team_id);


--
-- TOC entry 4910 (class 2606 OID 16904)
-- Name: tournaments tournaments_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.tournaments
    ADD CONSTRAINT tournaments_pkey PRIMARY KEY (tournament_id);


--
-- TOC entry 4937 (class 2606 OID 17069)
-- Name: training_reviews training_reviews_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.training_reviews
    ADD CONSTRAINT training_reviews_pkey PRIMARY KEY (review_id);


--
-- TOC entry 4939 (class 2606 OID 17071)
-- Name: training_reviews training_reviews_session_id_member_id_key; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.training_reviews
    ADD CONSTRAINT training_reviews_session_id_member_id_key UNIQUE (session_id, member_id);


--
-- TOC entry 4916 (class 2606 OID 16961)
-- Name: training_sessions training_sessions_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.training_sessions
    ADD CONSTRAINT training_sessions_pkey PRIMARY KEY (session_id);


--
-- TOC entry 4944 (class 1259 OID 17125)
-- Name: idx_artifact_awards_owner; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_artifact_awards_owner ON public.artifact_awards USING btree (guild_id, team_id, artifact_id);


--
-- TOC entry 4913 (class 1259 OID 17127)
-- Name: idx_expeditions_status_start; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_expeditions_status_start ON public.expeditions USING btree (status, start_date, organizer_guild_id);


--
-- TOC entry 4904 (class 1259 OID 17120)
-- Name: idx_members_guild_id; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_members_guild_id ON public.members USING btree (guild_id);


--
-- TOC entry 4917 (class 1259 OID 17121)
-- Name: idx_team_members_member_team; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_team_members_member_team ON public.team_members USING btree (member_id, team_id);


--
-- TOC entry 4935 (class 1259 OID 17124)
-- Name: idx_training_reviews_member_rating; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_training_reviews_member_rating ON public.training_reviews USING btree (member_id, rating);


--
-- TOC entry 4914 (class 1259 OID 17123)
-- Name: idx_training_sessions_status_guild; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_training_sessions_status_guild ON public.training_sessions USING btree (status, guild_id, session_date);


--
-- TOC entry 4922 (class 1259 OID 17126)
-- Name: uq_one_captain_per_team; Type: INDEX; Schema: public; Owner: postgres
--

CREATE UNIQUE INDEX uq_one_captain_per_team ON public.team_members USING btree (team_id) WHERE (is_captain = true);


--
-- TOC entry 4979 (class 2620 OID 17303)
-- Name: artifact_awards trg_artifact_awards_immutable; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER trg_artifact_awards_immutable BEFORE DELETE OR UPDATE ON public.artifact_awards FOR EACH ROW EXECUTE FUNCTION public.protect_artifact_award();


--
-- TOC entry 4980 (class 2620 OID 17302)
-- Name: artifact_awards trg_artifact_awards_validate; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER trg_artifact_awards_validate BEFORE INSERT ON public.artifact_awards FOR EACH ROW EXECUTE FUNCTION public.check_artifact_award();


--
-- TOC entry 4974 (class 2620 OID 17301)
-- Name: artifacts trg_artifacts_check_discovery; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER trg_artifacts_check_discovery BEFORE INSERT OR UPDATE ON public.artifacts FOR EACH ROW EXECUTE FUNCTION public.check_artifact_discovery();


--
-- TOC entry 4977 (class 2620 OID 17312)
-- Name: expedition_participants trg_expedition_participants_lock_completed; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER trg_expedition_participants_lock_completed BEFORE INSERT OR DELETE OR UPDATE ON public.expedition_participants FOR EACH ROW EXECUTE FUNCTION public.protect_completed_expedition_participants();


--
-- TOC entry 4972 (class 2620 OID 17309)
-- Name: expeditions trg_expeditions_protect; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER trg_expeditions_protect BEFORE DELETE OR UPDATE ON public.expeditions FOR EACH ROW EXECUTE FUNCTION public.protect_expeditions();


--
-- TOC entry 4965 (class 2620 OID 17300)
-- Name: guilds trg_guilds_check_leader; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER trg_guilds_check_leader BEFORE INSERT OR UPDATE ON public.guilds FOR EACH ROW EXECUTE FUNCTION public.check_guild_leader();


--
-- TOC entry 4966 (class 2620 OID 17298)
-- Name: members trg_members_no_guild_change; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER trg_members_no_guild_change BEFORE UPDATE ON public.members FOR EACH ROW EXECUTE FUNCTION public.prevent_guild_change();


--
-- TOC entry 4967 (class 2620 OID 17314)
-- Name: members trg_members_protect_delete; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER trg_members_protect_delete BEFORE DELETE ON public.members FOR EACH ROW EXECUTE FUNCTION public.protect_member_history_on_delete();


--
-- TOC entry 4968 (class 2620 OID 17299)
-- Name: teams trg_teams_no_guild_change; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER trg_teams_no_guild_change BEFORE UPDATE ON public.teams FOR EACH ROW EXECUTE FUNCTION public.prevent_guild_change();


--
-- TOC entry 4969 (class 2620 OID 17315)
-- Name: teams trg_teams_protect_delete; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER trg_teams_protect_delete BEFORE DELETE ON public.teams FOR EACH ROW EXECUTE FUNCTION public.protect_team_history_on_delete();


--
-- TOC entry 4975 (class 2620 OID 17311)
-- Name: tournament_teams trg_tournament_teams_lock_completed; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER trg_tournament_teams_lock_completed BEFORE INSERT OR DELETE OR UPDATE ON public.tournament_teams FOR EACH ROW EXECUTE FUNCTION public.protect_completed_tournament_teams();


--
-- TOC entry 4976 (class 2620 OID 17306)
-- Name: tournament_teams trg_tournament_teams_placements_check; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE CONSTRAINT TRIGGER trg_tournament_teams_placements_check AFTER INSERT OR DELETE OR UPDATE ON public.tournament_teams DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.check_tournament_placements_deferred();


--
-- TOC entry 4970 (class 2620 OID 17304)
-- Name: tournaments trg_tournaments_placements_check; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE CONSTRAINT TRIGGER trg_tournaments_placements_check AFTER INSERT OR UPDATE ON public.tournaments DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.check_tournament_placements_deferred();


--
-- TOC entry 4971 (class 2620 OID 17308)
-- Name: tournaments trg_tournaments_protect; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER trg_tournaments_protect BEFORE DELETE OR UPDATE ON public.tournaments FOR EACH ROW EXECUTE FUNCTION public.protect_tournaments();


--
-- TOC entry 4978 (class 2620 OID 17313)
-- Name: training_reviews trg_training_reviews_check_status; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER trg_training_reviews_check_status BEFORE INSERT OR UPDATE ON public.training_reviews FOR EACH ROW EXECUTE FUNCTION public.check_training_review_status();


--
-- TOC entry 4973 (class 2620 OID 17310)
-- Name: training_sessions trg_training_sessions_protect; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER trg_training_sessions_protect BEFORE DELETE OR UPDATE ON public.training_sessions FOR EACH ROW EXECUTE FUNCTION public.protect_training_sessions();


--
-- TOC entry 4960 (class 2606 OID 17253)
-- Name: artifact_awards artifact_awards_artifact_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.artifact_awards
    ADD CONSTRAINT artifact_awards_artifact_id_fkey FOREIGN KEY (artifact_id) REFERENCES public.artifacts(artifact_id) ON DELETE RESTRICT;


--
-- TOC entry 4961 (class 2606 OID 17273)
-- Name: artifact_awards artifact_awards_expedition_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.artifact_awards
    ADD CONSTRAINT artifact_awards_expedition_id_fkey FOREIGN KEY (expedition_id) REFERENCES public.expeditions(expedition_id) ON DELETE RESTRICT;


--
-- TOC entry 4962 (class 2606 OID 17258)
-- Name: artifact_awards artifact_awards_guild_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.artifact_awards
    ADD CONSTRAINT artifact_awards_guild_id_fkey FOREIGN KEY (guild_id) REFERENCES public.guilds(guild_id) ON DELETE RESTRICT;


--
-- TOC entry 4963 (class 2606 OID 17263)
-- Name: artifact_awards artifact_awards_team_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.artifact_awards
    ADD CONSTRAINT artifact_awards_team_id_fkey FOREIGN KEY (team_id) REFERENCES public.teams(team_id) ON DELETE RESTRICT;


--
-- TOC entry 4964 (class 2606 OID 17268)
-- Name: artifact_awards artifact_awards_tournament_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.artifact_awards
    ADD CONSTRAINT artifact_awards_tournament_id_fkey FOREIGN KEY (tournament_id) REFERENCES public.tournaments(tournament_id) ON DELETE RESTRICT;


--
-- TOC entry 4953 (class 2606 OID 17248)
-- Name: artifacts artifacts_discovered_expedition_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.artifacts
    ADD CONSTRAINT artifacts_discovered_expedition_id_fkey FOREIGN KEY (discovered_expedition_id) REFERENCES public.expeditions(expedition_id) ON DELETE RESTRICT;


--
-- TOC entry 4956 (class 2606 OID 17046)
-- Name: expedition_participants expedition_participants_expedition_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.expedition_participants
    ADD CONSTRAINT expedition_participants_expedition_id_fkey FOREIGN KEY (expedition_id) REFERENCES public.expeditions(expedition_id) ON DELETE CASCADE;


--
-- TOC entry 4957 (class 2606 OID 17051)
-- Name: expedition_participants expedition_participants_member_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.expedition_participants
    ADD CONSTRAINT expedition_participants_member_id_fkey FOREIGN KEY (member_id) REFERENCES public.members(member_id) ON DELETE CASCADE;


--
-- TOC entry 4949 (class 2606 OID 17283)
-- Name: expeditions expeditions_organizer_guild_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.expeditions
    ADD CONSTRAINT expeditions_organizer_guild_id_fkey FOREIGN KEY (organizer_guild_id) REFERENCES public.guilds(guild_id) ON DELETE RESTRICT;


--
-- TOC entry 4945 (class 2606 OID 16871)
-- Name: guilds fk_guilds_leader; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.guilds
    ADD CONSTRAINT fk_guilds_leader FOREIGN KEY (leader_member_id) REFERENCES public.members(member_id) ON DELETE SET NULL;


--
-- TOC entry 4946 (class 2606 OID 16866)
-- Name: members members_guild_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.members
    ADD CONSTRAINT members_guild_id_fkey FOREIGN KEY (guild_id) REFERENCES public.guilds(guild_id) ON DELETE RESTRICT;


--
-- TOC entry 4951 (class 2606 OID 16987)
-- Name: team_members team_members_member_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.team_members
    ADD CONSTRAINT team_members_member_id_fkey FOREIGN KEY (member_id) REFERENCES public.members(member_id) ON DELETE CASCADE;


--
-- TOC entry 4952 (class 2606 OID 16982)
-- Name: team_members team_members_team_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.team_members
    ADD CONSTRAINT team_members_team_id_fkey FOREIGN KEY (team_id) REFERENCES public.teams(team_id) ON DELETE CASCADE;


--
-- TOC entry 4947 (class 2606 OID 17278)
-- Name: teams teams_guild_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.teams
    ADD CONSTRAINT teams_guild_id_fkey FOREIGN KEY (guild_id) REFERENCES public.guilds(guild_id) ON DELETE RESTRICT;


--
-- TOC entry 4954 (class 2606 OID 17029)
-- Name: tournament_teams tournament_teams_team_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.tournament_teams
    ADD CONSTRAINT tournament_teams_team_id_fkey FOREIGN KEY (team_id) REFERENCES public.teams(team_id) ON DELETE CASCADE;


--
-- TOC entry 4955 (class 2606 OID 17024)
-- Name: tournament_teams tournament_teams_tournament_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.tournament_teams
    ADD CONSTRAINT tournament_teams_tournament_id_fkey FOREIGN KEY (tournament_id) REFERENCES public.tournaments(tournament_id) ON DELETE CASCADE;


--
-- TOC entry 4948 (class 2606 OID 17288)
-- Name: tournaments tournaments_organizer_guild_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.tournaments
    ADD CONSTRAINT tournaments_organizer_guild_id_fkey FOREIGN KEY (organizer_guild_id) REFERENCES public.guilds(guild_id) ON DELETE RESTRICT;


--
-- TOC entry 4958 (class 2606 OID 17077)
-- Name: training_reviews training_reviews_member_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.training_reviews
    ADD CONSTRAINT training_reviews_member_id_fkey FOREIGN KEY (member_id) REFERENCES public.members(member_id) ON DELETE CASCADE;


--
-- TOC entry 4959 (class 2606 OID 17072)
-- Name: training_reviews training_reviews_session_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.training_reviews
    ADD CONSTRAINT training_reviews_session_id_fkey FOREIGN KEY (session_id) REFERENCES public.training_sessions(session_id) ON DELETE CASCADE;


--
-- TOC entry 4950 (class 2606 OID 17293)
-- Name: training_sessions training_sessions_guild_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.training_sessions
    ADD CONSTRAINT training_sessions_guild_id_fkey FOREIGN KEY (guild_id) REFERENCES public.guilds(guild_id) ON DELETE RESTRICT;


-- Completed on 2026-11-29 17:59:50

--
-- PostgreSQL database dump complete
--

\unrestrict ZI4dbfZcKbk4PHCN5rAVdrGUgWmsykNkPplTolIZN24XD6aoChN9ycFmxUkcXnu

