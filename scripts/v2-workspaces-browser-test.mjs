/** Browser regression for isolated V2 candidate. ALL Worker/auth/email requests
 * intercepted before navigation; synthetic accounts/data only, no live services. */
import {chromium} from 'playwright';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const artifacts='artifacts/v2-workspaces';fs.mkdirSync(artifacts,{recursive:true});
const browser=await chromium.launch({headless:true});const context=await browser.newContext({viewport:{width:1280,height:1000}});
const page=await context.newPage(),results=[],requests=[],errors=[];
page.on('pageerror',e=>errors.push(e.message));
const actions=['workspace.capabilities','admin.directory','admin.legacy.compare','dnd.list','dnd.read','dnd.create','dnd.update','dnd.archive','dnd.restore','birthdays.catalog','birthdays.questions','birthdays.progress','birthdays.answer.save','profile.preferences.read','profile.preferences.save'];
let readOnly=false,disabled=false,unauthenticated=false,holdRead=null,holdLegacy=null,character=null;
const characterId='v2char_'+'c'.repeat(32),token='a'.repeat(96),safePrefs={theme:'dark',accent:'#7957d5',fontScale:1};
const counts=action=>requests.filter(x=>x.action===action).length;
const reply=(route,data,status=200)=>route.fulfill({status,contentType:'application/json',headers:{'Access-Control-Allow-Origin':'*'},body:JSON.stringify(data)});
await context.route('**/*',async route=>{
 const req=route.request(),url=new URL(req.url());
 if(url.origin==='http://127.0.0.1:4173')return route.continue();
 if(url.origin!=='https://github-private-workspaces-v2-staging.hemanth2355.workers.dev')return route.abort();
 if(req.method()==='OPTIONS')return route.fulfill({status:204,headers:{'Access-Control-Allow-Origin':'*','Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'content-type'}});
 const body=req.postDataJSON(),path=url.pathname;requests.push({action:body.action||path,params:body.params,requestId:body.requestId});
 if(path==='/__v2/auth/request')return reply(route,{ok:true});
 if(path==='/__v2/auth/complete')return reply(route,{ok:true,token,expiresInSeconds:600});
 if(path==='/__v2/auth/status')return reply(route,{ok:true,authenticated:true});
 if(path==='/__v2/auth/logout')return reply(route,{ok:true,authenticated:false});
 if(path==='/__v2/admin/status')return reply(route,{ok:true,authenticated:true,adminReadOnly:true,directoryCount:1,policyEditingEnabled:false,accountMutationEnabled:false});
 if(path!=='/__v2/workspace')return reply(route,{ok:false},404);
 assert.equal(body.token,token);assert.match(body.requestId,/^[a-f0-9]{32}$/);
 if(disabled)return reply(route,{ok:false,code:'DISABLED'},503);
 if(unauthenticated)return reply(route,{ok:false,code:'UNAUTHENTICATED'},401);
 let data;const p=body.params;
 switch(body.action){
 case 'workspace.capabilities':data={contract:'workspace.v1',actions:actions.filter(a=>!readOnly||!['dnd.create','dnd.update','dnd.archive','dnd.restore','birthdays.answer.save','profile.preferences.save'].includes(a)),admin:true,legacy:true,dnd:true,birthdays:true,preferences:true,portfolio:false,personal:false,invitations:false,friendsgiving:false};break;
 case 'dnd.list':data=character&&!character.deleted?[{id:character.id,name:character.data.name,level:character.data.level,version:character.version}]:[];break;
 case 'dnd.create':assert.equal(character,null,'Duplicate create');character={id:characterId,version:1,data:p.data,deleted:false};data={id:characterId,version:1};break;
 case 'dnd.update':assert.equal(p.id,characterId);assert.equal(p.version,character.version,'stale update');character={...character,data:p.data,version:character.version+1};data={id:characterId,version:character.version};break;
 case 'dnd.read':{const snapshot=structuredClone(character);if(holdRead)await holdRead;data=snapshot;break}
 case 'dnd.archive':assert.equal(p.version,character.version);character.deleted=true;data={id:characterId,version:++character.version,archived:true};break;
 case 'dnd.restore':assert.equal(p.version,character.version);character.deleted=false;data={id:characterId,version:++character.version,archived:false};break;
 case 'birthdays.catalog':data={surveys:[{ownerId:'person_self',title:'Own survey',creatorExcluded:true,progress:100},{ownerId:'person_creator',title:'Synthetic survey',creatorExcluded:false,progress:0}]};break;
 case 'birthdays.questions':data={questions:[{id:'q_1',prompt:'<img src=x onerror=alert(1)>',saved:'',maxLength:2500}]};break;
 case 'birthdays.answer.save':assert.equal(p.answer,'=1+1');data={saved:true};break;
 case 'birthdays.progress':data={percent:50};break;
 case 'profile.preferences.read':data=safePrefs;break;
 case 'profile.preferences.save':data={saved:true};break;
 case 'admin.legacy.compare':if(holdLegacy)await holdLegacy;data={readOnly:true,areas:[{name:'Synthetic',changed:false,inLegacy:true,inCurrent:true}]};break;
 case 'admin.directory':data={people:[{name:'<script>literal</script>',email:'synthetic@example.test',status:'verified_active',roles:{Admin:'Admin'}}]};break;
 default:throw Error('Unexpected mock route');
 }
 return reply(route,{ok:true,requestId:body.requestId,data});
});
async function check(name,fn){try{await fn();results.push({name,status:'PASS'})}catch(e){results.push({name,status:'FAIL',error:e.message});throw e}}
async function signIn(){await page.goto('http://127.0.0.1:4173/staging/v2-admin-login/');await page.getByRole('button',{name:'Send sign-in code',exact:true}).click();await page.getByLabel('32-character sign-in code').fill('Z'.repeat(32));await page.getByRole('button',{name:'Verify and sign in',exact:true}).click();await page.getByText('Authenticated: registered V2 Admin account',{exact:true}).waitFor()}
async function openPreview(workspace='D&D Vault'){await page.getByRole('button',{name:workspace,exact:true}).click();await page.getByRole('button',{name:'Open V2 storage preview',exact:true}).click();return page.frameLocator('iframe[title="V2 workspace staging preview"]')}
let frame;
try{
 await check('mock sign-in uses only intercepted requests',signIn);
 await check('session remains out of browser storage/globals',async()=>assert.deepEqual(await page.evaluate(()=>({local:localStorage.length,session:sessionStorage.length,token:typeof window.token,service:typeof window.V2_WORKSPACE_SERVICE})),{local:0,session:0,token:'undefined',service:'undefined'}));
 frame=await openPreview();await frame.getByRole('button',{name:'New character',exact:true}).waitFor();
 await check('gateway capabilities through private message port',async()=>{assert(counts('workspace.capabilities')===1);assert(await frame.getByRole('button',{name:'New character',exact:true}).isEnabled())});
 await frame.getByRole('button',{name:'New character',exact:true}).click();
 await check('character fields have accessible labels',async()=>{await frame.getByLabel('Character name',{exact:true}).fill('Synthetic Bard');await frame.getByLabel('Level',{exact:true}).fill('2')});
 await frame.getByRole('tab',{name:'notes',exact:true}).click();await frame.getByLabel('Character notes',{exact:true}).fill('Synthetic notes');
 await frame.getByRole('button',{name:'Save character',exact:true}).click();await frame.getByText('Saved version 1.',{exact:true}).waitFor();
 await check('create adopts server ID and version',async()=>assert.equal(counts('dnd.create'),1));
 await check('save retains selected tab and notes',async()=>{assert.equal(await frame.getByRole('tab',{name:'notes',exact:true}).getAttribute('aria-selected'),'true');assert.equal(await frame.getByLabel('Character notes').inputValue(),'Synthetic notes')});
 await frame.getByLabel('Character name',{exact:true}).fill('Synthetic Bard II');await frame.getByRole('button',{name:'Save character',exact:true}).click();await frame.getByText('Saved version 2.',{exact:true}).waitFor();
 await check('second save updates existing record once',async()=>{assert.equal(counts('dnd.create'),1);assert.equal(counts('dnd.update'),1);assert.equal(requests.find(r=>r.action==='dnd.update').params.version,1)});
 await check('successful writes use distinct transaction IDs',async()=>assert.notEqual(requests.find(r=>r.action==='dnd.create').requestId,requests.find(r=>r.action==='dnd.update').requestId));
 await check('tab keyboard navigation works',async()=>{await frame.getByRole('tab',{name:'notes',exact:true}).press('Home');assert.equal(await frame.getByRole('tab',{name:'stats',exact:true}).getAttribute('aria-selected'),'true')});
 await frame.getByRole('button',{name:'Archive character',exact:true}).click();await frame.getByRole('button',{name:'Undo archive',exact:true}).waitFor();await frame.getByRole('button',{name:'Undo archive',exact:true}).click();await frame.getByRole('button',{name:'Open Synthetic Bard II',exact:true}).waitFor();
 await check('archive and undo honor current version',async()=>{assert.equal(character.version,4);assert.equal(character.deleted,false)});
 let release;holdRead=new Promise(resolve=>release=resolve);await frame.getByRole('button',{name:'Open Synthetic Bard II',exact:true}).click();await frame.getByRole('button',{name:'Preferences',exact:true}).click();await frame.getByRole('heading',{name:'Appearance preferences',exact:true}).waitFor();release();holdRead=null;
 await check('late character response cannot replace selected page',async()=>{await frame.getByRole('heading',{name:'Appearance preferences',exact:true}).waitFor();assert.equal(await frame.getByRole('heading',{name:'Edit character',exact:true}).count(),0)});
 await frame.getByRole('button',{name:'Birthdays',exact:true}).click();await frame.getByRole('button',{name:'Open questions',exact:true}).waitFor();
 await check('creator excluded from own survey form',async()=>assert.equal(await frame.getByText('Your own survey is complete. You cannot read or submit its questions.',{exact:true}).count(),1));
 await frame.getByRole('button',{name:'Open questions',exact:true}).click();await frame.getByLabel('<img src=x onerror=alert(1)>',{exact:true}).fill('=1+1');
 await check('question rendered as literal text',async()=>assert.equal(await frame.locator('img').count(),0));
 await frame.getByRole('button',{name:'Save answer',exact:true}).click();await frame.getByText('Progress: 50%',{exact:true}).waitFor();
 await check('formula-looking answer preserved in request',async()=>assert.equal(requests.find(r=>r.action==='birthdays.answer.save').params.answer,'=1+1'));
 await frame.getByRole('button',{name:'Open questions',exact:true}).click();await check('repeated open does not duplicate questions',async()=>assert.equal(await frame.getByRole('button',{name:'Save answer',exact:true}).count(),1));
 await frame.getByRole('button',{name:'Admin Directory',exact:true}).click();await frame.getByRole('cell',{name:'<script>literal</script>',exact:true}).waitFor();
 await check('directory status filters use real enum values',async()=>{await frame.getByLabel('Account status',{exact:true}).selectOption('pending_or_inactive');assert.equal(await frame.getByRole('cell',{name:'synthetic@example.test',exact:true}).count(),0);await frame.getByLabel('Account status',{exact:true}).selectOption('verified_active');assert.equal(await frame.getByRole('cell',{name:'synthetic@example.test',exact:true}).count(),1)});
 for(const width of [1280,390]){
  await page.setViewportSize({width,height:1000});
  await check('no horizontal viewport overflow '+width,async()=>{assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));const child=page.frames().find(f=>f.url().includes('workspaces.html'));assert(await child.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),JSON.stringify(await child.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth,offenders:[...document.querySelectorAll('body *')].filter(e=>{const r=e.getBoundingClientRect();return r.width>0&&r.right>innerWidth+1}).slice(0,8).map(e=>({tag:e.tagName,class:e.className,width:e.getBoundingClientRect().width}))}))))});
  await page.screenshot({path:`${artifacts}/workspace-${width}.png`,fullPage:true});
 }
 await page.setViewportSize({width:1280,height:1000});readOnly=true;frame=await openPreview();await frame.getByRole('button',{name:'New character',exact:true}).waitFor();
 await check('read-only capabilities disable create',async()=>assert.equal(await frame.getByRole('button',{name:'New character',exact:true}).isEnabled(),false));
 let releaseLegacy;holdLegacy=new Promise(resolve=>releaseLegacy=resolve);await frame.getByRole('button',{name:'Legacy Site',exact:true}).click();await page.getByRole('button',{name:'Sign out',exact:true}).click();releaseLegacy();holdLegacy=null;
 await check('logout removes private iframe and late data',async()=>{await page.getByRole('button',{name:'Send sign-in code',exact:true}).waitFor();assert.equal(await page.locator('iframe').count(),0);assert.equal(await page.locator('#directoryResults').innerText(),'')});
 await signIn();disabled=true;frame=await openPreview();await frame.getByText('The staging gateway is unavailable or disabled.',{exact:true}).waitFor();
 await check('disabled gateway never fabricates capabilities',async()=>assert.equal(await frame.getByRole('button',{name:'D&D Vault',exact:true}).isEnabled(),false));
 disabled=false;unauthenticated=true;frame=await openPreview();
 await check('gateway401 clears entire parent session',async()=>{await page.getByRole('button',{name:'Send sign-in code',exact:true}).waitFor();assert.equal(await page.locator('iframe').count(),0)});
 await check('no uncaught browser exceptions',async()=>assert.deepEqual(errors,[]));
}catch(e){if(results.at(-1)?.status!=='FAIL')results.push({name:'Browser scenario completion',status:'FAIL',error:e.message});await page.screenshot({path:`${artifacts}/failure.png`,fullPage:true});process.exitCode=1}
finally{await browser.close();fs.writeFileSync(`${artifacts}/results.json`,JSON.stringify({environment:'Chromium; local site; every auth/Worker request intercepted; synthetic data only',results},null,2));console.log('GPV2_BROWSER_RESULTS',JSON.stringify(results));console.log('GPV2_BROWSER_SUMMARY',JSON.stringify({pass:results.filter(r=>r.status==='PASS').length,fail:results.filter(r=>r.status==='FAIL').length}));}
