-- AI Planner · matica oprávnení štyroch rolí (iba ai-planner-test). Všetko sa na konci vráti (ROLLBACK).
-- Každý účet sa simuluje rovnako ako PostgREST: rola authenticated + request.jwt.claims so sub = id účtu.
BEGIN;
CREATE TEMP TABLE r (n serial, ucet text, test text, ocakavane text, vysledok text);
GRANT ALL ON r TO authenticated, anon; GRANT USAGE ON SEQUENCE r_n_seq TO authenticated, anon;
CREATE FUNCTION pg_temp.rec(u text, t text, o text, v text) RETURNS void LANGUAGE sql AS
  $$ INSERT INTO pg_temp.r(ucet, test, ocakavane, vysledok) VALUES (u, t, o, v) $$;

SELECT set_config('t.w', (SELECT id::text FROM public.workspaces WHERE name = 'TEST · štyri roly (syntetické)'), true);
SELECT set_config('t.a_priv', (SELECT id::text FROM public.tasks WHERE title = 'SYN A · súkromná úloha'), true);
SELECT set_config('t.a_shared', (SELECT id::text FROM public.tasks WHERE title = 'SYN A · zdieľaná s tímom'), true);
SELECT set_config('t.b1', (SELECT id::text FROM public.tasks WHERE title = 'SYN B · Entita Alfa'), true);
SELECT set_config('t.a_priv_slot', (SELECT s.id::text FROM public.calendar_slots s JOIN public.tasks t ON t.workspace_id = s.workspace_id AND t.id = s.task_id WHERE t.title = 'SYN A · súkromná úloha'), true);
SELECT set_config('t.b1_slot', (SELECT s.id::text FROM public.calendar_slots s JOIN public.tasks t ON t.workspace_id = s.workspace_id AND t.id = s.task_id WHERE t.title = 'SYN B · Entita Alfa'), true);

-- ===== A · vlastník (owner) =====
SELECT set_config('request.jwt.claims', (SELECT json_build_object('sub', id, 'role', 'authenticated')::text FROM auth.users WHERE email = 'planner-a-vlastnik@example.invalid'), true);
SET LOCAL ROLE authenticated;
DO $$ DECLARE w uuid := current_setting('t.w')::uuid; n int; v text; nt bigint; BEGIN
  PERFORM pg_temp.rec('A', 'číta vlastné úlohy', '2', (SELECT count(*)::text FROM public.tasks WHERE workspace_id = w AND created_by_user_id = auth.uid()));
  PERFORM pg_temp.rec('A', 'číta úlohy iných priestorov', '0', (SELECT count(*)::text FROM public.tasks WHERE workspace_id <> w));
  BEGIN INSERT INTO public.tasks(workspace_id, title, department_id, priority, status) VALUES (w, 'SYN A · nová', 1, 'Stredna', 'Dnes') RETURNING id INTO nt;
    INSERT INTO public.calendar_slots(workspace_id, task_id, day, start_hour, duration) VALUES (w, nt, DATE '2026-12-17', 16, 0.5);
    v := 'povolené'; EXCEPTION WHEN OTHERS THEN v := 'chyba ' || SQLSTATE; END;
  PERFORM pg_temp.rec('A', 'vytvorí úlohu s blokom 16:00/30 min', 'povolené', v);
  BEGIN UPDATE public.calendar_slots SET day = DATE '2026-12-15', start_hour = 11, write_version = write_version + 1
      WHERE workspace_id = w AND id = current_setting('t.a_priv_slot')::bigint; GET DIAGNOSTICS n = ROW_COUNT;
    v := CASE WHEN n = 1 THEN 'povolené' ELSE 'zablokované' END; EXCEPTION WHEN OTHERS THEN v := 'chyba ' || SQLSTATE; END;
  PERFORM pg_temp.rec('A', 'presunie vlastný blok na iný deň/čas', 'povolené', v);
  PERFORM pg_temp.rec('A', 'trvanie po presune bez zmeny', '1', (SELECT duration::int::text FROM public.calendar_slots WHERE workspace_id = w AND id = current_setting('t.a_priv_slot')::bigint));
  BEGIN UPDATE public.calendar_slots SET start_hour = 12 WHERE workspace_id = w AND id = current_setting('t.a_priv_slot')::bigint;
    v := 'prepísané'; EXCEPTION WHEN serialization_failure THEN v := 'konflikt'; WHEN OTHERS THEN v := 'chyba ' || SQLSTATE; END;
  PERFORM pg_temp.rec('A', 'zastaraná verzia neprepíše novšiu úpravu', 'konflikt', v);
  BEGIN DELETE FROM public.tasks WHERE workspace_id = w AND id = current_setting('t.a_priv')::bigint; GET DIAGNOSTICS n = ROW_COUNT;
    v := CASE WHEN n = 0 THEN 'zablokované' ELSE 'povolené' END; EXCEPTION WHEN insufficient_privilege THEN v := 'zablokované'; END;
  PERFORM pg_temp.rec('A', 'trvalé zmazanie úlohy', 'zablokované', v);
  BEGIN SELECT count(*) INTO n FROM public.report_summary(w, DATE '2026-12-01', DATE '2026-12-31'); v := CASE WHEN n > 0 THEN 'povolené' ELSE 'prázdne' END;
    EXCEPTION WHEN insufficient_privilege THEN v := 'zablokované'; END;
  PERFORM pg_temp.rec('A', 'súhrnný report', 'povolené', v);
END $$;
RESET ROLE;

-- ===== B · samostatný tvorca (user) =====
SELECT set_config('request.jwt.claims', (SELECT json_build_object('sub', id, 'role', 'authenticated')::text FROM auth.users WHERE email = 'planner-b-tvorca@example.invalid'), true);
SET LOCAL ROLE authenticated;
DO $$ DECLARE w uuid := current_setting('t.w')::uuid; n int; v text; BEGIN
  PERFORM pg_temp.rec('B', 'vidí iba vlastné úlohy', '2/2', (SELECT count(*) FILTER (WHERE created_by_user_id = auth.uid()) || '/' || count(*) FROM public.tasks WHERE workspace_id = w));
  PERFORM pg_temp.rec('B', 'vlastné úlohy majú 2 rôzne entity', '2', (SELECT count(DISTINCT entity_id)::text FROM public.tasks WHERE workspace_id = w));
  PERFORM pg_temp.rec('B', 'vidí súkromnú úlohu A', '0', (SELECT count(*)::text FROM public.tasks WHERE workspace_id = w AND id = current_setting('t.a_priv')::bigint));
  PERFORM pg_temp.rec('B', 'vidí bloky A', '0', (SELECT count(*)::text FROM public.calendar_slots WHERE workspace_id = w AND task_id IN (current_setting('t.a_priv')::bigint, current_setting('t.a_shared')::bigint)));
  BEGIN UPDATE public.tasks SET title = 'prepis', write_version = write_version + 1 WHERE workspace_id = w AND id = current_setting('t.a_priv')::bigint; GET DIAGNOSTICS n = ROW_COUNT;
    v := CASE WHEN n = 0 THEN 'zablokované' ELSE 'povolené' END; EXCEPTION WHEN insufficient_privilege THEN v := 'zablokované'; END;
  PERFORM pg_temp.rec('B', 'upraví úlohu A priamym dotazom', 'zablokované', v);
  BEGIN UPDATE public.calendar_slots SET start_hour = 15, write_version = write_version + 1 WHERE workspace_id = w AND id = current_setting('t.a_priv_slot')::bigint; GET DIAGNOSTICS n = ROW_COUNT;
    v := CASE WHEN n = 0 THEN 'zablokované' ELSE 'povolené' END; EXCEPTION WHEN insufficient_privilege THEN v := 'zablokované'; END;
  PERFORM pg_temp.rec('B', 'presunie blok A', 'zablokované', v);
  BEGIN INSERT INTO public.calendar_slots(workspace_id, task_id, day, start_hour, duration) VALUES (w, current_setting('t.a_priv')::bigint, DATE '2026-12-18', 9, 1);
    v := 'povolené'; EXCEPTION WHEN insufficient_privilege THEN v := 'zablokované'; END;
  PERFORM pg_temp.rec('B', 'pridá blok k úlohe A', 'zablokované', v);
  BEGIN INSERT INTO public.tasks(workspace_id, title, created_by_user_id) VALUES (w, 'podvrh', (SELECT user_id FROM public.workspace_members WHERE workspace_id = w AND role = 'owner'));
    v := 'povolené'; EXCEPTION WHEN insufficient_privilege THEN v := 'zablokované'; END;
  PERFORM pg_temp.rec('B', 'vytvorí úlohu v mene A', 'zablokované', v);
  BEGIN INSERT INTO public.tasks(workspace_id, title, entity_id, priority, status) VALUES (w, 'SYN B · nová Beta', 2, 'Stredna', 'Dnes');
    v := 'povolené'; EXCEPTION WHEN OTHERS THEN v := 'chyba ' || SQLSTATE; END;
  PERFORM pg_temp.rec('B', 'vytvorí vlastnú úlohu s entitou', 'povolené', v);
  BEGIN UPDATE public.calendar_slots SET start_hour = 13.5, write_version = write_version + 1 WHERE workspace_id = w AND id = current_setting('t.b1_slot')::bigint; GET DIAGNOSTICS n = ROW_COUNT;
    v := CASE WHEN n = 1 THEN 'povolené' ELSE 'zablokované' END; EXCEPTION WHEN OTHERS THEN v := 'chyba ' || SQLSTATE; END;
  PERFORM pg_temp.rec('B', 'presunie vlastný blok', 'povolené', v);
  BEGIN UPDATE public.workspace_members SET role = 'owner' WHERE workspace_id = w AND user_id = auth.uid(); GET DIAGNOSTICS n = ROW_COUNT;
    v := CASE WHEN n = 0 THEN 'zablokované' ELSE 'povolené' END; EXCEPTION WHEN insufficient_privilege THEN v := 'zablokované'; END;
  PERFORM pg_temp.rec('B', 'zmení si rolu', 'zablokované', v);
  BEGIN PERFORM * FROM public.report_summary(w, DATE '2026-12-01', DATE '2026-12-31'); v := 'povolené';
    EXCEPTION WHEN insufficient_privilege THEN v := 'zablokované'; END;
  PERFORM pg_temp.rec('B', 'súhrnný report tímu', 'zablokované', v);
END $$;
RESET ROLE;

-- ===== C · tímový prehľad (member) =====
SELECT set_config('request.jwt.claims', (SELECT json_build_object('sub', id, 'role', 'authenticated')::text FROM auth.users WHERE email = 'planner-c-tim@example.invalid'), true);
SET LOCAL ROLE authenticated;
DO $$ DECLARE w uuid := current_setting('t.w')::uuid; n int; v text; BEGIN
  PERFORM pg_temp.rec('C', 'vidí zdieľanú úlohu A', '1', (SELECT count(*)::text FROM public.tasks WHERE workspace_id = w AND id = current_setting('t.a_shared')::bigint));
  PERFORM pg_temp.rec('C', 'vidí blok zdieľanej úlohy', '1', (SELECT count(*)::text FROM public.calendar_slots WHERE workspace_id = w AND task_id = current_setting('t.a_shared')::bigint));
  PERFORM pg_temp.rec('C', 'vidí súkromnú úlohu A', '0', (SELECT count(*)::text FROM public.tasks WHERE workspace_id = w AND id = current_setting('t.a_priv')::bigint));
  PERFORM pg_temp.rec('C', 'vidí nezdieľané úlohy B', '0', (SELECT count(*)::text FROM public.tasks t WHERE workspace_id = w AND created_by_user_id = (SELECT user_id FROM public.workspace_members WHERE workspace_id = w AND role = 'user')));
  PERFORM pg_temp.rec('C', 'spolu viditeľné úlohy (1 vlastná + 1 zdieľaná)', '2', (SELECT count(*)::text FROM public.tasks WHERE workspace_id = w));
  BEGIN UPDATE public.tasks SET title = 'prepis', write_version = write_version + 1 WHERE workspace_id = w AND id = current_setting('t.a_shared')::bigint; GET DIAGNOSTICS n = ROW_COUNT;
    v := CASE WHEN n = 0 THEN 'zablokované' ELSE 'povolené' END; EXCEPTION WHEN insufficient_privilege THEN v := 'zablokované'; END;
  PERFORM pg_temp.rec('C', 'upraví cudziu zdieľanú úlohu', 'zablokované', v);
  BEGIN UPDATE public.calendar_slots SET start_hour = 15, write_version = write_version + 1 WHERE workspace_id = w AND task_id = current_setting('t.a_shared')::bigint; GET DIAGNOSTICS n = ROW_COUNT;
    v := CASE WHEN n = 0 THEN 'zablokované' ELSE 'povolené' END; EXCEPTION WHEN insufficient_privilege THEN v := 'zablokované'; END;
  PERFORM pg_temp.rec('C', 'presunie blok cudzej zdieľanej úlohy', 'zablokované', v);
  BEGIN UPDATE public.tasks SET shared_with_team = true, write_version = write_version + 1 WHERE workspace_id = w AND created_by_user_id = auth.uid(); GET DIAGNOSTICS n = ROW_COUNT;
    v := CASE WHEN n = 1 THEN 'povolené' ELSE 'zablokované' END; EXCEPTION WHEN OTHERS THEN v := 'chyba ' || SQLSTATE; END;
  PERFORM pg_temp.rec('C', 'zdieľa vlastnú úlohu', 'povolené', v);
  BEGIN PERFORM * FROM public.report_summary(w, DATE '2026-12-01', DATE '2026-12-31'); v := 'povolené';
    EXCEPTION WHEN insufficient_privilege THEN v := 'zablokované'; END;
  PERFORM pg_temp.rec('C', 'súhrnný report tímu', 'zablokované', v);
END $$;
RESET ROLE;

-- ===== D · analytik (analyst) =====
SELECT set_config('request.jwt.claims', (SELECT json_build_object('sub', id, 'role', 'authenticated')::text FROM auth.users WHERE email = 'planner-d-analytik@example.invalid'), true);
SET LOCAL ROLE authenticated;
DO $$ DECLARE w uuid := current_setting('t.w')::uuid; n int; v text; h numeric; BEGIN
  PERFORM pg_temp.rec('D', 'riadky úloh (názvy, poznámky)', '0', (SELECT count(*)::text FROM public.tasks));
  PERFORM pg_temp.rec('D', 'bloky kalendára', '0', (SELECT count(*)::text FROM public.calendar_slots));
  PERFORM pg_temp.rec('D', 'pohľad reporting_tasks', '0', (SELECT count(*)::text FROM public.reporting_tasks));
  PERFORM pg_temp.rec('D', 'väzby úloha–entita', '0', (SELECT count(*)::text FROM public.task_entities));
  PERFORM pg_temp.rec('D', 'pridelenia úloh', '0', (SELECT count(*)::text FROM public.task_assignees));
  PERFORM pg_temp.rec('D', 'klienti úloh', '0', (SELECT count(*)::text FROM public.task_clients));
  BEGIN SELECT count(*), sum(planned_hours) INTO n, h FROM public.report_summary(w, DATE '2026-12-01', DATE '2026-12-31');
    v := n || ' oddelenia, ' || h || ' h'; EXCEPTION WHEN insufficient_privilege THEN v := 'zablokované'; END;
  PERFORM pg_temp.rec('D', 'súhrn za obdobie a oddelenie', '4 oddelenia, 6.5 h', v);
  BEGIN INSERT INTO public.tasks(workspace_id, title) VALUES (w, 'analytik'); v := 'povolené';
    EXCEPTION WHEN insufficient_privilege THEN v := 'zablokované'; END;
  PERFORM pg_temp.rec('D', 'vytvorí úlohu', 'zablokované', v);
  BEGIN UPDATE public.tasks SET title = 'x', write_version = write_version + 1 WHERE workspace_id = w; GET DIAGNOSTICS n = ROW_COUNT;
    v := CASE WHEN n = 0 THEN 'zablokované' ELSE 'povolené' END; EXCEPTION WHEN insufficient_privilege THEN v := 'zablokované'; END;
  PERFORM pg_temp.rec('D', 'upraví úlohy', 'zablokované', v);
  BEGIN UPDATE public.calendar_slots SET start_hour = 8, write_version = write_version + 1 WHERE workspace_id = w; GET DIAGNOSTICS n = ROW_COUNT;
    v := CASE WHEN n = 0 THEN 'zablokované' ELSE 'povolené' END; EXCEPTION WHEN insufficient_privilege THEN v := 'zablokované'; END;
  PERFORM pg_temp.rec('D', 'presunie bloky', 'zablokované', v);
  BEGIN INSERT INTO public.workspace_members(workspace_id, user_id, role) VALUES (w, auth.uid(), 'owner'); v := 'povolené';
    EXCEPTION WHEN insufficient_privilege THEN v := 'zablokované'; WHEN unique_violation THEN v := 'zablokované'; END;
  PERFORM pg_temp.rec('D', 'pridelí/zmení rolu', 'zablokované', v);
END $$;
RESET ROLE;

-- ===== Bez prihlásenia (anon) =====
SELECT set_config('request.jwt.claims', '{"role":"anon"}', true);
SET LOCAL ROLE anon;
DO $$ DECLARE v text; BEGIN
  BEGIN PERFORM count(*) FROM public.tasks; v := 'povolené'; EXCEPTION WHEN insufficient_privilege THEN v := 'zablokované'; END;
  PERFORM pg_temp.rec('anon', 'čítanie úloh', 'zablokované', v);
  BEGIN PERFORM * FROM public.report_summary(current_setting('t.w')::uuid, DATE '2026-12-01', DATE '2026-12-31'); v := 'povolené';
    EXCEPTION WHEN insufficient_privilege THEN v := 'zablokované'; END;
  PERFORM pg_temp.rec('anon', 'súhrnný report', 'zablokované', v);
END $$;
RESET ROLE;

SELECT count(*) FILTER (WHERE ocakavane = vysledok) || '/' || count(*) AS preslo,
       coalesce(string_agg(n || '. ' || ucet || ' · ' || test || ' → ' || vysledok || ' (čakané ' || ocakavane || ')', E'\n' ORDER BY n) FILTER (WHERE ocakavane IS DISTINCT FROM vysledok), 'všetko podľa očakávania') AS odchylky
FROM r;
ROLLBACK;
