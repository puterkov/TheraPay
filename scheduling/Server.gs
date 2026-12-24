// Isolated sandbox. Only synthetic patient IDs are accepted. No clinic access.
function doPost(e) {
  let response={error:'בקשה לא תקינה'};
  try{
    if(e.postData.contents.length<4096)response=schedule_(JSON.parse(e.postData.contents));
  }catch(ignore){}
  return ContentService.createTextOutput(JSON.stringify(response)).setMimeType(ContentService.MimeType.JSON);
}
function key_(value) {
  if (typeof value !== 'string' || !/^[a-f0-9]{64}$/.test(value)) throw Error('קישור לא תקין');
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, value)
    .map(b => ('0'+(b & 255).toString(16)).slice(-2)).join('');
}
function time_(date) {
  return Utilities.formatDate(date,'Asia/Jerusalem',"yyyy-MM-dd'T'HH:mm");
}
function validSlot_(slot,now) {
  if(typeof slot!=='string'||!/^\d{4}-\d\d-\d\dT([01]\d|2[0-3]):[0-5]\d$/.test(slot)) return false;
  const date = new Date(slot+'Z');
  if(isNaN(date.getTime())||date.toISOString().slice(0,16)!==slot) return false;
  // Round trip the local clock so the spring DST gap cannot be offered.
  const parsed = Utilities.parseDate(slot,'Asia/Jerusalem',"yyyy-MM-dd'T'HH:mm");
  return time_(parsed)===slot && parsed.getTime()>now && parsed.getTime()<=now+120*86400000;
}
function status_(offer,now){
  if(offer.status==='waiting' && (offer.until<=now || !offer.slots.some(s=>s>time_(new Date(now))))) return 'expired';
  return offer.status;
}
function overlap_(a,ad,b,bd){
  const gap=(Date.parse(b+'Z')-Date.parse(a+'Z'))/60000;
  return gap<ad && gap> -bd;
}
function occupied_(items,except,slot,duration,now) {
  return items.some(o=>{
    if(o.id===except)return false;
    const status=status_(o,now);
    const busy=status==='waiting'?o.slots:['selected','logged','confirmed'].includes(status)?[o.answer]:[];
    return busy.some(t=>overlap_(t,o.duration,slot,duration));
  });
}
function schedule_(request) {
  const lock=LockService.getScriptLock();
  if(!lock.tryLock(8000))return {error:'המערכת עסוקה. נסו שוב בעוד רגע.'};
  try {
    const store=PropertiesService.getScriptProperties(),now=Date.now();
    const all=store.getProperties(),items=[];
    for(const k of Object.keys(all)){
      if(!k.startsWith('visit.'))continue;
      const item=JSON.parse(all[k]);
      if(item.created<now-7*86400000)store.deleteProperty(k);
      else items.push(item);
    }
    const req=request||{},op=req.op;
    const invalid={error:'הקישור אינו זמין או שפג תוקפו. אפשר לבקש קישור חדש.'};
    const save=o=>store.setProperty('visit.'+o.id,JSON.stringify(o));
    if(op==='open'||op==='reply'){
      const id=key_(req.token),o=items.find(x=>x.id===id);
      if(!o||['expired','cancelled'].includes(status_(o,now)))return invalid;
      if(o.status!=='waiting')return {received:true};
      const slots=o.slots.filter(s=>s>time_(new Date(now)));
      if(op==='open')return {slots,duration:o.duration,until:o.until};
      if(req.answer!=='none' && (!slots.includes(req.answer)||occupied_(items.filter(x=>x.owner===o.owner),id,req.answer,o.duration,now)))
        return {error:'המועד כבר לא זמין. רעננו ובחרו מועד אחר.'};
      o.answer=req.answer;
      o.status=o.answer==='none'?'declined':'selected';
      save(o);
      return {received:true,accepted:true};
    }
    const owner=key_(req.owner),mine=items.filter(x=>x.owner===owner);
    const list=()=>({offers:mine.map(o=>({id:o.id,patient:o.patient,reason:o.reason,slots:o.slots,duration:o.duration,
      created:o.created,until:o.until,status:status_(o,now),answer:o.answer||''})).sort((a,b)=>b.created-a.created)});
    if(op==='list')return list();
    const id=op==='create'?key_(req.token):req.id;
    const offer=mine.find(o=>o.id===id);
    if(op==='create'){
      if(offer)return list();
      const hours=req.hours===undefined?24:req.hours;
      if(!Number.isInteger(hours)||hours<1||hours>72)return {error:'תוקף הקישור חייב להיות בין שעה ל־72 שעות.'};
      if(items.some(o=>o.id===id)||mine.length>=60||items.length>=350)return {error:'הגעתם למגבלת ההצעות בסנדבוקס.'};
      if(!['PAT-DEMO-1','PAT-DEMO-2'].includes(req.patient)||![0,1,2].includes(req.reason)||
         !Number.isInteger(req.duration)||req.duration<10||req.duration>180||
         !Array.isArray(req.slots)||!req.slots.length||req.slots.length>10||
         new Set(req.slots).size!==req.slots.length||!req.slots.every(s=>validSlot_(s,now)))
        return {error:'יש לבחור עד עשרה מועדים עתידיים בטווח של 120 ימים.'};
      if(req.slots.some(s=>occupied_(mine,'',s,req.duration,now)))return {error:'אחד המועדים חופף להצעה פעילה. בחרו שעה אחרת או בטלו את ההצעה הקודמת.'};
      const item={owner,id,patient:req.patient,reason:req.reason,duration:req.duration,slots:req.slots.slice().sort(),
        created:now,until:now+hours*3600000,status:'waiting'};
      save(item);mine.push(item);
      return list();
    }
    if(!offer)return invalid;
    const state=status_(offer,now);
    if(op==='cancel'&&['waiting','selected'].includes(state)&&req.expected===state)offer.status='cancelled';
    else if(op==='log'&&state==='selected')offer.status='logged';
    else if(op==='confirm'&&state==='logged')offer.status='confirmed';
    else return {error:'מצב ההצעה השתנה. יש לרענן את העדכונים.'};
    save(offer);
    return list();
  }catch(err){return {error:'לא ניתן להשלים את הפעולה. בדקו את הקישור ונסו שוב.'};}
  finally{lock.releaseLock();}
}
