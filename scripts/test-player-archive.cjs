const assert = require("node:assert/strict");

module.exports = async ({ pg, base, call }) => {
  const parent = { "x-role":"parent", "x-child":"101" };
  const secretary = { "x-role":"secretary", "x-club":"2" };
  const post = (path, body, headers = secretary) => fetch(base+path,{
    method:"POST", headers:{ ...headers,"Content-Type":"application/json" }, body:JSON.stringify(body),
  });
  const doc = "data:application/pdf;base64,JVBERi0xLjQ=";
  await pg.exec(`
    UPDATE players SET date_of_birth='2017-01-02',tax_code='ARCHIVE-101',parent_email='parent@example.test' WHERE id=101;
    UPDATE players SET first_name='DO NOT EXPORT' WHERE id=102;
    INSERT INTO player_documents(club_id,player_id,type,file_name,file_type,file_data)
      VALUES (1,101,'medical','certificato.pdf','application/pdf','${doc}'),
             (1,102,'medical','private.pdf','application/pdf','${doc}');
    INSERT INTO player_payments(club_id,player_id,amount,status,payment_type) VALUES (1,101,45,'paid','annual_fee');
  `);
  const downloaded = await call("/parent/player-archive",parent);
  assert.equal(downloaded.status,200,JSON.stringify(downloaded.data));
  const file = downloaded.data;
  const [snapshot] = JSON.parse(file.payload);
  assert.equal(snapshot.profile.parentEmail,"parent@example.test");
  assert.equal(snapshot.history.documents[0].fileData,doc);
  assert.ok(!file.payload.includes("private.pdf"));
  assert.equal(snapshot.history.payments[0].amount,45);
  assert.equal((await post("/player-archive/preview",{file},parent)).status,403);
  assert.equal((await post("/player-archive/preview",{file:{...file,payload:file.payload+" "}})).status,400);
  const preview = await post("/player-archive/preview",{file});
  assert.equal(preview.status,200);
  assert.deepEqual((await preview.json()).teams.map(team=>team.id),[22]);
  const imported = await post("/player-archive/import",{file,teamId:22});
  assert.equal(imported.status,201,await imported.clone().text());
  const { playerId } = await imported.json();
  assert.equal((await post("/player-archive/import",{file,teamId:22})).status,409);
  assert.equal((await post("/player-archive/import",{file,playerId})).status,201);
  const history = await call("/player-archive/history/"+playerId,secretary);
  assert.equal(history.data.length,1);
  assert.equal(history.data[0].source.club,"Club test");
  assert.equal(history.data[0].history.documents[0].fileData,doc);
  assert.equal((await call("/player-archive/history/"+playerId,{...secretary,"x-club":"1"})).status,404);
  assert.equal((await pg.query("SELECT count(*)::int AS count FROM player_payments WHERE club_id=2")).rows[0].count,0);
  console.log("PASS Player archive: signed export, private documents, preview, scoped import, deduplication and historical payments");
};
