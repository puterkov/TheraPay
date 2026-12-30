import {mountMorningSync} from './morning-panel.js?v=contact1';
const $=id=>document.getElementById(id);
const esc=value=>{const span=document.createElement('span');span.textContent=String(value);return span.innerHTML.replaceAll('"','&quot;');};
const clients=[
  {id:'1',name:'נועה לוי',active:true,phone:'0540000001',emails:['noa@example.com']},
  {id:'2',name:'דניאל גפן',active:false},
  {id:'3',name:'תמר כהן',active:true,mobile:'0500000003',emails:['tamar@example.com']},
  {id:'4',name:'יובל הדר',active:true,phone:'0520000004',emails:['yuval@example.com']},
  {id:'5',name:'רוני שלו',active:true,emails:['roni@example.com']},
  {id:'6',name:'ליאור שחר',active:true,phone:'0520000006'},
  {id:'7',name:'שירה שלו',active:true},
  ...['מיכל טל','נטע צור','עמית לב','עומר בר','שני רז'].map((name,i)=>({id:'demo'+i,name,active:true,emails:['example'+i+'@example.org']}))
];
const patients=clients.slice(1,4).map(c=>({id:'local'+c.id,name:c.name,morningId:c.id,phone:c.mobile||'0500000000',
  email:c.id==='3'?c.emails[0]:'previous@example.com',rate:430,status:c.id==='3'?'לא פעיל':'פעיל'}));
const state={patients,environment:'sandbox',clinicSettings:{defaultRate:350}};
async function request(action,{changes}={}){
  if(action==='getMorningClientsPage')return {items:clients,total:clients.length,page:1,pages:1};
  if(action==='morningSyncVersion')return {morningSync:1,contactPolicy:1,environment:"sandbox"};
  if(action!=='applyMorningSync')throw Error('פעולה לא זמינה בהדגמה');
  for(const c of changes){
    if(c.kind==='add')patients.push({...c.after,id:'local'+c.id,morningId:c.id});
    else patients.find(p=>p.id===c.patientId)[c.kind]=c.after;
  }
  return {applied:changes.length};
}
mountMorningSync({$,esc,state,active:()=>true,signal:new AbortController().signal,request,preview:true,
  reload:()=>{$('preview-status').textContent='השינויים הוחלו בהדגמה בלבד. הרשימה מציגה את מה שנותר לבדיקה.';$('morning-check').click();window.scrollTo({top:0});}});
$('restart').addEventListener('click',()=>location.reload());
