'use strict';
// Synthetic browser/media/HTTP only; never records or contacts a provider.
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict'), http = require('node:http'), fs = require('node:fs'), path = require('node:path');
(async () => {
 const server = http.createServer((req,res) => { const name = req.url === '/' ? 'index.html' : req.url.slice(1); if (!['index.html','app.js','style.css','vendor/marked.js','vendor/purify.js'].includes(name)) return res.writeHead(404).end(); res.setHeader('Content-Type',name.endsWith('.js')?'application/javascript':name.endsWith('.css')?'text/css':'text/html'); res.end(fs.readFileSync(path.resolve(__dirname,'../ui',name))); });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox']});
 try {
 const page = await browser.newPage(), sends=[], errors=[]; let messages=[{id:'old',role:'assistant',text:'Historical'}];
 page.on('pageerror',e=>errors.push(e.message));
 await page.addInitScript(()=>{
  window.level=0; window.stops=0; window.spoken=[];
  Object.defineProperty(navigator.mediaDevices,'getUserMedia',{value:async()=>({getTracks:()=>[{stop(){window.stops++;}}]})});
  window.MediaRecorder=class { static isTypeSupported(){return true;} start(){this.state='recording';} stop(){this.state='inactive';this.ondataavailable({data:new Blob(['synthetic'])});setTimeout(()=>this.onstop(),0);} };
  window.AudioContext=class {constructor(){this.state='running';}createAnalyser(){return {fftSize:256,getByteTimeDomainData(a){a.fill(128+window.level);}};}createMediaStreamSource(){return {connect(){}};}resume(){return Promise.resolve();}close(){return Promise.resolve();}};
  window.SpeechSynthesisUtterance=class {constructor(text){this.text=text;}};
  Object.defineProperty(window,'speechSynthesis',{value:{getVoices:()=>[{localService:true,lang:'en-US'}],cancel(){},speak(u){window.spoken.push(u.text);window.utterance=u;}}});
 });
 await page.route('**/api/**',async route=>{
      if (new URL(route.request().url()).pathname === '/api/health') return route.fulfill({json:{status:'ok',mode:'read-only',server_version:'0.2.1',protocol_version:1}});const req=route.request(),url=new URL(req.url()); let data;
  if(req.method()==='POST'){
   if(url.pathname==='/api/dictation') data={provider:'local',model:'fixture',text:'VAD synthetic draft'};
   else {assert.equal(url.pathname,'/api/send');sends.push(req.postDataJSON());data={submission:{state:'observed'}};}
  }
  else if(url.pathname==='/api/threads')data={send_enabled:true,threads:[{id:'fixture',title:'Voice fixture',project:'/fixture',server:'fixture',cli:'claude',status:'idle'}]};
  else if(url.pathname==='/api/dictation/providers')data={providers:[{id:'local',configured:true,local:true,has_cost:false,model:'fixture'}]};
  else if(url.pathname==='/api/submission')data={submission:null};
  else data={messages,notice:'Synthetic'};
  await route.fulfill({json:data});
 });
 await page.goto(`http://127.0.0.1:${server.address().port}/#token=fixture`);
 await page.locator('button.thread').filter({hasText:'Voice fixture'}).click();
 await page.waitForFunction(()=>document.querySelector('article'));
 await page.locator('#settings-trigger').click();
 await page.locator('#dictation summary').click();
 await page.locator('#auto-read').check(); await page.locator('#settings-close').click(); await page.evaluate(()=>refresh());
 assert.deepEqual(await page.evaluate(()=>window.spoken),[]);
 messages.push({id:'new',role:'assistant',text:'New answer\n\n```js\nsecretCode()\n```'});
 await page.evaluate(()=>refresh()); await page.waitForFunction(()=>window.spoken.length===1);
 assert(! (await page.evaluate(()=>window.spoken[0])).includes('secretCode'));
 await page.locator('#speech-stop').click();
 await page.evaluate(() => {
   observeReadback('ordered-test', 'working', [{id:'baseline',role:'assistant',text:'Old'}]);
   observeReadback('ordered-test', 'working', [{id:'baseline',role:'assistant',text:'Old'}, {id:'progress',role:'assistant',text:'First progress'}]);
   observeReadback('ordered-test', 'idle', [{id:'baseline',role:'assistant',text:'Old'}, {id:'progress',role:'assistant',text:'First progress'}, {id:'final',role:'assistant',text:'Then final'}]);
 });
 const ordered = await page.evaluate(()=>window.spoken.at(-1));
 assert(ordered.indexOf('First progress') < ordered.indexOf('Then final'));
 await page.locator('#speech-stop').click();
 await page.locator('#handsfree').click();
 await page.waitForFunction(()=>dictRecorder?.state==='recording');
 assert.equal(await page.locator('#handsfree').getAttribute('aria-pressed'),'true');
 assert.equal(await page.locator('#handsfree svg').count(),1);
 assert.equal(await page.locator('#handsfree').textContent(),'');
 assert.equal(await page.locator('#prompt').isVisible(),false);
 assert.equal(await page.locator('#recording-progress').isVisible(),true);
 await page.evaluate(()=>voiceTranscript('First dictated line\nSecond dictated line\nThird dictated line\nFourth dictated line',voiceEpoch,selected));
 assert.equal(await page.locator('#prompt').isVisible(),true);
 assert((await page.locator('#prompt').boundingBox()).height > 60);
 await page.evaluate(()=>voiceTranscript('discard',voiceEpoch,selected));
 await page.evaluate(()=>voiceTranscript('please send it now',voiceEpoch,selected));
 assert.equal(sends.length,0); assert.equal(await page.locator('#prompt').inputValue(),'please send it now');
 await page.evaluate(()=>voiceTranscript('Send it. Send it. Send it.',voiceEpoch,selected));
 assert.equal(sends.length,0); assert.equal(await page.evaluate(()=>handsfree),false);
 assert.equal(await page.locator('#prompt').inputValue(),'please send it now');
 if (await page.locator('#settings-dialog').isVisible()) await page.locator('#settings-close').click();
 await page.locator('#handsfree').click(); await page.waitForFunction(()=>Boolean(dictRecorder));
 await page.evaluate(()=>voiceTranscript('discard!',voiceEpoch,selected)); assert.equal(await page.locator('#prompt').inputValue(),'');
 await page.evaluate(()=>{voiceTranscript('/clear',voiceEpoch,selected);voiceTranscript('send it',voiceEpoch,selected);}); assert.equal(sends.length,0);
 await page.evaluate(()=>{voiceTranscript('discard',voiceEpoch,selected);voiceTranscript('Reviewed draft',voiceEpoch,selected);voiceTranscript('SEND IT.',voiceEpoch,selected);voiceTranscript('send it',voiceEpoch,selected);});
 await page.waitForFunction(()=>!sending); assert.equal(sends.length,1);
 await page.evaluate(()=>speakText('Read this')); assert.equal(await page.evaluate(()=>speaking),true);
 await page.waitForFunction(()=>!dictRecorder); await page.evaluate(()=>window.utterance.onend());
 await page.waitForFunction(()=>dictRecorder?.state==='recording');
 await page.evaluate(()=>{speakText('Again');voiceTranscript('stop listening',voiceEpoch,selected);window.utterance.onend();});
 await page.waitForTimeout(100); assert.equal(await page.evaluate(()=>handsfree),false); assert.equal(await page.evaluate(()=>Boolean(dictRecorder)),false);
 if (await page.locator('#settings-dialog').isVisible()) await page.locator('#settings-close').click();
 await page.locator('#handsfree').click(); await page.waitForFunction(()=>Boolean(dictRecorder)); await page.keyboard.press('Escape');
 await page.waitForTimeout(100); assert.equal(await page.evaluate(()=>handsfree),false);
 await page.locator('#prompt').fill('');
 if (await page.locator('#settings-dialog').isVisible()) await page.locator('#settings-close').click();
 await page.locator('#handsfree').click(); await page.waitForFunction(()=>Boolean(dictRecorder));
 // Real detector path: silent calibration, >=300ms voiced frames, then 1500ms silence.
 await page.waitForTimeout(200); await page.evaluate(()=>window.level=3);
 await page.waitForTimeout(180); await page.evaluate(()=>window.level=0);
 await page.waitForFunction(()=>document.getElementById('prompt').value==='VAD synthetic draft');
 await page.keyboard.press('Escape'); await page.waitForTimeout(100);
 assert.equal(sends.length,1);
 assert.deepEqual(errors,[]); console.log('Synthetic hands-free browser tests passed');
 } finally {await browser.close();server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
