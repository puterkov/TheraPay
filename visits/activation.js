// Existing private clinics are upgraded only by their owner, on explicit request.
export function offerActivation({$,active,endpoint,signal,openSettings,check,reload}){
  const root=$('visit-preferences');
  root.innerHTML='<div class="panel"><h2>תיאום פגישות</h2>'+
    '<p>הצעת מועדים לבחירה ב־WhatsApp, שעות פעילות וארכיון תשובות.</p>'+
    '<details id="activate-visits"><summary>הפעלת תיאום פגישות</summary>'+
    '<p class="small">הפעלה חד־פעמית בחשבון Google שבו הוקמה הקליניקה. האישור מעדכן את הסקריפט הפרטי. בשימוש הראשון יתווספו לגיליון לשוניות נפרדות להגדרות ולהצעות.</p>'+
    '<p class="small">כל מי שמקבל קישור אישי יכול לראות את השעות ולבחור פעם אחת עד שפג תוקפו. יש לשלוח את הקישור רק למטופל המיועד.</p>'+
    '<button type="button" id="enable-visits" disabled>אישור והפעלה דרך Google</button>'+
    '<p id="activation-status" role="status"></p></details></div>';
  root.hidden=false;
  const home=$('visit-home'),panel=$('activate-visits'),button=$('enable-visits');
  home.innerHTML='<button type="button" class="secondary" id="visit-setup">הפעלת תיאום פגישות</button>';
  home.hidden=false;
  const report=text=>{if(active())$('activation-status').textContent=text;};
  $('visit-setup').addEventListener('click',()=>{openSettings();panel.open=true;},{signal});
  let start,loading=false;
  panel.addEventListener('toggle',async()=>{
    if(!panel.open||start||loading)return;
    loading=true;report('טוען את חיבור Google…');
    try{
      const module=await import('./sync.js?v=live1');
      await module.loadGoogle();
      if(active()){start=module.activateSync;button.disabled=false;report('');}
    }catch{report('לא ניתן לטעון את Google. סגרו ופתחו את אזור ההפעלה כדי לנסות שוב.');}
    finally{loading=false;}
  },{signal});
  button.addEventListener('click',async()=>{
    if(!active()||button.disabled||!start)return;
    button.disabled=true;report('ממתין לאישור בעל הקליניקה…');
    try{
      await start(endpoint,active,report,true);
      report('העדכון הותקן. ממתין לזמינות השירות…');
      for(let i=0;i<6&&active();i++){
        await new Promise(resolve=>setTimeout(resolve,2500));
        if(!active())return;
        try{
          if((await check()).liveVisits===1&&active()){await reload();return;}
        }catch{}
      }
      report('עדכון הקליניקה הושלם. לחצו על רענון נתונים בעוד רגע.');
    }catch(err){report(err.message);}
    finally{if(active())button.disabled=false;}
  },{signal});
}
