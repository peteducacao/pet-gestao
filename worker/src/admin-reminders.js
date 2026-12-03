// Lembretes institucionais: fila independente de Gmail e alarmes pessoais.
import {pushNotificationToChannels} from "./push.js";
const stamp=()=>new Date().toISOString();
const fail=(message,status=400)=>{const e=new Error(message);e.status=status;throw e};
const unique=v=>[...new Set((Array.isArray(v)?v:[]).map(String).filter(Boolean))];
const clean=(v,max)=>String(v??"").trim().slice(0,max);
const parse=v=>{try{return JSON.parse(v)}catch{return []}};
const chunks=(a,n=50)=>Array.from({length:Math.ceil(a.length/n)},(_,i)=>a.slice(i*n,i*n+n));
export function reminderDate(value,instant=Date.now()){
 if(!value)return new Date(instant).toISOString();
 const local=String(value);
 if(!/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d$/.test(local))fail("Informe data e horário válidos (Sergipe).");
 const ms=Date.parse(local+":00-03:00");
 if(!Number.isFinite(ms)||new Date(ms-10800000).toISOString().slice(0,16)!==local||ms<=instant)fail("Escolha um horário futuro válido.");
 return new Date(ms).toISOString();
}
export async function resolveAdminReminder(db,input){
 const audience=input.audience;
 if(!["todos","comissoes","usuarios"].includes(audience))fail("Destinatários inválidos.");
 const title=clean(input.title,90),message=clean(input.message,220);
 if(!title||!message)fail("Informe título e mensagem.");
 const targetIds=audience==="todos"?[]:unique(input.targetIds);
 if(audience!=="todos"&&!targetIds.length)fail("Selecione pelo menos um destinatário.");
 const all=(await db.prepare("SELECT id,name FROM users ORDER BY name").all()).results;
 let selected;
 if(audience==="todos")selected=all;
 else if(audience==="usuarios"){
  selected=all.filter(u=>targetIds.includes(u.id));
  if(selected.length!==targetIds.length)fail("Um usuário selecionado não está mais disponível.");
 }else{
  const commissions=(await db.prepare("SELECT id FROM commissions").all()).results;
  if(targetIds.some(id=>!commissions.some(c=>c.id===id)))fail("Uma comissão selecionada não está mais disponível.");
  const members=(await db.prepare("SELECT commission_id,user_id FROM commission_members").all()).results;
  const ids=new Set(members.filter(m=>targetIds.includes(m.commission_id)).map(m=>m.user_id));
  selected=all.filter(u=>ids.has(u.id));
 }
 if(!selected.length)fail("Nenhum destinatário encontrado.");
 return {audience,targetIds,recipients:selected.map(u=>({id:u.id,name:u.name})),title,message,scheduledAt:reminderDate(input.sendAt)};
}
export async function listAdminReminders(db){
 const rows=(await db.prepare("SELECT * FROM admin_reminders ORDER BY created_at DESC LIMIT 200").all()).results;
 return {items:rows.map(r=>({...r,targetIds:parse(r.target_ids),recipients:parse(r.recipients),channelDetails:r.channel_details?parse(r.channel_details):null}))};
}
export async function saveAdminReminder(db,user,input,id=null){
 const item=await resolveAdminReminder(db,input),now=stamp();
 const values=[item.audience,JSON.stringify(item.targetIds),JSON.stringify(item.recipients),item.title,item.message,item.scheduledAt];
 if(id){
  const changed=await db.prepare("UPDATE admin_reminders SET audience=?,target_ids=?,recipients=?,title=?,message=?,scheduled_at=?,updated_at=? WHERE id=? AND status='pendente' AND scheduled_at>?").bind(...values,now,id,now).run();
  if(!changed.meta?.changes)fail("Apenas lembretes ainda agendados podem ser editados.",409);
 }else{
  id=crypto.randomUUID();
  await db.prepare("INSERT INTO admin_reminders(id,creator_id,audience,target_ids,recipients,title,message,scheduled_at,created_at,updated_at,status) VALUES(?,?,?,?,?,?,?,?,?,?,'pendente')").bind(id,user.id,...values,now,now).run();
 }
 return {ok:true,id,scheduledAt:item.scheduledAt,recipientCount:item.recipients.length};
}
export async function clearAdminReminderHistory(db){
 // Nunca apagar lembretes agendados ou em processamento.
 const result=await db.prepare("DELETE FROM admin_reminders WHERE status IN ('enviado','parcial','falhou','cancelado','sem_dispositivos')").run();
 return {ok:true,deleted:Number(result.meta?.changes||0)};
}
export async function cancelAdminReminder(db,id){
 const now=stamp(),changed=await db.prepare("UPDATE admin_reminders SET status='cancelado',updated_at=? WHERE id=? AND status='pendente'").bind(now,id).run();
 if(!changed.meta?.changes)fail("Este lembrete já foi processado ou cancelado.",409);
 return {ok:true};
}
// Usa consentimento existente para avisos institucionais (não o aniversário ou e-mail).
// A inscrição e a sessão válidas são verificadas novamente pelos provedores.
export async function adminReminderTargets(db,ids,now){
 if(!ids.length)return {android:[],pc:[],expected:0,eligible:0};
 const slots=ids.map(()=>"?").join(",");
 const rows=(await db.prepare("SELECT u.id,MAX(COALESCE(p.android_enabled,0)) AS mobile,MAX(COALESCE(p.pc_enabled,0)) AS pc FROM users u LEFT JOIN notification_preferences p ON p.user_id=u.id AND p.kind!='birthday' WHERE u.id IN ("+slots+") AND u.must_change_password=0 GROUP BY u.id").bind(...ids).all()).results;
 const mobile=rows.filter(r=>Number(r.mobile)===1).map(r=>r.id),pc=rows.filter(r=>Number(r.pc)===1).map(r=>r.id);
 const count=async (channel,targets)=>{
  if(!targets.length)return 0;
  const q=targets.map(()=>"?").join(",");
  const sql=channel==="native"?"SELECT COUNT(*) AS total FROM push_devices d JOIN sessions s ON s.token_hash=d.session_hash AND s.user_id=d.user_id WHERE s.expires_at>? AND d.user_id IN ("+q+")":"SELECT COUNT(*) AS total FROM web_push_subscriptions d JOIN sessions s ON s.token_hash=d.session_hash AND s.user_id=d.user_id WHERE s.expires_at>? AND d.platform=? AND d.user_id IN ("+q+")";
  const row=await db.prepare(sql).bind(now,...(channel==="native"?[]:[channel]),...targets).first();
  return Number(row?.total||0);
 };
 const [native,ios,desktop,allNative,allIos,allPc]=await Promise.all([count("native",mobile),count("ios",mobile),count("pc",pc),count("native",ids),count("ios",ids),count("pc",ids)]);
 return {android:mobile,pc,expected:native+ios+desktop,eligible:new Set([...mobile,...pc]).size,details:{mobile:{registered:allNative+allIos,enabled:mobile.length,available:native+ios},pc:{registered:allPc,enabled:pc.length,available:desktop}}};
}
function blankDetails(){return {mobile:{registered:0,enabled:0,available:0},pc:{registered:0,enabled:0,available:0}}}
function addDetails(total,part){for(const channel of ["mobile","pc"])for(const key of ["registered","enabled","available"])total[channel][key]+=part[channel][key];}
export async function previewAdminReminder(db,input){
 const item=await resolveAdminReminder(db,input),details=blankDetails();
 for(const ids of chunks(item.recipients.map(x=>x.id)))addDetails(details,(await adminReminderTargets(db,ids,stamp())).details);
 return {recipientCount:item.recipients.length,details};
}
export async function processAdminReminders(env,onlyId=null,send=pushNotificationToChannels){
 const db=env.DB,now=stamp();
 // Após interrupção, não repetir automaticamente um envio de resultado incerto.
 await db.prepare("UPDATE admin_reminders SET status='falhou',error_message='Envio interrompido; confira antes de enviar novamente.',updated_at=? WHERE status='processando' AND updated_at<?").bind(now,new Date(Date.now()-900000).toISOString()).run();
 const sql="SELECT * FROM admin_reminders WHERE status='pendente' AND scheduled_at<=?"+(onlyId?" AND id=?":"")+" ORDER BY scheduled_at LIMIT 5";
 const list=(await db.prepare(sql).bind(now,...(onlyId?[onlyId]:[])).all()).results;
 for(const item of list){
  const claim=await db.prepare("UPDATE admin_reminders SET status='processando',updated_at=? WHERE id=? AND status='pendente' AND updated_at=? AND scheduled_at<=?").bind(stamp(),item.id,item.updated_at,now).run();
  if(!claim.meta?.changes)continue;
  let mobile=0,pc=0,expected=0,eligible=0,error=null;const details=blankDetails();
  try{
   for(const ids of chunks(unique(parse(item.recipients).map(x=>x.id)))){
    const targets=await adminReminderTargets(db,ids,stamp());
    expected+=targets.expected;eligible+=targets.eligible;addDetails(details,targets.details);
    if(!targets.expected)continue;
    const result=await send(env,targets,{title:item.title,body:item.message,route:"/inicio",kind:"admin_reminder",taskId:item.id,noticeId:item.id},"admin-reminder|"+item.id);
    mobile+=Number(result.android||0);pc+=Number(result.pc||0);
   }
  }catch(e){error="Envio interrompido; alguns dispositivos podem ter recebido o aviso.";console.error("PET Gestão — lembrete administrativo:",String(e?.message||e).slice(0,150))}
  const total=mobile+pc,status=error?(total?"parcial":"falhou"):!expected?"sem_dispositivos":!total?"falhou":total<expected?"parcial":"enviado";
  if(!error&&status==="falhou")error="Nenhum dispositivo aceitou a notificação.";
  if(!error&&status==="parcial")error="Parte dos dispositivos não aceitou a notificação.";
  await db.prepare("UPDATE admin_reminders SET status=?,mobile_count=?,pc_count=?,expected_count=?,eligible_count=?,error_message=?,sent_at=?,updated_at=?,channel_details=? WHERE id=? AND status='processando'").bind(status,mobile,pc,expected,eligible,error,stamp(),stamp(),JSON.stringify(details),item.id).run();
 }
}
