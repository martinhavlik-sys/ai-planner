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
  // Bratislava je v decembri UTC+1: 08:07Z = 9:07 miestneho času, bez ohľadu na pásmo zariadenia.
  assert.deepEqual(L.nextHalfHour(new Date(Date.UTC(2026, 11, 14, 8, 7))), { day: '2026-12-14', startHour: 9.5 });
  assert.deepEqual(L.nextHalfHour(new Date(Date.UTC(2026, 11, 14, 8, 30))), { day: '2026-12-14', startHour: 10 });
  assert.deepEqual(L.nextHalfHour(new Date(Date.UTC(2026, 11, 14, 22, 40))), { day: '2026-12-15', startHour: 6 });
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

test('časové pásmo tímu a prechod na letný čas', () => {
  // 23:30Z 14. 12. je v Bratislave už 15. 12. 00:30
  assert.deepEqual(L.zonedNow(new Date(Date.UTC(2026, 11, 14, 23, 30))), { day: '2026-12-15', hour: 0.5 });
  // letný čas: 28. 3. 2027 o 02:00 skočí na 03:00 (01:30Z = 03:30 SELČ)
  assert.deepEqual(L.zonedNow(new Date(Date.UTC(2027, 2, 28, 0, 30))), { day: '2027-03-28', hour: 1.5 });
  assert.deepEqual(L.zonedNow(new Date(Date.UTC(2027, 2, 28, 1, 30))), { day: '2027-03-28', hour: 3.5 });
  // zimný čas: 31. 10. 2027 o 03:00 späť na 02:00
  assert.deepEqual(L.zonedNow(new Date(Date.UTC(2027, 9, 31, 0, 30))), { day: '2027-10-31', hour: 2.5 });
  assert.deepEqual(L.zonedNow(new Date(Date.UTC(2027, 9, 31, 1, 30))), { day: '2027-10-31', hour: 2.5 });
  // dátumová aritmetika cez prechody nestratí ani nezdvojí deň
  assert.equal(L.addDays('2027-03-27', 1), '2027-03-28'); assert.equal(L.addDays('2027-03-28', 1), '2027-03-29');
  assert.equal(L.addDays('2027-10-30', 2), '2027-11-01');
  assert.deepEqual(L.rangeDays('2027-03-29', '7'), ['2027-03-29', '2027-03-30', '2027-03-31', '2027-04-01', '2027-04-02', '2027-04-03', '2027-04-04']);
  assert.equal(L.mondayOf('2027-03-28'), '2027-03-22');
  assert.equal(L.shiftAnchor('2027-10-31', '1', 1), '2027-11-01');
});

test('konflikt: zlúčenie mojich a cudzích zmien', () => {
  const base = { title: 'A', day: '2026-12-14', start: '09:00', duration: 1, departmentId: 1, entityId: null, status: 'Dnes', priority: 'Stredna', dueDate: '', note: 'x', sharedWithTeam: false, checklist: [] };
  const latest = { ...base, status: 'Caka', start: '10:00' };     // kolega zmenil stav a čas
  const mine = { ...base, note: 'moja' };                          // ja poznámku
  const { merged, mineChanged } = L.mergeDraft(latest, mine, base);
  assert.equal(merged.status, 'Caka'); assert.equal(merged.start, '10:00'); assert.equal(merged.note, 'moja');
  assert.deepEqual(mineChanged, ['poznámka']);
  assert.deepEqual(L.changedFields(base, latest), ['pracovný blok', 'stav']);
  // to isté pole: platí moja hodnota (vedomá voľba)
  assert.equal(L.mergeDraft({ ...base, note: 'kolega' }, mine, base).merged.note, 'moja');
});
