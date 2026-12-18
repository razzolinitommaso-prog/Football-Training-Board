const assert = require("node:assert/strict");

module.exports = async ({ pg, base, call }) => {
  const request = "/player-event-requests";
  const primary = { "x-role": "coach", "x-user": "1" };
  const supplemental = { "x-role": "coach", "x-user": "2" };
  const reviewer = { "x-role": "technical_director", "x-user": "1" };
  const requesterAsDt = { ...reviewer, "x-user": "2" };
  const titles = async headers => (await call("/club/notifications", headers)).data.map(row => row.title);
  const send = async (path, method, headers, body) => {
    const response = await fetch(base + path, { method, headers: { ...headers, "Content-Type": "application/json" }, body: JSON.stringify(body) });
    return { status: response.status, text: await response.text() };
  };
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + 3);
  const day = date.toISOString().slice(0, 10);
  date.setUTCDate(date.getUTCDate() + 1);
  const following = date.toISOString().slice(0, 10);
  await pg.exec(`
    UPDATE players SET notes='[FTB_PLAYER_META]{"supplementalTeamId":12}', date_of_birth='2020-04-04' WHERE id=101;
    UPDATE teams SET coach_id=1 WHERE id=11;
    UPDATE teams SET coach_id=2 WHERE id=12;
    INSERT INTO training_sessions (id,club_id,team_id,title,scheduled_at,duration_minutes,status) VALUES
      (9101,1,11,'Appello principale','${day}T08:00:00Z',60,'planned'),
      (9102,1,12,'Appello supplementare','${day}T08:00:00Z',60,'planned');
    INSERT INTO matches (id,club_id,team_id,opponent,date) VALUES
      (9101,1,11,'Prima gara','${day}T14:00:00Z'),
      (9102,1,12,'Altra gara','${day}T10:00:00Z'),
      (9103,1,11,'Giorno successivo','${following}T14:00:00Z');
  `);
  const invalidRequest = await send(request, "POST", primary, { kind:"match", eventId:9102, playerId:101 });
  assert.equal(invalidRequest.status, 409, invalidRequest.text);
  const created = await send(request, "POST", supplemental, { kind:"match", eventId:9102, playerId:101 });
  assert.equal(created.status, 201, created.text);
  assert.ok((await titles(reviewer)).includes("Richiesta giocatore da approvare"));
  const ownRequestAsDt = (await call("/club/notifications", requesterAsDt)).data.find(row => row.title === "Richiesta giocatore da approvare");
  assert.equal(ownRequestAsDt?.isSent, false);
  assert.equal((await send(request + "/" + JSON.parse(created.text).id, "PATCH", requesterAsDt, { state:"approved" })).status, 409);
  assert.ok(!(await titles(supplemental)).includes("Richiesta giocatore da approvare"));
  const id = JSON.parse(created.text).id;
  assert.equal((await send(request + "/" + id, "PATCH", supplemental, { state:"approved" })).status, 403);
  const path = "/matches/9101/player-event-context";
  assert.deepEqual((await call(path, primary)).data, []);
  const approved = await send(request + "/" + id, "PATCH", reviewer, { state:"approved" });
  assert.equal(approved.status, 200, approved.text);
  assert.ok((await titles(supplemental)).includes("Richiesta giocatore approvata"));
  assert.ok(!(await titles(reviewer)).includes("Richiesta giocatore approvata"));
  const outcomeAsPrimaryCoach = (await call("/club/notifications", primary)).data.find(row => row.title === "Richiesta giocatore approvata");
  assert.equal(outcomeAsPrimaryCoach?.isSent, false);
  assert.equal((await call(path, primary)).data[0]?.blocked, true);
  assert.equal((await call("/matches/9103/player-event-context", primary)).data[0]?.blocked, false);
  assert.deepEqual((await call(request, {...reviewer,"x-club":"2"})).data, []);

  const practice = await send(request, "POST", supplemental, { kind:"training", eventId:9102, playerId:101 });
  assert.equal(practice.status, 201, practice.text);
  const practiceApproved = await send(request + "/" + JSON.parse(practice.text).id, "PATCH", reviewer, { state:"approved" });
  assert.equal(practiceApproved.status, 200, practiceApproved.text);
  const recorded = await pg.query("SELECT status FROM training_attendances WHERE player_id=101 AND training_session_id=9101");
  assert.deepEqual(recorded.rows, [{ status:"requested" }]);
  assert.equal((await send("/attendance", "POST", primary, { trainingSessionId:9101, playerId:101, status:"absent" })).status, 409);
  assert.equal((await send(request + "/" + id, "PATCH", supplemental, { state:"revoked" })).status, 403);
  assert.equal((await send(request + "/" + id, "PATCH", {...reviewer,"x-club":"2"}, { state:"revoked" })).status, 409);
  assert.equal((await send(request + "/" + id, "PATCH", reviewer, { state:"revoked" })).status, 200);
  assert.equal((await call(path, primary)).data[0]?.blocked ?? false, false);
  assert.ok((await titles(primary)).includes("Richiesta giocatore revocata"));
  assert.ok((await titles(supplemental)).includes("Richiesta giocatore revocata"));
  assert.equal((await send(request + "/" + id, "PATCH", reviewer, { state:"revoked" })).status, 409);
  const renewed = await send(request,"POST",supplemental,{kind:"match",eventId:9102,playerId:101});
  assert.equal(renewed.status,201,renewed.text);
  assert.notEqual(JSON.parse(renewed.text).id,id);
  assert.equal((await send(request + "/" + JSON.parse(practice.text).id,"PATCH",reviewer,{state:"revoked"})).status,200);
  assert.deepEqual((await pg.query("SELECT status FROM training_attendances WHERE player_id=101 AND training_session_id=9101")).rows,[]);
  const restored = await send("/attendance","POST",primary,{trainingSessionId:9101,playerId:101,status:"present"});
  assert.ok([200,201].includes(restored.status),restored.text);
  await pg.exec(`
    SELECT setval(pg_get_serial_sequence('call_ups','id'), (SELECT max(id) FROM call_ups));
    INSERT INTO matches (id,club_id,team_id,opponent,date,competition) VALUES
      (9201,1,11,'Torneo A','${following}T10:00:00Z','Torneo: Giornata test'),
      (9202,1,11,'Torneo B','${following}T11:00:00Z','Torneo: Giornata test'),
      (9203,1,11,'Torneo C','${day}T10:00:00Z','Torneo: Giornata test');
  `);
  const legacyPlan={periods:[{key:"t1",minutes:"12",lineupPlayerIds:[101],lineupStarterCount:1}]};
  await pg.query("UPDATE matches SET match_plan=$1::jsonb WHERE id=9201",[JSON.stringify(legacyPlan)]);
  await pg.exec("INSERT INTO call_ups(match_id,player_id,status) VALUES(9201,101,'called')");
  const firstDay = await call("/matches/9201/tournament-day",primary);
  assert.equal(firstDay.status,200,JSON.stringify(firstDay.data));
  assert.deepEqual(firstDay.data.games.map(game=>game.id),[9201,9202]);
  assert.equal(firstDay.data.games[0].locked,false);
  assert.deepEqual(firstDay.data.games[0].draft.fractions,[[101]]);
  const payload = {revision:firstDay.data.revision,playerIds:[101],meetingAt:following+"T09:00:00Z",meetingPlace:"Campo test",
    games:[{matchId:9201,duration:12,fractions:[[101],[]]},{matchId:9202,duration:15,fractions:[[101]]}],publish:false};
  const saved = await send("/matches/9201/tournament-day","PUT",primary,payload);
  assert.equal(saved.status,200,saved.text);
  const secondGame = await call("/matches/9202/tournament-day",primary);
  assert.deepEqual(secondGame.data.games[0].draft.fractions,[[101],[]]);
  assert.deepEqual(secondGame.data.playerIds,[101]);
  assert.deepEqual((await call("/matches/9203/tournament-day",primary)).data.playerIds,[]);
  assert.equal((await send("/matches/9201/tournament-day","PUT",primary,payload)).status,409);
  await pg.exec("UPDATE matches SET result='2-1' WHERE id=9201");
  const partial=await call("/matches/9202/tournament-day",primary);
  assert.equal(partial.data.games[0].locked,true);
  assert.equal(partial.data.games[1].locked,false);
  const historic=(await pg.query("SELECT match_plan,result FROM matches WHERE id=9201")).rows[0];
  const changed=await send("/matches/9202/tournament-day","PUT",primary,{
    ...payload,revision:partial.data.revision,playerIds:[],games:[{matchId:9202,duration:15,fractions:[[]]}],
  });
  assert.equal(changed.status,200,changed.text);
  assert.deepEqual((await pg.query("SELECT match_plan,result FROM matches WHERE id=9201")).rows[0],historic);
  assert.deepEqual((await pg.query("SELECT match_id,player_id FROM call_ups WHERE match_id IN (9201,9202) ORDER BY match_id")).rows,[{match_id:9201,player_id:101}]);
  await pg.exec("UPDATE matches SET result='1-0' WHERE id=9202");
  const completed=await call("/matches/9202/tournament-day",primary);
  assert.equal(completed.data.editable,false);
  console.log("Player event requests: permissions, approvals, same-day match, and protected attendance passed");
};
