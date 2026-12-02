// PET Gestão — alarmes pessoais; somente o titular acessa e programa seus avisos.
// Datas civis calculadas para Sergipe (UTC-3). Reprocessamentos não repetem horários concluídos.
import {pushWithoutMinuteDuplicates} from "./push-collision.js";
const now=()=>new Date().toISOString();
// O cron executa a cada minuto. Usar o início do minuto evita perder a próxima execução por milissegundos de diferença.
export function nextAlarmMinute(minutes,instant=Date.now()){
 return new Date((Math.floor(instant/60000)+minutes)*60000).toISOString();
}
const asJson=(v,f)=>{try{return JSON.parse(v||"")}catch{return f}};
const isAlarm=channels=>channels.alarmMode===true||Number(channels.alarmMinutes||0)>0;
const fail=(message,status=400)=>{const e=new Error(message);e.status=status;throw e};
const DATE=/^\d{4}-\d{2}-\d{2}$/, TIME=/^([01]\d|2[0-3]):[0-5]\d$/;
const localDate=()=>new Date(Date.now()-3*3600000).toISOString().slice(0,10);
const localStamp=ms=>new Date(ms-3*3600000).toISOString().slice(0,16);
const asInstant=(date,time)=>{
 if(!DATE.test(date)||!TIME.test(time))return null;
 const n=Date.parse(date+"T"+time+":00-03:00");
 return Number.isFinite(n)&&localStamp(n)===date+"T"+time?new Date(n).toISOString():null;
};
const plusDays=(date,days)=>new Date(Date.parse(date+"T12:00:00Z")+days*86400000).toISOString().slice(0,10);
function nextTime(mode,time,weekday,start=Date.now()){
 const today=localDate();
 for(let days=0;days<9;days++){
  const date=plusDays(today,days),dow=new Date(date+"T12:00:00Z").getUTCDay();
  if(mode==="weekly"&&dow!==weekday)continue;
  const result=asInstant(date,time);
  if(result&&Date.parse(result)>start)return result;
 }
 return null;
}
async function mine(db,taskId,userId){
 const task=await db.prepare("SELECT id,title,archived_at,assignee_ids,commission_ids,user_done,commission_done,assignment_scope,deadlines FROM tasks WHERE id=?").bind(taskId).first();
 if(!task||task.archived_at)return null;
 const personal=asJson(task.assignee_ids,[]).includes(userId)&&!asJson(task.user_done,{})[userId];
 const commissionIds=asJson(task.commission_ids,[]);
 let commission=false;
 if(commissionIds.length){
  const members=(await db.prepare("SELECT commission_id FROM commission_members WHERE user_id=?").bind(userId).all()).results;
  commission=members.some(m=>commissionIds.includes(m.commission_id)&&!asJson(task.commission_done,{})[m.commission_id]);
 }
 if(!personal&&!commission)return null;
 const reviewed=await db.prepare("SELECT 1 AS yes FROM task_tutor_reviews WHERE task_id=? AND user_id=?").bind(taskId,userId).first();
 const role=await db.prepare("SELECT role,role_override FROM users WHERE id=?").bind(userId).first();
 if((role?.role_override||role?.role)==="tutor"&&reviewed)return null;
 return task;
}
// Apenas etapas ainda existentes, não concluídas e atribuídas ao titular
// (ou sem responsável individual definido) podem originar um lembrete.
function eligibleTaskStage(task,userId,stageId){
 if(!stageId)return null;
 const stage=asJson(task?.deadlines,[]).find(s=>String(s?.id||"")===String(stageId));
 if(!stage||!stage.dueAt||stage.completedAt)return null;
 const owners=Array.isArray(stage.assigneeIds)?stage.assigneeIds:[];
 if(owners.length&&!owners.some(owner=>String(owner)===String(userId)))return null;
 return stage;
}
export async function prunePersonalReminders(db,taskId=null){
 // Alarmes de atividades institucionais terminadas são removidos automaticamente.
 // Demandas mantêm suas regras próprias de conclusão e atraso.
 if(!taskId){
  const today=localDate(),hour=localStamp(Date.now()).slice(11);
  await db.prepare("DELETE FROM personal_reminders WHERE schedule_entry_id IN (SELECT id FROM schedule_entries WHERE end_date<? OR (end_date=? AND end_time IS NOT NULL AND end_time<=?))").bind(today,today,hour).run();
 }
 const query=taskId?"SELECT id,task_id,task_stage_id,user_id FROM personal_reminders WHERE task_id=?":"SELECT id,task_id,task_stage_id,user_id FROM personal_reminders WHERE task_id IS NOT NULL LIMIT 1000";
 const rows=(await (taskId?db.prepare(query).bind(taskId):db.prepare(query)).all()).results;
 for(const r of rows){
  const task=await mine(db,r.task_id,r.user_id);
  if(!task||(r.task_stage_id&&!eligibleTaskStage(task,r.user_id,r.task_stage_id)))
   await db.prepare("DELETE FROM personal_reminders WHERE id=?").bind(r.id).run();
 }
}
export async function listPersonalReminders(db,user){
 await prunePersonalReminders(db);
 const rows=(await db.prepare("SELECT id,task_id,task_stage_id,schedule_entry_id,title,message,channels,auto_delete,recurrence,repeat_until,created_at FROM personal_reminders WHERE user_id=? ORDER BY created_at DESC LIMIT 100").bind(user.id).all()).results;
 const reminders=[];
 for(const r of rows){
  const slots=(await db.prepare("SELECT id,time_local,weekday,next_at,status,notified_at,alarm_token FROM personal_reminder_times WHERE reminder_id=? ORDER BY next_at,time_local").bind(r.id).all()).results;
  reminders.push({id:r.id,taskId:r.task_id,taskStageId:r.task_stage_id||null,scheduleEntryId:r.schedule_entry_id,title:r.title,message:r.message,channels:asJson(r.channels,{}),autoDelete:!!r.auto_delete,alarmMode:isAlarm(asJson(r.channels,{})),alarmMinutes:isAlarm(asJson(r.channels,{}))?1:0,recurrence:r.recurrence,repeatUntil:r.repeat_until,schedules:slots.map(x=>({id:x.id,at:x.time_local,weekday:x.weekday,nextAt:x.next_at,status:x.status,notifiedAt:x.notified_at,alarmActive:!!x.alarm_token}))});
 }
 return {items:reminders};
}
export async function savePersonalReminder(db,user,input,id=null){
 if(!input||typeof input!=="object")fail("Lembrete inválido.");
 const current=id?await db.prepare("SELECT id,schedule_entry_id,task_stage_id FROM personal_reminders WHERE id=? AND user_id=?").bind(id,user.id).first():null;
 if(id&&!current)fail("Lembrete não encontrado.",404);
 const count=await db.prepare("SELECT COUNT(*) AS n FROM personal_reminders WHERE user_id=?").bind(user.id).first();
 if(!id&&count.n>=60)fail("Limite de 60 lembretes pessoais atingido.");
 const taskId=input.taskId===null||input.taskId===""?null:String(input.taskId||"");
 // `null` explícito desvincula um aviso do Cronograma (inclusive registros antigos).
 const scheduleEntryId=input.scheduleEntryId===undefined?(current?.schedule_entry_id||null):
  (input.scheduleEntryId?String(input.scheduleEntryId):null);
 let schedule=null;
 if(scheduleEntryId){
  if(taskId)fail("Selecione uma atividade ou uma demanda, não ambas.");
  schedule=await db.prepare("SELECT id,title,end_date,end_time FROM schedule_entries WHERE id=?").bind(scheduleEntryId).first();
  if(!schedule)fail("Atividade do cronograma não encontrada.",404);
  const end=Date.parse(schedule.end_date+"T"+(TIME.test(String(schedule.end_time||""))?schedule.end_time+":00":"23:59:59")+"-03:00");
  if(!Number.isFinite(end)||end<=Date.now())fail("Esta atividade já terminou e não aceita novos lembretes.",409);
 }

 let task=null;
 if(taskId){task=await mine(db,taskId,user.id);if(!task)fail("Selecione uma demanda que ainda seja sua pendência.",403);}
 const rawStage=input.taskStageId===undefined&&id?current?.task_stage_id:input.taskStageId;
 const taskStageId=rawStage?String(rawStage):null;
 if(taskStageId&&(!taskId||taskStageId.length>120))fail("Selecione a etapa de uma demanda válida.");
 const stage=taskStageId?eligibleTaskStage(task,user.id,taskStageId):null;
 if(taskStageId&&!stage)fail("Etapa indisponível ou atribuída a outra pessoa.",403);
 const title=String(schedule?.title||(stage?task.title+" · "+stage.label:input.title||task?.title||"")).trim().slice(0,120);
 if(!title)fail("Informe o título do lembrete pessoal.");
 const message=String(input.message||"").trim().slice(0,200);
 const requestedChannels=input.channels;
 if(!requestedChannels||typeof requestedChannels!=="object"||["android","pc"].some(k=>typeof requestedChannels[k]!=="boolean"))
  fail("Escolha celular e/ou PC para o lembrete.");
 // E-mail não é um canal disponível nos alarmes pessoais, mesmo em registros antigos.
 const legacyInterval=input.alarmMinutes===undefined?0:input.alarmMinutes;
 if(![0,1,2,5,10,15,30].includes(legacyInterval))fail("Intervalo do modo alarme inválido.");
 if(input.alarmMode!==undefined&&typeof input.alarmMode!=="boolean")fail("Modo alarme inválido.");
 const alarmMode=input.alarmMode??(legacyInterval>0);
 const channels={email:false,android:requestedChannels.android,pc:requestedChannels.pc,...(alarmMode?{alarmMode:true}:{})};
 if(!channels.android&&!channels.pc)fail("Ative o celular ou o PC para receber o lembrete.");
 if(typeof input.autoDelete!=="boolean")fail("Escolha se deseja excluir o lembrete após notificar.");
 const autoDelete=scheduleEntryId?true:input.autoDelete;
 const recurrence=String(input.recurrence||"once");
 if(!["once","daily","weekly"].includes(recurrence))fail("Repetição inválida.");
 if(scheduleEntryId&&recurrence!=="once")fail("Lembretes de atividades do cronograma são pontuais.");
 const repeatUntil=input.repeatUntil?String(input.repeatUntil):null;
 if(repeatUntil&&(!DATE.test(repeatUntil)||repeatUntil<localDate()))fail("Data final da repetição inválida.");
 const schedules=input.schedules;
 if(!Array.isArray(schedules)||!schedules.length||schedules.length>20)fail("Informe de 1 a 20 horários.");
 const slots=[],keys=new Set();
 for(const item of schedules){
  let time,weekday=null,due,display;
  if(recurrence==="once"){
   if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(item?.at||""))fail("Data e horário inválidos.");
   const date=item.at.slice(0,10);time=item.at.slice(11);
   due=asInstant(date,time);
   if(!due||Date.parse(due)<=Date.now())fail("Escolha horários futuros para os lembretes.");
   if(schedule&&Date.parse(due)>Date.parse(schedule.end_date+"T"+(TIME.test(String(schedule.end_time||""))?schedule.end_time+":00":"23:59:59")+"-03:00"))fail("O lembrete precisa acontecer antes do fim da atividade.");
   display=item.at;
  }else{
   time=String(item?.time||"");
   if(!TIME.test(time))fail("Horário da repetição inválido.");
   if(recurrence==="weekly"){
    weekday=Number(item.weekday);
    if(!Number.isInteger(weekday)||weekday<0||weekday>6)fail("Dia da semana inválido.");
   }
   due=nextTime(recurrence,time,weekday);
   display=time;
   if(repeatUntil&&due&&localStamp(Date.parse(due)).slice(0,10)>repeatUntil)fail("A repetição termina antes do próximo aviso.");
  }
  const unique=recurrence+"|"+display+"|"+weekday;
  if(keys.has(unique))fail("O mesmo dia e horário foi incluído duas vezes.");
  keys.add(unique);
  slots.push({id:crypto.randomUUID(),display,weekday,due});
 }
 const reminderId=id||crypto.randomUUID(),stamp=now();
 const statements=[];
 if(id){
  const processing=await db.prepare("SELECT 1 AS yes FROM personal_reminder_times WHERE reminder_id=? AND status='processando' LIMIT 1").bind(id).first();
  if(processing)fail("Um aviso está sendo enviado. Atualize a página antes de editar.",409);
  statements.push(db.prepare("UPDATE personal_reminders SET task_id=?,schedule_entry_id=?,title=?,message=?,channels=?,auto_delete=?,recurrence=?,repeat_until=?,updated_at=?,task_stage_id=? WHERE id=? AND user_id=?")
   .bind(taskId,scheduleEntryId,title,message,JSON.stringify(channels),+autoDelete,recurrence,repeatUntil,stamp,taskStageId,id,user.id));
  statements.push(db.prepare("DELETE FROM personal_reminder_times WHERE reminder_id=?").bind(id));
 }else{
  statements.push(db.prepare("INSERT INTO personal_reminders(id,user_id,task_id,schedule_entry_id,title,message,channels,auto_delete,recurrence,repeat_until,created_at,updated_at,task_stage_id) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)")
   .bind(reminderId,user.id,taskId,scheduleEntryId,title,message,JSON.stringify(channels),+autoDelete,recurrence,repeatUntil,stamp,stamp,taskStageId));
 }
 for(const slot of slots)statements.push(db.prepare("INSERT INTO personal_reminder_times(id,reminder_id,time_local,weekday,next_at,status,updated_at) VALUES(?,?,?,?,?,'pendente',?)")
  .bind(slot.id,reminderId,slot.display,slot.weekday,slot.due,stamp));
 await db.batch(statements);
 return {ok:true,id:reminderId};
}
export async function deletePersonalReminder(db,user,id){
 const result=await db.prepare("DELETE FROM personal_reminders WHERE id=? AND user_id=?").bind(id,user.id).run();
 if(!result.meta?.changes)fail("Lembrete não encontrado.",404);
 return {ok:true};
}
// Uma confirmação encerra somente a ocorrência atual, preservando recorrências.
async function finishReminderSlot(db,slot){
   if(slot.recurrence==="once"){
    if(slot.auto_delete){
     await db.prepare("DELETE FROM personal_reminder_times WHERE id=?").bind(slot.id).run();
     const left=await db.prepare("SELECT 1 AS yes FROM personal_reminder_times WHERE reminder_id=? LIMIT 1").bind(slot.parent_id).first();
     if(!left)await db.prepare("DELETE FROM personal_reminders WHERE id=?").bind(slot.parent_id).run();
    }else await db.prepare("UPDATE personal_reminder_times SET status='disparado',next_at=NULL,alarm_token=NULL,alarm_snoozed=0,notified_at=?,updated_at=? WHERE id=?").bind(now(),now(),slot.id).run();
   }else{
    const next=nextTime(slot.recurrence,slot.time_local,slot.weekday,Date.now()+60000);
    const ended=!next||(slot.repeat_until&&localStamp(Date.parse(next)).slice(0,10)>slot.repeat_until);
    if(ended){
     if(slot.auto_delete)await db.prepare("DELETE FROM personal_reminder_times WHERE id=?").bind(slot.id).run();
     else await db.prepare("UPDATE personal_reminder_times SET status='disparado',next_at=NULL,alarm_token=NULL,alarm_snoozed=0,notified_at=?,updated_at=? WHERE id=?").bind(now(),now(),slot.id).run();
     if(slot.auto_delete){
      const left=await db.prepare("SELECT 1 AS yes FROM personal_reminder_times WHERE reminder_id=? LIMIT 1").bind(slot.parent_id).first();
      if(!left)await db.prepare("DELETE FROM personal_reminders WHERE id=?").bind(slot.parent_id).run();
     }
    }else await db.prepare("UPDATE personal_reminder_times SET status='pendente',next_at=?,retry_after=NULL,alarm_token=NULL,alarm_snoozed=0,notified_at=?,updated_at=? WHERE id=?").bind(next,now(),now(),slot.id).run();
   }
}
export async function personalAlarmAction(db,user,input){
 const action=input?.action,slotId=String(input?.slotId||""),token=String(input?.token||"");
 if(!["confirm","snooze","check"].includes(action)||! /^[a-f0-9-]{36}$/i.test(slotId))fail("Ação inválida.");
 // Validação de entrega antes de exibir: mensagens enfileiradas não podem ressuscitar
 // lembretes excluídos, confirmados ou adiados. Não expõe título nem dados pessoais.
 if(action==="check"){
  if(!/^[a-f0-9-]{36}$/i.test(token))return {active:false};
  const active=await db.prepare("SELECT 1 AS yes FROM personal_reminder_times t JOIN personal_reminders r ON r.id=t.reminder_id WHERE t.id=? AND t.alarm_token=? AND t.status IN ('pendente','processando') AND EXISTS (SELECT 1 FROM sessions s WHERE s.user_id=r.user_id AND s.expires_at>?)").bind(slotId,token,now()).first();
  return {active:!!active};
 }
 if(!user&&!/^[a-f0-9-]{36}$/i.test(token))fail("Ação inválida.",403);
 const row=await db.prepare("SELECT t.*,r.user_id,r.recurrence,r.repeat_until,r.auto_delete,r.id AS parent_id FROM personal_reminder_times t JOIN personal_reminders r ON r.id=t.reminder_id WHERE t.id=?").bind(slotId).first();
 if(!row) return {ok:true,alreadyFinished:true};
 if(user&&row.user_id!==user.id)fail("Ação inválida.",403);
 if(!row.alarm_token)return {ok:true,alreadyFinished:true};
 if(!user&&row.alarm_token!==token)fail("Ação inválida ou expirada.",403);
 if(!user&&!await db.prepare("SELECT 1 AS yes FROM sessions WHERE user_id=? AND expires_at>? LIMIT 1").bind(row.user_id,now()).first())fail("Sessão encerrada.",403);
 if(row.status!=="pendente")fail("O aviso está sendo enviado. Tente novamente.",409);
 const claim=await db.prepare("UPDATE personal_reminder_times SET status='processando',updated_at=? WHERE id=? AND status='pendente' AND alarm_token=?").bind(now(),slotId,row.alarm_token).run();
 if(!claim.meta?.changes)fail("Ação já processada. Atualize a página.",409);
 try{
  if(action==="snooze"){
   await db.prepare("UPDATE personal_reminder_times SET status='pendente',next_at=?,retry_after=NULL,alarm_token=?,alarm_snoozed=1,attempts=0,updated_at=? WHERE id=? AND status='processando'").bind(new Date(Date.now()+300000).toISOString(),crypto.randomUUID(),now(),slotId).run();
  }else await finishReminderSlot(db,row);
 }catch(error){
  await db.prepare("UPDATE personal_reminder_times SET status='pendente',updated_at=? WHERE id=? AND status='processando'").bind(now(),slotId).run().catch(()=>{});
  throw error;
 }
 return {ok:true};
}
export async function processPersonalReminders(env){
 const db=env.DB;
 await prunePersonalReminders(db);
 // Recuperar uma execução interrompida após 15 minutos, sem prender alarmes para sempre.
 await db.prepare("UPDATE personal_reminder_times SET status='pendente' WHERE status='processando' AND updated_at<?").bind(new Date(Date.now()-900000).toISOString()).run();
 // Há uma única cobrança por horário. Cron concorrente não pode ocupar a mesma linha.
 const pending=(await db.prepare("SELECT t.*,r.user_id,r.task_id,r.task_stage_id,r.schedule_entry_id,r.title,r.message,r.channels,r.auto_delete,r.recurrence,r.repeat_until,r.id AS parent_id FROM personal_reminder_times t JOIN personal_reminders r ON r.id=t.reminder_id JOIN users u ON u.id=r.user_id WHERE t.status='pendente' AND (t.alarm_token IS NULL OR t.notified_at IS NULL OR t.alarm_snoozed=1) AND t.next_at<=? AND (t.retry_after IS NULL OR t.retry_after<=?) ORDER BY t.next_at LIMIT 20").bind(now(),now()).all()).results;
 for(const slot of pending){
  const claim=await db.prepare("UPDATE personal_reminder_times SET status='processando',attempts=attempts+1,updated_at=? WHERE id=? AND status='pendente' AND next_at=? AND (retry_after IS NULL OR retry_after<=?)").bind(now(),slot.id,slot.next_at,now()).run();
  if(!claim.meta?.changes)continue;
  try{
   const stillOwned=await db.prepare("SELECT id FROM personal_reminders WHERE id=? AND user_id=?").bind(slot.parent_id,slot.user_id).first();
   if(!stillOwned)continue;
   // Não entregar caso a pessoa conclua sua parte entre a consulta e o envio.
   const linkedTask=slot.task_id?await mine(db,slot.task_id,slot.user_id):null;
   if(slot.task_id&&(!linkedTask||
     (slot.task_stage_id&&!eligibleTaskStage(linkedTask,slot.user_id,slot.task_stage_id)))){
    await db.prepare("DELETE FROM personal_reminders WHERE id=?").bind(slot.parent_id).run();continue;
   }
   const channels=asJson(slot.channels,{}),alarmMode=isAlarm(channels);
   let alarmToken=slot.alarm_token;
   if(alarmMode&&!alarmToken){
    alarmToken=crypto.randomUUID();
    await db.prepare("UPDATE personal_reminder_times SET alarm_token=?,notified_at=NULL WHERE id=? AND status='processando'").bind(alarmToken,slot.id).run();
   }
   const title=alarmMode?slot.title.slice(0,90):"PET Gestão • "+slot.title.slice(0,70);
   const message=slot.message||"Lembrete: "+slot.title+". Confira suas atividades no PET Gestão.";
   const route=alarmMode?"/meus-lembretes":slot.task_id?"/atividade/"+slot.task_id:slot.schedule_entry_id?"/cronograma":"/meus-lembretes";
   const results={android:0,pc:0,skipped:{android:0,pc:0}};
   if(channels.android||channels.pc){
    const push=await pushWithoutMinuteDuplicates(env,{
     android:channels.android?[slot.user_id]:[],pc:channels.pc?[slot.user_id]:[]
    },{title,body:message.slice(0,220),route,kind:alarmMode?"personal_alarm":"personal",taskId:alarmMode?slot.id:(slot.task_id||slot.parent_id),noticeId:slot.id,...(alarmMode?{alarmToken,slotId:slot.id,alarmSentAt:String(Date.now())}:{})},
    "personal|"+slot.id+"|"+slot.next_at+(alarmMode?"|"+alarmToken+"|"+Math.floor(Date.now()/60000):""));
    Object.assign(results,push);
   }
   // Colisão no mesmo minuto já implica que houve uma notificação aceita.
   const success=results.android>0||results.pc>0||results.skipped.android>0||results.skipped.pc>0;
   if(!success){
    // Sem dispositivo conectado ou falha temporária: manter e tentar novamente.
    // Não usar Gmail para alarmes pessoais.
    await db.prepare("UPDATE personal_reminder_times SET status='pendente',retry_after=?,updated_at=? WHERE id=? AND status='processando'").bind(alarmMode?nextAlarmMinute(1):new Date(Date.now()+Math.min(360,10*Math.max(1,slot.attempts+1))*60000).toISOString(),now(),slot.id).run();
    continue;
   }
   if(alarmMode){
    await db.prepare("UPDATE personal_reminder_times SET status='pendente',next_at=NULL,retry_after=NULL,alarm_snoozed=0,attempts=0,notified_at=?,updated_at=? WHERE id=? AND status='processando'").bind(now(),now(),slot.id).run();
   }else await finishReminderSlot(db,slot);
  }catch(error){
   console.error("PET Gestão — falha no lembrete pessoal:",String(error?.message||error).slice(0,150));
   await db.prepare("UPDATE personal_reminder_times SET status='pendente',retry_after=?,updated_at=? WHERE id=? AND status='processando'").bind(isAlarm(asJson(slot.channels,{}))?nextAlarmMinute(1):new Date(Date.now()+600000).toISOString(),now(),slot.id).run().catch(()=>{});
  }
 }
}
