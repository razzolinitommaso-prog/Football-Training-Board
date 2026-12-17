const assert = require("node:assert/strict");

module.exports = async ({ pg, base, call }) => {
  await pg.exec(`
    UPDATE teams SET training_schedule = '[{"day":"Martedì","startTime":"17:30","endTime":"19:00"},{"day":"Mercoledì","startTime":"17:30","endTime":"19:00"}]' WHERE id = 11;
    UPDATE teams SET training_schedule = '[{"day":"Martedì","startTime":"17:30","endTime":"19:00","jointTeamId":11}]' WHERE id = 12;
    INSERT INTO training_sessions(id,club_id,team_id,title,scheduled_at,status,session_kind)
    VALUES (501,1,11,'Congiunta','2026-12-08T16:30:00Z','scheduled','regular'),
           (502,1,11,'Fuori periodo','2026-12-10T16:30:00Z','scheduled','regular'),
           (503,2,22,'Altro club','2026-12-08T16:30:00Z','scheduled','regular');
  `);
  async function send(role, body) {
    const response = await fetch(base + "/training-calendar-overrides/closure", {
      method: "POST",
      headers: { "content-type": "application/json", "x-role": role },
      body: JSON.stringify(body),
    });
    return { status: response.status, data: await response.json() };
  }
  assert.equal((await send("secretary", { from: "2026-02-31", to: "2026-03-05", reason: "Test", teamIds: [11] })).status, 400);
  const body = { from: "2026-12-08", to: "2026-12-09", reason: "Chiusura di prova", teamIds: [11, 12] };
  assert.equal((await send("coach", body)).status, 403);
  assert.equal((await send("secretary", { ...body, teamIds: [22] })).status, 403);
  const partial = await send("sporting_director", { ...body, teamIds: [12] });
  assert.equal(partial.status, 200, JSON.stringify(partial.data));
  assert.equal(partial.data.preview.length, 2);
  assert.deepEqual(partial.data.preview[0].participants, [11, 12]);
  const preview = await send("secretary", body);
  assert.equal(preview.status, 200, JSON.stringify(preview.data));
  assert.deepEqual(preview.data.preview.map(item => item.date), ["2026-12-08", "2026-12-09"]);
  assert.equal((await pg.query("SELECT id FROM training_calendar_overrides")).rows.length, 0);
  assert.equal((await send("secretary", { ...body, reason: "Modificato", confirmation: preview.data.signature })).status, 409);
  const saved = await send("secretary", { ...body, confirmation: preview.data.signature });
  assert.deepEqual(saved, { status: 200, data: { count: 2 } });
  const calendar = await call("/training-calendar-overrides?section=scuola_calcio&from=2026-12-08&to=2026-12-09", { "x-role": "sporting_director" });
  assert.equal(calendar.status, 200);
  assert.equal(calendar.data.filter(item => item.status === "cancelled").length, 2);
  const sessions = await pg.query("SELECT status FROM training_sessions WHERE id >= 501 ORDER BY id");
  assert.deepEqual(sessions.rows.map(row => row.status), ["cancelled", "scheduled", "scheduled"]);
  assert.equal((await send("secretary", { ...body, confirmation: preview.data.signature })).status, 409);
  assert.equal((await pg.query("SELECT id FROM club_notifications")).rows.length, 1);
  const familyDate = new Date(Date.now() + 8 * 86400000).toISOString().slice(0, 10);
  const familyBody = { ...body, from: familyDate, to: familyDate };
  const weekday = ["Domenica", "Lunedì", "Martedì", "Mercoledì", "Giovedì", "Venerdì", "Sabato"][new Date(familyDate).getUTCDay()];
  await pg.query("UPDATE teams SET training_schedule=$1::jsonb WHERE id=11", [JSON.stringify([{ day:weekday, startTime:"17:30", endTime:"19:00" }])]);
  const familyPreview = await send("secretary", familyBody);
  assert.equal((await send("secretary", { ...familyBody, confirmation:familyPreview.data.signature })).status, 200);
  const nextDate = new Date(Date.parse(familyDate + "T12:00:00Z") + 7 * 86400000).toISOString().slice(0, 10);
  await pg.query(
    "INSERT INTO training_sessions(id,club_id,team_id,title,scheduled_at,status,session_kind,objectives) VALUES (504,1,11,'Allenamento da preparare',($1::date + time '17:30') AT TIME ZONE 'Europe/Rome','scheduled','regular','goal1:motor')",
    [nextDate],
  );
  const familyCalendar = await call("/parent/training");
  const planned = familyCalendar.data.find(item => item.date === nextDate);
  assert.equal(planned.title, "Allenamento");
  assert.equal(planned.trainingType, "Motorio e coordinativo");
  assert.ok(familyCalendar.data.some(item => item.date > nextDate && item.trainingType === null));
  assert.equal(familyCalendar.status, 200, JSON.stringify(familyCalendar.data));
  const training = familyCalendar.data.filter(item => item.date === familyDate);
  assert.equal(training.length, 1);
  assert.equal(training[0].status, "cancelled");
  assert.equal(training[0].changeReason, "Chiusura di prova");
  const managerCalendar = await call("/dirigenti/overview?teamId=11", { "x-role": "team_manager" });
  assert.equal(managerCalendar.status, 200);
  assert.equal(managerCalendar.data.trainingCalendar.changes.find(change => change.originalDate === familyDate)?.notes, "Chiusura di prova");
  assert.equal(training[0].parentAvailabilityLocked, true);
  assert.ok(familyCalendar.data.some(item => item.date > familyDate && item.status !== "cancelled"));
  const movedDate = new Date(Date.parse(nextDate + "T12:00:00Z") + 7 * 86400000).toISOString().slice(0, 10);
  const destination = new Date(Date.parse(movedDate + "T12:00:00Z") + 86400000).toISOString().slice(0, 10);
  await pg.query(
    "INSERT INTO training_calendar_overrides(club_id,team_id,original_date,original_start_time,original_end_time,status,new_date,new_start_time,new_end_time,notes) VALUES(1,11,$1,'17:30','19:00','moved',$2,'16:00','17:30','Allerta arancione')",
    [movedDate, destination],
  );
  const moved = (await call("/parent/training")).data;
  assert.equal(moved.find(item => item.date === movedDate)?.status, "relocated");
  assert.equal(moved.find(item => item.date === movedDate)?.changeReason, "Allerta arancione");
  assert.equal(moved.find(item => item.date === destination)?.startTime, "16:00");
  async function restore(role,slot) {
    return fetch(base + "/training-calendar-overrides", {
      method:"POST", headers:{ "content-type":"application/json","x-role":role },
      body:JSON.stringify({ restoreCancelled:true, ...slot }),
    });
  }
  const firstSlot = { teamId:11, originalDate:"2026-12-08", originalStartTime:"17:30", originalEndTime:"19:00", status:"note" };
  assert.equal((await restore("coach",firstSlot)).status,403);
  const reopened = await restore("secretary",firstSlot);
  assert.equal(reopened.status,201,await reopened.clone().text());
  assert.equal((await pg.query("SELECT status FROM training_sessions WHERE id=501")).rows[0].status,"scheduled");
  assert.equal((await restore("secretary",firstSlot)).status,409);
  const stillCancelled = (await call("/training-calendar-overrides?section=scuola_calcio&from=2026-12-08&to=2026-12-09", { "x-role":"secretary" })).data;
  assert.equal(stillCancelled.filter(row => row.status === "cancelled").length,1);
  await pg.query(
    "INSERT INTO training_sessions(id,club_id,team_id,title,scheduled_at,status,session_kind,duration_minutes) VALUES (505,1,11,'Preparata',($1::date + time '17:30') AT TIME ZONE 'Europe/Rome','cancelled','regular',90)",
    [familyDate],
  );
  const movedRestore = await restore("sporting_director",{
    teamId:11, originalDate:familyDate, originalStartTime:"17:30", originalEndTime:"19:00",
    status:"moved", newDate:familyDate, newStartTime:"16:00", newEndTime:"17:00",
  });
  assert.equal(movedRestore.status,201,await movedRestore.clone().text());
  const restoredSession = (await pg.query("SELECT status,duration_minutes FROM training_sessions WHERE id=505")).rows[0];
  assert.deepEqual(restoredSession,{ status:"scheduled",duration_minutes:60 });
  const restoredFamily = (await call("/parent/training")).data.filter(item => item.date === familyDate);
  assert.ok(restoredFamily.some(item => item.status !== "cancelled" && item.startTime === "16:00"));
  console.log("PASS training closure: permission, preview, period, shared teams, atomic save, and safe retry");
};
