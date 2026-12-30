// Shared by the review screen and the clinic's authenticated Apps Script.
// Only explicit booleans count as Morning status. Missing records are never deltas.
export function morningPlan_(patients,clients,defaultRate,flexible=false){
  const text=v=>String(v??'').trim();
  const phone=v=>{
    let s=text(v).replace(/[^\d+]/g,'').replace(/^(?:\+972|00972|972)/,'0');
    return /^5\d{8}$/.test(s)?'0'+s:s;
  };
  const validEmail=v=>/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)&&!/^[-+=@]/.test(v);
  const cleanName=v=>text(v).replace(/\s+/g,' ').toLowerCase();
  const byId=new Map(),names=new Map(),counts=new Map(),ids=new Set(),localIds=new Set(),result=[];
  function add(map,k,v){if(k)map.set(k,[...(map.get(k)||[]),v]);}
  for(const p of patients){
    add(byId,text(p.morningId),p);add(names,cleanName(p.name),p);localIds.add(p.id);
  }
  for(const c of clients){
    if(!/^[\w-]+$/.test(c.id||'')||ids.has(c.id))throw Error('מזהה לקוח חסר או כפול ב־Morning. יש לטעון מחדש.');
    ids.add(c.id);
    if(c.active===true)add(counts,cleanName(c.name),c.id);
  }
  for(const c of clients){
    const id=c.id,name=text(c.name),key=cleanName(name),matches=byId.get(id)||[],p=matches[0];
    const issue=warning=>result.push({id,name:name||id,warning});
    if(c.active!==true&&c.active!==false){issue('אין סטטוס מפורש ב־Morning');continue;}
    if(!p&&!c.active)continue;
    if(matches.length>1){issue('מזהה Morning מקושר לכמה מטופלים');continue;}
    const mobile=phone(c.mobile||c.phone);
    const validPhone=/^0[2-9]\d{7,8}$/.test(mobile);
    const emails=(Array.isArray(c.emails)?c.emails:[]).map(text).filter(validEmail);
    const email=emails[0]||'';
    const change=(kind,before,after)=>result.push({id,name:p?.name||name,patientId:p?.id||'',kind,before,after});
    if(!p){
      if(!name||name.length>100||/^[-+=@]/.test(name)){issue('יש לבדוק את שם הלקוח ב־Morning');continue;}
      if(names.has(key)||counts.get(key)?.length>1||localIds.has('PAT-MORNING-'+id)){issue('שם או מזהה כפול. נדרשת בדיקה ידנית');continue;}
      if(patients.some(x=>!x.morningId&&((validPhone&&phone(x.phone)===mobile)||(email&&text(x.email).toLowerCase()===email.toLowerCase())))){
        issue('פרטי הקשר קיימים אצל מטופל ללא מזהה Morning. יש לבדוק את השיוך');continue;
      }
      if(flexible?!validPhone&&!email:!validPhone||!email){issue('יש להשלים ב־Morning '+[!validPhone?'טלפון':'',!email?'מייל':''].filter(Boolean).join(' ו'));continue;}
      change('add',null,{name,phone:mobile,email,rate:Number(defaultRate),status:'פעיל'});continue;
    }
    if(!['פעיל','לא פעיל'].includes(p.status)){issue('סטטוס המטופל בקליניקה אינו מוכר');continue;}
    const target=c.active?'פעיל':'לא פעיל';
    if(p.status!==target)change('status',p.status,target);
    if(!c.active)continue;
    if(validPhone&&phone(p.phone)!==mobile)change('phone',text(p.phone),mobile);
    if(email&&!emails.some(e=>e.toLowerCase()===text(p.email).toLowerCase()))change('email',text(p.email),email);
    if(flexible?!validPhone&&!email:!validPhone||!email)issue('פרטי הקשר ב־Morning חלקיים. פרטים קיימים לא יימחקו');
  }
  return result;
}

function morningApply_(req,props,expectedEnvironment){
  if(!['sandbox','production'].includes(expectedEnvironment)||props.getProperty('MORNING_ENV')!==expectedEnvironment||props.getProperty('PILOT_INITIALIZED')!=='true'||
    props.getProperty('SPREADSHEET_ID')!==PILOT_BOOTSTRAP.spreadsheetId||spreadsheet_().getId()!==PILOT_BOOTSTRAP.spreadsheetId)
    fail_('החיבור אינו תואם לקליניקה הפעילה.');
  if(req.action==='morningSyncVersion')return {success:true,morningSync:1,environment:expectedEnvironment};
  const requested=req.changes;
  if(!Array.isArray(requested)||!requested.length||requested.length>20)fail_('יש לאשר עד 20 שינויים בכל פעולה.');
  const ids=[...new Set(requested.map(c=>c.id))];
  if(!ids.every(id=>typeof id==='string'&&/^[\w-]+$/.test(id)))fail_('מזהה Morning אינו תקין.');
  const token=morningToken_(expectedEnvironment);
  const clients=ids.map(id=>{
    const c=morningRead_(expectedEnvironment,token,'/clients/'+encodeURIComponent(id));
    if(!c||c.id!==id)fail_('הלקוח השתנה. יש לבדוק שוב.');
    return c;
  });
  const patients=patients_(),rate=amount_(props.getProperty('DEFAULT_RATE')||350);
  const plan=morningPlan_(patients,clients,rate);
  const seen=new Set();
  const approved=requested.map(c=>{
    const key=c.id+':'+c.kind;
    const item=plan.find(p=>p.kind&&p.id===c.id&&p.kind===c.kind);
    if(!item||seen.has(key)||item.name!==c.name||item.patientId!==c.patientId||
      JSON.stringify(item.before)!==JSON.stringify(c.before)||JSON.stringify(item.after)!==JSON.stringify(c.after))
      fail_('הנתונים השתנו מאז הבדיקה. יש לבדוק מחדש לפני שמירה.','CONFLICT');
    seen.add(key);return item;
  });
  const table=table_('patient');
  if(table.cols.morningId<0||table.cols.email<0)fail_('חסרות עמודות מזהה Morning או מייל בגיליון המטופלים.');
  for(const c of approved){
    if(c.kind==='add'){
      append_(table,{id:'PAT-MORNING-'+c.id,morningId:c.id,name:literal_(c.after.name),phone:literal_(c.after.phone),email:literal_(c.after.email),rate,status:'פעיל'});
    }else{
      const row=table.rows.find(r=>text_(val_(table,r,'id'))===c.patientId&&text_(val_(table,r,'morningId'))===c.id);
      if(!row)fail_('שיוך המטופל השתנה. יש לרענן את הנתונים.');
      writeRow_(table,row.row,{[c.kind]:literal_(c.after)});
    }
  }
  return {success:true,applied:approved.length};
}

const entry="if(req.action==='getMorningClientsPage')result=pilotClientsPage_(req);";
const actions="'getMorningClientsPage','importMorningClients'";
const inject="'morningSyncVersion','applyMorningSync',"+actions;
export const sandboxBootstrap=source=>syncBootstrap(source,'sandbox');
export const productionBootstrap=source=>syncBootstrap(source,'production');

function syncBootstrap(source,environment){
  const route="if(req.action==='morningSyncVersion'||req.action==='applyMorningSync')result=morningApply_(req,props,'"+environment+"');";
  const guard="if(environment_()!=='"+environment+"'||remote.active!==true)fail_('הלקוח אינו פעיל בחשבון Morning שנבחר. יש לרענן את הרשימה.');";
  const marker='// TheraPay '+environment+' Morning sync 2';
  const code=source.replace(/\r\n/g,'\n').trimEnd();
  const originalPlan=morningPlan_.toString().replace(',flexible=false','').replaceAll('flexible?!validPhone&&!email:','');
  const suffix=marker+'\n'+originalPlan+'\n'+morningApply_.toString();
  if(code.endsWith(suffix)&&code.includes(route)&&code.includes(inject)&&code.includes(guard))return code;
  const before=code.split(entry)[0];
  const contact='var phone=pilotPhone_(selected.phone)';
  if(code.includes(marker)||code.includes('function morningPlan_(')||code.includes('function morningSandboxSync_(')||code.includes('function morningApply_(')||
     ![entry,actions,contact].every(x=>code.split(x).length===2)||!before.includes('req.accessToken!==secret')||!before.includes('lock.tryLock('))
    throw Error('גרסת הקליניקה אינה מתאימה לעדכון אוטומטי. לא בוצע שינוי.');
  const patched=code.replace(actions,inject).replace(entry,route+'\n      '+entry).replace(contact,guard+'\n    '+contact)+'\n'+suffix;
  // A resumed setup may retry a batch already saved. Retain any custom rate.
  return patched.replace("if(matches.length){id=text_(val_(current,matches[0],'id'));writeRow_", "if(matches.length){id=text_(val_(current,matches[0],'id'));delete values.rate;writeRow_");
}
