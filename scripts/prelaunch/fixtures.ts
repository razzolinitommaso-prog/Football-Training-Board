import { motorTestCatalog, writeGuideline, DIRECTIVE_TYPES } from "@workspace/api-zod";
const guideExample={section:"scuola_calcio" as const,principle:"ftb1:scuola_calcio:8d68906558ae",objective:"Obiettivo del DT da preservare",method:"Giochi e situazioni",observe:"Scelte del giocatore"};
const guideExamples:any[]=[{id:940,title:"Guida per principio",description:guideExample.objective,objectives:guideExample.principle,notes:writeGuideline(guideExample),scheduledAt:"2020-01-01T12:00:00Z",durationMinutes:60,teamId:null,sessionKind:"tipo",sentToUserIds:[1],createdByUserId:2,canEdit:false,status:"scheduled"}];
const directiveTypes= DIRECTIVE_TYPES.map(([value,label])=>({value:String(value),label:String(label)}));
const directiveExamples:any[]=[];
const attachmentFetch=window.fetch.bind(window);
const initialScenario = new URLSearchParams(location.search).get("scenario");
const initialRole=new URLSearchParams(location.search).get("role");
const fixtureTeamPhoto="data:image/svg+xml,"+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="960" height="600"><rect width="960" height="600" fill="#418452"/><rect width="960" height="190" fill="#bedcf3"/><path d="M40 190h880v370H40z M480 190v370" fill="none" stroke="#fff" stroke-width="8"/></svg>');
let tournamentProgramme: { program: unknown[]; planning?: unknown; revision: number } = { program: [], revision: 1 };
let lateReplyStatus = "available";
let clearancePlayerFixture:any={playerId:101,firstName:"Atleta",lastName:"Nullaosta",teamId:11,clubSection:"scuola_calcio",position:null,dateOfBirth:"2015-01-01",statusId:null,status:"pending",archived:false,transferAmount:null,swapPlayerData:null,notes:null,clearanceStartDate:null,clearanceExpiryDate:null,clearanceExpired:false};
let solutionFixturePlan:Record<string,unknown>|null=null;
let fixtureCallupRule:{sessions:number;minimum:number;allowUnratedConduct:boolean}|null={sessions:2,minimum:1,allowUnratedConduct:true};
const team = {
  id: 11,
  clubId: 999,
  name: "Primi Calci 1° anno · Squadra con nome esteso",
  clubSection: "scuola_calcio",
  section: "scuola_calcio",
  category: "Primi Calci",
  seasonId: 70,
  seasonName: "2026/2027",
  playerCount: 2,
  assignedStaff: [{ userId: 1, role: "coach" }],
};
const motorSession = {
  id: "12121212-1212-4212-8212-121212121212",
  revision: 1,
  teamId: 11,
  date: "2026-11-21",
  cycle: "start",
  trainingSessionId: null,
  linkProgram: false,
  programPhase: "centrale",
  tests: motorTestCatalog.map((row) => ({
    id: row.id,
    minutes: row.minutes,
    phase: "centrale",
    link: false,
  })),
  results: { "101": { height: 133, weight: 27, tests: {} } },
  exerciseIds: {},
};
const player = {
  id: 101,
  clubId: 999,
  firstName: "Alessandro",
  lastName: "Giocatore dal cognome molto lungo",
  dateOfBirth: "2019-03-10",
  teamId: 11,
  status: "active",
  registered: true,
  available: true,
  clubSection: "scuola_calcio",
  jerseyNumber: 77,
  height: 133,
  weight: 27,
  notes: "",
  medicalCertificateExpiry: "2027-06-01",
};
const person = {
  id: 3,
  name: "Allenatore con nome e cognome molto lunghi",
  email: "indirizzo.del.collaboratore@example.test",
  phone: null,
  roles: ["coach", "fitness_coach"],
  sections: ["scuola_calcio"],
  teamIds: [11],
  duties: [],
};
const season = {
  id: 70,
  clubId: 999,
  name: "2026/2027",
  startDate: "2026-07-01",
  endDate: "2027-06-30",
  isActive: true,
};
const details = {
  title: "Compenso allenatore",
  role: "coach",
  seasonId: 70,
  compensationCents: 10000,
  reimbursementCents: 0,
  terms: "30",
  allocations: [{ teamId: 11, amountCents: 10000 }],
};
const expenses = {
  dues: [
    {
      id: 1,
      userId: 3,
      contractId: "test",
      name: person.name,
      month: "2026-11",
      dueDate: "2026-12-31",
      amountCents: 10000,
      paidCents: 3000,
      details,
    },
  ],
  receipts: [
    {
      id: "receipt-1",
      dueId: 1,
      userId: 3,
      name: person.name,
      amountCents: 3000,
      paidDate: "2026-11-21",
      method: "cash",
      documentId: null,
      notes: "",
      month: "2026-11",
      details,
    },
  ],
};
export const fixturePayments = [
  {
    id: 1,
    playerId: 101,
    playerName: player.firstName + " " + player.lastName,
    paymentType: "registration_fee",
    description: "Iscrizione · prima rata",
    amount: 190,
    status: "paid",
    paymentDate: "2026-09-15",
    paymentMethod: "cash",
    teamId: 11,
    forecastEligible: true,
  },
  {
    id: 2,
    playerId: 101,
    playerName: player.firstName + " " + player.lastName,
    paymentType: "annual_fee_installment",
    description: "Quota annuale · rata residua",
    amount: 180,
    status: "pending",
    dueDate: "2027-01-30",
    teamId: 11,
    forecastEligible: true,
  },
];
export async function mockResponse(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<Response> {
  const url = new URL(
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.href
          : input.url,
      location.origin,
    ),
    p = url.pathname;
  if(p.startsWith("/api/export-downloads") || /^\/api\/matches\/\d+\/(callups|lineup-sheet)\/pdf$/.test(p))return attachmentFetch(input,init);
  if (!p.startsWith("/api/"))
    return new Response("No external requests in fixture", { status: 403 });
  const pageParams=new URLSearchParams(location.search);
  const financialRole=pageParams.get("role")??new URL(pageParams.get("returnTo")||"/",location.origin).searchParams.get("role")??initialRole??"secretary";
  const canSeeOutflows=["admin","presidente","director"].includes(financialRole);
  const scenario = pageParams.get("scenario") ?? new URL(pageParams.get("returnTo")||"/",location.origin).searchParams.get("scenario") ?? initialScenario;
  if(scenario==="calendar-tournament-days"&&/^\/api\/matches\/(990|991)\/callup-eligibility$/.test(p))return Response.json({weekStart:"2026-12-14",rule:null,rows:[]});
  if(scenario==="calendar-tournament-days"&&/^\/api\/matches\/(990|991)\/callups$/.test(p))return Response.json([]);
  if(scenario==="calendar-tournament-days"&&/^\/api\/matches\/(990|991)\/tournament-day$/.test(p)){
    const games=[990,991].map((id,index)=>({id,opponent:"Avversario del torneo",date:"2026-12-19T10:"+(index===0?"00":"15")+":00Z",location:"Campo test",homeAway:"away",locked:false,plan:null,draft:{matchId:id,duration:15,fractions:[[]]},calledIds:[101]}));
    if(init?.method==="PUT"){
      sessionStorage.setItem("fixture-tournament-payload",String(init.body));
      return Response.json({ok:true,notifications:0});
    }
    return Response.json({key:"legacy:test",date:"2026-12-19",teamId:11,name:"Torneo di Natale e Capodanno Dicomano",capacity:3,editable:true,revision:"fixture-tournament-v1",playerIds:[101],publishedAt:null,meetingAt:"2026-12-19T09:00:00Z",meetingPlace:"Campo test",roster:[{...player,blocked:false,reason:""}],games});
  }
  if (scenario === "secretary-match-documents" && p.startsWith("/api/secretary/match-documents")) {
    if (p.endsWith("/templates") && init?.method === "POST") {
      const body = JSON.parse(String(init.body));
      if (body.teamIds.join(",") !== "11,12" || !body.marks.some((mark: { field: string; page: number }) => mark.field === "Delegazione" && mark.page === 0) || !body.marks.some((mark: { field: string; page: number }) => mark.field === "dirigente_1" && mark.page === 1) || !body.pdf.startsWith("JVBERi0"))
        return Response.json({ error: "Modello di collaudo incompleto" }, { status: 400 });
      sessionStorage.setItem("fixture-referto-template", body.name);
      return Response.json({ id: 1 }, { status: 201 });
    }
    const name = sessionStorage.getItem("fixture-referto-template");
    return Response.json({
      seasons: [{ name: "2026/2027" }], teams: [team, { id: 12, name: "Pulcini 2° anno" }],
      templates: name ? [{ id: 1, name, season: "2026/2027", region: "Toscana", delegation: "Firenze", teamIds: [11, 12] }] : [],
      lineups: [], reports: [],
    });
  }
  if (scenario === "manager-documents" && p === "/api/matches/901/match-referto" && init?.method === "PUT") {
    const { fields, rememberResponsibleClub } = JSON.parse(String(init.body));
    return fields.Giorno === "13" && fields.Mese === "12" && fields.Anno === "2020" &&
      fields.Regione === "Toscana" && fields.Delegazione === "Firenze" &&
      fields["Società responsabile"] === "FCD BORGO SAN LORENZO" && rememberResponsibleClub === true
      ? Response.json({ version: 2 })
      : Response.json({ error: "Data non aggiornata" }, { status: 400 });
  }
  if(scenario==="callup-download" && p==="/api/match-callup-summary")return Response.json([{match:{id:901,teamId:11,teamName:team.name,opponent:"BARBERINO CALCIO 1927",date:"2026-11-21T15:30:00Z",homeAway:"home",competition:"Campionato"},callups:[{id:1,playerId:101,status:"confirmed",playerName:"Atleta collaudo"}]}]);
  if(scenario==='calendar-pilot'){
    if(p==='/api/matches/901'&&init?.method==='PATCH'){
      sessionStorage.setItem('ftb-calendar-patch',String(init.body));return Response.json({id:901,...JSON.parse(String(init.body))});
    }
    if(p==='/api/matches')return Response.json([{id:901,clubId:999,teamId:11,seasonId:70,opponent:'BARBERINO CALCIO 1927',date:'2026-11-21T15:30:00Z',homeAway:'home',competition:'Campionato',isPostponed:false,...JSON.parse(sessionStorage.getItem('ftb-calendar-patch')??'{}')}]);
  }
  if(scenario==="manual-lineup"||scenario==="manual-lineup-report"){
    const roster=Array.from({length:8},(_,i)=>({...player,id:101+i,firstName:'Atleta',lastName:'Collaudo '+(i+1)}));
    if(p==='/api/players'||p==='/api/teams/11/players')return Response.json(roster);
    if(p==='/api/matches/901/callups')return Response.json(roster.map(player=>({id:player.id,matchId:901,playerId:player.id,status:'confirmed',player})));
    if(!solutionFixturePlan)solutionFixturePlan={periods:Array.from({length:4},(_,i)=>({key:'t'+(i+1),label:(i+1)+'° tempo',minutes:'12',format:'5v5',lineupPlayerIds:roster.map(p=>p.id),lineupStarterCount:5,rotationAuto:true})),fourthTime:true};
    if(scenario==='manual-lineup-report'&&!solutionFixturePlan.postMatchReport)solutionFixturePlan.postMatchReport={version:1,periods:Array.from({length:4},()=>({minutes:12,starters:roster.slice(0,5).map(p=>p.id)})),goals:[{id:'goal-fixture',playerId:101,period:0,minute:3}],substitutions:[]};
    if(p==='/api/matches/901/plan'&&init?.method==='PUT'){
      const previousReport=solutionFixturePlan.postMatchReport;
      solutionFixturePlan=JSON.parse(String(init.body)).matchPlan;
      if(!solutionFixturePlan!.postMatchReport&&previousReport)solutionFixturePlan!.postMatchReport=previousReport;
      sessionStorage.setItem('ftb-test-solution-payload',JSON.stringify(solutionFixturePlan));
      return Response.json({id:901,matchPlan:solutionFixturePlan});
    }
    if(p==='/api/matches')return Response.json([{id:901,clubId:999,teamId:11,seasonId:70,opponent:'BARBERINO',date:'2026-11-21T15:30:00Z',homeAway:'home',competition:'Campionato',isPostponed:false,matchPlan:solutionFixturePlan}]);
  }
  if(scenario==="bulk-match-layout" && p==="/api/matches")return Response.json(Array.from({length:113},(_,index)=>({id:3000+index,clubId:999,teamId:11,seasonId:70,teamName:team.name,opponent:`AUDAX RUFINA · squadra ospite numero ${index+1}`,date:new Date(Date.UTC(2027,0,2,14,index)).toISOString(),homeAway:index%2?"home":"away",competition:"Torneo di Natale · programma completo dicembre e gennaio, girone dell’annata",isPostponed:false,notes:null})));
  if(scenario==="player-clearance"){
    if(p==="/api/seasons")return Response.json([{id:70,name:"2026/2027",startDate:"2026-09-01",endDate:"2027-06-30",isActive:true}]);
    if(p==="/api/seasons/70/observed-players")return Response.json([]);
    if(p==="/api/seasons/70/player-status"){
      if(init?.method==="POST"){
        clearancePlayerFixture={...clearancePlayerFixture,...JSON.parse(String(init.body)),statusId:1};
        clearancePlayerFixture.archived=clearancePlayerFixture.status==="clearance_transfer";
        clearancePlayerFixture.clearanceExpired=clearancePlayerFixture.archived && clearancePlayerFixture.clearanceExpiryDate<new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Rome"}).format(new Date());
        return Response.json(clearancePlayerFixture);
      }
      return Response.json([clearancePlayerFixture]);
    }
  }
  if(scenario === "tournament-role-layout" && p === "/api/shared-tournaments") return Response.json([{
    id:700, revision:1, name:"Torneo collaudo", location:"Campo", startDate:"2026-12-19", endDate:"2026-12-20",
    information:{address:"Via del Campo 12",rules:"Tre tempi da 12 minuti.",notes:"Ritrovo 30 minuti prima della gara.",
      changingRooms:{directions:"Entrare dal cancello nord."},restaurant:{address:"Via Roma 21",directions:"Ingresso laterale."}},
    seasonId:70, section:"scuola_calcio", phases:[], teams:[{id:11,name:team.name}],
  }]);
  if (scenario === "tournament-role-layout" && p === "/api/shared-tournaments/700/program") {
    if (init?.method === "PUT") {
      if (pageParams.has("actionable")) return Response.json({ error: "Una o più gare contengono dati già registrati.", actions: [{kind:"match",matchId:901,label:"Apri scheda partita",detail:"BARBERINO CALCIO 1927 · convocazioni",href:"/calendari/11?phase=tornei&sharedTournament=700&openMatchId=901&matchView=gara"}] }, {status:409});
      const { program, planning } = JSON.parse(String(init.body));
      tournamentProgramme = { program, planning, revision: tournamentProgramme.revision + 1 };
      return Response.json({ ok: true });
    }
    return Response.json(tournamentProgramme);
  }
  if (scenario === "unified-competitions" && ["/api/teams", "/api/teams/navigation-scope"].includes(p)) {
    const teams = [
      { ...team, name: "Primi Calci 1° anno" },
      { ...team, id: 12, name: "Juniores", category: "Juniores", clubSection: "settore_giovanile" },
      { ...team, id: 13, name: "Prima Squadra", category: "Prima Squadra", clubSection: "prima_squadra" },
    ];
    return Response.json(p === "/api/teams" ? teams : {
      sections: ["scuola_calcio", "settore_giovanile", "prima_squadra"],
      teams,
    });
  }

  if(scenario==="team-display-order" && ["/api/teams","/api/teams/navigation-scope"].includes(p)) {
    const names=['Primi Calci 1° anno','Pulcini 1° anno','Esordienti 1° anno','Piccoli Amici','Primi Calci 2° anno','Pulcini 2° anno','Esordienti 2° anno'];
    const teams=names.map((name,index)=>({...team,id:11+index,name,category:name.split(' ').slice(0,-2).join(' '),ageGroup:name.includes('1°')?'1° anno':'2° anno'}));
    return Response.json(p==='/api/teams'?teams:{sections:['scuola_calcio'],teams});
  }
  if(scenario==="team-display-order"&&p==="/api/team-photos") {
    return Response.json(Array.from({length:7},(_,i)=>({teamId:11+i,seasonId:1,seasonName:"2026/2027",photoId:i===3?91:null,canEdit:true})));
  }
  if(scenario==="team-display-order"&&p==="/api/team-photos/14/image/91") {
    return Response.json({dataUrl:fixtureTeamPhoto});
  }
  if(scenario==="personal-team-photo"||scenario==="personal-team-no-photo") {
    if(p==="/api/team-photos")return Response.json([{teamId:11,seasonId:70,seasonName:"2026/2027",photoId:scenario==="personal-team-photo"?91:null,canEdit:initialRole==="team_manager"}]);
    if(p==="/api/team-photos/11/image/91")return Response.json({dataUrl:fixtureTeamPhoto});
    if(p==="/api/parent/children")return Response.json([{...team,players:[{...player,isOwnChild:true}],rosterTeams:[{id:11,name:team.name}],nextTraining:null,nextMatch:null}]);
    if(p==="/api/parent/team/11")return Response.json({...team,coaches:[],players:[{...player,isOwnChild:true}],upcomingTraining:[],upcomingMatches:[]});
    if(p==="/api/dirigenti/overview")return Response.json({teams:[team],selectedTeamId:11,players:[player],matches:[],training:[],notifications:[]});
  }
  if(scenario?.startsWith("home-parent")){
    if(p==="/api/clubs/public/search")return Response.json(scenario==="home-parent-ambiguous"?[{id:999,name:'Società di collaudo',city:'Firenze'},{id:1000,name:'Società di collaudo',city:'Prato'}]:[{id:999,name:'Società di collaudo',city:'Firenze'}]);
    if(p==="/api/clubs/public/verify")return Response.json({id:999,name:'Società di collaudo'});
    if(p==="/api/auth/parent-sign-in")return scenario==="home-parent-error"?Response.json({error:'E-mail o password non valide.'},{status:401}):Response.json({authToken:'home-parent-synthetic-token',parentDelegate:{requiresPersonalAccessCode:scenario==="home-parent-initial"}});
    if(p==="/api/auth/me")return Response.json({user:{id:0,firstName:'Genitore',lastName:'Collaudo',email:'genitore@example.test'},role:'parent',club:{id:999,name:'Società di collaudo'}});
    if(p==="/api/parent/access-code")return Response.json({hasPersonalAccessCode:false,firstName:'Genitore',lastName:'Collaudo'});
  }
  if(scenario==="guidelines"){
    if(p==="/api/training-supervision")return Response.json({staff:[],facts:{}});
    if(p==="/api/training-directive-types"){
      if(init?.method==="POST"){const label=JSON.parse(String(init.body)).label.trim();directiveTypes.push({value:label,label});return Response.json({value:label,label},{status:201});}
      return Response.json(directiveTypes);
    }
    if(p==="/api/training-directives"){
      if(init?.method==="POST"){const body=JSON.parse(String(init.body));const record={...body,id:90,createdAt:new Date().toISOString(),scheduledFor:JSON.stringify(body.period)};directiveExamples.push(record);return Response.json(record,{status:201});}
      return Response.json(directiveExamples);
    }
    if(p==="/api/training-sessions"){
      if(init?.method==="POST"){const body=JSON.parse(String(init.body));const record={...body,id:941,notes:writeGuideline(body.guideline),objectives:body.guideline.principle,description:body.guideline.objective,scheduledAt:new Date().toISOString(),teamId:null,createdByUserId:1,sentToUserIds:[1],canEdit:true,status:"scheduled"};guideExamples.push(record);return Response.json(record,{status:201});}
      return Response.json(guideExamples);
    }
    if(/\/api\/training-sessions\/\d+\/planning/.test(p))return Response.json({recoveries:[0,0],rotations:{},timings:{}});
    if(/\/api\/training-sessions\/\d+\/exercises/.test(p))return Response.json([]);
  }
  if(p==="/api/clubs/public/search")return Response.json([{id:999,name:'Società di collaudo',city:'Collaudo'}]);
  if(scenario==="activation-eye"&&p==="/api/auth/activation/status")return Response.json({kind:'parent',clubId:999,choosePassword:true});
  if(scenario==="motor-summary"&&p==="/api/motor-tests")return Response.json({teams:[team],sessions:[{...motorSession,results:{101:{height:133,weight:27,tests:Object.fromEntries(motorTestCatalog.slice(1,5).map(test=>[test.id,{measurement:10,score:7,notes:'Rilevazione di collaudo'}]))}}}],canRecord:false,recordTeamIds:[]});
  if(scenario==="rules-edit"&&p.startsWith('/api/callup-rules')){
    if(init?.method==='DELETE'){fixtureCallupRule=null;return new Response(null,{status:204});}
    if(init?.method==='PUT'){fixtureCallupRule=JSON.parse(String(init.body));return new Response(null,{status:204});}
    if(p.endsWith('/preview'))return Response.json(null);
    return Response.json({canEdit:true,teams:[{id:11,name:'Primi Calci · collaudo',section:'scuola_calcio',rule:fixtureCallupRule}]});
  }
  if(scenario==="match-solutions"&&p==="/api/matches/901/plan"&&init?.method==="PUT"){
    solutionFixturePlan=JSON.parse(String(init.body)).matchPlan;
    sessionStorage.setItem('ftb-test-solution-payload',JSON.stringify(solutionFixturePlan));
    return Response.json({id:901,matchPlan:solutionFixturePlan});
  }
  if(scenario === "late-parent") {
    if(p === "/api/parent/matches") return Response.json([{id:901,teamId:11,teamName:team.name,opponent:"Avversario di collaudo",date:"2099-11-28T15:00:00Z",homeAway:"home",parentPlayerId:101,parentAvailabilityLocked:true,parentAvailabilityCanWithdraw:true,parentAvailabilityCanEdit:true,parentAvailabilityDeadline:"2099-11-21T22:59:59.999Z",parentAvailability:{status:lateReplyStatus}}]);
    if(p === "/api/parent/availability/901/101" && init?.method === "PATCH") { const reply=JSON.parse(String(init.body));if(reply.action==="unlock")return Response.json({availabilityUnlock:"pending"});lateReplyStatus=reply.status;return Response.json({status:"called",parentAvailabilityStatus:reply.status,parentAvailabilityReason:reply.reason,parentAvailabilityNotes:reply.notes,parentAvailabilityUpdatedAt:new Date().toISOString()}); }
  }
  const scopeTeams = [team,{...team,id:12,name:"Esordienti di collaudo"},{...team,id:21,name:"Allievi di collaudo",clubSection:"settore_giovanile",section:"settore_giovanile"}];
  if(scenario==="championship-scope") {
    if(p==="/api/teams/navigation-scope")return Response.json({sections:["scuola_calcio","settore_giovanile"],teams:scopeTeams});
    if(p==="/api/teams")return Response.json(scopeTeams);
    if(p==="/api/clubs/me")return Response.json({id:999,name:"ASD Fortis Juventus 1909"});
    if(p==="/api/championships")return Response.json(scopeTeams.filter(t=>t.clubSection===url.searchParams.get("section")).map(t=>({id:900+t.id,teamId:t.id,title:`Campionato ${t.name}`,section:t.clubSection,sourceProvider:"lnd",groups:[{id:1000+t.id,name:`Girone ${t.id}`,standings:[],fixtures:[{id:2000+t.id,homeTeam:"Avversario di collaudo",awayTeam:"BORGO SAN LORENZO",date:"2027-01-10T15:00:00Z",homeScore:null,awayScore:null}]}]})));
  }
  const lndFixtures=Array.from({length:8},(_,i)=>({id:900+i,homeTeam:i===0?"Società di collaudo":`Casa collaudo ${i}`,awayTeam:`Ospite collaudo ${i}`,date:`2026-11-21T${String(12+i).padStart(2,'0')}:00:00Z`,round:10,leg:"andata",homeScore:i===0?3:1,awayScore:0}));
  if(scenario==="school-lnd"&&p==="/api/championships/lnd/preview")return Response.json({title:"Primi Calci · Girone di collaudo",groupName:"Girone A",fixtures:lndFixtures,standings:[],rawLineCount:8});
  if(scenario==="school-lnd"&&p==="/api/championships")return Response.json([{id:901,teamId:11,title:"Primi Calci · Girone di collaudo",section:"scuola_calcio",sourceProvider:"lnd",sourceUrl:"https://gare.lnd.it/competizione/toscana?campionato=COLLAUDO&girone=A",groups:[{id:902,name:"Girone A",fixtures:lndFixtures,standings:[]}]}]);
  if (init?.method && init.method !== "GET")
    return Response.json(
      {
        error: "Collaudo locale in sola lettura: nessun dato reale modificato",
      },
      { status: 409 },
    );
  if(p==="/api/warehouse-finance"||p==="/api/warehouse-finance/analysis")return Response.json({purchases:[{id:"11111111-1111-4111-8111-111111111111",itemId:1001,itemName:"Tuta rappresentanza",size:"M",quantity:10,unitCents:1500,amountCents:15000,paidCents:5000,purchaseDate:"2026-11-01",dueDate:"2026-12-31",supplier:"Fornitore simulato",reference:"COLLAUDO",loadStock:false}],receipts:[{id:"22222222-2222-4222-8222-222222222222",purchaseId:"11111111-1111-4111-8111-111111111111",amountCents:5000,paidDate:"2026-11-02",method:"bank_transfer"}],items:[{id:1001,name:"Tuta rappresentanza",code:"T-TEST",size:"M",price:45,quantityAvailable:10,quantityReserved:2,unitCents:null}],requests:[{id:1,playerId:101,rowKey:"rep_tracksuit",itemId:1001,quantity:2,status:"ordered",date:"2026-11-01"}],sales:[{id:1,date:"2026-11-01",status:"paid",amount:90,article:{id:1001,name:"Tuta rappresentanza",size:"M",quantity:2}}]});
  if(p==="/api/warehouse-items")return Response.json([{id:1001,name:"Tuta rappresentanza",code:"T-TEST",size:"M",section:"apparel",itemType:"other",price:45,quantityAvailable:10,quantityReserved:2,reorderThreshold:0,isActive:1}]);
  if(p==="/api/players/unavailable-alerts")return Response.json(scenario==="unavailable-alert"?[{id:101,firstName:player.firstName,lastName:player.lastName,teamId:11,teamName:team.name,birthYear:"2019",unavailabilityReason:"payment",expectedReturn:null}]:[]);
  if(p==="/api/club-backup/audit"){
    if(scenario==="audit-failure")return Response.json({code:"CLUB_AUDIT_FAILED"},{status:500});
    const costs={due:10000,paid:3000,residual:7000,balanced:true,issues:[],available:true,records:1,receipts:1};
    return Response.json({clubId:999,asOf:"2026-11-26",tables:12,rows:40,integrity:true,externalReferences:2,scope:"Snapshot sintetico di collaudo; tutte le stagioni.",income:{available:true,records:2,missingPlayers:0,registered:37000,paid:19000,pending:18000,overdue:0,residual:18000,balanced:true,issues:[]},members:costs,senior:{...costs,available:false,records:0,receipts:0,due:0,paid:0,residual:0},references:{checked:30,missing:0,issues:[]},warnings:["Il file sul dispositivo richiede una verifica separata."]});
  }
  if(scenario==="motor-multiday"){
    const scheduledAt=new Date().toISOString().slice(0,10)+"T16:00:00Z";
    const session={id:910,clubId:999,teamId:11,title:"Recupero test motori",scheduledAt,durationMinutes:75,status:"scheduled",sessionKind:"regular",notes:"",createdByUserId:1,location:"Campo test",sessionNumber:1};
    if(p==="/api/training-sessions")return Response.json([session]);
    if(p==="/api/training-sessions/910")return Response.json(session);
    if(p==="/api/training-rosters/config")return Response.json({sharedGroups:[]});
    if(p==="/api/training-sessions/910/participants")return Response.json({blockedPlayerIds:[101],presentPlayerIds:[102],recordedPlayerIds:[101,102],total:2,beforeAppello:{available:1,parentUnavailable:0,secretaryUnavailable:0,pending:1,total:2},afterAppello:{present:1,absent:1,injured:0,pending:0}});
    if(p==="/api/training-sessions/910/planning")return Response.json({recoveries:[0,0],rotations:{},timings:{}});
    if(p==="/api/motor-tests/context")return Response.json({trainingSessionId:910,presentCount:1,sessions:[{id:910,title:session.title,time:"17:00"}],players:[{id:101,name:player.lastName+" "+player.firstName,coach:"absent",family:null},{id:102,name:"Nuovo presente della seconda giornata",coach:"present",family:"available"}]});
  }
  if (p === "/api/club-backup" && scenario === "backup-server-error")
    return Response.json({ error: "Errore simulato", code: "BACKUP_PREPARATION_FAILED" }, { status: 500 });
  if (p === "/api/club-backup" && scenario === "backup-empty")
    return new Response(new Blob([], {type:"application/gzip"}));
  // Transport fixture only. Archive integrity is checked by the separate database suite.
  if(p==="/api/club-backup"&&scenario==="backup-download")return new Response(new Uint8Array([31,139,8,0,0,0,0,0,0,3,3,0,0,0,0,0,0,0,0,0]),{headers:{"Content-Type":"application/gzip"}});
  if(p==="/api/club-backup"&&scenario==="backup-invalid")return Response.json({error:"Unexpected body"});
  if (scenario === "senior-error" && p === "/api/player-finance/expenses")
    return Response.json({ error: "Errore senior simulato" }, { status: 503 });
  let value: unknown = [];
  if(p==="/api/availability-workflow/notices") return Response.json({unread:0,pending:0,notices:[],pendingEvents:[]});
  if(p==="/api/availability-workflow/event")return Response.json(null);
  if(p==="/api/availability-workflow")return Response.json({events:[],teams:[],requests:[],cover:[],closedCover:[],candidates:[],manager:false});
  if (p === "/api/account/profile") value = { firstName:"Collaudo",lastName:"Nome esteso",email:"collaudo@example.test",phone:null,directParentLogin:false,sessions:[] };
  else if (p === "/api/teams/navigation-scope")
    value = { sections: ["scuola_calcio"], teams: [team] };
  else if (p === "/api/teams") value = [team];
  else if (p === "/api/seasons") value = scenario==="season-invalid"?[{...season,startDate:"2027-09-01",endDate:"2026-11-12"}]:[season];
  else if (p === "/api/clubs/me")
    value = { id: 999, name: "Società di collaudo", logoUrl: ["tournament-role-layout", "callup-download"].includes(scenario ?? "") ?
      `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><path fill="#176544" d="M8 3h48v36L32 62 8 39z"/><circle cx="32" cy="26" r="11" fill="white"/></svg>')}` : null };
  else if (p.includes("society-management"))
    value = p.endsWith("/choices")
      ? [{ id: 999, name: "Società di collaudo", role: "secretary" }]
      : {
          group: null,
          clubs: [],
          groupClubs: [],
          members: [],
          canAdmin: false,
          canFinance: true,
        };
  else if (p === "/api/player-payments") value = fixturePayments;
  else if (p === "/api/players") value = [player];
  else if (p === "/api/teams/11") value = team;
  else if (p === "/api/players/101") value = player;
  else if (p === "/api/matches" && scenario === "calendar-tournament-days") value = ["2026-12-19", "2026-12-19", "2026-12-20", "2027-01-02", "2027-01-03"].map((date,index)=>({id:990+index,clubId:999,teamId:11,seasonId:70,opponent:"Avversario del torneo",date:date+"T10:00:00",homeAway:"away",competition:"Torneo di Natale e Capodanno Dicomano",isPostponed:false,notes:'__tournamentLogistics={"startDate":"2026-12-19","endDate":"2027-01-03","departureDate":"2026-12-18","returnDate":"2027-01-04"}'}));
  else if (p === "/api/matches") value = [{id:901,clubId:999,teamId:11,seasonId:70,opponent:"BARBERINO CALCIO 1927",date:"2026-11-21T15:30:00Z",homeAway:"home",competition:"Campionato",isPostponed:false,matchPlan:scenario==="match-solutions"?solutionFixturePlan:null}];
  else if (p === "/api/matches/901/callups") value = [{id:1,matchId:901,playerId:101,status:"confirmed",player}];
  else if (p === "/api/matches/901/callup-eligibility") value = {weekStart:"2026-11-16",rule:{sessions:2,minimum:1,allowUnratedConduct:true},rows:scenario === 'callup-minimum-reached' ? [{id:101,name:player.lastName+' '+player.firstName,present:1,recorded:1,conduct:null,state:'eligible',reasons:['Sedute valide prima della gara: 1/2 · minimo richiesto già raggiunto (1/1)','Condotta da registrare: ammessa dalla regola']}] : []};
  else if (p === "/api/teams/11/players") value = [player];
  else if (p.includes("/activity-summary"))
    value = {
      trainingAttendance: { present: 1, totalPastSessions: 2, percentage: 50, unrecorded: 0 },
      matchAttendance: { appearances: 1, totalPastMatches: 1, percentage: 100, callups: 1 },
      fitnessTests: [], discipline:{cards:[]},
      conduct: { status:"Buona",training:{ottima:0,buona:1,insufficiente:0} },
    };
  else if (p === "/api/member-services/expenses") value = expenses;
  else if (p === "/api/player-finance/expenses")
    value = { dues: [], receipts: [] };
  else if (p === "/api/member-services")
    value = {
      members: [person],
      teams: [team],
      seasons: [season],
      canFinance: canSeeOutflows,
      canManageKit: financialRole==="secretary",
    };
  else if (p === "/api/member-services/3/profile")
    value = {
      person,
      profile: {
        revision: 0,
        medicalFrom: null,
        medicalUntil: null,
        medicalDocumentId: null,
        notes: "",
      },
      contracts: [],
      documents: [],
      canFinance: canSeeOutflows,
      canManageProfile: canSeeOutflows||financialRole==="secretary",
      kitSlots: [],
    };
  else if (p === "/api/clubs/me/members")
    value = [
      {
        id: 3,
        firstName: "Marco",
        lastName: person.name,
        email: person.email,
        role: "coach",
        joinedAt: "2026-09-01",
        clubSection: ["scuola_calcio"],
        teamAssignments: [{ id: 11, teamName: team.name }],
      },
    ];
  else if (p.includes("dashboard/stats"))
    value = {
      totalPlayers: 1,
      totalTeams: 1,
      totalTrainingSessions: 0,
      totalMatches: 0,
      upcomingMatches: [],
      recentActivities: [],
    };
  else if (p === "/api/callup-rules")
    value = {
      canEdit: false,
      teams: [
        {
          ...team,
          rule: { sessions: 2, minimum: 1, allowUnratedConduct: true },
        },
      ],
    };
  else if (p === "/api/fee-list") value = { items: [] };
  else if(p==="/api/player-fitness-data/capabilities")value={canEdit:["fitness_coach","athletic_director"].includes(new URLSearchParams(location.search).get("role")??"")};
  else if (p.includes("motor-tests"))
    value = p.endsWith("/context")
      ? {
          players: [
            {
              id: 101,
              name: player.firstName + " " + player.lastName,
              coach: "present",
              family: "available",
            },
          ],
          trainingSessionId: null,
          presentCount: 1,
          sessions: [],
        }
      : {
          teams: [team],
          sessions: [motorSession],
          canRecord: true,
          recordTeamIds: [11],
        };
  else if (p.includes("attendance-register"))
    value = {
      teams: [team],
      teamId: 11,
      start: "2026-07-01",
      through: "2027-06-30",
      today: "2026-11-21",
      canEdit: false,
      players: [
        {
          ...player,
          name: player.firstName + " " + player.lastName,
          attendance: {},
          games: {},
        },
      ],
      sessions: [],
      matches: [],
    };
  else if (initialScenario === "manager-documents" && p === "/api/dirigenti/overview")
    value = {
      teams: [team], selectedTeamId: team.id, players: [player], training: [],
      matches: [{ id: 901, opponent: "Ospite di collaudo", homeAway: "home", date: "2020-12-10T10:00:00Z",
        callups: [player], competition: "Campionato" }],
    };
  else if (initialScenario === "manager-documents" && p === "/api/matches/901/match-referto")
    value = { fields: { "Società 1": "Club di collaudo", "Società 2": "Ospite di collaudo",
      Giorno: "10", Mese: "12", Anno: "2020", "Ora inizio": "10:00", "Ora fine": "11:00" }, version: 1, signatures: [],
      hostClub: "Club di collaudo", referenceClub: "Club di collaudo",
      viewer: { slot: 1, name: "Dirigente Collaudo", registration: "00042", club: "Club di collaudo" } };
  else if (p.includes("dirigenti/overview"))
    value = {
      teams: [team],
      players: [player],
      matches: [],
      training: [],
      notifications: [],
    };
  else if (p === "/api/parent/children") value = [player];
  else if (p === "/api/auth/parent-children")
    value = { children: [player], selectedId: 101 };
  else if (p === "/api/parent/me")
    value = { player, children: [player], selectedChildId: 101 };
  else if (p === "/api/parent/player-card")
    value = { ...player, team, payments: fixturePayments, documents: [] };
  else if (p === "/api/parent/payments") value = fixturePayments;
  else if (p === "/api/parent/kit") value = [];
  else if (p === "/api/extra-time") value = [];
  return Response.json(value);
}
export async function customFetch<T>(
  path: string,
  init?: RequestInit,
): Promise<T> {
  const response = await mockResponse(path, init);
  if (!response.ok) throw new Error((await response.json()).error);
  return response.json();
}
