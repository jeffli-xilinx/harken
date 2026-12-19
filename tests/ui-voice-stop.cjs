'use strict';
// Synthetic microphone and delayed transcription fixtures only. No live audio/CLI.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert=require('node:assert/strict'), fs=require('node:fs'), path=require('node:path'), http=require('node:http'), os=require('node:os');
const root=path.resolve(__dirname,'../ui'), thread='a'.repeat(64);
async function scenario(browser,base,native,mobile) {
 const page=await browser.newPage({viewport:mobile ? {width:390,height:844} : {width:1280,height:900}});
 const errors=[], sends=[];let calls=0, releaseResponse=null;
 page.on('pageerror',error=>errors.push(error.message));
 await page.addInitScript(()=>{
  window.micOpens=0;window.micStops=0;window.deferMic=false;window.recorderStarts=0;
  Object.defineProperty(navigator.mediaDevices,'getUserMedia',{value:async()=>{
   window.micOpens++;
   if(window.deferMic)await new Promise(resolve=>window.releaseMic=resolve);
   return {getTracks:()=>[{stop(){window.micStops++;}}]};
  }});
  window.MediaRecorder=class{static isTypeSupported(){return true;}start(){this.state='recording';window.recorderStarts++;}stop(){this.state='inactive';this.ondataavailable({data:new Blob(['fixture'])});setTimeout(()=>this.onstop(),0);}};
  window.AudioContext=class{constructor(){this.state='running';}createAnalyser(){return{fftSize:256,getByteTimeDomainData(a){a.fill(128);}};}createMediaStreamSource(){return{connect(){}};}resume(){return Promise.resolve();}close(){return Promise.resolve();}};
  window.SpeechSynthesisUtterance=class{};
  Object.defineProperty(window,'speechSynthesis',{value:{getVoices:()=>[],cancel(){},addEventListener(){}}});
 });
 function read(url){const p=new URL(url,base).pathname;
  if(p==='/api/health')return{status:'ok',server_version:'0.2.2',protocol_version:1};
  if(p==='/api/threads')return{send_enabled:true,threads:[{id:thread,title:'Stop fixture',project:'/fixture',server:'fixture',cli:'claude',status:'idle'}]};
  if(p==='/api/dictation/providers')return{providers:[{id:'local',local:true,configured:true,has_cost:false,model:'fixture'}]};
  if(p==='/api/submission')return{submission:null};
  if(p==='/api/models')return{options:[]};
  return{messages:[]};
 }
 if(native){
  await page.exposeFunction('fixtureInvoke',async(command,args)=>{if(command==='native_stt_status'||command==='native_voices')throw Error('Native dictation and voices are outside this fixture');
   if(command==='app_info')return{version:'0.2.2',protocol_version:1};
   if(command==='connect')return{};
   if(command==='get_json')return read(args.path);
   if(command==='dictation_transcribe'){calls++;await new Promise(resolve=>releaseResponse=resolve);return{provider:'local',model:'fixture',text:'submit message'};}
   sends.push(command);throw Error('Unexpected native mutation');
  });
  await page.addInitScript(()=>{window.__TAURI__={core:{invoke:(command,args)=>window.fixtureInvoke(command,args)}};});
 }
 await page.route('**/api/**',async route=>{
  const request=route.request(),p=new URL(request.url()).pathname;
  if(request.method()==='GET')return route.fulfill({json:read(request.url())});
  if(p==='/api/dictation'){calls++;await new Promise(resolve=>releaseResponse=resolve);return route.fulfill({json:{provider:'local',model:'fixture',text:'submit message'}}).catch(()=>{});}
  sends.push(p);return route.fulfill({status:400,json:{error:'Unexpected mutation'}});
 });
 await page.goto(base+'/#token=fixture');
 if(native){await page.locator('#ssh-target').fill('fixture.example');await page.locator('#server-token').fill('fixture');await page.locator('#connect-button').click();}
 if(mobile)await page.locator('#sidebar-toggle').click();
 await page.locator('button.thread').filter({hasText:'Stop fixture'}).click();
 await page.waitForFunction(()=>dictProviders.length>0&&statusReady.has(selected));
 await page.locator('#prompt').fill('Preserved draft');
 async function start(){
  if(mobile)await page.locator('#mobile-tools-trigger').click();
  await page.locator('#handsfree').click();
  if(mobile&&await page.locator('#mobile-tools-dialog').isVisible())await page.locator('#mobile-tools-close').click();
 }
 async function stopped(){
  await page.waitForFunction(()=>!handsfree&&!dictStarting&&!dictRecorder&&!dictPending);
  assert.equal(await page.locator('#handsfree').getAttribute('aria-pressed'),'false');
  assert.equal(await page.locator('#recording-progress').isVisible(),false);
  assert.equal(await page.locator('#dict-record').getAttribute('aria-label'),'Start dictation');
  assert.equal(await page.locator('#prompt').inputValue(),'Preserved draft');
  const opens=await page.evaluate(()=>window.micOpens);
  await page.waitForTimeout(450);
  assert.equal(await page.evaluate(()=>window.micOpens),opens,'Stopping must cancel all restart paths');
 }
 // Visible composer Stop must end the loop, not transcribe/restart its clip.
 await start();await page.waitForFunction(()=>dictRecorder?.state==='recording');
 await page.getByRole('button',{name:'Stop hands-free',exact:true}).click();
 await stopped();assert.equal(calls,0);
 // Stop remains clickable during an unresolved microphone permission request.
 await page.evaluate(()=>window.deferMic=true);await start();
 await page.waitForFunction(()=>dictStarting&&Boolean(window.releaseMic));
 assert.equal(await page.locator('#dict-record').isEnabled(),true);
 const started=await page.evaluate(()=>window.recorderStarts);
 await page.locator('#dict-record').click();
 assert.equal(await page.evaluate(()=>handsfree),false);
 await page.evaluate(()=>{window.deferMic=false;window.releaseMic();});
 await stopped();assert.equal(await page.evaluate(()=>window.recorderStarts),started);assert.equal(calls,0);
 // Stop during transcription invalidates even a late native command result.
 await start();await page.waitForFunction(()=>dictRecorder?.state==='recording');
 await page.evaluate(()=>{vadVoice=150;dictStop();});
 await page.waitForFunction(()=>dictPending);
 while(!releaseResponse)await new Promise(resolve=>setTimeout(resolve,10));
 assert.equal(await page.locator('#dict-record').isEnabled(),true);
 await page.locator('#dict-record').click();
 assert.equal(await page.evaluate(()=>handsfree),false);
 if(native)assert.equal(await page.locator('#dict-record').getAttribute('aria-label'),'Voice stopped; finishing cancellation');
 releaseResponse();releaseResponse=null;
 await stopped();assert.equal(await page.locator('#dict-results section').count(),0);
 // Explicit mode toggle off also works during capture (phone More menu included).
 await start();await page.waitForFunction(()=>dictRecorder?.state==='recording');
 if(mobile)await page.locator('#mobile-tools-trigger').click();
 await page.locator('#handsfree').click();
 if(mobile&&await page.locator('#mobile-tools-dialog').isVisible())await page.locator('#mobile-tools-close').click();
 await stopped();assert(await page.evaluate(()=>window.micStops>0));
 assert.equal(calls,1);assert.deepEqual(sends,[]);assert.deepEqual(errors,[]);
 await page.close();console.log('PASS: Stop ends hands-free during recording, permission startup, delayed transcription and mode toggle ('+(native?'native bridge':mobile?'mobile':'browser')+')');
}
(async()=>{
 const server=http.createServer((req,res)=>{const name=req.url==='/'?'index.html':req.url.slice(1);if(!['index.html','app.js','style.css','vendor/marked.js','vendor/purify.js'].includes(name))return res.writeHead(404).end();res.setHeader('Content-Type',name.endsWith('.js')?'application/javascript':name.endsWith('.css')?'text/css':'text/html');res.end(fs.readFileSync(path.join(root,name)));});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'harken-voice-stop-'));
 const browser=await chromium.launch({executablePath:process.env.CHROME_BIN||'/usr/bin/google-chrome',headless:true,args:['--no-sandbox'],env:{...process.env,HOME:home}});
 try{const base='http://127.0.0.1:'+server.address().port;await scenario(browser,base,false,false);await scenario(browser,base,false,true);await scenario(browser,base,true,false);}
 finally{await browser.close();fs.rmSync(home,{recursive:true,force:true});await new Promise(resolve=>server.close(resolve));}
})().catch(error=>{console.error(error);process.exitCode=1;});
