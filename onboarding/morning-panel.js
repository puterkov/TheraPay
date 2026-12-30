import {sandboxPicker as patientPicker} from './sandbox-picker.js?v=contacts2';
import {loadClientPages} from './client-loader.js';
import {settingsCard} from '../visits/settings.js?v=live1';

const labels={add:'מטופל חדש',status:'שינוי סטטוס',phone:'עדכון נייד',email:'עדכון מייל'};
export function mountMorningSync({$,esc,active,signal,state,request,endpoint,reload,preview=false}){
  const live=state.environment==='production';
  if(!active()||(!live&&state.environment!=='sandbox')||(live&&preview))return;
  const root=$('visit-preferences');
  const css=document.createElement('link');css.rel='stylesheet';css.href='./onboarding/morning.css?v=contact1';document.head.append(css);
  const needsUpdate=!preview&&state.contactPolicy!==1;
  const card=settingsCard('morning','סנכרון מטופלים מ־Morning','בדיקת שינויים לפני שמירה בקליניקה','clinic')+
    '<p class="morning-info">נבדוק לקוחות פעילים חדשים, שינויים בסטטוס ופרטי קשר. רק השינויים שתאשרו יישמרו ב־TheraPay. תעריפים אישיים, פגישות וחובות נשארים כפי שהם.</p>'+
    (needsUpdate?'<p class="morning-info">כדי לשמור מטופלים עם נייד או מייל בלבד יש לעדכן את הקליניקה פעם אחת.</p><button type="button" id="contact-update" class="secondary">עדכון הקליניקה</button>':'')+
    '<button type="button" id="morning-check" class="secondary">בדיקת שינויים</button>'+
    '<div id="morning-review"></div>'+
    '<div id="morning-confirm" hidden><p class="morning-info" id="morning-confirm-text"></p>'+
    '<button type="button" id="morning-apply">אישור ושמירה ב־TheraPay</button> <button type="button" id="morning-cancel" class="quiet">חזרה לבחירה</button></div>'+
    '<details id="morning-upgrade" hidden><summary>הפעלת שמירה בקליניקה קיימת</summary>'+
    '<p class="morning-info">צריך לאשר פעם אחת בחשבון Google של בעל הקליניקה. האישור מעדכן את הסקריפט הפרטי של הקליניקה. לאחר העדכון לחצו על אישור ושמירה כדי להחיל את השינויים שבחרתם.</p>'+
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
  let upgradingOnly=false;
  let busy=false,ready=false,activate,installing=false;
  function lock(value){busy=value;panel.inert=value;panel.setAttribute('aria-busy',String(value));}
  let selection;
  const chosen=()=>selection?.()||[];
  async function version(){
    try{
      const version=await request('morningSyncVersion');
      if(version.environment!==state.environment&&(live||version.environment))throw Error('סביבת הסנכרון אינה תואמת לקליניקה.');
      return version.morningSync===1&&version.contactPolicy===1;
    }
    catch(err){if(err.code==='AUTH'||!active())throw err;if(err.code==='VALIDATION'&&err.message.includes('לא מוכרת'))return false;throw err;}
  }
  listen(check,'click',async()=>{
    if(busy||!active()||state.busy||state.loading)return;
    lock(true);report('בודק את הרשימה ב־Morning…');review.innerHTML='';selection=null;confirm.hidden=true;upgrade.hidden=true;
    try{
      const clients=await loadClientPages({requestPage:page=>request('getMorningClientsPage',{page}),mapClient:c=>c,
        cache:{read:async()=>null,write:async()=>{}},progress:text=>report(text.replace(' נשמרו',' נקראו'))});
      if(!active())return;
      selection=patientPicker({review,clients,state,esc,signal,changed:()=>{report('');confirm.hidden=true;upgrade.hidden=true;}});
      check.textContent='בדיקה חוזרת';report('');
    }catch(err){report(err.message,true);}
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
    upgradingOnly=false;
    lock(true);report('בודק את החיבור לקליניקה…');
    try{
      ready=await version();if(!active())return;
      if(ready){confirmSelection();return;}
      upgrade.hidden=false;upgrade.open=true;report('נדרש עדכון חד־פעמי כדי לשמור את הבחירה.');
      upgrade.scrollIntoView({block:'nearest'});
      const module=await import('../visits/sync.js?v=contacts2');
      await module.loadGoogle();
      if(active()){activate=module.activateSync;enable.disabled=false;}
    }catch(err){report(err.message,true);}
    finally{lock(false);}
  });
  if(needsUpdate)listen($('contact-update'),'click',async()=>{
    if(!active()||busy)return;
    lock(true);upgradingOnly=true;confirm.hidden=true;
    try{
      const module=await import('../visits/sync.js?v=contacts2');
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
        if(upgradingOnly)await reload('הקליניקה עודכנה. אפשר לשמור נייד או מייל בלבד.',false);
        else confirmSelection();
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
