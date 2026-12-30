import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {backendFiles} from '../onboarding/google.js';
import {initial,validatePreferences,messageText,readPreferences,mountPreferences} from '../visits/preferences.js';
import {activateSync,preferenceFiles} from '../visits/sync.js';
import {packDay} from '../visits/hours.js';
import {weekSlots,dayTimes} from '../visits/shared.js';

test('migrate local days, prefer private clinic settings and avoid invalid slot loops',()=>{
 const old={duration:40,gap:5,days:[null,['15:00','17:00'],null,null,null,null,null]};
 const local=readPreferences(JSON.stringify(old));
 assert.equal(local.hours,24);
 assert.deepEqual(weekSlots('2026-11-09',local,'2026-11-08T09:00')[0][1],['2026-11-09T15:00','2026-11-09T15:45']);
 assert.equal(readPreferences(JSON.stringify(old),{value:initial}).duration,50);
 for(const bad of [{duration:0},{gap:-1},{days:Array(7).fill(null)},{hours:73},{hours:0},{hours:2.5},{days:Array(7).fill(['01:30','01:40'])},{days:Array(7).fill(['01:30','25:00'])},{unknown:true}]){
   assert.throws(()=>validatePreferences({...initial,...bad}));
   assert.deepEqual(readPreferences(JSON.stringify(bad)),initial);
 }
 assert.deepEqual(readPreferences('{'),initial);
});
test('offer and confirmation variables are specific to the message and substituted once',()=>{
 const prefs={...initial,hours:6,signature:'חתימה',templates:['{שם} {קישור} {חתימה} {תוקף}',...initial.templates.slice(1)]};
 validatePreferences(prefs);
 const sample={name:'שם {קישור}',link:'https://example.org',signature:'fallback',slot:'2026-11-09T16:10'};
 assert.match(messageText(prefs,{...sample,index:0,hours:48}),/שם \{קישור\} https:\/\/example.org חתימה .*48 שעות/);
 for(const index of [1,2])assert.match(messageText(prefs,{...sample,index}),/6 שעות/);
 const final=messageText(prefs,{...sample,index:3});
 assert.match(final,/16:10/);assert.doesNotMatch(final,/https|fallback/);
 for(const [index,text] of [[0,'בלי קישור'],[1,'{שם} {תאריך} {קישור}'],[3,'{תאריך}'],[3,'{תאריך}{שעה}{קישור}']]){
   const templates=[...initial.templates];templates[index]=text;
   assert.throws(()=>validatePreferences({...initial,templates}));
 }
});
const resources={spreadsheetId:'sheet',ownerEmail:'user@example.org',bootstrapSecret:'test'};
const original=backendFiles(readFileSync('apps-script/Code.gs','utf8'),readFileSync('distribution/ClinicBootstrap.gs','utf8'),resources);
test('private upgrade is additive, repeatable and checks identity and existing auth',()=>{
 const patched=preferenceFiles(original,resources);
 assert.deepEqual(preferenceFiles(patched,resources),patched);
 assert.deepEqual(original.slice(1),patched.slice(1,3));
 assert.throws(()=>preferenceFiles(original,{...resources,spreadsheetId:'other'}));
 const broken=structuredClone(original);broken[0].source=broken[0].source.replace('req.accessToken!==secret','false');
 assert.throws(()=>preferenceFiles(broken,resources));
 assert.throws(()=>preferenceFiles([...original,{name:'VisitPreferences',source:'// existing'}],resources));
});
test('private script enforces sandbox, lock, password, revision and existing sheet ownership',()=>{
 const files=preferenceFiles(original,resources);
 const props={MORNING_ENV:'sandbox',APP_ACCESS_TOKEN:'test-code',SPREADSHEET_ID:'sheet'};
 let row,held=false;
 const sheet={getRange:range=>{assert.equal(range,'A1:B1');assert.ok(held);return {getValues:()=>[row],setValues:rows=>row=rows[0]};}};
 const ss={getId:()=>props.SPREADSHEET_ID,getSheetByName:name=>{assert.equal(name,'TheraPayVisitSettings');return row?sheet:null;},insertSheet:()=>sheet};
 const context=vm.createContext({
   PropertiesService:{getScriptProperties:()=>({getProperty:k=>props[k]})},
   LockService:{getScriptLock:()=>({tryLock:()=>held=true,hasLock:()=>held,releaseLock:()=>held=false})},
   SpreadsheetApp:{openById:()=>ss,flush(){}},
   ContentService:{MimeType:{JSON:1},createTextOutput:value=>({setMimeType:()=>value})}
 });
 vm.runInContext(files.filter(f=>f.type==='SERVER_JS').map(f=>f.source).join('\n'),context);
 context.readData_=()=>({success:true,clinicSettings:{},environment:props.MORNING_ENV});
 const run=payload=>JSON.parse(context.doPost({postData:{contents:JSON.stringify({accessToken:'test-code',...payload})}}));
 const save={action:'saveVisitPreferences',value:initial,revision:0};
 assert.equal(run({...save,accessToken:'wrong'}).code,'AUTH');
 props.MORNING_ENV='production';assert.equal(run(save).success,false);assert.deepEqual(run({action:'getAllData'}).clinicSettings,{});
 props.MORNING_ENV='sandbox';assert.equal(run({action:'getVisitPreferences'}).visitPrefs.revision,0);
 assert.equal(run({...save,value:{...initial,hours:0}}).success,false);
 assert.equal(row,undefined);
 assert.deepEqual(run(save).visitPrefs,{revision:1,value:initial,schema:2});
 assert.equal(run(save).code,'CONFLICT');
 assert.deepEqual(run({action:'getAllData'}).clinicSettings.visitPrefs.value,initial);
 const split={...initial,days:[{ranges:[['08:00','12:00'],['15:00','19:00']],starts:['13:15']},...initial.days.slice(1)]};
 assert.equal(run({...save,value:split,revision:1}).success,true);
 assert.deepEqual(run({action:'getAllData'}).clinicSettings.visitPrefs.value,split);
 row=['other','private'];assert.equal(run(save).success,false);assert.deepEqual(row,['other','private']);
 assert.equal(run({action:'getAllData'}).clinicSettings.visitPrefs.error,true);
 assert.equal(held,false);
});
test('settings form saves edited hours and messages without calling Google or sending a message',async t=>{
 const originalDocument=globalThis.document;
 globalThis.document={createElement:()=>({})};
 t.after(()=>{if(originalDocument)globalThis.document=originalDocument;else delete globalThis.document;});
 const inputs={duration:{valueAsNumber:45},hours:{valueAsNumber:7},gap:{valueAsNumber:15},signature:{value:'דנה'}};
 initial.days.forEach((d,i)=>{inputs['day'+i]={checked:!!d};if(d)d.forEach((v,j)=>inputs['time'+i+j]={value:v});});
 initial.templates.forEach((v,i)=>inputs['text'+i]={value:v});
 const nodes={},events={};
 const $=id=>nodes[id]??={elements:inputs,classList:{toggle(){}},addEventListener:(k,fn)=>events[id+k]=fn};
 let saved,cache;
 const old=globalThis.localStorage;
 Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{setItem:(key,value)=>cache=value}});
 t.after(()=>{Object.defineProperty(globalThis,'localStorage',{configurable:true,value:old});});
 $('visit-config').querySelectorAll=()=>mockDayInputs(inputs);
 mountPreferences({$,storageKey:'prefs',esc:String,active:()=>true,prefs:initial,onSave:v=>saved=v,request:()=>assert.fail()});
 assert.match($('visit-preferences').innerHTML,/הודעות WhatsApp/);
 inputs.text3.value='ניפגש {תאריך} בשעה {שעה}';events['visit-configinput']();
 assert.match($('visit-preview-3').textContent,/ניפגש .*16:30/);
 events['visit-configsubmit']({preventDefault(){}});
 assert.equal(saved.hours,7);assert.equal(saved.templates[3],inputs.text3.value);
 assert.deepEqual(JSON.parse(cache),saved);
});
for(const mode of ['sandbox','production','morning','morning-live'])test('owner activation verifies published files and preserves unpublished edits for '+mode,async t=>{
 const live=mode==='production'||mode==='morning-live';
 const inject=(k,value)=>{const old=Object.getOwnPropertyDescriptor(globalThis,k);Object.defineProperty(globalThis,k,{configurable:true,value});t.after(()=>{if(old)Object.defineProperty(globalThis,k,old);else delete globalThis[k];});};
 const tag=readFileSync('app.js','utf8').match(/tag==='([a-f0-9]{64})'/)[1];
 inject('crypto',{subtle:{digest:async()=>Buffer.from(live?'0'.repeat(64):tag,'hex')}});
 inject('window',{google:{accounts:{oauth2:{initTokenClient:opts=>({requestAccessToken:()=>opts.callback({access_token:'mock'})})}}}});
 const endpoint='https://script.google.com/macros/s/only-test/exec';
 let writes=[],version=1,head=[...original,{name:'Draft',type:'SERVER_JS',source:'// changed'}];
 const versions=[null,original];
 inject('fetch',async (path,options)=>{
   const url=new URL(path),body=options.body?JSON.parse(options.body):null;
   if(body)writes.push(url.pathname.split('/').at(-1));
   let data;
   if(url.pathname.endsWith('/userinfo'))data={email:resources.ownerEmail,email_verified:true};
   else if(url.pathname.endsWith('/files')){
     assert.match(url.searchParams.get('q'),/only-test/);
     data={files:[{id:'sheet',appProperties:{therapayDeploymentId:'only-test',therapayPilot:'v1',therapayScriptId:'my-script'}}]};
   }else if(url.pathname.endsWith('/my-script'))data={parentId:'sheet'};
   else if(url.pathname.endsWith('/only-test')){
     if(body)version=body.deploymentConfig.versionNumber;
     data={deploymentId:'only-test',entryPoints:[{webApp:{url:endpoint}}],deploymentConfig:{versionNumber:version}};
   }else if(url.pathname.endsWith('/content')){
     if(body)head=body.files;
     data={files:versions[url.searchParams.get('versionNumber')]||head};
   }else if(url.pathname.endsWith('/versions')){
     versions.push(head);data={versionNumber:2};
   }else assert.fail('unexpected request');
   return {ok:true,json:async()=>structuredClone(data)};
 });
 const run=()=>activateSync(endpoint,()=>true,()=>{},live,mode.startsWith('morning'));
 await assert.rejects(run,/שינויים נוספים/);
 assert.deepEqual(writes,[]);
 head=original;await run();await run();
 assert.deepEqual(writes,['content','versions','only-test']);
 assert.equal(version,2);
 if(mode.startsWith('morning')){
   const {sandboxBootstrap,productionBootstrap}=await import('../onboarding/morning-sync.js');
   const expected=structuredClone(original);
   const {contactBootstrap,contactCore}=await import('../onboarding/contact-policy.js');
   expected[1].source=(live?productionBootstrap:contactBootstrap)(expected[1].source);
   if(!live)expected[0].source=contactCore(expected[0].source);
   assert.deepEqual(versions[2],expected);return;
 }
 assert.deepEqual(versions[2],live?(await import('../visits/production.js')).liveFiles(original,resources):preferenceFiles(original,resources));
});
test('sandbox settings directory restores login controls on exit and saves payment signature separately',t=>{
 const controller=new AbortController(),nodes={},events={},store=new Map(),restored=[];
 const $=id=>nodes[id]??={id,elements:{},classList:{toggle(){}},append(){},prepend(){},
   before(marker){if(marker.id===undefined)marker.replaceWith=node=>restored.push(node.id);},
   addEventListener:(type,handler)=>events[id+type]=handler,
   insertAdjacentHTML:(where,html)=>{nodes[id].innerHTML=where==='afterbegin'?html+nodes[id].innerHTML:nodes[id].innerHTML+html;}};
 const replace=(k,value)=>{
   const old=Object.getOwnPropertyDescriptor(globalThis,k);
   Object.defineProperty(globalThis,k,{configurable:true,value});
   t.after(()=>{if(old)Object.defineProperty(globalThis,k,old);else delete globalThis[k];});
 };
 replace('localStorage',{getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v)});
 replace('document',{createComment:()=>({}),createElement:()=>({})});
 $('settings-form').querySelector=()=>$('header');
 $('settings-form').elements={rememberAccess:{},signature:{},accessToken:{}};
 $('visit-payment-form').elements.paymentSignature={addEventListener(){}};
 const inputs=$('visit-config').elements;
 for(const k of ['hours','duration','gap'])inputs[k]={valueAsNumber:initial[k]};
 inputs.signature={value:''};
 initial.days.forEach((d,i)=>{inputs['day'+i]={checked:!!d};if(d)d.forEach((v,j)=>inputs['time'+i+j]={value:v});});
 initial.templates.forEach((value,i)=>inputs['text'+i]={value});
 let remember;
 $('visit-config').querySelectorAll=()=>mockDayInputs(inputs);
 mountPreferences({$,esc:x=>String(x).replaceAll('<','&lt;'),prefs:initial,clinic:{clinicName:'<img>',defaultRate:350},
   signal:controller.signal,active:()=>true,configured:true,money:String,setRemember:value=>remember=value,
   endpoint:'https://example.test',request:()=>assert.fail('unexpected backend call')});
 const html=$('visit-preferences').innerHTML;
 assert.equal(html.match(/class="settings-card"/g).length,6);
 assert.doesNotMatch(html,/<img>/);
 for(const name of ['profile','schedule','templates','payment','sheet','security'])assert.match(html,new RegExp('id="visit-'+name+'"'));
 assert.equal($('settings-form').hidden,true);
 assert.equal($('visit-save').hidden,true);
 $('visit-schedule').open=true;events['visit-scheduletoggle']();assert.equal($('visit-save').hidden,false);
 $('visit-payment-form').elements.paymentSignature.value='דנה';events['visit-payment-formsubmit']({preventDefault(){}});
 assert.equal(store.get('THERAPAY_SIGNATURE'),'דנה');
 assert.equal(inputs.signature.placeholder,'דנה');
 $('visit-remember').checked=false;events['visit-rememberchange']();assert.equal(remember,false);
 controller.abort();assert.equal($('settings-form').hidden,false);
 assert.deepEqual(restored,['header','connection','refresh','disconnect','settings-result']);
});
function mockDayInputs(inputs){
 return initial.days.map((range,i)=>({
   querySelector:selector=>selector==='[type=checkbox]'?inputs['day'+i]:{classList:{remove(){}},append(){}},
   querySelectorAll:selector=>selector==='[data-kind=range]'&&range?[{querySelectorAll:()=>range.map((_,j)=>inputs['time'+i+j])}]:[]
 }));
}

test('split shifts restart at each range, respect breaks and deduplicate exact times',()=>{
 const day=packDay([['15:00','17:00'],['08:00','10:00']],['15:00','13:15','13:15']);
 const prefs=validatePreferences({...initial,days:[day,null,null,null,null,null,null]});
 assert.deepEqual(dayTimes(day,50,10),['08:00','09:00','13:15','15:00','16:00']);
 const date='2026-11-08';
 const week=weekSlots(date,prefs,date+'T08:30',[date+'T13:15',date+'T17:45']);
 assert.deepEqual(week,[[date,['09:00','13:15','15:00','16:00','17:45'].map(t=>date+'T'+t)]]);
 assert.deepEqual(readPreferences(JSON.stringify(prefs)),prefs);
 assert.deepEqual(readPreferences('',{value:prefs}),prefs);
});
test('exact-only schedules, legacy hours and adjacent ranges keep their times',()=>{
 const day=packDay([],['09:30','08:15','16:45']);
 assert.deepEqual(dayTimes(day,90,10),['08:15','09:30','16:45']);
 assert.deepEqual(packDay([['09:00','13:00']],[]),['09:00','13:00']);
 const adjacent=packDay([['08:00','09:00'],['09:00','10:00']],[]);
 validatePreferences({...initial,days:[day,adjacent,null,null,null,null,null]});
 assert.deepEqual(dayTimes(adjacent,60,10),['08:00','09:00']);
});
test('blank days, incomplete times, short and overlapping ranges fail validation with weekday',()=>{
 for(const day of [packDay([],[]),packDay([] ,['24:00']),packDay([],['']),packDay([['08:00','11:00'],['10:30','12:00']],[]),packDay([['12:00','12:20']],[]),{ranges:[['10:00','11:00']],starts:['13:15'],extra:1}]){
   assert.throws(()=>validatePreferences({...initial,days:[null,day,null,null,null,null,null]}),e=>e.day===1&&e.message.includes('שני'));
 }
});
