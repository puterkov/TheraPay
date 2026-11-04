export function today(date = new Date()) {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date);
  return ['year','month','day'].map(t => p.find(x => x.type === t).value).join('-');
}
export const money = value => new Intl.NumberFormat('he-IL', { style:'currency', currency:'ILS', minimumFractionDigits:0, maximumFractionDigits:2 }).format(value);
export function validDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value || '')) return false;
  const d = new Date(value + 'T12:00:00Z');
  return !isNaN(d) && d.toISOString().slice(0,10) === value;
}
export function taskReminderDate(task){
  if(!validDate(task.dueDate))return '';
  const days=Number(task.remindDays||0);
  if(![0,1,2,7].includes(days))return '';
  const d=new Date(task.dueDate+'T12:00:00Z');
  d.setUTCDate(d.getUTCDate()-days);
  return d.toISOString().slice(0,10);
}
export function actionableTasks(tasks,date=today()){
  return tasks.filter(t=>!t.completed&&taskReminderDate(t)&&taskReminderDate(t)<=date);
}
export function defaultSelection(appointments, patientId, month) {
  return new Set(appointments.filter(a => a.patientId === patientId && !a.isPaid && validDate(a.date) && a.date < month + '-01').map(a => a.id));
}
export function selectedAppointments(appointments, ids, patientId) {
  return appointments.filter(a => ids.has(a.id) && a.patientId === patientId && !a.isPaid);
}
export function total(appointments) { return appointments.reduce((sum,a) => sum + Math.round(a.amount * 100),0) / 100; }
export function dashboardMetrics(patients,appointments,date=today()) {
  const current=date.slice(0,7);
  const previous=new Date(Date.UTC(Number(current.slice(0,4)),Number(current.slice(5))-2,1)).toISOString().slice(0,7);
  const dated=appointments.filter(a=>validDate(a.date));
  const debts=dated.filter(a=>!a.isPaid&&a.date<current+'-01');
  return {current,previous,activePatients:patients.filter(p=>p.status==='פעיל').length,
    previousIncome:total(dated.filter(a=>a.date.slice(0,7)===previous)),
    currentForecast:total(dated.filter(a=>a.date.slice(0,7)===current)),
    debt:total(debts),debtPatients:new Set(debts.map(a=>a.patientId)).size};
}
export function applyIssuedDocument(appointments,patientId,ids,result) {
  const selected=new Set(ids);
  return appointments.map(a=>a.patientId===patientId && selected.has(a.id)?{...a,isPaid:true,docNumber:String(result.docNumber),pdfUrl:result.pdfUrl||'',paymentMethod:result.paymentLabel||a.paymentMethod,morningStatus:result.environment==='sandbox'?'issued_sandbox':'issued'}:a);
}
export function phoneForWhatsApp(value) {
  let digits = String(value || '').replace(/\D/g,'');
  if (digits.startsWith('00972')) digits = digits.slice(2);
  if (/^0[2-9]\d{7,8}$/.test(digits)) digits = '972' + digits.slice(1);
  if (/^972[2-9]\d{7,8}$/.test(digits)) return digits;
  throw new Error('מספר הטלפון חסר או אינו תקין. יש לעדכן את הטלפון בגיליון.');
}
export function clinicBackendFromHash(hash) {
  const id = new URLSearchParams(String(hash || '').replace(/^#/, '')).get('clinic');
  return id && /^[A-Za-z0-9_-]+$/.test(id) ? 'https://script.google.com/macros/s/' + id + '/exec' : '';
}
export function clinicContinuationUrl(pageUrl, backendUrl) {
  const match = /^https:\/\/script\.google\.com\/macros\/s\/([A-Za-z0-9_-]+)\/exec$/.exec(backendUrl);
  if (!match) throw new Error('לא התקבל קישור תקין לקליניקה.');
  const url = new URL('./', pageUrl);
  url.search = '';
  url.hash = 'clinic=' + match[1];
  return url.href;
}
export const displayDate = date => validDate(date) ? new Intl.DateTimeFormat('he-IL', { day:'numeric', month:'long', year:'numeric', timeZone:'UTC' }).format(new Date(date)) : 'תאריך חסר';
export function paymentMessage(patient, appointments, signature = '', template = '') {
  const months = [...new Set(appointments.map(a => a.date.slice(0,7)))].sort().map(m => new Intl.DateTimeFormat('he-IL', {month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(m+'-01')));
  if(template){const values={patientName:patient.name,month:months.join(', '),dates:appointments.map(a=>a.date.split('-').reverse().join('.')).join(', '),amount:money(total(appointments)),clinicName:signature};return String(template).replace(/\{(patientName|month|dates|amount|clinicName)\}/g,(_,key)=>values[key]);}
  return `שלום ${patient.name},\nתזכורת לתשלום עבור הפגישות בחודשים ${months.join(', ')}.\nתאריכי הפגישות: ${appointments.map(a => a.date.split('-').reverse().join('.')).join(', ')}.\nסה״כ לתשלום: ${money(total(appointments))}.\nתודה רבה${signature ? ', '+signature : ''}`;
}
