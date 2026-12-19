'use strict';
// Synthetic legacy/current transcript responses only; never executes commands.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert=require('node:assert/strict'), fs=require('node:fs'), path=require('node:path'), http=require('node:http'), os=require('node:os');
const root=path.resolve(__dirname,'../ui'), thread='a'.repeat(64);
const envelope='<command-name>/clear</command-name> <command-message>clear</command-message> <command-args></command-args>';
async function scenario(browser,base,native,mobile){
 const page=await browser.newPage({viewport:mobile?{width:390,height:844}:{width:1280,height:900}});
 const errors=[],mutations=[];
 let messages=[{id:'raw-clear',role:'user',text:envelope}], submission=null, contextClear=null;
 page.on('pageerror',e=>errors.push(e.message));
 const response=url=>{
  const p=new URL(url,base).pathname;
  if(p==='/api/health')return{status:'ok',server_version:'0.2.2',protocol_version:1};
  if(p==='/api/threads')return{send_enabled:true,threads:[{id:thread,title:'Command fixture',project:'/fixture',server:'fixture',cli:'claude',status:'idle'}]};
  if(p==='/api/submission')return{submission,context_clear:contextClear};
  if(p==='/api/dictation/providers')return{providers:[]};
  if(p==='/api/models')return{options:[]};
  return{messages};
 };
 if(native){
  await page.exposeFunction('fixtureInvoke',async(command,args)=>{if(command==='native_stt_status'||command==='native_voices')throw Error('Native dictation and voices are outside this fixture');
   if(command==='app_info')return{version:'0.2.2',protocol_version:1};
   if(command==='connect')return{};
   if(command==='get_json')return response(args.path);
   mutations.push(command);throw Error('Unexpected mutation');
  });
  await page.addInitScript(()=>{window.__TAURI__={core:{invoke:(command,args)=>window.fixtureInvoke(command,args)}};});
 }
 await page.route('**/api/**',route=>{
  if(route.request().method()!=='GET'){mutations.push(route.request().url());return route.fulfill({status:400,json:{error:'No command expected'}});}
  return route.fulfill({json:response(route.request().url())});
 });
 await page.goto(base+'/#token=fixture');
 if(native){await page.locator('#ssh-target').fill('fixture.example');await page.locator('#server-token').fill('fixture');await page.locator('#connect-button').click();}
 if(mobile)await page.locator('#sidebar-toggle').click();
 await page.locator('button.thread').filter({hasText:'Command fixture'}).click();
 await page.locator('.command-event').waitFor();
 assert.equal(await page.locator('.command-event').textContent(),'/clear');
 assert.equal(await page.locator('#messages').textContent().then(t=>t.includes('<command-name>')),false);
 assert.equal(await page.locator('#messages article.user').count(),0);
 await page.evaluate(envelope=>{
  const history=visibleHistory.get(scope()+':'+selected);
  history.set('cached',{id:'cached',role:'user',text:envelope});
 },envelope);
 messages=[{id:'current-clear',role:'system',kind:'command',text:'/clear'},
  {id:'skill',role:'user',text:'<command-message>review</command-message>\n<command-name>/plugin:review</command-name>\n<command-args>file.py</command-args>'}];
 await page.waitForFunction(()=>!busy);await page.evaluate(()=>refresh());
 await page.waitForFunction(()=>!busy&&document.querySelectorAll('.command-event').length===2);
 assert.equal(await page.locator('.command-event').allTextContents().then(t=>t.some(x=>x.includes('<command-name>'))),false);
 assert((await page.locator('.command-event').allTextContents()).includes('/plugin:review file.py'));
 assert.equal(await page.locator('#messages').textContent().then(t=>t.includes('Context cleared.')),false,'Envelope does not prove completion');
 // Only complete command records normalize, not quoted examples or assistant prose.
 const quoted='Example: '+envelope;
 assert.equal(await page.evaluate(text=>normalizeTranscriptMessage({role:'user',text}).text,quoted),quoted);
 assert.equal(await page.evaluate(text=>normalizeTranscriptMessage({role:'assistant',text}).text,envelope),envelope);
 assert.equal(await page.evaluate(()=>normalizeTranscriptMessage({role:'user',text:'<command-name>/clear</command-name>'}).kind),undefined);
 const reordered='<command-message>pr</command-message> <command-name>/pr</command-name> <command-args>review https://example.com/project/pull/73</command-args>';
 const normalized=await page.evaluate(text=>normalizeTranscriptMessage({role:'user',text}),reordered);
 assert.equal(normalized.text,'/pr review https://example.com/project/pull/73');assert.equal(normalized.kind,'command');
 for(const text of ['Example: '+reordered,reordered+' extra',reordered+'<command-message>pr</command-message>',reordered.replace('</command-args>','</wrong>')]) {
   assert.equal(await page.evaluate(text=>normalizeTranscriptMessage({role:'user',text}).kind,text),undefined);
 }
 // Explicit clear lifecycle: request acknowledgment is not completion. A
 // later prompt can replace submission status before verification arrives.
 contextClear={request_id:'clear-fixture',thread,state:'context-clear-requested',command:'/clear'};
 submission=contextClear;
 await page.waitForFunction(()=>!busy);await page.evaluate(()=>refresh());
 const clear=page.locator('.command-event[data-state]');
 await clear.waitFor();
 assert.match(await clear.textContent(),/completion not yet confirmed/);
 assert.equal(await page.locator('.command-event[data-state=context-changed]').count(),0);
 submission={request_id:'later-prompt',thread,state:'observed'};
 contextClear={...contextClear,state:'context-cleared'};
 await page.waitForFunction(()=>!busy);await page.evaluate(()=>refresh());
 await page.locator('.command-event[data-state=context-changed]').waitFor();
 assert.equal(await clear.textContent(),'Conversation changed after clear request. Harken history retained; reset completion not independently verified.');
 assert.equal(await clear.getAttribute('role'),'status');
 assert.equal(await clear.isVisible(),true);
 assert.equal(await clear.count(),1,'Upgrade the same request event instead of duplicating it');
 assert.equal((await page.locator('#messages').textContent()).split('completion not yet confirmed').length-1,0);
 assert.equal((await page.locator('#messages').textContent()).includes('Context cleared.'),false);
 const coalesced=await page.evaluate(()=>{
  const raw=normalizeTranscriptMessage({id:'raw',role:'user',text:'<command-name>/clear</command-name><command-message>clear</command-message><command-args></command-args>'});
  const status={id:'clear-event-one',role:'system',kind:'command',command:'/clear',state:'context-cleared',text:'Context cleared.'};
  return [displayTranscriptMessages([raw,raw,status]).length,displayTranscriptMessages([status,raw,raw]).length,
    displayTranscriptMessages([status,{...status,id:'clear-event-two'}]).length,
    displayTranscriptMessages([raw,{id:'prompt',role:'user',text:'Next prompt'},raw]).length];
 });
 assert.deepEqual(coalesced,[1,1,2,3]);
 await page.waitForFunction(()=>!busy);await page.evaluate(()=>refresh());
 assert.equal(await clear.count(),1);
 // A temporary legacy response must not downgrade verified completion.
 contextClear={...contextClear,state:'context-clear-requested'};
 await page.waitForFunction(()=>!busy);await page.evaluate(()=>refresh());
 assert.equal(await clear.getAttribute('data-state'),'context-changed');
 assert.equal(await page.locator('.command-event[data-state=context-cleared]').count(),0);
 assert.deepEqual(mutations,[]);assert.deepEqual(errors,[]);
 await page.close();console.log('PASS: legacy/current command envelopes and cached history render clean events, without false clear confirmation ('+(native?'native bridge':mobile?'mobile':'browser')+')');
}
(async()=>{
 const server=http.createServer((req,res)=>{const name=req.url==='/'?'index.html':req.url.slice(1);if(!['index.html','app.js','style.css','vendor/marked.js','vendor/purify.js'].includes(name))return res.writeHead(404).end();res.setHeader('Content-Type',name.endsWith('.js')?'application/javascript':name.endsWith('.css')?'text/css':'text/html');res.end(fs.readFileSync(path.join(root,name)));});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'harken-command-events-'));
 const browser=await chromium.launch({executablePath:process.env.CHROME_BIN||'/usr/bin/google-chrome',headless:true,args:['--no-sandbox'],env:{...process.env,HOME:home}});
 try{const base='http://127.0.0.1:'+server.address().port;await scenario(browser,base,false,false);await scenario(browser,base,false,true);await scenario(browser,base,true,false);}
 finally{await browser.close();fs.rmSync(home,{recursive:true,force:true});await new Promise(resolve=>server.close(resolve));}
})().catch(error=>{console.error(error);process.exitCode=1;});
