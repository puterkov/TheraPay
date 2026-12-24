// This module builds the private clinic script both during deployment and on
// an owner-approved upgrade. No patient or credential is part of the source.
import {validatePreferences} from './preferences.js?v=live1';
import {passwordPolicyFiles} from '../onboarding/upgrade.js';

function visitClinic_(){
  const props=PropertiesService.getScriptProperties();
  const id=PILOT_BOOTSTRAP.spreadsheetId;
  if(!id||props.getProperty('MORNING_ENV')!=='production'||props.getProperty('PILOT_INITIALIZED')!=='true'||props.getProperty('SPREADSHEET_ID')!==id)
    fail_('תיאום הפגישות אינו פעיל בקליניקה זו.');
  const clinic=spreadsheet_();
  if(clinic.getId()!==id)fail_('גיליון הקליניקה אינו תואם.');
  return clinic;
}
function visitSheet_(name,create){
  const clinic=visitClinic_(),marker='TheraPay.live.1.'+name;
  let sheet=clinic.getSheetByName(name);
  if(sheet){
    if(sheet.getRange('A1').getValue()!==marker)fail_('קיימת לשונית אחרת באותו שם. לא בוצע שינוי.');
  }else if(create){
    sheet=clinic.insertSheet(name);
    sheet.getRange('A1').setValue(marker);
    sheet.hideSheet();
    SpreadsheetApp.flush();
  }
  return sheet;
}
function livePrefs_(req){
  const writing=req.action==='saveVisitPreferences';
  if(writing)try{validatePreferences(req.value);}catch(err){fail_(err.message);}
  const sheet=visitSheet_('_TheraPayVisitSettings',writing);
  const source=sheet&&sheet.getRange('B1').getValue();
  const current=source?JSON.parse(source):{revision:0,value:null};
  if(source){
    if(!Number.isSafeInteger(current.revision)||current.revision<1)fail_('לא ניתן לקרוא את הגדרות התיאום.');
    validatePreferences(current.value);
  }
  if(writing){
    if(current.revision!==req.revision)fail_('ההגדרות השתנו במכשיר אחר. רעננו את הנתונים לפני שמירה נוספת.','CONFLICT');
    current.value=req.value;current.revision++;
    sheet.getRange('B1').setValue(JSON.stringify(current));
    SpreadsheetApp.flush();
  }
  return {value:current.value,revision:current.revision,schema:2};
}
function visitHash_(token){
  if(typeof token!=='string'||!/^[a-f0-9]{64}$/.test(token))fail_('קישור לא תקין.');
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,token).map(b=>('0'+(b&255).toString(16)).slice(-2)).join('');
}
function visitClock_(timestamp){
  return Utilities.formatDate(new Date(timestamp),'Asia/Jerusalem',"yyyy-MM-dd'T'HH:mm");
}
function liveSchedule_(req,guest){
  const now=Date.now(),local=visitClock_(now),op=req.op;
  const invalid=()=>fail_('הקישור אינו זמין או שפג תוקפו. אפשר לבקש קישור חדש.');
  const valid=s=>typeof s==='string'&&/^\d{4}-\d\d-\d\dT([01]\d|2[0-3]):[0-5]\d$/.test(s);
  if(guest&&op!=='open'&&op!=='reply')return invalid();
  const id=guest||op==='create'?visitHash_(req.token):req.id;
  const sheet=visitSheet_('_TheraPayVisits',!guest&&op==='create');
  const count=sheet?sheet.getLastRow()-1:0;
  const result={success:true};
  function decode(row){
    const o=JSON.parse(row[1]);
    if(typeof o.id!=='string'||(o.status==='waiting'&&visitHash_(o.token)!==o.id)||!['waiting','selected','logged','confirmed','declined','cancelled','archived'].includes(o.status))fail_('רשומת תיאום לא תקינה.');
    if(o.id!==row[0]||!/^[a-f0-9]{64}$/.test(o.id)||!Array.isArray(o.slots)||!o.slots.every(valid))fail_('רשומת תיאום לא תקינה.');
    if(o.status==='waiting'&&(o.until<=now||!o.slots.some(s=>s>local)))o.status='expired';
    return o;
  }
  function write(o,index){
    if(o.status!=='waiting')delete o.token;
    sheet.getRange(index+2,1,1,2).setValues([[o.id,JSON.stringify(o)]]);
    SpreadsheetApp.flush();
  }
  if(guest){
    if(!count)return invalid();
    const cell=sheet.getRange(2,1,count,1).createTextFinder(id).matchEntireCell(true).matchCase(true).findNext();
    if(!cell)return invalid();
    const index=cell.getRow()-2,o=decode(sheet.getRange(index+2,1,1,2).getValues()[0]);
    if(o.id!==id||o.until<=now||['expired','cancelled'].includes(o.status))return invalid();
    if(o.status!=='waiting')return {success:true,received:true};
    if(!Number.isInteger(o.duration)||!Number.isFinite(o.until)||o.token!==req.token)return invalid();
    const slots=o.slots.filter(s=>s>local);
    if(op==='open')return {success:true,slots,duration:o.duration,until:o.until};
    if(req.answer!=='none'&&!slots.includes(req.answer))return invalid();
    o.answer=req.answer;
    o.status=o.answer==='none'?'declined':'selected';
    write(o,index);
    return {success:true,received:true,accepted:true};
  }
  const items=count?sheet.getRange(2,1,count,2).getValues().map(decode):[];
  const index=items.findIndex(o=>o.id===id),offer=items[index];
  const list=()=>({success:true,offers:items.slice().reverse().map(o=>{
    if(o.status!=='waiting')delete o.token;
    return o;
  })});
  if(op==='list')return list();
  if(op==='create'){
    const {duration,patient,reason,slots,hours}=req;
    if(offer){
      if(offer.patient!==patient||offer.reason!==reason||offer.duration!==duration||JSON.stringify(offer.slots)!==JSON.stringify(slots))fail_('נדרשת הצעה חדשה.');
      return list();
    }
    if(!Number.isInteger(duration)||duration<10||duration>180||!Number.isInteger(hours)||hours<1||hours>72||
      ![0,1,2].includes(reason)||!Array.isArray(slots)||slots.length<1||slots.length>10||new Set(slots).size!==slots.length)fail_('פרטי ההצעה אינם תקינים.');
    if(!patient||!patients_().some(p=>p.id===patient&&p.status!=='לא פעיל'))fail_('יש לבחור מטופל פעיל בקליניקה.');
    for(const s of slots){
      if(!valid(s))fail_('מועד לא תקין.');
      const date=Utilities.parseDate(s,'Asia/Jerusalem',"yyyy-MM-dd'T'HH:mm");
      if(visitClock_(date.getTime())!==s||s<=local||date.getTime()<=now||date.getTime()>now+120*86400000)fail_('יש לבחור מועד עתידי בטווח של 120 יום.');
      for(const item of items){
        const reserved=item.status==='waiting'?item.slots:['selected','logged','confirmed'].includes(item.status)?[item.answer]:[];
        if(reserved.some(t=>{
          const delta=(Date.parse(t+'Z')-Date.parse(s+'Z'))/60000;
          return delta<duration&&delta> -item.duration;
        }))fail_('המועד שמור להצעה אחרת. רעננו את רשימת העדכונים.');
      }
    }
    const next={id,token:req.token,patient,reason,slots,duration,created:now,until:now+hours*3600000,status:'waiting'};
    write(next,items.length);items.push(next);
    return list();
  }
  if(!offer)return invalid();
  if(op==='cancel'&&['waiting','selected'].includes(offer.status)&&req.expected===offer.status)offer.status='cancelled';
  else if(op==='log'&&offer.status==='selected')offer.status='logged';
  else if(op==='confirm'&&offer.status==='logged')offer.status='confirmed';
  else if(op==='archive'&&offer.status==='declined')offer.status='archived';
  else fail_('מצב ההצעה השתנה. יש לרענן את העדכונים.');
  write(offer,index);
  return list();
}
function visitGuest_(req){
  const invalid={success:false,message:'הקישור אינו זמין או שפג תוקפו. אפשר לבקש קישור חדש.'};
  if(!['open','reply'].includes(req.op)||typeof req.token!=='string'||!/^[a-f0-9]{64}$/.test(req.token))return json_(invalid);
  const lock=LockService.getScriptLock();
  if(!lock.tryLock(8000))return json_({success:false,message:'המערכת עסוקה. נסו שוב בעוד רגע.'});
  try{return json_(liveSchedule_(req,true));}catch(ignore){return json_(invalid);}
  finally{lock.releaseLock();}
}
const handlers=[validatePreferences,visitClinic_,visitSheet_,livePrefs_,visitHash_,visitClock_,liveSchedule_,visitGuest_];
const source=handlers.map(fn=>fn.toString()).join('\n');
const marker='// TheraPay private scheduling v1';
const auth="var secret=PropertiesService.getScriptProperties().getProperty('APP_ACCESS_TOKEN');";
const read="if(req.action==='getAllData')result=readData_();";
const routes=[
 "if(req.action==='getAllData'){",
 "      result=readData_();",
 "      if(result.environment==='production'){",
 "        result.clinicSettings.liveVisits=1;",
 "        try{result.clinicSettings.visitPrefs=livePrefs_(req);}catch(ignore){result.clinicSettings.visitPrefs={error:true};}",
 "      }",
 "    }else if(req.action==='saveVisitPreferences')result={success:true,visitPrefs:livePrefs_(req)};",
 "    else if(req.action==='visitVersion'){visitClinic_();result={success:true,liveVisits:1};}",
 "    else if(req.action==='clinicVisits')result=liveSchedule_(req,false);"
].join('\n');
const guest="if(req.action==='visitGuest')return visitGuest_(req);";
export function liveCore(core){
  core=core.replace(/\r\n/g,'\n');
  if(core.includes(marker)){
    if(core.endsWith(marker+'\n'+source)&&core.includes(guest)&&core.includes(routes))return core;
    throw Error('קיים עדכון תיאום אחר. לא בוצע שינוי.');
  }
  const before=core.split(read)[0];
  if(core.split(read).length!==2||core.split(auth).length!==2||!before.includes(auth)||!before.includes('req.accessToken!==secret')||
     !before.includes('lock.tryLock(')||handlers.some(fn=>core.includes('function '+fn.name+'(')))throw Error('גרסת הקליניקה אינה מתאימה לעדכון אוטומטי.');
  return core.replace(auth,guest+'\n    '+auth).replace(read,routes).trimEnd()+'\n'+marker+'\n'+source;
}
export function liveFiles(files,resources){
  // Only inspect owner and manifest here. Never apply unrelated password changes.
  passwordPolicyFiles(files,resources);
  const copy=files.map(({name,type,source})=>({name,type,source}));
  const core=copy.find(f=>f.name==='Code');
  if(copy.some(f=>f.name==='VisitPreferences'||(f.name!=='Code'&&handlers.some(fn=>f.source.includes('function '+fn.name+'(')))))throw Error('יש תוספות אחרות בסקריפט. לא בוצע שינוי.');
  core.source=liveCore(core.source.replace(/\r\n/g,'\n').trimEnd());
  return copy;
}
