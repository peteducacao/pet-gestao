import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {DatabaseSync} from "node:sqlite";
const sqlite=new DatabaseSync(":memory:");
sqlite.exec(`
 CREATE TABLE users(id TEXT PRIMARY KEY);
 CREATE TABLE sessions(user_id TEXT,expires_at TEXT);
 CREATE TABLE schedule_entries(id TEXT,end_date TEXT,end_time TEXT);
 CREATE TABLE personal_reminders(id TEXT PRIMARY KEY,user_id TEXT,task_id TEXT,task_stage_id TEXT,schedule_entry_id TEXT,title TEXT,message TEXT,channels TEXT,auto_delete INTEGER,recurrence TEXT,repeat_until TEXT,created_at TEXT,updated_at TEXT);
 CREATE TABLE personal_reminder_times(id TEXT PRIMARY KEY,reminder_id TEXT REFERENCES personal_reminders(id) ON DELETE CASCADE,time_local TEXT,weekday INTEGER,next_at TEXT,status TEXT,notified_at TEXT,updated_at TEXT,retry_after TEXT,attempts INTEGER DEFAULT 0);
 INSERT INTO users VALUES('owner'),('other');
 INSERT INTO sessions VALUES('owner','9999-12-31T23:59:59.999Z');
`);
sqlite.exec(await readFile(new URL("../worker/migrations/0200_personal_alarm.sql",import.meta.url),"utf8"));
const manualMigration=await readFile(new URL("../worker/migrations/0201_alarm_manual_snooze.sql",import.meta.url),"utf8");
// Simular dados já existentes antes de migrar: repetição automática, adiamento e aviso futuro.
sqlite.exec(`
 INSERT INTO personal_reminders(id,user_id,title,message,channels,auto_delete,recurrence,created_at,updated_at)
 VALUES('legacy','owner','Antigo','','{"android":true,"pc":true,"alarmMinutes":2}',1,'once','2026-12-02T05:00:00.000Z','2026-12-02T05:00:00.000Z');
 INSERT INTO personal_reminder_times(id,reminder_id,time_local,next_at,status,notified_at,updated_at,alarm_token)
 VALUES
 ('repeat','legacy','2026-12-02T02:01','2026-12-02T05:03:00.000Z','pendente','2026-12-02T05:01:10.000Z','2026-12-02T05:01:10.000Z','legacy-repeat'),
 ('snoozed','legacy','2026-12-02T02:01','2026-12-02T05:06:15.000Z','pendente','2026-12-02T05:01:10.000Z','2026-12-02T05:01:15.000Z','legacy-snoozed'),
 ('future','legacy','2026-12-02T03:00','2026-12-02T06:00:00.000Z','pendente',NULL,'2026-12-02T05:01:10.000Z',NULL);
`);
sqlite.exec(manualMigration);
const migrated=id=>sqlite.prepare("SELECT * FROM personal_reminder_times WHERE id=?").get(id);
assert.equal(migrated("repeat").next_at,null);
assert.equal(migrated("repeat").alarm_token,"legacy-repeat");
assert.equal(migrated("snoozed").next_at,"2026-12-02T05:06:15.000Z");
assert.equal(migrated("snoozed").alarm_snoozed,1);
assert.equal(migrated("future").next_at,"2026-12-02T06:00:00.000Z");
sqlite.exec("DELETE FROM personal_reminder_times; DELETE FROM personal_reminders;");
const db={prepare(sql){let args=[];return {bind(...v){args=v;return this},async first(){return sqlite.prepare(sql).get(...args)||null},async all(){return {results:sqlite.prepare(sql).all(...args)}},async run(){return {meta:{changes:Number(sqlite.prepare(sql).run(...args).changes)}}}}},async batch(statements){for(const statement of statements)await statement.run()}};
const deliveries=[];
let failDelivery=false;
globalThis.__alarmPush=async(_env,targets,message,dedupe)=>{deliveries.push({targets,message,dedupe});return {android:failDelivery?0:targets.android.length,pc:failDelivery?0:targets.pc.length,skipped:{android:0,pc:0}}};
const source=(await readFile(new URL("../worker/src/personal-reminders.js",import.meta.url),"utf8")).replace('import {pushWithoutMinuteDuplicates} from "./push-collision.js";','const pushWithoutMinuteDuplicates=globalThis.__alarmPush;');
const api=await import("data:text/javascript;base64,"+Buffer.from(source).toString("base64"));
const owner={id:"owner"},env={DB:db},future=new Date(Date.now()+3600000-10800000).toISOString().slice(0,16);
const base={title:"Teste",taskId:null,message:"",channels:{android:true,pc:true},autoDelete:true,recurrence:"once",schedules:[{at:future}]};

await assert.rejects(api.savePersonalReminder(db,owner,{...base,alarmMinutes:3}),/Intervalo/);
await assert.rejects(api.savePersonalReminder(db,owner,{...base,alarmMode:"true"}),/Modo alarme/);
const alarm=await api.savePersonalReminder(db,owner,{...base,alarmMode:true});
let slot=sqlite.prepare("SELECT * FROM personal_reminder_times WHERE reminder_id=?").get(alarm.id);
const forceDue=()=>sqlite.prepare("UPDATE personal_reminder_times SET next_at='2000-01-01T00:00:00.000Z' WHERE id=?").run(slot.id);
forceDue();await api.processPersonalReminders(env);
slot=sqlite.prepare("SELECT * FROM personal_reminder_times WHERE id=?").get(slot.id);
assert.equal(deliveries.length,1);
assert.equal(deliveries[0].message.kind,"personal_alarm");
assert.equal(deliveries[0].message.alarmToken,slot.alarm_token);
assert.equal(deliveries[0].message.alarmMinutes,undefined);
assert.equal(slot.status,"pendente");
assert.equal(slot.next_at,null,"Sem repetição após entregar.");
const list=(await api.listPersonalReminders(db,owner)).items[0];
assert.equal(list.alarmMode,true);assert.equal(list.schedules[0].alarmActive,true);
assert.equal(list.schedules[0].alarm_token,undefined);
await assert.rejects(api.personalAlarmAction(db,{id:"other"},{slotId:slot.id,action:"confirm"}),/inválida/);
await assert.rejects(api.personalAlarmAction(db,null,{slotId:slot.id,token:crypto.randomUUID(),action:"confirm"}),/inválida/);
await api.processPersonalReminders(env);assert.equal(deliveries.length,1);
await api.personalAlarmAction(db,null,{slotId:slot.id,token:slot.alarm_token,action:"snooze"});
let snoozed=sqlite.prepare("SELECT * FROM personal_reminder_times WHERE id=?").get(slot.id);
assert.ok(Date.parse(snoozed.next_at)-Date.now()>290000);
assert.notEqual(snoozed.alarm_token,slot.alarm_token);
assert.equal(snoozed.alarm_snoozed,1);
await api.processPersonalReminders(env);assert.equal(deliveries.length,1);
forceDue();await api.processPersonalReminders(env);assert.equal(deliveries.length,2);
assert.equal(sqlite.prepare("SELECT next_at FROM personal_reminder_times WHERE id=?").get(slot.id).next_at,null);
await api.personalAlarmAction(db,owner,{slotId:slot.id,action:"confirm"});
assert.equal(sqlite.prepare("SELECT * FROM personal_reminders WHERE id=?").get(alarm.id),undefined);
await api.processPersonalReminders(env);assert.equal(deliveries.length,2);
const normal=await api.savePersonalReminder(db,owner,base);
sqlite.prepare("UPDATE personal_reminder_times SET next_at='2000-01-01T00:00:00.000Z' WHERE reminder_id=?").run(normal.id);
await api.processPersonalReminders(env);
assert.equal(deliveries[2].message.kind,"personal");
assert.equal(sqlite.prepare("SELECT * FROM personal_reminders WHERE id=?").get(normal.id),undefined);
const daily=await api.savePersonalReminder(db,owner,{...base,recurrence:"daily",alarmMinutes:2,schedules:[{time:"12:00"}]});
slot=sqlite.prepare("SELECT * FROM personal_reminder_times WHERE reminder_id=?").get(daily.id);
forceDue();await api.processPersonalReminders(env);
await api.personalAlarmAction(db,owner,{slotId:slot.id,action:"confirm"});
slot=sqlite.prepare("SELECT * FROM personal_reminder_times WHERE id=?").get(slot.id);
assert.equal(slot.status,"pendente");assert.equal(slot.alarm_token,null);assert.ok(Date.parse(slot.next_at)>Date.now());
const kept=await api.savePersonalReminder(db,owner,{...base,autoDelete:false,alarmMode:true});
slot=sqlite.prepare("SELECT * FROM personal_reminder_times WHERE reminder_id=?").get(kept.id);
forceDue();await api.processPersonalReminders(env);
await api.personalAlarmAction(db,owner,{slotId:slot.id,action:"confirm"});
assert.ok(sqlite.prepare("SELECT * FROM personal_reminders WHERE id=?").get(kept.id));
assert.equal(sqlite.prepare("SELECT status FROM personal_reminder_times WHERE id=?").get(slot.id).status,"disparado");
console.log("OK: migração, modo alarme, adiamento, confirmação, titular, histórico e recorrência normal.");

const OriginalDate=globalThis.Date;
let clock=OriginalDate.parse("2026-12-02T06:00:00Z");
globalThis.Date=class extends OriginalDate{
 constructor(...args){super(...(args.length?args:[clock]));}
 static now(){return clock;}
};
try{
 sqlite.prepare("DELETE FROM personal_reminder_times").run();
 sqlite.prepare("DELETE FROM personal_reminders").run();
 // Mesmo um cliente antigo que envia intervalo de 2 minutos não volta a repetir.
 const item=await api.savePersonalReminder(db,owner,{...base,alarmMinutes:2,schedules:[{at:"2026-12-02T03:01"}]});
 const row=()=>sqlite.prepare("SELECT * FROM personal_reminder_times WHERE reminder_id=?").get(item.id);
 const start=deliveries.length;
 const run=async(time)=>{clock=OriginalDate.parse(time);await api.processPersonalReminders(env);};
 await run("2026-12-02T06:01:02Z");
 assert.equal(deliveries.length,start+1);
 const firstToken=row().alarm_token;
 assert.equal((await api.personalAlarmAction(db,null,{slotId:row().id,token:firstToken,action:"check"})).active,true);
 for(const min of ["02","03","04","05","06"])await run("2026-12-02T06:"+min+":02Z");
 assert.equal(deliveries.length,start+1,"Ignorar alerta não gera repetição.");
 clock=OriginalDate.parse("2026-12-02T06:06:15Z");
 await api.personalAlarmAction(db,null,{slotId:row().id,token:firstToken,action:"snooze"});
 assert.notEqual(row().alarm_token,firstToken);
 assert.equal((await api.personalAlarmAction(db,null,{slotId:row().id,token:firstToken,action:"check"})).active,false);
 assert.equal(row().next_at,"2026-12-02T06:11:15.000Z");
 for(const min of ["07","08","09","10","11"])await run("2026-12-02T06:"+min+":02Z");
 assert.equal(deliveries.length,start+1);
 failDelivery=true;
 await run("2026-12-02T06:12:02Z");
 assert.equal(deliveries.length,start+2,"Entrega após adiamento.");
 assert.equal(row().retry_after,"2026-12-02T06:13:00.000Z");
 failDelivery=false;
 await run("2026-12-02T06:13:03Z");
 assert.equal(deliveries.length,start+3);
 assert.equal(row().next_at,null);
 assert.equal(row().alarm_snoozed,0);
 for(const min of ["14","15","16","17","18"])await run("2026-12-02T06:"+min+":02Z");
 assert.equal(deliveries.length,start+3,"Sem novos alertas após adiamento entregue.");
 clock=OriginalDate.parse("2026-12-02T06:18:15Z");
 await api.personalAlarmAction(db,null,{slotId:row().id,token:row().alarm_token,action:"snooze"});
 await run("2026-12-02T06:23:20Z");
 assert.equal(deliveries.length,start+4,"É possível adiar de novo.");
 const finalSlot=row();
 await api.personalAlarmAction(db,null,{slotId:finalSlot.id,token:finalSlot.alarm_token,action:"confirm"});
 assert.equal((await api.personalAlarmAction(db,null,{slotId:finalSlot.id,token:finalSlot.alarm_token,action:"check"})).active,false);
 await run("2026-12-02T06:30:02Z");
 assert.equal(deliveries.length,start+4);assert.equal(row(),undefined);
 const deleted=await api.savePersonalReminder(db,owner,{...base,alarmMode:true,schedules:[{at:"2026-12-02T03:31"}]});
 await run("2026-12-02T06:31:02Z");
 const deletedSlot=sqlite.prepare("SELECT * FROM personal_reminder_times WHERE reminder_id=?").get(deleted.id);
 await api.personalAlarmAction(db,null,{slotId:deletedSlot.id,token:deletedSlot.alarm_token,action:"snooze"});
 await api.deletePersonalReminder(db,owner,deleted.id);
 assert.equal((await api.personalAlarmAction(db,null,{slotId:deletedSlot.id,token:deletedSlot.alarm_token,action:"check"})).active,false);
 await run("2026-12-02T06:37:02Z");
 assert.equal(deliveries.length,start+5,"Excluir cancela adiamentos pendentes.");
}finally{globalThis.Date=OriginalDate;failDelivery=false;}
console.log("OK: um alerta inicial, adiar repetidamente apenas por ação manual, retry de falha, confirmação e exclusão.");
