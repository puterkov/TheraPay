export const STEPS=['היכרות','חשבון Google','הגדרות הקליניקה','חיבור Morning','בחירת מטופלים','נוסחי הודעות','סיכום'];
export const DEFAULT_EMAIL='שלום {patientName},\nמצורפת חשבונית מס־קבלה עבור הפגישות בחודש {month}, בסך {amount}.\nתודה,\n{clinicName}';
export const DEFAULT_WHATSAPP='שלום {patientName},\nעבור הפגישות בתאריכים {dates}, בחודש {month}, הסכום לתשלום הוא {amount}.\nתודה,\n{clinicName}';
export function validEmail(s){return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(s||'').trim());}
export function normalizePhone(s){
 let n=String(s||'').replace(/[^\d+]/g,'');
 n=n.replace(/^(?:\+972|00972|972)0?(?=5\d{8}$)/,'0');
 n=n.replace(/^(?:\+972|00972|972)(?=\d+$)/,'0');
 return /^5\d{8}$/.test(n)?'0'+n:n;
}
export function validPhone(s){return /^0[2-9]\d{7,8}$/.test(normalizePhone(s));}
export function validRate(n){return Number.isFinite(Number(n))&&Number(n)>0&&Math.abs(Number(n)*100-Math.round(Number(n)*100))<1e-6;}
export function validateProfile(p){const e={};if(!String(p.name||'').trim()||p.name.length>100)e.name='יש להזין שם עד 100 תווים';if(!validEmail(p.email))e.email='יש להזין כתובת מייל תקינה';return e;}
export function validClinicPassword(value){return typeof value==='string'&&value.length>=8&&value.length<=256&&/[A-Z]/.test(value)&&/[0-9]/.test(value)&&/[^\p{L}\p{N}\s]/u.test(value);}
export function validateClinic(c){const e={};if(!String(c.clinicName||'').trim()||c.clinicName.length>100)e.clinicName='יש להזין שם קליניקה';if(!validClinicPassword(c.password))e.password='לפחות 8 תווים, כולל מספר, אות גדולה באנגלית ותו מיוחד';if(c.password!==c.passwordConfirm)e.passwordConfirm='הסיסמאות אינן זהות';if(!validRate(c.defaultRate))e.defaultRate='יש להזין תעריף חיובי, עד שתי ספרות אחרי הנקודה';return e;}
export function mobileOnly(value){
 const s=String(value??'').replace(/[\u00ad\u061c\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g,'')
   .replace(/[\p{Dash_Punctuation}\u2212]/gu,'-').trim();
 if(!/^\+?[\d\s()-]+$/.test(s))return '';
 if(!/^(?:\+972|00972|972)?0?5\d{8}$/.test(s.replace(/[\s()-]/g,'')))return '';
 const phone=normalizePhone(s);
 return /^05\d{8}$/.test(phone)?phone:'';
}
export function mapMorningClient(c,rate){return {id:String(c.id||''),name:String(c.name||''),active:c.active!==false,selected:false,phone:normalizePhone(c.mobile||c.phone||''),email:(c.emails||[]).find(validEmail)||'',rate:Number(rate),originalPhone:normalizePhone(c.mobile||c.phone||''),originalEmails:Array.isArray(c.emails)?[...c.emails]:[],rateEdited:false};}
export function validateSelection(clients,flexible=false){const errors={};const seen=new Set();for(const c of clients.filter(x=>x.selected)){const e=[];if(!/^[\w-]+$/.test(c.id)||seen.has(c.id))e.push('מזהה Morning חסר או כפול');seen.add(c.id);if(!String(c.name||'').trim())e.push('חסר שם');if(flexible){
 if(!c.phone.trim()&&!c.email.trim())e.push('יש להזין נייד או מייל');
 if(c.phone.trim()&&!mobileOnly(c.phone))e.push('הזינו נייד תקין או השאירו את השדה ריק');
 if(c.email.trim()&&(!validEmail(c.email)||/^[-+=@]/.test(c.email.trim())))e.push('הזינו מייל תקין או השאירו את השדה ריק');
 }else if(!validPhone(c.phone))e.push('נדרש טלפון תקין');if(!flexible&&!validEmail(c.email))e.push('נדרש מייל תקין');if(!validRate(c.rate))e.push('נדרש תעריף חיובי');if(e.length)errors[c.id]=e;}return errors;}
export function contactChanges(clients,flexible=false){return clients.filter(c=>c.selected).filter(c=>(!flexible||c.phone.trim())&&normalizePhone(c.phone)!==c.originalPhone||(!flexible||c.email.trim())&&!c.originalEmails.some(e=>String(e).trim().toLowerCase()===c.email.trim().toLowerCase()));}
export function selectedPayload(clients,flexible=false){const errors=validateSelection(clients,flexible);if(Object.keys(errors).length)throw new Error(flexible?'יש להשלים נייד או מייל ותעריף לכל מטופל שנבחר':'יש להשלים טלפון, מייל ותעריף בכל המטופלים שנבחרו');return clients.filter(c=>c.selected).map(c=>({morningId:c.id,phone:normalizePhone(c.phone),email:c.email.trim(),rate:Number(c.rate)}));}
export function formatTemplate(text,values){return String(text||'').replace(/\{(patientName|month|dates|amount|clinicName)\}/g,(_,key)=>String(values[key]??''));}
// Deliberately excludes password, Morning keys, imported clients and Google tokens.
export function resumableMetadata(state){return {ownerEmail:state.ownerEmail||'',spreadsheetId:state.spreadsheetId||'',scriptId:state.scriptId||'',deploymentId:state.deploymentId||'',backendUrl:state.backendUrl||''};}
const RESOURCE_PREFIX='THERAPAY_PILOT_RESOURCES';
function ownerKey(email){const owner=String(email||'').trim().toLowerCase();return validEmail(owner)?RESOURCE_PREFIX+':'+encodeURIComponent(owner):null;}
export function readAccountResources(storage,email){
 const owner=String(email||'').trim().toLowerCase(),key=ownerKey(owner);if(!key)return {};
 for(const candidate of [key,RESOURCE_PREFIX]){
  try{const saved=JSON.parse(storage.getItem(candidate)||'null');if(saved&&typeof saved==='object'&&String(saved.ownerEmail||'').trim().toLowerCase()===owner)return resumableMetadata({...saved,ownerEmail:owner});}catch{}
 }
 return {};
}
export function saveAccountResources(storage,metadata){
 const owner=String(metadata.ownerEmail||'').trim().toLowerCase(),key=ownerKey(owner);
 if(!key)throw new Error('חסר חשבון Google לשמירת התקדמות ההקמה');
 storage.setItem(key,JSON.stringify(resumableMetadata({...metadata,ownerEmail:owner})));
}
export function registrationPayload(name,idToken){return {action:'register',name:String(name).trim(),idToken};}

const SETUP_PROGRESS='THERAPAY_SETUP_PROGRESS_V1';
// Tab-scoped checkpoint: never includes passwords, Google tokens, Morning keys or clients.
export function saveSetupProgress(storage,state,now=Date.now()){
 if(!validEmail(state.profile?.email)||state.step<1)return;
 storage.setItem(SETUP_PROGRESS,JSON.stringify({savedAt:now,profile:{name:String(state.profile.name||'').slice(0,100),email:state.profile.email.toLowerCase()},clinicName:String(state.clinic?.clinicName||'').slice(0,100),defaultRate:validRate(state.clinic?.defaultRate)?Number(state.clinic.defaultRate):350,environment:state.morning?.environment==='sandbox'?'sandbox':'production',apiSettingsOpened:state.apiSettingsOpened===true}));
}
export function readSetupProgress(storage,now=Date.now()){
 try{const saved=JSON.parse(storage.getItem(SETUP_PROGRESS)||'null');if(!saved||!validEmail(saved.profile?.email)||typeof saved.profile.name!=='string'||!Number.isFinite(saved.savedAt)||now-saved.savedAt>12*60*60*1000||saved.savedAt>now)return null;return {profile:{name:saved.profile.name.slice(0,100),email:saved.profile.email.toLowerCase()},clinicName:String(saved.clinicName||'').slice(0,100),defaultRate:validRate(saved.defaultRate)?Number(saved.defaultRate):350,environment:saved.environment==='sandbox'?'sandbox':'production',apiSettingsOpened:saved.apiSettingsOpened===true};}catch{return null;}
}
export function clearSetupProgress(storage){storage.removeItem(SETUP_PROGRESS);}
