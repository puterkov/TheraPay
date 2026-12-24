import {dayEditor,mountHours} from './hours.js?v=live1';
import {settingsCard, mountSettings} from './settings.js?v=live1';
import {defaults,labelDate,reasons} from './shared.js?v=live1';

const titles=[...reasons,'אישור אחרי עדכון היומן'];
const intro=[
  'בהמשך לבקשתך לשינוי הפגישה, הנה כמה מועדים חלופיים.',
  'לצערי אצטרך לשנות את מועד הפגישה שלנו. מתנצלת על אי הנוחות ומציעה כמה מועדים חלופיים.',
  'הנה כמה מועדים אפשריים לפגישה נוספת.'
];
export const initial={...defaults,hours:24,signature:'',templates:[
  ...intro.map(text=>'שלום {שם} 🌷\n'+text+'\nלבחירת מועד בקישור האישי (תוקף הקישור הוא {תוקף})\n{קישור}\nאשלח אישור סופי בהודעה חוזרת.\n{חתימה}'),
  'שלום {שם}, הפגישה נקבעה ל{תאריך} בשעה {שעה}. נתראה!\n{חתימה}'
]};

// This pure validator is also installed in the sandbox's Apps Script.
export function validatePreferences(value){
  if(!value||typeof value!=='object'||Object.keys(value).sort().join(',')!=='days,duration,gap,hours,signature,templates')throw Error('מבנה הגדרות התיאום שגוי.');
  const {duration,gap,hours,days,templates,signature}=value;
  const within=(n,min,max)=>Number.isInteger(n)&&n>=min&&n<=max;
  if(!within(duration,10,180)||!within(gap,0,180)||!within(hours,1,72))throw Error('בדקו את משך הפגישה, ההפסקה ותוקף הקישור.');
  if(!Array.isArray(days)||days.length!==7||!days.some(Boolean))throw Error('יש לבחור לפחות יום פעילות אחד.');
  const mins=t=>Number(t.slice(0,2))*60+Number(t.slice(3));
  const valid=t=>typeof t==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(t);
  const names=['ראשון','שני','שלישי','רביעי','חמישי','שישי','שבת'];
  for(const [index,day] of days.entries()){
    if(day===null)continue;
    const bad=text=>{const err=Error('יום '+names[index]+' · '+text);err.day=index;throw err;};
    const single=Array.isArray(day);
    if(!single&&(!day||Object.keys(day).sort().join(',')!=='ranges,starts'))bad('מבנה שעות שגוי.');
    const {ranges,starts}=single?{ranges:[day],starts:[]}:day;
    if(!Array.isArray(ranges)||!Array.isArray(starts)||!(ranges.length+starts.length))bad('הוסיפו טווח או שעה מדויקת, או בטלו את סימון היום.');
    for(const range of ranges){
      if(!Array.isArray(range)||range.length!==2||!range.every(valid))bad('יש להשלים את שעות ההתחלה והסיום.');
      if(mins(range[1])-mins(range[0])<duration)bad('כל טווח צריך להספיק לפגישה אחת לפחות.');
    }
    const sorted=ranges.slice().sort((a,b)=>mins(a[0])-mins(b[0]));
    if(sorted.some(([start],i)=>i>0&&start<sorted[i-1][1]))bad('טווחי השעות חופפים. יש לתקן את שעות ההתחלה והסיום.');
    if(!starts.every(valid))bad('יש להשלים את שעות ההתחלה המדויקות.');
    if(new Set(starts).size!==starts.length)bad('אותה שעה הוזנה פעמיים.');
  }
  if(typeof signature!=='string'||signature.length>100)throw Error('החתימה מוגבלת ל־100 תווים.');
  if(!Array.isArray(templates)||templates.length!==4)throw Error('נדרשים ארבעה נוסחי הודעה.');
  for(let i=0;i<4;i++){
    const text=templates[i];
    if(typeof text!=='string'||!text.trim()||text.length>1000)throw Error('יש להזין נוסח באורך עד 1,000 תווים לכל הודעה.');
    if(i<3&&!text.includes('{קישור}'))throw Error('יש לכלול {קישור} בכל הצעת מועדים.');
    if(i===3&&(!text.includes('{תאריך}')||!text.includes('{שעה}')))throw Error('יש לכלול {תאריך} ו־{שעה} בהודעת האישור.');
    const vars=i<3?['שם','חתימה','קישור','תוקף']:['שם','חתימה','תאריך','שעה'];
    if(/[{}]/.test(text.replace(/\{([^{}]+)\}/g,(s,k)=>vars.includes(k)?'':s)))throw Error('בדקו את השדות בסוגריים המסולסלים בהודעה '+(i+1)+'.');
  }
  return value;
}
export function readPreferences(local,remote){
  if(remote?.value){
    try{return validatePreferences(remote.value);}catch{remote.error=true;}
  }
  try{return validatePreferences({...initial,...JSON.parse(local)});}catch{return initial;}
}
export const lifetime=n=>n===1?'שעה אחת':n===2?'שעתיים':n+' שעות';
export function messageText(prefs,{index,name,link,slot,signature,live=false,hours=prefs.hours}){
  const vars={שם:name,קישור:link,חתימה:prefs.signature||signature,תוקף:lifetime(hours),תאריך:slot?labelDate(slot):'',שעה:slot?.slice(11)};
  const banner=index===3?'בדיקת TheraPay · אישור לדוגמה בלבד':'בדיקת TheraPay · ללא קביעת פגישה אמיתית';
  return (live?'':banner+'\n')+prefs.templates[index].replace(/\{([^{}]+)\}/g,(_,k)=>Object.hasOwn(vars,k)?vars[k]||'':'').trim();
}

export function mountPreferences({$,esc,live=false,prefs,remote,endpoint,request,storageKey,active,signal,signature,onSave,back,clinic,configured,money,setRemember}){
  const root=$('visit-preferences');
  const number=(name,title,min,max)=>'<label>'+title+'<input type="number" inputmode="numeric" min="'+min+'" max="'+max+'" name="'+name+'" value="'+prefs[name]+'"></label>';
  root.innerHTML='<form id="visit-config" novalidate>'+
    settingsCard('schedule','ימי פעילות ושעות פגישה','','calendar')+
    '<p class="visit-muted">שעות לפי שעון ישראל. לפני השליחה בוחרים אילו מועדים פנויים ביומן הפיזי.</p>'+

    '<div class="visit-fields">'+number('duration','משך פגישה בדקות',10,180)+number('gap','הפסקה בדקות',0,180)+number('hours','תוקף הקישור בשעות',1,72)+'</div>'+
    '<p class="visit-muted">אפשר לבחור בין שעה ל־72 שעות. השינוי יחול על קישורים חדשים בלבד.</p>'+
    '<p class="hours-guide">לחצו על יום כדי לערוך אותו. בכל טווח נוצרים מועדים לפי משך הפגישה וההפסקה. אפשר גם לקבוע שעות התחלה מדויקות, עם טווח או בלעדיו.</p>'+
    '<div class="visit-days">'+dayEditor(prefs.days)+'</div></details>'+
    settingsCard('templates','תבניות הודעות WhatsApp','שינוי מועד, פגישה נוספת ואישור סופי','message')+
    '<label class="field">חתימה להודעות תיאום<input name="signature" maxlength="100" value="'+esc(prefs.signature)+'" placeholder="'+esc(signature||'שם המטפלת')+'"></label>'+
    titles.map((title,i)=>'<details><summary>'+title+'</summary>'+
      '<textarea aria-label="'+title+'" name="text'+i+'" maxlength="1000">'+esc(prefs.templates[i])+'</textarea>'+
      '<div class="visit-actions">'+['שם',...(i===3?['תאריך','שעה']:['קישור','תוקף']),'חתימה'].map(k=>'<button type="button" class="secondary" data-insert="'+i+'" data-token="{'+k+'}">＋ '+k+'</button>').join('')+'</div>'+
      '<button class="quiet" type="button" data-reset="'+i+'">שחזור נוסח ברירת המחדל</button>'+
      '<p class="visit-muted">תצוגה מקדימה עם פרטים לדוגמה</p><output id="visit-preview-'+i+'"></output></details>').join('')+
    '</details><div id="visit-save"><p class="visit-muted" id="visit-storage"></p><div class="visit-actions"><button type="submit">שמירת הגדרות התיאום</button><button type="button" class="secondary" id="visit-back">לתיאום פגישה</button></div>'+
    '<p id="visit-pref-status" role="status" aria-live="polite"></p></div>'+
    '<details id="visit-connect"><summary>סנכרון עם גיליון הקליניקה</summary>'+
    '<p class="visit-muted">הפעלה חד־פעמית בחשבון Google שבו הוקמה הקליניקה. האישור יעדכן את הסקריפט הפרטי של קליניקת הבדיקה ויוסיף לשונית הגדרות בגיליון בשמירה הראשונה. ההגדרות ייטענו במכשירים אחרים בכניסה או ברענון.</p>'+
    '<button type="button" id="visit-enable" class="secondary" disabled>הפעלה ושמירה דרך Google</button></details>'+
    '</form>';
  if(live){
    $('visit-connect').replaceChildren();
    $('visit-connect').hidden=true;
  }
  let directory;
  if(clinic){
    directory=mountSettings({$,esc,live,clinic,configured,money,endpoint,signal,active,setRemember,signatureChanged:value=>{
      signature=value||clinic.clinicName||'';
      f.signature.placeholder=signature||'שם המטפלת';
      preview();
    }});
  }
  root.hidden=false;
  const form=$('visit-config'),f=form.elements,enable=$('visit-enable'),status=$('visit-pref-status');
  const hoursEditor=mountHours(form,signal,changed);
  let working=false,dirty=false,activate;
  const report=(text,error=false)=>{
    status.textContent=text;status.classList.toggle('error',error);
    directory?.status(text,error,dirty);
  };
  function storage(){
    const upgrade=!live&&remote&&!remote.error&&remote.schema!==2;
    $('visit-connect').hidden=live||!!remote&&!upgrade;
    if(upgrade){
      $('visit-connect').querySelector('summary').textContent='עדכון הסנכרון למספר טווחים ביום';
      enable.textContent='עדכון ושמירה דרך Google';
    }
    directory?.update(prefs,remote);
    $('visit-storage').textContent=remote?.error?'טעינת הגדרות התיאום נכשלה. יש לרענן לפני שמירה.':remote?'שמירה בגיליון הפרטי של הקליניקה':'השמירה במכשיר הזה בלבד. אפשר להפעיל סנכרון ב״חיבור לגיליון״.';
  }
  function collect(){
    return {duration:f.duration.valueAsNumber,gap:f.gap.valueAsNumber,hours:f.hours.valueAsNumber,
      days:hoursEditor.collect(),
      signature:f.signature.value.trim(),templates:titles.map((_,i)=>f['text'+i].value.trim())};
  }
  function preview(){
    hoursEditor.update();
    const sample=collect();
    titles.forEach((_,index)=>$('visit-preview-'+index).textContent=messageText(sample,{live,index,name:'נועה',signature:signature||'',link:'https://example.org/visit',slot:'2030-06-04T16:30',hours:sample.hours||24}));
  }
  function changed(){dirty=true;report('יש שינויים שטרם נשמרו.');preview();}
  form.addEventListener('input',changed,{signal});
  form.addEventListener('click',e=>{
    const {insert,reset,token}=e.target.dataset;
    if(insert!==undefined){
      const field=f['text'+insert];field.setRangeText(token,field.selectionStart,field.selectionEnd,'end');field.focus();changed();
    }
    if(reset!==undefined){f['text'+reset].value=initial.templates[reset];changed();}
  },{signal});
  const conflict='ההגדרות השתנו במכשיר אחר. רעננו את הנתונים לפני שמירה נוספת.';
  async function save(next){
    if(remote){
      if(remote.error)throw Error('לא ניתן לשמור לפני רענון הנתונים.');
      if(remote.schema!==2&&next.days.some(day=>day&&!Array.isArray(day)))
        throw Error('כדי לשמור כמה טווחים או שעות מדויקות יש לעדכן את הסנכרון ב״חיבור לגיליון״.');
      const data=await request('saveVisitPreferences',{value:next,revision:remote.revision});
      if(!active())return;
      if(data.visitPrefs?.revision!==remote.revision+1)throw Error(conflict);
      remote=data.visitPrefs;
    }
    try{if(storageKey)localStorage.setItem(storageKey,JSON.stringify(next));}catch{if(!remote)throw Error('השמירה במכשיר נכשלה. בדקו שיש מקום פנוי.');}
    prefs=next;dirty=false;onSave(next);storage();report(remote?'הגדרות התיאום נשמרו בגיליון ✓':'הגדרות התיאום נשמרו במכשיר ✓');
  }
  async function run(fn){
    if(working||!active())return;
    working=true;form.inert=true;directory?.setBusy(true);report('שומר…');
    try{await fn();}catch(err){
      if(active()){
        report(err.message,true);
        if(Number.isInteger(err.day))hoursEditor.show(err.day,err.message);
      }
    }
    finally{working=false;form.inert=false;if(active())directory?.setBusy(false);}
  }
  form.addEventListener('submit',e=>{e.preventDefault();run(()=>save(validatePreferences(collect())));},{signal});
  $('visit-back').addEventListener('click',()=>{if(dirty)report('שמרו את השינויים לפני המעבר לתיאום.',true);else back();},{signal});
  if(live){storage();preview();return;}
  $('visit-connect').addEventListener('toggle',async e=>{
    if(!e.target.open||remote?.schema===2||remote?.error||activate)return;
    try{
      const module=await import('./sync.js?v=live1');
      await module.loadGoogle();
      if(active()){activate=module.activateSync;enable.disabled=false;}
    }catch{if(active())report('לא ניתן לטעון את Google. סגרו ופתחו שוב את אזור הסנכרון.',true);}
  },{signal});
  enable.addEventListener('click',()=>run(async()=>{
    const next=validatePreferences(collect());
    report('ממתין לאישור חשבון הבעלים…');
    await activate(endpoint,active,report);
    if(!active())return;
    const expected=remote?.revision??0;
    report('בודק את החיבור לגיליון…');
    let verified;
    for(let i=0;i<5&&active();i++){
      if(i)await new Promise(resolve=>setTimeout(resolve,2500));
      if(!active())return;
      try{verified=(await request('getVisitPreferences')).visitPrefs;if(verified?.schema===2)break;}catch(err){if(i===4)throw err;}
    }
    if(!active())return;
    if(verified?.schema!==2)throw Error('הסנכרון טרם התעדכן. נסו שוב בעוד רגע.');
    remote=verified;
    if(remote.revision!==expected){remote={error:true};storage();throw Error(conflict);}
    storage();await save(next);
  }),{signal});
  storage();preview();
}
