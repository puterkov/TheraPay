import {mobileOnly,validEmail} from './model.js?v=phones1';
import {loadClientPages} from './client-loader.js';

// Read all pages into a temporary snapshot. A failed refresh must not replace a saved draft.
export async function readFresh(requestPage,progress){
  let snapshot;
  await loadClientPages({requestPage,mapClient:c=>c,progress:t=>progress(t.replace(' נשמרו',' נקראו')),
    cache:{read:async()=>null,write:async value=>{snapshot=value;}}});
  return snapshot;
}
export const phoneOf=c=>mobileOnly(c.mobile)||mobileOnly(c.phone);
export async function checkCards(clients,ids,request,environment,progress){
  const missing=clients.filter(c=>c.active===true&&ids.has(c.id)&&!phoneOf(c));
  const found=new Map();
  for(let i=0;i<missing.length;i+=5){
    const batch=missing.slice(i,i+5).map(c=>c.id);
    progress('בדיקת נייד בכרטיסי Morning · '+(i+batch.length)+' מתוך '+missing.length);
    const result=await request('getMorningPhones',{ids:batch});
    if(result.environment!==environment||!Array.isArray(result.phones)||result.phones.length!==batch.length||
      result.phones.some((p,j)=>p?.id!==batch[j]||typeof p.mobile!=='string'||(p.mobile&&mobileOnly(p.mobile)!==p.mobile)))
      throw Error('לא ניתן לאמת את מספר הנייד מול כרטיס הלקוח. נסו לרענן שוב.');
    for(const p of result.phones)found.set(p.id,p.mobile);
  }
  for(const c of missing)c.mobile=found.get(c.id);
  return found;
}

export function mergeDraft(previous,clients,map){
  const byId=new Map(previous.map(c=>[c.id,c]));
  let unavailable=previous.filter(c=>c.selected).length;
  const merged=clients.map(raw=>{
    const c=map(raw),old=byId.get(c.id);
    if(!old)return c;
    c.selected=!!old.selected&&c.active===true;
    if(c.selected)unavailable--;
    // Older drafts predate the per-field edit flags.
    const email=old.originalEmails?.find(e=>validEmail(e)&&!/^[-+=@]/.test(e.trim()))||'';
    c.phoneEdited=!!old.phoneEdited||old.phone!==old.originalPhone;
    c.emailEdited=!!old.emailEdited||old.email!==email;
    if(c.phoneEdited)c.phone=old.phone;
    if(c.emailEdited)c.email=old.email;
    c.rate=old.rate;c.rateEdited=old.rateEdited;
    return c;
  });
  return {merged,unavailable};
}
