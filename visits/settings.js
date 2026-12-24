const paths={
  clinic:'M3 21h18M5 21V5l10-2v18m0-13h4v13M9 8h2m-2 4h2m-2 9v-5h2v5',
  calendar:'M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2M8 3v4m8-4v4M3 10h18m-13 5 3 3 5-5',
  message:'M21 11.5a9 9 0 0 1-13 8L3 21l1.5-5A9 9 0 1 1 21 11.5ZM8 10h8m-8 4h5',
  payment:'M4 5h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2ZM2 10h20M6 15h4',
  sheet:'M5 3h14a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1ZM4 9h16M4 15h16M10 9v12',
  security:'M12 2 4 5v6q0 7 8 11 8-4 8-11V5ZM8.5 11.5l2.5 2.5 5-5'
};
export function settingsCard(id,title,description,icon){
  return '<details class="settings-card" id="visit-'+id+'"><summary>'+
    '<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="'+paths[icon]+'"/></svg>'+
    '<span><strong>'+title+'</strong><small id="visit-'+id+'-description">'+description+'</small></span></summary>';
}

export function mountSettings({$,esc,live=false,clinic,configured,money,endpoint,signal,active,setRemember,signatureChanged}){
  const root=$('visit-preferences'),login=$('settings-form');
  const name=esc(clinic.clinicName||(live?'הקליניקה שלי':'קליניקת בדיקה'));
  const rate=Number(clinic.defaultRate);
  const price=rate>0?esc(money(rate)):'לא הוגדר';
  root.insertAdjacentHTML('afterbegin',
    settingsCard('profile','פרטי הקליניקה',live?name:name+' · סנדבוקס','clinic')+
    '<dl><dt>שם הקליניקה</dt><dd>'+name+'</dd>'+(live?'':'<dt>סביבה</dt><dd>סנדבוקס</dd>')+'<dt>אזור זמן</dt><dd>ישראל</dd></dl></details>');
  root.insertAdjacentHTML('beforeend',
    settingsCard('payment','הגדרות תשלום','תעריף ברירת מחדל וחתימה להודעה','payment')+
    '<form id="visit-payment-form"><dl><dt>תעריף ברירת מחדל</dt><dd>'+price+'</dd><dt>Morning</dt><dd>'+(configured?'מוגדר':'לא מוגדר')+'</dd></dl>'+
    '<label class="field">חתימה להודעת התשלום<input name="paymentSignature" placeholder="'+name+'"></label>'+
    '<p class="visit-muted">החתימה נשמרת במכשיר הזה. אם השדה ריק, ההודעה תיחתם בשם הקליניקה.</p>'+
    '<button type="submit" class="secondary">שמירת חתימה</button><p id="visit-paid-status" role="status"></p></form></details>'+
    settingsCard('sheet','חיבור לגיליון','רענון נתונים וסנכרון הגדרות התיאום','sheet')+
    '<div id="visit-refresh-row" class="visit-wrap"></div>'+
    '<details><summary>פרטי החיבור לגיליון</summary><label class="field">כתובת Apps Script<input dir="ltr" type="url" readonly value="'+esc(endpoint)+'"></label>'+
    '<p class="visit-muted">להחלפת כתובת החיבור, התנתקו תחילה דרך ״אבטחה והתנתקות״.</p></details>'+
    '<p id="visit-sync-info" class="visit-muted"></p><p id="visit-sync-status" role="status"></p></details>'+
    settingsCard('security','אבטחה והתנתקות','שמירת פרטי כניסה במכשיר הזה','security')+
    '<label class="check-row"><input type="checkbox" id="visit-remember">זכור אותי במכשיר הזה</label>'+
    '<p class="visit-muted">כיבוי האפשרות מסיר את הסיסמה השמורה ומשאיר את החיבור פתוח בלשונית הנוכחית. כדי להחליף קליניקה יש להתנתק.</p>'+
    '<p role="status" id="visit-remember-status"></p></details>');

  // Reuse the original action nodes and their listeners. Restore them on
  // refresh, sign-out or a switch to any other clinic.
  const original=[];
  function move(node,destination){
    const marker=document.createComment('settings');
    node.before(marker);original.push([marker,node]);destination.append(node);
  }
  const header=login.querySelector('.dialog-head');
  move(header,root);root.prepend(header);
  move($('connection'),$('visit-refresh-row'));
  move($('refresh'),$('visit-refresh-row'));
  move($('disconnect'),$('visit-security'));
  move($('settings-result'),root);
  $('visit-sync-status').before($('visit-connect'));
  $('disconnect').addEventListener('click',()=>{login.elements.accessToken.value='';},{capture:true,signal});
  login.hidden=true;
  signal.addEventListener('abort',()=>{
    for(const [marker,node] of original)marker.replaceWith(node);
    login.hidden=false;
  },{once:true});
  const payment=$('visit-payment-form'),field=payment.elements.paymentSignature;
  field.value=localStorage.getItem('THERAPAY_SIGNATURE')||'';
  field.addEventListener('input',()=>{$('visit-paid-status').textContent='יש שינויים שטרם נשמרו.';},{signal});
  payment.addEventListener('submit',e=>{
    e.preventDefault();if(!active())return;
    const value=field.value.trim();
    try{localStorage.setItem('THERAPAY_SIGNATURE',value);}
    catch{$('visit-paid-status').textContent='לא ניתן לשמור את החתימה במכשיר.';return;}
    field.value=value;login.elements.signature.value=value;
    signatureChanged(value);
    $('visit-paid-status').textContent='החתימה נשמרה במכשיר ✓';
  },{signal});
  const remember=$('visit-remember');
  remember.checked=localStorage.getItem('THERAPAY_REMEMBER')!=='false';
  remember.addEventListener('change',()=>{
    if(!active())return;
    try{
      setRemember(remember.checked);
      login.elements.rememberAccess.checked=remember.checked;
      $('visit-remember-status').textContent=remember.checked?'פרטי הכניסה נשמרו במכשיר.':'הסיסמה הוסרה מהאחסון הקבוע.';
    }catch{remember.checked=!remember.checked;$('visit-remember-status').textContent='שמירת ההעדפה נכשלה. נסו שוב.';}
  },{signal});
  const schedule=$('visit-schedule'),templates=$('visit-templates'),syncStatus=$('visit-sync-status');
  let unsaved=false,busy=false;
  function showActions(){
    $('visit-save').hidden=!(schedule.open||templates.open||unsaved||busy);
  }
  schedule.addEventListener('toggle',showActions,{signal});
  templates.addEventListener('toggle',showActions,{signal});
  showActions();
  $('refresh').addEventListener('click',event=>{
    if((unsaved||field.value.trim()!==(localStorage.getItem('THERAPAY_SIGNATURE')||''))&&!window.confirm('רענון ימחק את השינויים שטרם נשמרו. להמשיך?'))event.stopImmediatePropagation();
  },{capture:true,signal});
  return {
    update(prefs,remote){
      const count=prefs.days.filter(Boolean).length;
      $('visit-schedule-description').textContent=(count===1?'יום אחד':count+' ימים')+' בשבוע · '+prefs.duration+' דקות לפגישה';
      $('visit-sync-info').textContent=remote?.error?'טעינת ההגדרות נכשלה. יש לרענן את הנתונים.':remote?'הגדרות התיאום מסונכרנות עם גיליון הקליניקה.':'הגדרות התיאום נשמרות במכשיר הזה בלבד.';
    },
    setBusy(value){busy=value;$('visit-connect').inert=value;showActions();},
    status(text,error,dirty){
      unsaved=dirty;
      syncStatus.textContent=$('visit-sheet').open?text:'';
      syncStatus.classList.toggle('error',error);showActions();
    }
  };
}
