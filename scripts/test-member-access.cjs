const assert=require("node:assert/strict");
module.exports=async({pg,base,call,routes})=>{
  const password="local-test-password";
  await pg.exec("UPDATE clubs SET created_at=now() WHERE id=1; INSERT INTO users(id,email,password_hash,first_name,last_name,created_at) VALUES(901,'President@Example.Test','local-test-password','Former','President',now()),(902,'accounting@example.test','local-test-password','Finance','Member',now()); INSERT INTO club_memberships(id,user_id,club_id,role,club_section,joined_at) VALUES(901,901,1,'admin','{scuola_calcio}',now()),(902,902,1,'admin','{scuola_calcio}',now());");
  const admin={"x-role":"admin","x-user":"902"};
  const superadmin={"x-superadmin":"1","x-role":"superadmin"};
  const write=async(path,body,headers=admin,method="POST")=>{
    const response=await fetch(base+path,{method,headers:{"content-type":"application/json",...headers},body:body===undefined?undefined:JSON.stringify(body)});
    const raw=await response.text();let data=raw;try{data=JSON.parse(raw);}catch{}
    return {status:response.status,data};
  };
  const login=(email,area)=>write("/auth/login?area="+area,{email,password,clubId:1},{"x-role":"parent"});
  const restorePath="/platform/clubs/1/restore-president";
  assert.equal((await write(restorePath,{userId:901})).status,403);
  const restored=await write(restorePath,{userId:901},superadmin);
  assert.equal(restored.status,200,JSON.stringify(restored));
  assert.equal((await write(restorePath,{userId:902},superadmin)).status,409);
  const updated=await write("/platform/clubs/1",{name:"Club test",adminEmail:"president@example.test"},superadmin,"PATCH");
  assert.equal(updated.status,200,JSON.stringify(updated));assert.equal(updated.data.presidentUser.id,901);
  assert.equal((await login("president@example.test","presidente")).data.role,"presidente");
  assert.equal((await login("president@example.test","admin")).status,403);
  assert.equal((await login("accounting@example.test","admin")).data.role,"admin");
  assert.equal((await login("accounting@example.test","presidente")).status,403);
  assert.equal((await write("/clubs/me/members/901",{role:"admin"},admin,"PATCH")).status,403);
  assert.equal((await write("/clubs/me/members/901",undefined,admin,"DELETE")).status,403);
  assert.equal((await pg.query("SELECT password_hash FROM users WHERE id=901")).rows[0].password_hash,password);
  const president={"x-role":"presidente","x-user":"901"};
  const input={email:"new@example.test",firstName:"Test",lastName:"Member",role:"warehouse_keeper",password};
  assert.equal((await write("/clubs/me/members",{...input,activationChannel:"email"},president)).status,400);
  assert.equal((await write("/clubs/me/members",{...input,role:"presidente"},president)).status,403);
  await pg.exec("SELECT setval(pg_get_serial_sequence('users','id'),1000); SELECT setval(pg_get_serial_sequence('club_memberships','id'),1000)");
  const created=await write("/clubs/me/members",{...input,activationChannel:"direct"},president);
  assert.equal(created.status,201,JSON.stringify(created));
  await pg.exec("UPDATE users SET created_at=now() WHERE email='new@example.test'");
  assert.equal((await login(input.email,"warehouse_keeper")).data.role,"warehouse_keeper");
  assert.equal((await login(input.email,"admin")).status,403);
  assert.ok(routes.assignableMemberRoles.every(role=>Object.values(routes.memberAreaRoles).some(roles=>roles.includes(role))));
  console.log("PASS president restoration, distinct areas, preserved credentials, protected role and direct staff access.");
};
