const fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript'),assert=require('node:assert/strict');
const mod={exports:{}};vm.runInNewContext(ts.transpileModule(fs.readFileSync('lib/api-zod/src/team-display-order.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{module:mod,exports:mod.exports});
const compare=mod.exports.compareTeamCategories;
const names=['Piccoli Amici','Primi Calci 1° anno','Primi Calci 2° anno','Pulcini 1° anno','Pulcini 2° anno','Esordienti 1° anno','Esordienti 2° anno'];
for(let rotation=0;rotation<7;rotation++){
 const input=[...names.slice(rotation),...names.slice(0,rotation)].reverse().map((name,id)=>({id,name,category: name.includes('1°')?'1° anno':'2° anno',ageGroup:name.includes('1°')?'1° anno':'2° anno'}));
 assert.deepEqual(input.sort(compare).map(t=>t.name),names);
}
assert(compare({name:'Primi Calci secondo anno'},{name:'Pulcini primo anno'})<0);
assert(compare({name:'Pulcini primo anno'},{name:'Pulcini 2º anno'})<0);
assert(compare({name:'2019',category:'Primi Calci 1° anno'},{name:'2016',category:'Pulcini 1° anno'})<0);
assert(compare({name:'Squadra 2'},{name:'Squadra 10'})<0);
assert(compare({name:'Alias B',category:'Primi Calci',ageGroup:'1° anno'},{name:'Alias A',category:'Primi Calci',ageGroup:'2° anno'})<0);
console.log('PASS category-first team order: mixed years, rotations, ordinal/text variants, numeric names and fallback labels.');
