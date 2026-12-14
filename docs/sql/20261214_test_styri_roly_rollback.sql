-- AI Planner · TEST-only návrat migrácie 20261214_test_styri_roly.sql (ai-planner-test)
--   BEGIN; SET LOCAL app.ai_planner_target_ref = 'yqleboakzkowfxsmynfy'; \i tento súbor; COMMIT;
-- Zachová všetky riadky úloh a blokov (nové stĺpce sa odstránia, údaje v nich sa stratia: zdieľanie, verzia).
DO $$ BEGIN
  IF current_setting('app.ai_planner_target_ref', true) IS DISTINCT FROM 'yqleboakzkowfxsmynfy' THEN
    RAISE EXCEPTION 'Chýba potvrdenie testovacieho projektu ai-planner-test';
  END IF;
END $$;

REVOKE INSERT (workspace_id, title, department_id, entity_id, project_id, priority, status, due_date, note, checklist, shared_with_team) ON public.tasks FROM authenticated;
REVOKE UPDATE (title, department_id, entity_id, project_id, priority, status, due_date, note, checklist, shared_with_team, completed_at, archived_at, write_version) ON public.tasks FROM authenticated;
REVOKE INSERT (workspace_id, task_id, day, start_hour, duration) ON public.calendar_slots FROM authenticated;
REVOKE UPDATE (day, start_hour, duration, archived_at, write_version) ON public.calendar_slots FROM authenticated;

DROP FUNCTION public.report_summary(uuid, date, date);
DROP TRIGGER guard_task_write ON public.tasks;
DROP TRIGGER guard_slot_write ON public.calendar_slots;
DROP FUNCTION public.guard_task_write();
DROP FUNCTION public.guard_slot_write();
DROP POLICY calendar_slots_insert_writable ON public.calendar_slots;
DROP POLICY calendar_slots_update_writable ON public.calendar_slots;
DROP POLICY tasks_insert_own ON public.tasks;
DROP POLICY tasks_update_writable ON public.tasks;
DROP POLICY tasks_read_created ON public.tasks;
DROP FUNCTION public.can_write_task(uuid, uuid);

-- Pôvodná definícia čítania (stav baseline 2026-11-15).
CREATE OR REPLACE FUNCTION public.can_read_task(w uuid, task_key bigint)
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
  select
    public.current_workspace_role(w) is not null
    and (
      public.current_workspace_role(w) in ('owner', 'admin', 'analyst')
      or exists (
      select 1
      from public.tasks t
      where t.workspace_id = w
        and t.id = task_key
        and (
          t.created_by_user_id = (select auth.uid())
          or exists (
            select 1
            from public.task_assignees a
            join public.profiles p
              on p.workspace_id = a.workspace_id
             and p.id = a.profile_id
             and p.archived_at is null
            where a.workspace_id = w
              and a.task_id = task_key
              and p.auth_user_id = (select auth.uid())
              and a.archived_at is null
          )
        )
      )
    )
$function$;
GRANT EXECUTE ON FUNCTION public.can_read_task(uuid, bigint) TO PUBLIC;

ALTER TABLE public.calendar_slots DROP COLUMN write_version;
ALTER TABLE public.tasks DROP COLUMN write_version;
ALTER TABLE public.tasks DROP COLUMN shared_with_team;
ALTER TABLE public.tasks ALTER COLUMN created_by_user_id DROP DEFAULT;
ALTER TABLE public.tasks ALTER COLUMN id DROP DEFAULT;
ALTER TABLE public.calendar_slots ALTER COLUMN id DROP DEFAULT;
DROP SEQUENCE public.tasks_id_seq;
DROP SEQUENCE public.calendar_slots_id_seq;
DROP TABLE public.test_styri_roly_marker;
