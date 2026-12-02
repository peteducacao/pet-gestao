import fs from "node:fs";
import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {chromium} from "playwright";

const PORT=8091,origin="http://127.0.0.1:"+PORT;
const server=spawn("python3",["-m","http.server",String(PORT),"-b","127.0.0.1"],{stdio:"ignore"});
for(let i=0;i<50;i++){try{const r=await fetch(origin);if(r.ok)break}catch{}await new Promise(r=>setTimeout(r,100))}
const browser=await chromium.launch({headless:true});
const context=await browser.newContext({viewport:{width:1420,height:900}});
const page=await context.newPage();
const user={id:"u1",name:"Usuário de teste",role:"tutor",email:"exemplo@local.test",notificationEnabled:false,birthDate:null};
const admin={id:"admin",name:"Admin",role:"admin",email:"admin@local.test",notificationEnabled:false,adminSession:true};
const task={id:"t1",title:"Poesia no PET",description:"Ideias 📚",captionText:"Olá!\n\n#PET",
  assigneeIds:["u1"],commissionIds:["videos"],userDone:{},commissionDone:{},
  deadlines:[{id:"p1",label:"Prazo",dueAt:new Date(Date.now()-15*60*1000).toISOString(),assigneeIds:["u1"]}],
  registeredAt:"2026-11-09",archivedAt:null,status:"pendente"};
const commissionOnly={...task,id:"t2",title:"Atividade exclusiva da comissão",description:"",captionText:"",assigneeIds:[],commissionIds:["videos"],overviewVisible:false,userDone:{},commissionDone:{},deadlines:[{id:"p2",label:"Prazo",dueAt:new Date(Date.now()+7*86400000).toISOString().slice(0,10)+"T17:00:00",assigneeIds:[]}]};
let tasks=[task,commissionOnly],meetings=[{id:"m1",title:"Reunião de teste",date:"2026-11-09",rawNotes:"Pauta\nResponsável: (???)"}];
const committees=[{id:"videos",name:"Vídeos",memberIds:["u1"],memberCount:1,maxMembers:0,backgroundColor:"#f7f3ff"}];
const history=[{task_id:"t1",action:"Criou a demanda",actor_name:"Usuário de teste",created_at:new Date().toISOString()},
{task_id:"t1",action:"Editou texto para revisão",actor_name:"Usuário de teste",created_at:new Date().toISOString()}];
const settings={autoMonth:true,autoWeek:true,notificationTemplates:{}};
 const bootstrap=adminMode=>({session:{user:adminMode?admin:user},users:[user,admin],committees,tasks,meetings,events:[],history,settings});
const calls=[];
let cloudStorageReads=0;
const notificationKinds=["create","review","due_soon","overdue","event_soon","event_today","birthday"];
let noticeMatrix=Object.fromEntries(notificationKinds.map(kind=>[kind,{email:false,android:false,pc:false}]));
let personalMockItems=[];
let quickNavMock={enabled:true,items:["inicio","cronograma","demandas","meus-lembretes","conta"]};
let presentationMock={dashboard:{active:true,mine:true,overdue:true,completed:true,updates:true},
 profileTheme:"lavender",profileImage:null};
let scheduleMock=[{id:"evento-cron-1",title:"Oficina de Fotografia",description:"Formação com fotógrafos",startDate:new Date().toISOString().slice(0,10),endDate:new Date().toISOString().slice(0,10),startTime:"14:00",endTime:"18:00",timeNote:null,location:"Sala do PET",completedAt:null,source:"manual"}];
await page.route("**/api/v1/**",async route=>{
 const req=route.request(),url=new URL(req.url()),p=url.pathname.replace("/api/v1",""),method=req.method(),adminMode=req.headers()["authorization"]?.includes("admin-token");
 if(method==="OPTIONS")return route.fulfill({status:204,headers:{"access-control-allow-origin":"*","access-control-allow-methods":"GET,POST,PUT,PATCH,DELETE","access-control-allow-headers":"Authorization,Content-Type"}});
 let result={ok:true},status=200;let body={};try{body=req.postDataJSON()||{}}catch{}
 calls.push({method,p,body,authorization:req.headers()["authorization"]||""});
 if(p==="/auth/me")result={user:adminMode?admin:user};
 else if(p==="/bootstrap")result=bootstrap(adminMode);
 else if(p==="/auth/login"&&method==="POST")result={token:body.email===admin.email?"admin-token":"user-token",user:body.email===admin.email?admin:user};
 else if(p==="/user-presentation"&&method==="GET")result=presentationMock;
 else if(p==="/user-presentation"&&method==="PUT"){presentationMock=body;result=presentationMock;}
 else if(p==="/account/birthday"&&method==="PUT"){user.birthDate=body.birthDate||null;result={ok:true,birthDate:user.birthDate};}
 else if(p==="/auth/register"&&method==="POST"){if(!body.birthDate){status=400;result={error:"Data obrigatória"};}else result={ok:true};}
 else if(p==="/quick-nav"&&method==="GET")result={...quickNavMock,available:["inicio","cronograma","demandas","meus-lembretes","conta","comissoes","minhas-pendencias","admin"]};
 else if(p==="/quick-nav"&&method==="PUT"){quickNavMock={enabled:body.enabled,items:body.items};result={...quickNavMock,available:["inicio","cronograma","demandas","meus-lembretes","conta","comissoes","minhas-pendencias","admin"]};}
 else if(p==="/schedule"&&method==="GET")result={year:Number(url.searchParams.get("year")),items:scheduleMock.filter(x=>x.startDate.slice(0,4)===url.searchParams.get("year"))};
 else if(p==="/schedule"&&method==="POST"){const newId="evento-cron-"+(scheduleMock.length+1);scheduleMock.push({id:newId,...body,endDate:body.endDate||body.startDate,completedAt:null,source:"manual"});result={ok:true,id:newId};status=201;}
 else if(/^\/schedule\/[A-Za-z0-9_-]+$/.test(p)&&method==="PUT"){const row=scheduleMock.find(x=>x.id===p.split("/").at(-1));if(row)Object.assign(row,body,{endDate:body.endDate||body.startDate});result={ok:true};}
 else if(/^\/schedule\/[A-Za-z0-9_-]+$/.test(p)&&method==="DELETE"){scheduleMock=scheduleMock.filter(x=>x.id!==p.split("/").at(-1));result={ok:true};}
 else if(p==="/admin/annual-report"&&method==="GET"){
  const year=Number(url.searchParams.get("year")),month=Number(new Date().toISOString().slice(5,7));
  result={year,demands:tasks.length,activities:scheduleMock.length,months:Array.from({length:12},(_,i)=>({month:i+1,demands:i+1===month?tasks.length:0,activities:i+1===month?scheduleMock.length:0}))};
 }
 else if(p==="/admin/overview"&&method==="GET"){
  const year=Number(url.searchParams.get("year"));
  result={year,commissionCount:committees.length,userCount:2,activities:scheduleMock.length,
   totals:{registered:tasks.length,concluded:0,concludedLate:0,notConcluded:0},
   commissions:committees.map(c=>({id:c.id,name:c.name,members:c.memberIds?.length||0,registered:tasks.filter(t=>t.commissionIds?.includes(c.id)).length,concluded:0,concludedLate:0,notConcluded:0})),
   users:[user,admin].map(u=>({id:u.id,name:u.name,role:u.role,commissions:committees.filter(c=>c.memberIds?.includes(u.id)).length,assigned:tasks.filter(t=>t.assigneeIds?.includes(u.id)).length,completed:0,notCompleted:0}))};
 }
 else if(p==="/notification-preferences"&&method==="GET")result={preferences:noticeMatrix};
 else if(p==="/notification-preferences"&&method==="PUT"){noticeMatrix=body;result={preferences:noticeMatrix};}
 else if(p==="/personal-reminders"&&method==="GET")result={items:personalMockItems};
 else if(p==="/personal-reminders"&&method==="POST"){
  const id="reminder-"+(personalMockItems.length+1);
  personalMockItems.push({id,...body,schedules:body.schedules.map((slot,i)=>({id:"slot-"+i,at:slot.at||slot.time,weekday:slot.weekday??null,status:"pendente"}))});
  result={ok:true,id};status=201;
 }
 else if(/^\/personal-reminders\/[^/]+$/.test(p)&&method==="PUT"){
  const id=p.split("/")[2],index=personalMockItems.findIndex(x=>x.id===id);
  if(index>=0)personalMockItems[index]={id,...body,schedules:body.schedules.map((slot,i)=>({id:"slot-"+i,at:slot.at||slot.time,weekday:slot.weekday??null,status:"pendente"}))};
  result={ok:true,id};
 }
 else if(/^\/personal-reminders\/[^/]+$/.test(p)&&method==="DELETE"){
  personalMockItems=personalMockItems.filter(x=>x.id!==p.split("/")[2]);result={ok:true};
 }
 else if(p==="/mail")result={items:[]};
 else if(p==="/mail/status")result={connected:true,message:"Teste isolado"};
 else if(p==="/admin/storage"&&method==="GET"){
  if(!adminMode){status=403;result={error:"Acesso exclusivo da Administração."};}
  else{
   cloudStorageReads++;
   result={checkedAt:new Date().toISOString(),database:{bytes:24800000,source:"d1_query_metadata"},
    photos:{count:6,bytes:5242880,uploadingCount:0,uploadingBytes:0},
    referenceLimits:{freePerDatabaseBytes:500000000,paidPerDatabaseBytes:10000000000},
    accountWideUsageAvailable:false,dailyReadWriteQuotaAvailable:false};
  }
 }
 else if(p==="/admin/commissions-batch"&&method==="PUT"){
   const newOrder=body.commissions.map((row,i)=>{
     const item=committees.find(c=>c.id===row.id);
     Object.assign(item,{maxMembers:row.maxMembers,sortOrder:i+1});
     return item;
   });
   committees.splice(0,committees.length,...newOrder);
   result={ok:true};
 }
 else if(p==="/tasks/bulk-delete"&&method==="POST"){
   const chosen=body.taskIds||[];
   if(!adminMode&&!["petiano","tutor"].includes(user.role)){status=403;result={error:"Somente PETianos(as), Tutoria e Administração."};}
   else if(chosen.some(id=>!tasks.find(t=>t.id===id)?.archivedAt)){
     status=409;result={error:"Somente demandas concluídas."};
   }else{
     tasks=tasks.filter(t=>!chosen.includes(t.id));
     result={ok:true,deletedCount:chosen.length};
   }
 }
 else if(p==="/admin/users"&&method==="GET"){result={users:[user,admin]};}
 else if(/^\/admin\/users\/[^/]+$/.test(p)&&method==="PATCH"){
   const person=[user,admin].find(x=>x.id===p.split("/")[3]);
   if(person)Object.assign(person,body);
   result={ok:true};
 }
 else if(p==="/admin/reminder-settings"&&["PUT","PATCH"].includes(method)){settings.reminderSettings={...settings.reminderSettings,...body};result={ok:true};}
 else if(p==="/admin/notification-template"&&method==="PUT"){
   settings.notificationTemplates[body.kind]={subject:body.subject,body:body.message};
   result={ok:true};
 }
 else if(p==="/tasks"&&method==="POST"){tasks.push({id:"t"+(tasks.length+1),...body,commissionDone:{},userDone:{},registeredAt:"2026-11-10",archivedAt:null});status=201;result={ok:true,id:"t"+tasks.length};}
 else if(/^\/tasks\/[^/]+$/.test(p)&&method==="PUT"){const current=tasks.find(t=>t.id===p.split("/")[2]);if(current)Object.assign(current,body);result={ok:true};}
 else if(/^\/tasks\/[^/]+$/.test(p)&&method==="DELETE"){
   const target=tasks.find(x=>x.id===p.split("/")[2]);
   if(target?.archivedAt&&!adminMode&&!["petiano","tutor"].includes(user.role)){status=403;result={error:"Sem permissão para excluir demandas concluídas."};}
   else {tasks=tasks.filter(x=>x.id!==p.split("/")[2]);result={ok:true};}
 }
 else if(p==="/meetings"&&method==="POST"){meetings.push({id:"m"+(meetings.length+1),...body});result={ok:true};}
 else if(/^\/meetings\/[^/]+$/.test(p)&&method==="PUT"){
   const saved=meetings.find(m=>m.id===p.split("/")[2]);
   if(saved)Object.assign(saved,body);
   result={ok:true};
 }
 else if(/^\/tasks\/[^/]+\/finish$/.test(p)&&method==="PATCH"){
   const current=tasks.find(t=>t.id===p.split("/")[2]);
   if(current){
     const stamp=new Date().toISOString();
     for(const cid of [...(body.commissionIds||[]),...(body.commissionId?[body.commissionId]:[])])current.commissionDone[cid]={at:stamp,by:"u1"};
     for(const uid of body.userIds||[])current.userDone[uid]={at:stamp,by:"u1"};
     if(!body.commissionId&&!(body.userIds?.length||body.commissionIds?.length))current.userDone.u1={at:stamp,by:"u1"};
     const done=current.assigneeIds.every(uid=>current.userDone[uid])&&current.commissionIds.every(cid=>current.commissionDone[cid]);
     if(done){current.archivedAt=stamp;current.status="concluida"}
     result={ok:true,archived:!!current.archivedAt};
   }
 }
 await route.fulfill({status,contentType:"application/json; charset=utf-8",headers:{"access-control-allow-origin":"*","access-control-allow-headers":"*"},body:JSON.stringify(result)});
});
await context.addInitScript(()=>{
 if(!localStorage.getItem("pet-gestao:session-token"))localStorage.setItem("pet-gestao:session-token","user-token");
 // Administração obtém sessão pelo login comum, não por uma segunda sessão.
});
const wait=ms=>new Promise(r=>setTimeout(r,ms));
async function loginAs(person){
 await page.goto(origin+"/#/login");
 const form=page.locator("#login-form");
 await form.locator('input[name="email"]').fill(person.email);
 await form.locator('input[name="password"]').fill("SenhaDeTeste");
 await form.locator('input[name="rememberMe"]').check();
 await form.locator('button[type="submit"]').click();
 await page.waitForURL("**/#/inicio");
 await page.locator("#screen .page-title").waitFor({state:"visible",timeout:10000});
 const notice=page.locator("#notice-dialog");
 if(await notice.isVisible())await notice.locator('button[data-do="notice-cancel"]').click();
}
try{
 await page.goto(origin+"/#/demandas",{waitUntil:"domcontentloaded"});
 await page.locator(".demand-activity-title").first().waitFor({timeout:10000});
 // Regressão mobile: os quatro indicadores da Visão geral ficam em duas linhas com dois cartões.
 const previousViewport=page.viewportSize();
 await page.goto(origin+"/#/inicio");
 await page.locator(".stat-grid.stat-grid-refined .stat").first().waitFor({state:"visible"});
 for(const width of [320,360,390,414,700,760,800]){
  await page.setViewportSize({width,height:780});
  const metrics=await page.locator(".stat-grid.stat-grid-refined").evaluate(grid=>{
   const cards=[...grid.querySelectorAll(".stat")];
   const r=el=>{const b=el.getBoundingClientRect();return {left:b.left,right:b.right,top:b.top,bottom:b.bottom,width:b.width}};
   const container=r(grid);
   return {columns:getComputedStyle(grid).gridTemplateColumns.split(" ").filter(Boolean).length,
    boxes:cards.map(r),grid:container,scrollWidth:document.documentElement.scrollWidth,
    viewport:window.innerWidth};
  });
  assert.equal(metrics.boxes.length,4,"Os quatro indicadores continuam visíveis.");
  assert.equal(metrics.columns,2,"Quatro indicadores em duas colunas no celular "+width+"px.");
  assert.ok(Math.abs(metrics.boxes[0].top-metrics.boxes[1].top)<3&&
   Math.abs(metrics.boxes[2].top-metrics.boxes[3].top)<3&&
   metrics.boxes[2].top>metrics.boxes[0].bottom-1,
   "Visão geral organizada em duas linhas: "+JSON.stringify(metrics));
  assert.ok(metrics.boxes.every(b=>b.width>115&&b.right<=metrics.grid.right+2),
   "Indicadores cabem nos dois lados sem cortes: "+JSON.stringify(metrics));
  assert.ok(metrics.scrollWidth<=metrics.viewport+2,
   "Indicadores não causam rolagem horizontal em "+width+"px: "+JSON.stringify(metrics));
 }
 await page.setViewportSize(previousViewport);
 await page.goto(origin+"/#/cronograma");
 // Teste prioritário: reproduz Excluir dentro dos detalhes antes dos demais fluxos.
 await page.locator('[data-do="cron-details"][data-id="evento-cron-1"]').waitFor({state:"visible",timeout:10000});
 await page.locator('[data-do="cron-details"][data-id="evento-cron-1"]').click();
 await page.locator(".chron-detail-overlay").waitFor({state:"visible"});
 await page.locator('.chron-detail-overlay [data-do="cron-delete"]').click();
 await page.locator('#notice-dialog [data-do="notice-confirm"]').waitFor({state:"visible"});
 const initialModal=await page.locator("#notice-dialog").evaluate(dialog=>{
  const button=dialog.querySelector('[data-do="notice-confirm"]'),r=button.getBoundingClientRect();
  const target=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
  return {tag:dialog.tagName,topLayer:dialog.matches(":modal"),hit:target===button||button.contains(target)};
 });
 assert.deepEqual(initialModal,{tag:"DIALOG",topLayer:true,hit:true},
  "A confirmação precisa ficar NA FRENTE e o botão Excluir precisa ser clicável.");
 await page.locator('#notice-dialog [data-do="notice-cancel"]').last().click();
 assert.equal(scheduleMock.some(x=>x.id==="evento-cron-1"),true,"Cancelar preserva atividade do Cronograma.");
 await page.locator('[data-do="cron-details-close"]').click();
 await page.waitForFunction(()=>!document.querySelector("#cron-detail-title"));
 console.log("OK: confirmação nativa de exclusão aparece acima do Cronograma.");
 await page.goto(origin+"/#/conta");
 await page.locator(".profile-commissions").waitFor({state:"visible",timeout:10000});
 assert.ok((await page.locator(".profile-commissions").innerText()).includes("Vídeos"),
   "Meu perfil mostra minhas comissões sem alterar o cadastro");
 // Regressão: seis opções do perfil devem formar três linhas completas no celular.
 const initialViewport=page.viewportSize();
 for(const width of [320,360,390,414,760]){
  await page.setViewportSize({width,height:850});
  const layout=await page.locator(".account-hub-sidebar").evaluate(nav=>{
   const buttons=[...nav.querySelectorAll(".account-hub-nav-btn")];
   const box=el=>{const r=el.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:r.width}};
   return {nav:box(nav),first:box(buttons[0]),second:box(buttons[1]),fourth:box(buttons[3]),last:box(buttons[5]),gridColumns:getComputedStyle(nav).gridTemplateColumns,overflow:nav.scrollWidth-nav.clientWidth};
  });
  assert.equal(await page.locator(".account-hub-nav-btn").count(),6,"Seis opções do perfil em "+width+"px");
  assert.ok(layout.last.top>=layout.fourth.bottom-1,"Última linha abaixo da anterior: "+JSON.stringify(layout));
  assert.ok(Math.abs(layout.last.width-layout.first.width)<3,"Cartões de mesma largura: "+JSON.stringify(layout));
  assert.ok(Math.abs(layout.last.width-layout.second.width)<3,"Terceira linha sem desalinhamento");
  assert.ok(layout.overflow<=2,"Sem rolagem lateral no menu em "+width+": "+JSON.stringify(layout));
  const title=await page.locator('.account-hub-nav-btn[data-tab="atalhos"]').innerText();
  assert.equal(title.includes(width<=375?"Atalhos":"Navegação rápida"),true,
   "Rótulo do atalho deve ser legível e corresponder à largura "+width+": "+title);
  const titleWrap=await page.locator('.account-hub-nav-btn[data-tab="atalhos"] strong').evaluate(el=>({
   height:el.getBoundingClientRect().height,lineHeight:parseFloat(getComputedStyle(el).lineHeight)
  }));
  assert.ok(titleWrap.height<=titleWrap.lineHeight*1.15,"Atalho fica em uma linha em "+width+"px: "+JSON.stringify(titleWrap));
 }
 await page.setViewportSize(initialViewport);
 await page.locator('[data-do="account-tab"][data-tab="painel"]').click();
 await page.locator('[data-presentation-key="mine"]').uncheck();
 await page.locator('[data-presentation-key="overdue"]').uncheck();
 await page.locator('[data-presentation-key="updates"]').uncheck();
 await page.locator('[data-do="presentation-theme"][data-theme="ocean"]').click();
 const presentationSave=page.waitForResponse(r=>r.url().endsWith("/user-presentation")&&r.request().method()==="PUT");
 await page.locator('[data-do="presentation-save"]').click();await presentationSave;
 assert.equal(presentationMock.dashboard.mine,false);
 assert.equal(presentationMock.dashboard.updates,false);
 assert.equal(presentationMock.profileTheme,"ocean");
 await page.goto(origin+"/#/inicio");
 await page.locator(".stat-grid").waitFor({state:"visible"});
 assert.equal(await page.locator(".stat-grid .stat").count(),2,"Somente indicadores ativados ocupam espaço.");
 assert.equal(await page.locator(".dashboard-grid section").count(),1,"Atualizações ocultadas deixam o painel alinhado.");
 await page.goto(origin+"/#/conta");
 await page.locator('[data-do="account-tab"][data-tab="perfil"]').click();
 await page.locator(".account-birthday-panel").waitFor({state:"visible"});
 await page.locator('#account-birthday-form [name="birthDate"]').fill("2001-05-14");
 const birthdaySaved=page.waitForResponse(r=>r.url().endsWith("/account/birthday")&&r.request().method()==="PUT");
 await page.locator("#account-birthday-form button[type=submit]").click();await birthdaySaved;
 assert.equal(user.birthDate,"2001-05-14","Contas antigas podem informar aniversário.");
 assert.equal(await page.locator('[data-do="profile-open-appearance"]').count(),0,"O perfil não exibe edição de fundo.");
 assert.equal(await page.locator('#account-pane-perfil #account-photo-input').count(),0,"A edição de foto fica fora do perfil.");
 await page.locator('[data-do="account-tab"][data-tab="painel"]').click();
 assert.ok(await page.locator(".profile-background-preview.theme-ocean").isVisible(),"Aparência salva aparece na prévia.");
 assert.equal(await page.locator('#account-pane-painel #account-photo-input').count(),1,"Foto é editada apenas no painel.");
 assert.equal(await page.locator('[data-do="appearance-mode"]').count(),0,"Tema claro/escuro foi retirado.");
 assert.equal(await page.locator("html").getAttribute("data-pet-mode"),null,"Paleta original preservada.");
 await page.goto(origin+"/#/inicio");
 await page.locator(".stat-grid").waitFor({state:"visible"});
 assert.equal(await page.locator(".stat-grid .stat svg use[href='#i-arrow']").count(),0,"Indicadores não têm setas decorativas.");
 const metricsBox=await page.locator(".stat-grid").boundingBox();
 const contentBox=await page.locator("#screen").boundingBox();
 assert.ok(Math.abs((metricsBox.x+metricsBox.width/2)-(contentBox.x+contentBox.width/2))<12,
  "Indicadores centralizados em relação à área de conteúdo.");
 await page.goto(origin+"/#/conta");
 await page.locator('[data-do="account-tab"][data-tab="painel"]').click();
 // Central única: os sete tipos compartilham um botão de salvar por destinatário.
 await page.locator('[data-do="account-tab"][data-tab="notificacoes"]').click();
 await page.locator('.notice-matrix tbody tr').first().waitFor({state:"visible",timeout:10000});
 assert.equal(await page.locator('.notice-matrix tbody tr').count(),7,"Sete notificações, incluindo aniversário, por três canais");
 const matrixHelp=page.locator(".account-notification-matrix .pet-context-help");
 assert.equal(await matrixHelp.count(),1,"Orientações gerais da matriz ficam em um único ?");
 assert.equal(await matrixHelp.evaluate(el=>el.open),false,"Ajuda começa recolhida");
 await matrixHelp.locator("summary").click();
 assert.equal(await matrixHelp.evaluate(el=>el.open),true,"Toque no ? abre a ajuda");
 const matrixHelpText=await matrixHelp.locator(".pet-context-popup").innerText();
 for(const phrase of ["Marque os tipos e os canais","Os avisos começam desativados","Os três canais são independentes"])
  assert.ok(matrixHelpText.includes(phrase),"Ajuda mantém instrução: "+phrase);
 await page.keyboard.press("Escape");
 assert.equal(await matrixHelp.evaluate(el=>el.open),false,"Esc fecha a ajuda da matriz");
 assert.equal(await page.locator('[data-do="save-notice-matrix"]').count(),1,"Um só botão para salvar todos os avisos");
 assert.equal(await page.locator('.notice-matrix input:checked').count(),0,"Avisos iniciais desligados até escolha do usuário");
 await page.locator('[data-notice-kind="create"][data-notice-channel="android"]').check();
 const preferencesSaved=page.waitForResponse(r=>r.url().endsWith("/notification-preferences")&&r.request().method()==="PUT");
 await page.locator('[data-do="save-notice-matrix"]').click();
 await preferencesSaved;
 assert.deepEqual(noticeMatrix.create,{email:false,android:true,pc:false},"Opções por canal persistidas independentemente");
 assert.equal(noticeMatrix.review.email,false,"Salvar uma preferência não ativa outro tipo de aviso");
 assert.equal(await page.locator('[data-do="test-push"],[data-do="test-web-push"]').count(),0,"Botões de teste removidos da conta");
 // Novo painel pessoal: criar aviso privado, sem pendência; e aviso da própria demanda.
 await page.goto(origin+"/#/meus-lembretes");
 await page.locator('[data-do="reminder-new"]').click();
 await page.locator("#personal-reminder-form").waitFor();
 await page.locator('[name="reminderType"]').selectOption("custom");
 await page.locator('#personal-reminder-form input[name="title"]').fill("Estudar para a prova");
 assert.equal(await page.locator('#personal-reminder-form [name="email"]').count(),0,"Alarmes pessoais não permitem e-mail");
 assert.equal(await page.locator('#personal-reminder-form .reminder-channels').count(),0,"Dispositivos são definidos pela conexão da conta");
 assert.equal(await page.locator('[name="alarmMinutes"]').count(),0,"Sem repetição automática em lembretes");
 await page.locator(".reminder-alarm-switch").click();
 assert.equal(await page.locator("#reminder-recurrence").isVisible(),false,"Repetir desaparece no modo alarme.");
 await page.locator(".reminder-alarm-switch").click();
 assert.equal(await page.locator("#reminder-recurrence").isVisible(),true,"Repetir volta quando alarme desligado.");
 await page.locator(".reminder-alarm-switch").click();
 assert.equal(await page.locator('[name="alarmMinutes"]').count(),0,"Sem seletor de intervalo no modo alarme.");
 assert.match(await page.locator(".reminder-auto-toggle span").innerText(),/após confirmar/);
 await page.locator('[data-do="reminder-add-time"]').click();
 assert.equal(await page.locator('[data-reminder-field="at"]').count(),2);
 await page.locator('[data-do="reminder-remove-time"]').last().click();
 assert.equal(await page.locator('[data-reminder-field="at"]').count(),1);
 assert.equal(await page.locator("#reminder-alarm-mode").isChecked(),true);
 assert.equal(await page.locator('#personal-reminder-form input[name="title"]').inputValue(),"Estudar para a prova");

 assert.equal(await page.locator('#personal-reminder-form .reminder-auto-card').count(),1,"Exclusão automática no mesmo cartão");
 await page.setViewportSize({width:360,height:844});
 const autoGeom=await page.locator(".reminder-auto-card").evaluate(card=>{
   const tick=card.querySelector('input[type="checkbox"]').getBoundingClientRect();
   const heading=card.querySelector(".reminder-auto-toggle span").getBoundingClientRect();
   const box=card.getBoundingClientRect();
   return {separate:tick.right<=heading.left,visible:tick.left>=box.left&&heading.right<=box.right,
    width:box.width,scroll:card.scrollWidth,client:card.clientWidth};
 });
 assert.ok(autoGeom.separate&&autoGeom.visible&&autoGeom.scroll<=autoGeom.client+1,
  "Checkbox de exclusão deve ficar alinhado ao texto sem sair da caixa no celular");
 await page.setViewportSize({width:1420,height:900});
 assert.equal(await page.locator('#personal-reminder-form textarea[name="message"]').inputValue(),"","Mensagem permanece opcional");
 await page.locator('#personal-reminder-form button[type="submit"]').click();
 await page.locator(".reminder-list-row").first().waitFor({timeout:10000});
 assert.equal(personalMockItems[0].taskId,null,"Personalizado não é vinculado a uma demanda");
 assert.equal(personalMockItems[0].channels.email,false,"Alarme pessoal não usa a fila de e-mails");
 assert.equal(personalMockItems[0].autoDelete,true,"Exclusão automática oferecida no cadastro");
 assert.equal(personalMockItems[0].alarmMode,true,"Modo alarme sem intervalo persistido");
 assert.equal(personalMockItems[0].alarmMinutes,undefined);
 assert.deepEqual(personalMockItems[0].channels,{email:false,android:true,pc:true});
 await page.locator('[data-do="reminder-edit"]').first().click();
 await page.locator('#personal-reminder-form textarea[name="message"]').fill("Revisar os capítulos");
 await page.locator('#personal-reminder-form button[type="submit"]').click();
 await page.waitForTimeout(200);
 assert.equal(personalMockItems[0].message,"Revisar os capítulos","Editar lembrete atualiza sua mensagem");
 // Demanda possui prazo inicial e Postagem em outra data: cada responsável escolhe sua etapa.
 const postingDate=new Date(Date.now()+9*86400000).toISOString().slice(0,10);
 commissionOnly.deadlines.push({id:"postagem-propria-ci",label:"Postagem",dueAt:postingDate+"T18:00:00",assigneeIds:["u1"]});
 commissionOnly.deadlines.push({id:"revisao-alheia-ci",label:"Revisão alheia",dueAt:postingDate+"T19:00:00",assigneeIds:["outro-usuario"]});
 // O bootstrap é uma cópia JSON: recarregar para incluir novas etapas no aplicativo simulado.
 await page.reload();
 await page.locator('[data-do="reminder-new"]').waitFor();
 await page.locator('[data-do="reminder-new"]').click();
 await page.locator('#personal-reminder-form select[name="taskId"]').selectOption("t2");
 const suggestedAt=await page.locator('#personal-reminder-form [data-reminder-field="at"]').inputValue();
 assert.equal(suggestedAt.slice(0,10),commissionOnly.deadlines[0].dueAt.slice(0,10),"O prazo inicial permanece como sugestão geral.");
 assert.equal(await page.locator('#reminder-stage option[value="postagem-propria-ci"]').count(),1,"Etapa Postagem da pessoa aparece.");
 assert.equal(await page.locator('#reminder-stage option[value="revisao-alheia-ci"]').count(),0,"Etapa exclusiva de outra pessoa não é oferecida.");
 await page.locator("#reminder-stage").selectOption("postagem-propria-ci");
 assert.equal((await page.locator('#personal-reminder-form [data-reminder-field="at"]').inputValue()),postingDate+"T18:00","Escolher Postagem sugere sua própria data.");
 const chosenAt=postingDate+"T19:30";
 await page.locator('#personal-reminder-form [data-reminder-field="at"]').fill(chosenAt);
 assert.ok((await page.locator(".reminder-stage-preview").innerText()).includes("Postagem"),"A etapa selecionada é identificada.");
 await page.locator('#personal-reminder-form button[type="submit"]').click();
 await page.waitForTimeout(200);
 assert.equal(personalMockItems.at(-1).taskId,"t2","Lembrete de demanda usa somente minhas pendências");
 assert.equal(personalMockItems.at(-1).taskStageId,"postagem-propria-ci","Persistência da etapa de responsabilidade.");
 assert.deepEqual(personalMockItems.at(-1).schedules.map(x=>x.at),[chosenAt],"Apenas o horário escolhido será notificado, sem aviso do prazo inicial.");
 assert.equal(await page.locator(".reminder-list-meta").count(),0,"Cartões sem etiquetas.");
 assert.equal(await page.locator(".reminder-list-row .reminder-alarm-actions").count(),0,"Ações do alarme não poluem os cartões.");
 assert.equal(await page.locator(".reminder-list-row .reminder-list-icon").count(),0,"Sem ícone lateral desnecessário.");
 assert.ok((await page.locator(".reminder-list-row").last().innerText()).includes(chosenAt.slice(11,16)),"Cartão mostra o horário escolhido.");
 await page.locator(".reminder-list-row").last().locator('[data-do="reminder-edit"]').click();
 assert.equal(await page.locator("#reminder-stage").inputValue(),"postagem-propria-ci","Etapa continua disponível na edição.");
 await page.locator('[data-do="reminder-close"]').last().click();
 assert.equal(await page.locator(".reminder-list-row").count(),2,"Lembretes cadastrados aparecem na lista pessoal");
 // Conferência no simulador móvel: ações centralizadas e leitura de cartões sem overflow.
 for(const width of [320,360,390,414]){
  await page.setViewportSize({width,height:844});
  const listLayouts=await page.locator(".reminder-list-row").evaluateAll(rows=>rows.map(row=>{
   const info=row.querySelector(".reminder-list-info"),
    actions=row.querySelector(".reminder-list-actions"),
    buttons=[...actions.querySelectorAll("button")],
    r=row.getBoundingClientRect(),a=actions.getBoundingClientRect();
   return {width:row.clientWidth,scroll:row.scrollWidth,
    infoWidth:info.getBoundingClientRect().width,
    actionWidth:a.width,actionRight:a.right,rowRight:r.right,
    centers:buttons.map(b=>{const rect=b.getBoundingClientRect();return {y:rect.top+rect.height/2,
       buttonHeight:rect.height,textCenterY:rect.top+rect.height/2};}),
    buttons:buttons.map(b=>({label:b.innerText,rect:b.getBoundingClientRect().toJSON()}))};
  }));
  assert.ok(listLayouts.every(item=>item.scroll<=item.width+2),"Cartões sem overflow horizontal em "+width+"px: "+JSON.stringify(listLayouts));
  assert.ok(listLayouts.every(item=>item.actionRight<=item.rowRight+2),"Editar e Excluir permanecem no cartão em "+width+"px");
  assert.ok(listLayouts.every(item=>item.buttons.length===2&&item.buttons.every(b=>b.rect.height>=39)),
   "Ações legíveis e tocáveis no celular em "+width+"px");
  assert.ok(listLayouts.every(item=>Math.abs(item.centers[0].y-item.centers[1].y)<2),"Editar e Excluir lado a lado em "+width+"px");
 }
 await page.setViewportSize(initialViewport);

 await page.goto(origin+"/#/conta");
 await page.goto(origin+"/#/demandas");
 await page.locator(".demand-activity-title").first().waitFor({timeout:10000});
 // Regression: GitHub Pages/browser may fail to load config.js. The PUBLIC fallback
 // must still let the user access PET Gestão without "URL da API ainda não publicada".
 await page.route("**/config.js*",route=>route.abort());
 await page.reload({waitUntil:"domcontentloaded"});
 await page.locator(".demand-activity-title").first().waitFor({timeout:10000});
 assert.equal(await page.locator("#notice-dialog").isHidden(),true,"Sem config.js, o site segue conectado a API publica");
 await page.unroute("**/config.js*");
 await page.reload({waitUntil:"domcontentloaded"});
 await page.locator(".demand-activity-title").first().waitFor({timeout:10000});
 assert.equal(await page.locator('a[data-route="cronograma"]').count(),1,"Cronograma anual presente no menu PETiano/Tutor");
 assert.equal(await page.locator('a[data-route="reunioes"]').count(),1,"Atas no menu");
 assert.equal(await page.locator('select[data-filter="status"]').count(),1);
 assert.equal(await page.locator('.task-status-atrasada').count()>0,true);
 assert.equal(await page.locator('select[data-filter="periodMode"]').count(),1,"Mensal e semanal em seletor");
 assert.equal(await page.locator('select[data-filter="status"] option').count(),5,"Demandas agora incluem Não concluídas sem misturar com Concluídas");
 assert.equal(await page.locator('button[data-do="mode"]').count(),0,"Sem controles segmentados redundantes");
 const single=page.locator(".demand-activity-card").filter({hasText:"Poesia no PET"});
 assert.equal(await single.locator(".demand-card-single.demand-card-committee").count(),1,"Uma comissão aparece diretamente, sem seletor");
 assert.equal(await single.locator(".demand-card-single.demand-card-person").count(),1,"Responsável individual real aparece diretamente");
 assert.equal(await single.locator(".demand-card-picker").count(),0,"Não transformar nomes únicos em menus");
 assert.equal(await single.locator(".demand-card-single.demand-card-committee").innerText(),"Vídeos");
 assert.equal(await single.locator(".demand-card-single.demand-card-person").innerText(),"Usuário de teste");
 
 assert.equal(await page.locator('#account-button').count(),0,"Botão Meu perfil removido do topo");
 assert.equal(await page.locator('a[data-route="conta"][href="#/conta"]').count(),1,"Perfil acessível pelo menu lateral");
 // Cenário isolado: quatro comissões + dois responsáveis nomeados.
 committees.push({id:"cards",name:"Cards",memberIds:[],memberCount:0},
  {id:"imaginacao",name:"ImaginAÇÃO",memberIds:[],memberCount:0},
  {id:"cinepet",name:"CinePET",memberIds:[],memberCount:0});
 tasks.push({...task,id:"t-selectors",title:"Demanda com vários vínculos",assigneeIds:["u1","admin"],
  commissionIds:["videos","cards","imaginacao","cinepet"],archivedAt:null,userDone:{},commissionDone:{}});
 await page.reload();
 const mult=page.locator(".demand-activity-card").filter({hasText:"Demanda com vários vínculos"});
 await mult.waitFor();
 assert.equal(await mult.locator(".demand-card-picker").count(),2,"Menus separados para comissão e responsáveis");
 assert.equal(await mult.locator(".demand-card-person>summary").count(),1);
 assert.ok((await mult.locator(".demand-card-committee>summary").innerText()).includes("+3"));
 assert.ok((await mult.locator(".demand-card-person>summary").innerText()).includes("+1"));
 assert.equal(await mult.locator(".demand-card-committee .demand-card-picker-popover li").count(),4);
 assert.equal(await mult.locator(".demand-card-person .demand-card-picker-popover li").count(),2);
 await mult.locator(".demand-card-committee>summary").click();
 assert.equal(await mult.locator(".demand-card-committee").evaluate(x=>x.open),true,"Clicar expande lista de comissões");
 assert.equal(await mult.locator(".demand-card-person").evaluate(x=>x.open),false);
 await mult.locator(".demand-card-person>summary").click();
 assert.equal(await mult.locator(".demand-card-committee").evaluate(x=>x.open),false,"Abrir outro fecha menu anterior");
 assert.equal(await mult.locator(".demand-card-person").evaluate(x=>x.open),true);
 await page.locator(".page-title").click();
 assert.equal(await mult.locator(".demand-card-person").evaluate(x=>x.open),false,"Clicar fora fecha a lista");
 assert.ok((await mult.locator(".demand-card-person .demand-card-picker-popover").textContent()).includes("Admin"),"Lista preserva todos os nomes mesmo quando recolhida");
 assert.equal(await mult.locator(".demand-card-person .demand-card-picker-popover").getByText("Cards").count(),0,"Comissões não aparecem como pessoas");
 const columnsOnDesktop=await mult.evaluate(el=>getComputedStyle(el).gridTemplateColumns.trim().split(/\s+/).length);
 assert.equal(columnsOnDesktop,4,"Quatro colunas compactas: nome, status, data e ação");
 // Painéis recolhíveis e centralização real da Postagem em diferentes larguras.
 const multiTask=tasks.find(x=>x.id==="t-selectors");
 multiTask.deadlines=[
   {id:"p1",label:"Prazo",dueAt:"2026-11-15T15:00:00",assigneeIds:["u1"]},
   {id:"p2",label:"Correção",dueAt:"2026-11-16T15:00:00",assigneeIds:["admin"]},
   {id:"p3",label:"Postagem",dueAt:"2026-11-17T15:00:00",assigneeIds:["u1"]}
 ];
 for(const width of [1420,390]){
   await page.setViewportSize({width,height:850});
   await page.goto(origin+"/#/atividade/t-selectors");
   await page.reload(); // Atualiza os dados simulados alterados após o bootstrap anterior.
   const assignees=page.locator("details.assignee-card");
   const progress=page.locator("details.commission-progress-card");
   assert.equal(await assignees.count(),1,"Responsáveis recolhível no viewport "+width);
   assert.equal(await progress.count(),1,"Andamento das comissões recolhível no viewport "+width);
   for(const section of [assignees,progress]){
     assert.equal(await section.evaluate(e=>e.open),true,"Começa expandido");
     await section.locator("summary").click();
     assert.equal(await section.evaluate(e=>e.open),false,"Minimiza o painel");
     await section.locator("summary").click();
     assert.equal(await section.evaluate(e=>e.open),true,"Expande o painel");
   }
   if(width===390){
     const metrics=await page.locator(".stage-posting-top").evaluate(el=>{
       const parent=el.getBoundingClientRect();
       const icon=el.querySelector(".stage-compact-icon").getBoundingClientRect();
       const info=el.querySelector(".stage-compact-info").getBoundingClientRect();
       const groupCenter=(icon.left+info.right)/2;
       return {offset:Math.abs(groupCenter-(parent.left+parent.right)/2),overflow:info.right>parent.right+2};
     });
     assert.ok(metrics.offset<=16,"Ícone e textos da Postagem ficam centralizados no celular: "+JSON.stringify(metrics));
     assert.equal(metrics.overflow,false,"Texto de Postagem não ultrapassa a faixa");
   }
 }
 await page.setViewportSize({width:1420,height:900});
 await page.goto(origin+"/#/demandas");
 // A etapa Postagem pode cair no mês seguinte; selecionar o período do próprio cenário.
 await page.locator('select[data-filter="year"]').selectOption(postingDate.slice(0,4));
 await page.locator('select[data-filter="month"]').selectOption(String(Number(postingDate.slice(5,7))-1));
 const oneCommittee=page.locator(".demand-activity-card").filter({hasText:"Atividade exclusiva da comissão"});
 await oneCommittee.waitFor({state:"visible",timeout:10000});
 assert.equal(await oneCommittee.locator(".demand-card-single.demand-card-committee").count(),1,"Comissão única visível");
 assert.equal(await oneCommittee.locator(".demand-card-person").count(),0,"Integrante não vira responsável individual automaticamente");
 tasks=tasks.filter(x=>x.id!=="t-selectors");
 committees.splice(1);
 await page.reload();
 // Eventos coletivos: uma data, sem etapas e sem conclusão manual.
 tasks.push({...task,id:"t-everyone",title:"Evento para Todos(as)",assignmentScope:"todos",
   assigneeIds:["u1","admin"],commissionIds:[],userDone:{},commissionDone:{},archivedAt:null,
   deadlines:[{id:"evento-data",label:"Evento",dueAt:postingDate+"T23:59:59",assigneeIds:[]}]});
 await page.reload();
 await page.locator('select[data-filter="year"]').selectOption(postingDate.slice(0,4));
 await page.locator('select[data-filter="month"]').selectOption(String(Number(postingDate.slice(5,7))-1));
 const allCard=page.locator(".demand-activity-card").filter({hasText:"Evento para Todos(as)"});
 await allCard.waitFor();
 assert.equal(await allCard.locator(".demand-card-person").innerText(),"Todos","Card mostra Todos como grupo");
 await page.goto(origin+"/#/atividade/t-everyone");
 assert.equal(await page.locator(".assignee-everyone").innerText(),"Todos");
 assert.ok((await page.locator(".details-facts").innerText()).includes("Data do evento"));
 assert.equal(await page.locator("[data-detail-status]").count(),0,"Evento coletivo não possui seletor de conclusão");
 user.role="petiano";
 await page.reload();
 await page.goto(origin+"/#/atividade/t-everyone");
 await page.locator('button[data-do="delete-task"]').waitFor({state:"visible",timeout:10000});
 assert.equal(await page.locator('button[data-do="delete-task"]').count(),1,"PETiano pode excluir evento ativo");
 assert.equal(await page.locator("[data-detail-status]").count(),0,"PETiano não conclui evento manualmente");
 user.role="tutor";
 await page.reload();
 await page.goto(origin+"/#/registrar/t-everyone");
await page.locator("#collective-event-day").waitFor({state:"attached"}); // Campo nativo é visualmente oculto por design.
 await page.setViewportSize({width:390,height:844});
 const eventSettings=page.locator("#deadline-settings");
 assert.equal(await page.locator(".assignment-all").innerText().then(x=>x.includes("permissão de concluir")),false,
   "Texto Todos(as) não deve falar em permissão de concluir");
 const eventInput=page.locator("#collective-event-day");
 assert.equal(await eventInput.getAttribute("min"),null,"Qualquer ano deve ser selecionável");
 assert.equal(await page.locator("#collective-date-year").inputValue(),postingDate.slice(0,4),"Ano editável permanece preenchido");
 assert.equal(await page.locator("#collective-date-day").inputValue(),postingDate.slice(8,10),"Editar evento existente mantém o dia");
 assert.equal(await page.locator("#collective-date-month").inputValue(),postingDate.slice(5,7),"Editar evento existente mantém o mês");
 const labelBounds=await eventSettings.locator(".collective-date-label-text").boundingBox();
 const starBounds=await eventSettings.locator(".collective-date-label-text .task-form-required").boundingBox();
 assert.ok(labelBounds&&starBounds&&starBounds.y>=labelBounds.y-2&&
   starBounds.y+starBounds.height<=labelBounds.y+labelBounds.height+2,
   "Asterisco fica alinhado ao texto Data do evento no celular");
 await page.locator("#collective-date-year").fill("2015");
 await page.locator("#collective-date-month").fill("04");
 await page.locator("#collective-date-day").fill("12");
 assert.equal(await eventInput.inputValue(),"2015-04-12","Seletor aceita qualquer ano passado");
 await page.locator("#collective-date-year").fill("2026");
 await page.locator("#collective-date-month").fill("12");
 await page.locator("#collective-date-day").fill("01");
 assert.equal(await eventSettings.locator('input[type="date"]').count(),1,
   "No celular, Todos(as) tem exatamente um campo: a data");
 assert.equal(await eventSettings.locator('input[type="time"]').count(),0,
   "Evento coletivo não exige horário");
 assert.equal(await eventSettings.locator('[data-stage="label"], [data-stage="assignee"]').count(),0,
   "Evento coletivo não pede Prazo, Correção, Postagem nem responsável por etapa");
 assert.ok((await eventSettings.innerText()).includes("Data do evento"));
 assert.equal((await eventSettings.innerText()).includes("A etapa Prazo é obrigatória"),false,
   "Mensagem antiga de prazo obrigatório não pode aparecer");
 await page.setViewportSize({width:1420,height:900});
 assert.equal(await page.locator(".live-stage").count(),0,"Todos(as) não usa etapas");
 assert.equal(await page.locator('[data-do="add-stage"]').count(),0,"Todos(as) só solicita a data");
 assert.equal(await page.locator("#collective-date-year").inputValue(),"2026");
 await page.locator(".task-form-header-save").click();
 await page.waitForTimeout(180);
 const savedAll=calls.filter(x=>x.p==="/tasks/t-everyone"&&x.method==="PUT").at(-1)?.body;
 assert.deepEqual(savedAll?.deadlines.map(x=>x.label),["Evento"]);
 assert.ok(savedAll.deadlines[0].dueAt.startsWith("2026-12-01"));
 await page.goto(origin+"/#/registrar");
 await page.locator('.assignment-modes [data-value="todos"]').click();
 assert.equal(await page.locator("#collective-date-year").inputValue(),"2026","Em evento novo, só ano é pré-preenchido");
 assert.equal(await page.locator("#collective-date-day").inputValue(),"","Evento novo não escolhe dia sozinho");
 assert.equal(await page.locator("#collective-date-month").inputValue(),"","Evento novo não escolhe mês sozinho");
 // Saída de uma criação alterada: cancelar mantém; confirmar descarta.
 await page.evaluate(()=>{location.hash="#/atividade/t-everyone"});
 await page.locator("#notice-dialog").waitFor({state:"visible",timeout:10000});
 assert.ok((await page.locator("#notice-title").innerText()).includes("Alterações não salvas"));
 assert.equal(await page.locator("#notice-dialog button[data-do='notice-cancel']").innerText(),"Continuar editando");
 await page.locator("#notice-dialog button[data-do='notice-cancel']").click();
 assert.equal(await page.locator('#task-form input[name="title"]').count(),1,"Cancelar mantém formulário aberto");
 await page.evaluate(()=>{location.hash="#/atividade/t-everyone"});
 await page.locator("#notice-dialog [data-do='notice-confirm']").click();
 await page.locator(".details-facts").waitFor();
 assert.ok((await page.locator(".details-facts").innerText()).includes("Data do evento"));
 // Uma pessoa: data simples e conclusão pela própria pessoa, sem arquivamento por data.
 tasks.push({...task,id:"t-one-person",title:"Atividade individual simples",
   assignmentScope:"usuarios",assigneeIds:["u1"],commissionIds:[],
   userDone:{},commissionDone:{},archivedAt:null,deadlines:[]});
 await page.goto(origin+"/#/registrar/t-one-person");
 await page.reload({waitUntil:"load"});
 await page.locator("#collective-date-year").waitFor({state:"visible",timeout:10000});
 assert.equal(await page.locator("#collective-date-year").inputValue(),"2026","Ano atual pré-preenchido para uma pessoa");
 assert.equal(await page.locator("#collective-date-day").inputValue(),"","Dia da atividade individual em branco");
 assert.equal(await page.locator("#collective-date-month").inputValue(),"","Mês da atividade individual em branco");
 assert.ok((await page.locator("#deadline-settings").innerText()).includes("Data da atividade"));
 assert.equal(await page.locator(".live-stage").count(),0,"Uma pessoa não recebe etapas de prazo, correção ou postagem");
 assert.equal(await page.locator('[data-do="add-stage"]').count(),0,"Uma pessoa não precisa adicionar etapas");
 await page.locator("#collective-date-day").fill("15");
 await page.locator("#collective-date-month").fill("04");
 await page.locator("#collective-date-year").fill("2015");
 await page.locator(".task-form-header-save").click();
 await page.waitForTimeout(200);
 const singleSaved=tasks.find(t=>t.id==="t-one-person");
 assert.deepEqual(singleSaved.deadlines.map(x=>x.label),["Atividade"],"Data da pessoa é salva sem etapas adicionais");
 assert.equal(singleSaved.archivedAt,null,"A data passada não conclui automaticamente uma tarefa individual");
 await page.goto(origin+"/#/atividade/t-one-person");
 await page.reload({waitUntil:"domcontentloaded"}); // Recarrega bootstrap após edição e mudança de data.
 await page.locator(".details-facts").waitFor({state:"visible",timeout:10000});
 assert.ok((await page.locator(".details-facts").innerText()).includes("Data da atividade"));
 assert.equal(await page.locator("[data-detail-status]").count(),1,
   "A pessoa continua podendo concluir sua própria demanda");
 await page.goto(origin+"/#/registrar/t-one-person");
 await page.locator("#collective-date-year").waitFor({state:"visible"});
 await page.locator('input[data-assign="usuarios"][value="admin"]').check();
 assert.equal(await page.locator("#stage-rows").count(),1,"Duas pessoas usam etapas opcionais");
 await page.locator('input[data-assign="usuarios"][value="admin"]').uncheck();
 assert.equal(await page.locator("#collective-date-day").count(),1,"Retornar a uma pessoa restaura a data simples");
 tasks=tasks.filter(x=>x.id!=="t-one-person");
 await page.reload({waitUntil:"load"});
 // Demanda individual: remover todos os prazos, salvar e voltar para adicionar.
 tasks.push({...task,id:"t-step-empty",title:"Demanda sem etapas",
   assignmentScope:"usuarios",assigneeIds:["u1","admin"],commissionIds:[],
   userDone:{},commissionDone:{},archivedAt:null,deadlines:[]});
 // Atualizar bootstrap numa página existente antes de abrir a nova demanda fictícia.
 await page.goto(origin+"/#/inicio");
 await page.reload({waitUntil:"load"});
 await page.locator(".dashboard-grid").waitFor({state:"visible",timeout:10000});
 await page.goto(origin+"/#/registrar/t-step-empty");
 await page.locator("#task-form").waitFor({state:"visible",timeout:10000});
 assert.equal(await page.locator(".live-stage").count(),0);
 await page.locator('[data-do="add-stage"]').click();
 assert.equal(await page.locator('.live-stage [data-stage-part="year"]').inputValue(),String(new Date().getFullYear()),
   "Ano da etapa é preenchido automaticamente, inclusive para múltiplos responsáveis");
 assert.equal(await page.locator('.live-stage [data-stage-part="day"]').inputValue(),"","Dia da etapa começa vazio");
 assert.equal(await page.locator('.live-stage [data-stage-part="month"]').inputValue(),"","Mês da etapa começa vazio");
 const stageType=page.locator('.live-stage [data-stage="label"]');
 assert.equal(await stageType.locator('option[value="__custom__"]').count(),1,"Personalizar aparece entre as opções");
 assert.equal(await page.locator('.live-stage [data-stage="custom-label"]').isVisible(),false,"Campo personalizado escondido inicialmente");
 await stageType.selectOption("__custom__");
 assert.equal(await page.locator('.live-stage [data-stage="custom-label"]').isVisible(),true,"Campo surge ao escolher Personalizar");
 await page.locator('.live-stage [data-stage="custom-label"]').fill("Reunião de alinhamento");
 // Desktop: campos de Prazos por etapa compactos, sem larguras exageradas ou overflow.
 for(const width of [1280,1420]){
  await page.setViewportSize({width,height:900});
  const dims=await page.locator(".live-stage").evaluate(stage=>{
   const take=selector=>stage.querySelector(selector).getBoundingClientRect();
   const date=take(".stage-date-fields");
   const inputWidths=[...stage.querySelectorAll(".stage-date-parts input")].map(x=>x.getBoundingClientRect().width);
   const label=take(".stage-label-field"),hour=take(".stage-time-field"),owner=take(".stage-owner-field");
   return {width:stage.clientWidth,scroll:stage.scrollWidth,date:date.width,label:label.width,hour:hour.width,owner:owner.width,
    inputWidths,display:getComputedStyle(stage).display,direction:getComputedStyle(stage).flexDirection};
  });
  assert.equal(dims.display,"flex","Formulário desktop flexível em "+width);
  assert.equal(dims.direction,"row","Campos do desktop seguem na direção horizontal");
  assert.ok(dims.date<=300&&dims.label<=155&&dims.hour<=145&&dims.owner<=195,
   "Reduzir espaços e dimensões dos campos desktop em "+width+": "+JSON.stringify(dims));
  assert.ok(dims.inputWidths.every(v=>v>45&&v<100),"Dia, mês e ano proporcionais em "+width+": "+JSON.stringify(dims));
  assert.ok(dims.scroll<=dims.width+2,"Sem rolagem horizontal no desktop em "+width+": "+JSON.stringify(dims));
 }
 // Regressão visual: no Android, Etapa, Data, Horário e Responsável não podem se sobrepor.
 for(const width of [360,390,414]){
  await page.setViewportSize({width,height:844});
  const geometry=await page.locator(".live-stage").evaluate(stage=>{
   const select=[".stage-label-field",".stage-date-fields",".stage-time-field",".stage-owner-field",".stage-remove-button"];
   const rects=select.map(selector=>{
    const box=stage.querySelector(selector).getBoundingClientRect();
    return {name:selector,top:box.top,bottom:box.bottom,left:box.left,right:box.right,width:box.width};
   });
   const date=stage.querySelector(".stage-date-parts");
   const cells=[...date.children].map(el=>el.getBoundingClientRect());
   const rect=stage.getBoundingClientRect();
   return {direction:getComputedStyle(stage).flexDirection,display:getComputedStyle(stage).display,
    stageWidth:stage.clientWidth,stageScrollWidth:stage.scrollWidth,right:rect.right,
    rects,dateCellWidths:cells.map(c=>c.width),
    dateNoOverlap:cells.every((c,i)=>!cells.slice(i+1).some(d=>Math.min(c.right,d.right)-Math.max(c.left,d.left)>2&&Math.min(c.bottom,d.bottom)-Math.max(c.top,d.top)>2))};
  });
  assert.equal(geometry.display,"flex","Etapa deve ser flex em "+width+"px");
  assert.equal(geometry.direction,"column","Campos empilhados em "+width+"px");
  assert.ok(geometry.stageScrollWidth<=geometry.stageWidth+2,"Sem rolagem horizontal interna em "+width+"px: "+JSON.stringify(geometry));
  assert.ok(geometry.rects.every((r,i,a)=>i===0||r.top>=a[i-1].bottom-2),
   "Etapa/Data/Horário/Responsável/Remover sem sobreposição em "+width+"px: "+JSON.stringify(geometry));
  assert.ok(geometry.dateNoOverlap&&geometry.dateCellWidths.every(w=>w>0),
   "Dia/Mês/Ano/Calendário sem sobreposição em "+width+"px: "+JSON.stringify(geometry));
 }
 await page.setViewportSize({width:1280,height:800});
 await page.locator('.live-stage [data-stage-part="day"]').fill("03");
 await page.locator('.live-stage [data-stage-part="month"]').fill("12");
 assert.equal(await page.locator('.live-stage [data-stage="day"]').inputValue(),new Date().getFullYear()+"-12-03",
  "Campos separados atualizam o calendário da etapa");
 await page.locator(".task-form-header-save").click();
 await page.waitForTimeout(180);
 assert.equal(tasks.find(x=>x.id==="t-step-empty").deadlines.length,1,"Adicionar etapa após zerar prazos");
 assert.equal(tasks.find(x=>x.id==="t-step-empty").deadlines[0].label,"Reunião de alinhamento",
  "Nome personalizado é enviado e salvo sem virar Prazo/Correção/Postagem");
 await page.goto(origin+"/#/registrar/t-step-empty");
 assert.equal(await page.locator('.live-stage [data-stage="label"]').inputValue(),"__custom__",
  "Edição reconhece a etapa personalizada");
 assert.equal(await page.locator('.live-stage [data-stage="custom-label"]').inputValue(),"Reunião de alinhamento",
  "Texto personalizado permanece editável");
 await page.locator('#stage-rows [data-do="remove-stage"]').click();
 await page.locator(".task-form-header-save").click();
 await page.waitForTimeout(180);
 assert.deepEqual(tasks.find(x=>x.id==="t-step-empty").deadlines,[],"Demanda comum aceita remover prazos");
 await page.goto(origin+"/#/registrar/t-step-empty");
 assert.equal(await page.locator(".live-stage").count(),0,"Edição não recria prazo removido");
 await page.locator('[data-do="add-stage"]').click();
 assert.equal(await page.locator(".live-stage").count(),1,"Botão Adicionar etapa continua disponível");
 const previousStageId=await page.locator("#stage-rows .live-stage").first().getAttribute("data-stage-id");
 await page.locator('[data-do="add-stage"]').click();
 assert.equal(await page.locator(".live-stage").count(),2,"Adicionar outra etapa não apaga a anterior.");
 const firstStage=page.locator("#stage-rows .live-stage").first();
 const secondStage=page.locator("#stage-rows .live-stage").nth(1);
 const latestStageId=await firstStage.getAttribute("data-stage-id");
 assert.notEqual(latestStageId,previousStageId,"Etapa recém-criada possui identificador independente.");
 assert.equal(await secondStage.getAttribute("data-stage-id"),previousStageId,
   "A etapa anterior permanece embaixo: o novo prazo aparece primeiro.");
 assert.equal(await firstStage.locator('[data-stage-part="day"]').inputValue(),"",
   "A primeira etapa é a nova, ainda não preenchida.");
 await firstStage.locator('[data-stage-part="day"]').fill("25");
 await firstStage.locator('[data-stage-part="month"]').fill("12");
 await secondStage.locator('[data-stage-part="day"]').fill("24");
 await secondStage.locator('[data-stage-part="month"]').fill("12");
 await page.locator(".task-form-header-save").click();
 await page.waitForTimeout(180);
 assert.deepEqual(tasks.find(x=>x.id==="t-step-empty").deadlines.map(stage=>stage.id),
   [latestStageId,previousStageId],"A demanda é salva na ordem visual: etapa nova primeiro.");
 await page.goto(origin+"/#/registrar/t-step-empty");
 assert.deepEqual(await page.locator("#stage-rows .live-stage").evaluateAll(rows=>rows.map(row=>row.dataset.stageId)),
   [latestStageId,previousStageId],"Ao editar novamente, o prazo novo continua no topo.");
 tasks=tasks.filter(x=>!["t-everyone","t-step-empty"].includes(x.id));
 await page.goto(origin+"/#/demandas");
 await page.reload(); // Recarrega o bootstrap após retirar a demanda fictícia.

 const [extra]=await Promise.all([context.waitForEvent("page"),page.locator('a[data-route="comissoes"]').click({modifiers:["Control"]})]);
 await extra.waitForURL(/#\/comissoes/,{timeout:10000});assert.ok(extra.url().includes("#/comissoes"),"Comissão abre em outra guia");await extra.close();
 await page.goto(origin+"/#/inicio");
 await page.locator(".dashboard-grid .demand-activity-card").first().waitFor();
 assert.equal(await page.locator(".dashboard-grid .demand-activity-card").count(),1,"Somente tarefas para Visão geral");
 const columns=await page.locator(".dashboard-grid .demand-activity-card").first().evaluate(el=>getComputedStyle(el).gridTemplateColumns.trim().split(/\s+/).length);
 assert.ok(columns>=4,"Visão geral deve reproduzir o card horizontal de Demandas no desktop");
 await page.goto(origin+"/#/minhas-pendencias");
 await page.locator(".mine-task-item").first().waitFor();
 assert.equal(await page.locator(".mine-task-item").count(),2,"Pessoa vê demanda individual e a atribuída por comissão sem duplicidade");
 assert.equal(await page.locator(".mine-task-item").filter({hasText:"Atividade exclusiva da comissão"}).count(),1);
 const mineSize=await page.locator(".mine-task-item").first().evaluate(el=>({button:el.querySelector(".demand-finish-action").getBoundingClientRect().width,card:el.querySelector(".demand-activity-card").getBoundingClientRect().width}));
 const actions=await page.locator(".mine-task-item").first().evaluate(el=>{
   const parent=el.querySelector(".demand-card-actions"),details=parent.querySelector(".demand-activity-action"),finish=parent.querySelector(".demand-finish-action");
   const a=details.getBoundingClientRect(),b=finish.getBoundingClientRect(),p=parent.getBoundingClientRect();
   return {sameRow:Math.abs(a.top-b.top)<3,gap:b.left-a.right,container:p.width,buttons:a.width+b.width};
  });
  assert.equal(actions.sameRow,true,"Ver detalhes e Concluir na mesma linha");
  assert.ok(actions.gap>=10,"Botões devem ter separação visual");
  assert.ok(actions.container>=actions.buttons+10,"Botões não podem se sobrepor");
 assert.ok(mineSize.button<mineSize.card*.45,"Concluir deve ser um botão compacto, não largura total");
 await page.goto(origin+"/#/registrar/t2");
 await page.locator('.task-form-header-save').waitFor();
 await page.locator('input[name="overviewVisibility"][value="comissao"]').waitFor();
 assert.equal(await page.locator('input[name="overviewVisibility"][value="comissao"]').isChecked(),true,"Opção de comissão preservada na edição");
 user.role="petiano";
 await page.goto(origin+"/#/registrar/t1");
 await page.reload({waitUntil:"domcontentloaded"});
 // Seleção múltipla de arquivos locais para guardar na demanda.
 await page.locator("#task-file-input").waitFor({state:"attached",timeout:10000});
 await page.setViewportSize({width:360,height:844});
 const photoGeometry=await page.locator(".task-files-section").evaluate(section=>{
   const outer=section.getBoundingClientRect();
   const picker=section.querySelector(".task-file-picker").getBoundingClientRect();
   const help=section.querySelector(".task-file-help").getBoundingClientRect();
   return {section:outer.width,picker:picker.width,help:help.width,
    childOverflow:picker.right>outer.right+1||help.right>outer.right+1,
    pageOverflow:document.documentElement.scrollWidth>innerWidth+1};
 });
 assert.ok(!photoGeometry.childOverflow&&!photoGeometry.pageOverflow,
  "Seletor e instruções de fotos não podem ser cortados no celular");
 await page.setViewportSize({width:1420,height:900});
 assert.equal(await page.locator("#task-file-input").getAttribute("multiple"),"");
 assert.equal(await page.locator("#task-file-input").getAttribute("accept"),"image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp",
  "Seleção somente dos formatos originais que o servidor preserva");
 const png=await page.evaluate(()=>{
  const canvas=document.createElement("canvas");canvas.width=32;canvas.height=32;
  const ctx=canvas.getContext("2d");ctx.fillStyle="#6525bc";ctx.fillRect(0,0,32,32);
  return canvas.toDataURL("image/png").split(",")[1];
 });
 const photoBytes=Buffer.from(png,"base64");
 await page.locator("#task-file-input").setInputFiles([
  {name:"foto-1.png",mimeType:"image/png",buffer:photoBytes},
  {name:"foto-2.png",mimeType:"image/png",buffer:photoBytes}
 ]);
 await page.waitForFunction(()=>document.querySelectorAll("#task-file-selection .task-attachment-item").length===2);
 assert.equal(await page.locator("#task-file-selection .task-attachment-item").count(),2,
  "Duas fotos podem ser escolhidas para a mesma demanda");
 assert.ok((await page.locator("#task-file-selection").innerText()).includes("foto-1.png"),"Extensão original mantida");
 assert.ok((await page.locator("#task-file-selection").innerText()).includes("foto-2.png"),"Não converter imagem em JPEG");
 assert.equal(await page.locator("#task-file-selection img").count(),2,"Miniaturas locais das fotos");
 await page.locator('[data-do="task-photo-preview-local"]').first().click();
 await page.locator("#person-photo-modal img").waitFor();
 assert.equal(await page.locator("#person-photo-modal img").count(),1,"Foto abre prévia ampliada");
 await page.locator("#person-photo-modal [data-do='person-photo-close']:not(.person-photo-backdrop)").click();
 assert.equal(await page.locator("#person-photo-modal").count(),0,"Fechar prévia não remove a foto escolhida");
 await page.locator('[data-do="task-file-unselect"]').first().click();
 assert.equal(await page.locator("#task-file-selection .task-attachment-item").count(),1,
  "Retirar um arquivo mantém os demais");
 await page.locator('[data-do="task-file-unselect"]').first().click();
 assert.equal(await page.locator("#task-file-selection .task-attachment-item").count(),0);
 // A opção geral deve incluir explicitamente a lista Demandas, sem mudar as permissões.
 assert.ok((await page.locator('.task-visibility').innerText()).includes("Visão geral, Demandas e comissões"),
  "Rótulo informa a presença em Demandas");
 assert.ok((await page.locator('.task-visibility').innerText()).includes("Visível na Visão geral, em Demandas e nas comissões vinculadas."),
  "Ajuda informa os três destinos");
 // A Tutoria compartilha o acesso às fotos com PETianos(as) e Administração.
 user.role="tutor";
 await page.reload({waitUntil:"domcontentloaded"});
 await page.locator("#task-file-input").waitFor({state:"attached",timeout:10000});
 assert.equal(await page.locator(".task-file-picker-button").isVisible(),true,
  "Tutoria pode anexar fotos nas demandas, assim como PETianos(as)");
 assert.ok((await page.locator(".task-file-help").innerText()).includes("20 fotos"),
  "Tutoria recebe limite de 20 fotos em qualidade original");
 await page.locator('input[name="overviewVisibility"][value="comissao"]').check();
 assert.equal(await page.locator('#task-form button[type="submit"]').count(),0,"Nenhum Salvar demanda duplicado abaixo do formulário de edição");
 assert.equal(await page.locator('.page-actions button[form="task-form"].task-form-header-save').count(),1,"Salvar demanda permanece no cabeçalho");
 const formButtons=await page.locator('.page-actions').evaluate(el=>({
  save:!!el.querySelector(".task-form-header-save"),
  back:!!el.querySelector('[data-do="back"]')
 }));
 assert.ok(formButtons.save&&!formButtons.back,"Salvar no cabeçalho sem Voltar duplicado");
 await page.locator('.task-form-header-save').click();
 await page.waitForTimeout(200);
 assert.ok(calls.some(x=>x.method==="PUT"&&x.p==="/tasks/t1"&&x.body.overviewVisible===false),"Cadastro deve enviar escolha de exibição ao servidor");
 await page.goto(origin+"/#/inicio");
 assert.equal(await page.locator(".dashboard-grid .demand-activity-card").count(),0,"Atividades só nas comissões não devem aparecer na Visão geral");
 await page.goto(origin+"/#/demandas");
 assert.ok((await page.locator(".demand-activity-card").filter({hasText:"Poesia no PET"}).count())>=1,
  "A opção só comissões mantém a demanda visível em Demandas");
 task.overviewVisible=true;
 await page.goto(origin+"/#/inicio");
 await page.reload();
 await page.locator(".dashboard-grid .demand-activity-card").first().waitFor();
 await page.goto(origin+"/#/demandas");
 assert.ok((await page.locator(".demand-activity-card").filter({hasText:"Poesia no PET"}).count())>=1,
  "A opção Visão geral, Demandas e comissões inclui a demanda na listagem");
 await page.goto(origin+"/#/inicio");
 await page.locator(".dashboard-weekly-card>.section-head").waitFor({state:"visible",timeout:10000});
 // O título da página fica limpo; ajuda discreta aparece acima, junto ao contexto.
 const contextHeader=page.locator(".page-header .pet-context-kicker");
 assert.equal(await contextHeader.count(),1,"Ajuda posicionada na faixa superior do cabeçalho");
 assert.equal(await page.locator(".page-header .pet-context-title .pet-context-help").count(),0,
  "Ícone de ajuda não fica ao lado do título principal");
 const topHelp=contextHeader.locator(".pet-context-help--page");
 assert.equal(await topHelp.count(),1,"Ajuda superior discreta acessível");
 await page.setViewportSize({width:360,height:844});
 const helpSize=await topHelp.locator("summary").evaluate(el=>{
  const b=el.getBoundingClientRect();
  return {w:b.width,h:b.height,label:el.innerText};
 });
 assert.ok(helpSize.w<100&&helpSize.h<=34&&helpSize.label.includes("Ajuda"),
  "Atalho pequeno, com rótulo Ajuda, em vez de círculo grande: "+JSON.stringify(helpSize));
 await topHelp.locator("summary").click();
 assert.equal(await topHelp.evaluate(el=>el.open),true,"Ajuda superior abre ao toque");
 assert.ok((await topHelp.locator(".pet-context-popup-title").innerText()).length>0,
  "Card flutuante exibe título contextual");
 assert.equal(await topHelp.locator(".pet-context-popup").evaluate(el=>getComputedStyle(el).position),"fixed",
  "No celular o card aparece flutuante próximo do botão");
 await topHelp.locator(".pet-context-popup-close").click();
 assert.equal(await topHelp.evaluate(el=>el.open),false,"Botão fechar encerra a ajuda");

 // Pendências semanais: título inteiro em linha própria, subtítulo abaixo
 // e CTA na linha seguinte, sem rolagem lateral no Android.
 for(const width of [320,360,390,414]){
  await page.setViewportSize({width,height:844});
  const geometry=await page.locator(".dashboard-weekly-card>.section-head").evaluate(head=>{
   const title=head.querySelector("h2"),help=head.querySelector(".pet-context-help"),
    button=head.querySelector(".button"),tr=title.getBoundingClientRect(),
    sr=help.querySelector("summary").getBoundingClientRect(),br=button.getBoundingClientRect(),
    hr=head.getBoundingClientRect();
   return {direction:getComputedStyle(head).flexDirection,
    width:hr.width,titleWidth:tr.width,titleHeight:tr.height,
    titleLineHeight:parseFloat(getComputedStyle(title).lineHeight),
    titleBottom:tr.bottom,helpBottom:sr.bottom,helpClosed:!help.open,
    helpText:help.querySelector(".pet-context-popup").textContent.trim(),
    buttonTop:br.top,buttonWidth:br.width,buttonRight:br.right,
    headRight:hr.right,pageWidth:document.documentElement.scrollWidth,viewport:window.innerWidth};
  });
  assert.equal(geometry.direction,"column","Pendências semanais empilhadas em "+width);
  assert.ok(geometry.titleHeight<=geometry.titleLineHeight*1.3,
   "Título inteiro deve caber em uma linha em "+width+": "+JSON.stringify(geometry));
  assert.ok(geometry.helpClosed&&geometry.helpText.includes("As próximas seis atividades em aberto"),
   "Orientação deve iniciar recolhida no ícone ? em "+width+": "+JSON.stringify(geometry));
  assert.ok(geometry.buttonTop>=Math.max(geometry.titleBottom,geometry.helpBottom)+8,
   "Botão aparece abaixo do título e da ajuda em "+width+": "+JSON.stringify(geometry));
  assert.ok(geometry.buttonWidth>=geometry.width*.95,
   "Botão utiliza toda a largura do cartão em "+width+": "+JSON.stringify(geometry));
  assert.ok(geometry.buttonRight<=geometry.headRight+2&&geometry.pageWidth<=width+2,
   "Sem transbordamento horizontal em "+width+": "+JSON.stringify(geometry));
 }
 await page.setViewportSize({width:360,height:844});
 const weeklyHelp=page.locator(".dashboard-weekly-card .pet-context-help");
 await weeklyHelp.locator("summary").click();
 assert.equal(await weeklyHelp.evaluate(el=>el.open),true,"Tocar no ? abre orientação da seção");
 assert.ok((await weeklyHelp.locator(".pet-context-popup").innerText()).includes("As próximas seis atividades em aberto"),
  "Popover exibe o texto original completo");
 await page.keyboard.press("Escape");
 assert.equal(await weeklyHelp.evaluate(el=>el.open),false,"Esc fecha a orientação sem afetar a tela");
 await page.setViewportSize({width:1280,height:900});
 const desktopWeekly=await page.locator(".dashboard-weekly-card>.section-head").evaluate(head=>({
  direction:getComputedStyle(head).flexDirection,buttonWidth:head.querySelector(".button").getBoundingClientRect().width
 }));
 assert.equal(desktopWeekly.direction,"row","No computador mantém título e botão lado a lado");
 // Após a validação móvel, restaurar o desktop para que o menu lateral
 // esteja visível nos fluxos seguintes do teste completo.
await page.locator('a[data-route="reunioes"]').click();
 await page.locator(".meeting-card-link").waitFor({timeout:5000});
 await page.locator(".meeting-card-link").click();
 await page.locator('#meeting-form [data-rich-input="rawNotes"]').waitFor({timeout:5000});
 assert.match(await page.locator('#meeting-form [data-rich-input="rawNotes"]').innerText(),/Pauta[\s\S]*Responsável: \(\?\?\?\)/,
  "Atas antigas em texto simples continuam legíveis");
 assert.equal(await page.locator('#meeting-form [data-format="bold"]').count(),1,"Ata permite negrito");
 assert.equal(await page.locator('#meeting-form [data-format="italic"]').count(),0,"Ata sem botão itálico");
 assert.equal(await page.locator('#meeting-form [data-format="underline"]').count(),1,"Ata mantém sublinhado");
 assert.equal(await page.locator('#meeting-form [data-format="insertUnorderedList"]').count(),1,"Ata permite marcadores");
 assert.equal(await page.locator('#meeting-form [data-rich-color]').count(),1,"Ata permite cor da letra");
 assert.equal(await page.locator('#meeting-form [data-rich-highlight]').count(),1,"Ata permite marca-texto");
 assert.equal(await page.locator('#meeting-form input[name="title"]').getAttribute("type"),"text",
  "Título da ata permanece editável");
 assert.equal(await page.locator('#meeting-form input[name="title"]').getAttribute("required")!==null,true,
  "Título da ata é obrigatório");
 // Proteção contra perder edição de atas, incluindo texto formatado.
 await page.goto(origin+"/#/inicio");
 assert.equal(await page.locator("#notice-dialog").isHidden(),true,"Ata intacta sai sem confirmação");
 await page.goto(origin+"/#/reunioes/editar/m1");
 await page.locator("#meeting-form input[name=title]").fill("Ata editada sem salvar");
 await page.locator('#meeting-form [data-rich-input="rawNotes"]').evaluate(el=>{
  el.innerHTML+="<p><strong>Trecho ainda não salvo</strong></p>";
  el.dispatchEvent(new InputEvent("input",{bubbles:true,inputType:"insertText"}));
 });
 const closeWarning=await page.evaluate(()=>{
  const e=new Event("beforeunload",{cancelable:true});window.dispatchEvent(e);
  return e.defaultPrevented;
 });
 assert.equal(closeWarning,true,"Fechar aba deve proteger a ata editada");
 await page.goto(origin+"/#/inicio");
 await page.locator("#notice-dialog").waitFor({state:"visible",timeout:8000});
 assert.equal(new URL(page.url()).hash,"#/reunioes/editar/m1","Rota não muda até escolher sair");
 assert.ok((await page.locator("#notice-dialog").innerText()).includes("Sair sem salvar"));
 await page.locator('#notice-dialog button[data-do="notice-cancel"]').click();
 assert.equal(await page.locator('#meeting-form input[name="title"]').inputValue(),"Ata editada sem salvar","Continuar preserva título");
 assert.ok((await page.locator('#meeting-form [data-rich-input="rawNotes"]').innerHTML()).includes("Trecho ainda não salvo"),
  "Continuar preserva texto formatado");
 await page.goto(origin+"/#/inicio");
 await page.locator("#notice-dialog").waitFor({state:"visible",timeout:8000});
 await page.locator('#notice-dialog [data-do="notice-confirm"]').click();
 await page.waitForURL("**/#/inicio");
 assert.equal(meetings.find(m=>m.id==="m1").title,"Reunião de teste","Sair sem salvar não grava no banco");
 // Regressão: negrito e sublinhado continuam combináveis; salvar e reabrir preserva ambos.
 await page.goto(origin+"/#/reunioes/editar/m1");
 const richAta=page.locator('#meeting-form [data-rich-input="rawNotes"]');
 await richAta.fill("Texto combinado");
 await richAta.selectText();
 for(const format of ["bold","underline"]){
  await page.locator('#meeting-form [data-format="'+format+'"]').click();
  assert.equal(await page.locator('#meeting-form [data-format="'+format+'"]').getAttribute("aria-pressed"),"true",
   "Botão "+format+" apresenta seleção ativa");
 }
 assert.equal(await page.locator('#meeting-form [aria-pressed="true"][data-format]').count(),2,
  "B e U ficam ativos ao mesmo tempo, sem itálico");
 const allFormatted=await richAta.locator("strong u").first().evaluate(el=>{
  const style=getComputedStyle(el);
  return {weight:style.fontWeight,decoration:style.textDecorationLine,text:el.textContent};
 });
 assert.equal(allFormatted.text,"Texto combinado","Combinação mantém texto integral");
 assert.ok(Number(allFormatted.weight)>=600&&allFormatted.decoration.includes("underline"),
  "B e U visualmente aplicados à seleção");
 await page.locator('#meeting-form button[type="submit"]').click();
 await page.waitForURL("**/#/reunioes");
 assert.match(meetings.find(m=>m.id==="m1").rawNotes,/<strong><u>Texto combinado<\/u><\/strong>/i,
  "O banco recebe B e U aninhados e preservados");
 await page.goto(origin+"/#/reunioes/editar/m1");
 await page.locator('#meeting-form [data-rich-input="rawNotes"] strong u').waitFor();
 const reopened=page.locator('#meeting-form [data-rich-input="rawNotes"]');
 await reopened.selectText();
 await page.waitForTimeout(70);
 for(const format of ["bold","underline"])
  assert.equal(await page.locator('#meeting-form [data-format="'+format+'"]').getAttribute("aria-pressed"),"true",
   "Selecionar texto salvo recupera "+format);
 await page.locator('#meeting-form [data-format="underline"]').click();
 assert.equal(await page.locator('#meeting-form [data-format="underline"]').getAttribute("aria-pressed"),"false",
  "Desligar U remove somente o sublinhado");
 assert.equal(await page.locator('#meeting-form [data-format="bold"]').getAttribute("aria-pressed"),"true",
  "Desligar U preserva negrito");
 assert.equal(await reopened.locator("strong u").count(),0,"U removido");
 assert.equal(await reopened.locator("strong").count(),1,"B permanece");
 // Salvar a edição antes de seguir: a proteção contra perda de atas impede
 // corretamente a navegação direta enquanto o novo estilo não foi gravado.
 await page.locator('#meeting-form button[type="submit"]').click();
 await page.waitForURL("**/#/reunioes");
 assert.match(meetings.find(m=>m.id==="m1").rawNotes,/<strong>Texto combinado<\/strong>/i,
  "Após desligar U, salvar preserva B sem reintroduzir sublinhado");
 await page.goto(origin+"/#/atividade/t1");
 await page.locator("select[data-detail-status]").waitFor();
 assert.equal(await page.locator("select[data-detail-status]").inputValue(),"atrasada","Venceu há poucos minutos: status atrasada");
 assert.equal(await page.locator(".detail-status-atrasada").count(),1,"Status vermelho nos detalhes");
 assert.ok((await page.locator(".assignee-card").innerText()).includes("Vídeos"),"Comissão é reconhecida como responsável");
 assert.equal(await page.locator(".activity-detail-page").getByText("Anotações da comissão").count(),0,"Anotações apenas na edição");
 assert.equal(await page.locator(".activity-detail-page .page-actions [data-do=back]").count(),0);
 assert.equal(await page.locator(".activity-detail-page .page-actions .danger-outline").count(),1);
 const buttonLayout=await page.locator(".activity-detail-page .page-actions").evaluate(el=>{
   const edit=el.querySelector('a.button'),status=el.querySelector('.detail-status-control'),remove=el.querySelector('.danger-outline');
   return {editHeight:edit.getBoundingClientRect().height,removeHeight:remove.getBoundingClientRect().height,statusWidth:status.getBoundingClientRect().width};
 });
 assert.ok(buttonLayout.editHeight>=45&&buttonLayout.removeHeight>=45,"Botões devem ser legíveis");
 assert.ok(buttonLayout.statusWidth<290,"Seletor de status não pode ter espaçamento exagerado");
 
 assert.equal(await page.locator(".activity-detail-top .detail-left-column .assignee-card").count(),1);
 assert.equal(await page.locator(".assignee-columns>.assignee-people-panel").count(),1,"Pessoas em uma coluna");
 assert.equal(await page.locator(".assignee-columns>.assignee-commissions-panel").count(),1,"Comissões na outra coluna");
 const sideBySide=await page.locator(".assignee-columns").evaluate(el=>{
  const a=el.querySelector(".assignee-people-panel").getBoundingClientRect();
  const b=el.querySelector(".assignee-commissions-panel").getBoundingClientRect();
  return {sameRow:Math.abs(a.top-b.top)<4,gap:b.left-a.right};
 });
 assert.ok(sideBySide.sameRow&&sideBySide.gap>=10,"Colunas separadas lado a lado no PC");
 assert.equal(await page.locator(".stage-responsible strong").count(),1,"Nome do responsável destacado na etapa");
 const responsibilityFont=await page.locator(".stage-responsible").first().evaluate(el=>parseFloat(getComputedStyle(el).fontSize));
 assert.ok(responsibilityFont>=13,"Informação de responsável deve ser legível");

 assert.equal(await page.locator(".activity-detail-top .detail-history-column").count(),0,"Histórico não reserva mais uma coluna.");
 assert.equal(await page.locator(".detail-review-full").count(),1,"Texto para revisão fica abaixo das colunas");
 assert.equal(await page.locator(".assignee-group-heading").filter({hasText:"Comissões"}).count(),0,"Sem legenda roxa duplicada");
 assert.equal(await page.locator('select[data-filter="navigateDemands"]').count(),1,"Filtro de visualização na atividade");
 const order=await page.locator(".activity-detail-layout").evaluate(el=>{
   const assignees=el.querySelector(".assignee-card").getBoundingClientRect();
   const review=el.querySelector(".detail-review-full").getBoundingClientRect();
   return {assigneesBottom:assignees.bottom,reviewTop:review.top,columns:el.querySelector(".activity-detail-top").getBoundingClientRect().width,reviewWidth:review.width};
 });
 assert.ok(order.reviewTop>order.assigneesBottom,"Revisão desce para baixo de Responsáveis");
 assert.ok(Math.abs(order.columns-order.reviewWidth)<5,"Texto para revisão ocupa a largura completa");
 
 assert.ok(await page.locator(".revision-symbol svg").count()>0);
 assert.equal(await page.locator("#connection-label").count(),0);
 assert.equal(await page.locator('select[data-detail-status] option[value="concluir"]').textContent(),"Concluído");
 assert.equal(await page.locator("#history-drawer").isHidden(),true,"Histórico não ocupa a página.");
 const historyTrigger=page.locator('[data-do="history-open"]');
 assert.equal((await historyTrigger.innerText()).trim(),"","A aba do histórico mostra somente uma seta, sem textos ou números.");
 assert.equal(await historyTrigger.locator("svg").count(),1,"O histórico abre por um ícone de seta.");
 await historyTrigger.click();
 assert.equal(await page.locator("#history-drawer").isVisible(),true,"Histórico aparece em gaveta lateral.");
 assert.equal(await page.locator(".history-drawer .revision-symbol").count(),2,"Registros aparecem com ícones");
 await page.keyboard.press("Escape");
 assert.equal(await page.locator("#history-drawer").isHidden(),true,"Escape fecha a gaveta.");
 await page.locator('[data-do="history-open"]').click();
 await page.locator(".history-drawer-close").click();
 assert.equal(await page.locator("#history-drawer").isHidden(),true,"Botão fecha a gaveta.");
 await page.locator("select[data-detail-status]").selectOption("concluir");
 assert.equal(await page.locator('#finish-dialog input[data-kind="commission"]').count(),1);
 await page.locator('[data-do="finish-close"]').last().click();
 await page.goto(origin+"/#/atividade/t2");
 await page.locator(".assignee-card").waitFor();
 assert.ok((await page.locator(".assignee-card").innerText()).includes("Vídeos"),"Demanda apenas de comissão exibe a equipe");
 assert.equal(await page.locator(".assignee-card").getByText("Não definido").count(),0,"Não mostrar responsável indefinido quando há comissão");
 assert.equal(await page.locator(".assignee-people-panel").count(),0,"Não inventar pessoa quando há apenas comissão");
 assert.equal(await page.locator(".assignee-columns-single").count(),1,"Comissão única ocupa o quadro sem coluna vazia");

 assert.equal(await page.locator(".detail-left-column .assignee-group-heading").filter({hasText:"Comissões"}).count(),0,"Comissão aparece diretamente, sem subtítulo roxo");
 assert.ok((await page.locator(".assignee-team").innerText()).includes("Usuário de teste"),"Integrante da comissão identificado");
 
 assert.equal(await page.locator("select[data-detail-status]").inputValue(),"pendente","Prazo futuro permanece pendente");
 await page.goto(origin+"/#/registrar");
 await page.locator('#task-form button[type="submit"]').waitFor();
 assert.equal(await page.locator('.task-form-header-save').count(),0,"Cadastro mantém o botão Salvar no rodapé");
 await page.goto(origin+"/#/registrar/t1");
 await page.locator('[data-rich-input="captionText"]').waitFor();
 assert.ok((await page.locator('[data-rich-input="captionText"]').innerText()).includes("#PET"),"Legenda preservada");
 const editor=page.locator('[data-rich-input="captionText"]');
 await editor.fill("Revisão 📚 com cores");
 await editor.selectText();
 const toolbar=page.locator('[data-rich="captionText"]');
 assert.equal(await toolbar.locator('[data-format="italic"]').count(),0,"Itálico ausente da legenda");
 assert.equal(await toolbar.locator('[data-format="underline"]').count(),1,"Sublinhado presente na legenda");
 assert.equal(await toolbar.locator('[data-rich-highlight]').count(),1,"Marca-texto disponível na legenda");
 await toolbar.locator('[data-format="bold"]').click();
 await toolbar.locator('[data-rich-color]').fill("#dd3344");
 const styledHtml=await editor.innerHTML();
 assert.match(styledHtml,/<strong\b/i,"Negrito preservado");
 assert.match(styledHtml,/style="color:\s*(?:rgb\(221,\s*51,\s*68\)|#dd3344)/i,"Cor aplicada à letra");
 assert.doesNotMatch(styledHtml,/background(?:-color)?\s*:/i,"Cor não altera o fundo");
 const measured=await editor.locator("strong span").evaluate(element=>({
  weight:getComputedStyle(element).fontWeight,color:getComputedStyle(element).color,
  background:getComputedStyle(element.closest("[contenteditable]")).backgroundColor
 }));
 assert.ok(Number(measured.weight)>=600,"Negrito visível");
 assert.equal(measured.color,"rgb(221, 51, 68)","Cor de fonte correta");
 assert.equal(measured.background,"rgb(255, 255, 255)","Fundo branco preservado");
 await editor.selectText();
 await toolbar.locator('[data-rich-highlight]').fill("#ffe066");
 const highlightHtml=await editor.innerHTML();
 assert.match(highlightHtml,/background-color:\s*(?:rgb\(255, 224, 102\)|#ffe066)/i,
  "Marca-texto destaca apenas as palavras selecionadas");
 const highlightVisual=await editor.locator('[style*="background-color"]').first().evaluate(e=>({
  mark:getComputedStyle(e).backgroundColor,
  editor:getComputedStyle(e.closest("[contenteditable]")).backgroundColor
 }));
 assert.equal(highlightVisual.mark,"rgb(255, 224, 102)","Cor real do marca-texto");
 assert.equal(highlightVisual.editor,"rgb(255, 255, 255)","Fundo do editor continua branco");
 await editor.fill("");
 await editor.click();
 const boldControl=toolbar.locator('[data-format="bold"]');
 if(await boldControl.getAttribute("aria-pressed")==="true")await boldControl.click();
 await boldControl.click();
 assert.equal(await boldControl.getAttribute("aria-pressed"),"true","Negrito fica ativado até desmarcar");
 await page.keyboard.type("Escrevendo em negrito");
 const firstRun=editor.locator("span[data-rich-typed]").first();
 await firstRun.waitFor({timeout:5000});
 assert.ok(Number(await firstRun.evaluate(el=>getComputedStyle(el).fontWeight))>=600,
  "Digitação com B ativado mantém negrito");
 await boldControl.click();
 assert.equal(await boldControl.getAttribute("aria-pressed"),"false","Clique seguinte desliga B");
 await page.keyboard.type(" normal");
 assert.equal(await editor.locator("span[data-rich-typed]").last().evaluate(el=>getComputedStyle(el).fontWeight),"400",
  "Texto digitado após desligar B não fica em negrito");
 // Todos os editores deixam de oferecer itálico; B, U e marca-texto permanecem.
 assert.equal(await toolbar.locator('[data-format="italic"]').count(),0,"Sem itálico na barra de formatação");
 assert.equal(await toolbar.locator('[data-format="bold"]').count(),1,"Negrito mantido");
 assert.equal(await toolbar.locator('[data-format="underline"]').count(),1,"Sublinhado mantido");
 assert.equal(await page.locator('[data-rich="captionText"] .rich-toolbar-group').count(),3,"Formatação agrupada em estilo, listas e alinhamento");
 assert.ok(await page.locator('[data-rich="captionText"] button[aria-label="Lista numerada"]').count(),"Lista possui nome legível");
 await editor.fill("Primeira linha\nSegunda linha");
 await editor.selectText();
 await page.locator('[data-rich="captionText"] button[data-format="insertOrderedList"]').click();
 assert.match(await editor.innerHTML(),/<ol\b/i,"Lista numerada deve usar marcador semântico real");

 await page.locator('a[data-route="demandas"]').click();
 await page.locator("#notice-dialog").waitFor({state:"visible",timeout:10000});
 assert.equal(await page.locator('#notice-dialog button[data-do="notice-confirm"]').innerText(),"Sair sem salvar");
 await page.locator('#notice-dialog button[data-do="notice-confirm"]').click();
 await page.setViewportSize({width:390,height:844});
 await page.goto(origin+"/#/atividade/t1");
 await page.locator(".assignee-columns").waitFor();
 const mobileColumns=await page.locator(".assignee-columns").evaluate(el=>{
  const a=el.querySelector(".assignee-people-panel").getBoundingClientRect(),
    b=el.querySelector(".assignee-commissions-panel").getBoundingClientRect();
  return {stacked:b.top>=a.bottom-2,columns:getComputedStyle(el).gridTemplateColumns.trim().split(/\s+/).length};
 });
 assert.equal(mobileColumns.stacked,true,"Pessoas e Comissões ficam empilhadas no celular");
 assert.equal(mobileColumns.columns,1,"Sem colunas apertadas no celular");
 await page.goto(origin+"/#/inicio");
 await page.locator(".dashboard-grid .demand-activity-card").first().waitFor();
 await page.goto(origin+"/#/minhas-pendencias");
 const mobileSize=await page.locator(".mine-task-item").first().evaluate(el=>({button:el.querySelector(".demand-finish-action").getBoundingClientRect().width,card:el.querySelector(".demand-activity-card").getBoundingClientRect().width}));
 const mobileActions=await page.locator(".mine-task-item").first().evaluate(el=>{
   const group=el.querySelector(".demand-card-actions"),a=group.querySelector(".demand-activity-action").getBoundingClientRect(),b=group.querySelector(".demand-finish-action").getBoundingClientRect();
   return {sameRow:Math.abs(a.top-b.top)<3,gap:b.left-a.right};
  });
  assert.equal(mobileActions.sameRow,true,"Ações na mesma linha no celular");
  assert.ok(mobileActions.gap>=8,"Separação visual no celular");
 assert.ok(mobileSize.button<mobileSize.card*.7,"Concluir deve continuar compacto no celular");
 await wait(200);
 const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth+4);
 assert.equal(overflow,false,"Sem rolagem horizontal excessiva no celular");
 // Seletores também devem funcionar no celular sem quebrar o card.
 committees.push({id:"cards",name:"Cards",memberIds:[]},{id:"imaginacao",name:"ImaginAÇÃO",memberIds:[]});
 tasks.push({...task,id:"t-mobile-selectors",title:"Seletor no celular",assigneeIds:["u1","admin"],
  commissionIds:["videos","cards","imaginacao"],archivedAt:null,userDone:{},commissionDone:{}});
 await page.goto(origin+"/#/demandas");
 await page.reload(); // Atualizar bootstrap com cenário fictício.
 const mobileCard=page.locator(".demand-activity-card").filter({hasText:"Seletor no celular"});
 await mobileCard.waitFor();
 assert.equal(await mobileCard.locator(".demand-card-picker").count(),2);
 await mobileCard.locator(".demand-card-committee>summary").click();
 assert.equal(await mobileCard.locator(".demand-card-committee").evaluate(el=>el.open),true);
 const menuRect=await mobileCard.locator(".demand-card-committee .demand-card-picker-popover").boundingBox();
 assert.ok(menuRect?.width>=200,"Lista de comissões legível no celular");
 assert.ok(menuRect.x>=-2&&menuRect.x+menuRect.width<=392,"Lista de comissões dentro da tela");
 await page.keyboard.press("Escape");
 assert.equal(await mobileCard.locator(".demand-card-committee").evaluate(el=>el.open),false,"Esc fecha a lista");
 tasks=tasks.filter(x=>x.id!=="t-mobile-selectors");committees.splice(1);
 await page.goto(origin+"/#/inicio");
 await page.reload();
 await page.locator(".dashboard-grid .demand-card-cover-link").first().click();
 await page.waitForURL(/#\/atividade\/t1/,{timeout:6000});
 assert.ok(await page.locator('a[data-route="inicio"]').evaluate(el=>el.classList.contains("active")),"Visão geral continua destacada após entrar no card");
 assert.ok(page.url().includes("#/atividade/t1"),"Card inteiro deve abrir os detalhes");
 await page.goto(origin+"/#/minhas-pendencias");
 const mixed=page.locator(".mine-task-item").filter({hasText:"Poesia no PET"});
 await mixed.locator('button[data-do="finish-mine"]').click();
 assert.equal(await page.locator('#finish-dialog input[name="joint-target"]').count(),2,"Participações individual e comissão não são confundidas");
 await page.locator('[data-do="finish-close"]').last().click();
 const only=page.locator(".mine-task-item").filter({hasText:"Atividade exclusiva da comissão"});
 await only.locator('button[data-do="finish-mine"]').click();
 await page.locator('#notice-dialog [data-do="notice-confirm"]').click();
 await page.waitForTimeout(250);
 assert.ok(calls.some(x=>x.p==="/tasks/t2/finish"&&x.body.commissionId==="videos"),"Concluir a pendência da comissão usa sua participação vinculada");
 await page.goto(origin+"/#/minhas-pendencias");
 assert.equal(await page.locator(".mine-task-item").count(),1,"Concluída pela comissão desaparece das pendências do integrante");
 await page.goto(origin+"/#/reunioes");
 await page.locator('select[data-filter="meetings"]').waitFor();
 assert.equal(await page.locator('select[data-filter="meetings"] option').count(),2,"Atas mostram Todas/Recentes no seletor");
 await page.goto(origin+"/#/ajuda");
 await page.locator(".help-page").waitFor({state:"visible",timeout:10000});
 assert.equal(await page.locator("#commission-help-title").count(),1,"Ajuda de Comissões integra a Ajuda geral");
 const menuOrder=await page.locator("#primary-nav .nav-link").evaluateAll(nodes=>nodes.map(el=>el.dataset.route));
 assert.equal(menuOrder.indexOf("ajuda"),menuOrder.indexOf("comissoes")+1,"Ajuda abaixo de Comissões");
 await page.goto(origin+"/#/comissoes");
 assert.equal(await page.locator(".commission-help-item").count(),0,"Sem Ajuda duplicada em Comissões");
 // No celular, o nome da comissão precisa ocupar a largura inteira, sem
 // ser esmagado pela ilustração; métricas e botão aparecem abaixo.
 for(const width of [320,360,390,414]){
  await page.setViewportSize({width,height:844});
  const card=page.locator(".commission-tile-link-v2").first();
  await card.waitFor();
  const m=await card.evaluate(link=>{
   const title=link.querySelector("h3"),art=link.querySelector(".commission-v2-art"),
    members=link.querySelector(".commission-v2-members"),
    button=link.querySelector(".commission-v2-view");
   const original=title.textContent;
   title.textContent="Comemorações e Impressora 3D";
   const x=link.getBoundingClientRect(),t=title.getBoundingClientRect(),
    a=art.getBoundingClientRect(),s=members.getBoundingClientRect(),
    b=button?.getBoundingClientRect();
   const computed=getComputedStyle(title),layout=getComputedStyle(link);
   title.textContent=original;
   return {width:x.width,titleWidth:t.width,titleRight:t.right,left:x.left,
    titleBottom:t.bottom,artTop:a.top,artRight:a.right,artLeft:a.left,memberRight:s.right,
    buttonTop:b?.top,buttonRight:b?.right,buttonBottom:b?.bottom,artBottom:a.bottom,display:layout.display,
    wordBreak:computed.wordBreak,overflowWrap:computed.overflowWrap,
    pageScroll:document.documentElement.scrollWidth,viewWidth:window.innerWidth};
  });
  assert.equal(m.display,"grid","Cartões de comissões usam composição adaptada em "+width);
  assert.equal(m.wordBreak,"normal","Não separar letras dentro de palavras em "+width);
  assert.ok(m.titleWidth>=m.width-80,"Título usa a largura do cartão em "+width+": "+JSON.stringify(m));
  assert.ok(m.titleBottom<=m.artTop+2,"Imagem fica abaixo do título em "+width+": "+JSON.stringify(m));
  assert.ok(m.buttonRight<=m.artLeft+2 || m.buttonTop>=m.artBottom-2,"Botão não cobre a ilustração em "+width+": "+JSON.stringify(m));
  assert.ok([m.titleRight,m.artRight,m.memberRight,m.buttonRight].every(right=>right<=m.left+m.width+2),
   "Textos, imagem e botão permanecem dentro do cartão em "+width+": "+JSON.stringify(m));
  assert.ok(m.pageScroll<=m.viewWidth+2,
   "Página não tem rolagem horizontal visível em "+width+": "+JSON.stringify(m));
 }
 // Preservar viewport móvel para os testes seguintes de menu e autenticação.
 await page.setViewportSize({width:390,height:844});
 await page.goto(origin+"/#/comissoes/videos");
 await page.locator('select[data-filter="commissionStatus"]').waitFor();
 assert.equal(await page.locator('select[data-filter="commissionStatus"] option').count(),3);
 // Com sessão de Tutoria e PETiano(a), o lote de Concluídas aparece sem Admin.
 tasks.push({...task,id:"t-done-roles",title:"Concluída para validar perfis",
  archivedAt:new Date().toISOString(),status:"concluida"});
 await page.goto(origin+"/#/demandas");
 await page.reload({waitUntil:"domcontentloaded"});
 await page.locator('select[data-filter="status"]').selectOption("concluida");
 await page.locator('[data-do="archive-selection-open"]').waitFor({state:"visible",timeout:10000});
 assert.equal(user.role,"tutor","A Tutoria tem botão Excluir demandas");
 await page.locator('[data-do="archive-selection-open"]').click();
 assert.equal(await page.locator('[data-archive-select]').count()>=1,true,"Tutoria pode marcar concluídas");
 await page.locator('[data-do="archive-selection-cancel"]').click();
 user.role="petiano";
 await page.reload({waitUntil:"domcontentloaded"});
 await page.locator('select[data-filter="status"]').selectOption("concluida");
 await page.locator('[data-do="archive-selection-open"]').waitFor({state:"visible",timeout:10000});
 await page.locator('[data-do="archive-selection-open"]').click();
 assert.equal(await page.locator('[data-archive-select]').count()>=1,true,"PETiano(a) pode marcar concluídas");
 await page.locator('[data-do="archive-selection-cancel"]').click();
 user.role="usuario";
 await page.reload({waitUntil:"domcontentloaded"});
 await page.locator('select[data-filter="status"]').selectOption("concluida");
 assert.equal(await page.locator('[data-do="archive-selection-open"]').count(),0,"Somente leitura não pode excluir");
 user.role="tutor";
 tasks=tasks.filter(t=>t.id!=="t-done-roles");
 // O teste de perfil Usuário altera o mock sem reemitir um login;
 // autenticar a Tutoria novamente para atualizar papel e sessão no front.
 await loginAs(user);
 await page.goto(origin+"/#/minhas-pendencias");
 await page.locator('select[data-filter="mineStatus"]').waitFor();
 assert.equal(await page.locator('select[data-filter="mineStatus"] option').count(),3);
 // Uma conta recém-promovida ainda tem sessão comum: botão aparece
 // mas exige digitação da senha antes de liberar dados administrativos.
 user.role="admin";user.adminSession=false;
 await loginAs(user);
 await page.locator("#admin-link").waitFor({state:"visible",timeout:10000});
 assert.ok((await page.locator("#admin-link").innerText()).includes("Ativar Administração"),
  "Cargo novo apresenta caminho visível para ativação");
 await page.locator("#open-menu").click();
 await page.locator("#admin-link").click();
 await page.locator("#admin-activation-form").waitFor({state:"visible",timeout:10000});
 assert.equal(await page.locator('#admin-activation-form input[type="password"]').count(),1,
  "Sessão anterior exige senha antes de ativar Administração");
 assert.equal(await page.locator(".admin-layout").count(),0,"Sessão antiga não acessa painel");
 user.role="tutor";
 // Administração: autenticar pelo mesmo formulário de qualquer integrante.
 await loginAs(admin);
 assert.equal(await page.evaluate(()=>localStorage.getItem("pet-gestao:session-token")),"admin-token","Admin usa o mesmo token do login comum");
 await page.locator("#admin-link").waitFor({state:"visible",timeout:10000});
 assert.equal(await page.locator("#admin-link").isVisible(),true,"Somente a Administração visualiza Painel Admin");
 // Regressão: formulário de anexos e detalhes não desaparecem para a Administração.
 await page.goto(origin+"/#/registrar/t1");
 await page.locator("#task-file-input").waitFor({state:"attached",timeout:10000});
 assert.equal(await page.locator(".task-file-picker-button").isVisible(),true,
  "Admin vê o botão de anexar fotos ao editar demanda");
 assert.ok((await page.locator(".task-file-help").innerText()).includes("20 fotos"),
  "Admin vê o limite de 20 fotos, sem compressão");
 await page.goto(origin+"/#/atividade/t1");
 await page.locator(".task-detail-files").waitFor({state:"visible",timeout:10000});
 // Recarregar confirma que a sessão persistida mantém a conta Admin conectada.
 await page.reload({waitUntil:"domcontentloaded"});
 await page.locator("#admin-link").waitFor({state:"visible",timeout:10000});
 // A seção Cloudflare saiu do Painel e deve aparecer apenas na aba Armazenamento.
 await page.goto(origin+"/#/admin/painel");
 await page.locator(".admin-metrics").waitFor({state:"visible",timeout:10000});
 assert.equal(await page.locator("#admin-cloud-storage").isVisible(),false,
  "Painel principal deve ocultar os indicadores da aba Armazenamento");
 assert.equal(await page.locator('.admin-sidebar a[href="#/admin/armazenamento"]').count(),1,
  "Armazenamento possui entrada própria no menu administrativo");
 await page.locator('.admin-shortcuts a[href="#/admin/armazenamento"]').waitFor({state:"visible",timeout:10000});
 await page.locator('.admin-shortcuts a[href="#/admin/armazenamento"]').click();
 await page.waitForURL("**/#/admin/armazenamento");
 await page.locator(".admin-page h1").getByText("Armazenamento").waitFor({state:"visible",timeout:10000});
 await page.locator("#admin-cloud-storage .admin-cloud-numbers").waitFor({state:"visible",timeout:10000});
 assert.ok((await page.locator("#admin-cloud-storage").innerText()).includes("24,8 MB"),
  "Admin apresenta o tamanho real retornado pelo D1, não uma estimativa");
 assert.ok((await page.locator("#admin-cloud-storage").innerText()).includes("6 foto(s)"),
  "Admin mostra a quantidade de fotos em armazenamento");
 assert.equal(await page.locator("#admin-cloud-storage .admin-cloud-meter").count(),2,
  "Referências Free e Paid são comparativas e não presumem o plano ativo");
 const beforeRefresh=cloudStorageReads;
 await page.locator('[data-do="admin-storage-refresh"]').click();
 for(let retry=0;retry<30&&cloudStorageReads<=beforeRefresh;retry++)
  await page.waitForTimeout(50);
 assert.ok(cloudStorageReads>beforeRefresh,"Botão Atualizar realmente consulta novamente o Cloudflare");
 await page.locator("#admin-cloud-storage .admin-cloud-numbers").waitFor();
 await page.setViewportSize({width:390,height:844});
 assert.equal(await page.locator("#admin-cloud-storage").isVisible(),true,
  "Armazenamento aparece no celular na aba própria");
 await page.locator(".admin-open-menu").click();
 await page.locator('.admin-sidebar a[href="#/admin/armazenamento"]').waitFor({state:"visible",timeout:4000});
 await page.locator('.admin-sidebar a[href="#/admin/armazenamento"]').click();
 await page.waitForURL("**/#/admin/armazenamento");
 await page.locator(".admin-sidebar.open").waitFor({state:"hidden",timeout:5000});
 assert.equal(await page.locator("#admin-cloud-storage").isVisible(),true,
  "Armazenamento continua visível após escolher sua aba no menu mobile");
 const cloudStorageGeometry=await page.locator("#admin-cloud-storage").evaluate(node=>{
  const box=node.getBoundingClientRect();
  return {boxRight:box.right,screen:innerWidth,pageWidth:document.documentElement.scrollWidth};
 });
 assert.ok(cloudStorageGeometry.pageWidth<=cloudStorageGeometry.screen+1&&cloudStorageGeometry.boxRight<=cloudStorageGeometry.screen+1,
  "Painel de armazenamento não pode criar rolagem horizontal no celular");
 await page.setViewportSize({width:1420,height:900});
 await page.locator('[data-do="admin-signout"]').evaluate(el=>el.click());
 await page.locator("#connecting-popup.returning-to-gestao").waitFor({state:"visible",timeout:2500});
 assert.ok((await page.locator(".connecting-message").innerText()).includes("Voltando ao PET Gestão"));
 await page.waitForURL("**/#/inicio");
 await page.locator("#connecting-popup").waitFor({state:"hidden",timeout:10000});
 await page.locator("#admin-link").waitFor({state:"visible",timeout:10000});
 // Administração: mudanças de vagas e de ordem somente após Salvar todas.
 committees.push({id:"cards",name:"Cards",memberIds:[],memberCount:0,maxMembers:0,backgroundColor:"#f7f3ff"});
 await page.goto(origin+"/#/admin/comissoes");
 await page.locator('.admin-commission-item').first().waitFor();
 // O menu lateral do Admin deve fechar ao escolher uma seção no celular.
 await page.setViewportSize({width:390,height:844});
 await page.locator('[data-do="admin-menu"]').click();
 await page.locator(".admin-sidebar.open").waitFor({state:"visible",timeout:4000});
 await page.locator('.admin-sidebar a[href="#/admin/usuarios"]').click();
 await page.waitForURL("**/#/admin/usuarios");
 const guideStyles=await page.locator(".admin-notify-guide").evaluate(notice=>{
  const first=document.querySelector(".admin-role-guide:not(.admin-notify-guide)");
  const css=element=>{
   const s=getComputedStyle(element);
   return {background:s.backgroundColor,border:s.border,borderRadius:s.borderRadius,
    padding:s.padding,margin:s.margin,color:s.color,fontSize:s.fontSize,lineHeight:s.lineHeight};
  };
  return {first:first?css(first):null,second:css(notice),shared:notice.classList.contains("admin-role-guide")};
 });
 assert.equal(guideStyles.shared,true,"Notificações usam mesma classe do aviso sobre Administração");
 assert.deepEqual(guideStyles.second,guideStyles.first,"Dois avisos idênticos em fundo lilás, borda, cantos, padding e texto no celular");
 await page.locator("#admin-user-search").waitFor({state:"visible",timeout:5000});
 assert.equal(await page.locator(".admin-page h1").innerText(),"Usuários","Título Usuários aparece apenas no cabeçalho");
 assert.equal(await page.locator(".admin-users-panel .admin-users-title").count(),0,"Não repetir título Usuários dentro do painel");
 assert.equal(await page.locator("#admin-users .admin-user-list-top #admin-user-count").count(),0,"O contador fica fora do bloco de busca");
 assert.equal(await page.locator("#admin-users .admin-user-results-heading #admin-user-count").count(),1,"O contador fica ao lado do título da lista");
 assert.equal(await page.locator("#admin-users .admin-user-results-heading .admin-user-result-count").count(),0,"O total não recebe mais a classe do selo roxo");
 assert.equal(await page.locator("#admin-users .admin-user-results-heading .admin-user-total-plain").count(),1,"O total é texto simples");
 const plainCountStyle=await page.locator("#admin-user-count").evaluate(el=>{
   const s=getComputedStyle(el), rect=el.getBoundingClientRect(), title=el.previousElementSibling?.getBoundingClientRect();
   return {background:s.backgroundColor,border:s.borderTopWidth,radius:s.borderTopLeftRadius,
    vertical:rect.top >= (title?.bottom||0),leftDelta:Math.abs(rect.left-(title?.left||0))};
 });
 assert.equal(plainCountStyle.background,"rgba(0, 0, 0, 0)","Contador não pode ter recorte roxo");
 assert.equal(plainCountStyle.border,"0px","Contador não pode ter borda");
 assert.equal(plainCountStyle.radius,"0px","Contador não pode ter formato de selo");
 assert.ok(plainCountStyle.vertical&&plainCountStyle.leftDelta<3,"Total abaixo do título e alinhado à esquerda");
 assert.equal(await page.locator("#admin-users .admin-user-results-heading h2").innerText(),"Integrantes cadastrados","Lista identificada separadamente");
 assert.equal(await page.locator("#admin-users .admin-user-card").count(),2,"Lista exibe cartões de usuários reais");
 for(const width of [320,360,390,414]){
  await page.setViewportSize({width,height:844});
  const geometry=await page.locator("#admin-users .admin-user-card").first().evaluate(card=>{
   const cardBox=card.getBoundingClientRect(),name=card.querySelector(".admin-user-name").getBoundingClientRect(),
    actions=[...card.querySelectorAll(".admin-user-actions .button")].map(b=>b.getBoundingClientRect()),
    identity=card.querySelector(".admin-user-identity").getBoundingClientRect(),
    role=card.querySelector(".admin-user-role").getBoundingClientRect();
   return {width:cardBox.width,nameRight:name.right,cardRight:cardBox.right,
    gapBeforeRole:role.top-identity.bottom,cardHeight:cardBox.height,
    actionOverflow:actions.some(r=>r.right>cardBox.right+2),
    scroll:document.documentElement.scrollWidth,viewport:window.innerWidth};
  });
  assert.ok(!geometry.actionOverflow&&geometry.nameRight<=geometry.cardRight+2&&geometry.scroll<=width+2,
   "Cartões de usuários sem textos ou botões cortados em "+width+": "+JSON.stringify(geometry));
  assert.ok(geometry.gapBeforeRole>=0&&geometry.gapBeforeRole<=32,
   "Nome e Cargo precisam ficar próximos, sem vazio exagerado em "+width+": "+JSON.stringify(geometry));
 }
 await page.locator("#admin-user-search").fill("admin@local");
 assert.equal(await page.locator("#admin-users .admin-user-card:visible").count(),1,"Filtro busca por e-mail");
 await page.locator("#admin-user-search").fill("sem correspondência");
 assert.equal(await page.locator("#admin-users .admin-user-card:visible").count(),0,"Busca vazia não mostra cartões");
 assert.equal(await page.locator("#admin-user-search-empty").isVisible(),true,"Mensagem quando nenhum usuário é encontrado");
 await page.locator("#admin-user-search").fill("");
 assert.equal(await page.locator("#admin-users .admin-user-card:visible").count(),2,"Limpar busca restaura usuários");
 assert.equal(await page.locator('#admin-users [data-role="u1"]').inputValue(),"tutor","Cargo real preservado");
 assert.equal(await page.locator('#admin-users [data-notify]').count(),0,
  "Admin não exibe bloqueio paralelo de notificações: apenas preferências do destinatário");


 assert.equal(await page.locator(".admin-sidebar.open").count(),0,"Menu Admin fecha ao navegar para Usuários");
 assert.equal(await page.locator('.admin-sidebar a[href="#/admin/demandas"]').count(),0,"Sem Demandas duplicadas no Admin");
 assert.equal(await page.locator('.admin-sidebar a[href="#/admin/reunioes"]').count(),0,"Sem Atas duplicadas no Admin");
 await page.goto(origin+"/#/admin/comissoes");
 await page.locator('.admin-commission-item').first().waitFor();
 // A explicação e o botão grande não podem dividir a mesma linha no mobile.
 for(const width of [320,360,390,414]){
  await page.setViewportSize({width,height:844});
  const m=await page.locator(".admin-commissions").evaluate(panel=>{
   const head=panel.querySelector(".admin-section-heading"),
    help=head.querySelector(".pet-context-help"),summary=help.querySelector("summary"),
    save=head.querySelector(".admin-save-all-button"),
    row=panel.querySelector(".admin-commission-item"),
    name=row.querySelector(".admin-commission-title strong"),
    vacancy=row.querySelector(".admin-vacancy-field input"),
    arrows=row.querySelector(".admin-order-controls"),
    controls=row.querySelector(".admin-commission-controls");
   const h=summary.getBoundingClientRect(),b=save.getBoundingClientRect(),
    p=panel.getBoundingClientRect(),n=name.getBoundingClientRect(),
    v=vacancy.getBoundingClientRect(),o=arrows.getBoundingClientRect(),
    ctrl=controls.getBoundingClientRect();
   return {direction:getComputedStyle(head).flexDirection,
    helpClosed:!help.open,helpText:help.querySelector(".pet-context-popup").textContent.trim(),
    helpBottom:h.bottom,buttonWidth:b.width,buttonTop:b.top,
    panelWidth:p.width,nameWordBreak:getComputedStyle(name).wordBreak,
    itemOverflow:row.scrollWidth-row.clientWidth,buttonRight:b.right,panelRight:p.right,
    nameWidth:n.width,vacancyWidth:v.width,vacancyLeft:v.left,vacancyRight:v.right,
    arrowsLeft:o.left,arrowsRight:o.right,arrowsBottom:o.bottom,
    vacancyBottom:v.bottom,controlRight:ctrl.right,controlLeft:ctrl.left};
  });
  assert.equal(m.direction,"column","Cabeçalho Admin usa pilha vertical em "+width);
  assert.ok(m.helpClosed&&m.helpText.includes("Defina as vagas"),
   "Explicação do painel Admin permanece acessível pelo ? em "+width+": "+JSON.stringify(m));
  assert.ok(m.buttonTop>=m.helpBottom+4,"Botão fica abaixo do título e do ícone ? em "+width+": "+JSON.stringify(m));
  assert.ok(m.buttonWidth>=m.panelWidth*.80,"Botão abaixo usa largura da seção em "+width);
  assert.equal(m.nameWordBreak,"normal","Nome da comissão não é cortado por letras em "+width);
  assert.equal(await page.locator(".admin-commission-summary-link").count(),0,
   "Resumo foi movido à aba Relatórios.");
  assert.ok(m.itemOverflow<=2,"Controles administrativos não estouram em "+width+": "+JSON.stringify(m));
  assert.ok(m.vacancyWidth>=51&&m.vacancyWidth<=53,
   "Campo Vagas compacto (52px) no celular em "+width+": "+JSON.stringify(m));
  assert.ok(m.vacancyRight+8<=m.arrowsLeft,
   "Campo Vagas não encosta nas setas em "+width+": "+JSON.stringify(m));
  assert.ok(m.arrowsRight<=m.controlRight+2&&m.vacancyLeft>=m.controlLeft-2,
   "Campo e setas permanecem dentro da linha em "+width+": "+JSON.stringify(m));
  assert.ok(Math.abs(m.vacancyBottom-m.arrowsBottom)<5,
   "Campo Vagas e setas alinhados na base em "+width+": "+JSON.stringify(m));
 }
 await page.goto(origin+"/#/admin/relatorios");
 await page.locator("#admin-report-kind").waitFor();
 await page.locator("#admin-report-kind").selectOption("comissoes");
 await page.locator('a[href="#/admin/resumo/videos"]').waitFor();
 await page.goto(origin+"/#/admin/comissoes");
 await page.setViewportSize({width:390,height:844});
 assert.equal(await page.locator('[data-do="save-vagas"]').count(),0,"Botões Salvar individuais removidos");
 assert.equal(await page.locator('[data-do="save-all-commissions"]').count(),1,"Único Salvar todas no topo");
 await page.locator('[data-vagas="videos"]').fill("5");
 const countBefore=calls.filter(x=>x.p==="/admin/commissions-batch").length;
 await page.locator('[data-do="move-commission"][data-direction="1"]').first().click();
 assert.equal(calls.filter(x=>x.p==="/admin/commissions-batch").length,countBefore,"Mudar ordem não grava antes de salvar");
 assert.equal(await page.locator(".admin-commission-item").first().getAttribute("data-commission-id"),"cards");
 await page.locator('[data-do="save-all-commissions"]').click();
 await page.waitForTimeout(200);
 const batch=calls.filter(x=>x.p==="/admin/commissions-batch"&&x.method==="PUT").at(-1)?.body;
 assert.deepEqual(batch.commissions.map(x=>x.id),["cards","videos"]);
 assert.equal(batch.commissions.find(x=>x.id==="videos").maxMembers,5,"Vagas e ordem salvas juntas");
 await page.goto(origin+"/#/admin/emails");
 await page.locator("#mail-form").waitFor({timeout:10000});
 assert.equal(await page.locator("#notification-template-form").evaluate(el=>el.closest(".admin-panel").hidden),true,"Os editores automáticos ficam ocultos em E-mails");
 assert.equal(await page.locator("#mail-history").count(),1,"Fila e histórico permanecem na aba E-mails");
 assert.equal(await page.locator('#mail-form [data-rich-input="message"]').count(),1);
 assert.equal(await page.locator('#mail-form button[type="submit"]').innerText(),"Enviar");
 assert.equal(await page.locator("#mail-scheduled").count(),0,"Agendar não usa checkbox nativo");
 await page.locator('[data-do="mail-toggle-schedule"]').click();
 assert.equal(await page.locator('#mail-form button[type="submit"]').innerText(),"Agendar envio");
 assert.equal(await page.locator('#mail-scheduling input[name="sendAt"]').count(),1);
 await page.locator('[data-do="mail-toggle-schedule"]').click();
 assert.equal(await page.locator('#mail-form button[type="submit"]').innerText(),"Enviar");
 assert.equal(await page.locator('#mail-scheduling input[name="sendAt"]').count(),0);
 await page.goto(origin+"/#/admin/configuracoes");
 await page.locator("#notification-template-form").waitFor({timeout:10000});
 // Layout aprovado: três momentos, descrição lilás, controles preservados e sem estouro horizontal.
 for(const width of [390,1280]){
  await page.setViewportSize({width,height:844});
  const layout=await page.locator(".admin-reminder-panel").evaluateAll(cards=>cards.map(card=>{
   const heading=card.querySelector(".reminder-panel-heading");
   const intro=card.querySelector(".reminder-panel-intro");
   const style=getComputedStyle(intro);
   return {kind:card.dataset.reminderCard,title:heading?.querySelector("h2")?.textContent,
    icon:!!heading?.querySelector("svg"),intro:intro?.textContent,
    background:style.backgroundColor,border:style.borderTopWidth,
    width:card.clientWidth,scroll:card.scrollWidth,top:card.getBoundingClientRect().top};
  }));
  assert.deepEqual(layout.map(card=>card.kind),["before","today","after"],"Ordem temporal dos avisos em "+width);
  assert.deepEqual(layout.map(card=>card.title),["Avisos antes da data","Aviso no dia do evento","Aviso após o vencimento do prazo"]);
  assert.ok(layout.every(card=>card.icon&&card.intro&&card.background!=="rgba(0, 0, 0, 0)"&&card.border!=="0px"),
   "Ícone e descrição em caixa lilás em "+width+": "+JSON.stringify(layout));
  assert.ok(layout.every((card,i)=>card.scroll<=card.width+2&&(i===0||layout[i-1].top<card.top)),
   "Sem overflow e com ordem vertical em "+width+": "+JSON.stringify(layout));
 }
 await page.setViewportSize({width:390,height:844});

 const kindSelector=page.locator("#notification-template-kind");
 assert.equal(await kindSelector.locator("option").count(),7,"Sete modelos, incluindo aniversário, em Configurações");
 assert.deepEqual(await kindSelector.locator("option").evaluateAll(items=>items.map(o=>o.value)),
  ["create","review","due_soon","event_soon","event_today","overdue","birthday"]);
 assert.equal(await page.locator("#notification-template-form .mail-template-guide-item").count(),4,"Criação possui suas quatro chaves");
 assert.equal(await page.locator("#overdue-template-form").count(),0,"Modelo vencido integrado");
 assert.equal(await page.locator("#deadline-template-form").count(),0,"Modelos de prazo integrados");
 await page.locator('[data-do="mail-preview-template"]').click();
 assert.equal(await page.locator("#mail-preview-dialog").isVisible(),true,"Prévia do modelo abre");
 assert.ok((await page.locator(".mail-preview-envelope").innerText()).includes("PET Gestão"));
 await page.locator('#mail-preview-dialog .mail-preview-heading [data-do="mail-preview-close"]').first().click();
 assert.equal(await page.locator("#mail-preview-dialog").isHidden(),true);
 await page.locator("#reminder-days").fill("5");
 await page.locator("#reminder-soon").check();
 await page.locator('[data-do="save-reminder-soon"]').click();
 await page.waitForTimeout(180);
 assert.equal(settings.reminderSettings?.daysBefore,5,"Prazo antecipado personalizável");
 assert.equal(settings.reminderSettings?.dueSoonEnabled,true);
 await page.locator("#reminder-overdue").check();
 await page.locator("#reminder-overdue-audience").selectOption("all");
 assert.equal(await page.locator("#reminder-overdue").evaluate(el=>el.closest(".admin-panel").contains(document.getElementById("reminder-days"))),false,"Prazo vencido separado da antecedência");
 await page.locator('[data-do="save-reminder-overdue"]').click();
 await page.waitForTimeout(180);
 assert.equal(settings.reminderSettings?.overdueEnabled,true,"Prazo vencido ativado independentemente");
 assert.equal(settings.reminderSettings?.overdueAudience,"all","Destinatários preservados");
 await page.locator("#reminder-event-today").check();
 assert.equal(await page.locator("#reminder-event-today").evaluate(el=>el.closest(".admin-panel").contains(document.getElementById("reminder-days"))),false,"Evento hoje sem campo de antecedência");
 await page.locator('[data-do="save-reminder-event-today"]').click();
 await page.waitForTimeout(180);
 assert.equal(settings.reminderSettings?.eventTodayEnabled,true,"Evento hoje ativado independentemente");
 assert.equal(settings.reminderSettings?.daysBefore,5,"Configurar evento hoje não altera dias do antecipado");
 await page.locator("#notice-dialog").waitFor({state:"hidden",timeout:5500});
 await kindSelector.selectOption("birthday");
 assert.equal(await page.locator("#notification-template-form .mail-template-guide-item").count(),1,"Aniversário oferece {nome}.");
 await page.locator('#notification-template-form input[name=subject]').fill("Parabéns, {nome}! 🎂");
 await page.locator("#notification-template-form button[type=submit]").click();
 await page.waitForTimeout(180);
 assert.equal(settings.notificationTemplates.birthday?.subject,"Parabéns, {nome}! 🎂","Admin edita o email de aniversário.");
 if(await page.locator('#notice-dialog').isVisible())await page.locator('#notice-dialog button[data-do="notice-cancel"]').click();
 await kindSelector.selectOption("create");
 await page.locator("#notification-template-form input[name=subject]").fill("Nova demanda personalizada");
 await page.locator("#notification-template-form button[type=submit]").click();
 await page.waitForTimeout(180);
 assert.equal(settings.notificationTemplates.create?.subject,"Nova demanda personalizada","Diagnóstico do salvamento: "+JSON.stringify({
  lastTemplateCalls:calls.filter(x=>x.p==="/admin/notification-template").slice(-3),
  currentModel:settings.notificationTemplates.create,
  formKind:await page.locator("#notification-template-kind").inputValue(),
  visible:await page.locator("#notification-template-form").isVisible(),
  formSubject:await page.locator("#notification-template-form input[name=subject]").inputValue()
 }));
 await page.locator('#notice-dialog button[data-do="notice-cancel"]').click();
 await kindSelector.selectOption("due_soon");
 assert.equal(await page.locator("#notification-template-form .mail-template-guide-item").count(),8,"Prazo antecipado tem dias");
 await page.locator('[data-do="mail-preview-template"]').click();
 assert.ok((await page.locator("#mail-preview-dialog").innerText()).includes("5 dia(s)"),"Prévia de antecedência");
 await page.locator('#mail-preview-dialog .mail-preview-heading [data-do="mail-preview-close"]').first().click();
 await kindSelector.selectOption("overdue");
 assert.equal(await page.locator("#notification-template-form .mail-template-guide-item").count(),7,"Prazo vencido não tem dias");
 await kindSelector.selectOption("event_today");
 assert.equal(await page.locator("#notification-template-form .mail-template-guide-item").count(),6,"Evento hoje não tem dias");
 await page.locator('[data-do="mail-preview-template"]').click();
 assert.ok((await page.locator("#mail-preview-dialog").innerText()).includes("hoje"),"Prévia do evento hoje");
 await page.locator('#mail-preview-dialog .mail-preview-heading [data-do="mail-preview-close"]').first().click();
 await page.locator("#notification-template-form input[name=subject]").fill("Evento hoje: {demanda}");
 await page.locator("#notification-template-form button[type=submit]").click();
 await page.waitForTimeout(180);
 assert.equal(settings.notificationTemplates.event_today?.subject,"Evento hoje: {demanda}");
 await page.locator('#notice-dialog button[data-do="notice-cancel"]').click();
 await kindSelector.selectOption("review");
 assert.notEqual(await page.locator("#notification-template-form input[name=subject]").inputValue(),"Nova demanda personalizada","Revisão mantém seu modelo");
 await page.locator("#notification-template-form input[name=subject]").fill("Revisão personalizada");
 await page.locator("#notification-template-form button[type=submit]").click();
 await page.waitForTimeout(180);
 assert.equal(settings.notificationTemplates.create.subject,"Nova demanda personalizada","Salvar revisão não altera criação");
 assert.equal(settings.notificationTemplates.review.subject,"Revisão personalizada");
 await page.locator('#notice-dialog button[data-do="notice-cancel"]').click();
 await page.goto(origin+"/#/admin/emails");
 await page.locator("#mail-form").waitFor();
 await page.locator('#mail-form input[name="subject"]').fill("E-mail manual de teste");
 await page.locator('#mail-form [data-rich-input="message"]').fill("Prévia antes do envio");
 await page.locator('[data-do="mail-preview-manual"]').click();
 assert.equal(await page.locator("#mail-preview-dialog").isVisible(),true,"E-mail manual abre prévia");
 assert.ok((await page.locator(".mail-preview-message").innerText()).includes("Prévia antes do envio"));
 await page.locator('#mail-preview-dialog .mail-preview-heading [data-do="mail-preview-close"]').first().click();
 assert.equal(calls.some(x=>x.p==="/mail"&&x.method==="POST"),false,"Prévia não dispara envio");
 // Retornar à conta Tutor(a) para testar suas pendências pessoais.
 await loginAs(user);
 user.notificationEnabled=true;
 tasks.push({...task,id:"t3",title:"Concluir sem e-mail da tutoria",assigneeIds:["u1"],commissionIds:[],createdBy:"u1",
   deadlines:[{id:"p3",label:"Prazo",dueAt:new Date(Date.now()-60000).toISOString(),assigneeIds:["u1"]}],
   userDone:{},commissionDone:{},archivedAt:null,status:"pendente"});
 await page.goto(origin+"/#/minhas-pendencias");
 // O mock incluiu uma demanda após o bootstrap; recarregar para trazê-la ao perfil Tutor(a).
 await page.reload({waitUntil:"domcontentloaded"});
 const personalOnly=page.locator(".mine-task-item").filter({hasText:"Concluir sem e-mail da tutoria"});
 await personalOnly.locator('button[data-do="finish-mine"]').click();
 await page.locator('#notice-dialog [data-do="notice-confirm"]').click();
 await page.waitForTimeout(250);
 const messageAfterFinish=await page.locator("#notice-dialog").innerText();
 assert.ok(messageAfterFinish.includes("Demanda concluída"),"Confirmação de sucesso após concluir");
 assert.ok(!messageAfterFinish.toLowerCase().includes("notificar"),"Conclusão não pede notificação por e-mail");
 const finishCall=calls.find(x=>x.p==="/tasks/t3/finish"&&x.method==="PATCH");
 assert.equal(finishCall?.body.notify,false,"Concluir jamais notifica automaticamente");
 // Voltar ao Admin pela mesma entrada, sem formulário administrativo separado.
 await loginAs(admin);
 await page.locator("#admin-link").waitFor({state:"visible",timeout:10000});
 // Na tela de detalhes de uma concluída, a sessão Admin também é reconhecida fora da rota /admin.
 tasks.push({...task,id:"t-archived",title:"Demanda concluída de teste",
   archivedAt:new Date().toISOString(),status:"concluida",
   commissionDone:{videos:{at:"2026-11-10T18:00:00.000Z",by:"u1"}},
   userDone:{u1:{at:"2026-11-10T18:00:00.000Z",by:"u1"}}});
 // Atualizar o bootstrap: a concluída foi adicionada ao mock após o último carregamento.
 await page.reload();
 await page.goto(origin+"/#/atividade/t-archived");
 await page.locator(".activity-detail-page").waitFor({timeout:10000});
 const deleteArchived=page.locator('button[data-do="delete-task"]');
 await deleteArchived.waitFor({state:"visible",timeout:10000});
 assert.equal(await deleteArchived.count(),1,"Detalhe da concluída exibe exclusão definitiva para sessão Admin");
 assert.ok((await deleteArchived.innerText()).includes("Excluir definitivamente"));
 await deleteArchived.click();
 assert.ok((await page.locator("#notice-dialog").innerText()).includes("sem possibilidade de recuperação"),"Exclusão de arquivada exige confirmação");
 await page.locator('#notice-dialog button[data-do="notice-cancel"]').click();
 assert.ok(tasks.some(x=>x.id==="t-archived"),"Cancelar mantém demanda concluída");
 await deleteArchived.click();
 await page.locator('#notice-dialog [data-do="notice-confirm"]').click();
 await page.waitForTimeout(180);
 const deletedArchived=calls.find(x=>x.p==="/tasks/t-archived"&&x.method==="DELETE");
 assert.ok(deletedArchived?.authorization?.includes("admin-token"),"Worker recebe sessão Admin para excluir concluída");
 assert.equal(tasks.some(x=>x.id==="t-archived"),false,"Exclusão definitiva remove a arquivada");
 // Exclusão em lote de Concluídas para PETianos(as), Tutoria e Admin.
 const doneItems=[1,2,3].map(n=>({...task,id:"t-done-"+n,title:"Concluída "+n,
   archivedAt:new Date().toISOString(),status:"concluida",
   commissionDone:{videos:{at:"2026-11-10T18:00:00.000Z",by:"u1"}},
   userDone:{u1:{at:"2026-11-10T18:00:00.000Z",by:"u1"}}}));
 tasks.push(...doneItems);
 await page.goto(origin+"/#/demandas");
 await page.reload({waitUntil:"load"});
 await page.locator('select[data-filter="status"]').selectOption("concluida");
 await page.locator('[data-do="archive-selection-open"]').waitFor({state:"visible",timeout:10000});
 const registerAction=await page.locator(".demand-header-actions a.button").boundingBox();
 const deleteAction=await page.locator(".demand-header-actions [data-do='archive-selection-open']").boundingBox();
 assert.ok(registerAction&&deleteAction,"Registrar e Excluir estão no cabeçalho");
 assert.ok(deleteAction.x>registerAction.x && Math.abs(deleteAction.y-registerAction.y)<9,
   "Registrar e Excluir aparecem lado a lado no celular");
 assert.equal(await page.locator('[data-archive-select]').count(),0,
   "As caixas de seleção ficam escondidas até ativar Excluir demandas");
 await page.locator('[data-do="archive-selection-open"]').click();
 const availableToDelete=await page.locator('[data-archive-select]').count();
 assert.ok(availableToDelete>=3,"As três concluídas de teste aparecem com as demais arquivadas");
 await page.locator('[data-do="archive-select-all"]').click();
 assert.equal(await page.locator('[data-archive-select]:checked').count(),availableToDelete,
   "Selecionar todas marca todas as arquivadas visíveis");
 await page.locator('[data-archive-select]').first().uncheck();
 assert.equal(await page.locator('[data-archive-select]:checked').count(),availableToDelete-1,
   "Pode desmarcar individualmente");
 await page.locator('[data-do="archive-select-all"]').click();
 assert.equal(await page.locator('[data-archive-select]:checked').count(),availableToDelete,
   "Selecionar todas remarca as arquivadas visíveis");
 await page.locator('[data-do="archive-delete-selected"]').click();
 assert.ok((await page.locator("#notice-dialog").innerText()).includes(availableToDelete+" demandas selecionadas"),
   "Confirma a quantidade verdadeira antes de excluir");
 await page.locator('#notice-dialog button[data-do="notice-cancel"]').click();
 assert.equal(tasks.filter(t=>t.id.startsWith("t-done-")).length,3,
   "Cancelar não exclui nenhuma demanda");
 await page.locator('[data-do="archive-delete-selected"]').click();
 await page.locator('#notice-dialog button[data-do="notice-confirm"]').click();
 await page.waitForTimeout(250);
 const callBulk=calls.find(x=>x.p==="/tasks/bulk-delete"&&x.method==="POST");
 assert.equal(callBulk?.body.taskIds.length,availableToDelete,"O lote contém todas as concluídas visíveis");
 assert.ok(callBulk?.authorization,"Exclusão em lote usa a sessão autenticada do usuário");
 assert.equal(tasks.some(t=>t.id.startsWith("t-done-")),false,"As três concluídas foram removidas");
 assert.ok(tasks.some(t=>t.id==="t1"),"Demanda ativa permanece intacta");
 await page.goto(origin+"/#/atividade/t1");
 await page.locator('button[data-do="delete-task"]').click();
 assert.ok((await page.locator("#notice-dialog").innerText()).includes("sem possibilidade de recuperação"));
 await page.locator('#notice-dialog [data-do="notice-confirm"]').click();
 await page.waitForTimeout(250);
 assert.ok(calls.some(x=>x.p==="/tasks/t1"&&x.method==="DELETE"));
 assert.equal(tasks.some(x=>x.id==="t1"),false);
 // O controle de exclusão de conta também deve estar acessível pelo perfil.
 await page.goto(origin+"/#/conta");
 await page.locator('[data-do="account-tab"][data-tab="aplicativos"]').click();
 const desktopButton=page.locator('[data-do="install-desktop-app"]');
 await desktopButton.waitFor({state:"visible",timeout:8000});
 const apkButton=page.locator('a.account-app-install-button[href*="/releases/download/android-apk/PET-Gestao.apk"]');
 await apkButton.waitFor({state:"visible",timeout:10000});
 assert.equal(await apkButton.getAttribute("href"),"https://github.com/peteducacao/pet-gestao/releases/download/android-apk/PET-Gestao.apk","Botão principal entrega o APK da versão publicada");
 assert.equal(await page.locator('a[href="./downloads/PET-Gestao.apk"][download="PET-Gestao.apk"]').count(),1,"Link alternativo local permanece disponível");
 assert.equal(await page.locator('[data-do="install-pet-app"]').count(),0,"Android continua com APK nativo");
  assert.equal(await page.locator('[data-do="install-ios-app"]').count(),1,"A área de aplicativos inclui iPhone/iPad");
  assert.equal(await page.locator('a[href="./privacidade.html"]').count(),1,"Rodapé oferece transparência sobre dados pessoais");
 await page.locator('[data-do="account-tab"][data-tab="notificacoes"]').click();
 assert.equal(await page.locator("#profile-web-push-title").isVisible(),true,"Notificações no PC isoladas");
 assert.equal(await page.locator("#profile-push-title").isVisible(),true,"Notificações Android permanecem");
 await page.locator('[data-do="account-tab"][data-tab="seguranca"]').click();
 await page.locator('[data-do="account-delete-open"]').waitFor({state:"visible",timeout:10000});
 await page.locator('[data-do="account-delete-open"]').click();
 assert.equal(await page.locator("#account-delete-dialog").isVisible(),true);
 assert.equal(await page.locator('#delete-account-form input[name="password"]').count(),1);
 assert.equal(await page.locator('#delete-account-form input[name="confirmation"]').count(),1);
 await page.locator('#account-delete-dialog [data-do="account-delete-close"]').last().click();
 assert.equal(await page.locator("#account-delete-dialog").isHidden(),true,
   "Cancelar exclusão da conta não executa nenhuma solicitação");
 assert.equal(calls.some(call=>call.p==="/account"&&call.method==="DELETE"),false);
 // Editor de imagem e RGB da comissão testados em um navegador Chromium real.
 await page.goto(origin+"/#/comissoes/nova");
 await page.locator("#commission-form").waitFor({state:"visible",timeout:10000});
 assert.equal(await page.locator('#commission-form input[name="name"]').count(),1,"Título da comissão continua campo simples");
 assert.equal(await page.locator('#commission-form [data-rich-input="description"]').count(),1,"Descrição usa editor com formatação");
 assert.equal(await page.locator('#commission-form textarea[name="description"]').count(),0,"Descrição não utiliza textarea sem formatação");
 assert.equal(await page.locator('#commission-form [data-format="bold"]').count(),1);
 assert.equal(await page.locator('#commission-form [data-format="italic"]').count(),0);
 assert.equal(await page.locator('#commission-form [data-format="underline"]').count(),1);
 assert.equal(await page.locator('#commission-form [data-rich-highlight]').count(),1);
 assert.equal(await page.locator('#commission-form [data-format="insertOrderedList"]').count(),1);
 assert.equal(await page.locator('#commission-form [data-rich-color]').count(),1);
 assert.equal(await page.locator('#commission-form input[type="color"]:not([data-rich-color]):not([data-rich-highlight])').count(),0,"RGB não usa seletor de cor nativo para a comissão");
 await page.locator('[data-do="commission-preset-gallery"]').click();
 await page.locator("#commission-preset-gallery").waitFor({state:"visible"});
 assert.equal(await page.locator('#commission-preset-gallery .commission-preset-option').count(),12,"Galeria reúne todas as 12 artes");
 await page.locator('[data-do="commission-preset-select"][data-key="videos"]').click();
 await page.locator("#commission-preset-gallery").waitFor({state:"hidden"});
 const presetPng=await page.locator('#commission-form input[name="imageData"]').inputValue();
 assert.match(presetPng,/^data:image\/png;base64,/,"Arte padrão salva como PNG, compatível com o backend");
 await page.locator('#commission-form input[name="name"]').fill("Comissão de Vídeos");
 assert.equal(await page.locator('#commission-form input[name="imageData"]').inputValue(),presetPng,
   "Renomear comissão mantém arte selecionada no campo persistente");
 assert.equal(await page.locator('#commission-image-preview img').count(),1,
   "Imagem escolhida continua visível após mudar o nome");
 await page.locator('[data-do="commission-color-toggle"]').click();
 await page.locator('[data-commission-rgb-range="r"]').fill("128");
 assert.equal((await page.locator('input[name="backgroundColor"]').inputValue()).slice(1,3),"80");
 await page.locator('[data-do="commission-color-preset"][data-color="#deedff"]').click();
 assert.equal(await page.locator('input[name="backgroundColor"]').inputValue(),"#deedff");
 const demoPNG=await page.evaluate(()=>{
   const canvas=document.createElement("canvas");canvas.width=160;canvas.height=110;
   const ctx=canvas.getContext("2d");ctx.fillStyle="#8348c1";ctx.fillRect(0,0,160,110);
   ctx.fillStyle="#ffffff";ctx.fillRect(24,20,112,70);
   return canvas.toDataURL("image/png").split(",")[1];
 });
 await page.locator("#commission-upload").setInputFiles({
   name:"imagem-comissao.png",mimeType:"image/png",buffer:Buffer.from(demoPNG,"base64")
 });
 await page.locator("#commission-image-editor").waitFor({state:"visible",timeout:10000});
 await page.locator("#commission-image-zoom").fill("1.6");
 await page.locator('[data-do="commission-image-rotate"][data-angle="1"]').click();
 await page.locator("#commission-image-resolution").selectOption("768");
 await page.locator('[data-do="commission-image-apply"]').click();
 await page.locator("#commission-image-editor").waitFor({state:"hidden",timeout:10000});
 const preparedImage=await page.locator('#commission-form input[name="imageData"]').inputValue();
 assert.match(preparedImage,/^data:image\/(?:webp|jpeg);base64,/,"Editor produz imagem otimizada");
 assert.ok(preparedImage.length<950000,"Imagem final respeita limite do servidor");
 assert.equal(await page.locator("#commission-image-preview img").count(),1,"Prévia editada aparece no formulário");
 
 // Cronograma anual e ligação com demandas, sem registros duplicados.
 const cronToday=new Date().toISOString().slice(0,10);
 tasks.push({...task,id:"demanda-cron-ci",title:"Demanda vinculada ao cronograma",archivedAt:null,
  registeredAt:cronToday,deadlines:[{id:"prazo-ci",label:"Apresentação",dueAt:cronToday+"T16:00:00"}]});
 // Evento já encerrado e demanda concluída devem perder a opção Lembrar.
 const expiredDate=cronToday.slice(0,8)+"01";
 scheduleMock.push({id:"evento-passado-ci",title:"Evento passado",startDate:expiredDate,endDate:expiredDate,startTime:"09:00",endTime:"10:00",location:"Sala",source:"manual",completedAt:null});
 tasks.push({...task,id:"demanda-concluida-ci",title:"Demanda já concluída",archivedAt:new Date().toISOString(),closureOutcome:"concluida",registeredAt:cronToday,deadlines:[{id:"prazo-concluido",dueAt:cronToday+"T09:00:00"}]});
 await page.goto(origin+"/#/cronograma");
 await page.reload({waitUntil:"domcontentloaded"}); // Recarregar bootstrap após adicionar fixture ao mock.
 await page.locator("#cron-source").waitFor({state:"visible",timeout:10000});
 // O botão Ajuda pertence ao mesmo grupo de ações que Nova atividade, sem ficar solto.
 const helpWithNew=page.locator(".chron-approved-heading .page-actions");
 assert.equal(await helpWithNew.locator(".pet-context-help--actions").count(),1,
  "Ajuda deve ficar junto de Nova atividade no cabeçalho do Cronograma.");
 assert.equal(await helpWithNew.locator('[data-do="cron-new"]').count(),1,
  "Nova atividade permanece no mesmo grupo.");
 for(const width of [1440,390]){
  await page.setViewportSize({width,height:860});
  const pos=await helpWithNew.evaluate(group=>{
   const help=group.querySelector(".pet-context-trigger").getBoundingClientRect(),
    newButton=group.querySelector('[data-do="cron-new"]').getBoundingClientRect();
   return {gap:newButton.left-help.right,centerOffset:Math.abs((help.top+help.bottom)/2-(newButton.top+newButton.bottom)/2),
    helpRight:help.right,buttonLeft:newButton.left,viewport:innerWidth,buttonRight:newButton.right};
  });
  assert.ok(pos.gap>=0&&pos.gap<=20&&pos.centerOffset<=4&&pos.buttonRight<=width,
   "Ajuda alinhada imediatamente antes de Nova atividade em "+width+": "+JSON.stringify(pos));
 }
 await page.setViewportSize({width:1440,height:900});
 assert.equal(await page.locator("#cron-source").inputValue(),"cronograma","Filtro inicial é Cronograma.");
 assert.equal(await page.locator("#cron-source option").count(),3,"Filtro usa apenas um seletor.");
 assert.equal(await page.locator('.chron-page--approved .chron-view-option').count(),2,"Lista e Calendário estão lado a lado.");
 assert.equal(await page.locator('[data-do="cron-view"][data-view="lista"]').getAttribute("aria-pressed"),"true","Lista marcada como selecionada.");
 // Regressão: no desktop o calendário não deve ter dias quadrados enormes.
 await page.setViewportSize({width:1440,height:900});
 await page.locator('[data-do="cron-view"][data-view="calendario"]').click();
 await page.locator(".chron-calendar-day").first().waitFor({state:"visible"});
 const desktopChron=await page.locator(".chron-calendar-day").first().evaluate(day=>{
  const height=day.getBoundingClientRect().height,bar=document.querySelector(".chron-toolbar").getBoundingClientRect(),
   page=document.querySelector(".chron-page").getBoundingClientRect();
  return {dayHeight:height,toolbarWidth:bar.width,pageWidth:page.width};
 });
 assert.ok(desktopChron.dayHeight>=45&&desktopChron.dayHeight<=75,
  "Altura dos dias deve ser compacta no desktop: "+JSON.stringify(desktopChron));
 assert.ok(desktopChron.toolbarWidth<=desktopChron.pageWidth+3&&
  desktopChron.toolbarWidth>=desktopChron.pageWidth-12,
  "No layout aprovado, a faixa acompanha a largura do calendário: "+JSON.stringify(desktopChron));
 assert.equal(await page.locator(".chron-page--calendar-month").count(),1,
  "O calendário mensal recebe o estilo compacto isolado.");
 await page.locator('[data-do="cron-view"][data-view="lista"]').click();
 await page.locator(".chron-card").first().waitFor({timeout:10000});
 assert.equal(await page.locator(".chron-page--calendar-month").count(),0,
  "A visualização em lista não recebe o estilo compacto.");
 const listGeometry=await page.locator(".chron-page").evaluate(element=>{
  const toolbar=element.querySelector(".chron-toolbar");
  const rect=selector=>toolbar.querySelector(selector).getBoundingClientRect();
  const source=rect(".chron-origin-picker"),year=rect(".chron-year-picker"),
   actions=rect(".chron-view-actions");
  const pageRect=element.getBoundingClientRect(),bar=toolbar.getBoundingClientRect();
  return {page:pageRect.width,toolbar:bar.width,sourceWidth:source.width,yearWidth:year.width,
   centerOffset:Math.abs((bar.left+bar.right)/2-(pageRect.left+pageRect.right)/2),
   sourceToYear:year.left-source.right,actionGap:actions.left-year.right,
   sourceTop:source.top,yearTop:year.top,actionsTop:actions.top,
   sourceBottom:source.bottom,yearBottom:year.bottom,actionsBottom:actions.bottom};
 });
 assert.ok(listGeometry.page>desktopChron.pageWidth+65,
  "A lista recupera a largura confortável de antes: "+JSON.stringify({listGeometry,desktopChron}));
 assert.ok(Math.abs(listGeometry.toolbar-listGeometry.page)<12&&listGeometry.centerOffset<8,
  "Faixa de controles alinhada à lista: "+JSON.stringify(listGeometry));
 assert.ok(listGeometry.sourceWidth<=280&&listGeometry.yearWidth<=145,
  "Seletores proporcionais, não gigantes: "+JSON.stringify(listGeometry));
 assert.ok(listGeometry.sourceToYear>=0&&listGeometry.sourceToYear<=18&&listGeometry.actionGap>=0,
  "Filtros mantêm espaçamentos coerentes: "+JSON.stringify(listGeometry));
 assert.ok(Math.abs(listGeometry.sourceTop-listGeometry.yearTop)<2&&
  Math.abs(listGeometry.yearBottom-listGeometry.actionsBottom)<6,
  "Botões e seletores alinhados pela base: "+JSON.stringify(listGeometry));
 assert.equal(await page.locator('.chron-page--approved .chron-month-nav strong svg').count(),1,
  "Faixa mensal conserva ícone de calendário.");
 await page.setViewportSize({width:1420,height:900});
 const pastCard=page.locator(".chron-card").filter({hasText:"Evento passado"});
 assert.equal(await pastCard.locator(".chron-date--done").count(),1,"Evento passado fica verde automaticamente.");
 assert.equal(await pastCard.locator('[data-do="cron-remind"]').count(),0,"Evento passado não exibe Lembrar.");
 assert.equal(await page.locator(".chron-card--demand").count(),0,"Filtro inicial não mistura demandas.");
 await page.locator("#cron-source").selectOption("demandas");
 assert.equal(await page.locator("#cron-source").inputValue(),"demandas","Filtro Demandas permanece selecionado.");
 assert.ok(await page.locator(".chron-card--demand").count()>0,"Demandas aparecem automaticamente no cronograma.");
 assert.ok(await page.locator('.chron-card--demand a[href^="#/atividade/"]').count()>0,"Demanda abre página original.");
 assert.ok(await page.locator('.chron-card--demand .chron-card-open[href^="#/atividade/"]').count()>0,"Tocar no cartão abre a demanda original.");
 const doneTaskCard=page.locator(".chron-card--demand").filter({hasText:"Demanda já concluída"});
 assert.equal(await doneTaskCard.locator(".chron-date--done").count(),1,"Demanda concluída conserva o estado próprio.");
 assert.equal(await doneTaskCard.locator('[data-do="cron-remind"]').count(),0,"Demanda concluída não exibe Lembrar.");
 await page.locator("#cron-source").selectOption("todos");
 assert.ok(await page.locator(".chron-card").count()>scheduleMock.length,"Todos reúne as duas origens.");
 await page.locator('[data-do="cron-new"]').click();
 await page.locator("#cron-form").waitFor();
 await page.locator('#cron-form [name="title"]').fill("Atividade criada no cronograma");
 const cronOriginalDate=await page.locator('#cron-form [name="startDate"]').inputValue();
 const cronTomorrow=new Date(Date.parse(cronOriginalDate+"T12:00:00Z")+86400000).toISOString().slice(0,10);
 const cronStartFuture=cronTomorrow.slice(0,7)===cronOriginalDate.slice(0,7);
 if(cronStartFuture)await page.locator('#cron-form [name="startDate"]').fill(cronTomorrow);
 await page.locator('#cron-form [name="startTime"]').fill("10:30");
 await page.locator('#cron-form [name="endDate"]').fill(new Date(Date.now()+7*86400000).toISOString().slice(0,10));
 await page.locator('#cron-form [name="endTime"]').fill("23:50");
 await page.locator('#cron-form [name="location"]').fill("Sala PET");
 await page.locator('#cron-form [name="description"]').fill("Observação personalizada");
 const posted=page.waitForResponse(r=>r.url().endsWith("/schedule")&&r.request().method()==="POST");
 await page.locator('#cron-form button[type="submit"]').click();
 await page.locator("#notice-dialog [data-do='notice-confirm']").waitFor({state:"visible",timeout:10000});
 assert.equal(await page.locator("#notice-dialog [data-do='notice-confirm']").innerText(),"Cadastrar atividade",
  "Novo evento exige confirmação antes do cadastro.");
 await page.locator("#notice-dialog [data-do='notice-confirm']").click();
 await posted;
 await page.waitForFunction(()=>[...document.querySelectorAll(".chron-card-top strong")].some(x=>x.textContent==="Atividade criada no cronograma"));
 const added=scheduleMock.find(x=>x.title==="Atividade criada no cronograma");
 assert.ok(added&&added.startTime==="10:30"&&added.endTime==="23:50");
 assert.ok(!tasks.some(x=>x.title===added.title),"Cadastro de cronograma não cria demanda.");
 await page.locator('[data-do="cron-details"][data-id="'+added.id+'"]').click();
 await page.locator("#cron-detail-title").waitFor();
 assert.equal(await page.locator("#cron-detail-title").textContent(),"Atividade criada no cronograma","Tocar no cartão abre detalhes.");
 assert.equal(await page.evaluate(()=>history.state?.petCronDetails),added.id,"Detalhe possui entrada própria no histórico.");
 await page.goBack(); // Mesmo comportamento do botão físico/gesto Voltar do Android.
 await page.waitForFunction(()=>!document.querySelector("#cron-detail-title"));
 assert.ok(page.url().endsWith("/#/cronograma"),"Voltar fecha modal sem abandonar o cronograma.");
 await page.locator('[data-do="cron-details"][data-id="'+added.id+'"]').click();
 await page.locator("#cron-detail-title").waitFor();
 await page.locator('[data-do="cron-details-close"]').click();
 await page.waitForFunction(()=>!document.querySelector("#cron-detail-title"));
 assert.equal(await page.evaluate(()=>Boolean(history.state?.petCronDetails)),false,"Fechar pelo X também limpa a entrada do modal.");
 await page.locator('[data-do="cron-details"][data-id="'+added.id+'"]').click();
 await page.locator('[data-do="cron-edit"][data-id="'+added.id+'"]').click();
 await page.locator(".chron-edit-overlay .chron-editor-dialog").waitFor({state:"visible",timeout:10000});
 assert.equal(await page.locator(".chron-edit-overlay [role='dialog']").count(),1,
  "Editar atividade abre diálogo na tela, não formulário no topo do cronograma.");
 // Testar altura realmente curta: num celular alto o formulário cabe sem rolagem.
 await page.setViewportSize({width:390,height:480});
 const chronEditGeometry=await page.locator(".chron-editor-dialog").evaluate(el=>{
  const box=el.getBoundingClientRect();
  return {top:box.top,bottom:box.bottom,left:box.left,right:box.right,
    vh:innerHeight,vw:innerWidth,clientHeight:el.clientHeight,scrollHeight:el.scrollHeight};
 });
 assert.ok(chronEditGeometry.top>=0&&chronEditGeometry.bottom<=chronEditGeometry.vh+1&&
  chronEditGeometry.left>=0&&chronEditGeometry.right<=chronEditGeometry.vw+1,
  "Janela de edição deve aparecer dentro da tela, inclusive em celular.");
 assert.ok(chronEditGeometry.scrollHeight>chronEditGeometry.clientHeight,
  "Formulário alto deve ter rolagem interna em telas pequenas.");
 const chronEditActionsGeometry=await page.locator(".chron-edit-overlay .chron-form-actions").evaluate(el=>{
  const box=el.getBoundingClientRect();
  return {top:box.top,bottom:box.bottom,vh:innerHeight};
 });
 assert.ok(chronEditActionsGeometry.top>=0&&chronEditActionsGeometry.bottom<=chronEditActionsGeometry.vh+1,
  "Os botões Cancelar e Salvar devem permanecer acessíveis em um celular baixo.");
 await page.locator('#cron-form [name="title"]').fill("Rascunho a confirmar");
 await page.locator(".chron-edit-overlay .chron-form-actions [data-do='cron-close']").click();
 await page.locator("#notice-dialog [data-do='notice-confirm']").waitFor({state:"visible"});
 assert.equal(await page.locator("#notice-dialog #notice-title").innerText(),"Alterações não salvas",
  "Cancelar edição com dados modificados precisa confirmar saída sem salvar.");
 await page.locator("#notice-dialog [data-do='notice-cancel']").last().click();
 assert.equal(await page.locator('#cron-form [name="title"]').inputValue(),"Rascunho a confirmar",
  "Continuar editando preserva o rascunho.");
 await page.locator('#cron-form [name="title"]').fill("Atividade renomeada");
 await page.setViewportSize({width:1440,height:900});
 await page.locator('#cron-form button[type="submit"]').click();
 await page.locator("#notice-dialog [data-do='notice-confirm']").waitFor({state:"visible"});
 assert.equal(await page.locator("#notice-dialog [data-do='notice-confirm']").innerText(),"Salvar alterações",
  "Editar exige confirmação explícita antes do PUT.");
 await page.locator("#notice-dialog [data-do='notice-cancel']").last().click();
 assert.equal(await page.locator(".chron-editor-dialog").isVisible(),true,"Não salvar mantém a edição aberta.");
 await page.locator('#cron-form button[type="submit"]').click();
 await page.locator("#notice-dialog [data-do='notice-confirm']").click();
 await page.waitForFunction(()=>[...document.querySelectorAll(".chron-card-top strong")].some(x=>x.textContent==="Atividade renomeada"));
 assert.equal(await page.locator('[data-do="cron-toggle"]').count(),0,"Nenhuma conclusão manual aparece no cronograma.");
 assert.equal(await page.locator('[data-do="cron-edit"]').count(),0,"Sem quadrado vazio de edição no cartão.");
 assert.ok(await page.locator('[data-do="cron-remind"][data-id="'+added.id+'"]').count()>0,"Evento futuro permite lembrete.");
 await page.locator('[data-do="cron-remind"][data-id="'+added.id+'"]').click();
 await page.locator("#cron-reminder-form").waitFor();
 if(cronStartFuture){
  assert.equal(await page.locator('#cron-reminder-form [name="reminderDate"]').inputValue(),added.startDate,
   "Lembrar sugere a data cadastrada no evento.");
  assert.equal(await page.locator('#cron-reminder-form [name="reminderTime"]').inputValue(),"10:30",
   "Lembrar sugere o horário cadastrado no evento.");
 }
 assert.equal(await page.locator("#cron-reminder-form").getByText("Data e horário sugeridos a partir da atividade.").count(),0,
  "A explicação redundante foi removida.");
 const backdrop=await page.locator(".chron-reminder-overlay").evaluate(el=>({
  blur:getComputedStyle(el).backdropFilter,background:getComputedStyle(el).backgroundColor
 }));
 assert.equal(backdrop.blur,"none","Sem blur ou tela fantasma atrás do aviso.");
 assert.ok(backdrop.background.includes("0.88"),"Fundo do modal suficientemente opaco: "+backdrop.background);
 const originalSchedule=JSON.stringify(added);
 const reminderDay=new Date(Date.parse(added.endDate+"T12:00:00Z")+3*86400000).toISOString().slice(0,10);
 const reminderHour="19:45";
 await page.locator('#cron-reminder-form [name="reminderDate"]').fill(reminderDay);
 await page.locator('#cron-reminder-form [name="reminderTime"]').fill(reminderHour);
 const sent=page.waitForResponse(r=>r.url().endsWith("/personal-reminders")&&r.request().method()==="POST");
 await page.locator('#cron-reminder-form button[type="submit"]').click();await sent;
 const personal=personalMockItems.find(x=>x.title===added.title&&x.autoDelete===true);
 assert.ok(personal,"Aviso pessoal criado e autoexcluído após envio.");
 assert.equal(personal.scheduleEntryId,null,"Aviso não fica preso ao encerramento do evento.");
 assert.deepEqual(personal.schedules.map(slot=>slot.at),[reminderDay+"T"+reminderHour],
  "Permite programar qualquer data futura mesmo após o fim da atividade.");
 assert.equal(JSON.stringify(added),originalSchedule,"Salvar lembrete não modifica o Cronograma.");

 // Regressão: Excluir a partir do detalhe deve mostrar a confirmação NA FRENTE do modal.
 await page.locator('[data-do="cron-details"][data-id="'+added.id+'"]').click();
 await page.locator(".chron-detail-overlay").waitFor({state:"visible"});
 await page.locator('.chron-detail-overlay [data-do="cron-delete"]').click();
 await page.locator('#notice-dialog [data-do="notice-confirm"]').waitFor({state:"visible"});
 const noticeLayer=await page.locator('#notice-dialog [data-do="notice-confirm"]').evaluate(button=>{
  const dialog=document.querySelector("#notice-dialog");
  const rect=button.getBoundingClientRect();
  const top=document.elementFromPoint(rect.left+rect.width/2,rect.top+rect.height/2);
  return {
   nativeDialog:dialog.tagName==="DIALOG",open:dialog.open,inTopLayer:dialog.matches(":modal"),
   hit:button===top||button.contains(top),
   noticeZ:parseInt(getComputedStyle(dialog).zIndex,10),
   chronZ:parseInt(getComputedStyle(document.querySelector(".chron-detail-overlay")).zIndex,10)
  };
 });
 assert.ok(noticeLayer.nativeDialog&&noticeLayer.open&&noticeLayer.inTopLayer&&noticeLayer.hit,
  "A confirmação Excluir deve entrar na camada nativa ACIMA dos detalhes do Cronograma: "+JSON.stringify(noticeLayer));
 await page.locator('#notice-dialog [data-do="notice-cancel"]').last().click();
 assert.equal(await page.locator(".chron-detail-overlay").isVisible(),true,"Cancelar mantém os detalhes abertos.");
 assert.equal(scheduleMock.some(x=>x.id===added.id),true,"Cancelar não exclui a atividade.");
 await page.locator('[data-do="cron-details-close"]').click();
 await page.waitForFunction(()=>!document.querySelector("#cron-detail-title"));

 await page.locator('[data-do="cron-view"][data-view="calendario"]').click();
 await page.locator(".chron-calendar-day").first().waitFor();
 await page.locator('[data-do="cron-calendar-mode"]').click();
 assert.equal(await page.locator(".chron-year-month").count(),12,"Calendário anual mostra 12 meses.");
 await page.locator('[data-do="cron-view"][data-view="lista"]').click();
 await page.locator('[data-do="cron-delete"][data-id="'+added.id+'"]').click();
 await page.locator('#notice-dialog [data-do="notice-confirm"]').click();
 await page.waitForFunction(()=>![...document.querySelectorAll(".chron-card-top strong")].some(x=>x.textContent==="Atividade renomeada"));
 assert.equal(scheduleMock.some(x=>x.id===added.id),false,"Atividade excluída.");
 // Cadastro mínimo: apenas nome e início obrigatórios; demais datas e horários vazios.
 await page.locator('[data-do="cron-new"]').click();
 await page.locator("#cron-form").waitFor({state:"visible",timeout:10000});
 const cronRequired=await page.locator("#cron-form [required]").evaluateAll(nodes=>nodes.map(n=>n.name).sort());
 assert.deepEqual(cronRequired,["startDate","title"],"Somente nome e data inicial são obrigatórios.");
 assert.equal(await page.locator('#cron-form [name="endDate"]').inputValue(),"",
  "Data de término opcional inicia vazia.");
 assert.equal(await page.locator('#cron-form [name="startTime"]').inputValue(),"",
  "Hora de início opcional inicia vazia.");
 assert.equal(await page.locator('#cron-form [name="endTime"]').inputValue(),"",
  "Hora de término opcional inicia vazia.");
 const minimalDate=await page.locator('#cron-form [name="startDate"]').inputValue();
 await page.locator('#cron-form [name="title"]').fill("Atividade apenas com nome e data");
 const minimalPosted=page.waitForResponse(r=>r.url().endsWith("/schedule")&&r.request().method()==="POST");
 await page.locator('#cron-form button[type="submit"]').click();
 await page.locator('#notice-dialog [data-do="notice-confirm"]').click();
 await minimalPosted;
 const minimalCreated=scheduleMock.find(x=>x.title==="Atividade apenas com nome e data");
 assert.ok(minimalCreated,"Atividade mínima foi cadastrada.");
 assert.equal(minimalCreated.endDate,minimalDate,"Sem término, evento vale para o dia inicial.");
 assert.equal(minimalCreated.startTime,null,"Sem início de hora, servidor guarda null.");
 assert.equal(minimalCreated.endTime,null,"Sem horário final, servidor guarda null.");
 await page.waitForFunction(()=>[...document.querySelectorAll(".chron-card-top strong")].some(x=>x.textContent==="Atividade apenas com nome e data"));
 await page.locator('[data-do="cron-delete"][data-id="'+minimalCreated.id+'"]').click();
 await page.locator('#notice-dialog [data-do="notice-confirm"]').click();
 await page.waitForFunction(id=>!document.querySelector('[data-do="cron-delete"][data-id="'+id+'"]'),minimalCreated.id);
 await page.goto(origin+"/#/conta");
 await page.locator('[data-do="account-tab"][data-tab="atalhos"]').click();
 await page.locator("#quicknav-enabled").waitFor();
 await page.locator("#quicknav-enabled").uncheck();
 await page.locator('[data-do="quicknav-save"]').click();
 await page.waitForFunction(()=>document.querySelector("#pet-quickbar")?.hidden===true);
 assert.equal(quickNavMock.enabled,false,"Barra desativada individualmente.");
 await page.locator("#quicknav-enabled").check();
 await page.locator('[data-do="quicknav-save"]').click();
 await page.waitForFunction(()=>document.querySelector("#pet-quickbar")?.hidden===false);
 assert.equal(quickNavMock.enabled,true,"Barra reativada.");
 await page.goto(origin+"/#/admin/relatorios");
 await page.locator("#admin-report-kind").waitFor();
 await page.locator(".chron-report-table tbody tr").first().waitFor({timeout:10000});
 assert.equal(await page.locator(".chron-report-table tbody tr").count(),12);
 const pdf=page.waitForEvent("download",{timeout:10000});
 await page.locator('[data-do="admin-report-pdf"]').click();
 assert.match((await pdf).suggestedFilename(),/\.pdf$/i,"Relatório exportado em PDF.");
 await page.locator("#admin-report-kind").selectOption("comissoes");
 await page.locator('#admin-report-commission option[value="todos"]').waitFor({state:"attached"});
 assert.equal(await page.locator("#admin-report-commission").inputValue(),"todos","Todas as comissões é a visão padrão.");
 await page.locator(".admin-overview-table tbody tr").first().waitFor();
 assert.ok(await page.locator('a[href^="#/admin/resumo/"]').count()>0,"Relatórios permite acessar as comissões cadastradas.");
 await page.locator("#admin-report-kind").selectOption("usuarios");
 await page.locator('#admin-report-user option[value="todos"]').waitFor({state:"attached"});
 assert.equal(await page.locator("#admin-report-user").inputValue(),"todos","Todos os usuários ficam disponíveis.");
 await page.locator("#admin-report-kind").selectOption("todos");
 assert.ok(await page.locator(".admin-overview-metrics > div").count()>=7,"Todos reúne os indicadores globais do PET.");
 assert.ok(await page.locator(".admin-overview-table").count()===2,"Todos reúne comissões e usuários.");
 console.log("BROWSER: navegação, evento Todos(as) só com data, exclusão da conta, responsividade e Admin — OK.");
}finally{await browser.close();server.kill();}
