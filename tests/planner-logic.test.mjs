import test from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../app/planner/logic.ts';

test('čas sa zobrazuje celý', () => {
  assert.equal(L.timeLabel(16), '16:00');
  assert.equal(L.timeLabel(16.5), '16:30');
  assert.equal(L.timeLabel(9), '09:00');
  assert.equal(L.parseTime('16:30'), 16.5);
  assert.equal(L.parseTime('25:00'), null);
});

test('+ predvyplní najbližší nasledujúci polhodinový čas', () => {
  assert.deepEqual(L.nextHalfHour(new Date(2026, 11, 14, 9, 7)), { day: '2026-12-14', startHour: 9.5 });
  assert.deepEqual(L.nextHalfHour(new Date(2026, 11, 14, 9, 30)), { day: '2026-12-14', startHour: 10 });
  assert.deepEqual(L.nextHalfHour(new Date(2026, 11, 14, 23, 40)), { day: '2026-12-15', startHour: 6 });
});

test('presun zarovná na 30 minút a nemení trvanie', () => {
  assert.equal(L.snapStart(10.2, 1), 10);
  assert.equal(L.snapStart(10.3, 1), 10.5);
  assert.equal(L.snapStart(23.4, 2), 22);
  assert.equal(L.hourAtRatio(0.5), 14);
});

test('rozsahy: 1 deň od kotvy, 5 dní od pondelka', () => {
  assert.deepEqual(L.rangeDays('2026-12-16', '1'), ['2026-12-16']);
  assert.deepEqual(L.rangeDays('2026-12-16', '5'), ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18']);
  assert.equal(L.shiftAnchor('2026-12-16', '3', 1), '2026-12-19');
  assert.equal(L.shiftAnchor('2026-12-16', '5', -1), '2026-12-09');
});

test('prekrývajúce sa bloky dostanú stĺpce', () => {
  const out = L.layoutDay([{ startHour: 9, duration: 2 }, { startHour: 10, duration: 1 }, { startHour: 12, duration: 1 }]);
  assert.deepEqual(out.map(o => [o.item.startHour, o.column, o.columns]), [[9, 0, 2], [10, 1, 2], [12, 0, 1]]);
});

test('oprávnenia v UI zodpovedajú RLS', () => {
  assert.equal(L.canWrite({ createdBy: 'a' }, 'b', 'owner'), true);
  assert.equal(L.canWrite({ createdBy: 'a' }, 'b', 'member'), false);
  assert.equal(L.canWrite({ createdBy: 'b' }, 'b', 'user'), true);
  assert.equal(L.canWrite({ createdBy: 'b' }, 'b', 'analyst'), false);
  assert.equal(L.canCreate('analyst'), false);
});

const task = (id, dep, status = 'Dnes', title = `U${id}`) => ({ id, title, departmentId: dep, entityId: null, status, priority: 'Stredna', dueDate: null, note: '', checklist: [], sharedWithTeam: false, createdBy: 'a', completedAt: null, writeVersion: 1 });
test('report ako agenda: oddelenie → úlohy, súčty, Len dokončené', () => {
  const deps = [{ id: 1, name: 'HR', color: '#F4B400' }, { id: 2, name: 'Broker', color: '#0F9D58' }];
  const tasks = [task(1, 1), task(2, 1, 'Hotovo'), task(3, 2), task(4, 2)];
  const slots = [{ id: 1, taskId: 1, day: '2026-12-14', startHour: 9, duration: 1, writeVersion: 1 }, { id: 2, taskId: 1, day: '2026-12-15', startHour: 9, duration: 0.5, writeVersion: 1 },
    { id: 3, taskId: 2, day: '2026-12-14', startHour: 9, duration: 2, writeVersion: 1 }, { id: 4, taskId: 3, day: '2027-01-02', startHour: 9, duration: 3, writeVersion: 1 }];
  const r = L.buildAgenda(tasks, slots, deps, '2026-12-01', '2026-12-31');
  assert.equal(r.total, 3.5); assert.equal(r.taskCount, 2);
  assert.deepEqual(r.groups.map(g => [g.name, g.hours, g.tasks.map(t => t.task.id)]), [['HR', 3.5, [2, 1]]]);
  assert.equal(L.buildAgenda(tasks, slots, deps, '2026-12-01', '2026-12-31', { onlyCompleted: true }).total, 2);
});

test('prstencový graf a validácia formulára', () => {
  const arcs = L.donutArcs([{ value: 1, color: '#000', label: 'a' }, { value: 3, color: '#fff', label: 'b' }]);
  assert.equal(arcs.length, 2); assert.equal(arcs[1].share, 0.75);
  const d = { title: 'Test', day: '2026-12-14', start: '16:00', duration: 0.5, departmentId: null, entityId: null, status: 'Dnes', priority: 'Stredna', dueDate: '', note: '', sharedWithTeam: false, checklist: [] };
  assert.equal(L.validateDraft(d), '');
  assert.match(L.validateDraft({ ...d, title: ' ' }), /predmet/);
  assert.match(L.validateDraft({ ...d, start: '16' }), /16:00/);
  assert.equal(L.validateDraft({ ...d, day: '', start: '' }), '');
  assert.equal(L.sameDraft(d, { ...d }), true);
});
