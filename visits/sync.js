import {onboardingConfig} from '../onboarding-config.js';
import {googleRequest,GOOGLE_SCOPES} from '../onboarding/google.js';
import {passwordPolicyFiles} from '../onboarding/upgrade.js';
import {validatePreferences} from './preferences.js?v=live1';

export function loadGoogle(){
  if(window.google?.accounts?.oauth2)return Promise.resolve();
  return new Promise((resolve,reject)=>{
    const script=document.createElement('script');
    script.src='https://accounts.google.com/gsi/client';
    script.referrerPolicy='strict-origin-when-cross-origin';
    script.async=true;script.onload=resolve;script.onerror=reject;
    document.head.append(script);
  });
}
function authorize(){
  return new Promise((resolve,reject)=>{
    const fail=()=>reject(Error('אישור החשבון לא הושלם. אפשר לנסות שוב.'));
    const client=window.google.accounts.oauth2.initTokenClient({
      client_id:onboardingConfig.googleClientId,scope:GOOGLE_SCOPES.join(' '),
      callback:r=>r.access_token?resolve(r.access_token):fail(),error_callback:fail
    });
    client.requestAccessToken({prompt:'select_account'});
  });
}

// This handler runs only behind the clinic's existing password check and script lock.
function visitPrefs_(req){
  const props=PropertiesService.getScriptProperties();
  if(props.getProperty('MORNING_ENV')!=='sandbox'||props.getProperty('SPREADSHEET_ID')!==PILOT_BOOTSTRAP.spreadsheetId)
    fail_('הסנכרון זמין רק בקליניקת הבדיקה.');
  const ss=spreadsheet_(),name='TheraPayVisitSettings',marker='TheraPay.VisitSettings.1';
  if(ss.getId()!==PILOT_BOOTSTRAP.spreadsheetId)fail_('גיליון הקליניקה אינו תואם.');
  let sheet=ss.getSheetByName(name),record={revision:0,value:null};
  if(sheet){
    const row=sheet.getRange('A1:B1').getValues()[0];
    if(row[0]!==marker)fail_('קיימת לשונית אחרת באותו שם. לא בוצע שינוי.');
    record=JSON.parse(row[1]);
    if(!Number.isSafeInteger(record.revision)||record.revision<1)fail_('גרסת הגדרות התיאום אינה תקינה.');
    validatePreferences(record.value);
  }
  if(req.action==='saveVisitPreferences'){
    if(req.revision!==record.revision)fail_('ההגדרות השתנו במכשיר אחר. רעננו את הנתונים לפני שמירה נוספת.','CONFLICT');
    try{validatePreferences(req.value);}catch(err){fail_(err.message);}
    record={revision:record.revision+1,value:req.value};
    if(!sheet)sheet=ss.insertSheet(name);
    sheet.getRange('A1:B1').setValues([[marker,JSON.stringify(record)]]);
    SpreadsheetApp.flush();
  }
  return {revision:record.revision,value:record.value,schema:2};
}
const route="if(req.action==='getAllData')result=readData_();";
const replacement=[
  "if(req.action==='getAllData'){",
  "      result=readData_();",
  "      if(result.environment==='sandbox'){",
  "        try{result.clinicSettings.visitPrefs=visitPrefs_(req);}catch(ignore){result.clinicSettings.visitPrefs={error:true};}",
  "      }",
  "    }else if(req.action==='getVisitPreferences'||req.action==='saveVisitPreferences')result={success:true,visitPrefs:visitPrefs_(req)};"
].join('\n');
const clean=files=>files.map(({name,type,source})=>({name,type,source}));
const canonical=files=>JSON.stringify(clean(files).sort((a,b)=>a.name.localeCompare(b.name)).map(f=>({...f,source:f.source.replace(/\r\n/g,'\n').trim()})));
export function preferenceFiles(files,resources){
  // Reuse owner, sheet and manifest checks. Discard all password patch output.
  passwordPolicyFiles(files,resources);
  const copy=clean(files),core=copy.find(f=>f.name==='Code');
  const extra={name:'VisitPreferences',type:'SERVER_JS',source:validatePreferences.toString()+'\n'+visitPrefs_.toString()};
  const existing=copy.find(f=>f.name===extra.name);
  if(existing&&canonical([existing])===canonical([extra])&&core.source.includes(replacement))return copy;
  const before=core.source.split(route)[0].split('function clinicDoPost(e)')[1];
  if(existing||core.source.split(route).length!==2||!before?.includes('req.accessToken!==secret')||!before.includes('lock.tryLock(')||copy.some(f=>/function (visitPrefs_|validatePreferences)\(/.test(f.source)))
    throw Error('גרסת הקליניקה אינה מזוהה לעדכון. לא בוצע שינוי.');
  core.source=core.source.replace(route,replacement);
  return [...copy,extra];
}

// Replace only the exact, unmodified v1 handler installed by this sandbox.
export async function upgradePreferenceFiles(files,resources){
  const previous=files.find(f=>f.name==='VisitPreferences'&&f.type==='SERVER_JS');
  if(previous){
    const bytes=new TextEncoder().encode(previous.source.replace(/\r\n/g,'\n').trim());
    const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),n=>n.toString(16).padStart(2,'0')).join('');
    if(hash==='7ddf0d189c00d7e17d1f9d05e941ff7439190b83ae98c742624ca4edb6ae948f'){
      const copy=clean(files),core=copy.find(f=>f.name==='Code');
      if(core?.source.split(replacement).length!==2)throw Error('גרסת הסנכרון הקיימת אינה מזוהה.');
      core.source=core.source.replace(replacement,route);
      return preferenceFiles(copy.filter(f=>f.name!=='VisitPreferences'),resources);
    }
  }
  return preferenceFiles(files,resources);
}
export async function activateSync(endpoint,active,report,live=false,morning=false){
  const token=await authorize();
  const tag=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(endpoint))),x=>x.toString(16).padStart(2,'0')).join('');
  const isTrial=tag==='857232fbf14e89db5541b63cf993d31fae83c9b8d71eb22a28080fc7a59f1881';
  if(!active()||(live&&isTrial)||(!live&&!morning&&!isTrial)||!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(endpoint))throw Error('יש להתחבר לקליניקה המתאימה.');
  report('מאמת את גיליון הקליניקה…');
  const request=(path,options)=>{if(!active())throw Error('החיבור לקליניקה השתנה.');return googleRequest(token,path,options);};
  const account=await request('https://www.googleapis.com/oauth2/v3/userinfo');
  if(!account.email_verified||!account.email)throw Error('נדרש החשבון שבו הוקמה הקליניקה.');
  const deploymentId=endpoint.split('/').at(-2);
  const q="trashed = false and 'me' in owners and appProperties has { key='therapayDeploymentId' and value='"+deploymentId+"' }";
  const found=await request('https://www.googleapis.com/drive/v3/files?q='+encodeURIComponent(q)+'&fields=files(id,appProperties),nextPageToken&pageSize=2');
  const file=found.files?.[0],marker=file?.appProperties;
  if(found.nextPageToken||found.files?.length!==1||!file.id||marker?.therapayPilot!=='v1'||marker.therapayDeploymentId!==deploymentId||!marker.therapayScriptId)
    throw Error('לא נמצא גיליון קליניקה תואם בחשבון הזה. בחרו את החשבון שבו הוקמה הקליניקה.');
  const base='https://script.googleapis.com/v1/projects/'+encodeURIComponent(marker.therapayScriptId);
  const project=await request(base);
  if(project.parentId!==file.id)throw Error('הסקריפט אינו שייך לגיליון שנבחר.');
  const path=base+'/deployments/'+deploymentId;
  async function current(){
    const deployment=await request(path);
    if(deployment.deploymentId!==deploymentId||!deployment.entryPoints?.some(e=>e.webApp?.url===endpoint)||!Number.isInteger(deployment.deploymentConfig?.versionNumber))
      throw Error('לא ניתן לאמת את כתובת הקליניקה.');
    return deployment.deploymentConfig;
  }
  const config=await current(),version=config.versionNumber;
  const published=await request(base+'/content?versionNumber='+version);
  const patch=morning?async(files,resources)=>{
    passwordPolicyFiles(files,resources);
    const copy=clean(files),bootstrap=copy.find(f=>f.name==='OnboardingBootstrap');
    if(live)bootstrap.source=(await import('../onboarding/morning-sync.js?v=live1')).productionBootstrap(bootstrap.source);
    else{
      const {contactCore,contactBootstrap}=await import('../onboarding/contact-policy.js?v=contact1');
      const core=copy.find(f=>f.name==='Code');
      bootstrap.source=contactBootstrap(bootstrap.source);
      core.source=contactCore(core.source);
    }
    return copy;
  }:live?(await import('./production.js?v=live1')).liveFiles:upgradePreferenceFiles;
  const updated=await patch(published.files,{spreadsheetId:file.id,ownerEmail:account.email});
  if(canonical(updated)===canonical(published.files))return;
  const changed=()=>Error('יש שינויים נוספים בסקריפט. הסנכרון נעצר כדי לשמור עליהם.');
  const head=async()=>canonical((await request(base+'/content')).files);
  const original=await head();
  if(original!==canonical(published.files)&&original!==canonical(updated))throw changed();
  report(morning?'מפעיל סנכרון מטופלים מ־Morning…':live?'מפעיל תיאום פגישות בקליניקה…':'מפעיל סנכרון בקליניקת הבדיקה…');
  if(original!==canonical(updated))await request(base+'/content',{method:'PUT',body:{files:updated}});
  if(await head()!==canonical(updated))throw changed();
  const next=await request(base+'/versions',{method:'POST',body:{description:morning?(live?'TheraPay Morning sync v2':'TheraPay sandbox Morning sync v2'):live?'TheraPay private scheduling v1':'TheraPay sandbox visit preferences v2'}});
  if(!Number.isInteger(next.versionNumber)||canonical((await request(base+'/content?versionNumber='+next.versionNumber)).files)!==canonical(updated))throw changed();
  if((await current()).versionNumber!==version)throw changed();
  await request(path,{method:'PUT',body:{deploymentConfig:{scriptId:marker.therapayScriptId,versionNumber:next.versionNumber,manifestFileName:config.manifestFileName||'appsscript',description:config.description||'TheraPay onboarding pilot'}}});
  if((await current()).versionNumber!==next.versionNumber)throw Error('לא ניתן לאמת את עדכון הסקריפט. רעננו את הקליניקה.');
}
