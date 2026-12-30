import {contactCore,contactBootstrap,sandboxPlan_} from '../onboarding/contact-policy.js';
import {sandboxBootstrap,productionBootstrap,morningPlan_} from '../onboarding/morning-sync.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {backendFiles,provisionWorkspace,googleRequest,workspaceProperties} from '../onboarding/google.js';
const core=fs.readFileSync(new URL('../apps-script/Code.gs',import.meta.url),'utf8');
const bootstrap=fs.readFileSync(new URL('../distribution/ClinicBootstrap.gs',import.meta.url),'utf8');

test('Google failures identify the failed operation without exposing submitted data or quoted source',async()=>{
 const privateText='bootstrap-token-and-private-user-name';
 await assert.rejects(googleRequest('private-google-token','https://sheets.googleapis.com/v4/spreadsheets',{method:'POST',body:{properties:{title:privateText}},fetchImpl:async()=>({ok:false,status:400,json:async()=>({error:{status:'INVALID_ARGUMENT',message:privateText,details:[{fieldViolations:[{field:'properties.locale',description:privateText}]}]}})})}),error=>{
  assert.match(error.message,/יצירת גיליון פרטי/);assert.match(error.message,/400.*INVALID_ARGUMENT.*properties.locale/);assert.ok(!error.message.includes(privateText));assert.ok(!error.message.includes('private-google-token'));return true;
 });
 await assert.rejects(googleRequest('token','https://script.googleapis.com/v1/projects/P1/content',{method:'PUT',fetchImpl:async()=>({ok:false,status:400,json:async()=>({error:{status:privateText,message:privateText}})})}),error=>{assert.match(error.message,/שמירת קוד הבקנד/);assert.ok(!error.message.includes(privateText));return true;});
});

test('real deployment URLs fit Drive property limits and survive resumable workspace discovery',async()=>{
 const deploymentId='AKfycb'+ 'x'.repeat(82),backendUrl='https://script.google.com/macros/s/'+deploymentId+'/exec';
 const props=workspaceProperties({scriptId:'s'.repeat(58),deploymentId,backendUrl});
 for(const [key,value] of Object.entries(props))assert.ok(Buffer.byteLength(key+value,'utf8')<=124,key+' exceeds Drive property limit');
 let created=false;
 const result=await provisionWorkspace({token:'token',ownerEmail:'owner@example.com',clinicName:'Clinic',core,bootstrap,request:async(t,url,opt={})=>{
  if(url.includes('/drive/v3/files?q='))return {files:[{id:'S1',appProperties:props}]};
  if(url.includes('/drive/v3/files/S1?'))return {appProperties:props};
  if(url.includes('values:batchGet'))return {valueRanges:[{},{}]};
  if(url.includes('values:batchUpdate'))return {};
  if(url.endsWith('/projects/'+props.therapayScriptId))return {parentId:'S1'};
  if(url.endsWith('/content'))return {files:[{name:'OnboardingBootstrap',source:'var PILOT_BOOTSTRAP = '+JSON.stringify({ownerEmail:'owner@example.com',spreadsheetId:'S1',bootstrapSecret:'recovered-private-secret'})+';\n'}]};
  if(opt.method==='POST')created=true;
  throw new Error('Unexpected '+url);
 }});
 assert.equal(result.backendUrl,backendUrl);assert.equal(result.deploymentId,deploymentId);assert.equal(created,false);
});
test('generated backend contains no user Morning keys and uses only the specified owner spreadsheet',()=>{
 const files=backendFiles(core,bootstrap,{ownerEmail:'owner@example.com',spreadsheetId:'S1',bootstrapSecret:'bootstrap-only',registryUrl:'https://script.google.com/macros/s/REGISTRY/exec'});
 assert.equal(files.length,3);assert.match(files[0].source,/function clinicDoPost/);assert.ok(!files[0].source.includes('function doPost('));assert.match(files[1].source,/"spreadsheetId":"S1"/);
 new vm.Script(files.filter(f=>f.type==='SERVER_JS').map(f=>f.source).join('\n'));
 const manifest=JSON.parse(files.find(f=>f.type==='JSON').source);assert.equal(manifest.webapp.executeAs,'USER_DEPLOYING');
});
test('workspace creation checkpoints only resource metadata, and never overwrites an unrelated sheet',async()=>{
 const calls=[],checkpoints=[];let marker={therapayPilot:'v1'},hasScript=false;
 const request=async(token,url,options={})=>{calls.push({url,...options});
 if(url.includes('/drive/v3/files?q='))return {files:[]};
 if(url==='https://sheets.googleapis.com/v4/spreadsheets'){
  assert.equal(options.method,'POST');assert.deepEqual(options.body.properties,{title:'TheraPay · Clinic',timeZone:'Asia/Jerusalem'});
  assert.deepEqual(options.body.sheets.map(s=>s.properties.title),['Patients','Appointments']);
  return {spreadsheetId:'S1'};
 }
 if(options.method==='PATCH'){marker=options.body.appProperties;return {};}
 if(url.includes('/drive/v3/files/S1?'))return {id:'S1',appProperties:marker};
 if(url.includes('values:batchGet'))return {valueRanges:[{},{}]};if(url.includes('values:batchUpdate'))return {};
 if(url==='https://script.googleapis.com/v1/projects'&&options.method==='POST'){hasScript=true;return {scriptId:'P1'};}
 if(url.endsWith('/projects/P1'))return {parentId:'S1'};
 if(url.endsWith('/content'))return options.method==='PUT'?{}:{files:[]};
 if(url.endsWith('/versions'))return {versionNumber:1};
 if(url.endsWith('/deployments'))return options.method==='POST'?{deploymentId:'D1',entryPoints:[{webApp:{url:'https://script.google.com/macros/s/D1/exec'}}]}:{deployments:[]};
 throw new Error('Unexpected '+url);
 };
 const result=await provisionWorkspace({token:'short-lived-google-token',ownerEmail:'owner@example.com',clinicName:'Clinic',core,bootstrap,registryUrl:'registry',request,checkpoint:v=>checkpoints.push(v)});
 assert.equal(result.backendUrl,'https://script.google.com/macros/s/D1/exec');assert.equal(hasScript,true);assert.ok(result.bootstrapSecret.length>=64);
 assert.ok(!JSON.stringify(checkpoints).includes(result.bootstrapSecret));assert.ok(!JSON.stringify(checkpoints).includes('short-lived-google-token'));
 const forbidden=[];await assert.rejects(provisionWorkspace({token:'token',ownerEmail:'owner@example.com',clinicName:'Clinic',metadata:{ownerEmail:'owner@example.com',spreadsheetId:'UNRELATED'},core,bootstrap,request:async(t,url,opt={})=>{forbidden.push(opt.method);return {id:'UNRELATED',appProperties:{}};}}),/לא שינינו/);assert.ok(!forbidden.includes('PUT'));assert.ok(!forbidden.includes('PATCH'));
});
function fixture(sync=false){
 const writes=[],requests=[];const sheets={};
 class Sheet{constructor(name,rows){this.name=name;this.rows=rows;}getName(){return this.name;}getLastRow(){return this.rows.length;}appendRow(row){this.rows.push([...row]);writes.push(this.name);}hideSheet(){}getDataRange(){return {getValues:()=>this.rows.map(r=>[...r])};}getRange(r,c,h=1,w=1){return {setValue:v=>{this.rows[r-1]??=[];this.rows[r-1][c-1]=v;writes.push(this.name);},setValues:vs=>{for(let i=0;i<h;i++)for(let j=0;j<w;j++){this.rows[r+i-1]??=[];this.rows[r+i-1][c+j-1]=vs[i][j];}writes.push(this.name);}};}}
 sheets.Patients=new Sheet('Patients',[['מזהה מטופל','שם מלא','טלפון','תעריף ברירת מחדל','סטטוס','morning_client_id','מייל']]);
 sheets.Appointments=new Sheet('Appointments',[['מזהה פגישה','תאריך ושעה','תאריך','שם המטופל','סכום לתשלום','סטטוס תשלום','אמצעי תשלום','מספר חשבונית','morning_status','pdf_url','מזהה מטופל']]);
 const props={};let locked=false;let rejectToken=false;let client={id:'M1',name:'נועה',active:true,send:false,phone:'',emails:[],taxId:'123',remarks:'keep'};
 const response=(status,data)=>({getResponseCode:()=>status,getContentText:()=>JSON.stringify(data)});
 const ss={getId:()=> 'S1',getSheetByName:name=>sheets[name],getName:()=> 'Clinic',insertSheet:name=>(sheets[name]=new Sheet(name,[]))};
 const context={console,Date,JSON,Number,String,Array,Object,Math,isFinite,isNaN,Error,
 PILOT_BOOTSTRAP:{ownerEmail:'owner@example.com',spreadsheetId:'S1',bootstrapSecret:'private-bootstrap',registryUrl:'https://script.google.com/macros/s/REGISTRY/exec'},
 SpreadsheetApp:{getActiveSpreadsheet:()=>ss,openById:id=>{assert.equal(id,'S1');return ss;},flush(){}},
 PropertiesService:{getScriptProperties:()=>({getProperty:k=>props[k],setProperty:(k,v)=>props[k]=v})},
 ContentService:{MimeType:{JSON:'json'},createTextOutput:body=>({setMimeType(){return this;},getContent:()=>body,body})},
 LockService:{getScriptLock:()=>({tryLock(){locked=true;return true;},hasLock:()=>locked,releaseLock(){locked=false;}})},
 Utilities:{formatDate:d=>d.toISOString().slice(0,10)},
 UrlFetchApp:{fetch:(url,options={})=>{requests.push({url,options});if(url.includes('/oauth/token'))return response(rejectToken?401:200,rejectToken?{}:{access_token:'short-lived-morning-token'});if(url.endsWith('/clients/search'))return response(200,{pages:2,total:101,items:[client]});if(url.endsWith('/clients/M1')){if(options.method==='put'){Object.assign(client,JSON.parse(options.payload));return response(200,client);}return response(200,client);}if(url.includes('/REGISTRY/'))return response(200,{success:true});throw new Error('Unexpected URL');}}
 };
 const contactEnv=sync==='contacts'?'sandbox':sync==='contacts-live'?'production':null;
 vm.createContext(context);vm.runInContext((contactEnv?contactCore(core,contactEnv):core).replace('function doPost(e)','function clinicDoPost(e)')+'\n'+(contactEnv?contactBootstrap(bootstrap,contactEnv):sync==='production'?productionBootstrap(bootstrap):sync?sandboxBootstrap(bootstrap):bootstrap),context);
 const call=(action,values={})=>JSON.parse(context.doPost({postData:{contents:JSON.stringify({action,...values})}}).body);
 const init={bootstrapToken:'private-bootstrap',password:'User123!',clinicName:'Clinic',defaultRate:350,morningKey:'private-key',morningSecret:'private-secret',environment:'sandbox',registrationReceipt:'minimal-receipt'};
 return {props,sheets,writes,requests,context,init,call,get client(){return client;},set rejectToken(v){rejectToken=v;}};
}
test('bootstrap rejects unauthenticated configuration and validates Morning before persisting keys',()=>{
 const f=fixture();assert.equal(f.call('initializeClinic',{...f.init,bootstrapToken:'wrong'}).code,'AUTH');assert.equal(f.requests.length,0);assert.deepEqual(f.props,{});
 f.rejectToken=true;assert.equal(f.call('initializeClinic',f.init).success,false);assert.deepEqual(f.props,{});
 f.rejectToken=false;const success=f.call('initializeClinic',f.init);assert.equal(success.success,true);assert.equal(f.props.APP_ACCESS_TOKEN,'User123!');assert.equal(f.props.SPREADSHEET_ID,'S1');assert.ok(!JSON.stringify(success).includes('private-secret'));
 const n=f.requests.length;assert.equal(f.call('initializeClinic',f.init).success,true);assert.equal(f.requests.length,n);assert.equal(f.call('initializeClinic',{...f.init,password:'replacement-password'}).success,false);assert.equal(f.props.APP_ACCESS_TOKEN,'User123!');
});
test('selected import requires contacts, preserves Morning send preference, retries without duplicates and reports only usage receipt',()=>{
 const f=fixture();f.call('initializeClinic',f.init);const payload={accessToken:f.init.password,clients:[{morningId:'M1',phone:'0541234567',email:'patient@example.com',rate:400}]};
 assert.equal(f.call('importMorningClients',payload).success,false);assert.equal(f.writes.length,0);
 assert.equal(f.call('importMorningClients',{...payload,allowContactUpdates:true}).success,true);assert.equal(f.sheets.Patients.rows.length,2);assert.equal(f.sheets.Patients.rows[1][5],'M1');assert.equal(f.client.send,false);assert.equal(f.client.taxId,'123');
 assert.equal(f.call('importMorningClients',{...payload,allowContactUpdates:true}).success,true);assert.equal(f.sheets.Patients.rows.length,2);
 const callbacks=f.requests.filter(r=>r.url.includes('/REGISTRY/'));assert.equal(callbacks.length,1);assert.deepEqual(JSON.parse(callbacks[0].options.payload),{action:'markUsed',receipt:'minimal-receipt'});
 assert.ok(f.requests.every(r=>!r.url.endsWith('/documents')));
});
test('invalid imported contacts are rejected before any remote customer read or write',()=>{
 const f=fixture();f.call('initializeClinic',f.init);const before=f.requests.length;
 assert.equal(f.call('importMorningClients',{accessToken:f.init.password,clients:[{morningId:'M1',phone:'',email:'',rate:350}],allowContactUpdates:true}).success,false);assert.equal(f.requests.length,before);assert.equal(f.writes.length,0);
});


test('bootstrap rejects weak passwords before Morning requests and accepts eight-character login credentials',()=>{
 for(const password of ['Abc12!','abcd123!','Abcdefg!','Abcd1234','Abcd123 ','Abcd123א']){
  const f=fixture();assert.equal(f.call('initializeClinic',{...f.init,password}).success,false);assert.equal(f.requests.length,0);assert.deepEqual(f.props,{});
 }
 const f=fixture();assert.equal(f.call('initializeClinic',f.init).success,true);
 assert.equal(f.call('getAllData',{accessToken:f.init.password}).success,true);
});
for(const env of ['sandbox','production'])test(env+' applies reviewed deltas only, preserves rates and refuses a stale snapshot',()=>{
 const f=fixture(env);f.init.environment=env;const auth={accessToken:f.init.password};assert.equal(f.call('initializeClinic',f.init).success,true);
 assert.equal(f.call('morningSyncVersion',auth).morningSync,1);
 assert.equal(f.call('applyMorningSync').code,'AUTH');
 const c=f.client;Object.assign(c,{mobile:'0501111111',emails:['n@example.org']});
 const plan=()=>morningPlan_(f.context.patients_(),[c],350);
 const apply=changes=>f.call('applyMorningSync',{...auth,changes});
 const first=plan();assert.equal(first[0].kind,'add');
 assert.equal(apply(first).applied,1);assert.equal(apply(first).code,'CONFLICT');
 const row=f.sheets.Patients.rows[1];row[3]=440;
 c.mobile='0522222222';c.emails=['new@example.org'];
 const changes=plan();assert.deepEqual(changes.map(p=>p.kind),['phone','email']);
 assert.equal(apply(changes.slice(0,1)).applied,1);assert.equal(row[6],'n@example.org');
 c.emails=['newer@example.org'];assert.equal(apply(changes.slice(1)).code,'CONFLICT');
 assert.equal(apply(plan()).success,true);assert.equal(row[6],'newer@example.org');
 c.active=false;assert.equal(apply(plan()).applied,1);assert.equal(row[4],'לא פעיל');
 assert.equal(f.call('importMorningClients',{...auth,clients:[{morningId:'M1',rate:200,phone:c.mobile,email:c.emails[0]}]}).success,false);
 c.active=true;assert.equal(apply(plan()).applied,1);assert.equal(row[4],'פעיל');
 assert.equal(row[3],440);assert.equal(f.sheets.Patients.rows.length,2);
 assert.ok(f.writes.every(sheet=>sheet==='Patients'));assert.ok(f.requests.every(r=>r.options.method!=='put'));
 assert.deepEqual(plan(),[]);
 assert.equal(f.call('morningSyncVersion',auth).environment,env);
 const reads=f.requests.filter(r=>r.url.includes('/api/v1/clients/'));
 assert.ok(reads.length&&reads.every(r=>r.url.startsWith(env==='production'?'https://api.greeninvoice.co.il/':'https://sandbox.d.greeninvoice.co.il/')));
 f.props.MORNING_ENV=env==='production'?'sandbox':'production';assert.equal(apply(first).success,false);assert.equal(f.call('morningSyncVersion',auth).success,false);
});
test('Morning sandbox ignores missing and unknown clients, conflicts and invalid details',()=>{
 const p={id:'pat',name:'אור',phone:'0501111111',email:'a@b.co',rate:450,status:'פעיל',morningId:'A'};
 const c={id:'B',name:p.name,phone:p.phone,emails:[p.email],active:true};
 for(const rows of [[],[c],[{...c,active:false}],[{...c,id:'A',active:undefined}],[{...c,id:'A',active:null}],[{...c,name:'זיו',phone:''}],[{...c,id:'A',phone:'',emails:[]}]]){
   assert.equal(morningPlan_([p],rows,350).filter(x=>x.kind).length,0);
 }
 assert.equal(morningPlan_([p],[{...c,id:'A',phone:'+972501111111',emails:['other@example.com','A@B.co']}],350).length,0);
 assert.throws(()=>morningPlan_([p],[c,c],350));
 assert.equal(morningPlan_([p,p],[{...c,id:'A',active:false}],350)[0].kind,undefined);
 assert.equal(morningPlan_([{...p,morningId:''}],[{...c,name:'another'}],350)[0].kind,undefined);
 const patched=sandboxBootstrap(bootstrap);assert.equal(sandboxBootstrap(patched),patched);
 assert.throws(()=>sandboxBootstrap(bootstrap.replace('req.accessToken!==secret','false')));
 assert.ok(!bootstrap.includes('applyMorningSync'));
});
test('production import checks current active status before contact edits and keeps personal rates on retry',()=>{
 const f=fixture('production');f.init.environment='production';assert.equal(f.call('initializeClinic',f.init).success,true);
 const client={morningId:'M1',rate:370,phone:'0541234567',email:'patient@example.com'};
 const run=()=>f.call('importMorningClients',{accessToken:f.init.password,clients:[client],allowContactUpdates:true});
 for(const active of [undefined,false]){f.client.active=active;assert.equal(run().success,false);}
 assert.equal(f.writes.length,0);assert.ok(f.requests.every(r=>r.options.method!=='put'));
 f.client.active=true;assert.equal(run().success,true);
 const row=f.sheets.Patients.rows[1];row[3]=440;
 assert.equal(run().success,true);assert.equal(row[3],440);assert.equal(f.sheets.Patients.rows.length,2);
});
test('sandbox upgrade keeps preexisting versions and rejects production or unrecognized changes',()=>{
 const fresh=contactBootstrap(bootstrap);
 assert.equal(contactBootstrap(sandboxBootstrap(bootstrap)),fresh);
 assert.equal(contactBootstrap(fresh),fresh);
 assert.equal(contactCore(contactCore(core)),contactCore(core));
 assert.throws(()=>contactBootstrap(productionBootstrap(bootstrap)));
 assert.throws(()=>contactBootstrap(sandboxBootstrap(bootstrap)+'\n// other'));
});
for(const env of ['production','sandbox'])for(const [phone,email] of [['0501234567',''],['','sample@example.org']])test(env+' import, sync and edit work with only '+(phone?'mobile':'email'),()=>{
 const f=fixture(env==='production'?'contacts-live':'contacts'),auth={accessToken:f.init.password};
 f.init.environment=env;
 assert.ok(f.call('initializeClinic',f.init).success);
 const c=f.client;Object.assign(c,{phone:phone||'021234567',emails:email?[email]:[]});
 const submit=()=>f.call('importMorningClients',{...auth,clients:[{morningId:'M1',phone,email,rate:350}]});
 assert.equal(f.call('morningSyncVersion',auth).contactPolicy,1);
 assert.equal(f.call('getAllData',auth).contactPolicy,1);
 assert.equal(f.call('morningSyncVersion',auth).environment,env);
 const plan=sandboxPlan_([],[c],350);assert.equal(plan[0].kind,'add');
 assert.equal(f.call('applyMorningSync',{...auth,changes:plan}).applied,1);
 const row=f.sheets.Patients.rows[1];assert.equal(row[2],phone);assert.equal(row[6],email);
 row[3]=480;row[phone?6:2]=phone?'local@example.org':'0521234567';
 assert.equal(submit().imported.length,1);assert.equal(row[3],480);assert.ok(row[6]&&row[2]);
 assert.equal(f.sheets.Patients.rows.length,2);assert.ok(f.requests.every(r=>r.options.method!=='put'));
 const p=f.context.patients_()[0];
 const edit={...auth,id:p.id,expected:p,phone,email,rate:410,status:p.status,name:p.name,requestId:'editing-contact-001'};
 assert.ok(f.call('updatePatient',edit).success);
 assert.equal(row[6],email);assert.equal(row[2],phone);
 assert.equal(f.call('addPatient',{...auth,name:'Other',rate:350,phone,email,requestId:'adding-contact-002'}).success,true);
 assert.equal(f.call('addPatient',{...auth,name:'Third',rate:350,phone:'021234567',email:'',requestId:'adding-contact-003'}).success,false);
 assert.equal(sandboxPlan_([],[{...c,phone:'021234567',emails:[]}],350)[0].kind,undefined);
});
test('production contacts upgrade covers pre-sync and already activated clinics and rejects mixed environments',()=>{
 const fresh=contactBootstrap(bootstrap,'production');
 assert.equal(contactBootstrap(productionBootstrap(bootstrap),'production'),fresh);
 assert.equal(contactBootstrap(fresh,'production'),fresh);
 assert.throws(()=>contactBootstrap(sandboxBootstrap(bootstrap),'production'));
 assert.throws(()=>contactBootstrap(contactBootstrap(bootstrap),'production'));
 assert.throws(()=>contactCore(contactCore(core),'production'));
 const f=fixture('contacts-live');
 f.init.environment='production';assert.equal(f.call('initializeClinic',f.init).contactPolicy,1);
 const auth={accessToken:f.init.password};
 f.props.MORNING_ENV='sandbox';
 assert.equal(f.call('morningSyncVersion',auth).success,false);
 assert.equal(f.call('addPatient',{...auth,name:'Invalid',rate:350,email:'test@example.org',requestId:'adding-contact-004'}).success,false);
 assert.equal(f.writes.length,0);
});
test('production import requires consent for each changed field, preserves a landline and retries safely',()=>{
 const f=fixture('contacts-live');f.init.environment='production';
 assert.ok(f.call('initializeClinic',f.init).success);
 Object.assign(f.client,{phone:'021234567',emails:['current@example.org']});
 const selected={morningId:'M1',phone:'0527777777',email:'other@example.org',rate:390,approveMobile:true};
 const submit=()=>f.call('importMorningClients',{accessToken:f.init.password,allowContactUpdates:true,clients:[selected]});
 assert.equal(submit().success,false);
 assert.ok(!f.requests.some(r=>r.options.method==='put'));
 selected.email='';assert.equal(submit().success,true);assert.equal(submit().success,true);
 assert.equal(f.client.mobile,selected.phone);assert.equal(f.client.phone,'021234567');
 assert.equal(f.client.emails[0],'current@example.org');assert.equal(f.client.send,false);
 assert.equal(f.requests.filter(r=>r.options.method==='put').length,1);
 assert.equal(f.sheets.Patients.rows.length,2);
});

for(const env of ['sandbox','production'])test(env+' private card lookup checks clinic, client and password, returns only the mobile and never writes',()=>{
 const f=fixture(env==='production'?'contacts-live':'contacts');
 f.init.environment=env;
 assert.equal(f.call('initializeClinic',f.init).phoneLookup,1);
 const auth={accessToken:f.init.password},lookup=(ids,token=auth)=>f.call('getMorningPhones',{...token,ids});
 assert.equal(f.call('getAllData',auth).phoneLookup,1);
 assert.equal(f.call('morningSyncVersion',auth).phoneLookup,1);
 const before=f.requests.length;
 assert.equal(lookup(['M1'],{}).code,'AUTH');
 for(const ids of [[],['M1','M1'],['../M1'],['1','2','3','4','5','6']])assert.equal(lookup(ids).success,false);
 assert.equal(f.requests.length,before);
 Object.assign(f.client,{mobile:'\u200e+972 058‑123–4567\u200f',phone:'021234567',emails:['private@example.org']});
 assert.deepEqual(lookup(['M1']).phones,[{id:'M1',mobile:'0581234567'}]);
 f.client.active=false;assert.equal(lookup(['M1']).code,'CONFLICT');
 f.client.active=true;f.client.id='not-M1';assert.equal(lookup(['M1']).code,'CONFLICT');
 f.client.id='M1';
 assert.equal(f.writes.length,0);
 const plan=sandboxPlan_([],[f.client],350);
 assert.equal(f.call('applyMorningSync',{...auth,changes:plan}).applied,1);
 assert.equal(f.call('importMorningClients',{...auth,clients:[{morningId:'M1',phone:'0581234567',rate:350,email:''}]}).success,true);
 assert.equal(f.sheets.Patients.rows.length,2);
 assert.equal(f.sheets.Patients.rows[1][2],'0581234567');
 assert.ok(f.requests.every(r=>r.options.method!=='put'));
 f.props.MORNING_ENV=env==='production'?'sandbox':'production';
 assert.equal(lookup(['M1']).success,false);
});
