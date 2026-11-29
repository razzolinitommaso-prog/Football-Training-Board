const assert=require('node:assert/strict');
module.exports=async({pg,base,call,bcrypt})=>{
 const personal=await bcrypt.hash('KEY123',4),account=await bcrypt.hash('Account!Pass123',4);
 await pg.query(`INSERT INTO player_parent_delegates(id,club_id,player_id,first_name,last_name,email,phone,access_code,is_active,personal_access_code_hash,access_version) VALUES
 (4401,1,101,'Parent','Legacy','PARENT@EXAMPLE.TEST','+39 333 1234567','INITIAL123',true,$1,'v1'),
 (4402,1,102,'Parent','Initial','initial@example.test',null,'START12345',true,null,'v2'),
 (4403,1,102,'Parent','Activated','activated@example.test',null,'OLDINITIAL',true,null,'v3'),
 (4404,2,201,'Parent','Other','parent@example.test',null,'OTHER12345',true,$1,'v4')`,[personal]);
 const send=async(data)=>{const r=await fetch(base+'/auth/parent-sign-in',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(data)});return {status:r.status,data:await r.json()};};
 let r=await send({contact:' parent@example.test ',password:'key123',clubId:1});assert.equal(r.status,200,JSON.stringify(r));assert.equal(r.data.parentDelegate.id,4401);assert.equal(r.data.parentDelegate.requiresPersonalAccessCode,false);
 assert.equal((await send({contact:'parent@example.test',password:'KEY123'})).status,409,'same contact/key in different clubs needs explicit club');
 assert.equal((await send({contact:'parent@example.test',password:'INITIAL123',clubId:1})).status,401,'old initial credential cannot replace personal key');
 r=await send({contact:'+393331234567',password:'KEY123',clubId:1});assert.equal(r.status,200,JSON.stringify(r));
 r=await send({contact:'initial@example.test',password:'START12345',clubId:1});assert.equal(r.status,200);assert.equal(r.data.parentDelegate.requiresPersonalAccessCode,true);
 await pg.query(`INSERT INTO account_activations(kind,club_id,subject_id,digest,channel,destination,issued_at,expires_at,used_at,status,existing_account,login_hash) VALUES('parent',1,4403,'digest-test','email','activated@example.test',now(),now()+interval '1 day',now(),'sent',false,$1)`,[account]);
 r=await send({contact:'ACTIVATED@example.test',password:'Account!Pass123',clubId:1});assert.equal(r.status,200,JSON.stringify(r));
 assert.equal((await send({contact:'activated@example.test',password:'OLDINITIAL',clubId:1})).status,401);
 await pg.query('UPDATE player_parent_delegates SET personal_access_code_hash=$1 WHERE id=4403',[personal]);
 assert.equal((await send({contact:'activated@example.test',password:'Account!Pass123',clubId:1})).status,401,'personal change replaces old activation password');
 const personalLogin=await send({contact:'activated@example.test',password:'KEY123',clubId:1});assert.equal(personalLogin.status,200);
 const profile=await call('/account/profile',{authorization:'Bearer '+personalLogin.data.authToken});assert.equal(profile.status,200,JSON.stringify(profile));assert.equal(profile.data.directParentLogin,false);assert.equal(profile.data.personalHash,undefined);
 await pg.exec('UPDATE player_parent_delegates SET is_active=false WHERE id=4401');
 assert.equal((await send({contact:'parent@example.test',password:'KEY123',clubId:1})).status,401);
 assert.equal((await send({contact:'activated@example.test',password:'wrong-secret',clubId:1})).status,401);
 const writeRule=async(method,role='technical_director',teamId=11)=>{const r=await fetch(base+'/callup-rules/'+teamId,{method,headers:{'content-type':'application/json','x-role':role},...(method==='PUT'?{body:JSON.stringify({sessions:2,minimum:1,allowUnratedConduct:true})}:{})});return r.status;};
 await pg.exec("UPDATE matches SET date='2099-11-30T15:00:00Z' WHERE id=501");
 assert.equal(await writeRule('PUT'),204);assert.ok((await call('/callup-rules?teamId=11',{'x-role':'technical_director'})).data.teams[0].rule);
 assert.ok((await call('/matches/501/callup-eligibility',{'x-role':'technical_director'})).data?.rule);
 assert.equal(await writeRule('DELETE','coach'),403);assert.equal(await writeRule('DELETE','technical_director',22),403);
 assert.equal(await writeRule('DELETE'),204);assert.equal((await call('/callup-rules?teamId=11',{'x-role':'technical_director'})).data.teams[0].rule,null);
 assert.equal((await call('/matches/501/callup-eligibility',{'x-role':'technical_director'})).data,null);
 assert.equal(await writeRule('DELETE'),204,'no rule is idempotent');
 assert.equal(await writeRule('PUT'),204,'rule can be added again');
 console.log('PASS direct parent login: personal and six-character keys, normalized contacts, initial setup, activation password, retired credentials blocked, active delegates and club ambiguity. PASS rule deletion: authorized scope, no-rule state and re-creation.');
};
