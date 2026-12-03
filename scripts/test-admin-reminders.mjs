import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
const source=await readFile(new URL("../worker/src/admin-reminders.js",import.meta.url),"utf8");
const api=new Function(source.replace(/^import .*;$/m,"const pushNotificationToChannels=()=>{throw Error('no real push')};").replace(/export /g,"")+";return {reminderDate,resolveAdminReminder,saveAdminReminder,cancelAdminReminder,processAdminReminders,adminReminderTargets,previewAdminReminder,clearAdminReminderHistory}")();
const instant=Date.parse("2026-12-03T12:00:00Z");
assert.equal(api.reminderDate("2026-12-03T10:00",instant),"2026-12-03T13:00:00.000Z");
assert.equal(api.reminderDate(null,instant),"2026-12-03T12:00:00.000Z");
assert.throws(()=>api.reminderDate("2026-02-30T10:00",instant),/futuro válido/);
assert.throws(()=>api.reminderDate("2026-12-03T08:00",instant),/futuro válido/);
const users=[{id:"a",name:"Ana"},{id:"b",name:"Bia"},{id:"c",name:"Caio"}];
const rows=new Map(),calls=[];
const db={prepare(sql){let args=[];return {bind(...v){args=v;return this;},async all(){
 if(sql.startsWith("SELECT id,name FROM users"))return {results:users};
 if(sql.startsWith("SELECT id FROM commissions"))return {results:[{id:"x"},{id:"y"}]};
 if(sql.startsWith("SELECT commission_id"))return {results:[{commission_id:"x",user_id:"a"},{commission_id:"x",user_id:"b"},{commission_id:"y",user_id:"b"}]};
 if(sql.startsWith("SELECT u.id,MAX"))return {results:users.filter(u=>args.includes(u.id)).map(u=>({id:u.id,mobile:u.id==="a"?1:0,pc:u.id==="b"?1:0}))};
 if(sql.startsWith("SELECT * FROM admin_reminders"))return {results:[...rows.values()].filter(r=>r.status==="pendente"&&r.scheduled_at<=args[0]&&(!args[1]||r.id===args[1]))};
 throw Error(sql);
 },async first(){if(sql.startsWith("SELECT COUNT(*)"))return {total:sql.includes("push_devices")?Number(args.includes("a")):args[1]==="pc"?Number(args.includes("b")):0};throw Error(sql)},async run(){
 if(sql.startsWith("INSERT INTO admin_reminders")){const [id,creator_id,audience,target_ids,recipients,title,message,scheduled_at,created_at,updated_at]=args;rows.set(id,{id,creator_id,audience,target_ids,recipients,title,message,scheduled_at,created_at,updated_at,status:"pendente"});return {meta:{changes:1}}}
 if(sql.startsWith("DELETE FROM admin_reminders WHERE status IN")){let changes=0;for(const [id,r] of rows){if(["enviado","parcial","falhou","cancelado","sem_dispositivos"].includes(r.status)){rows.delete(id);changes++;}}return {meta:{changes}}}
 if(sql.includes("SET status='cancelado'")){const r=rows.get(args[1]);if(r?.status!=="pendente")return {meta:{changes:0}};r.status="cancelado";return {meta:{changes:1}}}
 if(sql.includes("SET status='processando'")){const r=rows.get(args[1]);if(r?.status!=="pendente"||r.updated_at!==args[2])return {meta:{changes:0}};r.status="processando";r.updated_at=args[0];return {meta:{changes:1}}}
 if(sql.includes("SET status=?,mobile_count")){const r=rows.get(args[9]);Object.assign(r,{status:args[0],mobile_count:args[1],pc_count:args[2],expected_count:args[3],eligible_count:args[4],channel_details:args[8]});return {meta:{changes:1}}}
 if(sql.includes("Envio interrompido"))return {meta:{changes:0}};
 if(sql.includes("SET audience=")){const r=rows.get(args[7]);if(r?.status!=="pendente"||r.scheduled_at<=args[8])return {meta:{changes:0}};Object.assign(r,{audience:args[0],target_ids:args[1],recipients:args[2],title:args[3],message:args[4],scheduled_at:args[5],updated_at:args[6]});return {meta:{changes:1}}}
 throw Error(sql);
 }}}};
const admin={id:"a"},input={title:"Reunião",message:"Amanhã às 14h",audience:"todos"};
assert.equal((await api.resolveAdminReminder(db,input)).recipients.length,3);
assert.deepEqual((await api.resolveAdminReminder(db,{...input,audience:"comissoes",targetIds:["x","y"]})).recipients.map(x=>x.id),["a","b"]);
await assert.rejects(api.resolveAdminReminder(db,{...input,audience:"usuarios",targetIds:["fake"]}),/não está mais disponível/);
const send=async (env,targets,message,key)=>{calls.push({targets,message,key});return {android:1,pc:1}};
const preview=await api.previewAdminReminder(db,input);
assert.equal(preview.details.mobile.available,1);
assert.equal(preview.details.pc.available,1);
const pcOnly=await api.previewAdminReminder(db,{...input,audience:"usuarios",targetIds:["b"]});
assert.equal(pcOnly.details.mobile.available,0);
assert.equal(pcOnly.details.pc.available,1);
const now=await api.saveAdminReminder(db,admin,input);
await api.processAdminReminders({DB:db},now.id,send);
assert.equal(rows.get(now.id).status,"enviado");
assert.equal(JSON.parse(rows.get(now.id).channel_details).mobile.available,1);
assert.deepEqual(calls[0].targets.android,["a"]);
assert.deepEqual(calls[0].targets.pc,["b"]);
assert.equal(calls[0].message.kind,"admin_reminder");
await api.processAdminReminders({DB:db},now.id,send);
assert.equal(calls.length,1,"Não envia duas vezes");
const future=new Date(Date.now()+86400000-10800000).toISOString().slice(0,16);
const scheduled=await api.saveAdminReminder(db,admin,{...input,sendAt:future});
await api.processAdminReminders({DB:db},null,send);assert.equal(calls.length,1,"Não envia antes do horário");
await api.saveAdminReminder(db,admin,{...input,title:"Editado",sendAt:future},scheduled.id);
assert.equal(rows.get(scheduled.id).title,"Editado");
await api.cancelAdminReminder(db,scheduled.id);assert.equal(rows.get(scheduled.id).status,"cancelado");
await assert.rejects(api.saveAdminReminder(db,admin,input,scheduled.id),/agendados/);
const no=await api.saveAdminReminder(db,admin,{...input,audience:"usuarios",targetIds:["c"]});
await api.processAdminReminders({DB:db},no.id,send);assert.equal(rows.get(no.id).status,"sem_dispositivos");
const partial=await api.saveAdminReminder(db,admin,input);
await api.processAdminReminders({DB:db},partial.id,async()=>({android:1,pc:0}));assert.equal(rows.get(partial.id).status,"parcial");
const failed=await api.saveAdminReminder(db,admin,input);
await api.processAdminReminders({DB:db},failed.id,async()=>({android:0,pc:0}));assert.equal(rows.get(failed.id).status,"falhou");
console.log("Lembretes administrativos: destinatários, consentimento, envio, deduplicação, agendamento, edição, cancelamento e falhas OK (sem notificação real).");

const keepScheduled=await api.saveAdminReminder(db,admin,{...input,sendAt:future});
const keepProcessing=await api.saveAdminReminder(db,admin,input);rows.get(keepProcessing.id).status="processando";
const cleared=await api.clearAdminReminderHistory(db);
assert.equal(cleared.deleted,5,"Remove somente os cinco registros finalizados");
assert.equal(rows.size,2);
assert.equal(rows.get(keepScheduled.id).status,"pendente");
assert.equal(rows.get(keepProcessing.id).status,"processando");
assert.equal((await api.clearAdminReminderHistory(db)).deleted,0);
const ui=await readFile(new URL("../app-live.js",import.meta.url),"utf8");
const statusCode=ui.slice(ui.indexOf("function adminReminderStatus("),ui.indexOf("function adminReminderChannelText("));
const statusLabel=new Function(statusCode+";return adminReminderStatus")();
assert.equal(statusLabel({status:"enviado",mobile_count:0,pc_count:1}),"Enviado");
assert.equal(statusLabel({status:"enviado",mobile_count:1,pc_count:0}),"Enviado");
assert.equal(statusLabel({status:"enviado",mobile_count:1,pc_count:1}),"Enviado");
assert.equal(statusLabel({status:"parcial"}),"Enviado parcialmente");
console.log("Limpeza do histórico: mantém agendados e em processamento; status Enviado simplificado.");
