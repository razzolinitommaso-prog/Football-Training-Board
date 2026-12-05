// Executes the actual rotation helpers and the existing normalizers, with no DB/session access.
const fs = require("fs"),
  path = require("path"),
  vm = require("vm"),
  assert = require("assert/strict"),
  { createRequire } = require("module");
const root = process.env.FTB_TEST_ROOT || path.resolve(__dirname, "..");
const ts = require(path.join(root, "node_modules/typescript"));
const lib = path.join(root, "artifacts/football-training-board/src/lib");
function load(file, extra = {}) {
  const module = { exports: {} };
  const localRequire = createRequire(file);
  vm.runInNewContext(
    ts.transpileModule(fs.readFileSync(file, "utf8"), {
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.CommonJS,
      },
    }).outputText,
    {
      module,
      exports: module.exports,
      require: (name) =>
        name === "./match-lineup"
          ? load(path.join(lib, "match-lineup.ts"))
          : name === "@workspace/api-zod"
            ? load(path.join(root, "lib/api-zod/src/match-rotation-summary.ts"))
            : name === "./match-report"
              ? load(path.join(root, "lib/api-zod/src/match-report.ts"))
              : localRequire(name),
      ...extra,
    },
  );
  return module.exports;
}
function extract(file, names, extra = {}) {
  const text = fs.readFileSync(file, "utf8"),
    ast = ts.createSourceFile(
      file,
      text,
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.TSX,
    );
  const source =
    ast.statements
      .filter(
        (n) => ts.isFunctionDeclaration(n) && names.includes(n.name?.text),
      )
      .map((n) => n.getText(ast))
      .join("\n") +
    "\nmodule.exports={" +
    names.join(",") +
    "};";
  const module = { exports: {} };
  vm.runInNewContext(
    ts.transpileModule(source, {
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.CommonJS,
      },
    }).outputText,
    { module, exports: module.exports, ...extra },
  );
  return module.exports;
}
const rotation = load(path.join(lib, "match-period-rotation.ts"));
const actual = extract(
  path.join(
    root,
    "artifacts/football-training-board/src/pages/calendari/TeamCalendar.tsx",
  ),
  ["defaultPeriodsForTeam", "ensurePlanPeriods", "copyLineupAlternative"],
  { periodMinutes: rotation.periodMinutes },
);
const backend = extract(
  path.join(root, "artifacts/api-server/src/routes/matches.ts"),
  ["normalizeMatchPlan", "preserveMatchReport"],
  { matchReportSchema: load(path.join(root, "lib/api-zod/src/match-report.ts")).matchReportSchema, isDeepStrictEqual: require("node:util").isDeepStrictEqual },
);
const zodReq = createRequire(path.join(root, "lib/api-zod/package.json"));
const reportFile = path.join(root, "lib/api-zod/src/match-report.ts");
const reportModule = { exports: {} };
vm.runInNewContext(
  ts.transpileModule(fs.readFileSync(reportFile, "utf8"), {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
    },
  }).outputText,
  { module: reportModule, exports: reportModule.exports, require: zodReq },
);
const json = (x) => JSON.parse(JSON.stringify(x)),
  same = (a, b, message) => assert.deepEqual(json(a), json(b), message);
const defaults = actual.defaultPeriodsForTeam(
  "scuola_calcio",
  "Primi Calci",
  "",
);
const saved = {
  fourthTime: true,
  periods: [
    ...defaults.map((p, i) => ({
      ...p,
      minutes: i === 0 ? "18" : p.minutes,
      lineupPlayerIds: [i + 1],
    })),
    {
      key: "t4",
      label: "4° tempo",
      minutes: "17",
      module: "2-2",
      lineupPlayerIds: [8, 9],
      lineupStarterCount: 1,
      lineupPositions: { 8: { x: 25, y: 50 } },
      lineupDrawings: [],
      lineupAlternatives: [
        {
          id: "alt",
          title: "Alternativa",
          module: "2-2",
          lineupPlayerIds: [9, 8],
          lineupStarterCount: 1,
          lineupPositions: { 9: { x: 40, y: 50 } },
          lineupDrawings: [],
        },
      ],
    },
  ],
};
let reopened = actual.ensurePlanPeriods(json(saved), defaults);
assert.equal(reopened.periods.length, 4);
assert.equal(reopened.periods[0].minutes, "18");
assert.equal(reopened.periods[3].minutes, "17");
same(reopened.periods[3].lineupPlayerIds, [8, 9]);
same(reopened.periods[3].lineupPositions, saved.periods[3].lineupPositions);
same(
  reopened.periods[3].lineupAlternatives,
  saved.periods[3].lineupAlternatives,
);
const selected = new Set(Array.from({ length: 10 }, (_, i) => i + 1)),
  limit = () => 5;
const initial = defaults.map((p, i) => ({
  ...p,
  ...(i === 0 ? { lineupPlayerIds: [...selected], lineupStarterCount: 5 } : {}),
}));
const three = rotation.rotateMatchPeriods(initial, selected, limit);
const units = rotation.rotationUnits(three);
same(
  units.map((u) => u.minutes),
  [12, 12, 6, 6],
);
same(
  units.map((u) => u.period.lineupPlayerIds.slice(0, 5)),
  [
    [1, 2, 3, 4, 5],
    [6, 7, 8, 9, 10],
    [1, 2, 3, 4, 5],
    [6, 7, 8, 9, 10],
  ],
);
const totals = rotation.plannedPlayerMinutes(three, selected, limit);
assert.ok(Object.values(totals).every((value) => value === 18));
assert.equal(
  Object.values(totals).reduce((a, b) => a + b, 0),
  180,
);
same(
  rotation.rotateMatchPeriods(three, selected, limit),
  three,
  "Repeated rotation is stable",
);
const linked = rotation.rotateMatchPeriods(
  initial.map((p) =>
    p.key === "t3"
      ? { ...p, boardId: 90, boardUrl: "/board/90", module: "2-2" }
      : p,
  ),
  selected,
  limit,
);
assert.equal(
  linked[2].secondPart.boardId,
  undefined,
  "Second part does not impersonate first-part board",
);
assert.equal(linked[2].secondPart.module, "2-2");
const custom = three.map((p) =>
  p.key === "t3" ? { ...p, thirdPartMinutes: 4 } : p,
);
same(
  rotation.rotationUnits(custom).map((u) => u.minutes),
  [12, 12, 4, 8],
);
const splitSaved = actual.ensurePlanPeriods(
  { periods: three, fourthTime: false },
  defaults,
);
same(splitSaved.periods[2].secondPart, three[2].secondPart);
let four = rotation.toggleFourthPeriod(
  { periods: three, fourthTime: false },
  true,
);
four = {
  ...four,
  periods: rotation.rotateMatchPeriods(four.periods, selected, limit),
};
same(
  rotation.rotationUnits(four.periods).map((u) => u.minutes),
  [12, 12, 12, 12],
);
assert.ok(
  Object.values(
    rotation.plannedPlayerMinutes(four.periods, selected, limit),
  ).every((v) => v === 24),
);
four.periods[3] = {
  ...four.periods[3],
  lineupPositions: { 6: { x: 25, y: 75 } },
};
const disabled = rotation.toggleFourthPeriod(four, false),
  enabled = rotation.toggleFourthPeriod(disabled, true);
same(
  enabled.periods[3],
  four.periods[3],
  "Disabling and enabling preserves t4",
);
same(
  disabled.periods[2].secondPart,
  three[2].secondPart,
  "Dormant split lineup retained",
);
const manual = three.map((p, i) =>
  i === 1
    ? {
        ...p,
        lineupPlayerIds: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
        lineupStarterCount: 5,
        rotationAuto: false,
      }
    : p,
);
const kept = rotation.rotateMatchPeriods(manual, selected, limit);
same(
  kept[1].lineupPlayerIds.slice(0, 5),
  [1, 2, 3, 4, 5],
  "Manual selection protected",
);
const forced = rotation.rotateMatchPeriods(
  manual,
  selected,
  limit,
  new Set(),
  true,
);
same(forced[1].lineupPlayerIds.slice(0, 5), [6, 7, 8, 9, 10]);
const emptyBench = manual.map((p, i) =>
  i === 1 ? { ...p, lineupStarterCount: 0 } : p,
);
assert.equal(
  rotation.rotateMatchPeriods(emptyBench, selected, limit)[1]
    .lineupStarterCount,
  0,
  "Explicit empty field remains empty",
);
const removed = rotation.rotateMatchPeriods(
  three,
  new Set([...selected].filter((id) => id !== 8)),
  limit,
);
assert.ok(
  rotation
    .rotationUnits(removed)
    .every((u) => !u.period.lineupPlayerIds.includes(8)),
);
const keepers = rotation.rotateMatchPeriods(
  initial,
  selected,
  limit,
  new Set([1, 6]),
);
assert.ok(
  rotation
    .rotationUnits(keepers)
    .every(
      (u) =>
        u.period.lineupPlayerIds
          .slice(0, u.period.lineupStarterCount)
          .filter((id) => [1, 6].includes(id)).length === 1,
    ),
);
const odd = rotation.rotateMatchPeriods(
  initial.map((p, i) => (i ? { ...p, lineupPlayerIds: undefined } : p)),
  new Set([1, 2, 3, 4, 5, 6, 7]),
  limit,
);
const oddTotals = Object.values(
  rotation.plannedPlayerMinutes(odd, new Set([1, 2, 3, 4, 5, 6, 7]), limit),
);
assert.equal(
  oddTotals.reduce((a, b) => a + b, 0),
  180,
);
assert.ok(Math.max(...oddTotals) - Math.min(...oddTotals) <= 12);
const report = rotation.seedMatchReport(three, selected, limit);
assert.equal(report.periods.length, 3);
assert.equal(report.substitutions.length, 5);
assert.ok(report.substitutions.every((e) => e.period === 2 && e.minute === 6));
const analysis = reportModule.exports.analyseMatchReport(
  report,
  [...selected],
  5,
);
same(analysis.errors, []);
same(
  analysis.minutes,
  totals,
  "Actual report seeding agrees with planned minutes",
);
assert.equal(
  rotation.seedMatchReport(four.periods, selected, limit).substitutions.length,
  0,
);
const reported = { periods: three, fourthTime: false, postMatchReport: report };
const added = rotation.toggleFourthPeriod(reported, true);
assert.equal(added.postMatchReport.periods.length, 4);
same(added.postMatchReport.substitutions, report.substitutions);
same(rotation.toggleFourthPeriod(added, false).postMatchReport, report);
assert.throws(
  () =>
    rotation.toggleFourthPeriod(
      {
        ...added,
        postMatchReport: {
          ...added.postMatchReport,
          periods: added.postMatchReport.periods.map((p, i) =>
            i === 3 ? { ...p, starters: [1] } : p,
          ),
        },
      },
      false,
    ),
  /resoconto/,
);
const oldClient = {
  periods: three.map(({ secondPart, thirdPartMinutes, ...p }) => p),
};
backend.preserveMatchReport(oldClient, {
  periods: custom,
  fourthPeriodDraft: four.periods[3],
});
same(oldClient.periods[2].secondPart, custom[2].secondPart);
assert.equal(oldClient.periods[2].thirdPartMinutes, 4);
same(oldClient.fourthPeriodDraft, four.periods[3]);
const adult = actual.defaultPeriodsForTeam(
  "prima_squadra",
  "Prima squadra",
  "",
);
assert.equal(adult.length, 2);
assert.equal(
  actual.ensurePlanPeriods({ periods: adult }, adult).periods.length,
  2,
);
assert.equal(rotation.periodMinutes("15,5"), 15.5);
const reordered = actual.ensurePlanPeriods(
  { periods: [three[1], three[0], three[2]] },
  defaults,
);
same(
  reordered.periods.map((p) => p.key),
  ["t2", "t1", "t3"],
  "Saved order retained",
);
const formatSource = three.map((p) =>
  p.key === "t3" ? { ...p, module: "2-2", format: "5v5" } : p,
);
const formatFourth = rotation.toggleFourthPeriod(
  { periods: formatSource },
  true,
).periods[3];
assert.equal(formatFourth.module, "2-2");
assert.equal(formatFourth.format, "5v5");
console.log(
  "PASS match rotation: saved t4/minutes/positions/alternatives, split third, 4 full periods, unequal split, uneven rosters, keepers, manual overrides, roster removal, report minutes, protected completed reports, older clients, two-period legacy plans. No real data used.",
);


// Comparison cell locks must not turn the whole period manual.
const eight = new Set([1,2,3,4,5,6,7,8]);
let balanced = rotation.rotateMatchPeriods(initial, eight, limit);
const originalBalanced = json(balanced);
balanced = rotation.selectRotationCell(balanced, eight, limit, new Set(), 't2', 1, false);
assert.equal(balanced[1].rotationLocks[1], 'T');
assert.ok(balanced[1].lineupPlayerIds.slice(0,5).includes(1));
const balanceValues = Object.values(rotation.plannedPlayerMinutes(balanced,eight,limit));
assert.equal(Math.max(...balanceValues)-Math.min(...balanceValues),6,'8 children / 5 places / 36 min: best attainable 6 minute spread');
assert.equal(balanceValues.reduce((s,v)=>s+v,0),180);
assert.equal(originalBalanced[1].rotationLocks,undefined,'No mutation of input');
balanced = rotation.selectRotationCell(balanced,eight,limit,new Set(),'t3-second',8,false);
assert.equal(balanced[2].secondPart.rotationLocks[8],'T');
assert.ok(balanced[2].secondPart.lineupPlayerIds.slice(0,5).includes(8));
assert.ok(balanced[1].lineupPlayerIds.slice(0,5).includes(1),'Earlier cell constraint retained');
const reloadedCells = actual.ensurePlanPeriods({periods:json(balanced)},defaults);
same(reloadedCells.periods[1].rotationLocks,{1:'T'},'Cell locks persist on reopen');
same(reloadedCells.periods[2].secondPart.rotationLocks,{8:'T'});
const allFixed = balanced.map((p,i)=> i===1 ? {...p,rotationLocks:{1:'T',2:'T',3:'T',4:'T',5:'T'}}:p);
assert.throws(()=>rotation.selectRotationCell(allFixed,eight,limit,new Set(),'t2',6,false),/posti in campo/);
const bothNatural = rotation.selectRotationCell(balanced,eight,limit,new Set([1,2]),'t2',2,false);
assert.ok([1,2].every(id=>bothNatural[1].lineupPlayerIds.slice(0,5).includes(id)), 'A natural keeper can also start outfield');
const excluded = rotation.rotateMatchPeriods(balanced,new Set([...eight].filter(id=>id!==8)),limit);
assert.ok(rotation.rotationUnits(excluded).every(u=>!u.period.lineupPlayerIds.includes(8)));
same(rotation.rotateMatchPeriods(balanced,eight,limit),balanced,'Cell rebalance stable');
const againForced=rotation.rotateMatchPeriods(balanced,eight,limit,new Set(),true);
assert.equal(againForced[1].rotationLocks,undefined,'Explicit regeneration clears subsequent cell constraints');
same(againForced[0].lineupPlayerIds,balanced[0].lineupPlayerIds,'Explicit subsequent regeneration preserves the first formation even with cell locks');
const firstCellLocked=rotation.selectRotationCell(balanced,eight,limit,new Set(),'t1',8,false);
same(rotation.rotateMatchPeriods(firstCellLocked,eight,limit,new Set(),true)[0].lineupPlayerIds,firstCellLocked[0].lineupPlayerIds,'First partial-lock formation remains unchanged on explicit regeneration');
const frozenReport={periods:json(balanced),postMatchReport:json(report)};
rotation.selectRotationCell(frozenReport.periods,eight,limit,new Set(),'t2',2,false);
same(frozenReport.postMatchReport,report,'No actual report mutation');
console.log('PASS comparison cells: optimal sample balance, individual constraints, split third, reopen, incompatible choices, keepers, roster removal, stable recalculation, report untouched.');


const presentation = extract(path.join(lib,'match-presentation.ts'),['isUpcomingMatch','upcomingFirst']);
const clock = Date.parse('2026-11-06T10:00:00Z');
const list = [{id:1,date:'2026-10-30T10:00:00Z'}, {id:2,date:'2026-11-14T10:00:00Z'}, {id:3,date:'2026-11-07T10:00:00Z'}, {id:4,date:'2026-11-08T10:00:00Z',isPostponed:true,rescheduleTbd:true}, {id:5,date:'2026-11-09T10:00:00Z',status:'cancelled'}, {id:6,date:'2026-11-08T10:00:00Z',result:'2-1'}, {id:7,date:'2026-10-29T10:00:00Z',isPostponed:true,rescheduleDate:'2026-11-10T10:00:00Z'}];
same(presentation.upcomingFirst(list,clock).filter(m=>presentation.isUpcomingMatch(m,clock)).map(m=>m.id),[3,7,2]);
same(list.map(m=>m.id),[1,2,3,4,5,6,7],'Ordering does not mutate source records');
assert.equal(presentation.isUpcomingMatch({date:'invalid'},clock),false);
assert.equal(presentation.isUpcomingMatch({date:'2026-11-07T10:00:00Z',result:'—'},clock),true,'A placeholder result is not a played game');
assert.equal(presentation.isUpcomingMatch({date:'2027-01-01T10:00:00Z',__timelineView:'postponed-original'},clock),false);
console.log('PASS match ordering: next game first, recovery date, played/cancelled/TBD excluded, originals preserved.');

const lineup = load(path.join(lib,'match-lineup.ts'));
const natural = id => id === 1;
const retained = { id: 'plan-a', lineupPlayerIds: [1,2,3,4,5] };
const prepared = {...frozenReport, periods: frozenReport.periods.map((p,i)=>i ? p : {...p,boardId:12,lineupAlternatives:[retained]}), fourthPeriodDraft: {key:'t4',minutes:'12',lineupPlayerIds:[1]}};
const reset = rotation.clearMatchLineups(prepared);
assert.ok(rotation.rotationUnits(reset.periods).every(u => u.period.lineupManual && u.period.lineupStarterCount === 0 && !u.period.lineupPlayerIds.length));
assert.equal(reset.fourthPeriodDraft.lineupStarterCount,0);
assert.equal(reset.periods[0].boardId,null);
assert.equal(prepared.periods[0].boardId,12);
same(reset.periods[0].lineupAlternatives,[retained]);
same(reset.postMatchReport,report);
same(reset.periods.map(p=>p.minutes),prepared.periods.map(p=>p.minutes));
const manualReset = rotation.editManualLineupCell(reset.periods,eight,limit,'t3-second',3,false);
const resetReopened = actual.ensurePlanPeriods(json({...reset,periods:manualReset}),defaults);
const recalculated = rotation.rotateMatchPeriods(resetReopened.periods,eight,limit,new Set([1]));
same(lineup.matchPeriodByKey(recalculated,'t3-second').lineupPlayerIds,[3]);
assert.equal(lineup.splitMatchLineup(recalculated[2],5).starters.length,0,'3A stays blank');
assert.equal(lineup.splitMatchLineup(recalculated[0],5).starters.length,0,'Auto balance must not refill the first lineup');

const formation = {key:'t1',minutes:'12',lineupPlayerIds:[1,2,3,4,5,6,7,8],lineupStarterCount:5,lineupPositions:{1:{x:50,y:90},2:{x:50,y:30}}};
const replaceKeeper = lineup.setLineupKeeper(formation,2,5,eight,natural);
assert.equal(lineup.lineupKeeper(replaceKeeper,replaceKeeper.lineupPlayerIds.slice(0,5),natural),2);
same(replaceKeeper.lineupPositions,{1:{x:50,y:30},2:{x:50,y:90}});
const fromBench = lineup.setLineupKeeper(formation,8,5,eight,natural);
assert.equal(fromBench.lineupStarterCount,5);
assert.ok(fromBench.lineupPlayerIds.slice(0,5).includes(1));
assert.equal(fromBench.lineupPlayerIds[0],8);
assert.equal(lineup.setLineupKeeper(formation,99,5,eight,natural),formation);

const gameKeeper = rotation.designateMatchKeeper(reset,'all',2,eight,limit,natural);
assert.ok(rotation.rotationUnits(gameKeeper.periods).every(u => u.period.lineupGoalkeeperId === 2));
assert.equal(rotation.toggleFourthPeriod({...gameKeeper,postMatchReport:undefined},true).periods[3].lineupGoalkeeperId,2);
const segmentKeeper = rotation.designateMatchKeeper(gameKeeper,'t3-second',1,eight,limit,natural);
assert.equal(lineup.matchPeriodByKey(segmentKeeper.periods,'t3-second').lineupGoalkeeperId,1);
assert.equal(segmentKeeper.periods[2].lineupGoalkeeperId,2);
same(segmentKeeper.postMatchReport,report);
const legacyKeeperClient = json({periods:segmentKeeper.periods});
delete legacyKeeperClient.periods[0].lineupGoalkeeperId;
delete legacyKeeperClient.periods[0].lineupManual;
delete legacyKeeperClient.periods[2].secondPart.lineupGoalkeeperId;
backend.preserveMatchReport(legacyKeeperClient,segmentKeeper);
assert.equal(legacyKeeperClient.matchGoalkeeperId,2);
assert.equal(legacyKeeperClient.periods[0].lineupGoalkeeperId,2);
assert.equal(legacyKeeperClient.periods[0].lineupManual,true);
assert.equal(legacyKeeperClient.periods[2].secondPart.lineupGoalkeeperId,1);
legacyKeeperClient.periods[0].lineupGoalkeeperId=null;
backend.preserveMatchReport(legacyKeeperClient,segmentKeeper);
assert.equal(legacyKeeperClient.periods[0].lineupGoalkeeperId,null,'Explicit removal stays removed');
console.log('PASS manual reset, rotation isolation, keeper promotion/swap, 3B, fourth and legacy saves.');


// The coach can leave empty slots in automatic mode, or bench the entire roster at once.
let individuallyBenched = balanced;
const removedFromThirdB = new Set();
for (let index = 0; index < eight.size; index++) {
  const current = lineup.matchPeriodByKey(individuallyBenched, "t3-second");
  const id = lineup.splitMatchLineup(current, 5).starters.find(id => !removedFromThirdB.has(id));
  if (id === undefined) break;
  removedFromThirdB.add(id);
  individuallyBenched = rotation.selectRotationCell(individuallyBenched, eight, limit, new Set(), "t3-second", id, true);
}
const emptyThirdB = lineup.splitMatchLineup(lineup.matchPeriodByKey(individuallyBenched, "t3-second"), 5);
same(emptyThirdB.starters, []);
same(emptyThirdB.reserves, [...eight]);

const allBenched = rotation.clearMatchLineups(prepared, eight);
const benchedReloaded = actual.ensurePlanPeriods(json(allBenched), defaults);
const summaryReloaded = rotation.rotateMatchPeriods(benchedReloaded.periods, eight, limit);
for (const { period } of rotation.rotationUnits(summaryReloaded)) {
  const { starters, reserves } = lineup.splitMatchLineup(period, 5);
  same(starters, []);
  same(reserves, [...eight]);
  assert.equal(period.lineupManual, true);
}
same(allBenched.fourthPeriodDraft.lineupPlayerIds, [...eight]);
same(allBenched.periods[0].lineupAlternatives, [retained]);
same(allBenched.postMatchReport, report);
let rebuiltFromBench = rotation.editManualLineupCell(summaryReloaded, eight, limit, "t1", 8, false);
rebuiltFromBench = rotation.editManualLineupCell(rebuiltFromBench, eight, limit, "t1", 3, false);
const edited = rotation.rotateMatchPeriods(rebuiltFromBench, eight, limit);
same(lineup.splitMatchLineup(edited[0], 5).starters, [8, 3]);
same(lineup.splitMatchLineup(edited[1], 5).reserves, [...eight]);
assert.equal(lineup.splitMatchLineup(edited[1], 5).starters.length, 0);
console.log("PASS all-bench: individual reserve constraints, bulk reset, reload, manual order and independent segments.");

const splitAll = saved.periods.map((period, index) => ({
  ...period,
  splitAtHalf: true,
  ...(index === 0 ? { firstPartMinutes: 7 } : {}),
  secondPart: { lineupPlayerIds: [index === 3 ? 9 : index + 5], lineupStarterCount: 1 },
  lineupStarterCount: 1,
}));
const splitUnits = rotation.rotationUnits(splitAll);
same(splitUnits.map(unit => unit.period.key), ["t1", "t1-second", "t2", "t2-second", "t3", "t3-second", "t4", "t4-second"]);
assert.equal(splitUnits[0].minutes, 7);
assert.equal(splitUnits[1].minutes, 11);
const allCalled = new Set([1, 2, 3, 5, 6, 7, 8, 9]);
const splitReport = rotation.seedMatchReport(splitAll, allCalled, limit);
assert.equal(splitReport.periods.length, 4);
same(splitReport.substitutions.map(change => [change.period, change.minute]), [[0, 7], [1, 6], [2, 6], [3, 8.5]], "Substitutions use the correct period and minute");
const projected = load(path.join(root, "lib/api-zod/src/match-rotation-summary.ts"))
  .buildMatchRotationSummary({ periods: splitAll, postMatchReport: splitReport }, [...allCalled].map(id => ({ id, firstName: "P", lastName: String(id) })), 5);
assert.ok(projected.hasReport);
for (const row of projected.rows) assert.equal(row.actualMinutes, row.plannedMinutes);
const disabledSplit = splitAll.map((p, i) => i === 0 ? { ...p, splitAtHalf: false } : p);
assert.ok(!rotation.rotationUnits(disabledSplit).some(unit => unit.period.key === "t1-second"));
assert.equal(lineup.matchPeriodByKey(disabledSplit, "t1-second").lineupPlayerIds[0], 5);
const clientWithoutSplitFields = { periods: [{ ...splitAll[0] }] };
delete clientWithoutSplitFields.periods[0].splitAtHalf;
delete clientWithoutSplitFields.periods[0].firstPartMinutes;
backend.preserveMatchReport(clientWithoutSplitFields, { periods: splitAll });
assert.equal(clientWithoutSplitFields.periods[0].splitAtHalf, true);
assert.equal(clientWithoutSplitFields.periods[0].firstPartMinutes, 7);
clientWithoutSplitFields.periods[0].splitAtHalf = false;
backend.preserveMatchReport(clientWithoutSplitFields, { periods: splitAll });
assert.equal(clientWithoutSplitFields.periods[0].splitAtHalf, false);
console.log("PASS optional mid-period switches: all four segments, manual duration, report totals, and retained inactive/legacy drafts.");

const sharedFractions = load(path.join(root, "lib/api-zod/src/match-rotation-summary.ts"));
const fourParts = [{
  key: "t1", label: "1° tempo", minutes: "10", fractionCount: 4,
  lineupPlayerIds: [1], lineupStarterCount: 1,
  secondPart: { lineupPlayerIds: [2], lineupStarterCount: 1 },
  additionalParts: [{ lineupPlayerIds: [1], lineupStarterCount: 1 }, { lineupPlayerIds: [2], lineupStarterCount: 1, boardId: 900 }],
}];
same(rotation.rotationUnits(fourParts).map(u => [u.period.key, u.minutes, u.start]),
  [["t1", 2.5, 0], ["t1-second", 2.5, 2.5], ["t1-part-3", 2.5, 5], ["t1-part-4", 2.5, 7.5]]);
const fractionCalled = new Set([1, 2]);
const actualFractions = rotation.seedMatchReport(fourParts, fractionCalled, () => 1);
same(actualFractions.substitutions.map(change => [change.minute, change.outPlayerId, change.inPlayerId]), [[2.5, 1, 2], [5, 2, 1], [7.5, 1, 2]]);
const fractionView = sharedFractions.buildMatchRotationSummary({ periods: fourParts, postMatchReport: actualFractions },
  [{ id: 1, firstName: "A", lastName: "A" }, { id: 2, firstName: "B", lastName: "B" }], 1);
same(fractionView.rows.map(row => [row.plannedMinutes, row.actualMinutes]), [[5, 5], [5, 5]]);
same(fractionView.rows[0].cells.map(cell => cell.actualMinutes), [2.5, 0, 2.5, 0]);
assert.throws(()=>rotation.editManualLineupCell(fourParts, fractionCalled, () => 1, "t1-part-3", 2, false),/scegli prima/);
const fractionVacant=rotation.editManualLineupCell(fourParts,fractionCalled,()=>1,"t1-part-3",1,true);
const fractionEdit = rotation.editManualLineupCell(fractionVacant, fractionCalled, () => 1, "t1-part-3", 2, false);
same(lineup.matchPeriodByKey(fractionEdit, "t1-part-3").lineupPlayerIds, [2, 1]);
assert.equal(lineup.matchPeriodByKey(fractionEdit, "t1-part-4").boardId, 900);
const reducedParts = [{ ...fractionEdit[0], fractionCount: 1 }];
assert.equal(rotation.rotationUnits(reducedParts).length, 1);
assert.equal(lineup.matchPeriodByKey(reducedParts, "t1-part-4").boardId, 900);
same(sharedFractions.matchPeriodParts({ key: "t2", minutes: "10", fractionCount: 7 }, false).map(m => Math.round(m * 60)),
  [86, 86, 86, 86, 86, 85, 85]);
const oldClientPlan = { periods: [{ key: "t1" }] };
backend.preserveMatchReport(oldClientPlan, { periods: fourParts });
assert.equal(oldClientPlan.periods[0].fractionCount, 4);
assert.equal(oldClientPlan.periods[0].additionalParts[1].boardId, 900);
console.log("PASS multiple fractions: cumulative substitutions, exact seconds, projected minutes, individual edits, dormant boards and older clients.");

// A real early substitution changes which automatic fourth-period rotation is needed.
const fourthBoundaries = rotation.reportFractionBoundaries(splitAll, allCalled, limit);
const fourthBoundary = fourthBoundaries.find(item => item.key === "t4-second");
const fourthChange = splitReport.substitutions.find(item => item.period === 3);
const earlyEntry = { ...fourthChange, id: "real-fourth", minute: 3, notes: "Ingresso anticipato" };
const corrected = rotation.synchronizeReportFractions({
  ...splitReport, substitutions: [...splitReport.substitutions, earlyEntry],
}, fourthBoundaries);
same(corrected.substitutions.filter(item => item.period === 3).map(item => [item.id, item.minute]), [["real-fourth", 3]]);
same(reportModule.exports.analyseMatchReport(corrected, [...allCalled], 5).errors, []);
const cancelled = rotation.synchronizeReportFractions({
  ...splitReport, fractionOverrides: [fourthBoundary.key],
  substitutions: splitReport.substitutions.filter(item => item.period !== 3),
}, fourthBoundaries);
assert.equal(cancelled.substitutions.some(item => item.period === 3), false);
const readBack = reportModule.exports.matchReportSchema.parse(json(cancelled));
same(readBack.fractionOverrides, [fourthBoundary.key]);
same(rotation.synchronizeReportFractions({ ...readBack, fractionOverrides: [] }, fourthBoundaries).substitutions, splitReport.substitutions);
const { automaticFractions, ...legacyReport } = splitReport;
assert.equal(rotation.synchronizeReportFractions(legacyReport, fourthBoundaries), legacyReport);
console.log("PASS report timeline: early fourth-period entry, cancelled and restored rotation, preserved historical report.");

const fourthUnit = projected.units.find(item => item.key === "t4-second");
const fourthLineupEdit = rotation.setReportUnitLineup(splitReport, fourthUnit, [7], fourthBoundaries);
same(rotation.reportLineupAt(fourthLineupEdit, 3, fourthUnit.start), [7]);
same(fourthLineupEdit.periods[3].starters, splitReport.periods[3].starters);
same(reportModule.exports.matchReportSchema.parse(json(fourthLineupEdit)).fractionLineups["t4-second"], [7]);
same(reportModule.exports.analyseMatchReport(fourthLineupEdit, [...allCalled], 5).errors, []);
const fourthRestored = rotation.setReportUnitLineup(fourthLineupEdit, fourthUnit, fourthBoundary.starters, fourthBoundaries);
same(fourthRestored.substitutions, splitReport.substitutions);
const firstUnit = projected.units[0];
const firstEdited = rotation.setReportUnitLineup(splitReport, firstUnit, [7], fourthBoundaries);
same(rotation.reportLineupAt(firstEdited, 0, 0), [7]);
same(rotation.reportLineupAt(firstEdited, 0, splitUnits[1].start), splitAll[0].secondPart.lineupPlayerIds);
console.log("PASS paired formation lists: kickoff and fourth-fraction edits, automatic downstream rotations and report round-trip.");

const shortThird = { ...report, periods: report.periods.map((period, i) => i === 2 ? { ...period, minutes: 6 } : period) };
const repairedThird = { ...report, periods: report.periods.map((period, i) => i === 2 ? { ...period, minutes: 12 } : period) };
const lineupSaveWithCachedReport = { periods: three, postMatchReport: shortThird };
const reportApproval = { confirmedAt: "2026-11-15T12:00:00Z", confirmedBy: 12 };
backend.preserveMatchReport(lineupSaveWithCachedReport, { periods: three, postMatchReport: repairedThird }, reportApproval, true);
assert.equal(lineupSaveWithCachedReport.postMatchReport.periods[2].minutes, 12);
same(lineupSaveWithCachedReport.postMatchConfirmation, reportApproval);
const reportEdit = { periods: three, postMatchReport: repairedThird };
backend.preserveMatchReport(reportEdit, { periods: three, postMatchReport: shortThird });
assert.equal(reportEdit.postMatchReport.periods[2].minutes, 12);
const withFourth = { periods: added.periods, postMatchReport: added.postMatchReport };
backend.preserveMatchReport(withFourth, { periods: three, postMatchReport: repairedThird }, undefined, true);
assert.equal(withFourth.postMatchReport.periods.length, 4);
console.log("PASS 3B regression: a cached lineup save cannot roll back repaired report duration, report save and fourth-period extension still work.");

// The manager preview gets the saved order and role even when its roster is alphabetical.
const pitchPlan = { matchGoalkeeperId: 2, periods: [{
  key: "t3", minutes: "12", format: "5v5", module: "1-2-1", fractionCount: 2,
  lineupPlayerIds: [3, 2, 1], lineupStarterCount: 2, lineupPositions: { 3: { x: 34, y: 71 } },
  secondPart: { lineupPlayerIds: [1, 3, 2], lineupStarterCount: 2, lineupGoalkeeperId: 1 },
}] };
const pitchRoster = [1, 2, 3].map(id => ({ id, firstName: "Player", lastName: String(id), position: id === 2 ? "GK" : "DC" }));
const pitchSummary = sharedFractions.buildMatchRotationSummary(pitchPlan, pitchRoster, 5, true, true);
same(pitchSummary.units.map(unit => unit.formation.goalkeeperId), [2, 1]);
same(pitchSummary.units.map(unit => unit.formation.module), ["1-2-1", "1-2-1"]);
const playerThree = pitchSummary.rows.find(row => row.playerId === 3);
same(playerThree.cells.map(cell => cell.lineupOrder), [0, 1]);
same(playerThree.cells[0].position, { x: 34, y: 71 });
assert.equal(playerThree.cells[1].position, undefined);
const publicPitch = sharedFractions.buildMatchRotationSummary(pitchPlan, pitchRoster.slice(0, 1), 5, false);
assert.equal(publicPitch.units[0].formation, undefined);
assert.equal(publicPitch.rows[0].rosterPosition, undefined);
assert.equal(publicPitch.rows[0].cells[1].lineupOrder, undefined);
console.log("PASS manager pitch: saved order, selected goalkeeper, fraction positions and no additional parent metadata.");
const scoreReport = {version:1,goals:[],substitutions:[],periods:[{minutes:12,starters:[1],goalsFor:1,goalsAgainst:0},{minutes:12,starters:[1],goalsFor:0,goalsAgainst:2},{minutes:12,starters:[1],goalsFor:2,goalsAgainst:0},{minutes:12,starters:[1],goalsFor:0,goalsAgainst:0}]};
same(reportModule.exports.matchReportScore(scoreReport),{goalsFor:3,goalsAgainst:2,points:3});
assert.equal(reportModule.exports.matchReportScore({...scoreReport,periods:[{minutes:12,starters:[1]}]}),null);
assert.equal(reportModule.exports.matchReportScore({...scoreReport,periods:[{minutes:12,starters:[1],goalsFor:0,goalsAgainst:0}]}).points,1);
assert.equal(reportModule.exports.matchReportScore({...scoreReport,periods:[{minutes:12,starters:[1],goalsFor:0,goalsAgainst:2}]}).points,0);
assert.match(reportModule.exports.matchReportScoreError(scoreReport),/1° tempo/);
const clubKeys=load(path.join(root,'lib/api-zod/src/championship-match-links.ts')).championshipClubNameKeys;
assert.ok(clubKeys(['ASD Fortis Juventus 1909']).has('borgo san lorenzo'));
assert.ok(!clubKeys(['Other Club']).has('borgo san lorenzo'));
console.log('PASS aggregate score: four periods, 3/1/0, unknown legacy score, scorer consistency and club-specific alias.');

// A coach tap must never invoke rotation, fill the vacancy, or choose an outgoing player.
const coachPlan=Array.from({length:4},(_,i)=>({key:'t'+(i+1),label:(i+1)+' tempo',minutes:'12',lineupPlayerIds:[...eight],lineupStarterCount:5,rotationAuto:true}));
const coachSnapshot=JSON.stringify(coachPlan);
const coachVacancy=rotation.editManualLineupCell(coachPlan,eight,limit,'t2',1,true);
same(lineup.splitMatchLineup(coachVacancy[1],5).starters,[2,3,4,5]);
for(const i of [0,2,3])same(coachVacancy[i],coachPlan[i]);
assert.throws(()=>rotation.editManualLineupCell(coachPlan,eight,limit,'t2',8,false),/scegli prima/);
assert.equal(JSON.stringify(coachPlan),coachSnapshot);
const coachReplacement=rotation.editManualLineupCell(coachVacancy,eight,limit,'t2',8,false);
same(lineup.splitMatchLineup(coachReplacement[1],5).starters,[2,3,4,5,8]);
for(const i of [0,2,3])same(coachReplacement[i],coachPlan[i]);
const coachReopened=rotation.rotateMatchPeriods(JSON.parse(JSON.stringify(coachReplacement)),eight,limit);
same(lineup.splitMatchLineup(coachReopened[1],5).starters,[2,3,4,5,8]);
console.log('PASS coach control: vacancy stays empty, chosen replacement only, full field refused without arbitrary removal, unrelated periods and reopened manual choice preserved.');
