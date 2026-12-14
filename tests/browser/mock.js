(() => {
  const W = 'w1', users = { a: ['ua', 'owner'], b: ['ub', 'user'], c: ['uc', 'member'], d: ['ud', 'analyst'] };
  const today = new Date(); const iso = d => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
  const day = n => { const d = new Date(today); d.setDate(d.getDate() + n); return iso(d); };
  const deps = [{ id: 1, name: 'HR', color: '#F4B400' }, { id: 2, name: 'Broker', color: '#0F9D58' }, { id: 3, name: 'Produkt', color: '#4285F4' }, { id: 4, name: 'Sportclinic', color: '#12B5CB' }];
  const ents = [{ id: 1, name: 'Entita Alfa (syntetická)' }, { id: 2, name: 'Entita Beta (syntetická)' }];
  let tasks = [
    { id: 1, title: 'SYN A · súkromná úloha', department_id: 1, entity_id: null, status: 'Dnes', priority: 'Stredna', due_date: null, note: 'Poznámka A', checklist: [{ id: 1, text: 'Pripraviť podklady', done: true }, { id: 2, text: 'Odoslať', done: false }], shared_with_team: false, created_by_user_id: 'ua', completed_at: null, write_version: 1 },
    { id: 2, title: 'SYN A · zdieľaná s tímom', department_id: 3, entity_id: 1, status: 'Robi sa', priority: 'Vysoka', due_date: day(5), note: '', checklist: [], shared_with_team: true, created_by_user_id: 'ua', completed_at: null, write_version: 1 },
    { id: 3, title: 'SYN B · Entita Alfa', department_id: 2, entity_id: 1, status: 'Dnes', priority: 'Stredna', due_date: null, note: '', checklist: [], shared_with_team: false, created_by_user_id: 'ub', completed_at: null, write_version: 1 },
    { id: 4, title: 'SYN B · Entita Beta', department_id: 4, entity_id: 2, status: 'Hotovo', priority: 'Nizka', due_date: null, note: '', checklist: [], shared_with_team: false, created_by_user_id: 'ub', completed_at: day(0), write_version: 1 },
    { id: 5, title: 'SYN C · vlastná úloha', department_id: 1, entity_id: null, status: 'Dnes', priority: 'Stredna', due_date: null, note: '', checklist: [], shared_with_team: false, created_by_user_id: 'uc', completed_at: null, write_version: 1 },
    { id: 6, title: 'SYN A · neplánovaná', department_id: 3, entity_id: null, status: 'Backlog', priority: 'Nizka', due_date: null, note: '', checklist: [], shared_with_team: false, created_by_user_id: 'ua', completed_at: null, write_version: 1 },
  ];
  let slots = [
    { id: 1, task_id: 1, day: day(0), start_hour: 9, duration: 1, write_version: 1 },
    { id: 2, task_id: 2, day: day(0), start_hour: 10, duration: 2, write_version: 1 },
    { id: 3, task_id: 3, day: day(1), start_hour: 13, duration: 1.5, write_version: 1 },
    { id: 4, task_id: 4, day: day(0), start_hour: 14.5, duration: 0.5, write_version: 1 },
    { id: 5, task_id: 5, day: day(0), start_hour: 9.5, duration: 1, write_version: 1 },
  ];
  let next = 100;
  const tokens = {}; let tok = 0; window.__mock = { expired: new Set(), refreshes: 0, failRefresh: false, dropAfterCommit: null, failSlotPost: false };
  let current = null;
  const issue = k => { const t = `t-${k}-${++tok}`; tokens[t] = k; return t; };
  const me = () => { const k = tokens[current]; return k ? { id: users[k][0], role: users[k][1] } : null; };
  window.__expireToken = () => { const s = JSON.parse(sessionStorage.getItem('ai-planner-cloud-session-v1')); window.__mock.expired.add(s.accessToken); };
  window.__bump = (id, patch) => { const t = tasks.find(t => t.id === id); Object.assign(t, patch); t.write_version++; };
  window.__tasks = () => tasks;
  const visible = t => { const u = me(); if (!u) return false; if (u.role === 'owner') return true; if (u.role === 'analyst') return false; return t.created_by_user_id === u.id || (u.role === 'member' && t.shared_with_team); };
  const canW = t => { const u = me(); return u && (u.role === 'owner' || (['user','member'].includes(u.role) && t.created_by_user_id === u.id)); };
  const ok = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
  const qp = url => Object.fromEntries([...new URL(url).searchParams].map(([k, v]) => [k, v.replace(/^eq\./, '')]));
  window.__mockLog = [];
  window.fetch = async (input, init = {}) => {
    const url = String(input), m = init.method || 'GET', body = init.body ? JSON.parse(init.body) : null, p = qp(url);
    window.__mockLog.push(m + ' ' + url.replace(/^https:\/\/[^/]+/, ''));
    if (window.__mock.offline) throw new TypeError('Failed to fetch');
    await new Promise(r => setTimeout(r, 60));
    if (url.includes('/auth/v1/token')) {
      if (body.refresh_token) {
        window.__mock.refreshes++;
        const k = body.refresh_token.slice(2);
        if (window.__mock.failRefresh || !users[k]) return ok({ error: 'invalid_grant', error_description: 'Invalid Refresh Token' }, 400);
        return ok({ access_token: issue(k), refresh_token: 'r-' + k, expires_in: 3600, user: { id: users[k][0], email: `planner-${k}@example.invalid` } });
      }
      const k = (body.email.match(/planner-(\w)/) || [])[1]; if (!users[k] || body.password !== 'x') return ok({ error: 'invalid_grant' }, 400);
      return ok({ access_token: issue(k), refresh_token: 'r-' + k, expires_in: 3600, user: { id: users[k][0], email: body.email } });
    }
    current = (init.headers?.Authorization || '').replace('Bearer ', '');
    if (url.includes('/rest/v1/') && (window.__mock.expired.has(current) || !tokens[current])) return ok({ code: 'PGRST303', message: 'JWT expired' }, 401);
    if (url.includes('/auth/v1/logout')) return new Response(null, { status: 204 });
    if (url.includes('/workspace_members')) return ok([{ workspace_id: W, role: me().role }]);
    if (url.includes('/workspaces')) return ok([{ id: W, name: 'TEST · štyri roly (syntetické)' }]);
    if (url.includes('/departments')) return ok(deps);
    if (url.includes('/entities')) return ok(ents);
    if (url.includes('/rpc/report_summary')) {
      if (!['owner','analyst'].includes(me().role)) return ok({ code: '42501', message: 'Report nie je povolený' }, 403);
      return ok(deps.map(d => { const ts = tasks.filter(t => t.department_id === d.id); const ss = slots.filter(s => ts.some(t => t.id === s.task_id) && s.day >= body.date_from && s.day <= body.date_to);
        return { department_id: d.id, department_name: d.name, department_color: d.color, task_count: new Set(ss.map(s => s.task_id)).size, planned_hours: ss.reduce((n, s) => n + s.duration, 0), completed_task_count: ts.filter(t => t.completed_at && ss.some(s => s.task_id === t.id)).length }; }).filter(r => r.task_count));
    }
    if (url.includes('/rest/v1/tasks')) {
      if (m === 'GET') return ok(tasks.filter(visible).filter(t => !t.archived_at));
      if (m === 'POST') { if (me().role === 'analyst') return ok({ code: '42501' }, 403); const t = { id: next++, entity_id: null, department_id: null, due_date: null, note: '', checklist: [], shared_with_team: false, completed_at: null, ...body, created_by_user_id: me().id, write_version: 1 }; tasks.push(t);
        if (window.__mock.dropAfterCommit === 'tasks') { window.__mock.dropAfterCommit = null; throw new TypeError('Failed to fetch'); }
        return ok([t], 201); }
      if (m === 'PATCH') { const t = tasks.find(t => t.id === Number(p.id)); if (!t || !visible(t) || !canW(t) || (p.write_version && Number(p.write_version) !== t.write_version)) return ok([]);
        if (body.write_version !== undefined && body.write_version !== t.write_version + 1) return ok({ code: '40001', message: 'Úloha sa medzičasom zmenila' }, 409);
        Object.assign(t, body); return ok([t]); }
    }
    if (url.includes('/rest/v1/calendar_slots')) {
      if (m === 'GET') return ok(slots.filter(s => !s.archived_at && visible(tasks.find(t => t.id === s.task_id))));
      if (m === 'POST') { if (window.__mock.failSlotPost) { window.__mock.failSlotPost = false; return ok({ code: 'XX000', message: 'boom' }, 500); }
        const t = tasks.find(t => t.id === body.task_id); if (!t || !canW(t)) return ok({ code: '42501' }, 403); const s = { id: next++, ...body, write_version: 1 }; slots.push(s); return ok([s], 201); }
      if (m === 'PATCH') { const s = slots.find(s => s.id === Number(p.id)); const t = s && tasks.find(t => t.id === s.task_id); if (!s || !canW(t) || (p.write_version && Number(p.write_version) !== s.write_version)) return ok([]); Object.assign(s, body); return ok([s]); }
    }
    return ok({ message: 'mock: neznáma cesta ' + url }, 404);
  };
})();
