import {contactBootstrap,contactCore} from '../onboarding/contact-policy.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import vm from 'node:vm';
import {liveCore,liveFiles} from '../visits/production.js';
import {initial,messageText} from '../visits/preferences.js';
import {backendFiles} from '../onboarding/google.js';

const core=readFileSync('apps-script/Code.gs','utf8'),bootstrap=readFileSync('distribution/ClinicBootstrap.gs','utf8');
const resource={ownerEmail:'owner@example.org',spreadsheetId:'sheet',bootstrapSecret:'demo'};
const files=backendFiles(liveCore(contactCore(core,'production')),contactBootstrap(bootstrap,'production'),resource);
const token='a'.repeat(64),other='b'.repeat(64);
const hash=t=>createHash('sha256').update(t).digest('hex');
const slot=new Date(Date.now()+604800000).toISOString().slice(0,10)+'T10:00';
const make={action:'clinicVisits',op:'create',patient:'private-id',reason:2,slots:[slot],token,hours:6,duration:50};
function clinic(env='production'){
 const props={PILOT_INITIALIZED:'true',SPREADSHEET_ID:'sheet',MORNING_ENV:env,APP_ACCESS_TOKEN:'test-password'};
 const sheets=new Map();let locked=false;
 function insert(name){
   assert.ok(locked);assert.ok(!sheets.has(name));
   const rows=[[]],sheet={rows,hideSheet(){},getLastRow:()=>rows.length,getRange:(addr,col,n=1,width=1)=>{
     assert.ok(locked);
     const i=typeof addr==='string'?0:addr-1,j=typeof addr==='string'?(addr==='A1'?0:1):col-1;
     return {getValue:()=>rows[i][j],setValue:v=>rows[i][j]=v,
       getValues:()=>rows.slice(i,i+n).map(row=>row.slice(j,j+width)),
       setValues:v=>{rows[i]=v[0];},
       createTextFinder:id=>({matchEntireCell(){return this;},matchCase(){return this;},findNext(){
         const match=rows.findIndex(r=>r[0]===id);return match<0?null:{getRow:()=>match+1};
       }})};
   }};
   sheets.set(name,sheet);return sheet;
 }
 const ctx=vm.createContext({
   Utilities:{DigestAlgorithm:{SHA_256:1},computeDigest:(_,t)=>[...Buffer.from(hash(t),'hex')],
     parseDate:s=>new Date(s+'Z'),formatDate:d=>d.toISOString().slice(0,16)},
   SpreadsheetApp:{openById:()=>({getId:()=>props.SPREADSHEET_ID,insertSheet:insert,getSheetByName:n=>sheets.get(n)}),flush(){}},
   PropertiesService:{getScriptProperties:()=>({getProperty:k=>props[k]})},
   LockService:{getScriptLock:()=>({tryLock:()=>locked=true,hasLock:()=>locked,releaseLock:()=>locked=false})},
   ContentService:{MimeType:{JSON:1},createTextOutput:s=>({setMimeType:()=>s})}
 });
 vm.runInContext(files.filter(f=>f.type==='SERVER_JS').map(f=>f.source).join('\n'),ctx);
 ctx.readData_=()=>({environment:env,success:true,clinicSettings:{}});
 ctx.patients_=()=>[{id:'private-id',name:'secret',phone:'private-number',status:'פעיל'}];
 const run=(p,auth=false)=>JSON.parse(ctx.doPost({postData:{contents:JSON.stringify({...p,...(auth?{accessToken:props.APP_ACCESS_TOKEN}:{})})}}));
 return {run,staff:p=>run(p,true),guest:(op,extra={})=>run({action:'visitGuest',op,token,...extra}),sheets,props};
}

test('fresh production asset and authorized upgrade yield identical private scripts',()=>{
 const old=backendFiles(core,bootstrap,resource);
 const upgrade=files=>files.map(f=>f.name==='Code'?{...f,source:contactCore(f.source,'production')}:f.name==='OnboardingBootstrap'?{...f,source:contactBootstrap(f.source,'production')}:f);
 assert.deepEqual(liveFiles(upgrade(old),resource),files);
 assert.deepEqual(upgrade(liveFiles(old,resource)),files);
 assert.deepEqual(liveFiles(files,resource),files);
 assert.throws(()=>liveFiles(old,{...resource,ownerEmail:'another@example.org'}));
 assert.throws(()=>liveCore(core.replace('req.accessToken!==secret','false')));
 assert.throws(()=>liveCore(core.replace('lock.tryLock','missing')));
 assert.ok(readFileSync('onboarding/wizard.js','utf8').includes("requestedEnvironment==='production'?'clinic-live.gs':'clinic-core.gs'"));
});
test('public links give one choice in one clinic and never expose private details',()=>{
 const a=clinic(),b=clinic(),sb=clinic('sandbox');
 assert.equal(a.run(make).code,'AUTH');assert.equal(a.run({action:'clinicVisits',op:'list'}).code,'AUTH');
 assert.equal(sb.staff(make).success,false);assert.equal(sb.sheets.size,0);
 assert.equal(a.staff({...make,patient:'other'}).success,false);
 assert.equal(a.staff(make).offers.length,1);assert.equal(a.staff(make).offers.length,1);
 assert.equal(a.staff({...make,token:other}).success,false);
 assert.equal(b.guest('open').success,false);assert.equal(b.sheets.size,0);
 assert.equal(a.guest('list').success,false);
 const view=a.guest('open');assert.deepEqual(Object.keys(view).sort(),['apiVersion','duration','slots','success','until']);
 assert.deepEqual(view.slots,[slot]);assert.equal(a.guest('open',{token:other}).success,false);
 assert.equal(a.guest('reply',{answer:slot.replace('10:00','11:00')}).success,false);
 assert.equal(a.guest('reply',{answer:slot}).accepted,true);
 assert.equal(a.guest('reply',{answer:'none'}).accepted,undefined);
 const action=op=>a.staff({action:'clinicVisits',op,id:hash(token)}).offers[0];
 assert.equal(action('list').answer,slot);assert.equal(action('list').token,undefined);
 assert.equal(action('log').status,'logged');assert.equal(action('confirm').status,'confirmed');
 assert.equal(a.staff({...make,token:other}).success,false);
 assert.deepEqual([...a.sheets.keys()],['_TheraPayVisits']);
});
test('expired, cancelled and declined offers cannot be used to book a slot',()=>{
 const a=clinic();a.staff(make);
 a.staff({action:'clinicVisits',op:'cancel',id:hash(token),expected:'waiting'});
 assert.equal(a.guest('open').success,false);
 assert.equal(a.staff({...make,token:other}).success,true);
 assert.equal(a.guest('reply',{answer:'none',token:other}).accepted,true);
 assert.equal(a.staff({action:'clinicVisits',op:'archive',id:hash(other)}).offers[0].status,'archived');
 const b=clinic();b.staff(make);
 const row=b.sheets.get('_TheraPayVisits').rows[1];row[1]=JSON.stringify({...JSON.parse(row[1]),until:1});
 assert.equal(b.guest('reply',{answer:slot}).success,false);
 assert.equal(b.staff({action:'clinicVisits',op:'list'}).offers[0].status,'expired');
});
test('preferences are private, shared within a clinic, guarded against concurrent updates',()=>{
 const a=clinic(),b=clinic();
 const prefs={...initial,days:[{ranges:[['08:00','12:00'],['14:00','18:00']],starts:['13:15']},null,null,null,null,null,null]};
 const save={action:'saveVisitPreferences',value:prefs,revision:0};
 assert.equal(a.run(save).code,'AUTH');assert.equal(a.staff(save).visitPrefs.revision,1);
 assert.equal(a.staff(save).code,'CONFLICT');
 assert.deepEqual(a.staff({action:'getAllData'}).clinicSettings.visitPrefs.value,prefs);
 assert.equal(b.staff({action:'getAllData'}).clinicSettings.visitPrefs.value,null);
 assert.equal(a.staff({action:'visitVersion'}).liveVisits,1);
 assert.equal(clinic('sandbox').staff({action:'getAllData'}).clinicSettings.liveVisits,undefined);
});
test('production messages and patient page contain no trial warnings, app session or sample patient',()=>{
 for(const index of [0,1,2,3]){
   const data={index,slot,name:'שם',link:'https://example.org/#d=deploy&t=value'};
   assert.doesNotMatch(messageText(initial,{...data,live:true}),/בדיקת|לדוגמה/);
   assert.match(messageText(initial,data),/בדיקת/);
 }
 const page=['html','js'].map(ext=>readFileSync('visits/appointment.'+ext,'utf8')).join('');
 assert.doesNotMatch(page,/accessToken|localStorage|sessionStorage|PAT-DEMO|בדיקה|scheduleCall|clinicVisits/);
});
