const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");

module.exports = async ({pg,base,call}) => {
  const parent = {"x-role":"parent"};
  const secretary = {"x-role":"secretary"};
  const warehouse = {"x-role":"warehouse_keeper"};
  async function send(path, method, headers, data) {
    const response = await fetch(base+path,{method,headers:{...headers,"content-type":"application/json"},body:JSON.stringify(data)});
    const text = await response.text();
    return { status:response.status, data:response.headers.get("content-type")?.includes("json") ? JSON.parse(text) : text };
  }
  const tomorrow = new Date(Date.now()+86400000).toISOString().slice(0,10);
  const eventDay = new Date(Date.now()+7*86400000).toISOString().slice(0,10);
  await pg.exec(`
    UPDATE players SET club_section='scuola_calcio' WHERE id IN (101,102);
    INSERT INTO calendar_extra_events(id,club_id,section,category,title,date_from,date_to,start_time,end_time,frequency,target_mode,target_audience,notify_parents,member_ids,team_ids,player_ids)
      VALUES (401,1,'scuola_calcio','cena','Cena di prova','${eventDay}','${eventDay}','19:30','22:00','everyday','all','all',1,'[]','[]','[]'),
             (402,1,'scuola_calcio','cena','Evento privato','${eventDay}','${eventDay}','19:30','22:00','everyday','all','staff',0,'[]','[]','[]');
    INSERT INTO warehouse_items(id,club_id,section,code,name,item_type,price,size,is_active,quantity_available,quantity_reserved)
      VALUES (401,1,'apparel','TEST-12','Tuta','inventory',45,'12',1,2,0),(402,2,'apparel','PRIVATE','Altra società','inventory',20,'12',1,1,0),(403,1,'apparel','TEST-14','Tuta','inventory',45,'14',1,2,0);
  `);
  const config = await send("/calendar-extra-events/401/family","PATCH",secretary,{familyReplyDeadline:tomorrow,familyPrices:{athlete:500,adult:1000,guestChild:0}});
  assert.equal(config.status,200,JSON.stringify(config.data));
  const events = (await call("/parent/calendar-extra-events",parent)).data;
  assert.equal(events.find(event=>event.id===401).familyPrices.guestChild,0);
  assert.ok(!events.some(event=>event.id===402));
  const RSVP = "/parent/calendar-extra-events/401/reply";
  assert.equal((await send(RSVP,"PUT",parent,{attending:true,counts:{adult:0}})).status,400);
  assert.equal((await send("/parent/calendar-extra-events/402/reply","PUT",parent,{attending:true,counts:{adult:1}})).status,404);
  assert.equal((await send(RSVP,"PUT",parent,{attending:true,counts:{adult:2,athlete:1}})).status,200);
  assert.equal((await call("/parent/calendar-extra-events",{"x-role":"parent","x-child":"102"})).data.find(event=>event.id===401).familyReply,null);
  assert.equal((await call("/calendar-extra-events?section=scuola_calcio",secretary)).data.find(event=>event.id===401).familyReplies[0].counts.adult,2);
  assert.equal((await send(RSVP,"PUT",parent,{attending:false})).status,200);
  await pg.exec("UPDATE calendar_extra_events SET family_reply_deadline='2020-01-01' WHERE id=401");
  assert.equal((await send(RSVP,"PUT",parent,{attending:true,counts:{adult:1}})).status,409);

  const photo = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0uUAAAAASUVORK5CYII=";
  const outsider = { "x-role":"parent", "x-child":"102" };
  assert.equal((await send("/warehouse-kit-photos", "PATCH", secretary, { rows: [{ ids:[401,402], photo }] })).status,409);
  assert.equal((await send("/warehouse-kit-photos", "PATCH", secretary, { rows: [{ ids:[401], photo }] })).status,204);
  const target = { teamIds:[], playerIds:[101], memberIds:[] };
  assert.equal((await send("/warehouse-items/401", "PATCH", secretary, { name:"Tuta", photo, audience:target, applyToVariants:true })).status,200);
  assert.ok(!(await call("/parent/kit-catalog",outsider)).data.some(item=>item.id===401));
  const items = (await call("/parent/kit-catalog",parent)).data;
  assert.equal(items.find(item=>item.id===401).photo, photo);
  assert.equal(items.find(item=>item.id===403).photo, photo);
  assert.ok(!(await call("/parent/kit-catalog",outsider)).data.some(item=>item.id===403));
  assert.equal(items.find(item=>item.id===401).unitCents,4500);
  assert.ok(!items.some(item=>item.id===402));
  const body = { itemId:401, unitCents:4500, quantity:1, requestKey:randomUUID() };
  assert.equal((await send("/parent/kit-orders","POST",outsider,body)).status,409);
  assert.equal((await send("/parent/kit-orders","POST",parent,{...body,unitCents:1})).status,409);
  const first = await send("/parent/kit-orders","POST",parent,body);
  assert.equal(first.status,201,JSON.stringify(first.data));
  const id = first.data.id;
  assert.equal((await send("/parent/kit-orders","POST",parent,body)).data.id,id);
  assert.equal((await call("/family-kit-orders",warehouse)).data[0].state,"processing");
  assert.equal((await call("/family-kit-orders",secretary)).data[0].photo,photo);
  assert.equal((await call("/parent/kit-orders",parent)).data[0].photo,photo);
  assert.equal((await call("/parent/kit-orders",{"x-role":"parent","x-child":"102"})).data.length,0);
  const desk = "/family-kit-orders/"+id, family = "/parent/kit-orders/"+id;
  assert.equal((await send(desk,"PATCH",warehouse,{action:"review",amountCents:4700,dueDate:null})).status,403);
  const review = await send(desk,"PATCH",secretary,{action:"review",amountCents:4700,dueDate:null});
  assert.equal(review.status,200,JSON.stringify(review.data));
  assert.equal(review.data.state,"requote");
  assert.equal((await pg.query("SELECT id FROM player_payments WHERE player_id=101")).rows.length,0);
  assert.equal((await send(family,"PATCH",parent,{action:"confirm",amountCents:4500,dueDate:null})).status,409);
  const accepted = await send(family,"PATCH",parent,{action:"confirm",amountCents:4700,dueDate:null});
  assert.equal(accepted.status,200,JSON.stringify(accepted.data));
  assert.equal((await pg.query("SELECT amount,due_date FROM player_payments WHERE player_id=101")).rows[0].amount,47);
  await pg.exec("DELETE FROM warehouse_kit_requests WHERE player_id=101 AND status='reserved'");
  assert.equal((await call("/family-kit-orders",warehouse)).data[0].canRestore,true);
  assert.equal((await send(desk,"PATCH",warehouse,{action:"restore"})).status,200);
  assert.equal((await send(desk,"PATCH",warehouse,{action:"restore"})).status,409);
  assert.equal((await send(desk,"PATCH",warehouse,{action:"ready"})).status,200);
  assert.equal((await call("/parent/kit-orders",parent)).data[0].state,"ready");
  assert.equal((await send(desk,"PATCH",warehouse,{action:"deliver"})).status,200);
  assert.equal((await call("/parent/kit-orders",parent)).data[0].state,"delivered");
  assert.deepEqual((await pg.query("SELECT quantity_available,quantity_reserved FROM warehouse_items WHERE id=401")).rows[0],{quantity_available:1,quantity_reserved:0});
  console.log("PASS family events and Kit: deadline, audiences, RSVP, quoted price, idempotency, confirmation, payment, stock and delivery");
};
