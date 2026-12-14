-- AI Planner · syntetické údaje pre test štyroch rolí (iba ai-planner-test)
-- Účty vytvára majiteľ v Supabase Auth (heslo zadáva sám): planner-{a-vlastnik,b-tvorca,c-tim,d-analytik}@example.invalid
-- Samostatný pracovný priestor; existujúce priestory, účty a úlohy sa nemenia.
DO $$
DECLARE
  w uuid; ua uuid; ub uuid; uc uuid; ud uuid; t bigint;
BEGIN
  IF current_setting('app.ai_planner_target_ref', true) IS DISTINCT FROM 'yqleboakzkowfxsmynfy' THEN
    RAISE EXCEPTION 'Chýba potvrdenie testovacieho projektu ai-planner-test';
  END IF;
  SELECT id INTO STRICT ua FROM auth.users WHERE email = 'planner-a-vlastnik@example.invalid';
  SELECT id INTO STRICT ub FROM auth.users WHERE email = 'planner-b-tvorca@example.invalid';
  SELECT id INTO STRICT uc FROM auth.users WHERE email = 'planner-c-tim@example.invalid';
  SELECT id INTO STRICT ud FROM auth.users WHERE email = 'planner-d-analytik@example.invalid';
  IF EXISTS (SELECT 1 FROM public.workspace_members WHERE user_id IN (ua, ub, uc, ud)) THEN
    RAISE EXCEPTION 'Testovacie účty už majú členstvo';
  END IF;

  INSERT INTO public.workspaces(name) VALUES ('TEST · štyri roly (syntetické)') RETURNING id INTO w;
  INSERT INTO public.workspace_members(workspace_id, user_id, role) VALUES
    (w, ua, 'owner'), (w, ub, 'user'), (w, uc, 'member'), (w, ud, 'analyst');
  INSERT INTO public.profiles(workspace_id, id, auth_user_id, name, email, initials) VALUES
    (w, 1, ua, 'Test A · vlastník', 'planner-a-vlastnik@example.invalid', 'TA'),
    (w, 2, ub, 'Test B · tvorca', 'planner-b-tvorca@example.invalid', 'TB'),
    (w, 3, uc, 'Test C · tím', 'planner-c-tim@example.invalid', 'TC'),
    (w, 4, ud, 'Test D · analytik', 'planner-d-analytik@example.invalid', 'TD');
  INSERT INTO public.departments(workspace_id, id, name, color, sort_order) VALUES
    (w, 1, 'HR', '#F4B400', 1), (w, 2, 'Broker', '#0F9D58', 2),
    (w, 3, 'Produkt', '#4285F4', 3), (w, 4, 'Sportclinic', '#12B5CB', 4);
  INSERT INTO public.entities(workspace_id, id, name, sort_order) VALUES
    (w, 1, 'Entita Alfa (syntetická)', 1), (w, 2, 'Entita Beta (syntetická)', 2);

  INSERT INTO public.tasks(workspace_id, title, department_id, priority, status, note, created_by_user_id, shared_with_team)
    VALUES (w, 'SYN A · súkromná úloha', 1, 'Stredna', 'Dnes', 'SYN-POZNAMKA-A-SUKROMNA', ua, false) RETURNING id INTO t;
  INSERT INTO public.calendar_slots(workspace_id, task_id, day, start_hour, duration) VALUES (w, t, DATE '2026-12-14', 9, 1);
  INSERT INTO public.tasks(workspace_id, title, department_id, priority, status, note, created_by_user_id, shared_with_team)
    VALUES (w, 'SYN A · zdieľaná s tímom', 3, 'Vysoka', 'Robi sa', 'SYN-POZNAMKA-A-ZDIELANA', ua, true) RETURNING id INTO t;
  INSERT INTO public.calendar_slots(workspace_id, task_id, day, start_hour, duration) VALUES (w, t, DATE '2026-12-14', 10, 2);
  INSERT INTO public.tasks(workspace_id, title, department_id, entity_id, priority, status, note, created_by_user_id)
    VALUES (w, 'SYN B · Entita Alfa', 2, 1, 'Stredna', 'Dnes', 'SYN-POZNAMKA-B', ub) RETURNING id INTO t;
  INSERT INTO public.calendar_slots(workspace_id, task_id, day, start_hour, duration) VALUES (w, t, DATE '2026-12-15', 13, 1.5);
  INSERT INTO public.tasks(workspace_id, title, department_id, entity_id, priority, status, note, created_by_user_id)
    VALUES (w, 'SYN B · Entita Beta', 4, 2, 'Nizka', 'Backlog', 'SYN-POZNAMKA-B2', ub) RETURNING id INTO t;
  INSERT INTO public.calendar_slots(workspace_id, task_id, day, start_hour, duration) VALUES (w, t, DATE '2026-12-16', 14.5, 0.5);
  INSERT INTO public.tasks(workspace_id, title, department_id, priority, status, note, created_by_user_id)
    VALUES (w, 'SYN C · vlastná úloha', 1, 'Stredna', 'Dnes', 'SYN-POZNAMKA-C', uc) RETURNING id INTO t;
  INSERT INTO public.calendar_slots(workspace_id, task_id, day, start_hour, duration) VALUES (w, t, DATE '2026-12-15', 9, 1);
END $$;
