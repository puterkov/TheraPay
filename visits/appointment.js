import {labelDate} from './shared.js?v=live1';
async function submitChoice(deployment,token,op,answer){
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),35000);
  let data;
  try{
    const response=await fetch('https://script.google.com/macros/s/'+deployment+'/exec',{
      method:'POST',credentials:'omit',referrerPolicy:'no-referrer',signal:controller.signal,
      body:JSON.stringify({action:'visitGuest',op,token,answer})
    });
    if(!response.ok)throw Error();
    data=await response.json();
  }catch{throw Error('לא התקבלה תשובה. יש לרענן את הקישור ולבדוק אם הבחירה התקבלה.');}
  finally{clearTimeout(timer);}
  if(data?.success!==true)throw Error('הקישור אינו זמין או שפג תוקפו. אפשר לבקש קישור חדש.');
  if(data.received===true)return {received:true,accepted:data.accepted===true};
  if(op!=='open'||!Array.isArray(data.slots)||!data.slots.length||data.slots.length>10||
    !Number.isInteger(data.duration)||data.duration<10||data.duration>180||
    !data.slots.every(s=>typeof s==='string'&&/^\d{4}-\d\d-\d\dT([01]\d|2[0-3]):[0-5]\d$/.test(s)&&Number.isFinite(Date.parse(s+'Z'))))
    throw Error('לא ניתן להציג את המועדים.');
  return data;
}
const area=document.getElementById('content');
function received(accepted,none){
  area.innerHTML='<div class="visit-check">✓</div><h1>'+(accepted?'תודה, הבחירה התקבלה':'כבר התקבלה תשובה לקישור הזה')+'</h1><p>'+
    (accepted&&!none?'המועד ממתין לאישור סופי מהקליניקה.':accepted?'הקליניקה קיבלה עדכון שאף מועד לא מתאים.':'אפשר לסגור את החלון.')+'</p>';
}
async function choose(loc){
  const params=new URLSearchParams(loc.hash),token=params.get('t'),deployment=params.get('d');
  if(!/^[\w-]{1,180}$/.test(deployment||'')||!/^[a-f0-9]{64}$/.test(token||'')){area.textContent='הקישור אינו תקין. יש לבקש קישור חדש.';return;}
  try{
    const data=await submitChoice(deployment,token,'open');
    if(data.received)return received(false);
    area.innerHTML='<h1>איזה מועד מתאים לך?</h1><p>משך הפגישה · '+data.duration+' דקות · שעון ישראל</p><form>'+
      [...data.slots,'none'].map(s=>'<label class="visit-option"><input required type="radio" value="'+s+'" name="slot">'+
        (s==='none'?'אף מועד לא מתאים לי':labelDate(s)+'<strong dir="ltr">'+s.slice(11)+'</strong>')+'</label>').join('')+
      '<button disabled type="submit">אישור הבחירה</button><p role="alert"></p></form><small>המועד ייקבע רק אחרי אישור מהקליניקה.</small>';
    const form=area.querySelector('form'),button=form.querySelector('button');
    let busy=false;
    form.onchange=()=>{button.disabled=busy;button.textContent=form.elements.slot.value==='none'?'שליחת תשובה':'אישור הבחירה';};
    form.onsubmit=async e=>{
      e.preventDefault();if(busy)return;
      const answer=form.elements.slot.value;
      busy=true;button.disabled=true;button.textContent='שולחים…';
      for(const input of form.querySelectorAll('input'))input.disabled=true;
      try{
        const result=await submitChoice(deployment,token,'reply',answer);
        received(result.accepted,answer==='none');
      }catch(err){
        form.querySelector('[role=alert]').textContent=err.message;
        for(const input of form.querySelectorAll('input'))input.disabled=false;
        busy=false;form.onchange();
      }
    };
  }catch(err){area.textContent=err.message;}
}
choose({hash:location.hash.slice(1)});
