import {scheduleCall,labelDate} from './shared.js';
const area=document.getElementById('content');
function received(accepted,none){
  area.innerHTML='<div class="visit-check">✓</div><h1>'+(accepted?'תודה, הבחירה התקבלה':'כבר התקבלה תשובה לקישור הזה')+'</h1><p>'+
    (accepted&&!none?'המועד ממתין לאישור סופי של המטפלת.':accepted?'המטפלת קיבלה עדכון שאף מועד לא מתאים.':'אפשר לסגור את החלון.')+'</p>';
}
async function choose(loc){
  const token=new URLSearchParams(loc.hash).get('visit');
  if(!/^[a-f0-9]{64}$/.test(token||'')){area.textContent='הקישור אינו תקין. יש לבקש קישור חדש.';return;}
  try{
    const data=await scheduleCall({op:'open',token});
    if(data.received)return received(false);
    area.innerHTML='<h1>איזה מועד מתאים לך?</h1><p>פגישת בדיקה · '+data.duration+' דקות · שעון ישראל</p><form>'+
      [...data.slots,'none'].map(s=>'<label class="visit-option"><input required type="radio" value="'+s+'" name="slot">'+
        (s==='none'?'אף מועד לא מתאים לי':labelDate(s)+'<strong dir="ltr">'+s.slice(11)+'</strong>')+'</label>').join('')+
      '<button disabled type="submit">אישור הבחירה</button><p role="alert"></p></form><small>המועד ייקבע רק אחרי אישור מהמטפלת.</small>';
    const form=area.querySelector('form'),button=form.querySelector('button');
    let busy=false;
    form.onchange=()=>{button.disabled=busy;button.textContent=form.elements.slot.value==='none'?'שליחת תשובה':'אישור הבחירה';};
    form.onsubmit=async e=>{
      e.preventDefault();if(busy)return;
      const answer=form.elements.slot.value;
      busy=true;button.disabled=true;button.textContent='שולחים…';
      for(const input of form.querySelectorAll('input'))input.disabled=true;
      try{
        const result=await scheduleCall({op:'reply',token,answer});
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
