import {sandboxPicker as patientPicker} from './sandbox-picker.js?v=phones1';
import {checkCards,readFresh,phoneOf} from './refresh.js?v=phones1';
import {settingsCard} from '../visits/settings.js?v=live1';

const labels={add:'מטופל חדש',status:'שינוי סטטוס',phone:'עדכון נייד',email:'עדכון מייל'};
export function mountMorningSync({$,esc,active,signal,state,request,endpoint,reload,preview=false}){
  const live=state.environment==='production';
  if(!active()||(!live&&state.environment!=='sandbox')||(live&&preview))return;
  const root=$('visit-preferences');
  const css=document.createElement('link');css.rel='stylesheet';css.href='./onboarding/morning.css?v=contact1';document.head.append(css);
  let lookup=state.phoneLookup===1;
  const needsUpdate=!preview&&(!lookup||state.contactPolicy!==1);
  const card=settingsCard('morning','סנכרון מטופלים מ־Morning','בדיקת שינויים לפני שמירה בקליניקה','clinic')+
    '<p class="morning-info">נבדוק לקוחות פעילים חדשים, שינויים בסטטוס ופרטי קשר. רק השינויים שתאשרו יישמרו ב־TheraPay. תעריפים אישיים, פגישות וחובות נשארים כפי שהם.</p>'+
    (needsUpdate?'<p id="contact-note" class="morning-info">כדי לבדוק נייד חסר בכרטיס הלקוח ולשמור מטופלים עם נייד או מייל בלבד יש לעדכן את הקליניקה פעם אחת.</p><button type="button" id="contact-update" class="secondary">עדכון הקליניקה</button>':'')+
    '<button type="button" id="morning-check" class="secondary">בדיקת שינויים</button>'+
    '<div id="morning-review"></div>'+
    '<div id="morning-confirm" hidden><p class="morning-info" id="morning-confirm-text"></p>'+
    '<button type="button" id="morning-apply">אישור ושמירה ב־TheraPay</button> <button type="button" id="morning-cancel" class="quiet">חזרה לבחירה</button></div>'+
    '<details id="morning-upgrade" hidden><summary>הפעלת שמירה בקליניקה קיימת</summary>'+
    '<p class="morning-info">צריך לאשר פעם אחת בחשבון Google של בעל הקליניקה. האישור מעדכן את הסקריפט הפרטי של הקליניקה. לאחר העדכון בדקו את הרשימה ולחצו על סקירה לפני שמירה.</p>'+
    '<button type="button" class="secondary" id="morning-enable" disabled>אישור עדכון דרך Google</button></details>'+
    '<p id="morning-result" role="status" aria-live="polite"></p></details>';
  const anchor=$('visit-sheet');
  if(anchor)anchor.insertAdjacentHTML('beforebegin',card);else root.insertAdjacentHTML('afterbegin',card);
  root.hidden=false;
  const panel=$('visit-morning'),review=$('morning-review'),confirm=$('morning-confirm'),upgrade=$('morning-upgrade');
  const result=$('morning-result'),enable=$('morning-enable'),check=$('morning-check');
  const report=(message,error=false)=>{if(active()){result.textContent=message;result.classList.toggle('error',error);}};
  const listen=(el,event,fn)=>el.addEventListener(event,fn,{signal});
  signal.addEventListener('abort',()=>{css.remove();panel.remove();},{once:true});
  let busy=false,ready=false,activate,installing=false;
  function lock(value){busy=value;panel.inert=value;panel.setAttribute('aria-busy',String(value));}
  let selection;
  const chosen=()=>selection?.()||[];
  async function version(){
    try{
      const version=await request('morningSyncVersion');
      if(version.environment!==state.environment&&(live||version.environment))throw Error('סביבת הסנכרון אינה תואמת לקליניקה.');
      lookup=version.phoneLookup===1;
      return version.morningSync===1&&version.contactPolicy===1&&(lookup||preview);
    }
    catch(err){if(err.code==='AUTH'||!active())throw err;if(err.code==='VALIDATION'&&err.message.includes('לא מוכרת'))return false;throw err;}
  }
  let clients=[];
  function display(previous){
    selection=patientPicker({review,clients,state,esc,signal,previous,opened,changed:()=>{report('');confirm.hidden=true;upgrade.hidden=true;}});
    check.textContent='רענון נתונים מ־Morning';
  }
  async function opened(c){
    if(!lookup||!active()||busy||preview||c.active!==true||phoneOf(c))return;
    lock(true);
    try{
      const previous=selection.snapshot();
      previous.opening=c.id;
      await checkCards([c],new Set([c.id]),request,state.environment,report);
      if(!active())return;
      display(previous);
      report(phoneOf(c)?'הנייד הושלם מכרטיס הלקוח ב־Morning.':'לא נמצא נייד תקין בכרטיס הלקוח.');
    }catch(error){report(error.message,true);}
    finally{lock(false);}
  }
  async function refresh(){
    const previous=selection?.snapshot();
    const ids=new Set([...(previous?.items||[])].filter(([,p])=>p.expanded).map(([id])=>id));
    const fresh=await readFresh(page=>request('getMorningClientsPage',{page}),report);
    if(!active())return;
    if(lookup&&!preview)await checkCards(fresh.clients,ids,request,state.environment,report);
    if(!active())return;
    clients=fresh.clients;
    display(previous);
    if(previous){
      const next=selection.snapshot();
      const missing=[...ids].filter(id=>!next.items.has(id)).length;
      report('הרשימה עודכנה. בדקו את השינויים לפני השמירה.'+(missing?' הוסרו מהבחירה '+missing+' לקוחות שאינם זמינים.':''));
    }else report('');
  }
  listen(check,'click',async()=>{
    if(busy||!active()||state.busy||state.loading)return;
    lock(true);report('בודק את הרשימה ב־Morning…');confirm.hidden=true;upgrade.hidden=true;
    try{await refresh();}
    catch(err){report(err.message,true);}
    finally{lock(false);}
  });
  function confirmSelection(){
    const items=chosen();
    $('morning-confirm-text').innerHTML=(preview?'תרגול בלבד. ':'')+'לאישור · '+items.length+' שינויים. הפעולה אינה משנה את Morning.'+
      items.map(c=>'<span class="morning-line">'+esc(c.name)+' · '+labels[c.kind]+' · <bdi>'+esc(c.kind==='add'?([c.after.phone,c.after.email,c.after.rate+' ₪'].filter(Boolean).join(' · ')):c.after)+'</bdi></span>').join('');
    confirm.hidden=false;report('');confirm.scrollIntoView({block:'nearest'});
  }
  listen(review,'click',async e=>{
    if(e.target.id!=='morning-next'||!active()||busy||!chosen().length)return;
    lock(true);report('בודק את החיבור לקליניקה…');
    try{
      ready=await version();if(!active())return;
      if(ready){confirmSelection();return;}
      upgrade.hidden=false;upgrade.open=true;report('נדרש עדכון חד־פעמי כדי לשמור את הבחירה.');
      upgrade.scrollIntoView({block:'nearest'});
      const module=await import('../visits/sync.js?v=phones1');
      await module.loadGoogle();
      if(active()){activate=module.activateSync;enable.disabled=false;}
    }catch(err){report(err.message,true);}
    finally{lock(false);}
  });
  if(needsUpdate)listen($('contact-update'),'click',async()=>{
    if(!active()||busy)return;
    lock(true);confirm.hidden=true;
    try{
      const module=await import('../visits/sync.js?v=phones1');
      await module.loadGoogle();
      if(active()){upgrade.hidden=false;upgrade.open=true;activate=module.activateSync;enable.disabled=false;upgrade.scrollIntoView({block:'nearest'});}
    }catch(err){report(err.message,true);}
    finally{lock(false);}
  });
  listen(enable,'click',async()=>{
    if(!active()||busy||!activate||installing||preview)return;
    lock(true);installing=true;report('ממתין לאישור Google…');
    try{
      await activate(endpoint,active,report,live,true);
      for(let i=0;i<6&&active();i++){
        await new Promise(resolve=>setTimeout(resolve,2500));
        if(!active())return;
        ready=await version();if(ready)break;
      }
      if(!ready)throw Error('העדכון טרם זמין. לחצו שוב על סקירה בעוד רגע.');
      if(active()){
        upgrade.hidden=true;
        state.phoneLookup=1;state.contactPolicy=1;
        if($('contact-update'))$('contact-update').hidden=true;
        if($('contact-note'))$('contact-note').hidden=true;
        if(selection)await refresh();
        else report('הקליניקה עודכנה. לחצו על בדיקת שינויים.');
      }
    }catch(err){report(err.message,true);}
    finally{installing=false;lock(false);}
  });
  listen($('morning-cancel'),'click',()=>{confirm.hidden=true;report('');});
  listen($('morning-apply'),'click',async()=>{
    if(!active()||busy||confirm.hidden||!ready||state.busy||state.loading)return;
    const items=chosen();if(!items.length)return;
    if(!preview&&root.querySelector('#visit-pref-status:not(:empty),#visit-paid-status:not(:empty)')&&
      !window.confirm('לאחר הסנכרון הנתונים יתרעננו. שינויים שלא נשמרו בהגדרות אחרות יאבדו. להמשיך?'))return;
    lock(true);let done=0,message='',failed=false;
    try{
      for(let i=0;i<items.length;i+=5){
        if(!active())return;
        const changes=items.slice(i,i+5);
        report('שומר שינויים · '+done+' מתוך '+items.length);
        const data=await request('applyMorningSync',{changes});
        if(data.applied!==changes.length)throw Error('לא כל השינויים אומתו.');
        done+=data.applied;
      }
      message='נשמרו '+done+' שינויים ב־TheraPay. לא בוצע שינוי ב־Morning.';
    }catch(err){failed=true;message='השמירה נעצרה. '+err.message+' חלק מהשינויים עשויים להישמר. בדקו שוב לפני ניסיון נוסף.';}
    finally{lock(false);confirm.hidden=true;review.innerHTML='';selection=null;}
    if(active()){
      report(message,failed);
      try{await reload(message,failed);}catch{report(message+' רענון הקליניקה לא הושלם.',true);}
    }
  });
  if(preview){panel.open=true;check.click();}
}
