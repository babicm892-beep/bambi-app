/* Bambi sync: localStorage <-> Supabase (tabela kv), poslednja izmena pobeđuje po ključu */
(function(){
const C=window.BAMBI_CFG||{},LS=window.localStorage,P='bambi.',SK='bambiSync.';
const rawSet=Storage.prototype.setItem,rawRem=Storage.prototype.removeItem;
const g=k=>{try{return JSON.parse(LS.getItem(SK+k))}catch(e){return null}},s=(k,v)=>rawSet.call(LS,SK+k,JSON.stringify(v));
let sess=g('sess'),meta=g('meta')||{},dirty=g('dirty')||{},status='',busy=false,tmr=null,listeners=[];
const on=()=>!!(C.url&&C.key);
const emit=st=>{status=st;listeners.forEach(f=>{try{f(st)}catch(e){}})};
// hook: svaka izmena bambi.* ključa se beleži za slanje
Storage.prototype.setItem=function(k,v){if(this===LS&&typeof k=='string'&&k.startsWith(P)){const old=LS.getItem(k);rawSet.call(this,k,v);if(old!==String(v)){dirty[k]=1;s('dirty',dirty);sched()}return}return rawSet.call(this,k,v)};
Storage.prototype.removeItem=function(k){if(this===LS&&typeof k=='string'&&k.startsWith(P)){dirty[k]=1;s('dirty',dirty);sched()}return rawRem.call(this,k)};
const sched=()=>{if(!sess)return;clearTimeout(tmr);tmr=setTimeout(sync,1500)};
const H=t=>({apikey:C.key,'Content-Type':'application/json',...(t?{Authorization:'Bearer '+t}:{})});
async function auth(path,body){const r=await fetch(C.url+'/auth/v1/'+path,{method:'POST',headers:H(),body:JSON.stringify(body)});const j=await r.json().catch(()=>({}));if(!r.ok)throw new Error(j.msg||j.error_description||j.message||('Greška '+r.status));return j}
const keep=j=>{sess={a:j.access_token,r:j.refresh_token,exp:Date.now()+(j.expires_in||3600)*1000-60000,uid:j.user&&j.user.id,email:j.user&&j.user.email};s('sess',sess)};
async function tok(){if(!sess)throw new Error('nije prijavljen');if(Date.now()>sess.exp){const j=await auth('token?grant_type=refresh_token',{refresh_token:sess.r});keep(j)}return sess.a}
async function api(method,q,body,extra){const t=await tok();const r=await fetch(C.url+'/rest/v1/kv'+q,{method,headers:{...H(t),...(extra||{})},body:body?JSON.stringify(body):undefined});if(r.status==401){sess.exp=0;s('sess',sess)}if(!r.ok){const j=await r.json().catch(()=>({}));throw new Error(j.message||('Greška '+r.status))}return r.status==204?null:r.json()}
let applied=false;
async function sync(){if(!on()||!sess||busy)return;if(!navigator.onLine){emit('offline');return}busy=true;emit('sync');
 try{
  // 1) povuci sve (malo podataka)
  const rows=await api('GET','?select=k,v,updated_at&k=like.bambi.*');const remote={};rows.forEach(r=>remote[r.k]=r);
  const first=!g('done1');
  for(const r of rows){const m=meta[r.k];if(m===r.updated_at)continue;
    if(dirty[r.k]&&!first)continue; // lokalna izmena pobeđuje, šalje se gore
    // prvi put na ovom uređaju: server pobeđuje za sve što već postoji na serveru
    if(r.v===null)rawRem.call(LS,r.k);else rawSet.call(LS,r.k,r.v);
    meta[r.k]=r.updated_at;delete dirty[r.k];applied=true}
  // prvi put: sve lokalne bambi.* koje nema na serveru šalji
  if(first){for(let i=0;i<LS.length;i++){const k=LS.key(i);if(k&&k.startsWith(P)&&!remote[k])dirty[k]=1}s('done1',1)}
  // 2) pošalji izmene
  const ks=Object.keys(dirty);if(ks.length){const body=ks.map(k=>({user_id:sess.uid,k,v:LS.getItem(k)}));
    const out=await api('POST','?on_conflict=user_id,k',body,{Prefer:'resolution=merge-duplicates,return=representation'});
    (out||[]).forEach(r=>{meta[r.k]=r.updated_at;delete dirty[r.k]})}
  s('meta',meta);s('dirty',dirty);s('last',Date.now());emit('ok');
  if(applied)reloadSoon();
 }catch(e){emit('err:'+e.message)}finally{busy=false}}
function reloadSoon(){const ae=document.activeElement;if(ae&&/INPUT|TEXTAREA|SELECT/.test(ae.tagName)){setTimeout(reloadSoon,3000);return}applied=false;location.reload()}
window.BSync={
 enabled:on,user:()=>sess&&sess.email,status:()=>status,last:()=>g('last'),pending:()=>Object.keys(dirty).length,
 onStatus:f=>listeners.push(f),
 async signUp(email,pw){const j=await auth('signup',{email,password:pw});if(!j.access_token)throw new Error('Nalog je napravljen, ali traži potvrdu mejla. Isključi "Confirm email" u Supabase-u ili potvrdi mejl, pa se prijavi.');keep(j);s('done1',0);await sync()},
 async signIn(email,pw){const j=await auth('token?grant_type=password',{email,password:pw});keep(j);s('done1',0);await sync()},
 signOut(){sess=null;rawRem.call(LS,SK+'sess');rawRem.call(LS,SK+'meta');rawRem.call(LS,SK+'done1');meta={};emit('')},
 sync,
 exportAll(){const o={};for(let i=0;i<LS.length;i++){const k=LS.key(i);if(k&&k.startsWith(P))o[k]=LS.getItem(k)}return JSON.stringify({bambi:1,at:new Date().toISOString(),data:o})},
 importAll(txt){const j=JSON.parse(txt);if(!j||!j.data)throw new Error('Ovo nije Bambi izvoz.');Object.entries(j.data).forEach(([k,v])=>{if(k.startsWith(P))LS.setItem(k,v)});return Object.keys(j.data).length}
};
if(on()){addEventListener('online',sync);addEventListener('focus',sync);addEventListener('pageshow',sync);document.addEventListener('visibilitychange',()=>{if(!document.hidden)sync()});setInterval(()=>{if(!document.hidden)sync()},20000);setTimeout(sync,300)}
})();
