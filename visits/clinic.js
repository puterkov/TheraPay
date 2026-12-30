import {phoneForWhatsApp,money} from '../domain.js?v=onboarding-pilot';
import {readPreferences, messageText, mountPreferences, lifetime} from './preferences.js?v=live1';
import { labelDate, labelSlot, reasons, israelNow, weekSlots, plusDays, clashes, scheduleCall} from './shared.js?v=live1';

// The private patient association stays in this browser. The trial service
// only receives the sandbox placeholder, availability and random capabilities.
export function trialPayload(reason,slots,duration){
  return {patient:'PAT-DEMO-1',reason,slots:[...slots].sort(),duration};
}
export function visitNumber(value){
  const raw=String(value??'').trim();
  if(!/^\+?[\d ()-]+$/.test(raw))return '';
  let digits=raw.replace(/\D/g,'');
  if(digits.startsWith('00972'))digits=digits.slice(2);
  if(/^5\d{8}$/.test(digits))digits='0'+digits;
  if(/^97205\d{8}$/.test(digits))digits='972'+digits.slice(4);
  try{
    const number=phoneForWhatsApp(digits);
    if(number.startsWith('9725')&&number.length!==12)return '';
    return number;
  }catch{return '';}
}
export async function initVisits({$,esc,state,view,today,active,live=false,tag,signal,endpoint,request,openSettings,setRemember}){
  if(live&&(state.environment!=='production'||state.clinicSettings?.liveVisits!==1||!request||!active()))throw Error('תיאום הפגישות אינו פעיל בקליניקה.');
  const root=$('visits'),prefix=live?'THERAPAY_LIVE_'+tag+'_':'THERAPAY_VISIT_SB1_';
  const listen=(node,event,fn)=>node.addEventListener(event,(...args)=>{if(active())return fn(...args);},{signal});
  const random=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),v=>v.toString(16).padStart(2,'0')).join('');
  const owner=live?'':localStorage.getItem(prefix+'owner')||random();
  if(!live)localStorage.setItem(prefix+'owner',owner);
  const key=k=>prefix+owner+'_'+k;
  let prefs=readPreferences(live?null:localStorage.getItem(key('prefs')),state.clinicSettings?.visitPrefs);
  const people=state.patients.filter(p=>p.status!=='לא פעיל').map(p=>({id:p.id,name:p.name,number:live?visitNumber(p.phone):visitNumber(p.phone).startsWith('9725')?visitNumber(p.phone):''}));
  if(!live&&!people.length)people.push({id:'sample',name:'מטופל לדוגמה'});
  const aliases=live?[]:await Promise.all(people.map(p=>tokenId(owner+'|'+p.id)));
  if(!active())return;
  const person=id=>people.find(p=>p.id===id);
  function localPatient(o){
    return people[aliases.indexOf(localStorage.getItem(key('ref_'+o.id)))];
  }
  const attach=rows=>live?rows:rows.map(o=>({...o,patient:localPatient(o)?.id}));
  let patientId=live?'':people[0]?.id||'',reason=0,start=today(),selected=new Set(),offers=[],busy=false,loading=false,epoch=0;
  let page='picker',currentId='',draft='',lastRequest=null;
  const labels={archived:'הועבר לארכיון',waiting:'ממתינה לתשובה',selected:'ממתין לעדכון ביומן',logged:'עודכן ביומן',confirmed:'סומן כנשלח',declined:'אין מועד מתאים',expired:'פג תוקף',cancelled:'בוטל'};
  const button=(cmd,text,style='secondary',props='')=>'<button type="button" data-visit="'+cmd+'" class="'+style+'" '+props+'>'+text+'</button>';
  const dateTime=t=>new Intl.DateTimeFormat('he-IL',{timeZone:'Asia/Jerusalem',day:'numeric',month:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(t);
  const short=d=>d.slice(5,10).split('-').reverse().join('/');
  const wlink=(number,t)=>'https://wa.me/'+number+'?text='+encodeURIComponent(t);
  const url=t=>new URL(live?'./visits/appointment.html#d='+endpoint.split('/').at(-2)+'&t='+t:'./visits/choose.html#visit='+t,location.href).href;
  const action=(op,props={})=>live?request('clinicVisits',{op,...props}):scheduleCall({owner,op,...props});
  const linkToken=o=>live?o.token:localStorage.getItem(key(o.id));
  const unknown=live?'מטופל שאינו פעיל':'מטופל מהבדיקה';
  const note=(s,err=false)=>{
    const box=$('visit-status');box.textContent=s;box.hidden=!s;box.classList.toggle('error',err);
  };
  const body=$('visit-body');
  const archived=o=>['archived','logged','confirmed','expired','cancelled'].includes(o.status);
  const message=(o,link)=>messageText(prefs,{live,index:link?o.reason:3,link,name:person(o.patient)?.name||'',slot:o.answer,
    hours:Math.round((o.until-o.created)/3600000)||prefs.hours,signature:localStorage.getItem('THERAPAY_SIGNATURE')||state.clinicSettings?.clinicName||''});
  const confirmation=o=>message(o,'');
  function tools(){
    const n=offers.filter(o=>['declined','selected'].includes(o.status)).length;
    const buttons=button('new','תיאום פגישה','')+button('updates','עדכונים'+(n?' ('+n+')':''));
    $('visit-tools').innerHTML=buttons;
    $('visit-home').innerHTML=buttons;
    $('visit-home').hidden=false;
  }
  function setPage(next){
    page=next;note('');view('visits');draw();
  }
  function picker(){
    if(!people.length){
      body.innerHTML='<div class="panel"><h2>תיאום פגישה</h2><p>כדי להציע מועדים יש להוסיף מטופל פעיל לקליניקה.</p>'+button('prefs','שעות והודעות')+'</div>';
      return;
    }
    const now=israelNow(),end=plusDays(start,6);
    const rows=weekSlots(start,prefs,now,[...selected]).map(([d,slots])=>{
      const btns=slots.map(s=>{
        const mark=selected.has(s),taken=clashes(s,prefs.duration,offers);
        const disabled=!mark&&(taken||selected.size>=10||s<=now);
        const caption=(mark?'✓ ':'')+s.slice(11);
        return button('slot:'+s,caption,'secondary','aria-pressed="'+mark+'" aria-label="'+labelSlot(s)+(taken?' · תפוס':'')+'" '+(disabled?'disabled':''));
      }).join('');
      return '<div class="line"><strong>'+labelDate(d)+'</strong><div class="visit-times">'+btns+'</div></div>';
    }).join('');
    const outside=[...selected].filter(s=>s.slice(0,10)<start||s.slice(0,10)>end);
    const total=selected.size;
    body.innerHTML='<div class="panel"><div class="visit-wrap"><h2>תיאום פגישה</h2>'+button('prefs','שעות והודעות','quiet')+'</div>'+
      '<label class="field">מטופל קיים<select id="visit-person">'+(live?'<option value="">בחירת מטופל</option>':'')+people.map(p=>'<option value="'+esc(p.id)+'" '+(patientId===p.id?'selected':'')+'>'+esc(p.name)+(live&&p.number?' · '+p.number.slice(-4):'')+'</option>').join('')+'</select></label>'+
      '<div class="visit-actions">'+reasons.map((r,i)=>button('reason:'+i,r,'secondary','aria-pressed="'+(reason===i)+'"')).join('')+'</div>'+
      '<p class="visit-muted">סמנו מועדים פנויים לפי היומן הפיזי. שעות עם קו שמורות להצעה אחרת. כל השעות לפי שעון ישראל.</p>'+
      '<div class="visit-wrap"><strong dir="ltr">'+short(start)+' – '+short(end)+'</strong><div>'+
      button('prev','→ קודם','quiet',start<=today()?'disabled':'')+button('next','הבא ←','quiet',plusDays(start,7)>plusDays(today(),119)?'disabled':'')+'</div></div>'+
      (rows||'<p>אין שעות פעילות בטווח הזה. אפשר להוסיף מועד ידנית.</p>')+
      '<details><summary>＋ הוספת יום או שעה אחרים</summary><form class="visit-fields" id="visit-extra">'+
      '<label>תאריך<input name="date" type="date" min="'+today()+'" max="'+plusDays(today(),119)+'" required value="'+start+'"></label>'+
      '<label>שעה<input type="time" name="time" required></label><button type="submit">הוספה</button></form></details>'+
      (outside.length?'<div class="visit-muted">נבחרו בשבועות נוספים</div><div class="visit-actions">'+outside.map(s=>button('slot:'+s,short(s)+' · '+s.slice(11)+' ×')).join('')+'</div>':'')+
      '<div class="visit-wrap visit-bottom"><div><strong>'+(total===1?'נבחר מועד אחד':total?'נבחרו '+total+' מועדים':'בחרו עד 10 מועדים')+'</strong><div class="visit-muted">תוקף הקישור · '+lifetime(prefs.hours)+'</div></div>'+
      button('create',live?'הכנת הודעה ל־WhatsApp':'הכנת הצעת מועדים','',total?'':'disabled')+'</div></div>';
  }
  function compose(o){
    if(!o){setPage('updates');return;}
    const number=person(o.patient)?.number;
    const recipient=number
      ? '<p class="visit-muted">ההודעה תיפתח ב־WhatsApp למספר <bdi dir="ltr">+'+number+'</bdi>. השליחה ידנית.</p>'
      : !live?'<p class="visit-muted">אין נייד. אפשר להעתיק את ההודעה ולשלוח אותה ידנית במייל.</p>':'<p class="notice error" role="alert">אין מספר טלפון תקין למטופל הזה. יש לעדכן את המספר בכרטיס המטופל ולפתוח שוב את ההודעה.</p>';
    const final=o.status==='logged';
    const token=linkToken(o);
    if(!final&&(!token||o.status!=='waiting')){setPage('updates');return;}
    const link=final?'':url(token);
    if(!draft)draft=final?confirmation(o):message(o,link);
    const open=number
      ? '<a id="visit-wa" data-number="'+number+'" target="_blank" rel="noopener noreferrer" class="button" href="'+esc(wlink(number,draft))+'">פתיחה ב־WhatsApp ↗</a>'
      : !live?button('copy-text','העתקת הודעה'):'<button type="button" disabled>פתיחה ב־WhatsApp</button>';
    body.innerHTML='<div class="panel"><h2>'+(final?'אישור סופי':'הצעת מועדים')+' · '+esc(person(o.patient)?.name||unknown)+'</h2>'+
      recipient+(live&&!final?'<p class="visit-muted">כל מי שיקבל את הקישור יוכל לבחור מועד פעם אחת. בדקו את שם המטופל ואת המספר לפני השליחה.</p>':'')+
      '<label class="field">נוסח ההודעה<textarea id="visit-text" dir="rtl">'+esc(draft)+'</textarea></label>'+
      '<div class="visit-actions">'+open+
      (final?button('confirm:'+o.id,'שלחתי את האישור'):'<a href="'+esc(link)+'" target="_blank" rel="noopener noreferrer" class="button secondary">פתיחה כמטופל ↗</a>'+button('copy','העתקת הקישור'))+'</div>'+
      (final?'':'<label class="field">קישור אישי · עד '+dateTime(o.until)+'<input readonly dir="ltr" id="visit-url" value="'+esc(link)+'"></label>')+
      (final?button('archive','לארכיון ←','quiet'):button('updates','לעדכונים ←','quiet'))+'</div>';
  }
  function updates(){
    const inArchive=page==='archive';
    const rows=offers.filter(o=>archived(o)===inArchive).map(o=>{
      const status=o.status,closed=archived(o);
      const ops=[];
      if(status==='waiting'&&linkToken(o))ops.push(button('message:'+o.id,'הודעה וקישור',''));
      if(live&&status==='declined')ops.push(button('file:'+o.id,'העברה לארכיון','quiet'));
      if(status==='selected')ops.push(button('log:'+o.id,'עדכנתי ביומן',''));
      if(status==='logged')ops.push(button('message:'+o.id,'פתיחת האישור',''),button('confirm:'+o.id,'שלחתי את האישור','quiet'));
      if(status==='waiting'||status==='selected')ops.push(button('cancel:'+o.id,'ביטול ההצעה','quiet'));
      if((status==='declined'||closed)&&person(o.patient))ops.push(button('again:'+o.id,'הצעה חדשה','secondary'));
      const heading=o.answer&&o.answer!=='none'?labelSlot(o.answer):status==='declined'?'אף מועד לא מתאים':o.slots.map(s=>short(s)+' בשעה '+s.slice(11)).join(' · ');
      const detail=status==='selected'?(o.reason===2?'יש לרשום את הפגישה ביומן הפיזי.':'יש לעדכן את הפגישה המקורית ביומן הפיזי.')+(!live&&!person(o.patient)?.number?' לאחר העדכון אפשר להעתיק את האישור.':' לאחר העדכון ייפתח WhatsApp לשליחת האישור.') :status==='waiting'?'הקישור בתוקף עד '+dateTime(o.until):'';
      return '<article class="panel visit-item '+(closed?'closed':'')+'"><div class="visit-wrap"><h2>'+esc(person(o.patient)?.name||unknown)+'</h2><span class="chip '+(closed?'closed':'')+'">'+labels[status]+'</span></div><span class="visit-muted">'+reasons[o.reason]+' · '+dateTime(o.created)+'</span><div class="chosen">'+esc(heading)+'</div><div class="visit-muted">'+detail+'</div><div class="visit-actions">'+ops.join('')+'</div></article>';
    }).join('');
    const heading=inArchive?'ארכיון תיאומי פגישות':'עדכונים לתיאום פגישות';
    const details=inArchive?(live?'התיאומים נשמרים בגיליון הפרטי של הקליניקה.':'בסנדבוקס ההצעות נשמרות שבעה ימים ממועד יצירתן.'):'עדכון היומן אינו יוצר חיוב או רישום טיפול.';
    const empty=inArchive?'אין תיאומים בארכיון.':'אין עדכונים פתוחים.';
    body.innerHTML='<div class="visit-wrap"><h2>'+heading+'</h2><div class="visit-actions">'+
      (inArchive?button('updates','חזרה לעדכונים'):button('archive','ארכיון'))+button('refresh','רענון','quiet')+
      '</div></div><div class="visit-muted">'+details+'</div>'+(rows||'<p>'+empty+'</p>');
  }
  function draw(){
    tools();
    if(page==='picker')picker();
    if(page==='updates'||page==='archive')updates();
    if(page==='compose')compose(offers.find(o=>o.id===currentId));
  }
  let refreshQueued=false;
  async function refresh(manual=false){
    if(busy||!active())return;
    if(loading){
      if(manual)refreshQueued=true;
      return;
    }
    const version=epoch;
    loading=true;
    if(manual)note('מרענן…');
    try{
      const data=await action('list');
      if(!active()||version!==epoch)return;
      data.offers=attach(data.offers);
      const changed=JSON.stringify(offers)!==JSON.stringify(data.offers);
      offers=data.offers;tools();
      if(manual)note('העדכונים רועננו');
      if((changed||manual)&&['updates','archive'].includes(page))updates();
      if(changed&&page==='picker'&&!root.querySelector('details[open]'))picker();
      if(changed&&page==='compose'&&state.view==='visits'&&['selected','declined','expired','cancelled'].includes(offers.find(o=>o.id===currentId)?.status))setPage('updates');
    }catch(err){if(active()&&version===epoch)note(err.message,true);}
    finally{
      loading=false;
      if(refreshQueued){
        refreshQueued=false;
        void refresh(true);
      }
    }
  }
  async function mutate(op,props){
    epoch++;busy=true;body.inert=true;note(op==='create'?'מכין קישור אישי…':'מעדכן…');
    try{
      const data=await action(op,props);
      if(!active())return;
      offers=attach(data.offers);
      if(op==='create'){
        currentId=await tokenId(props.token);
        if(!active())return;
        draft='';lastRequest=null;selected.clear();
        setPage('compose');
      }else if(op==='log'){
        // Open only after the server has recorded the change. A same-tab
        // navigation avoids a popup following an asynchronous save.
        const saved=offers.find(o=>o.id===props.id&&o.status==='logged');
        if(!saved)throw Error('עדכון היומן לא אומת. יש לרענן את העדכונים.');
        const number=person(saved.patient)?.number;
        const stillHere=state.view==='visits'&&page==='updates'&&!document.hidden;
        page='updates';
        draw();
        if(!live&&!number){
          if(stillHere){currentId=saved.id;draft='';setPage('compose');}
          note('הועבר לארכיון. אפשר להעתיק את האישור ולשלוח אותו ידנית.');
        }else if(!number){
          note('הועבר לארכיון. חסר מספר תקין. יש לתקן את המספר בכרטיס המטופל ולפתוח את האישור מהארכיון.',true);
        }else{
          note('הועבר לארכיון. השליחה מתבצעת ב־WhatsApp. אפשר לפתוח שוב את האישור מהארכיון.');
          if(stillHere){
            try{window.location.assign(wlink(number,confirmation(saved)));}
            catch{note('הועבר לארכיון. WhatsApp לא נפתח. אפשר לפתוח את האישור מהארכיון.',true);}
          }
        }
      }else setPage(op==='confirm'?'archive':'updates');
    }catch(err){if(active())note(err.message,true);}
    finally{if(active())body.inert=false;busy=false;}
  }
  async function tokenId(token){
    const arr=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token));
    return Array.from(new Uint8Array(arr),x=>x.toString(16).padStart(2,'0')).join('');
  }
  function reset(id=live?'':people[0]?.id||'',why=0){
    patientId=id;reason=why;start=today();selected.clear();draft='';lastRequest=null;setPage('picker');refresh();
  }
  function toggle(slot){
    if(selected.has(slot))selected.delete(slot);
    else{
      if(slot<=israelNow()||slot.slice(0,10)>plusDays(today(),119))throw Error('בחרו מועד עתידי עד 120 ימים מהיום.');
      if(selected.size>=10)throw Error('אפשר להציע עד עשרה מועדים.');
      if(clashes(slot,prefs.duration,offers))throw Error('המועד שמור להצעה אחרת.');
      selected.add(slot);
    }
  }
  listen(root,'input',e=>{
    if(e.target.id==='visit-text'){
      draft=e.target.value;
      const link=$('visit-wa');
      if(link)link.href=wlink(link.dataset.number,draft);
    }
  });
  listen(root,'change',e=>{
    if(e.target.id==='visit-person'){
      patientId=e.target.value;
      if(live)note('');
    }
  });
  listen(root,'submit',e=>{
    e.preventDefault();if(busy)return;
    const f=e.target.elements;
    try{
      if(e.target.id==='visit-extra'){
        const s=f.date.value+'T'+f.time.value;
        if(!selected.has(s))toggle(s);
        start=plusDays(today(),Math.floor((Date.parse(s.slice(0,10))-Date.parse(today()))/604800000)*7);
      }
      setPage('picker');
    }catch(err){if(active())note(err.message,true);}
  });
  listen(document,'click',async e=>{
    const target=e.target.closest('[data-visit]');
    if(!target||busy||state.busy||state.loading)return;
    const command=target.dataset.visit,op=command.split(':')[0],id=command.slice(op.length+1);
    const o=offers.find(x=>x.id===id);
    note('');
    try{
      if(op==='new')reset(id||undefined);
      if(op==='again')reset(o.patient,o.reason);
      if(op==='updates'||op==='archive'){setPage(op);refresh(true);}
      if(op==='refresh')refresh(true);
      if(op==='prefs'){openSettings();$('visit-schedule').open=true;$('visit-schedule').scrollIntoView({block:'start'});}
      if(op==='picker')setPage('picker');
      if(op==='reason'){reason=Number(id);picker();}
      if(op==='slot'){toggle(id);picker();}
      if(op==='next'||op==='prev'){start=plusDays(start,op==='next'?7:-7);picker();}
      if(op==='create'){
        const payload=live?{patient:patientId,reason,slots:[...selected].sort(),duration:prefs.duration,hours:prefs.hours}:{...trialPayload(reason,selected,prefs.duration),hours:prefs.hours};
        const alias=live?person(patientId)?.id:aliases[people.findIndex(p=>p.id===patientId)];
        if(!alias){
          if(live){$('visit-person').focus();$('visit-person').scrollIntoView({block:'center'});}
          throw Error('יש לבחור מטופל מהרשימה.');
        }
        const fingerprint=JSON.stringify([alias,payload]);
        if(lastRequest?.fingerprint!==fingerprint)lastRequest={fingerprint,token:random()};
        const token=lastRequest.token;
        target.disabled=true;
        if(!live){
          localStorage.setItem(key('used'),'1');
          const ref=await tokenId(token);
          if(!active())return;
          localStorage.setItem(key('ref_'+ref),alias);
          localStorage.setItem(key(ref),token);
        }
        await mutate('create',{...payload,token});
        target.disabled=false;
      }
      if(op==='message'){currentId=id;draft='';setPage('compose');}
      if(live&&op==='file'&&o?.status==='declined')await mutate('archive',{id});
      if(op==='log'&&o?.status==='selected')await mutate(op,{id});
      if(op==='confirm'&&o?.status==='logged')await mutate(op,{id});
      if(op==='cancel'&&window.confirm('לבטל את ההצעה ולסגור את הקישור?'))await mutate('cancel',{id,expected:o.status});
      if(op==='copy-text'){
        const field=$('visit-text');
        try{await navigator.clipboard.writeText(field.value);target.textContent='ההודעה הועתקה ✓';}
        catch{field.focus();field.select();target.textContent='ההודעה מסומנת להעתקה';}
      }
      if(op==='copy'){
        const field=$('visit-url');
        try{await navigator.clipboard.writeText(field.value);target.textContent='הקישור הועתק ✓';}
        catch{field.focus();field.select();target.textContent=document.execCommand('copy')?'הקישור הועתק ✓':'הקישור מסומן להעתקה';}
      }
    }catch(err){if(active())note(err.message,true);}
  });
  const refreshIfNeeded=()=>{if(!document.hidden&&(live||localStorage.getItem(key('used'))))refresh();};
  listen(window,'focus',refreshIfNeeded);
  listen(document,'visibilitychange',refreshIfNeeded);
  const timer=setInterval(()=>{if(active()&&!document.hidden&&['dashboard','visits'].includes(state.view)&&offers.some(o=>o.status==='waiting'))refresh();},18000);
  const css=document.createElement('link');
  css.rel='stylesheet';css.href='./visits/style.css?v=live1';document.head.append(css);
  function shortcuts(){
    for(const edit of document.querySelectorAll('[data-edit-patient]')){
      const id=edit.dataset.editPatient;
      if(!person(id))continue;
      const cell=edit.closest('tr')?.querySelector('.name-cell');
      if(!cell||cell.querySelector('[data-visit]'))continue;
      const btn=document.createElement('button');
      btn.className='visit-patient';
      btn.textContent='תיאום';
      btn.dataset.visit='new:'+id;
      cell.append(btn);
    }
  }
  const observer=new MutationObserver(shortcuts);
  observer.observe($('patient-list'),{childList:true});
  signal.addEventListener('abort',()=>{
    clearInterval(timer);observer.disconnect();css.remove();body.inert=false;
    document.querySelectorAll('.visit-patient').forEach(b=>b.remove());
  },{once:true});
  if(request)mountPreferences({$,esc,live,prefs,endpoint,request,active,signal,remote:state.clinicSettings?.visitPrefs||(live?{error:true}:undefined),
    clinic:state.clinicSettings,configured:state.morningConfigured,money,setRemember,
    storageKey:live?null:key('prefs'),signature:localStorage.getItem('THERAPAY_SIGNATURE')||state.clinicSettings?.clinicName||'',
    onSave(next){
      if(next.duration!==prefs.duration||next.gap!==prefs.gap||JSON.stringify(next.days)!==JSON.stringify(prefs.days))selected.clear();
      prefs=next;
      if(page==='picker')picker();
    },back:()=>setPage('picker')});
  shortcuts();
  tools();
  if(live||localStorage.getItem(key('used')))refresh();
}
