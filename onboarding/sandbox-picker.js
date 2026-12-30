import {sandboxPlan_} from './contact-policy.js?v=contact1';
import {mobileOnly,validEmail} from './model.js?v=contact1';

export function sandboxPicker({review,clients,state,esc,signal,changed}){
 const rate=state.clinicSettings?.defaultRate||350;
 const local=new Map(state.patients.filter(p=>p.morningId).map(p=>[p.morningId,p]));
 const groups=new Map();
 for(const change of sandboxPlan_(state.patients,clients,rate)){
   if(!groups.has(change.id))groups.set(change.id,[]);
   groups.get(change.id).push(change);
 }
 const items=clients.filter(c=>c.active===true||local.has(c.id)).map(c=>{
   const rows=groups.get(c.id)||[],patient=local.get(c.id);
   return {c,patient,rows,expanded:false,changes:rows.filter(r=>r.kind).map(value=>({value,checked:true}))};
 });
 const labels={phone:'נייד',email:'מייל',status:'סטטוס'};
 const chosen=()=>items.filter(i=>i.expanded).flatMap(i=>i.changes.filter(d=>d.checked).map(d=>d.value));
 let page=0;
 review.innerHTML='<p class="morning-info">סמנו שם כדי לראות את הפרטים ולבחור מה לשמור. רק השינויים שתאשרו יישמרו.</p>'+
   '<label class="field">חיפוש לפי שם<input type="search" autocomplete="off" id="morning-search"></label>'+
   '<p id="morning-count" aria-live="polite"></p><div id="morning-list"></div>'+
   (items.some(i=>i.changes.length)?'<button type="button" id="morning-next" disabled>סקירה לפני שמירה</button>':'<p>אין שינויים להחלה.</p>');
 const search=review.querySelector('#morning-search'),list=review.querySelector('#morning-list');
 function count(){
   const n=chosen().length,next=review.querySelector('#morning-next');
   review.querySelector('#morning-count').textContent='סומנו '+items.filter(i=>i.expanded).length+' מתוך '+items.length+' · '+n+' שינויים';
   if(next){next.disabled=!n;next.textContent='סקירה לפני שמירה ('+n+')';}
 }
 function row(i){
   const {c,patient,rows,changes,expanded}=items[i];
   const toggle='<label class="morning-item"><input type="checkbox" data-person="'+i+'" '+(expanded?'checked':'')+'><span><strong>'+esc(c.name)+'</strong>'+
     (patient?'<small>קיים במערכת</small>':'')+'</span></label>';
   if(!expanded)return toggle;
   const phone=mobileOnly(c.mobile)||mobileOnly(c.phone),email=(c.emails||[]).find(validEmail);
   const fields='<p class="morning-info">נייד ב־Morning · <bdi>'+esc(phone||'חסר')+'</bdi><br>מייל ב־Morning · <bdi>'+esc(email||'חסר')+'</bdi><br>תעריף · '+esc(patient?.rate??rate)+' ₪</p>';
   const detail=changes.map(({value:d,checked},k)=>d.kind==='add'?'<p>מטופל חדש</p>':
     '<label class="morning-item"><input type="checkbox" data-delta="'+i+'-'+k+'" '+(checked?'checked':'')+'><span>'+labels[d.kind]+' · <bdi>'+esc(d.before||'חסר')+'</bdi> ← <bdi>'+esc(d.after)+'</bdi></span></label>').join('');
   const notes=rows.filter(r=>r.warning).map(r=>'<p>'+esc(r.warning)+'</p>').join('');
   return toggle+'<div class="contact-details">'+fields+detail+notes+(rows.length?'':'<p>אין שינוי.</p>')+'</div>';
 }
 function draw(){
   const q=search.value.trim().toLowerCase();
   const matches=items.flatMap(({c},i)=>String(c.name||'').toLowerCase().includes(q)?[i]:[]);
   const pages=Math.max(1,Math.ceil(matches.length/10));
   page=Math.min(pages-1,Math.max(0,page));
   const nav=pages<2?'':'<div class="morning-pages"><button type="button" class="quiet" data-page="-1" '+(!page?'disabled':'')+'>הקודם</button>'+
     '<span>עמוד '+(page+1)+' מתוך '+pages+'</span><button type="button" class="quiet" data-page="1" '+(page===pages-1?'disabled':'')+'>הבא</button></div>';
   list.innerHTML=nav+(matches.slice(page*10,page*10+10).map(row).join('')||'<p>אין לקוחות להצגה.</p>')+nav;
   count();
 }
 search.addEventListener('input',()=>{page=0;draw();});
 list.addEventListener('click',e=>{
   if(e.target.dataset.page){page+=Number(e.target.dataset.page);draw();list.scrollIntoView({block:'start'});}
 });
 list.addEventListener('change',e=>{
   if(signal.aborted)return;
   const {person,delta}=e.target.dataset;
   if(person!==undefined){items[person].expanded=e.target.checked;draw();}
   if(delta){const [i,k]=delta.split('-');items[i].changes[k].checked=e.target.checked;count();}
   changed();
 });
 draw();return chosen;
}
