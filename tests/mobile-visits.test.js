import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {trialPayload,visitNumber} from '../visits/clinic.js';
import {israelNow,weekSlots,defaults,appointmentText} from '../visits/shared.js';
const source=readFileSync('app.js','utf8');
const session=source.slice(source.indexOf('let visitSession='),source.indexOf('async function load(options='))
  .replace("await import('./visits/clinic.js?v=contacts2')","await loadVisits()")
  .replace("await import('./visits/activation.js?v=live1')","await loadActivation()")
  .replace("await import('./onboarding/morning-panel.js?v=contacts2')","await loadMorning()");
const approved=source.match(/tag==='([a-f0-9]{64})'/)[1];
function fixture(env='sandbox',matches=true){
  let calls=0,opened,endpoint=env==='production'?'https://script.google.com/macros/s/LIVE/exec':'sandbox';
  const start=endpoint;
  const el={},state={connected:true,environment:env,view:'visits'};
  const ctx={state,view:v=>state.view=v,esc:String,today:()=>'',demo:false,AbortController,TextEncoder,
    apiUrl:()=>endpoint,$:k=>el[k]??={},notice:()=>assert.fail('unexpected notice'),
    crypto:{subtle:{digest:async()=>Buffer.from(matches?approved:'0'.repeat(64),'hex')}},
    loadMorning:async()=>({mountMorningSync:opts=>{el.sync=opts;}}),loadActivation:async()=>({offerActivation:()=>el.setup=true}),loadVisits:async()=>{calls++;return {initVisits:async opts=>{opened=opts;}}}};
  vm.createContext(ctx);
  vm.runInContext(session,ctx);
  return {ctx,el,load:()=>ctx.mountVisitSession(start),calls:()=>calls,opened:()=>opened,change:()=>endpoint='elsewhere'};
}
test('sandbox stays restricted and a trial deployment cannot enable production',async()=>{
  for(const env of ['production','',undefined,'SANDBOX',null]){
    const f=fixture();f.ctx.state.environment=env;await f.load();assert.equal(f.calls(),0);
  }
  const other=fixture('sandbox',false);await other.load();assert.equal(other.calls(),0);
  const off=fixture();off.ctx.state.connected=false;await off.load();assert.equal(off.calls(),0);
  const demo=fixture();demo.ctx.demo=true;await demo.load();assert.equal(demo.calls(),0);
  const ok=fixture();await ok.load();assert.equal(ok.calls(),1);assert.ok(ok.opened().active());
  ok.change();assert.equal(ok.opened().active(),false);
  ok.ctx.clearVisitSession();assert.equal(ok.opened().signal.aborted,true);
  assert.ok(ok.el['visit-home'].hidden);assert.equal(ok.ctx.state.view,'dashboard');
});
test('all authenticated production clinics use private scheduling or owner activation',async()=>{
  const fresh=fixture('production',false);
  fresh.ctx.state.clinicSettings={liveVisits:1};
  await fresh.load();assert.equal(fresh.calls(),1);assert.equal(fresh.opened().live,true);
  assert.equal(fresh.el.sync.state.environment,'production');fresh.change();assert.equal(fresh.opened().active(),false);
  const old=fixture('production',false);await old.load();assert.equal(old.calls(),0);assert.equal(old.el.setup,true);assert.equal(old.el.sync.state.environment,'production');
  const wrong=fixture('production',true);wrong.ctx.state.clinicSettings={liveVisits:1};
  await wrong.load();assert.equal(wrong.calls(),0);assert.equal(wrong.el.setup,undefined);
});
test('disconnect during setup invalidates a pending load',async()=>{
  const f=fixture();const pending=f.load();f.ctx.clearVisitSession();await pending;assert.equal(f.calls(),0);
});
test('the sandbox offer excludes clinic credentials, patient identity and contact details',()=>{
  const slots=new Set(['2027-01-01T12:00']);
  assert.deepEqual(trialPayload(2,slots,50),{patient:'PAT-DEMO-1',duration:50,slots:[...slots],reason:2});
  assert.match(appointmentText(2,'https://example.org/choose#visit=sample'),/visit=sample/);
  assert.equal(weekSlots('2026-11-08',defaults,'2026-11-08T09:30')[0][1][0],'2026-11-08T10:00');
  assert.equal(israelNow(new Date('2026-12-24T12:00Z')),'2026-12-24T14:00');
});
test('patient page is separate from the clinic login and settings',()=>{
 const page=readFileSync('visits/choose.html','utf8')+readFileSync('visits/choose.js','utf8');
 assert.doesNotMatch(page,/app\.js|localStorage|sessionStorage|clinic=|accessToken|מיכל כהן/);
 assert.match(page,/location.hash/);
});
test('mobile controls create an anonymized offer and link the reply locally',async t=>{
 const {initVisits}=await import('../visits/clinic.js');
 const {today}=await import('../domain.js');
 const {plusDays}=await import('../visits/shared.js');
 const controller=new AbortController(),store=new Map(),els={},handlers={};
 const $=id=>els[id]??={addEventListener(k,f){handlers[id+k]=f},querySelector(){return null;},classList:{toggle(){}}};
 const state={view:'dashboard',patients:[{id:'other',name:'אחר',phone:'0500000001'},{id:'patient-private-id',name:'שם בדיקה',phone:'052-000-0002'}]};
 const slot=plusDays(today(),2)+'T09:00';
 const server=[];
 t.after(()=>controller.abort());
 const inject=(k,value)=>{const orig=Object.getOwnPropertyDescriptor(globalThis,k);Object.defineProperty(globalThis,k,{configurable:true,value});t.after(()=>{if(orig)Object.defineProperty(globalThis,k,orig);else delete globalThis[k];});};
 inject('localStorage',{getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v)});
 const opened=[];
 let rejectLog=true;
 inject('window',{addEventListener(){},location:{assign:href=>opened.push(new URL(href))}});
 inject('location',{href:'https://example.org/#clinic=private-endpoint'});
 inject('document',{addEventListener:(k,f)=>handlers[k]=f,createElement:()=>({remove(){}}),head:{append(){}},querySelectorAll:()=>[]});
 inject('MutationObserver',class {observe(){} disconnect(){}});
 inject('fetch',async(url,opts)=>{
   const request=JSON.parse(opts.body);
   assert.doesNotMatch(opts.body,/private|שם בדיקה|052-000|972520000002/);
   if(request.op==='create'){
     assert.equal(request.hours,24);
     const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(request.token));
     server.push({id:Buffer.from(digest).toString('hex'),patient:request.patient,reason:request.reason,slots:request.slots,status:'waiting',created:Date.now(),until:Date.now()+86400000});
   }
   if(request.op==='log'){
     if(rejectLog)return {ok:true,json:async()=>({error:'בדיקת כשל שמירה'})};
     server.find(o=>o.id===request.id).status='logged';
   }
   if(request.op==='confirm')server.find(o=>o.id===request.id).status='confirmed';
   return {ok:true,json:async()=>({offers:structuredClone(server)})};
 });
 await initVisits({$,state,view:v=>state.view=v,esc:x=>x,today,signal:controller.signal,active:()=>!controller.signal.aborted});
 const click=cmd=>handlers.click({target:{closest:()=>({dataset:{visit:cmd}})}});
 assert.equal(state.view,'dashboard');
 assert.match($('visit-home').innerHTML,/תיאום פגישה/);
 await click('new:patient-private-id');await click('slot:'+slot);await click('create');
 assert.match($('visit-body').innerHTML,/choose.html#visit=[a-f0-9]{64}/);
 assert.doesNotMatch($('visit-body').innerHTML,/private-endpoint/);
 const checkRecipient=()=>{
   const link=new URL($('visit-body').innerHTML.match(/href="(https:\/\/wa\.me\/[^"]+)"/)[1]);
   assert.equal(link.pathname,'/972520000002');
   assert.match($('visit-body').innerHTML,/\+972520000002/);
   return link.searchParams.get('text');
 };
 assert.match(checkRecipient(),/choose.html#visit=/);
 $('visit-wa').dataset={number:'972520000002'};
 handlers.visitsinput({target:{id:'visit-text',value:'שינוי & בדיקה'}});
 const edited=new URL($('visit-wa').href);
 assert.equal(edited.pathname,'/972520000002');
 assert.equal(edited.searchParams.get('text'),'שינוי & בדיקה');
 await click('new:other');
 await click('message:'+server[0].id);
 assert.match(checkRecipient(),/choose.html#visit=/);
 server[0].status='selected';server[0].answer=slot;
 await click('updates');await new Promise(resolve=>setImmediate(resolve));
 assert.match($('visit-body').innerHTML,/שם בדיקה/);
 assert.match($('visit-body').innerHTML,/עדכנתי ביומן/);
 const id=server[0].id;
 assert.match($('visit-home').innerHTML,/עדכונים \(1\)/);
 await click('log:'+id);
 assert.equal(opened.length,0);
 assert.match($('visit-body').innerHTML,/עדכנתי ביומן/);
 rejectLog=false;
 await Promise.all([click('log:'+id),click('log:'+id)]);
 assert.equal(opened.length,1);
 assert.equal(opened[0].origin,'https://wa.me');
 assert.equal(opened[0].pathname,'/972520000002');
 assert.match(opened[0].searchParams.get('text'),/הפגישה נקבעה.*09:00/);
 assert.doesNotMatch(opened[0].searchParams.get('text'),/choose.html/);
 assert.doesNotMatch($('visit-home').innerHTML,/עדכונים \(1\)/);
 assert.doesNotMatch($('visit-body').innerHTML,/שם בדיקה|עדכנתי ביומן|שלחתי את האישור/);
 assert.match($('visit-body').innerHTML,/אין עדכונים פתוחים/);
 await click('archive');await new Promise(resolve=>setImmediate(resolve));
 assert.match($('visit-body').innerHTML,/עודכן ביומן/);
 assert.match($('visit-body').innerHTML,/שם בדיקה/);
 await click('message:'+id);
 assert.equal(checkRecipient(),opened[0].searchParams.get('text'));
 await click('confirm:'+id);
 assert.match($('visit-body').innerHTML,/סומן כנשלח/);
 await click('updates');await new Promise(resolve=>setImmediate(resolve));
 assert.doesNotMatch($('visit-body').innerHTML,/שם בדיקה/);
 assert.equal(opened.length,1);
 server.push({...server[0],id:'other-missing-phone',status:'selected'});
 await click('refresh');await new Promise(resolve=>setImmediate(resolve));
 await click('log:other-missing-phone');
 assert.match($('visit-status').textContent,/אפשר להעתיק את האישור/);
 assert.equal(opened.length,1);
 assert.match($('visit-body').innerHTML,/העתקת הודעה/);
 assert.doesNotMatch($('visit-body').innerHTML,/wa\.me/);
 assert.doesNotMatch(JSON.stringify([...store]),/patient-private-id|052-000|972520000002|שם בדיקה/);
});
test('visit recipients use Israeli international format and missing numbers never open a chooser',()=>{
  for(const value of ['052-000-0002','+972 52 000 0002','00972520000002','520000002','+972 (0)52-000-0002'])
    assert.equal(visitNumber(value),'972520000002');
  for(const value of [null,undefined,'','123','bad0520000002','021234567','0771234567'])assert.equal(visitNumber(value),'');
  assert.ok(!readFileSync('visits/clinic.js','utf8').includes('wa.me/?'));
});
