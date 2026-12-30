import {contactCore,contactBootstrap} from '../onboarding/contact-policy.js';
import {productionBootstrap} from '../onboarding/morning-sync.js';
import {readFile} from 'node:fs/promises';
import {liveCore} from '../visits/production.js';
import { mkdir, copyFile, cp, writeFile } from 'node:fs/promises';
await mkdir('dist', {recursive:true});
for(const name of ['index.html','styles.css','app.js','domain.js','onboarding.html','onboarding-config.js']) await copyFile(name,'dist/'+name);
await cp('onboarding','dist/onboarding',{recursive:true});
await mkdir('dist/onboarding/assets',{recursive:true});
await writeFile('dist/onboarding/assets/clinic-core.gs',contactCore(await readFile('apps-script/Code.gs','utf8')));
await writeFile('dist/onboarding/assets/clinic-live.gs',liveCore(await readFile('apps-script/Code.gs','utf8')));
await copyFile('distribution/ClinicBootstrap.gs','dist/onboarding/assets/ClinicBootstrap.gs');
await writeFile('dist/onboarding/assets/ClinicMorning.gs',productionBootstrap(await readFile('distribution/ClinicBootstrap.gs','utf8')));
await writeFile('dist/onboarding/assets/ClinicSandbox.gs',contactBootstrap(await readFile('distribution/ClinicBootstrap.gs','utf8')));
if(process.env.GOOGLE_OAUTH_CLIENT_ID||process.env.REGISTRY_URL){await writeFile('dist/onboarding-config.js','export const onboardingConfig=Object.freeze('+JSON.stringify({googleClientId:process.env.GOOGLE_OAUTH_CLIENT_ID||'',registryUrl:process.env.REGISTRY_URL||''})+');\n');}
console.log('Pilot site ready in dist/');
await cp('visits','dist/visits',{recursive:true});
