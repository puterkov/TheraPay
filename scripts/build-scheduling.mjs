// Build the sandbox from the actual app shell, without replacing the site's dist.
import {readFile,writeFile,mkdir} from 'node:fs/promises';
const read=path=>readFile(path,'utf8');
const target='dist/scheduling/';
await mkdir(target,{recursive:true});
const dir='test-output/scheduling/';
await mkdir(dir,{recursive:true});
const put=(path,text)=>writeFile(dir+path,text);
const inline=async path=>(await read(path)).replace(/^export /gm,'').replace(/^import .*$/gm,'');
const style=await read('styles.css')+'\n'+await read('scheduling/style.css');
const shared=await inline('scheduling/shared.js');
const clinic=await inline('scheduling/clinic.js');
let app=await inline('app.js');
function replace(source,needle,value){
  if(!source.includes(needle))throw Error('Missing sandbox hook: '+needle);
  return source.replace(needle,()=>value);
}
app=replace(app,"const demo = new URLSearchParams(location.search).get('demo') === '1';","const demo = true;");
app=replace(app,'const linkedBackend = clinicBackendFromHash(location.hash);','const linkedBackend = null;');
app=replace(app,'<small class="patient-status">${esc(p.status)}</small>','<small class="patient-status">${esc(p.status)}</small><button class="visit-patient" data-visit="new:${esc(p.id)}">תיאום</button>');
app=replace(app,"'נועה לוי'","'דנה כהן'").replaceAll("'נועה לוי'","'דנה כהן'");
app=replace(app,'resetSelection();render();setAppLoading(false);','resetSelection();render();setAppLoading(false);initVisits(location.href);');
let html=await read('index.html');
html=replace(html,'<link rel="stylesheet" href="styles.css"><script type="module" src="app.js"></script>','<style>'+style+'</style>');

html=replace(html,'· הדגמה','· סנדבוקס');
html=replace(html,'<button data-open="settings" class="quiet" aria-label="הגדרות">⚙ הגדרות</button>','<button id="visit-tab" data-visit="updates" class="quiet">עדכונים</button>');
html=replace(html,'<section id="dashboard"','<section id="visits" class="view" hidden><div class="visit-tools" id="visit-tools"></div><div class="visit-sandbox">בדיקה בלבד · מטופלים לדוגמה · ללא חיוב</div><div id="visit-status" class="notice" role="status" hidden></div><div id="visit-body"></div></section><section id="dashboard"');
html=replace(html,'<div class="dashboard-stats">','<div id="visit-home" class="visit-tools"></div><div class="dashboard-stats">');
html=replace(html,'</body>','<script>\n(()=>{\n'+await inline('domain.js')+'\n'+shared+'\n'+clinic+'\n'+app+'\n})();\n</script></body>');
const choice=(await read('scheduling/choose.html')).replace('/*STYLE*/',()=>style).replace('/*SHARED*/',()=>shared);
for(const [file,source] of [['index',html],['choose',choice]]){
  const script=source.split('<script>')[1].split('</script>')[0];
  new Function(script);
  const page=replace(replace(source,'<script>'+script+'</script>','<script src="./'+file+'.js"></script>'),'<style>'+style+'</style>','<link rel="stylesheet" href="./visit.css">');
  await writeFile(target+file+'.html',page);
  await writeFile(target+file+'.js',script);
}
await writeFile(target+'visit.css',style);
if(process.env.VERCEL!=='1'){
await put('Server.gs',await read('scheduling/Server.gs'));
await put('appsscript.json',JSON.stringify({timeZone:'Asia/Jerusalem',runtimeVersion:'V8',exceptionLogging:'NONE',oauthScopes:[],webapp:{access:'ANYONE_ANONYMOUS',executeAs:'USER_DEPLOYING'}},null,2));
}
console.log('Scheduling sandbox built in '+target);
