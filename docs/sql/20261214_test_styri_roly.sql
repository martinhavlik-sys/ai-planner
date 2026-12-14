-- AI Planner · TEST-only migrácia pre štyri roly (ai-planner-test, ref yqleboakzkowfxsmynfy)
-- Schválil majiteľ 2026-12-14: súhrny pre analytika, zdieľanie pre tímový prehľad, zápis vlastných úloh.
-- NIKDY nespúšťať na ostrom projekte ai-planner. Spúšťa sa v jednej transakcii:
--   BEGIN; SET LOCAL app.ai_planner_target_ref = 'yqleboakzkowfxsmynfy'; \i tento súbor; COMMIT;
-- Návrat: 20261214_test_styri_roly_rollback.sql
--
-- Mapovanie rolí (workspace_members.role):
--   owner   = A · vlastník priestoru  – vlastné úlohy, správa priestoru, súhrnný report
--   user    = B · samostatný tvorca   – iba vlastné/pridelené úlohy
--   member  = C · tímový prehľad      – vlastné/pridelené + úlohy výslovne zdieľané s tímom (iba čítanie cudzích)
--   analyst = D · analytik            – žiadne riadky úloh; iba funkcia report_summary
--   admin   = bez zmeny správania (ako owner)

DO $$ BEGIN
  IF current_setting('app.ai_planner_target_ref', true) IS DISTINCT FROM 'yqleboakzkowfxsmynfy' THEN
    RAISE EXCEPTION 'Chýba potvrdenie testovacieho projektu ai-planner-test';
  END IF;
  IF to_regclass('public.test_styri_roly_marker') IS NOT NULL THEN
    RAISE EXCEPTION 'Migrácia už bola aplikovaná';
  END IF;
END $$;

-- Značka aplikovanej verzie (bez údajov používateľov).
CREATE TABLE public.test_styri_roly_marker (applied_at timestamptz NOT NULL DEFAULT now());
ALTER TABLE public.test_styri_roly_marker ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.test_styri_roly_marker FROM PUBLIC, anon, authenticated;
INSERT INTO public.test_styri_roly_marker DEFAULT VALUES;

LOCK TABLE public.tasks, public.calendar_slots IN SHARE ROW EXCLUSIVE MODE;

-- 1) Identifikátory pridelí databáza, nie klient.
CREATE SEQUENCE public.tasks_id_seq MINVALUE 1 MAXVALUE 9007199254740991 NO CYCLE;
SELECT setval('public.tasks_id_seq', COALESCE((SELECT max(id) FROM public.tasks), 0) + 1, false);
ALTER TABLE public.tasks ALTER COLUMN id SET DEFAULT nextval('public.tasks_id_seq');
CREATE SEQUENCE public.calendar_slots_id_seq MINVALUE 1 MAXVALUE 9007199254740991 NO CYCLE;
SELECT setval('public.calendar_slots_id_seq', COALESCE((SELECT max(id) FROM public.calendar_slots), 0) + 1, false);
ALTER TABLE public.calendar_slots ALTER COLUMN id SET DEFAULT nextval('public.calendar_slots_id_seq');
REVOKE ALL ON SEQUENCE public.tasks_id_seq, public.calendar_slots_id_seq FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SEQUENCE public.tasks_id_seq, public.calendar_slots_id_seq TO authenticated;

-- 2) Zdieľanie s tímom a verzia zápisu (ochrana pred prepísaním novších úprav).
ALTER TABLE public.tasks ALTER COLUMN created_by_user_id SET DEFAULT auth.uid();
ALTER TABLE public.tasks ADD COLUMN shared_with_team boolean NOT NULL DEFAULT false;
ALTER TABLE public.tasks ADD COLUMN write_version integer NOT NULL DEFAULT 1 CHECK (write_version > 0);
ALTER TABLE public.calendar_slots ADD COLUMN write_version integer NOT NULL DEFAULT 1 CHECK (write_version > 0);

-- 3) Čítanie riadkov: analytik už nečíta úlohy; member číta aj zdieľané.
CREATE OR REPLACE FUNCTION public.can_read_task(w uuid, task_key bigint)
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
  select coalesce(public.current_workspace_role(w) in ('owner','admin'), false)
    or (
      coalesce(public.current_workspace_role(w) in ('user','member'), false)
      and exists (
        select 1 from public.tasks t
        where t.workspace_id = w and t.id = task_key
          and (
            t.created_by_user_id = (select auth.uid())
            or (t.shared_with_team and public.current_workspace_role(w) = 'member')
            or exists (
              select 1 from public.task_assignees a
              join public.profiles p on p.workspace_id = a.workspace_id and p.id = a.profile_id and p.archived_at is null
              where a.workspace_id = w and a.task_id = task_key
                and p.auth_user_id = (select auth.uid()) and a.archived_at is null
            )
          )
      )
    )
$function$;

-- Priamy predikát, aby INSERT ... RETURNING videl práve vytvorený riadok.
CREATE POLICY tasks_read_created ON public.tasks FOR SELECT TO authenticated USING (
  created_by_user_id = (select auth.uid())
  AND coalesce(public.current_workspace_role(workspace_id) in ('owner','admin','user','member'), false)
);

-- 4) Kto smie zapisovať úlohu: autor; owner/admin akúkoľvek v priestore. Analytik nikdy.
CREATE FUNCTION public.can_write_task(w uuid, author uuid)
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
  select (select auth.uid()) is not null
    and exists (select 1 from public.workspaces x where x.id = w and x.archived_at is null)
    and (
      coalesce(public.current_workspace_role(w) in ('owner','admin'), false)
      or (coalesce(public.current_workspace_role(w) in ('user','member'), false) and author = (select auth.uid()))
    )
$function$;
REVOKE ALL ON FUNCTION public.can_write_task(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_write_task(uuid, uuid) TO authenticated;

CREATE POLICY tasks_insert_own ON public.tasks FOR INSERT TO authenticated WITH CHECK (
  created_by_user_id = (select auth.uid()) AND public.can_write_task(workspace_id, created_by_user_id)
);
CREATE POLICY tasks_update_writable ON public.tasks FOR UPDATE TO authenticated
  USING (public.can_write_task(workspace_id, created_by_user_id))
  WITH CHECK (public.can_write_task(workspace_id, created_by_user_id));

CREATE POLICY calendar_slots_insert_writable ON public.calendar_slots FOR INSERT TO authenticated WITH CHECK (
  exists (select 1 from public.tasks t where t.workspace_id = calendar_slots.workspace_id and t.id = calendar_slots.task_id
          and public.can_write_task(t.workspace_id, t.created_by_user_id))
);
CREATE POLICY calendar_slots_update_writable ON public.calendar_slots FOR UPDATE TO authenticated
  USING (exists (select 1 from public.tasks t where t.workspace_id = calendar_slots.workspace_id and t.id = calendar_slots.task_id
          and public.can_write_task(t.workspace_id, t.created_by_user_id)))
  WITH CHECK (exists (select 1 from public.tasks t where t.workspace_id = calendar_slots.workspace_id and t.id = calendar_slots.task_id
          and public.can_write_task(t.workspace_id, t.created_by_user_id)));
-- DELETE zostáva zakázané; odstránenie = archived_at.

-- 5) Strážca: nemenná identita, autor iba z JWT, zdieľanie mení iba autor, verzia +1.
CREATE FUNCTION public.guard_task_write() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path TO ''
AS $function$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Vyžaduje sa prihlásenie'; END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.created_by_user_id IS DISTINCT FROM auth.uid() OR NEW.write_version <> 1 THEN
      RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Neplatný autor alebo verzia';
    END IF;
  ELSE
    IF ROW(NEW.workspace_id, NEW.id, NEW.created_by_user_id, NEW.created_at) IS DISTINCT FROM ROW(OLD.workspace_id, OLD.id, OLD.created_by_user_id, OLD.created_at) THEN
      RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Identita úlohy je nemenná';
    END IF;
    IF NEW.shared_with_team IS DISTINCT FROM OLD.shared_with_team AND OLD.created_by_user_id IS DISTINCT FROM auth.uid() THEN
      RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Zdieľanie mení iba autor úlohy';
    END IF;
    IF NEW.write_version::bigint <> OLD.write_version::bigint + 1 THEN
      RAISE EXCEPTION USING ERRCODE = '40001', MESSAGE = 'Úloha sa medzičasom zmenila';
    END IF;
  END IF;
  RETURN NEW;
END $function$;
REVOKE ALL ON FUNCTION public.guard_task_write() FROM PUBLIC, anon, authenticated;
-- Spúšťa sa iba pre klientske zápisy (rola authenticated); servisné skripty nie sú blokované.
CREATE TRIGGER guard_task_write BEFORE INSERT OR UPDATE ON public.tasks
  FOR EACH ROW WHEN (current_user = 'authenticated') EXECUTE FUNCTION public.guard_task_write();

CREATE FUNCTION public.guard_slot_write() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path TO ''
AS $function$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Vyžaduje sa prihlásenie'; END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.write_version <> 1 THEN RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Neplatná verzia'; END IF;
  ELSE
    IF ROW(NEW.workspace_id, NEW.id, NEW.task_id, NEW.created_at) IS DISTINCT FROM ROW(OLD.workspace_id, OLD.id, OLD.task_id, OLD.created_at) THEN
      RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Blok nemožno presunúť k inej úlohe';
    END IF;
    IF NEW.write_version::bigint <> OLD.write_version::bigint + 1 THEN
      RAISE EXCEPTION USING ERRCODE = '40001', MESSAGE = 'Blok sa medzičasom zmenil';
    END IF;
  END IF;
  RETURN NEW;
END $function$;
REVOKE ALL ON FUNCTION public.guard_slot_write() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER guard_slot_write BEFORE INSERT OR UPDATE ON public.calendar_slots
  FOR EACH ROW WHEN (current_user = 'authenticated') EXECUTE FUNCTION public.guard_slot_write();

-- 6) Stĺpcové granty: klient neurčuje ID, autora, priestor pri úprave ani časové pečiatky.
GRANT INSERT (workspace_id, title, department_id, entity_id, project_id, priority, status, due_date, note, checklist, shared_with_team)
  ON public.tasks TO authenticated;
GRANT UPDATE (title, department_id, entity_id, project_id, priority, status, due_date, note, checklist, shared_with_team,
  completed_at, archived_at, write_version) ON public.tasks TO authenticated;
GRANT INSERT (workspace_id, task_id, day, start_hour, duration) ON public.calendar_slots TO authenticated;
GRANT UPDATE (day, start_hour, duration, archived_at, write_version) ON public.calendar_slots TO authenticated;

-- 7) Súhrnný report: iba počty a plánované hodiny podľa oddelenia. Žiadne názvy ani detaily úloh.
CREATE FUNCTION public.report_summary(w uuid, date_from date, date_to date)
 RETURNS TABLE(department_id bigint, department_name text, department_color text, task_count bigint, planned_hours numeric, completed_task_count bigint)
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
BEGIN
  IF coalesce(public.current_workspace_role(w) in ('owner','admin','analyst'), false) IS NOT TRUE THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Report nie je pre tento účet povolený';
  END IF;
  IF date_from IS NULL OR date_to IS NULL OR date_to < date_from OR date_to - date_from > 400 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Neplatné obdobie';
  END IF;
  RETURN QUERY
    select d.id, coalesce(d.name, 'Bez oddelenia'), coalesce(d.color, '#9AA0A6'),
           count(distinct t.id), coalesce(sum(s.duration), 0)::numeric,
           count(distinct t.id) filter (where t.completed_at is not null)
    from public.calendar_slots s
    join public.tasks t on t.workspace_id = s.workspace_id and t.id = s.task_id
    left join public.departments d on d.workspace_id = t.workspace_id and d.id = t.department_id
    where s.workspace_id = w and s.archived_at is null and t.archived_at is null
      and s.day between date_from and date_to
    group by d.id, d.name, d.color
    order by 2;
END $function$;
REVOKE ALL ON FUNCTION public.report_summary(uuid, date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.report_summary(uuid, date, date) TO authenticated;

-- Pomocné funkcie nie sú voľne volateľné anonymom.
REVOKE EXECUTE ON FUNCTION public.can_read_task(uuid, bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_read_task(uuid, bigint) TO authenticated;
