const assert = require("node:assert/strict");
module.exports = async ({pg,base,call}) => {
  const date = "2026-10-10";
  const dt = {"x-role":"technical_director"};
  const ds = {"x-role":"sporting_director"};
  await pg.exec(`CREATE OR REPLACE FUNCTION pg_advisory_xact_lock(integer) RETURNS void LANGUAGE plpgsql AS $$ BEGIN RETURN; END $$;
    UPDATE matches SET is_postponed=false,reschedule_tbd=false;
    UPDATE teams SET training_schedule='[{"day":"sabato","startTime":"15:00","endTime":"16:00","campo":"Centrale"}]' WHERE id=11;
    INSERT INTO matches(id,club_id,team_id,opponent,date,home_away,is_postponed,reschedule_tbd) VALUES(504,1,11,'Trasferta','2026-10-10T14:00:00Z','away',false,false);`);
  const get = headers => call(`/field-planning?date=${date}`,headers);
  const write = async (method,path,headers,body) => {const response=await fetch(base+path,{method,headers:{"content-type":"application/json",...headers},body:body?JSON.stringify(body):undefined});return {status:response.status,data:await response.text()};};
  const initial = await get(dt);
  assert.equal(initial.status,200,JSON.stringify(initial));
  assert.ok(initial.data.activities.some(a=>a.key==="match:501"));
  assert.ok(!initial.data.activities.some(a=>a.key==="match:504"));
  const training = initial.data.activities.find(a=>a.kind==="training");
  assert.ok(training,JSON.stringify(initial));
  const layout = {length:105,width:68,format:"5",fieldLength:30,fieldWidth:20,margin:2,gap:2,count:1,mixedFields:[
    {format:"7",fieldLength:50,fieldWidth:35,x:2,y:2,rotated:false},
    {format:"3",fieldLength:15,fieldWidth:10,x:54,y:2,rotated:false},
  ]};
  const plan = {date,facility:"Centrale",startTime:"15:00",endTime:"18:00",layout,assignments:[{activityKey:training.key,fieldNumbers:[2]},{activityKey:"match:501",fieldNumbers:[1]}]};
  assert.equal((await write("PUT","/field-planning",{"x-role":"secretary"},plan)).status,403);
  const saved = await write("PUT","/field-planning",dt,plan);
  assert.equal(saved.status,200,saved.data);
  const current = (await get(ds)).data.plans[0];
  assert.deepEqual(current.layout,layout);
  assert.equal((await write("PUT","/field-planning",ds,plan)).status,409);
  assert.equal((await write("PUT","/field-planning",ds,{...current,assignments:plan.assignments.map(a=>({...a,fieldNumbers:[1]}))})).status,400);
  assert.equal((await get({"x-role":"director","x-club":"2"})).data.plans.length,0);
  assert.equal((await write("DELETE",`/field-planning/${current.id}?revision=${current.revision}`,ds)).status,200);
  assert.equal((await get(dt)).data.plans.length,0);
  console.log("Field planning: home fixtures, training, mixed geometry, role checks, conflict and club isolation passed");
};
