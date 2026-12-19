'use strict';
// Gateway read-back failure with no local voice must not strand hands-free. Synthetic browser/media/HTTP only; never
// records, speaks or contacts a provider.
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict'), http = require('node:http'), fs = require('node:fs'), path = require('node:path'), os = require('node:os');
(async () => {
 const server = http.createServer((req,res) => { const name = req.url === '/' ? 'index.html' : req.url.slice(1); if (!['index.html','app.js','style.css','vendor/marked.js','vendor/purify.js'].includes(name)) return res.writeHead(404).end(); res.setHeader('Content-Type',name.endsWith('.js')?'application/javascript':name.endsWith('.css')?'text/css':'text/html'); res.end(fs.readFileSync(path.resolve(__dirname,'../ui',name))); });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const home = fs.mkdtempSync(path.join(os.tmpdir(), 'harken-gateway-readback-'));
 const browser = await chromium.launch({executablePath:process.env.CHROME_BIN || '/usr/bin/google-chrome',headless:true,args:['--no-sandbox'],env:{...process.env,HOME:home}});
 try {
 const page = await browser.newPage(), errors=[], speech=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.addInitScript(()=>{
  localStorage.setItem('harken.speechEngine','gateway');
  window.starts=0; window.spoken=[];
  Object.defineProperty(navigator.mediaDevices,'getUserMedia',{value:async()=>({getTracks:()=>[{stop(){}}]})});
  window.MediaRecorder=class { static isTypeSupported(){return true;} start(){this.state='recording';window.starts++;} stop(){this.state='inactive';this.ondataavailable({data:new Blob(['synthetic'])});setTimeout(()=>this.onstop(),0);} };
  window.AudioContext=class {constructor(){this.state='running';}createAnalyser(){return {fftSize:256,getByteTimeDomainData(a){a.fill(128+window.level);}};}createMediaStreamSource(){return {connect(){}};}resume(){return Promise.resolve();}close(){return Promise.resolve();}};
  window.SpeechSynthesisUtterance=class {constructor(text){this.text=text;}};
  // No local voice at all: speakLocal() cannot speak, so the gateway fallback has nothing to fall back to.
  Object.defineProperty(window,'speechSynthesis',{value:{getVoices:()=>[],cancel(){},speak(u){window.spoken.push(u.text);},addEventListener(){}}});
 });
 await page.route('**/api/**',async route=>{
  const req=route.request(),url=new URL(req.url());
  if (url.pathname === '/api/health') return route.fulfill({json:{status:'ok',mode:'read-only',server_version:'0.2.2',protocol_version:1}});
  if (url.pathname === '/api/speech') { speech.push(req.postDataJSON()); return route.fulfill({status:503,json:{error:'gateway down'}}); }
  let data;
  if(url.pathname==='/api/threads')data={send_enabled:true,threads:[{id:'fixture',title:'Voice fixture',project:'/fixture',server:'fixture',cli:'claude',status:'idle'}]};
  else if(url.pathname==='/api/dictation/providers')data={providers:[{id:'gateway',name:'Test gateway',configured:true,local:false,has_cost:true,handsfree:true,speech:true,voice:'alloy',voices:['alloy','coral'],model:'fixture'}]};
  else if(url.pathname==='/api/submission')data={submission:null};
  else data={messages:[{id:'old',role:'assistant',text:'Historical'}],notice:'Synthetic'};
  await route.fulfill({json:data});
 });
 await page.goto(`http://127.0.0.1:${server.address().port}/#token=fixture`);
 await page.locator('button.thread').filter({hasText:'Voice fixture'}).click();
 await page.waitForFunction(()=>document.querySelector('article'));
 await page.waitForFunction(()=>speechEngine()==='gateway');
 await page.locator('#handsfree').click();
 await page.waitForFunction(()=>dictRecorder?.state==='recording');
 const before = await page.evaluate(()=>window.starts);
 // Read-back stops the microphone, the gateway call fails, and there is no local voice to continue with.
 await page.evaluate(()=>speakText('Read this reply'));
 await page.waitForFunction(()=>!dictRecorder);
 await page.waitForFunction(count=>window.starts>count&&dictRecorder?.state==='recording',before);
 assert.equal(speech.length,1); assert.equal(speech[0].provider,'gateway'); assert.equal(speech[0].voice,'alloy');
 assert.deepEqual(await page.evaluate(()=>window.spoken),[]);
 assert.equal(await page.evaluate(()=>handsfree),true);
 assert.equal(await page.evaluate(()=>speaking),false);
 assert.deepEqual(errors,[]); console.log('PASS: gateway read-back failure without a local voice resumes hands-free');
 } finally {await browser.close();server.close();fs.rmSync(home,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
