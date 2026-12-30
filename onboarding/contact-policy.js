import {sandboxBootstrap,productionBootstrap,morningPlan_} from './morning-sync.js?v=contact1';
import {mobileOnly,normalizePhone} from './model.js?v=phones1';

// Only change recognized clinic code. Preserve the owner configuration and other modules.
function patch(source,from,to){
  if(source.split(from).length!==2)throw Error('גרסת הקליניקה אינה מזוהה. לא בוצע עדכון.');
  return source.replace(from,()=>to);
}
function contactCheck_(phone,email){
  if(environment_()!=='sandbox')fail_('העדכון זמין בסביבת הבדיקה בלבד.');
  if(!phone&&!email)fail_('יש להזין נייד או מייל.');
  if(phone&&!mobileOnly(phone))fail_('מספר הנייד אינו תקין.');
  if(email&&(!pilotEmail_(email)||/^[-+=@]/.test(email)))fail_('כתובת המייל אינה תקינה.');
}

export function sandboxPlan_(patients,clients,rate){
  const normalized=clients.map(c=>({...c,mobile:mobileOnly(c.mobile)||mobileOnly(c.phone),phone:''}));
  return morningPlan_(patients,normalized,rate,true);
}

// Match the exact helper pair installed by the previous release.
const previousPhones="function normalizePhone(s){let n=String(s||'').replace(/[^\\d+]/g,'');if(n.startsWith('+972'))n='0'+n.slice(4);if(n.startsWith('00972'))n='0'+n.slice(5);if(/^972\\d+$/.test(n))n='0'+n.slice(3);if(/^5\\d{8}$/.test(n))n='0'+n;return n;}\nfunction mobileOnly(value){\n const s=String(value??'').trim();\n if(!/^\\+?[\\d\\s()-]+$/.test(s))return '';\n const phone=normalizePhone(s);\n return /^05\\d{8}$/.test(phone)?phone:'';\n}";
function morningPhones_(req,expectedEnvironment){
  const ids=req.ids;
  if(!Array.isArray(ids)||!ids.length||ids.length>5||new Set(ids).size!==ids.length||
     !ids.every(id=>typeof id==='string'&&/^[\w-]{1,128}$/.test(id)))fail_('בחירת הלקוחות אינה תקינה.');
  const token=morningToken_(expectedEnvironment);
  const phones=ids.map(id=>{
    const card=morningRead_(expectedEnvironment,token,'/clients/'+encodeURIComponent(id));
    if(!card||card.id!==id||card.active!==true)fail_('פרטי הלקוח השתנו. יש לרענן את הרשימה.','CONFLICT');
    return {id,mobile:mobileOnly(card.mobile)||mobileOnly(card.phone)};
  });
  return {success:true,environment:expectedEnvironment,phones};
}
function enableLookup(code,environment){
  const before=code.split("if(req.action==='morningSyncVersion'||")[0];
  if(!before.includes('lock.tryLock(')||!before.includes('req.accessToken!==secret')||
    !code.includes("result=morningApply_(req,props,'"+environment+"');")||
    !code.includes("props.getProperty('MORNING_ENV')!==expectedEnvironment"))throw Error('לא ניתן לאמת את חיבור הקליניקה.');
  code=patch(code,"'morningSyncVersion','applyMorningSync',","'morningSyncVersion','getMorningPhones','applyMorningSync',");
  code=patch(code,"if(req.action==='morningSyncVersion'||","if(req.action==='getMorningPhones'||req.action==='morningSyncVersion'||");
  code=patch(code,"  const requested=req.changes;","  if(req.action==='getMorningPhones')return morningPhones_(req,expectedEnvironment);\n  const requested=req.changes;");
  code=patch(code,"morningSync:1,contactPolicy:1,","morningSync:1,contactPolicy:1,phoneLookup:1,");
  code=patch(code,"environment:env,contactPolicy:1};","environment:env,contactPolicy:1,phoneLookup:1};");
  return code+'\n'+morningPhones_.toString();
}
function checkEnvironment(environment){
  if(!['sandbox','production'].includes(environment))throw Error('סביבת הקליניקה אינה מוכרת.');
}
export function contactBootstrap(source,environment='sandbox'){
  checkEnvironment(environment);
  const marker='// TheraPay '+environment+' contacts 1';
  const base=environment==='production'?productionBootstrap:sandboxBootstrap;
  let code=source.replace(/\r\n/g,'\n').trimEnd();
  const guard=environment==='sandbox'?contactCheck_.toString():
    patch(contactCheck_.toString(),"environment_()!=='sandbox'","environment_()!=='production'")
      .replace('העדכון זמין בסביבת הבדיקה בלבד.','החיבור אינו תואם לקליניקה הפעילה.');
  const helpers=[normalizePhone,mobileOnly,guard,sandboxPlan_].join('\n');
  const oldSuffix=[marker,previousPhones,guard,sandboxPlan_].join('\n');
  if(code.endsWith(oldSuffix)&&code.includes('contactPolicy:1')){
    return enableLookup(patch(code,oldSuffix,marker+'\n'+helpers),environment);
  }
  if(code.endsWith([marker,helpers,morningPhones_].join('\n'))&&code.includes('phoneLookup:1'))return code;
  if(environment==='sandbox'&&code.includes('// TheraPay sandbox Morning sync 1\n')){
    const oldRoute="morningSandboxSync_(req,props);";
    const oldGuard="if(environment_()==='sandbox'&&remote.active!==true)fail_('הלקוח כבר אינו פעיל ב־Morning. יש לרענן את הרשימה.');";
    const legacy=code.split('// TheraPay sandbox Morning sync 1\n')[1];
    const current=sandboxBootstrap(code.split('// TheraPay sandbox Morning sync 1\n')[0]
      .replace("if(req.action==='morningSyncVersion'||req.action==='applyMorningSync')result="+oldRoute+'\n      ','')
      .replace("'morningSyncVersion','applyMorningSync',",'').replace(oldGuard+'\n    ',''));
    const canonical=current.split('// TheraPay sandbox Morning sync 2\n')[1]
      .replace('morningApply_(req,props,expectedEnvironment)','morningSandboxSync_(req,props)')
      .replace("!['sandbox','production'].includes(expectedEnvironment)||",'')
      .replace('החיבור אינו תואם לקליניקה הפעילה.','הסנכרון זמין בקליניקת בדיקה בלבד.')
      .replace(',environment:expectedEnvironment','').replaceAll('expectedEnvironment',"'sandbox'");
    if(legacy!==canonical)throw Error('נמצאו שינויים בקוד הסנכרון. העדכון נעצר.');
    code=current;
  }
  code=patch(base(code),morningPlan_.toString().replace(',flexible=false','').replaceAll('flexible?!validPhone&&!email:',''),morningPlan_.toString());
  code=patch(code,"if(!/^0[2-9]\\d{7,8}$/.test(pilotPhone_(c.phone))||!pilotEmail_(c.email))fail_('נדרשים מייל וטלפון תקינים לכל מטופל שנבחר.');",
    'contactCheck_(text_(c.phone),text_(c.email));');
  code=patch(code,"return {success:true,environment:env};","return {success:true,environment:env,contactPolicy:1};");
  code=patch(code,'changePhone=phone!==pilotPhone_(remote.mobile||remote.phone),changeEmail=!emails.some',
    'changePhone=!!phone&&phone!==(mobileOnly(remote.mobile)||mobileOnly(remote.phone)),changeEmail=!!email&&!emails.some');
  if(environment==='production'){
    // An edit to another client must never authorize a stale contact overwrite.
    code=patch(code,"if((changePhone||changeEmail)&&req.allowContactUpdates!==true)",
      "if((changePhone||changeEmail)&&(req.allowContactUpdates!==true||(changePhone&&selected.approveMobile!==true)||(changeEmail&&selected.approveEmail!==true)))");
  }
  code=patch(code,"body[remote.mobile?'mobile':'phone']=phone","body.mobile=phone");
  code=patch(code,'delete values.rate;writeRow_','delete values.rate;if(!phone)delete values.phone;if(!email)delete values.email;writeRow_');
  code=patch(code,'morningSync:1,environment:expectedEnvironment','morningSync:1,contactPolicy:1,environment:expectedEnvironment');
  code=patch(code,'const plan=morningPlan_(patients,clients,rate);','const plan=sandboxPlan_(patients,clients,rate);');
  return enableLookup(code+'\n'+marker+'\n'+helpers,environment);
}

export function contactCore(source,environment='sandbox'){
  checkEnvironment(environment);
  let code=source.replace(/\r\n/g,'\n');
  const flag="contactPolicy:environment_()==='"+environment+"'?1:0";
  const updated=flag+',phoneLookup:1';
  if(code.includes(flag)&&code.includes('contactCheck_(phone,email)'))return code.includes(updated)?code:patch(code,flag,updated);
  code=patch(code,'supportsEmailDelivery:true,patients:p','supportsEmailDelivery:true,'+updated+',patients:p');
  const check="if(!/^\\+?[\\d\\s()-]{8,20}$/.test(phone))fail_('טלפון לא תקין.');";
  if(code.split(check).length!==3)throw Error('גרסת כרטיס המטופל אינה מזוהה.');
  code=code.replaceAll(check,"var email=text_(req.email);contactCheck_(phone,email);phone=mobileOnly(phone);if(table_('patient').cols.email<0)fail_('חסרה עמודת מייל.');");
  code=patch(code,"['addPatient',name,phone,rate]","['addPatient',name,phone,email,rate]");
  code=patch(code,"['updatePatient',req.id,name,phone,rate,status,req.expected]","['updatePatient',req.id,name,phone,email,rate,status,req.expected]");
  code=patch(code,'var current={name:p.name,phone:p.phone,rate:p.rate,status:p.status};var target={name:name,phone:phone,rate:rate,status:status};',
    'var current={name:p.name,phone:p.phone,email:p.email,rate:p.rate,status:p.status};var target={name:name,phone:phone,email:email,rate:rate,status:status};');
  return code.replaceAll('phone:literal_(phone),rate:rate','phone:literal_(phone),email:literal_(email),rate:rate');
}
