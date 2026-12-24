import {dayParts,dayTimes} from './shared.js?v=slots3';

const names=['ראשון','שני','שלישי','רביעי','חמישי','שישי','שבת'];
function timeRow(i,kind,values){
  const range=kind==='range',title=range?'טווח':'שעה';
  const captions=range?['משעה','עד שעה']:['שעת התחלה'];
  return '<div class="hours-row" data-kind="'+kind+'">'+captions.map((label,j)=>
    '<label>'+label+'<input type="time" aria-label="'+label+' ביום '+names[i]+'" value="'+(values[j]||'')+'"></label>').join('')+
    '<button class="quiet" type="button" data-remove-time aria-label="הסרת '+title+' ביום '+names[i]+'">×</button></div>';
}
export function dayEditor(days){
  return names.map((name,i)=>{
    const day=days[i],{ranges,starts}=dayParts(day);
    return '<div class="hours-day" data-day="'+i+'">'+
      '<div class="hours-head"><input type="checkbox" aria-label="פעילות ביום '+name+'" name="day'+i+'" '+(day?'checked':'')+'>'+
      '<button type="button" class="quiet" data-edit-day aria-expanded="false" aria-controls="hours-'+i+'" aria-label="עריכת יום '+name+'"><strong>'+name+'</strong><span></span></button></div>'+
      '<div class="hours-panel" id="hours-'+i+'" hidden>'+
      '<div data-ranges>'+ranges.map(range=>timeRow(i,'range',range)).join('')+'</div>'+
      '<div data-starts>'+starts.map(time=>timeRow(i,'start',[time])).join('')+'</div>'+
      '<div class="hours-add"><button type="button" class="secondary" data-add-time="range">＋ טווח שעות</button>'+
      '<button type="button" class="secondary" data-add-time="start">＋ שעה מדויקת</button></div>'+
      '<div class="hours-preview" aria-live="polite"></div></div></div>';
  }).join('');
}

export function packDay(ranges,starts){
  ranges.sort((a,b)=>a[0].localeCompare(b[0]));
  const times=[...new Set(starts)].sort();
  return ranges.length===1&&!times.length?ranges[0]:{ranges,starts:times};
}
export function mountHours(form,signal,changed){
  const boxes=Array.from(form.querySelectorAll('[data-day]'));
  const control=box=>box.querySelector('[type=checkbox]');
  function read(box){
    if(!control(box).checked)return null;
    const ranges=Array.from(box.querySelectorAll('[data-kind=range]'),row=>Array.from(row.querySelectorAll('input'),input=>input.value));
    const starts=Array.from(box.querySelectorAll('[data-kind=start] input'),input=>input.value);
    return packDay(ranges,starts);
  }
  function expand(box,open){
    box.querySelector('.hours-panel').hidden=!open;
    box.querySelector('[data-edit-day]').setAttribute('aria-expanded',String(open));
  }
  function update(){
    for(const box of boxes){
      const day=read(box),{ranges,starts}=dayParts(day);
      const preview=box.querySelector('.hours-preview');
      const times=dayTimes(day,form.elements.duration.valueAsNumber,form.elements.gap.valueAsNumber);
      const labels=[...ranges.map(([a,b])=>a&&b?a+'–'+b:'…'),...starts.map(s=>s||'…')];
      box.querySelector('[data-edit-day] span').textContent=day?(labels.join('  ·  ')||'הוספת שעות'):'אין פעילות';
      preview.classList.remove('hours-error');
      preview.textContent=times.length?'שעות התחלה לבחירה':'הוסיפו טווח או שעה מדויקת.';
      if(times.length){
        const line=document.createElement('div');line.dir='ltr';line.textContent=times.join('  ·  ');preview.append(line);
      }
    }
  }
  form.addEventListener('change',e=>{
    const box=e.target.closest('[data-day]');
    if(box&&e.target===control(box)){expand(box,e.target.checked);update();}
  },{signal});
  form.addEventListener('click',e=>{
    const button=e.target.closest('button'),box=button?.closest('[data-day]');
    if(!box)return;
    if(button.hasAttribute('data-edit-day')){
      const check=control(box);
      if(!check.checked){check.checked=true;changed();}
      expand(box,button.getAttribute('aria-expanded')!=='true');
    }else if(button.hasAttribute('data-add-time')){
      const kind=button.dataset.addTime;
      const list=box.querySelector(kind==='range'?'[data-ranges]':'[data-starts]');
      list.insertAdjacentHTML('beforeend',timeRow(Number(box.dataset.day),kind,[]));
      list.lastElementChild.querySelector('input').focus();changed();
    }else if(button.hasAttribute('data-remove-time')){
      button.closest('[data-kind]').remove();changed();
    }
  },{signal});
  return {collect:()=>boxes.map(read),update,show(index,message){
    const box=boxes[index];if(!box)return;
    form.querySelector('#visit-schedule').open=true;
    const note=box.querySelector('.hours-preview');note.classList.add('hours-error');note.textContent=message;
    expand(box,true);box.scrollIntoView({block:'center'});
  }};
}
