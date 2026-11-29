const assert = require('node:assert/strict');
module.exports = async ({pg,base,call}) => {
  // The generic harness creates columns only, so restore this table's composite key.
  await pg.exec('ALTER TABLE training_directive_types ADD PRIMARY KEY (club_id,normalized_label)');
  await pg.exec(`INSERT INTO users(id,first_name,last_name) VALUES(3,'Coach','Own'),(4,'TD','Own'),(5,'Coach','Foreign'),(6,'Coach','Youth');
    INSERT INTO club_memberships(id,club_id,user_id,role,club_section) VALUES(3,1,3,'coach','{scuola_calcio}'),(4,1,4,'technical_director','{scuola_calcio,settore_giovanile}'),(5,2,5,'coach','{scuola_calcio}'),(6,1,6,'coach','{settore_giovanile}');
    INSERT INTO team_staff_assignments(id,club_id,user_id,team_id,role) VALUES(3,1,3,11,'coach'),(6,1,6,12,'coach');`);
  const td={'x-user':'4','x-role':'technical_director'}, coach={'x-user':'3','x-role':'coach'}, foreign={'x-user':'5','x-role':'coach','x-club':'2'}, youth={'x-user':'6','x-role':'coach'};
  async function write(path,body,headers=td,method='POST') { const response=await fetch(base+path,{method,headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify(body)});const data=response.headers.get('content-type')?.includes('json')?await response.json():await response.text();return {status:response.status,data}; }
  const guide={section:'scuola_calcio',principle:'ftb1:scuola_calcio:8d68906558ae',objective:'Osservare prima di scegliere',method:'Giochi con segnali',observe:'Alza lo sguardo'};
  const created=await write('/training-sessions',{title:'Guida universale',sessionKind:'tipo',guideline:guide,durationMinutes:60});
  assert.equal(created.status,201,JSON.stringify(created.data));const id=created.data.id;
  assert.equal(created.data.teamId,null);assert.equal(created.data.description,guide.objective);assert.deepEqual(created.data.sentToUserIds,[3]);assert.equal(created.data.sessionKind,'tipo');
  await pg.exec(`INSERT INTO users(id,first_name,last_name) VALUES(7,'New','Coach');INSERT INTO club_memberships(id,club_id,user_id,role,club_section) VALUES(7,1,7,'fitness_coach','{scuola_calcio}');INSERT INTO team_staff_assignments(id,club_id,user_id,team_id,role) VALUES(7,1,7,11,'fitness_coach');`);
  const newcomer={'x-user':'7','x-role':'fitness_coach'};
  assert.ok((await call('/training-sessions?section=scuola_calcio',newcomer)).data.some(s=>s.id===id));
  assert.equal((await call('/training-sessions/'+id,newcomer)).status,200);
  assert.equal((await call('/training-sessions/'+id+'/exercises',newcomer)).status,200);
  for(const [section,principle] of [['settore_giovanile','ftb1:settore_giovanile:9d920dab993a'],['prima_squadra','ftb1:prima_squadra:60bdee77b9ab']]){
    const item=await write('/training-sessions',{title:'Guida '+section,sessionKind:'tipo',guideline:{...guide,section,principle},durationMinutes:60});
    assert.equal(item.status,201,JSON.stringify(item.data));assert.ok((await call('/training-sessions?section='+section,td)).data.some(s=>s.id===item.data.id));
  }
  assert.ok((await call('/training-sessions?section=scuola_calcio',td)).data.some(s=>s.id===id));
  assert.ok((await call('/training-sessions?section=scuola_calcio',coach)).data.some(s=>s.id===id));
  assert.ok(!(await call('/training-sessions?section=settore_giovanile',td)).data.some(s=>s.id===id));
  assert.ok(!(await call('/training-sessions',foreign)).data.some(s=>s.id===id));
  assert.equal((await call('/training-sessions/'+id,youth)).status,403);
  assert.equal((await write('/training-sessions',{title:'Invalid',sessionKind:'tipo',guideline:{...guide,section:'settore_giovanile'}},td)).status,400);
  assert.equal((await write('/training-sessions',{title:'Forbidden',sessionKind:'tipo',guideline:guide},coach)).status,403);
  const proposal=await write('/training-sessions',{title:'La mia proposta',sessionKind:'tipo',guideline:{...guide,sourceGuideId:id,objective:'La mia applicazione'},durationMinutes:60},coach);
  assert.equal(proposal.status,201,JSON.stringify(proposal.data));assert.deepEqual(proposal.data.sentToUserIds,[4]);assert.notEqual(proposal.data.id,id);
  assert.ok(!(await call('/training-sessions',newcomer)).data.some(s=>s.id===proposal.data.id));
  assert.equal((await call('/training-sessions/'+proposal.data.id,newcomer)).status,403);
  assert.equal((await write('/training-sessions/'+id,{guideline:{...guide,objective:'Overwrite'}},coach,'PATCH')).status,403);
  assert.equal((await write('/training-sessions/'+proposal.data.id,{guideline:{...guide,sourceGuideId:id,objective:'Updated proposal'},title:'Updated'},coach,'PATCH')).status,200);
  assert.equal((await write('/training-sessions/'+id,{title:'Updated guide',guideline:{...guide,objective:'Updated objective'}},td,'PATCH')).status,200);
  assert.equal((await call('/training-sessions/'+proposal.data.id,coach)).data.description,'Updated proposal');
  assert.equal((await write('/training-sessions/'+id,{notes:'forged'},td,'PATCH')).status,400);
  assert.equal((await write('/training-sessions',{title:'Must have date',teamId:11,sessionKind:'regular',durationMinutes:60},coach)).status,400);
  // An actual dated session remains separate; copying preserves source drawings and old preparation.
  await pg.exec(`INSERT INTO training_sessions(id,club_id,team_id,title,scheduled_at,duration_minutes,session_kind,status,created_by_user_id) VALUES(9001,1,11,'Actual session','2026-12-02T17:00:00Z',90,'regular','scheduled',3),(9002,1,12,'Other sector','2026-12-03T17:00:00Z',90,'regular','scheduled',3);
    INSERT INTO exercises(id,club_id,created_by_user_id,title,duration_minutes,training_phase,description) VALUES(9101,1,4,'Guided task',15,'iniziale','Setup and instructions'),(9102,1,3,'Old activity',15,'finale','Keep');
    INSERT INTO training_session_exercises(id,training_session_id,exercise_id,"order") VALUES(9201,${id},9101,0),(9202,9001,9102,0);`);
  const adopted=await write('/training-sessions/'+id+'/adopt',{targetSessionId:9001,exerciseIds:[9101],expectedExerciseIds:[9202]},coach);
  assert.equal(adopted.status,201,JSON.stringify(adopted.data));
  assert.equal((await pg.query('SELECT count(*) AS n FROM training_session_exercises WHERE training_session_id=9001')).rows[0].n,2);
  assert.equal((await write('/training-sessions/'+id+'/adopt',{targetSessionId:9002,exerciseIds:[9101],expectedExerciseIds:[]},coach)).status,403);
  const type=await write('/training-directive-types',{label:'  Tecnica   specifica '});assert.equal(type.status,201,JSON.stringify(type.data));assert.equal(type.data.value,'Tecnica specifica');
  const same=await write('/training-directive-types',{label:'TECNICA SPECIFICA'});assert.equal(same.data.value,'Tecnica specifica');
  assert.equal((await write('/training-directive-types',{label:'Not allowed'},coach)).status,403);
  const directiveBody={title:'Lavoro del periodo',message:'Istruzioni',type:type.data.value,sentToUserIds:[3],period:{from:'2026-12-01',until:'2026-12-15'}};
  assert.equal((await write('/training-directives',{...directiveBody,period:{from:'2026-12-10',until:'2026-12-01'}})).status,400);
  assert.equal((await write('/training-directives',{...directiveBody,period:{from:'2026-02-30',until:'2026-12-01'}})).status,400);
  assert.equal((await write('/training-directives',{...directiveBody,sentToUserIds:[5]})).status,400);
  const directive=await write('/training-directives',directiveBody);assert.equal(directive.status,201,JSON.stringify(directive.data));
  assert.deepEqual(JSON.parse(directive.data.scheduledFor),directiveBody.period);
  assert.ok((await call('/training-directives',coach)).data.some(d=>d.id===directive.data.id));
  const linked=await write('/training-directives',{...directiveBody,period:{...directiveBody.period,guideSessionId:id}});
  assert.equal(linked.status,201,JSON.stringify(linked.data));assert.equal(JSON.parse(linked.data.scheduledFor).guideSessionId,id);
  assert.equal((await write('/training-directives',{...directiveBody,period:{...directiveBody.period,guideSessionId:9001}})).status,400);
  assert.equal((await write('/training-directives/'+directive.data.id,undefined,td,'DELETE')).status,204);
  assert.ok((await call('/training-directive-types',td)).data.some(t=>t.value===type.data.value));
  assert.ok(!(await call('/training-directive-types',{'x-user':'4','x-role':'technical_director','x-club':'2'})).data.some(t=>t.value===type.data.value));
  console.log('PASS timeless guidelines, sector/club permissions, independent coach proposals, station adoption, operational date validation, directive periods and persistent company type menu.');
};
