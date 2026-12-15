import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import worker from "../worker/src/index.js";
const sqlite=new DatabaseSync(":memory:");
sqlite.exec(`
 CREATE TABLE users(id TEXT PRIMARY KEY,email TEXT,pass_hash TEXT,pass_salt TEXT,must_change_password INTEGER DEFAULT 0,updated_at TEXT,role TEXT,role_override TEXT,created_at TEXT);
 CREATE TABLE sessions(token_hash TEXT PRIMARY KEY,user_id TEXT,expires_at TEXT,admin_scope INTEGER);
 CREATE TABLE password_resets(token_hash TEXT PRIMARY KEY,user_id TEXT,expires_at TEXT,created_at TEXT,used_at TEXT);
 CREATE TABLE email_queue(id TEXT PRIMARY KEY,creator_id TEXT,kind TEXT,recipient_emails TEXT,subject TEXT,body TEXT,scheduled_at TEXT,status TEXT,created_at TEXT,task_id TEXT,attempts INTEGER DEFAULT 0,error_message TEXT,sent_at TEXT);
`);
const db={prepare(sql){let args=[];return{bind(...p){args=p;return this},async first(){return sqlite.prepare(sql).get(...args)||null},async all(){return{results:sqlite.prepare(sql).all(...args)}},async run(){return{meta:{changes:Number(sqlite.prepare(sql).run(...args).changes)}}}}},async batch(stmts){sqlite.exec("BEGIN");try{const results=[];for(const stmt of stmts)results.push(await stmt.run());sqlite.exec("COMMIT");return results;}catch(e){sqlite.exec("ROLLBACK");throw e;}}};
const enc=new TextEncoder(),hex=b=>Buffer.from(b).toString("hex");
const sha=async s=>hex(await crypto.subtle.digest("SHA-256",enc.encode(s)));
const pwHash=async(p,s)=>{const key=await crypto.subtle.importKey("raw",enc.encode(p),"PBKDF2",false,["deriveBits"]);return hex(await crypto.subtle.deriveBits({name:"PBKDF2",salt:enc.encode(s),iterations:100000,hash:"SHA-256"},key,256))};
const stamp=new Date().toISOString(),future=new Date(Date.now()+1800000).toISOString();
for(const [id,role] of [["person","petiano"],["admin","admin"]])sqlite.prepare("INSERT INTO users(id,email,pass_hash,pass_salt,role,created_at) VALUES(?,?,?,?,?,?)").run(id,id+"@example.com",await pwHash("initial","salt"),"salt",role,stamp);
const session=async(id)=>{const token=crypto.randomUUID().replaceAll("-","");sqlite.prepare("INSERT INTO sessions VALUES(?,?,?,?)").run(await sha(token),id,future,id==="admin"?1:0);return token};
const resetToken=async(id,token,expiry=future)=>sqlite.prepare("INSERT INTO password_resets VALUES(?,?,?,?,NULL)").run(await sha(token),id,expiry,stamp);
const deliveries=[],originalFetch=globalThis.fetch;
globalThis.fetch=async(url,options)=>{assert.match(String(url),/^https:\/\/script.google.com\//);const p=JSON.parse(options.body);deliveries.push(p);return new Response(JSON.stringify({ok:true,servico:"pet-gestao"}),{headers:{"content-type":"application/json"}})};
const env={DB:db,PUBLIC_SITE_URL:"https://peteducacao.github.io/pet-gestao/",MAIL_BRIDGE_URL:"https://script.google.com/macros/s/mock/exec",MAIL_BRIDGE_TOKEN:"fixture"};
async function post(path,body,token=""){
 const jobs=[],req=new Request("https://fixture.invalid/api/v1"+path,{method:"POST",headers:{"content-type":"application/json","user-agent":"Mozilla/5.0 (Linux; Android 14) Chrome/130.0","X-Forwarded-Host":"untrusted.example",...(token?{Authorization:"Bearer "+token}:{})},body:JSON.stringify(body)});
 Object.defineProperty(req,"cf",{value:{city:"Aracaju",region:"Sergipe",country:"BR"}});
 const response=await worker.fetch(req,env,{waitUntil:p=>jobs.push(p)});await Promise.all(jobs);return {status:response.status,body:await response.json()};
}
try{
 await session("person");
 assert.equal((await post("/auth/forgot",{email:"person@example.com",domain:"untrusted.example"})).status,200);
 const mail=deliveries.at(-1).mensagem;
 assert.match(mail,/https:\/\/peteducacao.github.io\/pet-gestao\/#\/redefinir\//);
 assert.doesNotMatch(mail,/untrusted.example/);
 const token=mail.match(/#\/redefinir\/([A-Za-z0-9_-]+)/)[1];
 assert.equal(token.length,43);
 assert.equal(sqlite.prepare("SELECT token_hash FROM password_resets WHERE user_id='person'").get().token_hash,await sha(token));
 assert.equal((await post("/auth/forgot",{email:"person@example.com"})).status,200);
 const token2=deliveries.at(-1).mensagem.match(/#\/redefinir\/([A-Za-z0-9_-]+)/)[1];
 assert.notEqual(token,token2);
 assert.equal((await post("/auth/reset",{token,password:"next"})).status,400);
 await resetToken("person","expired",new Date(Date.now()-1000).toISOString());
 assert.equal((await post("/auth/reset",{token:"expired",password:"next"})).status,400);
 await resetToken("person","parallel-fixture");
 assert.equal((await post("/auth/reset",{token:token2,password:"next"})).status,200);
 assert.equal((await post("/auth/reset",{token:token2,password:"other"})).status,400);
 assert.equal((await post("/auth/reset",{token:"parallel-fixture",password:"other"})).status,400);
 assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM sessions WHERE user_id='person'").get().n,0);
 const notice=deliveries.at(-1);
 assert.match(notice.mensagem,/Data e horário:/);assert.match(notice.mensagem,/Aracaju, Sergipe, BR/);assert.match(notice.mensagem,/Android — Chrome/);assert.match(notice.mensagem,/Se não foi você/);
 assert.ok(!notice.mensagem.includes(token2));assert.deepEqual(notice.para,["person@example.com"]);
 await resetToken("person","profile-fixture");
 assert.equal((await post("/auth/change-password",{password:"next",newPassword:"next2"},await session("person"))).status,200);
 assert.equal((await post("/auth/reset",{token:"profile-fixture",password:"other"})).status,400);assert.match(deliveries.at(-1).mensagem,/no perfil/);
 await resetToken("person","admin-fixture");
 assert.equal((await post("/admin/users/person/temporary-password",{},await session("admin"))).status,200);
 assert.equal((await post("/auth/reset",{token:"admin-fixture",password:"other"})).status,400);assert.match(deliveries.at(-1).mensagem,/ação administrativa/);
 assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM email_queue WHERE kind='security_password' AND status='enviado'").get().n,3);
 console.log("SEGURANÇA DE SENHA OK: domínio oficial, token único e expirado, revogação, sessões e três avisos Gmail simulados.");
}finally{globalThis.fetch=originalFetch;sqlite.close();}
