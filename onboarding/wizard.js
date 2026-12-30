import {readFresh,mergeDraft,checkCards} from './refresh.js?v=phones1';
import {clientLoadCache,loadClientPages} from './client-loader.js';
import {upgradePasswordPolicy} from './upgrade.js';
import {onboardingConfig as config} from '../onboarding-config.js';
import {mobileOnly,STEPS,DEFAULT_EMAIL,DEFAULT_WHATSAPP,validateProfile,validateClinic,mapMorningClient,validateSelection,contactChanges,selectedPayload,formatTemplate,readAccountResources,saveAccountResources,saveSetupProgress,readSetupProgress,clearSetupProgress} from './model.js?v=phones1';
import {GOOGLE_SCOPES,provisionWorkspace,clinicRequest,googleRequest,registerIdentity} from './google.js';
import {prepareOwnerAuthorization} from './authorization.js';
import {SAMPLE_CLIENTS} from './demo.js';
import {clinicContinuationUrl} from '../domain.js?v=onboarding-pilot';
const $=id=>document.getElementById(id),esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const demo=new URLSearchParams(location.search).get('demo')==='1';
const requestedEnvironment=new URLSearchParams(location.search).get('environment')==='sandbox'?'sandbox':'production';
const activeImport=()=>!demo||importPreview||requestedEnvironment==='sandbox';
const importPreview=demo&&requestedEnvironment==='sandbox'&&new URLSearchParams(location.search).get('preview')==='clients';
const state={includeInactive:false,onlyIncomplete:false,step:0,busy:false,profile:{name:demo?'דנה לוי':'',email:demo?'dana@example.com':''},clinic:{clinicName:demo?'הקליניקה של דנה':'',password:demo?'Demo-clinic-2026!':'',passwordConfirm:demo?'Demo-clinic-2026!':'',defaultRate:350},morning:{key:'',secret:'',environment:requestedEnvironment},identityToken:'',googleToken:'',receipt:'',resources:{},resourcesReady:false,awaitingOwnerApproval:false,apiSettingsOpened:false,authorizationOpened:false,initialized:false,activeToken:'',clients:[],clientsLoaded:false,clientsPage:0,search:'',emailTemplate:DEFAULT_EMAIL,whatsappTemplate:DEFAULT_WHATSAPP,remember:true,finished:false};
const configured=Boolean(config.googleClientId&&config.registryUrl);
function showError(text=''){$('wizard-error').textContent=text;$('wizard-error').hidden=!text;if(text)$('wizard-error').scrollIntoView({block:'nearest'});}
function progress(text){$('wizard-status').hidden=!text;$('wizard-status-text').textContent=text;}
async function work(fn){if(state.busy)return;state.busy=true;showError();$('wizard-form').inert=true;try{await fn();}catch(error){showError(error.message||'הפעולה לא הושלמה. אפשר לנסות שוב.');}finally{state.busy=false;$('wizard-form').inert=false;progress('');}}
function input(name,label,value,{type='text',autocomplete='off',readonly=false,max=200}={}){return `<label class="field">${label}<input name="${name}" type="${type}" value="${esc(value)}" ${readonly?'readonly':''} maxlength="${max}" autocomplete="${autocomplete}" ${type==='email'||type==='password'?'dir="ltr"':''} ${type==='number'?'min="0.01" step="0.01"':''}></label>`;}
function resourceMetadata(){return readAccountResources(localStorage,state.profile.email);}
function checkpoint(meta){saveAccountResources(localStorage,meta);}
function templateValues(){return {patientName:'נועה לוי',month:'אוקטובר 2026',dates:'01.10.2026, 08.10.2026',amount:'700 ₪',clinicName:state.clinic.clinicName||'הקליניקה שלך'};}
function needsApiSettings(){return !demo&&!state.apiSettingsOpened&&!state.resources.scriptId&&!state.resourcesReady&&!state.resources.initialized;}
function render(){
  const environmentLabel=$('setup-environment-label');
  environmentLabel.hidden=!demo&&requestedEnvironment!=='sandbox';
  environmentLabel.textContent=demo?'הדגמה':requestedEnvironment==='sandbox'?'סביבת בדיקה':'';
  if(!demo){try{if(state.finished)clearSetupProgress(sessionStorage);else saveSetupProgress(sessionStorage,state);}catch{}}
  $('wizard-demo').hidden=!demo;$('wizard-heading').textContent=STEPS[state.step];$('wizard-count').textContent='שלב '+(state.step+1)+' מתוך '+STEPS.length;
  $('wizard-steps').innerHTML=STEPS.map((s,i)=>`<li class="${i<state.step?'done':i===state.step?'current':''}" ${i===state.step?'aria-current="step"':''}><span class="sr-only">${esc(s)}</span></li>`).join('');
  $('wizard-api-settings').hidden=true;$('wizard-authorization').hidden=true;$('wizard-back').hidden=state.step===0||state.finished;$('wizard-next').hidden=state.finished;$('wizard-next').disabled=false;$('wizard-next').textContent=['המשך להקמת הקליניקה','אישור Google והמשך','המשך לחיבור Morning','בדיקת חיבור והמשך','המשך לנוסחי ההודעות','המשך לסיכום','שמירה ופתיחת הקליניקה'][state.step];
  const content=$('wizard-content');
  if(state.finished&&importPreview){
    $('wizard-heading').textContent='התרגול הושלם';
    content.innerHTML='<p class="wizard-info">הבחירה הודגמה בלבד. לא נשמרו לקוחות ולא נשלחו נתונים ל־Morning.</p><a class="button" href="./onboarding/morning-preview.html">לתרגול הסנכרון השוטף</a>';
    return;
  }
  if(state.finished){
    const url=demo?new URL('./?demo=1',location.href).href:clinicContinuationUrl(location.href,state.resources.backendUrl);
    $('wizard-heading').textContent=demo?'ההדגמה הושלמה':'הקליניקה שלך מוכנה';
    $('wizard-count').textContent='ההקמה הושלמה';
    content.innerHTML=`<div class="wizard-success"><span class="success-icon" aria-hidden="true">✓</span><h2>${demo?'ההדגמה הושלמה':'הקליניקה שלך מוכנה'}</h2><p>${demo?'זו הדגמה בלבד. הקישור פותח נתוני דוגמה; לא נוצרה קליניקה ולא נשמרו מפתחות או נתוני מטופלים.':'הנתונים והמפתחות נשמרו בחשבון Google שלך. זה הקישור הקבוע שלך להמשך השימוש:'}</p><label class="field clinic-link-field">${demo?'קישור להדגמה':'הקישור לקליניקה שלך'}<input id="clinic-continuation-link" type="url" dir="ltr" readonly value="${esc(url)}"></label><button id="copy-clinic-link" type="button" class="secondary">העתקת הקישור</button><p id="clinic-copy-status" class="wizard-small" role="status" aria-live="polite"></p><a class="button" href="${esc(url)}">פתיחת הקליניקה ←</a>${demo?'':`<p class="wizard-small">שמרו את הקישור במועדפים או הוסיפו למסך הבית בטלפון. בפתיחה ממכשיר חדש תתבקשו להזין את סיסמת הקליניקה שבחרתם.</p><p class="wizard-small">חשבון ההקמה: <span dir="ltr">${esc(state.profile.email)}</span></p>`}${demo?'<p><a class="wizard-secondary-link" href="onboarding.html?demo=1">התחלת ההדגמה מחדש</a></p>':''}</div>`;return;
  }
  if(state.step===0){content.innerHTML=`<p class="wizard-intro">כמה צעדים, והקליניקה תהיה מוכנה לעבודה. המידע שלך יישמר בחשבון Google שלך.</p><div class="wizard-info"><strong>מה נשאר פרטי?</strong><p>מטופלים, פגישות, חשבוניות ומפתחות Morning. למנהל ההפצה נשמרים רק השם שלך, המייל והאם התחלת להשתמש.</p></div>${!demo&&!configured?'<div class="missing-config">החיבור ל־Google אינו זמין כרגע. נסו שוב מאוחר יותר.</div>':''}${!demo&&configured&&!state.identityToken?'<div id="google-signin" class="google-button-wrap"></div>':''}${state.identityToken?'<p class="wizard-inline-success">✓ זוהית באמצעות Google</p>':''}${demo||state.identityToken?input('name','השם שלך',state.profile.name,{autocomplete:'name',max:100})+input('email','כתובת המייל',state.profile.email,{type:'email',readonly:!demo}):''}`;$('wizard-next').hidden=!demo&&!state.identityToken;if(!demo&&configured&&!state.identityToken)mountGoogleIdentity();}
  if(state.step===1){const awaitingApproval=!demo&&state.awaitingOwnerApproval&&!state.resourcesReady&&!state.resources.initialized;const approvalUrl=state.resources.authorizationUrl;content.innerHTML=`<p class="wizard-intro">${state.resources.initialized?'נמצאה קליניקה עם חיבור שמור ל־Morning. אין צורך להזין שוב את מפתחות ה־API.':awaitingApproval?'Google מבקש אישור חד־פעמי להפעלת הקליניקה בחשבון שלך. אין צורך לפתוח קוד או לשנות הגדרות.':'לחצו על הכפתור למטה ואשרו ל־Google ליצור את הקליניקה בחשבון '+esc(state.profile.email)+'. בסיום נמשיך אוטומטית.'}</p><details class="wizard-details" ${state.resources.initialized?'hidden':''}><summary>אילו הרשאות נדרשות?</summary><p>הרשאה ליצור גיליון ולנהל פרויקט Apps Script בחשבון שלך. הרשאת ניהול הקוד רחבה; ההקמה משתמשת בה רק בפרויקט שנוצר עבורך. מפתחות Morning לא נשלחים למנהל ההפצה.</p></details>${awaitingApproval?'<div class="wizard-info"><strong>אישור הרשאות ב־Google</strong><p>במסך שייפתח בחרו את אותו חשבון Google ואשרו את ההרשאות. כשתופיע ההודעה ״האישור הושלם״, חזרו לכאן.</p></div>':''}${state.resourcesReady?'<p class="wizard-inline-success">✓ החשבון הפרטי מוכן להמשך</p>':''}${state.resources.initialized?'<div class="existing-login"><p>כדי להמשיך, הזינו את סיסמת הקליניקה שבחרתם בהקמה.</p>'+input('existingPassword','סיסמת הקליניקה','',{type:'password',autocomplete:'current-password'})+(state.resources.passwordResetUrl?'<div class="wizard-info"><strong>מסך האיפוס מוכן</strong><p>פתחו אותו, בחרו סיסמה חדשה וחזרו לכאן כדי להיכנס איתה.</p><a class="wizard-secondary-link" href="'+esc(state.resources.passwordResetUrl)+'" target="_blank" rel="noopener noreferrer">פתיחת איפוס הסיסמה ב־Google ↗</a></div>':'<button type="button" id="forgot-password" class="quiet wizard-secondary-link">שכחתי את סיסמת הקליניקה</button>')+'</div>':''}`;$('wizard-next').textContent=state.resources.initialized?'כניסה והמשך':state.resourcesReady?'המשך להגדרות הקליניקה':approvalUrl?'בדיקת האישור והמשך':awaitingApproval?'הכנת אישור Google':'אישור Google והמשך';if(awaitingApproval&&approvalUrl&&!state.authorizationOpened){$('wizard-next').hidden=true;$('wizard-authorization').href=approvalUrl;$('wizard-authorization').hidden=false;}}
  if(state.step===1&&!demo&&!state.resources.scriptId&&!state.resourcesReady&&!state.resources.initialized){
    content.innerHTML=`<p class="wizard-intro">לפני ההקמה נדרשת הפעלה חד־פעמית בהגדרות Google.</p><div class="wizard-info"><strong>הפעלת חיבור Google</strong><p>פתחו את ההגדרות בחשבון <b dir="ltr">${esc(state.profile.email)}</b>, לחצו על <span dir="ltr">Google Apps Script API</span> והפעילו את המתג ל־<span dir="ltr">On</span>. לאחר מכן חזרו לכאן.</p></div><p class="wizard-small">ההפעלה מאפשרת ל־TheraPay ליצור את הקליניקה בחשבון שלך. אין צורך לפתוח קוד. אם המתג כבר מופעל, אפשר לחזור ולהמשיך.</p><a id="open-google-settings" class="wizard-secondary-link" href="https://script.google.com/home/usersettings" target="_blank" rel="noopener noreferrer">פתיחת הגדרות Google ↗</a>`;
    $('wizard-api-settings').href='https://script.google.com/home/usersettings';$('wizard-api-settings').hidden=true;$('wizard-next').hidden=false;$('wizard-next').textContent='הפעלתי — בדיקה והמשך';
  }
  if(state.step===1&&!demo&&state.apiSettingsOpened&&!state.resources.scriptId&&!state.resourcesReady&&!state.resources.initialized){
    $('wizard-content').innerHTML=`<p class="wizard-intro">חזרת מהגדרות Google. ההתקדמות נשמרה ואין צורך להתחיל את ההקמה מחדש.</p><p class="wizard-small">לחצו למטה כדי לבדוק את ההרשאות ולהמשיך מאותה נקודה. אם ההפעלה לא הושלמה, אפשר <a id="reopen-google-settings" href="https://script.google.com/home/usersettings" target="_blank" rel="noopener noreferrer">לפתוח שוב את הגדרות Google</a>.</p>`;
  }
  if(state.step===1&&state.recovering&&!state.identityToken){
    content.innerHTML=`<div class="wizard-info"><strong>ממשיכים את ההקמה הקודמת</strong><p>פרטי ההתקדמות נשמרו. Google מבקש לזהות אותך מחדש לאחר פתיחת הדף, ואז נבדוק את החיבור הקיים ונמשיך להגדרות הקליניקה. לא ניצור קליניקה נוספת.</p><p dir="ltr">${esc(state.profile.email)}</p></div><div id="google-signin" class="google-button-wrap"></div><button id="restart-onboarding" class="quiet" type="button">התחלה עם חשבון אחר</button>`;
    $('wizard-next').hidden=true;mountGoogleIdentity();
  }
  if(state.step===2){const ro=state.initialized;content.innerHTML=`<p class="wizard-intro">בחרו שם, סיסמה אישית ותעריף ברירת מחדל. בהמשך תוכלו לבחור תעריף שונה לכל מטופל.</p>${input('clinicName','שם הקליניקה',state.clinic.clinicName,{readonly:ro,max:100})}<div class="wizard-grid">${input('password','סיסמת הקליניקה · לפחות 8 תווים, כולל מספר, אות גדולה באנגלית ותו מיוחד',state.clinic.password,{type:'password',autocomplete:'new-password',readonly:ro,max:256})}${input('passwordConfirm','הקלדת הסיסמה שוב',state.clinic.passwordConfirm,{type:'password',autocomplete:'new-password',readonly:ro,max:256})}</div>${input('defaultRate','תעריף ברירת מחדל לפגישה (₪)',state.clinic.defaultRate,{type:'number',readonly:ro})}<label class="inline-checkbox"><input name="remember" type="checkbox" ${state.remember?'checked':''}>זכור את הכניסה במכשיר הזה</label>`;}
  if(state.step===3&&!state.initialized){content.innerHTML=`<p class="wizard-intro">הזינו את מפתחות Morning. הם יישלחו ישירות לבקנד שבחשבון שלך, ויישמרו שם בלבד.</p>${input('morningKey','API Key',state.morning.key,{type:'password',max:1000})}${input('morningSecret','API Secret',state.morning.secret,{type:'password',max:1000})}${demo||requestedEnvironment==='sandbox'?`<label class="field">חשבון Morning<select name="environment" ${!demo?'disabled':''}><option value="production" ${state.morning.environment==='production'?'selected':''}>החשבון הפעיל שלי</option><option value="sandbox" ${state.morning.environment==='sandbox'?'selected':''}>חשבון בדיקות</option></select></label>`:'<p class="wizard-small">החיבור הוא לחשבון Morning הפעיל שלך.</p>'}<p class="wizard-small">בדיקת החיבור לא תפיק חשבונית ולא תשלח מייל למטופל.</p>`;}
  if(state.step===3&&state.initialized){$('wizard-back').hidden=true;$('wizard-next').textContent='המשך טעינת הלקוחות';content.innerHTML='<p class="wizard-inline-success">✓ החיבור ל־Morning נשמר. אין צורך להזין שוב את המפתחות.</p><p class="wizard-small">התקדמות הטעינה נשמרת מוצפנת במכשיר הזה. לאחר ניתוק, חזרו באותו דפדפן והיכנסו עם סיסמת הקליניקה כדי להמשיך.</p><button type="button" id="restart-client-load" class="quiet wizard-secondary-link">התחלת טעינה מחדש מ־Morning</button>';}
  if(state.step===4){if(importPreview){$('wizard-back').hidden=true;$('wizard-demo').textContent='הדגמה עם נתוני דוגמה בלבד. סמנו מטופלים כדי לבדוק את התהליך.';}content.innerHTML=`<p class="wizard-intro">סמנו את המטופלים שתרצו לייבא. לכל מטופל נדרש נייד או מייל. אפשר להזין את שניהם.</p>${activeImport()?'<div id="morning-filters"></div>':''}<label class="client-filter"><span class="small muted">חיפוש לפי שם</span><input id="client-search" value="${esc(state.search)}" placeholder="חיפוש לקוח"></label><p id="import-count" class="import-count"></p><div id="client-picker" class="client-picker"></div><p class="wizard-small">לקוחות שלא ייבחרו יישארו ללא שינוי. אפשר גם להמשיך ללא ייבוא ולהוסיף מטופלים בהמשך.</p>`;renderClients();if(!state.clientsLoaded)content.innerHTML+='<p class="wizard-small">הטעינה תמשיך מהעמוד האחרון שנשמר במכשיר הזה.</p><button type="button" id="restart-client-load" class="quiet wizard-secondary-link">התחלת טעינה מחדש מ־Morning</button>';}
  if(state.step===5){content.innerHTML=`${!demo?'<p class="wizard-inline-success">הבחירה נשמרה במכשיר הזה. הייבוא לקליניקה יתבצע לאחר אישור הסיכום.</p>':''}<p class="wizard-intro">התאימו את נוסחי ההודעות. המילים בסוגריים המסולסלים מוחלפות אוטומטית בפרטי המטופל והפגישות.</p><p class="template-tokens" dir="ltr">{patientName} · {month} · {dates} · {amount} · {clinicName}</p><label class="field">טקסט אישי המצורף למייל המסמך של Morning<textarea name="emailTemplate" rows="5" maxlength="2000">${esc(state.emailTemplate)}</textarea></label><div id="email-preview" class="message-preview">${esc(formatTemplate(state.emailTemplate,templateValues()))}</div><label class="field">הודעת דרישת תשלום ב־WhatsApp<textarea name="whatsappTemplate" rows="6" maxlength="2000">${esc(state.whatsappTemplate)}</textarea></label><div id="whatsapp-preview" class="message-preview">${esc(formatTemplate(state.whatsappTemplate,templateValues()))}</div>`;}
  if(state.step===6){if(importPreview)$('wizard-next').textContent='סיום ההדגמה';const chosen=state.clients.filter(c=>c.selected),changes=importPreview?[]:contactChanges(state.clients,true);content.innerHTML=`<p class="wizard-intro">בדקו את ההגדרות לפני שמירה. לא תופק חשבונית ולא תישלח הודעה למטופלים.</p><dl class="summary-grid"><dt>קליניקה</dt><dd>${esc(state.clinic.clinicName)}</dd><dt>בעל החשבון</dt><dd>${esc(state.profile.name)}</dd><dt>מייל</dt><dd dir="ltr">${esc(state.profile.email)}</dd><dt>תעריף ברירת מחדל</dt><dd>${esc(state.clinic.defaultRate)} ₪</dd><dt>מטופלים לייבוא</dt><dd>${chosen.length}</dd><dt>אחסון</dt><dd>גיליון ובקנד בחשבון Google שלך</dd></dl>${chosen.map(c=>`<div class="summary-clients"><span>${esc(c.name)}</span><span>${esc(c.rate)} ₪</span></div>`).join('')}${changes.length?`<div class="wizard-info"><strong>פרטי קשר שיעודכנו גם ב־Morning</strong>${changes.map(c=>`<p>${esc(c.name)} · <span dir="ltr">${esc(c.phone)} · ${esc(c.email)}</span></p>`).join('')}</div><label class="inline-checkbox"><input id="approve-contact-updates" type="checkbox">אני מאשר/ת לשמור ב־Morning את פרטי הקשר שהשלמתי, כפי שמוצג למעלה. הגדרת אישור השליחה הקיימת של הלקוח לא תשתנה.</label>`:''}<div class="wizard-info"><strong>מה מנהל ההפצה יראה?</strong><p>רק ${esc(state.profile.name)}, ${esc(state.profile.email)} וסימון שימוש כן/לא. אף פרט של מטופל או מפתח לא נשלח אליו.</p></div>`;}
  if(state.step===6&&state.upgradeContacts&&state.clients.some(c=>c.selected)){
    content.innerHTML+='<p class="wizard-info">הקליניקה הוקמה בגרסה קודמת. אשרו פעם אחת את עדכון הקליניקה דרך Google. הבחירה נשמרה במכשיר. לאחר העדכון בדקו את הסיכום ואשרו את השמירה.</p>';
    $('wizard-next').textContent='עדכון הקליניקה דרך Google';
  }
}
function mapForImport(client){
  const c=mapMorningClient(client,state.clinic.defaultRate);
  if(activeImport()){
    c.active=typeof client.active==='boolean'?client.active:null;
    c.selected=false;
    c.phone=c.originalPhone=mobileOnly(client.mobile)||mobileOnly(client.phone);
    if(/^[-+=@]/.test(c.email))c.email='';
  }
  return c;
}
function filterImport(errors){
  const all=state.clients,active=all.filter(c=>c.active===true),inactive=all.filter(c=>c.active===false).length;
  const incomplete=Object.keys(errors).length;
  const summary=$('morning-filters');
  if(summary)summary.innerHTML=refreshTools()+'<div class="wizard-info"><strong>'+all.length+' לקוחות ב־Morning</strong>'+
    '<p>'+active.length+' פעילים · '+inactive+' לא פעילים'+(all.length>active.length+inactive?' · '+(all.length-active.length-inactive)+' ללא סטטוס':'')+'</p>'+
    '<label class="inline-checkbox"><input type="checkbox" id="include-inactive" '+(state.includeInactive?'checked':'')+'>הצגת לא פעילים וחסרי סטטוס לעיון בלבד</label>'+
    '<label class="inline-checkbox"><input type="checkbox" id="only-incomplete" '+(state.onlyIncomplete?'checked':'')+'>נבחרים עם פרטים חסרים בלבד ('+incomplete+')</label></div>';
  return all.filter(c=>(c.active===true||state.includeInactive)&&(!state.onlyIncomplete||errors[c.id]));
}
function renderClients(){if(state.step===4)$('wizard-next').textContent=state.clientsLoaded?(!demo?'שמירת הבחירה והמשך לנוסחי ההודעות':'המשך לנוסחי ההודעות'):'טעינת לקוחות Morning';const picker=$('client-picker');if(!picker)return;const q=state.search.trim().toLowerCase(),errors=validateSelection(state.clients,true);const filtered=(activeImport()?filterImport(errors):state.clients).filter(c=>c.name.toLowerCase().includes(q));const pageCount=Math.max(1,Math.ceil(filtered.length/10));state.clientsPage=Math.max(0,Math.min(state.clientsPage,pageCount-1));const visible=filtered.slice(state.clientsPage*10,state.clientsPage*10+10);const selectedCount=state.clients.filter(c=>c.selected).length;$('import-count').textContent=selectedCount===1?'מטופל אחד נבחר':selectedCount+' מטופלים נבחרו';if(activeImport())$('import-count').textContent='נבחרו '+selectedCount+' מתוך '+state.clients.filter(c=>c.active===true).length+' פעילים';
 picker.innerHTML=visible.map(c=>`<article class="import-client ${c.selected?'selected':''} ${errors[c.id]?'has-errors':''}"><div class="import-client-top"><label><input type="checkbox" data-client-id="${esc(c.id)}" ${c.selected?'checked':''} ${activeImport()&&c.active!==true?'disabled':''}><strong>${esc(c.name)}</strong></label><small>${demo&&!activeImport()?'לקוח לדוגמה':c.active===null?'ללא סטטוס':c.active?'':'לא פעיל ב־Morning'}</small></div>${c.selected?`<div class="client-fields"><label class="field">נייד<input type="tel" dir="ltr" value="${esc(c.phone)}" data-client-field="phone" data-client-id="${esc(c.id)}"></label><label class="field">מייל<input type="email" dir="ltr" value="${esc(c.email)}" data-client-field="email" data-client-id="${esc(c.id)}"></label><label class="field rate-field">תעריף (₪)<input type="number" min="0.01" step="0.01" value="${esc(c.rate)}" data-client-field="rate" data-client-id="${esc(c.id)}"></label></div>${errors[c.id]?`<p class="client-errors">${esc(errors[c.id].join(' · '))}</p>`:''}`:''}</article>`).join('')||'<div class="empty">אין לקוחות להצגה.</div>';if(pageCount>1){const pages=`<div class="client-pages"><button type="button" class="quiet" data-clients-page="previous" ${state.clientsPage===0?'disabled':''}>הקודם</button><span>עמוד ${state.clientsPage+1} מתוך ${pageCount}</span><button type="button" class="quiet" data-clients-page="next" ${state.clientsPage===pageCount-1?'disabled':''}>הבא</button></div>`;picker.innerHTML=pages+picker.innerHTML+pages;}}
function collect(){const form=$('wizard-form').elements;const value=n=>form[n]?.value??'';if(state.step===0){state.profile.name=value('name').trim();if(demo)state.profile.email=value('email').trim();}if(state.step===2){for(const k of ['clinicName','password','passwordConfirm','defaultRate'])state.clinic[k]=value(k);state.remember=form.remember.checked;}if(state.step===3&&!state.initialized){state.morning={key:value('morningKey').trim(),secret:value('morningSecret').trim(),environment:demo?value('environment'):requestedEnvironment};}if(state.step===5){state.emailTemplate=value('emailTemplate');state.whatsappTemplate=value('whatsappTemplate');}}
function assertValid(errors){const text=Object.values(errors).flat().join(' · ');if(text)throw new Error(text);}
let gisPromise;
function loadGis(){if(window.google?.accounts)return Promise.resolve();if(!gisPromise)gisPromise=new Promise((resolve,reject)=>{const script=document.createElement('script');script.src='https://accounts.google.com/gsi/client';script.referrerPolicy=location.protocol==='http:'?'no-referrer-when-downgrade':'strict-origin-when-cross-origin';script.async=true;script.onload=resolve;script.onerror=()=>reject(new Error('לא ניתן לטעון את חיבור Google.'));document.head.append(script);});return gisPromise;}
async function mountGoogleIdentity(){try{await loadGis();if(!$('google-signin'))return;google.accounts.id.initialize({client_id:config.googleClientId,auto_select:false,callback:response=>{try{const claims=JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(response.credential.split('.')[1].replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0))));if(state.recovering&&String(claims.email).toLowerCase()!==state.profile.email.toLowerCase())throw new Error('בחרו את חשבון Google שבו התחלתם את ההקמה, או לחצו על התחלה עם חשבון אחר.');state.identityToken=response.credential;state.profile.email=claims.email;state.profile.name=state.profile.name||claims.name||'';render();}catch(error){showError(error.message||'לא ניתן לקרוא את זיהוי Google. נסו להתחבר שוב.');}}});google.accounts.id.renderButton($('google-signin'),{type:'standard',theme:'outline',size:'large',text:'continue_with',locale:'he'});}catch(error){showError(error.message);}}
function requestGoogleAccess(){return new Promise((resolve,reject)=>{const client=google.accounts.oauth2.initTokenClient({client_id:config.googleClientId,scope:GOOGLE_SCOPES.join(' '),hint:state.profile.email,callback:response=>response.access_token?resolve(response.access_token):reject(new Error('Google לא אישר את ההרשאות')),error_callback:()=>reject(new Error('החיבור ל־Google לא הושלם. אפשר לנסות שוב.'))});client.requestAccessToken({prompt:'consent'});});}
async function connectWorkspace(){if(demo){state.resources={spreadsheetId:'DEMO-SHEET',scriptId:'DEMO-SCRIPT',backendUrl:'',ownerEmail:state.profile.email};state.resourcesReady=true;render();return;}await loadGis();const accessPromise=requestGoogleAccess();progress('ממתין לאישור Google…');state.googleToken=await accessPromise;const owner=await googleRequest(state.googleToken,'https://www.googleapis.com/oauth2/v3/userinfo');if(String(owner.email).toLowerCase()!==state.profile.email.toLowerCase()||!owner.email_verified)throw new Error('יש לבחור את אותו חשבון Google שאיתו התחברת.');progress('מכין את סביבת הקליניקה…');const [core,bootstrap]=await Promise.all([requestedEnvironment==='production'?'clinic-live.gs':'clinic-core.gs',requestedEnvironment==='sandbox'?'ClinicSandbox.gs':'ClinicMorning.gs'].map(async name=>{const response=await fetch('./onboarding/assets/'+name,{cache:'no-cache'});if(!response.ok)throw new Error('קובצי ההקמה חסרים.');return response.text();}));try{state.resources=await provisionWorkspace({token:state.googleToken,ownerEmail:owner.email,clinicName:state.profile.name,metadata:resourceMetadata(),core,bootstrap,registryUrl:config.registryUrl,checkpoint:meta=>{checkpoint(meta);state.resources={...state.resources,...meta};},progress});}catch(error){if(error.code==='SCRIPT_API_PERMISSION_REQUIRED')state.apiSettingsOpened=false;render();throw error;}render();if(!state.resources.createdFresh)await upgradePasswordPolicy({token:state.googleToken,resources:state.resources,ownerEmail:state.profile.email,progress});await verifyOrPrepareAuthorization();}
async function verifyOrPrepareAuthorization(){
 try{await probe();}
 catch(error){
  if(error.code==='HTTP_404')throw error;
  if(state.resources.authorizationUrl){state.authorizationOpened=false;render();throw new Error('האישור עדיין לא הושלם. פתחו שוב את מסך Google ובחרו את אותו חשבון.');}
  if(!state.googleToken)throw error;
  try{state.resources.authorizationUrl=await prepareOwnerAuthorization({token:state.googleToken,resources:state.resources,ownerEmail:state.profile.email,progress});}catch(approvalError){approvalError.message='הכנת מסך אישור Google: '+approvalError.message;throw approvalError;}
  state.awaitingOwnerApproval=true;state.authorizationOpened=false;showError();render();
 }
}
async function probe(){if(demo){state.resourcesReady=true;render();return;}progress('בודק את הרשאות הבקנד הפרטי…');const result=await clinicRequest(state.resources.backendUrl,'pilotProbe',{bootstrapToken:state.resources.bootstrapSecret});state.resourcesReady=!result.initialized;state.resources.initialized=result.initialized;state.awaitingOwnerApproval=false;render();}
function useSavedMorning(token){
 state.initialized=true;
 state.resources.initialized=true;
 state.activeToken=token;
 state.morning.key='';
 state.morning.secret='';
 state.step=3;
 render();
}
async function testMorning(){
 collect();assertValid(validateClinic(state.clinic));
 if(demo){useSavedMorning(state.clinic.password);return;}
 if(!state.morning.key||!state.morning.secret)throw new Error('יש להזין את שני מפתחות Morning.');
 progress('בודק חיבור ל־Morning ללא הפקת מסמך…');
 try{
  const initialized=await clinicRequest(state.resources.backendUrl,'initializeClinic',{bootstrapToken:state.resources.bootstrapSecret,password:state.clinic.password,clinicName:state.clinic.clinicName,defaultRate:Number(state.clinic.defaultRate),morningKey:state.morning.key,morningSecret:state.morning.secret,environment:state.morning.environment,registrationReceipt:state.receipt});
  state.upgradeContacts=initialized.contactPolicy!==1||initialized.phoneLookup!==1;
 }catch(error){
  // A lost response can follow a successful save. Check without sending the keys again.
  if(!state.resources.bootstrapSecret)throw error;
  let saved;
  try{saved=await clinicRequest(state.resources.backendUrl,'pilotProbe',{bootstrapToken:state.resources.bootstrapSecret});}
  catch{throw error;}
  if(saved.initialized!==true)throw error;
  state.resources.initialized=true;
  state.resourcesReady=false;
  state.morning.key='';state.morning.secret='';
  state.step=1;render();
  return;
 }
 useSavedMorning(state.clinic.password);
}
let loadingCache;
function getLoadingCache(){if(!loadingCache)loadingCache=clientLoadCache({storage:localStorage,ownerEmail:state.profile.email,spreadsheetId:state.resources.spreadsheetId+':'+requestedEnvironment+'-contacts-1',password:state.activeToken});return loadingCache;}
function readClinic(action,body){
 return clinicRequest(state.resources.backendUrl,action,{accessToken:state.activeToken,...body});
}
function refreshTools(){
 if(demo||!state.clientsLoaded)return '';
 return '<button type="button" id="refresh-morning" class="secondary">רענון נתונים מ־Morning</button>'+
  (state.upgradeContacts?'<p class="wizard-small">כדי לבדוק נייד חסר ישירות בכרטיס הלקוח נדרש עדכון חד־פעמי של הקליניקה.</p><button type="button" class="quiet" id="upgrade-phones">עדכון הקליניקה דרך Google</button>':'')+
  '<p role="status" class="wizard-small" id="phone-status">'+esc(state.refreshMessage||'')+'</p>';
}
async function storeDraft(clients){
 const cache=getLoadingCache(),snapshot=await cache.read();
 if(!snapshot?.complete)throw Error('לא ניתן לאמת את טעינת הרשימה. טענו אותה מחדש.');
 await cache.write({...snapshot,clients});
}
async function refreshMorning(){
 const fresh=await readFresh(page=>readClinic('getMorningClientsPage',{page}),progress);
 const ids=new Set(state.clients.filter(c=>c.selected).map(c=>c.id));
 if(!state.upgradeContacts)await checkCards(fresh.clients,ids,readClinic,requestedEnvironment,progress);
 const {merged,unavailable}=mergeDraft(state.clients,fresh.clients,mapForImport);
 await getLoadingCache().write({...fresh,clients:merged});
 state.clients=merged;state.removedSelections=unavailable;
 state.refreshMessage='הרשימה עודכנה. העריכות שביצעת נשמרו.'+
  (unavailable?' הוסרו מהבחירה '+unavailable+' לקוחות שכבר אינם פעילים או אינם זמינים.':'');
 if(!Object.keys(validateSelection(merged,true)).length)state.onlyIncomplete=false;
 renderClients();
}
async function checkSelected(c){
 const card={id:c.id,active:c.active};
 const result=await checkCards([card],new Set([c.id]),readClinic,requestedEnvironment,progress);
 const phone=result.get(c.id);
 if(phone){
   c.originalPhone=phone;
   if(!c.phoneEdited)c.phone=phone;
 }
 if(!Object.keys(validateSelection(state.clients,true)).length)state.onlyIncomplete=false;
 state.refreshMessage=phone?'הנייד הושלם מכרטיס הלקוח ב־Morning.':'לא נמצא נייד תקין בכרטיס הלקוח. אפשר להמשיך עם מייל.';
 renderClients();
}
async function upgradeForPhones(){
     const endpoint=state.resources.backendUrl;
     const sync=await import('../visits/sync.js?v=phones1');
     await sync.loadGoogle();
     await sync.activateSync(endpoint,()=>state.resources.backendUrl===endpoint&&state.morning.environment===requestedEnvironment,progress,requestedEnvironment==='production',true);
     let check;
     for(let attempt=0;attempt<6;attempt++){
       if(attempt)await new Promise(resolve=>setTimeout(resolve,2500));
       try{check=await clinicRequest(endpoint,'morningSyncVersion',{accessToken:state.activeToken});}
       catch(error){if(error.code!=='VALIDATION'||!error.message.includes('לא מוכרת'))throw error;}
       if(check?.contactPolicy===1&&check.phoneLookup===1)break;
     }
     if(check?.environment!==requestedEnvironment||check?.contactPolicy!==1||check.phoneLookup!==1)throw Error('העדכון טרם הושלם. נסו שוב בעוד רגע.');
     state.upgradeContacts=false;
     if(state.step===4)renderClients();
}
async function loadClients(){
 if(state.clientsLoaded)return;
 if(demo){state.clients=SAMPLE_CLIENTS.map(mapForImport);state.clientsLoaded=true;renderClients();return;}
 const previous=new Map(state.clients.map(c=>[c.id,c]));
 try{state.clients=await loadClientPages({requestPage:page=>clinicRequest(state.resources.backendUrl,'getMorningClientsPage',{accessToken:state.activeToken,page}),mapClient:client=>previous.get(String(client.id))||mapForImport(client),cache:getLoadingCache(),progress});}catch(error){error.message='טעינת הלקוחות לא הושלמה. ההתקדמות שכבר נשמרה נשארת במכשיר; לחצו שוב על המשך טעינת הלקוחות. '+error.message;throw error;}
 if(activeImport())for(const c of state.clients){
   const old=previous.get(c.id);
   c.selected=c.active===true&&(old?old.selected:c.selected===true);
 }
 state.clientsLoaded=true;state.clientsPage=0;renderClients();
}
async function finish(){if(!demo&&state.morning.environment!==requestedEnvironment)throw Error('יש לחזור למסלול ההקמה של הקליניקה.');if(activeImport()&&state.clients.some(c=>c.selected&&c.active!==true))throw Error('ניתן לייבא לקוחות פעילים בלבד.');assertValid(validateProfile(state.profile));assertValid(validateClinic(state.clinic));assertValid(validateSelection(state.clients,true));const clients=selectedPayload(state.clients,true),changes=contactChanges(state.clients,true);if(!importPreview&&changes.length&&!$('approve-contact-updates')?.checked)throw new Error('יש לאשר את עדכון פרטי הקשר ב־Morning לפני השמירה.');if(demo){state.finished=true;state.clinic.password='';state.clinic.passwordConfirm='';state.morning.key='';state.morning.secret='';render();return;}progress('שומר נוסחי הודעות בחשבון שלך…');await clinicRequest(state.resources.backendUrl,'saveClinicMessages',{accessToken:state.activeToken,emailTemplate:state.emailTemplate,whatsappTemplate:state.whatsappTemplate});const edits=new Map(changes.map(c=>[c.id,c]));
 for(let i=0;i<clients.length;i+=20){progress('שומר מטופלים · '+Math.min(i+20,clients.length)+' מתוך '+clients.length);const batch=clients.slice(i,i+20);
 for(const item of batch){
   const c=edits.get(item.morningId);
   if(!c)continue;
   item.approveMobile=!!item.phone&&item.phone!==c.originalPhone;
   item.approveEmail=!!item.email&&!c.originalEmails.some(e=>String(e).trim().toLowerCase()===item.email.toLowerCase());
 }
 const result=await clinicRequest(state.resources.backendUrl,'importMorningClients',{accessToken:state.activeToken,clients:batch,allowContactUpdates:batch.some(c=>c.approveMobile||c.approveEmail)});if(!Array.isArray(result.imported)||result.imported.length!==batch.length||result.imported.some((row,j)=>!row?.patientId||row.morningId!==batch[j].morningId))throw Error('לא כל המטופלים נשמרו. בדקו את הרשימה ונסו שוב.');}await clinicRequest(state.resources.backendUrl,'completeOnboarding',{accessToken:state.activeToken});persistLogin(state.activeToken);if(loadingCache){loadingCache.clear();loadingCache=null;}state.clinic.password='';state.clinic.passwordConfirm='';state.activeToken='';state.morning.key='';state.morning.secret='';state.googleToken='';state.identityToken='';state.clients=[];state.resources.bootstrapSecret='';state.finished=true;render();}
function persistLogin(token){localStorage.setItem('APPS_SCRIPT_URL',state.resources.backendUrl);sessionStorage.setItem('THERAPAY_ACCESS_TOKEN',token);localStorage.setItem('THERAPAY_REMEMBER',String(state.remember));if(state.remember)localStorage.setItem('THERAPAY_ACCESS_TOKEN',token);else localStorage.removeItem('THERAPAY_ACCESS_TOKEN');localStorage.setItem('THERAPAY_SIGNATURE',state.clinic.clinicName);}
async function copyClinicLink(){
 const field=$('clinic-continuation-link'),status=$('clinic-copy-status');
 try{await navigator.clipboard.writeText(field.value);status.textContent='הקישור הועתק. אפשר לשמור אותו להמשך.';}
 catch{field.focus();field.select();field.setSelectionRange(0,field.value.length);status.textContent='ההעתקה האוטומטית נחסמה. הקישור מסומן — אפשר להעתיק אותו ידנית.';}
}
document.addEventListener('click',e=>{if(e.target.closest('#copy-clinic-link'))copyClinicLink();});
document.addEventListener('click',e=>{
 if(e.target.closest('#open-google-settings, #reopen-google-settings')){state.apiSettingsOpened=true;try{saveSetupProgress(sessionStorage,state);}catch{}}
 if(e.target.closest('#restart-onboarding')){clearSetupProgress(sessionStorage);location.reload();}
});
async function next(){
 collect();
 if(state.step===0){assertValid(validateProfile(state.profile));if(!demo){if(!state.identityToken)throw new Error('יש להתחבר עם Google.');progress('מאמת את ההתחברות ושומר את פרטי המשתמש…');const result=await registerIdentity(config.registryUrl,state.profile,state.identityToken,{relay:location.protocol==='https:'});state.receipt=result.receipt;}state.clinic.clinicName=state.clinic.clinicName||'הקליניקה של '+state.profile.name;}
 if(state.step===1){
  if(state.recovering&&!state.receipt){if(!state.identityToken)throw new Error('יש לזהות שוב את אותו חשבון Google כדי להמשיך בהקמה.');const result=await registerIdentity(config.registryUrl,state.profile,state.identityToken,{relay:location.protocol==='https:'});state.receipt=result.receipt;state.recovering=false;}
  if(state.resources.initialized){await resumeClinic();return;}
  if(!state.resourcesReady){if(state.resources.backendUrl&&state.resources.bootstrapSecret)await verifyOrPrepareAuthorization();else await connectWorkspace();}
  if(state.resources.initialized){render();return;}
  if(!state.resourcesReady)return;
 }
 if(state.step===2)assertValid(validateClinic(state.clinic));
 if(state.step===3){if(!state.initialized)await testMorning();if(!state.initialized)return;await loadClients();}
 if(state.step===4){if(!state.clientsLoaded){await loadClients();return;}
 if(activeImport()&&Object.keys(validateSelection(state.clients,true)).length){
   state.onlyIncomplete=true;state.clientsPage=0;state.search='';render();
   throw Error('השלימו את הפרטים החסרים או בטלו את הבחירה בלקוחות האלה.');
 }
 assertValid(validateSelection(state.clients,true));
 if(!demo){
   progress('שומר את הבחירה במכשיר הזה…');
   await storeDraft(state.clients);
 }
 state.onlyIncomplete=false;
 }
 if(state.step===5&&(!state.emailTemplate.trim()||!state.whatsappTemplate.trim()))throw new Error('יש להשלים את שני נוסחי ההודעה');
 if(state.step===6){
   if(state.upgradeContacts&&state.clients.some(c=>c.selected)){
     await upgradeForPhones();
     try{await refreshMorning();}
     catch(error){state.step=4;render();throw error;}
     if(state.removedSelections||Object.keys(validateSelection(state.clients,true)).length)state.step=4;
     render();return;
   }
   await finish();return;
 }
 state.step++;render();window.scrollTo({top:0});
}
$('wizard-api-settings').addEventListener('click',()=>{if(state.busy)return;state.apiSettingsOpened=true;showError();render();});
$('wizard-authorization').addEventListener('click',()=>{state.authorizationOpened=true;render();});
$('wizard-form').addEventListener('submit',e=>{e.preventDefault();work(next);});
$('wizard-back').addEventListener('click',()=>{if(state.busy||state.finished||(state.initialized&&state.step<=3))return;collect();state.step=Math.max(0,state.step-1);showError();render();window.scrollTo({top:0});});
async function preparePasswordReset(){
 if(state.busy)return;
 const accessPromise=requestGoogleAccess();
 await work(async()=>{
  progress('מאמת את חשבון Google של בעל הקליניקה…');
  state.googleToken=await accessPromise;
  const owner=await googleRequest(state.googleToken,'https://www.googleapis.com/oauth2/v3/userinfo');
  if(!owner.email_verified||String(owner.email).toLowerCase()!==state.profile.email.toLowerCase())throw new Error('בחרו את אותו חשבון Google שאליו שייכת הקליניקה.');
  await upgradePasswordPolicy({token:state.googleToken,resources:state.resources,ownerEmail:state.profile.email,progress});
  state.resources.passwordResetUrl=await prepareOwnerAuthorization({token:state.googleToken,resources:state.resources,ownerEmail:state.profile.email,progress,purpose:'reset'});
  render();
 });
}
document.addEventListener('click',e=>{if(e.target.closest('#refresh-morning,#upgrade-phones')&&state.step===4&&!demo&&state.clientsLoaded){
 work(async()=>{
   state.refreshMessage='';
   if(e.target.closest('#upgrade-phones')){
     await storeDraft(state.clients);
     await upgradeForPhones();
   }
   await refreshMorning();
 });return;
}
if(e.target.closest('#restart-client-load')){work(async()=>{if(state.clientsLoaded){
  await refreshMorning();state.step=4;render();return;
}
getLoadingCache().clear();loadingCache=null;state.clients=[];state.clientsLoaded=false;state.clientsPage=0;state.search='';state.onlyIncomplete=false;await loadClients();state.step=4;render();});return;}const pageButton=e.target.closest('[data-clients-page]');if(pageButton&&!state.busy){state.clientsPage+=pageButton.dataset.clientsPage==='next'?1:-1;renderClients();$('client-picker').scrollIntoView({block:'start'});return;}if(e.target.closest('#forgot-password'))preparePasswordReset().catch(error=>showError(error.message));});
async function resumeClinic(){const token=$('wizard-form').elements.existingPassword.value;if(!token)throw new Error('יש להזין את סיסמת הקליניקה. אם אינכם זוכרים אותה, לחצו על ״שכחתי את סיסמת הקליניקה״.');progress('בודק את החיבור השמור לקליניקה…');const data=await clinicRequest(state.resources.backendUrl,'getAllData',{accessToken:token});if(data.environment&&data.environment!==requestedEnvironment)throw new Error('הקליניקה הקיימת מחוברת לחשבון Morning אחר מהמסלול שנבחר. פתחו אותה בקישור ההקמה המתאים. החיבור הקיים לא שונה.');if(!data.clinicSettings?.onboardingComplete&&(data.morningConfigured===false||data.environment!==requestedEnvironment))throw Error('לא ניתן לאמת את חיבור Morning השמור. בדקו שנכנסתם לחשבון הנכון.');state.clinic.clinicName=data.clinicSettings?.clinicName||state.clinic.clinicName;state.clinic.defaultRate=data.clinicSettings?.defaultRate||350;if(data.clinicSettings?.onboardingComplete){persistLogin(token);state.finished=true;state.activeToken='';state.clinic.password='';state.clinic.passwordConfirm='';state.morning.key='';state.morning.secret='';state.googleToken='';state.identityToken='';state.resources.bootstrapSecret='';render();return;}
 state.clinic.password=token;state.clinic.passwordConfirm=token;
 state.morning.environment=data.environment;
 state.emailTemplate=data.clinicSettings?.emailTemplate||DEFAULT_EMAIL;
 state.whatsappTemplate=data.clinicSettings?.whatsappTemplate||DEFAULT_WHATSAPP;
 useSavedMorning(token);
 state.upgradeContacts=data.contactPolicy!==1||data.phoneLookup!==1;
 await loadClients();
 state.step=4;render();window.scrollTo({top:0});
}
document.addEventListener('input',e=>{const field=e.target.dataset.clientField,id=e.target.dataset.clientId;if(field&&id){const c=state.clients.find(c=>c.id===id);c[field]=e.target.value;if(['rate','email','phone'].includes(field))c[field+'Edited']=true;
  {
    // Preserve focus and the pending click when an editor loses focus.
    const row=e.target.closest('article'),item=c;
    const problems=validateSelection([item],true)[item.id];
    row.classList.toggle('has-errors',!!problems);
    let message=row.querySelector('.client-errors');
    if(problems&&!message){message=document.createElement('p');message.className='client-errors';row.append(message);}
    if(message)message.textContent=problems?.join(' · ')||'';
    if(state.onlyIncomplete&&!Object.keys(validateSelection(state.clients,true)).length)state.onlyIncomplete=false;
  }
 }if(e.target.id==='client-search'){state.search=e.target.value;state.clientsPage=0;renderClients();}if(e.target.name==='emailTemplate'){state.emailTemplate=e.target.value;$('email-preview').textContent=formatTemplate(state.emailTemplate,templateValues());}if(e.target.name==='whatsappTemplate'){state.whatsappTemplate=e.target.value;$('whatsapp-preview').textContent=formatTemplate(state.whatsappTemplate,templateValues());}});
document.addEventListener('change',e=>{
 if(activeImport()&&['include-inactive','only-incomplete'].includes(e.target.id)){
   const checked=e.target.checked;
   if(e.target.id==='include-inactive')state.includeInactive=checked;
   if(e.target.id==='only-incomplete')state.onlyIncomplete=checked;
   state.clientsPage=0;renderClients();return;
 }
 if(e.target.dataset.clientId){
  if(e.target.type!=='checkbox')return;
  const c=state.clients.find(c=>c.id===e.target.dataset.clientId);if(e.target.type==='checkbox')c.selected=e.target.checked&&(!activeImport()||c.active===true);
 if(activeImport()&&state.onlyIncomplete&&!Object.keys(validateSelection(state.clients,true)).length)state.onlyIncomplete=false;
 state.refreshMessage='';
 renderClients();
 if(!demo&&c.selected&&!c.originalPhone&&!c.phone&&!c.phoneEdited&&!state.upgradeContacts){
   work(()=>checkSelected(c));
 }
}});
if(!demo){try{const saved=readSetupProgress(sessionStorage);if(saved&&saved.environment===requestedEnvironment){state.profile=saved.profile;state.clinic.clinicName=saved.clinicName;state.clinic.defaultRate=saved.defaultRate;state.morning.environment=saved.environment;state.apiSettingsOpened=saved.apiSettingsOpened;state.resources=resourceMetadata();state.step=1;state.recovering=true;}}catch{}}
if(importPreview){
 state.step=4;state.clients=[...SAMPLE_CLIENTS,{id:'missing',name:'שירה שלו',active:true},...['עמית לב','מיכל טל','נטע צור','יואב הדר','שני רז','ליאור שחר','מאיה אור','עומר בר'].map((name,i)=>({id:'extra'+i,name,active:true,emails:['example'+i+'@example.org']}))].map(mapForImport);state.clientsLoaded=true;
}
render();
