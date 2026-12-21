const assert=require("node:assert/strict");
module.exports=async({pg,base,call,routes})=>{
  const RealDate=Date;let clock=RealDate.parse("2090-11-27T12:00:00Z");
  global.Date=class extends RealDate{constructor(...args){super(...(args.length?args:[clock]));}static now(){return clock;}};
  try {
    await pg.exec("INSERT INTO matches(id,club_id,team_id,opponent,date,home_away,competition) VALUES(9001,1,11,'Test avversario','2090-11-28T15:00:00Z','home','Campionato'),(9002,1,11,'Passata','2090-11-26T15:00:00Z','home','Campionato'),(9003,1,12,'Altra squadra','2090-11-28T15:00:00Z','home','Campionato'); INSERT INTO call_ups(id,match_id,player_id,status) VALUES(9001,9001,101,'called');");
    const patch=async(id,body,headers={},child=101)=>{const r=await fetch(`${base}/parent/availability/${id}/${child}`,{method:"PATCH",headers:{"content-type":"application/json",...headers},body:JSON.stringify(body)});return{status:r.status,data:await r.json()};};
    const list=await call("/parent/matches");
    assert.equal(list.status,200,JSON.stringify(list));
    const match=list.data.find(m=>m.id===9001);
    assert.equal(match.parentAvailabilityLocked,true);
    assert.equal(match.parentAvailabilityCanEdit,true);
    assert.equal(match.parentAvailabilityDeadline,"2090-11-21T22:59:59.999Z");
    assert.equal((await patch(9001,{status:"unavailable",reason:"illness"},{},102)).status,403);
    assert.equal((await patch(9001,{status:"unavailable",reason:"illness"},{"x-club":"2"})).status,403);
    assert.equal((await patch(9003,{status:"unavailable",reason:"illness"})).status,403);
    assert.equal((await patch(9002,{status:"available"})).status,409);
    assert.equal((await patch(9001,{status:"available"})).status,409);
    assert.equal((await patch(9001,{status:"unavailable",reason:"illness"})).status,409);
    const request={action:"unlock",unlockReason:"Imprevisto familiare"};
    for(let i=0;i<2;i++){
      const saved=await patch(9001,request);assert.equal(saved.status,200,JSON.stringify(saved));
      assert.equal(saved.data.availabilityUnlock,"pending");
    }
    assert.equal((await pg.query("SELECT count(*)::int AS n FROM availability_requests WHERE state='pending'")).rows[0].n,1);
    assert.equal((await pg.query("SELECT parent_availability_status FROM call_ups WHERE id=9001")).rows[0].parent_availability_status,null);
    await pg.exec("INSERT INTO club_memberships(id,club_id,user_id,role,club_section) VALUES(3,1,1,'technical_director','{scuola_calcio}')");
    const [{id:unlockId}]=(await pg.query("SELECT id FROM availability_requests WHERE event_key='9001'")).rows;
    const workflow=async(route,method="GET",body,headers={})=>{
      const response=await fetch(`${base}/availability-workflow${route}`,{method,headers:{"content-type":"application/json","x-role":"technical_director",...headers},body:body?JSON.stringify(body):undefined});
      const raw=await response.text();let data=raw;try{data=JSON.parse(raw);}catch{}return {status:response.status,data};
    };
    assert.equal((await workflow(`/request/${unlockId}`,"PATCH",{decision:"approved"},{"x-role":"coach"})).status,403);
    const approved=await workflow(`/request/${unlockId}`,"PATCH",{decision:"approved"});
    assert.equal(approved.status,200,JSON.stringify(approved));
    const reply=await patch(9001,{status:"unavailable",reason:"illness"});
    assert.equal(reply.status,200,JSON.stringify(reply));
    assert.equal(reply.data.status,"called");
    assert.equal(reply.data.parentAvailabilityStatus,"unavailable");
    assert.equal((await patch(9001,{status:"available"})).status,409);
    clock=RealDate.parse("2090-11-21T21:30:00Z");
    assert.equal((await patch(9001,{status:"available"})).status,200);
    global.Date=RealDate;
    await pg.exec(`
      CREATE SEQUENCE availability_staff_notices;
      ALTER TABLE club_notifications ALTER COLUMN id SET DEFAULT nextval('availability_staff_notices'), ALTER COLUMN created_at SET DEFAULT now();
      INSERT INTO users(id,first_name,last_name) VALUES(3,'Coach','Assigned'),(4,'Staff','Collaborator'),(5,'Club','Secretary');
      INSERT INTO club_memberships(id,club_id,user_id,role,club_section) VALUES(4,1,3,'coach','{scuola_calcio}'),(5,1,4,'collaborator','{scuola_calcio}'),(6,1,5,'secretary','{scuola_calcio}');
      INSERT INTO team_staff_assignments(id,club_id,user_id,team_id,role) VALUES(2,1,3,11,'primo_allenatore'),(3,1,4,11,'collaboratore');
      INSERT INTO matches(id,club_id,team_id,opponent,date,home_away,competition,is_postponed,reschedule_tbd)
        VALUES(9004,1,11,'Gara membro',now()+interval '3 days','home','Campionato',false,false);
    `);
    const coach={"x-role":"coach","x-user":"3"};
    const memberReply=(body)=>workflow("/reply","PATCH",{key:"match:9004",...body},coach);
    const noReply=await memberReply({status:"available"});assert.equal(noReply.status,409,JSON.stringify(noReply));
    const withdrawal=await memberReply({action:"unlock",status:"unavailable",reason:"Impegno di lavoro"});
    assert.equal(withdrawal.status,200,JSON.stringify(withdrawal));
    assert.equal((await workflow(`/request/${withdrawal.data.id}`,"PATCH",{decision:"approved"})).status,200);
    assert.equal((await memberReply({status:"unavailable",reason:"Impegno di lavoro"})).status,200);
    const [cover]=(await pg.query("SELECT * FROM member_event_cover WHERE event_key='match:9004'")).rows;
    assert.equal(cover.state,"pending");assert.equal(cover.candidate_id,4);
    const secretary={"x-role":"secretary","x-user":"5"};
    const secretaryView=await workflow("/","GET",undefined,secretary);
    assert.equal(secretaryView.status,200,JSON.stringify(secretaryView));
    assert.ok(!secretaryView.data.cover.some(item=>item.id===cover.id));
    assert.equal((await workflow(`/cover/${cover.id}`,"PATCH",{action:"assign",candidateId:3},secretary)).status,409);
    assert.equal((await workflow(`/cover/${cover.id}`,"PATCH",{action:"accept"},coach)).status,409);
    assert.equal((await workflow(`/cover/${cover.id}`,"PATCH",{action:"accept"},{"x-role":"collaborator","x-user":"4"})).status,200);
    assert.equal((await memberReply({status:"available"})).status,200);
    assert.equal((await pg.query("SELECT state FROM member_event_cover WHERE id=$1",[cover.id])).rows[0].state,"closed");
    const collaborator={"x-role":"collaborator","x-user":"4"};
    const notices=async()=>(await pg.query("SELECT title,message,target_user_ids FROM club_notifications WHERE title IN ('Indisponibilità revocata','Sostituzione annullata') ORDER BY id")).rows;
    const revoked=await notices();
    assert.ok(revoked.some(notice=>notice.title==="Indisponibilità revocata"&&notice.target_user_ids.includes(1)&&notice.message.includes("Coach Assigned")));
    assert.ok(revoked.some(notice=>notice.title==="Sostituzione annullata"&&notice.target_user_ids.includes(4)));
    assert.ok(revoked.every(notice=>!notice.target_user_ids.includes(5)));
    for(const headers of [{},collaborator]) {
      const result=await workflow("","GET",undefined,headers);
      assert.equal(result.status,200,JSON.stringify(result));
      assert.ok(!result.data.cover.some(item=>item.id===cover.id));
      assert.ok(result.data.closedCover.some(item=>item.id===cover.id&&item.state==="closed"&&item.candidate_id===4));
    }
    assert.equal((await workflow(`/cover/${cover.id}`,"PATCH",{action:"accept"},collaborator)).status,409);
    assert.equal((await memberReply({status:"available"})).status,200);
    assert.deepEqual(await notices(),revoked);
    await pg.exec(`
      DELETE FROM team_staff_assignments WHERE id=3;
      INSERT INTO matches(id,club_id,team_id,opponent,date,home_away,competition,is_postponed,reschedule_tbd)
        VALUES(9005,1,11,'Gara senza collaboratore',now()+interval '20 days','home','Campionato',false,false);
    `);
    const unavailable=await workflow("/reply","PATCH",{key:"match:9005",status:"unavailable",reason:"Impegno di lavoro"},coach);
    assert.equal(unavailable.status,200,JSON.stringify(unavailable));
    const [vacancy]=(await pg.query("SELECT * FROM member_event_cover WHERE event_key='match:9005'")).rows;
    assert.equal(vacancy.state,"open");
    assert.equal((await workflow(`/cover/${vacancy.id}`,"PATCH",{action:"assign",candidateId:4})).status,200);
    assert.equal((await workflow(`/cover/${vacancy.id}`,"PATCH",{action:"decline"},{"x-role":"collaborator","x-user":"4"})).status,200);
    assert.equal((await pg.query("SELECT state FROM member_event_cover WHERE id=$1",[vacancy.id])).rows[0].state,"open");
    assert.equal((await workflow("/reply","PATCH",{key:"match:9005",status:"available"},coach)).status,200);
    assert.equal((await pg.query("SELECT state FROM member_event_cover WHERE id=$1",[vacancy.id])).rows[0].state,"closed");
    assert.ok((await notices()).some(notice=>notice.title==="Indisponibilità revocata"&&notice.message.includes("Gara senza collaboratore")));
    const managerNotices=await workflow("/notices","GET");
    assert.equal(managerNotices.status,200,JSON.stringify(managerNotices));
    const notice=managerNotices.data.notices.find(item=>item.title==="Indisponibilità revocata");
    assert.ok(notice&&!notice.read_at);
    assert.equal((await workflow(`/notices/${notice.id}`,"PATCH",{},coach)).status,404);
    assert.equal((await workflow(`/notices/${notice.id}`,"PATCH",{})).status,200);
    const readNotice=(await workflow("/notices","GET")).data.notices.find(item=>item.id===notice.id);
    assert.ok(readNotice.read_at);
    await pg.exec(`INSERT INTO calendar_extra_events(id,club_id,section,category,title,date_from,date_to,start_time,end_time,frequency,target_mode,target_audience,member_ids,requires_availability)
      VALUES(9001,1,'scuola_calcio','riunione','Riunione obbligatoria',(now() AT TIME ZONE 'Europe/Rome')::date+1,(now() AT TIME ZONE 'Europe/Rome')::date+2,'18:00','19:00','everyday','all','staff','[3]',1)`);
    const coachNotices=await workflow("/notices","GET",undefined,coach);
    assert.equal(coachNotices.status,200,JSON.stringify(coachNotices));
    assert.equal(coachNotices.data.pendingEvents.filter(event=>event.title==="Riunione obbligatoria").length,2);
    const focused=coachNotices.data.pendingEvents.find(event=>event.key.startsWith("event:9001:")&&event.kind==="event");
    assert.equal((await workflow(`/event?key=${encodeURIComponent(focused.key)}`,"GET",undefined,coach)).data.key,focused.key);
    assert.equal((await workflow(`/event?key=${encodeURIComponent(focused.key)}`,"GET",undefined,collaborator)).data,null);
    assert.equal((await workflow("/reply","PATCH",{key:focused.key,status:"available"},coach)).status,200);
    assert.equal((await workflow("/notices?summary=1","GET",undefined,coach)).data.pending,1);
    assert.equal((await workflow("/event?matchId=9004","GET",undefined,coach)).data.key,"match:9004");
    await pg.exec(`INSERT INTO training_sessions(id,club_id,team_id,title,scheduled_at,duration_minutes,status,session_kind)
      VALUES(9001,1,11,'Seduta preparata',((now() AT TIME ZONE 'Europe/Rome')::date+1+time '17:30') AT TIME ZONE 'Europe/Rome',90,'scheduled','regular');
      INSERT INTO calendar_extra_events(id,club_id,section,category,title,date_from,date_to,start_time,end_time,frequency,target_mode,target_audience,requires_availability)
      VALUES(9002,1,'scuola_calcio','evento_generico','Evento famiglie obbligatorio',(now() AT TIME ZONE 'Europe/Rome')::date+1,(now() AT TIME ZONE 'Europe/Rome')::date+1,'18:00','19:00','everyday','all','parents',1)`);
    const trainingDay=(await pg.query("SELECT ((now() AT TIME ZONE 'Europe/Rome')::date+1)::text AS day")).rows[0].day;
    const trainingKey=`training:11-${trainingDay}-17:30`;
    assert.equal((await workflow(`/event?key=${encodeURIComponent(trainingKey)}`,"GET",undefined,coach)).data.key,trainingKey);
    const familyEvents=await call("/parent/calendar-extra-events");
    assert.ok(familyEvents.data.some(event=>event.id===9002&&event.requiresAvailability===1&&!event.familyReplyDeadline));
    const familyResponse=await fetch(`${base}/parent/calendar-extra-events/9002/reply`,{method:"PUT",headers:{"content-type":"application/json"},body:JSON.stringify({attending:false})});
    assert.equal(familyResponse.status,200,await familyResponse.text());
    const coachCalendar=await workflow("","GET",undefined,coach);
    assert.ok(coachCalendar.data.teams.some(team=>team.id===11&&team.club_section==="scuola_calcio"));
    console.log("PASS dedicated availability inbox, independent acknowledgement, required recurring occurrence, exact calendar links and team metadata.");
    console.log("PASS member revocation: manager and substitute notices, closed replacements visible and read-only, no duplicate on retry, uncovered vacancy closed.");
    await routes.ensureParentFamilyLinks();
    await routes.ensureParentTrainingAvailabilityTable();
    await pg.exec(`
      CREATE TABLE web_push_devices(club_id int,user_id int,role text,delegate_id int,access_version text);
      INSERT INTO player_parent_delegates(id,club_id,player_id,is_active) VALUES(20,1,101,true);
      INSERT INTO web_push_devices VALUES(1,NULL,'parent',20,NULL),(1,3,'coach',NULL,NULL);
      INSERT INTO matches(id,club_id,team_id,opponent,date,home_away,competition,is_postponed,reschedule_tbd)
        VALUES(9006,1,11,'Promemoria',now()+interval '1 day','home','Campionato',false,false);
    `);
    await routes.scheduleAvailabilityReminders();
    await routes.scheduleAvailabilityReminders();
    assert.equal((await pg.query("SELECT count(*)::int AS n FROM availability_family_notices WHERE dedupe_key LIKE 'match:9006:%'")).rows[0].n,1);
    assert.equal((await pg.query("SELECT count(*)::int AS n FROM availability_member_reminders WHERE reminder_key LIKE 'match:9006:%'")).rows[0].n,1);
    console.log("PASS pending availability reminders: parent and member targeting, no duplicate on rerun.");
    console.log("PASS member: 15-day lock, automatic collaborator, manual replacement, confirmation, refusal and direct return to available.");
    console.log("PASS parent match: seven-day cutoff, isolation, pending request, single-use approval and unchanged coach call-up.");
  } finally {global.Date=RealDate;}
};
