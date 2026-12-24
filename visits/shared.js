export const reasons=['המטופל ביקש שינוי','אני צריכה לשנות','פגישה נוספת'];
export function appointmentText(reason,url) {
  const intro=['בהמשך לבקשתך לשינוי הפגישה, הנה כמה מועדים חלופיים.',
    'לצערי אצטרך לשנות את מועד הפגישה שלנו. מתנצלת על אי הנוחות ומציעה כמה מועדים חלופיים.',
    'הנה כמה מועדים אפשריים לפגישה נוספת.'][reason];
  return ['בדיקת TheraPay · ללא קביעת פגישה אמיתית','שלום 🌷',intro,'לבחירת מועד בקישור האישי (בתוקף ל־24 שעות)',url,'אשלח אישור סופי בהודעה חוזרת.'].join('\n');
}
export async function scheduleCall(req){
  const controller=new AbortController();
  const timeout=setTimeout(()=>controller.abort(),35000);
  let result;
  try{
    const response=await fetch('https://script.google.com/macros/s/AKfycbxDpMgcPepjra0Rn2137FCzpq3_yEfTdJVaheSEH2yp6xtM5AhL9u-R7VaUU7pQvZ3-/exec',{
      method:'POST',headers:{'Content-Type':'text/plain;charset=utf-8'},credentials:'omit',
      body:JSON.stringify(req),signal:controller.signal,referrerPolicy:'no-referrer'
    });
    if(!response.ok)throw Error();
    result=await response.json();
  }catch{
    throw Error('לא התקבלה תשובה. רעננו את הדף ובדקו את העדכונים.');
  }finally{clearTimeout(timeout);}
  if(result.error)throw Error(result.error);
  return result;
}
export function labelDate(d){
  return new Intl.DateTimeFormat('he-IL',{weekday:'long',day:'numeric',month:'long',timeZone:'UTC'}).format(new Date(d.slice(0,10)+'T12:00Z'));
}
export const labelSlot=s=>labelDate(s)+' בשעה '+s.slice(11);
export function israelNow(date=new Date()){
  const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Jerusalem',year:'numeric',month:'2-digit',day:'2-digit',hourCycle:'h23',hour:'2-digit',minute:'2-digit'}).formatToParts(date);
  const get=t=>parts.find(p=>p.type===t).value;
  return [get('year'),get('month'),get('day')].join('-')+'T'+get('hour')+':'+get('minute');
}
export function plusDays(d,n){
  return new Date(Date.parse(d.slice(0,10)+'T12:00Z')+86400000*n).toISOString().slice(0,10);
}
export const clock=n=>String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0');
export const minutes=t=>Number(t.slice(0,2))*60+Number(t.slice(3));
export const defaults={duration:50,gap:10,days:[['09:00','14:00'],null,['15:00','20:00'],null,['09:00','16:00'],null,null]};
// A single range retains the original two-string format for existing clinics.
export function dayParts(day){
  return Array.isArray(day)?{ranges:[day],starts:[]}:day||{ranges:[],starts:[]};
}
export function dayTimes(day,duration,gap){
  const {ranges,starts}=dayParts(day);
  const result=new Set(starts.filter(Boolean));
  if(Number.isInteger(duration)&&duration>=10&&Number.isInteger(gap)&&gap>=0){
    for(const [from,to] of ranges){
      if(!from||!to)continue;
      for(let m=minutes(from);m+duration<=minutes(to);m+=duration+gap)result.add(clock(m));
    }
  }
  return [...result].sort();
}
export function weekSlots(start,prefs,now,selected=[]){
  const rows=[];
  for(let i=0;i<7;i++){
    const d=plusDays(start,i),day=prefs.days[new Date(d+'T12:00Z').getUTCDay()];
    const slots=new Set(selected.filter(s=>s.startsWith(d+'T')));
    for(const time of dayTimes(day,prefs.duration,prefs.gap)){
      const slot=d+'T'+time;
      if(slot>now)slots.add(slot);
    }
    if(slots.size)rows.push([d,[...slots].sort()]);
  }
  return rows;
}
export function clashes(slot,duration,offers){
  return offers.some(o=>{
    const busy=o.status==='waiting'?o.slots:['selected','logged','confirmed'].includes(o.status)?[o.answer]:[];
    return busy.some(t=>{
      const gap=(Date.parse(t+'Z')-Date.parse(slot+'Z'))/60000;
      return gap<duration&&gap> -o.duration;
    });
  });
}
