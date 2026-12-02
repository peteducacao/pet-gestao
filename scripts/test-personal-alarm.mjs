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
const db={prepare(sql){let args=[];return {bind(...v){args=v;return this},async first(){return sqlite.prepare(sql).get(...args)||null},async all(){return {results:sqlite.prepare(sql).all(...args)}},async run(){return {meta:{changes:Number(sqlite.prepare(sql).run(...args).changes)}}}}},async batch(statements){for(const statement of statements)await statement.run()}};
const deliveries=[];
globalThis.__alarmPush=async(_env,targets,message)=>{deliveries.push({targets,message});return {android:targets.android.length,pc:targets.pc.length,skipped:{android:0,pc:0}}};
const source=(await readFile(new URL("../worker/src/personal-reminders.js",import.meta.url),"utf8")).replace('import {pushWithoutMinuteDuplicates} from "./push-collision.js";','const pushWithoutMinuteDuplicates=globalThis.__alarmPush;');
const api=await import("data:text/javascript;base64,"+Buffer.from(source).toString("base64"));
const owner={id:"owner"},env={DB:db},future=new Date(Date.now()+3600000-10800000).toISOString().slice(0,16);
const base={title:"Teste",taskId:null,message:"",channels:{android:true,pc:true},autoDelete:true,recurrence:"once",schedules:[{at:future}]};
await assert.rejects(api.savePersonalReminder(db,owner,{...base,alarmMinutes:3}),/Intervalo/);
const alarm=await api.savePersonalReminder(db,owner,{...base,alarmMinutes:1});
let slot=sqlite.prepare("SELECT * FROM personal_reminder_times WHERE reminder_id=?").get(alarm.id);
const forceDue=()=>sqlite.prepare("UPDATE personal_reminder_times SET next_at='2000-01-01T00:00:00.000Z' WHERE id=?").run(slot.id);
forceDue();await api.processPersonalReminders(env);
slot=sqlite.prepare("SELECT * FROM personal_reminder_times WHERE id=?").get(slot.id);
assert.equal(deliveries.length,1);
assert.equal(deliveries[0].message.kind,"personal_alarm");
assert.equal(deliveries[0].message.alarmToken,slot.alarm_token);
assert.equal(slot.status,"pendente");
assert.ok(Date.parse(slot.next_at)>Date.now());
assert.equal(Date.parse(slot.next_at)%60000,0,"Repetição alinhada ao cron, sem atraso acumulado.");
const list=(await api.listPersonalReminders(db,owner)).items[0];
assert.equal(list.alarmMinutes,1);assert.equal(list.schedules[0].alarmActive,true);
assert.equal(list.schedules[0].alarm_token,undefined);
await assert.rejects(api.personalAlarmAction(db,{id:"other"},{slotId:slot.id,action:"confirm"}),/inválida/);
await assert.rejects(api.personalAlarmAction(db,null,{slotId:slot.id,token:crypto.randomUUID(),action:"confirm"}),/inválida/);
await api.personalAlarmAction(db,null,{slotId:slot.id,token:slot.alarm_token,action:"snooze"});
let snoozed=sqlite.prepare("SELECT * FROM personal_reminder_times WHERE id=?").get(slot.id);
assert.ok(Date.parse(snoozed.next_at)-Date.now()>290000);
assert.notEqual(snoozed.alarm_token,slot.alarm_token);
await api.processPersonalReminders(env);assert.equal(deliveries.length,1);
forceDue();await api.processPersonalReminders(env);assert.equal(deliveries.length,2);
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
console.log("Modo alarme: intervalo, repetição, adiamento, confirmação, titular e recorrência verificados.");

const kept=await api.savePersonalReminder(db,owner,{...base,autoDelete:false,alarmMinutes:1});
slot=sqlite.prepare("SELECT * FROM personal_reminder_times WHERE reminder_id=?").get(kept.id);
forceDue();await api.processPersonalReminders(env);
assert.ok(sqlite.prepare("SELECT * FROM personal_reminders WHERE id=?").get(kept.id));
await api.personalAlarmAction(db,owner,{slotId:slot.id,action:"confirm"});
assert.ok(sqlite.prepare("SELECT * FROM personal_reminders WHERE id=?").get(kept.id));
assert.equal(sqlite.prepare("SELECT status FROM personal_reminder_times WHERE id=?").get(slot.id).status,"disparado");
console.log("Confirmação sem exclusão automática preserva o histórico.");

const tick=Date.parse("2026-12-02T05:10:47.891Z");
for(const minutes of [1,2,5,10,15,30]){
 assert.equal(api.nextAlarmMinute(minutes,tick),new Date(Date.parse("2026-12-02T05:10:00Z")+minutes*60000).toISOString());
}
assert.equal(api.nextAlarmMinute(1,tick),"2026-12-02T05:11:00.000Z");
// Sem clicar em adiar ou confirmar: três execuções de cron consecutivas.
const originalNow=Date.now,OriginalDate=globalThis.Date;
let clock=Date.parse("2026-12-02T05:10:32.000Z");
globalThis.Date=class extends OriginalDate{
 constructor(...args){super(...(args.length?args:[clock]));}
 static now(){return clock;}
};
try{
 sqlite.prepare("DELETE FROM personal_reminders").run();
 const item=await api.savePersonalReminder(db,owner,{...base,schedules:[{at:"2026-12-02T02:11"}],alarmMinutes:1});
 const initial=deliveries.length;
 for(const time of ["2026-12-02T05:11:37Z","2026-12-02T05:12:04Z","2026-12-02T05:13:21Z"]){
  clock=OriginalDate.parse(time);
  await api.processPersonalReminders(env);
 }
 assert.equal(deliveries.length-initial,3,"Um envio a cada minuto mesmo com variação do horário de execução.");
 const row=sqlite.prepare("SELECT next_at FROM personal_reminder_times WHERE reminder_id=?").get(item.id);
 assert.equal(row.next_at,"2026-12-02T05:14:00.000Z");
}finally{globalThis.Date=OriginalDate;}
console.log("Repetições consecutivas sem confirmação ou adiamento verificadas.");
