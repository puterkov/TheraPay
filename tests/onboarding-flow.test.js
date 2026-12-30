import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import * as model from '../onboarding/model.js';
import {clinicContinuationUrl} from '../domain.js';
import {SAMPLE_CLIENTS} from '../onboarding/demo.js';
const source=fs.readFileSync(new URL('../onboarding/wizard.js',import.meta.url),'utf8').replace(/^import[^\n]*\n/gm,'');
function fixture(demo=true,sessionData=new Map(),search=''){
 const documentListeners=[];
 const elements=new Map();const element=id=>{if(!elements.has(id))elements.set(id,{hidden:false,disabled:false,textContent:'',innerHTML:'',elements:{},listeners:{},addEventListener(type,fn){this.listeners[type]=fn;},scrollIntoView(){}});return elements.get(id);};
 const sessionStorage={getItem:k=>sessionData.get(k)||null,setItem:(k,v)=>sessionData.set(k,v),removeItem:k=>sessionData.delete(k)};
 const context={...model,clinicContinuationUrl,SAMPLE_CLIENTS,sessionStorage,localStorage:{getItem:()=>null},upgradePasswordPolicy:async()=>({updated:false}),config:{},URL,URLSearchParams,TextDecoder,Uint8Array,console,location:{href:'https://therapay-start.vercel.app/onboarding.html',search:demo?'?demo=1':search,protocol:'http:'},window:{scrollTo(){}},document:{getElementById:element,addEventListener:(type,fn)=>documentListeners.push({type,fn})},setTimeout,clearTimeout};
 vm.createContext(context);vm.runInContext(source+'\nglobalThis.api={state,render,work,next};',context);
 return {context,api:context.api,element,documentListeners,run:code=>vm.runInContext(code,context)};
}
test('one Google submit both connects and advances; pending approval stays on the same screen with one primary action',async()=>{
 const f=fixture();f.api.state.step=1;let calls=0;
 f.context.connectStub=async()=>{calls++;f.api.state.resourcesReady=true;};f.run('connectWorkspace=connectStub');
 await f.api.work(f.api.next);assert.equal(calls,1);assert.equal(f.api.state.step,2);
 f.api.state.step=1;f.api.state.resourcesReady=false;f.context.connectStub=async()=>{f.api.state.resources={scriptId:'P1'};f.api.render();};f.run('connectWorkspace=connectStub');
 await f.api.work(f.api.next);assert.equal(f.api.state.step,1);assert.equal(f.element('wizard-next').disabled,false);
 assert.equal((f.element('wizard-content').innerHTML.match(/<button/g)||[]).length,0);
});
test('pending owner permission opens only the private Google authorization page and verifies it before advancing',async()=>{
 const f=fixture(false);f.api.state.step=1;f.api.state.profile.email='owner@example.com';
 f.api.state.awaitingOwnerApproval=true;f.api.state.resources={scriptId:'P1',spreadsheetId:'S1',ownerEmail:'owner@example.com',backendUrl:'https://script.google.com/macros/s/BACKEND/exec',bootstrapSecret:'private',authorizationUrl:'https://script.google.com/macros/s/AUTH/exec'};
 f.api.render();assert.equal(f.element('wizard-authorization').hidden,false);assert.equal(f.element('wizard-next').hidden,true);assert.equal(f.element('wizard-authorization').href,'https://script.google.com/macros/s/AUTH/exec');
 assert.ok(!f.element('wizard-content').innerHTML.includes('/edit'));assert.ok(!f.element('wizard-content').innerHTML.includes('authorizePilot'));
 f.element('wizard-authorization').listeners.click();assert.equal(f.element('wizard-authorization').hidden,true);assert.equal(f.element('wizard-next').hidden,false);assert.equal(f.element('wizard-next').textContent,'בדיקת האישור והמשך');
 let checks=0;f.context.probeStub=async()=>{checks++;f.api.state.resourcesReady=true;};f.run('probe=probeStub');
 await f.api.work(f.api.next);assert.equal(checks,1);assert.equal(f.api.state.step,2);
});
test('forgot-password flow verifies the same Google owner and prepares a private reset link without reading or changing the password',async()=>{
 const f=fixture(false);f.api.state.step=1;f.api.state.profile.email='owner@example.com';f.api.state.resources={initialized:true,ownerEmail:'owner@example.com',scriptId:'P1',spreadsheetId:'S1'};
 let prepares=0;f.context.requestGoogleAccess=()=>Promise.resolve('owner-token');f.context.googleRequest=async()=>({email:'owner@example.com',email_verified:true});f.context.prepareOwnerAuthorization=async input=>{prepares++;assert.equal(input.purpose,'reset');assert.equal(input.ownerEmail,'owner@example.com');assert.equal(input.token,'owner-token');assert.ok(!('password' in input));return 'https://script.google.com/macros/s/RESET/exec';};
 await f.context.preparePasswordReset();assert.equal(prepares,1);assert.equal(f.api.state.step,1);assert.match(f.element('wizard-content').innerHTML,/פתיחת איפוס הסיסמה/);assert.ok(!f.element('wizard-content').innerHTML.includes('owner-token'));assert.equal(f.element('wizard-form').inert,false);
 const other=fixture(false);other.api.state.step=1;other.api.state.profile.email='owner@example.com';other.context.requestGoogleAccess=()=>Promise.resolve('token');other.context.googleRequest=async()=>({email:'other@example.com',email_verified:true});other.context.prepareOwnerAuthorization=async()=>{throw Error('Must not prepare another account');};await other.context.preparePasswordReset();assert.match(other.element('wizard-error').textContent,/אותו חשבון/);assert.equal(other.api.state.resources.passwordResetUrl,undefined);
});
test('double submission cannot open a second Google setup while the first is pending',async()=>{
 const f=fixture();f.api.state.step=1;let release,calls=0;
 f.context.connectStub=()=>{calls++;return new Promise(r=>{release=()=>{f.api.state.resourcesReady=true;r();};});};f.run('connectWorkspace=connectStub');
 const pending=f.api.work(f.api.next);await f.api.work(f.api.next);assert.equal(calls,1);assert.equal(f.element('wizard-form').inert,true);
 release();await pending;assert.equal(f.api.state.step,2);assert.equal(f.element('wizard-form').inert,false);
});
test('successful Morning connection loads clients and advances automatically; a load failure can retry without repeating initialization',async()=>{
 const f=fixture();f.api.state.step=3;
 for(const [key,value] of Object.entries({morningKey:'demo',morningSecret:'demo',environment:'sandbox'}))f.element('wizard-form').elements[key]={value};
 let initializations=0,loads=0;
 f.context.morningStub=async()=>{initializations++;f.api.state.initialized=true;};
 f.context.clientsStub=async()=>{loads++;if(loads===1)throw Error('load failed');f.api.state.clientsLoaded=true;};
 f.run('testMorning=morningStub;loadClients=clientsStub');
 await f.api.work(f.api.next);assert.equal(f.api.state.step,3);assert.equal(f.element('wizard-error').textContent,'load failed');
 await f.api.work(f.api.next);assert.equal(initializations,1);assert.equal(loads,2);assert.equal(f.api.state.step,4);
 assert.equal(f.element('wizard-next').textContent,'המשך לנוסחי ההודעות');assert.equal((f.element('wizard-content').innerHTML.match(/<button/g)||[]).length,0);
});


test('Google settings is a secondary link and check-and-continue remains visible without back navigation',async()=>{
 const f=fixture(false);f.api.state.step=1;f.api.state.profile.email='new@example.com';f.api.render();
 assert.equal(f.element('wizard-api-settings').hidden,true);assert.equal(f.element('wizard-next').hidden,false);
 assert.match(f.element('wizard-content').innerHTML,/https:\/\/script.google.com\/home\/usersettings/);
 assert.match(f.element('wizard-content').innerHTML,/new@example.com/);
 assert.equal(f.element('wizard-next').textContent,'הפעלתי — בדיקה והמשך');
 let calls=0;f.context.connectStub=async()=>{calls++;f.api.state.resourcesReady=true;};f.run('connectWorkspace=connectStub');
 await f.api.work(f.api.next);assert.equal(calls,1);assert.equal(f.api.state.step,2);
});

test('partial project creation and a 404 do not display Google approval instructions',async()=>{
 const f=fixture(false);f.api.state.step=1;f.api.state.resources={scriptId:'P1',spreadsheetId:'S1'};f.api.render();
 assert.ok(!f.element('wizard-content').innerHTML.includes('האישור הושלם'));
 assert.equal(f.element('wizard-authorization').hidden,true);
 f.context.probeStub=async()=>{const error=Error('Missing deployed page');error.code='HTTP_404';throw error;};f.run('probe=probeStub');
 await assert.rejects(f.context.verifyOrPrepareAuthorization(),/Missing deployed page/);
 assert.equal(f.api.state.awaitingOwnerApproval,false);
});


test('brand-new backend proceeds to probe without invoking the legacy upgrade',async()=>{
 const f=fixture(false);f.api.state.step=1;f.api.state.profile.email='owner@example.com';
 f.run('loadGis=async()=>{};requestGoogleAccess=async()=>"token";probe=async()=>{state.resourcesReady=true;};');
 f.context.googleRequest=async()=>({email:'owner@example.com',email_verified:true});
 f.context.fetch=async()=>({ok:true,text:async()=> 'source'});f.context.localStorage={getItem:()=>null};
 f.context.provisionWorkspace=async()=>({ownerEmail:'owner@example.com',spreadsheetId:'S1',scriptId:'P1',backendUrl:'https://script.google.com/macros/s/D1/exec',bootstrapSecret:'private',createdFresh:true});
 f.context.upgradePasswordPolicy=async()=>{throw Error('Fresh backend must not be upgraded');};
 await f.api.work(f.api.next);assert.equal(f.api.state.step,2);assert.equal(f.element('wizard-error').hidden,true);
});


test('large client list renders only ten rows while selection counts and search cover all clients',()=>{
 const f=fixture();f.api.state.step=4;f.api.state.clientsLoaded=true;
 f.api.state.clients=Array.from({length:1250},(_,i)=>({id:'M'+i,name:'Client '+i,phone:'0541234567',email:'p@example.com',rate:350,selected:i===999}));
 f.api.render();assert.equal((f.element('client-picker').innerHTML.match(/<article/g)||[]).length,10);assert.match(f.element('client-picker').innerHTML,/עמוד 1 מתוך 125/);assert.equal(f.element('import-count').textContent,'מטופל אחד נבחר');
 f.api.state.clientsPage=1;f.api.render();assert.match(f.element('client-picker').innerHTML,/data-client-id="M10"/);assert.ok(!f.element('client-picker').innerHTML.includes('data-client-id="M0"'));
 f.api.state.search='Client 999';f.api.render();assert.equal((f.element('client-picker').innerHTML.match(/<article/g)||[]).length,1);assert.match(f.element('client-picker').innerHTML,/data-client-id="M999" checked/);
});

test('completed setup shows one permanent clinic URL and never exposes credentials',()=>{
 const f=fixture(false);Object.assign(f.api.state,{finished:true,resources:{backendUrl:'https://script.google.com/macros/s/CLINIC_A/exec'},profile:{email:'owner@example.com'},activeToken:'private-password',morning:{secret:'private-morning-secret'}});
 f.api.render();const html=f.element('wizard-content').innerHTML;
 assert.match(html,/https:\/\/therapay-start.vercel.app\/#clinic=CLINIC_A/);
 assert.ok(html.includes('copy-clinic-link'));assert.ok(html.includes('owner@example.com'));
 assert.ok(!html.includes('private-password'));assert.ok(!html.includes('private-morning-secret'));
 assert.equal(f.element('wizard-next').hidden,true);assert.equal(f.element('wizard-count').textContent,'ההקמה הושלמה');
});

test('failed final save cannot show a successful setup or a continuation link',async()=>{
 const f=fixture(false);Object.assign(f.api.state,{profile:{name:'Owner',email:'owner@example.com'},clinic:{clinicName:'Clinic',password:'Password1!',passwordConfirm:'Password1!',defaultRate:350},resources:{backendUrl:'https://script.google.com/macros/s/CLINIC_A/exec'},clients:[],activeToken:'private'});
 f.context.clinicRequest=async(url,action)=>{if(action==='completeOnboarding')throw Error('Save failed');return {success:true};};
 await assert.rejects(f.run('finish()'),/Save failed/);
 assert.equal(f.api.state.finished,false);assert.ok(!f.element('wizard-content').innerHTML.includes('clinic-continuation-link'));
});

test('completed existing clinic gets the same permanent link after password verification',async()=>{
 const f=fixture(false);f.api.state.resources={backendUrl:'https://script.google.com/macros/s/EXISTING/exec'};f.api.state.profile.email='owner@example.com';
 f.element('wizard-form').elements.existingPassword={value:'Password1!'};
 const saved=new Map();f.context.localStorage={setItem:(k,v)=>saved.set(k,v),removeItem:k=>saved.delete(k)};f.context.sessionStorage=f.context.localStorage;
 f.context.clinicRequest=async()=>({clinicSettings:{onboardingComplete:true,clinicName:'Existing'}});
 await f.run('resumeClinic()');assert.equal(f.api.state.finished,true);
 assert.match(f.element('wizard-content').innerHTML,/#clinic=EXISTING/);
 assert.equal(f.api.state.clinic.password,'');
});

test('reload after Google settings resumes stage two with safe fields and fresh identity verification',async()=>{
 const sessionData=new Map(),storage={setItem:(k,v)=>sessionData.set(k,v)};
 model.saveSetupProgress(storage,{step:2,profile:{name:'Owner',email:'owner@example.com'},clinic:{clinicName:'Existing setup',defaultRate:420,password:'Never saved'},morning:{environment:'sandbox',secret:'Never saved'},apiSettingsOpened:true});
 const f=fixture(false,sessionData,'?environment=sandbox');f.run('mountGoogleIdentity=async()=>{}');
 assert.equal(f.api.state.step,1);assert.equal(f.api.state.recovering,true);assert.equal(f.api.state.clinic.clinicName,'Existing setup');assert.equal(f.api.state.clinic.defaultRate,420);assert.equal(f.api.state.morning.environment,'sandbox');
 assert.equal(f.api.state.clinic.password,'');assert.equal(f.api.state.googleToken,'');assert.equal(f.api.state.morning.secret,'');
 assert.match(f.element('wizard-content').innerHTML,/ממשיכים את ההקמה הקודמת/);assert.equal(f.element('wizard-next').hidden,true);
 f.api.state.identityToken='fresh-identity';f.api.render();assert.match(f.element('wizard-content').innerHTML,/חזרת מהגדרות Google/);
 f.context.registerIdentity=async()=>({receipt:'fresh-receipt'});let connections=0;
 f.context.connectStub=async()=>{connections++;f.api.state.resourcesReady=true;};f.run('connectWorkspace=connectStub');
 await f.api.work(f.api.next);assert.equal(connections,1);assert.equal(f.api.state.step,2);assert.equal(f.api.state.receipt,'fresh-receipt');assert.equal(f.api.state.clinic.clinicName,'Existing setup');
});

test('failed recovery verification stays at Google stage and does not reconnect or advance',async()=>{
 const f=fixture(false);Object.assign(f.api.state,{step:1,recovering:true,profile:{name:'Owner',email:'owner@example.com'},identityToken:'fresh-identity'});
 f.context.registerIdentity=async()=>{throw Error('Identity rejected');};f.run('connectWorkspace=async()=>{throw Error("Must not create resources")}');
 await assert.rejects(f.api.next(),/Identity rejected/);assert.equal(f.api.state.step,1);assert.equal(f.api.state.receipt,'');
});

test('visible Google settings link checkpoints its visit before external navigation',()=>{
 const data=new Map(),f=fixture(false,data);f.api.state.step=1;f.api.state.profile={name:'Owner',email:'owner@example.com'};f.api.render();
 assert.match(f.element('wizard-content').innerHTML,/id="open-google-settings"/);
 const target={closest:selector=>selector==='#open-google-settings, #reopen-google-settings'?{}:null};
 for(const handler of f.documentListeners.filter(h=>h.type==='click'))handler.fn({target});
 assert.equal(f.api.state.apiSettingsOpened,true);
 assert.equal(model.readSetupProgress(f.context.sessionStorage).apiSettingsOpened,true);
 const reloaded=fixture(false,data);assert.equal(reloaded.api.state.step,1);assert.equal(reloaded.api.state.apiSettingsOpened,true);
});

test('therapist onboarding hides test controls and sends production to Morning initialization',async()=>{
 const f=fixture(false);f.api.state.step=3;f.api.state.clinic={clinicName:'Real clinic',password:'Password1!',passwordConfirm:'Password1!',defaultRate:350};
 f.api.render();const html=f.element('wizard-content').innerHTML;
 assert.equal(f.element('setup-environment-label').hidden,true);assert.ok(!html.includes('name="environment"'));assert.ok(!html.includes('חשבון בדיקות'));assert.match(html,/חשבון Morning הפעיל/);
 f.element('wizard-form').elements={morningKey:{value:'key'},morningSecret:{value:'secret'},environment:{value:'sandbox'}};
 let payload;f.context.clinicRequest=async(url,action,value)=>{assert.equal(action,'initializeClinic');payload=value;return {success:true};};
 await f.run('testMorning()');assert.equal(payload.environment,'production');
});

test('explicit sandbox link retains testing controls and cannot overwrite the real flow through a saved checkpoint',()=>{
 const f=fixture(false,new Map(),'?environment=sandbox');f.api.state.step=3;f.api.render();
 assert.equal(f.element('setup-environment-label').hidden,false);assert.match(f.element('wizard-content').innerHTML,/חשבון בדיקות/);
 const data=new Map();model.saveSetupProgress({setItem:(k,v)=>data.set(k,v)},{step:2,profile:{name:'Test owner',email:'test@example.com'},morning:{environment:'sandbox'},clinic:{clinicName:'Sandbox clinic',defaultRate:350}});
 const real=fixture(false,data,'?environment=production');assert.equal(real.api.state.step,0);assert.equal(real.api.state.morning.environment,'production');assert.equal(real.api.state.profile.email,'');
});

test('real setup refuses an existing sandbox clinic without changing its saved connection',async()=>{
 const f=fixture(false,new Map(),'?environment=production');f.api.state.resources={backendUrl:'https://script.google.com/macros/s/SANDBOX/exec'};
 f.element('wizard-form').elements.existingPassword={value:'Password1!'};f.context.clinicRequest=async()=>({environment:'sandbox',clinicSettings:{onboardingComplete:true}});
 await assert.rejects(f.run('resumeClinic()'),/הקליניקה הקיימת מחוברת/);assert.equal(f.api.state.finished,false);assert.equal(f.api.state.morning.environment,'production');
});
for(const env of ['production','sandbox'])test(env+' setup starts empty and only allows selection of active clients',()=>{
 const f=fixture(false,new Map(),'?environment='+env);
 const clients=[...SAMPLE_CLIENTS,{id:'unknown',name:'Unknown'}].map(c=>f.context.mapForImport(c));
 const s=f.api.state;Object.assign(s,{clients,step:4,clientsLoaded:true});f.api.render();
 assert.deepEqual(clients.map(c=>c.selected),[false,false,false,false,false]);
 assert.match(f.element('morning-filters').innerHTML,/3 פעילים · 1 לא פעילים · 1 ללא סטטוס/);
 assert.doesNotMatch(f.element('client-picker').innerHTML,/DEMO-004|Unknown/);
 const toggle=(id,checked)=>f.documentListeners.find(e=>e.type==='change').fn({target:{id,checked,dataset:{}}});
 toggle('include-inactive',true);assert.match(f.element('client-picker').innerHTML,/DEMO-004"  disabled/);
 assert.doesNotMatch(f.element('morning-filters').innerHTML,/active-all/);
 const mark=clientId=>f.documentListeners.find(e=>e.type==='change').fn({target:{dataset:{clientId},type:'checkbox',checked:true}});
 mark('DEMO-004');mark('DEMO-003');assert.equal(clients.filter(c=>c.selected).length,1);
 assert.equal(clients[2].selected,true);assert.match(f.element('client-picker').innerHTML,/data-client-field="email"/);
 toggle('only-incomplete',true);assert.doesNotMatch(f.element('client-picker').innerHTML,/<article/);
});
for(const environment of ['production','sandbox'])test('interrupted '+environment+' setup resumes with only the clinic password and auto-loads active clients',async()=>{
 const session=new Map(),f=fixture(false,session,'?environment='+environment);
 const s=f.api.state,actions=[];
 Object.assign(s,{step:1,profile:{name:'Owner',email:'owner@example.com'},resources:{scriptId:'S',spreadsheetId:'sheet',bootstrapSecret:'probe-only',backendUrl:'https://script.google.com/macros/s/TEST/exec'}});
 f.context.clinicRequest=async(url,action,payload)=>{
   actions.push(action);
   assert.ok(!('morningKey' in payload||'morningSecret' in payload));
   if(action==='pilotProbe')return {initialized:true};
   assert.equal(payload.accessToken,'Password1!');
   if(action==='getAllData')return {environment,morningConfigured:true,clinicSettings:{clinicName:'Clinic',defaultRate:410,onboardingComplete:false}};
   assert.equal(action,'getMorningClientsPage');return {items:SAMPLE_CLIENTS};
 };
 f.context.clientLoadCache=()=>({});
 f.context.loadClientPages=async({requestPage,mapClient})=>(await requestPage(1)).items.map(mapClient);
 await f.api.next();assert.equal(s.step,1);
 assert.match(f.element('wizard-content').innerHTML,/existingPassword/);
 f.element('wizard-form').elements.existingPassword={value:'Password1!'};
 await f.api.next();assert.equal(s.step,4);assert.ok(s.clientsLoaded);
 assert.deepEqual(actions,['pilotProbe','getAllData','getMorningClientsPage']);
 assert.equal(s.clients.filter(c=>c.selected).length,0);assert.equal(s.clinic.defaultRate,410);
 f.element('wizard-back').listeners.click();assert.equal(s.step,3);
 assert.doesNotMatch(f.element('wizard-content').innerHTML,/morningKey|morningSecret|Password1!/);
 assert.match(f.element('wizard-content').innerHTML,/החיבור ל־Morning נשמר/);
 assert.equal(f.element('wizard-back').hidden,true);
 assert.doesNotMatch([...session.values()].join(''),/Password1!|probe-only/);
});
test('lost response after saving Morning checks the existing clinic without resending keys',async()=>{
 const f=fixture(false),s=f.api.state,calls=[];
 Object.assign(s,{step:3,resourcesReady:true,resources:{scriptId:'s',bootstrapSecret:'proof'},clinic:{clinicName:'Clinic',password:'Password1!',passwordConfirm:'Password1!',defaultRate:350}});
 f.element('wizard-form').elements={morningKey:{value:'fake-ID'},morningSecret:{value:'fake-secret'}};
 f.context.clinicRequest=async(url,action,payload)=>{
  calls.push(action);
  if(action==='initializeClinic')throw Error('request timed out');
  assert.equal(action,'pilotProbe');assert.deepEqual(Object.keys(payload),['bootstrapToken']);return {initialized:true};
 };
 await f.api.next();assert.equal(s.step,1);assert.equal(s.morning.key,'');assert.equal(s.morning.secret,'');
 assert.match(f.element('wizard-content').innerHTML,/existingPassword/);
 assert.doesNotMatch(f.element('wizard-content').innerHTML,/fake-ID|fake-secret|morningKey|morningSecret/);
 assert.deepEqual(calls,['initializeClinic','pilotProbe']);
});
test('a rejected Morning connection remains editable and cannot claim success',async()=>{
 const f=fixture(false),s=f.api.state;
 Object.assign(s,{step:3,resources:{bootstrapSecret:'proof'},clinic:{clinicName:'Clinic',password:'Password1!',passwordConfirm:'Password1!',defaultRate:350}});
 f.element('wizard-form').elements={morningKey:{value:'fake-ID'},morningSecret:{value:'fake-secret'}};
 f.context.clinicRequest=async(url,action)=>{if(action==='initializeClinic')throw Error('credentials rejected');return {initialized:false};};
 await assert.rejects(f.api.next(),/credentials rejected/);assert.equal(s.step,3);assert.equal(s.initialized,false);
 f.api.render();assert.match(f.element('wizard-content').innerHTML,/name="morningKey"/);
});
test('recovery after client loading fails can retry without any further login or key entry',async()=>{
 const f=fixture(false),s=f.api.state;let loads=0,reads=0;
 Object.assign(s,{step:1,resources:{initialized:true}});
 f.element('wizard-form').elements.existingPassword={value:'Password1!'};
 f.context.clinicRequest=async(url,action)=>{reads++;assert.equal(action,'getAllData');return {environment:'production',morningConfigured:true,clinicSettings:{clinicName:'Clinic'}};};
 f.context.loadClients=async()=>{if(++loads===1)throw Error('load failed');s.clientsLoaded=true;};
 await assert.rejects(f.api.next(),/load failed/);assert.equal(s.step,3);
 assert.doesNotMatch(f.element('wizard-content').innerHTML,/morningKey|morningSecret/);
 await f.api.next();assert.equal(reads,1);assert.equal(loads,2);assert.equal(s.step,4);
});
for(const env of ['production','sandbox'])test(env+' selection saves a draft before templates, retries failures and imports only selected contacts at final confirmation',async()=>{
 const f=fixture(false,new Map(),'?environment='+env),s=f.api.state;
 Object.assign(s,{step:4,initialized:true,clientsLoaded:true,activeToken:'test',profile:{name:'Owner',email:'test@example.org'},clinic:{clinicName:'test',password:'Password1!',passwordConfirm:'Password1!',defaultRate:360},resources:{backendUrl:'https://script.google.com/macros/s/demo/exec'}});
 s.clients=[...SAMPLE_CLIENTS,{id:'extra',name:'blank',active:true,phone:'021234567'}].map(c=>f.context.mapForImport(c));
 let snapshot={complete:true,clients:s.clients},blocked=true,partial=true;
 f.context.clientLoadCache=()=>({read:async()=>snapshot,write:async v=>{if(blocked)throw Error('storage full');snapshot=structuredClone(v);},clear:()=>snapshot=null});
 f.api.render();assert.equal(s.clients.some(c=>c.selected),false);
 assert.doesNotMatch(f.element('client-picker').innerHTML,/data-client-field/);
 const mark=(id,checked)=>f.documentListeners.find(e=>e.type==='change').fn({target:{type:'checkbox',checked,dataset:{clientId:id}}});
 mark('DEMO-002',true);mark('DEMO-003',true);mark('extra',true);
 assert.equal(s.clients.at(-1).phone,'');await assert.rejects(f.api.next(),/השלימו/);assert.equal(s.step,4);
 mark('extra',false);s.clients[1].rate='430';
 await assert.rejects(f.api.next(),/storage full/);assert.equal(s.step,4);
 blocked=false;await f.api.next();assert.equal(s.step,5);assert.match(f.element('wizard-content').innerHTML,/name="whatsappTemplate"/);
 assert.equal(snapshot.clients[1].rate,'430');assert.equal(snapshot.clients.filter(c=>c.selected).length,2);
 f.element('wizard-form').elements={emailTemplate:{value:'mail'},whatsappTemplate:{value:'msg'}};
 f.element('wizard-back').listeners.click();assert.equal(s.step,4);assert.equal(s.clients[1].rate,'430');
 await f.api.next();await f.api.next();assert.equal(s.step,6);
 const actions=[];
 f.context.localStorage={setItem(){},removeItem(){}};
 f.context.clinicRequest=async(url,action,payload)=>{
   actions.push(action);
   if(action==='importMorningClients'){
     assert.equal(payload.allowContactUpdates,false);
     assert.deepEqual(Array.from(payload.clients,c=>c.morningId),['DEMO-002','DEMO-003']);
     assert.equal(payload.clients[0].rate,430);
     return {imported:payload.clients.slice(0,partial?1:2).map(c=>({morningId:c.morningId,patientId:'PAT-'+c.morningId}))};
   }
   return {success:true};
 };
 await assert.rejects(f.api.next(),/לא כל המטופלים/);assert.equal(s.finished,false);assert.ok(snapshot);
 assert.ok(!actions.includes('completeOnboarding'));
 partial=false;await f.api.next();assert.equal(s.finished,true);assert.equal(snapshot,null);
 assert.equal(actions.at(-1),'completeOnboarding');
});
test('production summary authorizes only the edited contacts for each batch',async()=>{
 const f=fixture(false),s=f.api.state;
 Object.assign(s,{step:6,initialized:true,activeToken:'test',profile:{name:'Owner',email:'test@example.org'},clinic:{clinicName:'test',password:'Password1!',passwordConfirm:'Password1!',defaultRate:360},resources:{backendUrl:'https://script.google.com/macros/s/demo/exec'}});
 s.clients=Array.from({length:21},(_,i)=>({...f.context.mapForImport({id:'M'+i,name:'Test '+i,active:true,emails:['p'+i+'@example.org']}),selected:true}));
 s.clients[0].phone='0541234567';s.clients[1].email='edit@example.org';
 const batches=[];
 f.context.localStorage={setItem(){},removeItem(){}};
 f.context.clinicRequest=async(url,action,payload)=>{
   if(action==='importMorningClients'){
     batches.push(payload);
     return {imported:payload.clients.map(c=>({morningId:c.morningId,patientId:'PAT-'+c.morningId}))};
   }
   return {success:true};
 };
 await assert.rejects(f.api.next(),/יש לאשר/);assert.equal(batches.length,0);
 f.element('approve-contact-updates').checked=true;await f.api.next();
 assert.equal(batches.length,2);assert.equal(batches[0].allowContactUpdates,true);
 assert.equal(batches[0].clients[0].approveMobile,true);assert.equal(batches[0].clients[0].approveEmail,false);
 assert.equal(batches[0].clients[1].approveMobile,false);assert.equal(batches[0].clients[1].approveEmail,true);
 assert.equal(batches[0].clients[2].approveEmail,undefined);assert.equal(batches[1].allowContactUpdates,false);
 assert.equal(s.finished,true);
});
