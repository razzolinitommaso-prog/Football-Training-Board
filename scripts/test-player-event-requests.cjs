const assert = require("node:assert/strict");

module.exports = async ({ pg, base, call, routes }) => {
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
  const beforeClear=await call("/matches/9202/tournament-day",primary);
  const accidentalClear={...payload,revision:beforeClear.data.revision,games:payload.games.map(game=>({...game,fractions:game.fractions.map(()=>[])}))};
  assert.equal((await send("/matches/9202/tournament-day","PUT",primary,accidentalClear)).status,409);
  assert.equal((await send("/matches/9202/tournament-day","PUT",primary,{...accidentalClear,publish:true})).status,409);
  assert.deepEqual((await call("/matches/9202/tournament-day",primary)).data.games[0].draft.fractions,[[101],[]]);
  const beforeClose=await call("/matches/9202/tournament-day",primary);
  const close=await send("/matches/9202/tournament-day","PUT",primary,{
    ...payload,revision:beforeClose.data.revision,games:payload.games.map(game=>game.matchId===9201?{...game,closeLineup:true}:game),
  });
  assert.equal(close.status,200,close.text);
  assert.deepEqual((await call("/matches/9202/tournament-day",primary)).data.games[0].draft.fractions,[[101],[]]);
  await pg.exec("UPDATE matches SET result='2-1' WHERE id=9201");
  const partial=await call("/matches/9202/tournament-day",primary);
  assert.equal(partial.data.games[0].locked,true);
  assert.equal(partial.data.games[1].locked,false);
  const historic=(await pg.query("SELECT match_plan,result FROM matches WHERE id=9201")).rows[0];
  const changed=await send("/matches/9202/tournament-day","PUT",primary,{
    ...payload,revision:partial.data.revision,confirmClearLineups:true,playerIds:[],games:[{matchId:9202,duration:15,fractions:[[]]}],
  });
  assert.equal(changed.status,200,changed.text);
  assert.ok((await pg.query("SELECT plan FROM tournament_lineup_revisions WHERE match_id=9202 AND (plan->'periods'->0->>'lineupStarterCount')::integer>0 ORDER BY id DESC LIMIT 1")).rows[0].plan.periods[0].lineupStarterCount>0);
  assert.deepEqual((await pg.query("SELECT match_plan,result FROM matches WHERE id=9201")).rows[0],historic);
  assert.deepEqual((await pg.query("SELECT match_id,player_id FROM call_ups WHERE match_id IN (9201,9202) ORDER BY match_id")).rows,[{match_id:9201,player_id:101}]);
  await pg.exec("UPDATE matches SET result='1-0' WHERE id=9202");
  const completed=await call("/matches/9202/tournament-day",primary);
  assert.equal(completed.data.editable,false);
  const conflictDay=new Date(Date.now()+10*86400000).toISOString().slice(0,10);
  await pg.exec("INSERT INTO team_staff_assignments(id,team_id,user_id,club_id,role) VALUES(9912,12,2,1,'coach') ON CONFLICT DO NOTHING");
  await pg.exec(`INSERT INTO matches(id,club_id,team_id,opponent,date,competition) VALUES
    (9301,1,11,'Avversario A','${conflictDay}T10:00:00Z','Amichevole'),
    (9302,1,12,'Avversario B','${conflictDay}T14:00:00Z','Amichevole')`);
  const draftA=await send("/matches/9301/callups","POST",primary,{playerId:101,status:"called"});
  assert.equal(draftA.status,201,draftA.text);
  const draftB=await send("/matches/9302/callups","POST",supplemental,{playerId:101,status:"called"});
  assert.equal(draftB.status,201,draftB.text);
  const conflictContext=await call("/matches/9301/player-event-context",primary);
  assert.ok(conflictContext.data.find(row=>row.playerId===101)?.notes.some(note=>note.includes("Convocazione provvisoria")));
  const publishedA=await send("/matches/9301/callups/publish","POST",primary,{convocationAt:conflictDay+"T09:00:00Z",convocationPlace:"Campo A"});
  assert.equal(publishedA.status,200,publishedA.text);
  const publishedB=await send("/matches/9302/callups/publish","POST",supplemental,{convocationAt:conflictDay+"T13:00:00Z",convocationPlace:"Campo B"});
  assert.equal(publishedB.status,409,publishedB.text);
  const competition="Torneo riparazione";
  const original={id:"imported-1",date:conflictDay+"T10:00:00Z",homeTeam:"A",awayTeam:"B"};
  const duplicate={...original,id:"auto-match-123-0",date:conflictDay+"T17:00:00Z"};
  const protectedDuplicate={...original,id:"auto-match-123-1",date:conflictDay+"T17:15:00Z"};
  await pg.query("INSERT INTO tournament_states(club_id,team_id,competition,normalized_competition,program) VALUES(1,11,$1,'torneo-riparazione',$2::jsonb)",[competition,JSON.stringify([original,duplicate,protectedDuplicate])]);
  await pg.query("INSERT INTO matches(id,club_id,team_id,opponent,date,competition,result) VALUES(9401,1,11,'A - B',$1,$4,NULL),(9402,1,11,'A - B',$2,$4,NULL),(9403,1,11,'A - B',$3,$4,'1-0')",[original.date,duplicate.date,protectedDuplicate.date,competition]);
  const emptyPlan={periods:[{key:"t1",minutes:"12",lineupPlayerIds:[101],lineupStarterCount:0}]};
  await pg.query("UPDATE matches SET match_plan=$1::jsonb WHERE id=9402",[JSON.stringify(emptyPlan)]);
  await pg.exec("INSERT INTO call_ups(match_id,player_id,status) VALUES(9402,101,'called')");
  await pg.exec("INSERT INTO match_callup_publications(match_id,snapshot) VALUES(9402,'{}'::jsonb)");
  assert.equal(await routes.repairGeneratedTournamentFixtures(),1);
  assert.deepEqual((await pg.query("SELECT id FROM matches WHERE id BETWEEN 9401 AND 9403 ORDER BY id")).rows,[{id:9401},{id:9403}]);
  const archivedDuplicate=(await pg.query("SELECT match_data,callup_data,publication_data FROM tournament_fixture_repair_archive WHERE match_id=9402")).rows[0];
  assert.deepEqual(archivedDuplicate.match_data.match_plan,emptyPlan);
  assert.equal(archivedDuplicate.callup_data[0].player_id,101);
  assert.equal(archivedDuplicate.publication_data.match_id,9402);
  assert.equal(await routes.repairGeneratedTournamentFixtures(),0);
  const plannedDuplicate={...original,id:"auto-match-123-2",date:conflictDay+"T17:30:00Z"};
  await pg.query("UPDATE tournament_states SET program=program || $1::jsonb WHERE team_id=11 AND competition=$2",[JSON.stringify([plannedDuplicate]),competition]);
  await pg.query("INSERT INTO matches(id,club_id,team_id,opponent,date,competition,match_plan) VALUES(9404,1,11,'A - B',$1,$2,$3::jsonb)",[plannedDuplicate.date,competition,JSON.stringify(legacyPlan)]);
  assert.equal(await routes.repairGeneratedTournamentFixtures(),0);
  assert.deepEqual((await pg.query("SELECT match_plan FROM matches WHERE id=9404")).rows[0].match_plan,legacyPlan);
  const teams=Array.from({length:8},(_,index)=>"Società "+index);
  const roundRobin=[];
  const localTime=minutes=>new Date(Date.parse("2026-12-19T00:00:00+01:00")+(minutes%1440)*60000).toISOString();
  for(let i=0;i<teams.length;i++)for(let j=i+1;j<teams.length;j++){
    roundRobin.push({id:"imported-"+roundRobin.length,date:localTime(900+Math.floor(roundRobin.length/4)*15),homeTeam:teams[i],awayTeam:teams[j]});
  }
  const generatedRows=Array.from({length:56},(_,i)=>({...roundRobin[i%28],id:"manual-gironi-123-"+i,date:localTime(600+(28+i)*15)}));
  assert.equal(routes.generatedDuplicateEntries([...roundRobin,...generatedRows]).length,56);
  assert.equal(routes.generatedDuplicateEntries(roundRobin).length,0);
  // A seven-game school tournament already played, with a single day roster
  // and a different actual duration for the same player in each report.
  const pastDay=new Date(Date.now()-86400000).toISOString().slice(0,10);
  await pg.query("INSERT INTO seasons(id,club_id,name,start_date,end_date,is_active) VALUES(95,1,'History fixture',$1,$2,true)",[pastDay,following]);
  await pg.exec("UPDATE teams SET season_id=95 WHERE id=11");
  const historyIds=Array.from({length:7},(_,i)=>9501+i);
  const expectedMinutes=[5,10,15,12,7,9,15];
  const beforeHistory=await call('/players/101/activity-summary',reviewer);
  assert.equal(beforeHistory.status,200,JSON.stringify(beforeHistory.data));
  for(const [index,matchId] of historyIds.entries()){
    const kickoff=new Date(Date.parse(pastDay+'T10:00:00Z')+index*15*60000).toISOString();
    await pg.query("INSERT INTO matches(id,club_id,team_id,opponent,date,competition) VALUES($1,1,11,$2,$3,'Torneo: sette gare storiche')",[matchId,'Avversario '+index,kickoff]);
  }
  const historyDay=await call('/matches/9501/tournament-day',primary);
  assert.equal(historyDay.status,200,JSON.stringify(historyDay.data));
  assert.equal(historyDay.data.games.length,7);
  assert.ok(historyDay.data.games.every(game=>!game.locked));
  const prepared=await send('/matches/9501/tournament-day','PUT',primary,{revision:historyDay.data.revision,playerIds:[101,102],meetingAt:pastDay+'T09:00:00Z',meetingPlace:'Campo test',games:historyIds.map(matchId=>({matchId,duration:15,fractions:[[101]]})),publish:false});
  assert.equal(prepared.status,200,prepared.text);
  for(const [index,matchId] of historyIds.entries()){
    const current=(await pg.query('SELECT match_plan FROM matches WHERE id=$1',[matchId])).rows[0].match_plan;
    const report={version:1,goals:[],periods:[{minutes:15,starters:[101]}],substitutions:expectedMinutes[index]===15?[]:[{id:'change-'+index,period:0,minute:expectedMinutes[index],outPlayerId:101,inPlayerId:102,notes:""}]};
    const saved=await send('/matches/'+matchId,'PATCH',primary,{matchPlan:{...current,postMatchReport:report},postMatchNotes:''});
    assert.equal(saved.status,200,saved.text);
  }
  const finishedHistory=await call('/matches/9501/tournament-day',primary);
  assert.ok(finishedHistory.data.games.every(game=>game.locked&&game.plan.postMatchReport));
  const register=await call('/attendance-register?teamId=11',primary);
  assert.equal(register.status,200,JSON.stringify(register.data));
  const playerHistory=register.data.players.find(player=>player.id===101);
  assert.deepEqual(historyIds.map(id=>playerHistory.games[id].minutes),expectedMinutes);
  const afterHistory=await call('/players/101/activity-summary',reviewer);
  assert.equal(afterHistory.status,200,JSON.stringify(afterHistory.data));
  assert.equal(afterHistory.data.matchAttendance.minutes-beforeHistory.data.matchAttendance.minutes,expectedMinutes.reduce((sum,n)=>sum+n,0));
  assert.equal(afterHistory.data.matchAttendance.appearances-beforeHistory.data.matchAttendance.appearances,7);
  const parentHistory=await call('/parent/activity');
  assert.equal(parentHistory.status,200,JSON.stringify(parentHistory.data));
  assert.deepEqual(historyIds.map(id=>parentHistory.data.matches.find(match=>match.id===id)?.minutes),expectedMinutes);
  const parentRegister=await call('/attendance-register?teamId=11',{'x-role':'parent','x-child':'101'});
  assert.equal(parentRegister.status,200,JSON.stringify(parentRegister.data));
  assert.deepEqual(historyIds.map(id=>parentRegister.data.players.find(player=>player.id===101)?.games[id]?.minutes),expectedMinutes);
  console.log("PASS seven past tournament matches: saved actual substitutions, seven separate history records and parent totals");
  console.log("Player event requests: permissions, approvals, same-day match, and protected attendance passed");
};
