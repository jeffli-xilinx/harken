'use strict';
// Mocked MediaRecorder/getUserMedia and HTTP only; never accesses a device/cloud.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert=require('node:assert/strict'), fs=require('node:fs'), path=require('node:path'), http=require('node:http'), os=require('node:os');
(async()=>{
  const server=http.createServer((req,res)=>{
    const name=req.url==='/'?'index.html':req.url.slice(1);
    if(!['index.html','app.js','style.css','vendor/marked.js','vendor/purify.js'].includes(name)) return res.writeHead(404).end();
    res.setHeader('Content-Type',name.endsWith('.js')?'application/javascript':name.endsWith('.css')?'text/css':'text/html');
    res.end(fs.readFileSync(path.resolve(__dirname,'../ui',name)));
  });
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const home=fs.mkdtempSync(path.join(os.tmpdir(),'harken-dictation-'));
  const browser=await chromium.launch({executablePath:process.env.CHROME_BIN||'/usr/bin/google-chrome',headless:true,args:['--no-sandbox'],env:{...process.env,HOME:home}});
  try{
    const page=await browser.newPage(), calls=[], errors=[];
    let delayResponse=false, releaseResponse;
    page.on('pageerror',e=>errors.push(e.message));
    await page.addInitScript(()=>{
      window.micStops=0;
      Object.defineProperty(navigator.mediaDevices,'getUserMedia',{value:async()=>{
        if(window.deferMic) await new Promise(resolve=>window.resolveMic=resolve);
        return {getTracks:()=>[{stop(){window.micStops++;}}]};
      }});
      window.MediaRecorder=class {
        static isTypeSupported(){return true;}
        start(){this.state='recording';}
        stop(){this.state='inactive';this.ondataavailable({data:new Blob(['synthetic-audio'])});setTimeout(()=>this.onstop(),0);}
      };
    });
    await page.route('**/api/**',async route=>{
      if (new URL(route.request().url()).pathname === '/api/health') return route.fulfill({json:{status:'ok',mode:'read-only',server_version:'0.2.2',protocol_version:1}});
      const req=route.request(), url=new URL(req.url());let data;
      if(req.method()==='POST'){
        assert.equal(url.pathname,'/api/dictation');const p=req.postDataJSON();calls.push(p);
        if(delayResponse) await new Promise(resolve=>releaseResponse=resolve);
        data={provider:p.provider,model:'fixture',context:p.context,text:p.context?'Hints transcript':'Raw transcript'};
      } else if(url.pathname==='/api/dictation/providers') data={providers:[{id:'local',model:'CPU int8',configured:true,local:true,has_cost:false},{id:'openai',model:'fixture',configured:true},{id:'deepgram',model:'fixture',configured:true}]};
      else if(url.pathname==='/api/threads') data={send_enabled:true,threads:[{id:'a'.repeat(64),title:'Dictation fixture',project:'/fixture',server:'fixture',cli:'claude',status:'idle'}]};
      else if(url.pathname==='/api/submission') data={submission:null};
      else data={messages:[],notice:'Synthetic'};
      await route.fulfill({json:data});
    });
    const native = process.env.HARKEN_TEST_NATIVE === '1';
    if (native) {
      await page.route('**/api/**', route => {
      if (new URL(route.request().url()).pathname === '/api/health') return route.fulfill({json:{status:'ok',mode:'read-only',server_version:'0.2.2',protocol_version:1}}); throw new Error('Native voice must not use frontend HTTP: ' + route.request().url()); });
      await page.exposeFunction('nativeFixture', async (command, args) => {
        if (command === 'app_info') return {version:'0.2.2',protocol_version:1};
        if (command === 'get_json' && args.path === '/api/health') return {server_version:'0.2.2',protocol_version:1};
        if (command === 'connect' || command === 'disconnect') return null;
        if (command === 'dictation_transcribe') {
          calls.push(args.payload);
          if (delayResponse) await new Promise(resolve=>releaseResponse=resolve);
          return {provider:args.payload.provider, model:'fixture', text:args.payload.context?'Hints transcript':'Raw transcript'};
        }
        assert.equal(command, 'get_json');
        if (args.path === '/api/dictation/providers') return {providers:[{id:'local',model:'CPU int8',configured:true,local:true,has_cost:false},{id:'deepgram',model:'fixture',configured:true}]};
        if (args.path === '/api/threads') return {send_enabled:true,threads:[{id:'a'.repeat(64),title:'Dictation fixture',project:'/fixture',server:'fixture',cli:'claude',status:'idle'}]};
        if (args.path.startsWith('/api/submission')) return {submission:null};
        return {messages:[],notice:'Synthetic',items:[]};
      });
      await page.addInitScript(()=>{
        window.__TAURI__={core:{invoke:(command,args)=>window.nativeFixture(command,args)}};
        window.spoken=[];
        Object.defineProperty(window,'speechSynthesis',{value:{getVoices:()=>[{localService:true,lang:'en-US'}],cancel(){},speak(u){window.spoken.push(u.text);}}});
        window.SpeechSynthesisUtterance=class {constructor(text){this.text=text;}};
      });
    }
    await page.goto(`http://127.0.0.1:${server.address().port}/#token=synthetic`);
    if (native) {
      await page.locator('#ssh-target').fill('fixture');
      await page.locator('#server-token').fill('synthetic');
      await page.locator('#connect-button').click();
    }
    await page.locator('button.thread').filter({hasText:'Dictation fixture'}).click();
    if (!(await page.locator('#settings-dialog').isVisible())) await page.locator('#settings-trigger').click();
    await page.locator('#dictation').evaluate(el=>el.open=true);
    await page.locator('#settings-close').click();
    await page.locator('#dict-record').click();
    assert.equal(calls.length,0);
    assert.equal(await page.locator('#dict-consent').count(),0);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(50);
    assert.equal(calls.length,0);
    await page.keyboard.press('Control+Shift+D');
    await page.getByRole('button',{name:'Stop recording and transcribe',exact:true}).click();
    await page.waitForFunction(()=>document.getElementById('dict-status').textContent.includes('Transcript added'));
    assert.equal(calls.length,1);
    assert.equal(await page.locator('#prompt').inputValue(),'Raw transcript');
    await page.locator('#prompt').fill('');
    await page.locator('#dict-results').evaluate(e=>e.replaceChildren());
    calls.length=0;
    if (!(await page.locator('#settings-dialog').isVisible())) await page.locator('#settings-trigger').click();
    assert(!(await page.locator('#dict-compare').isDisabled()));
    assert.equal(await page.locator('#dict-provider').inputValue(),'local');
    assert((await page.locator('#dict-compare').textContent()).includes('local runs'));
    assert((await page.locator('#dict-privacy').textContent()).includes('no cloud audio upload'));
    await page.locator('#dict-vocab').fill('Harken');
    await page.locator('#dict-compare').click();
    await page.waitForFunction(()=>document.querySelectorAll('#dict-results section').length===2);
    assert.equal(calls.length,2);assert.equal(calls[0].audio_base64,calls[1].audio_base64);
    assert.equal(calls[0].context,false);assert.equal(calls[0].vocabulary,'');assert.equal(calls[1].context,true);assert.equal(calls[1].vocabulary,'Harken');
    await page.locator('#dict-results button').first().click();
    assert.equal(await page.locator('#prompt').inputValue(),'Raw transcript');assert.equal(calls.length,2);
    assert.equal(calls[0].provider,'local');
    await page.locator('#dict-provider').selectOption('deepgram');
    assert(!(await page.locator('#dict-transcribe').isDisabled()));
    assert((await page.locator('#dict-transcribe').textContent()).includes('paid call'));
    await page.locator('#dict-transcribe').click();
    await page.waitForFunction(()=>document.querySelectorAll('#dict-results section').length===3);
    assert.equal(calls[2].audio_base64,calls[0].audio_base64);assert.equal(calls[2].provider,'deepgram');
    await page.locator('#dict-delete').click();assert.equal(await page.locator('#dict-results section').count(),0);
    assert(await page.locator('#dict-transcribe').isDisabled());assert(await page.evaluate(()=>window.micStops>0));
    await page.locator('#dict-provider').selectOption('local');
    assert.equal(calls.length,3); // Selecting a provider alone makes no requests.
    await page.locator('#settings-close').click();
    await page.evaluate(()=>window.deferMic=true);
    await page.keyboard.press('Control+Shift+D');
    await page.waitForFunction(()=>Boolean(window.resolveMic));
    await page.keyboard.press('Escape');
    await page.evaluate(()=>{window.deferMic=false;window.resolveMic();});
    await page.waitForTimeout(50);
    assert.equal(calls.length,3);
    assert.equal(await page.locator('#dict-record').getAttribute('aria-label'),'Start dictation');
    await page.keyboard.press('Control+Shift+D');
    await page.evaluate(()=>{ selected='b'.repeat(64); });
    await page.keyboard.press('Control+Shift+D');
    await page.waitForFunction(()=>document.querySelectorAll('#dict-results section').length===1);
    assert.equal(await page.locator('#prompt').inputValue(),'Raw transcript');
    assert.equal(calls.length,4);
    await page.evaluate(()=>{ selected='a'.repeat(64); });
    if (!(await page.locator('#settings-dialog').isVisible())) await page.locator('#settings-trigger').click();
    await page.locator('#dict-delete').click();
    await page.locator('#settings-close').click();
    await page.keyboard.press('Control+Shift+D');
    await page.screenshot({path:path.join(process.env.SCREENSHOT_DIR || home, 'harken-dictation-recording.png')});
    await page.keyboard.press('Escape');
    await page.waitForTimeout(30);
    delayResponse=true;
    await page.keyboard.press('Control+Shift+D');
    await page.keyboard.press('Control+Shift+D');
    while(!releaseResponse) await new Promise(resolve=>setTimeout(resolve,10));
    if (!(await page.locator('#settings-dialog').isVisible())) await page.locator('#settings-trigger').click();
    await page.locator('#dictation').evaluate(el=>el.open=true);
    await page.locator('#dict-delete').click();
    releaseResponse();
    await page.waitForTimeout(100);
    assert.equal(await page.locator('#dict-results section').count(),0);
    assert.equal(await page.locator('#prompt').inputValue(),'Raw transcript');
    if (native) {
      if (await page.locator('#settings-dialog').isVisible()) await page.locator('#settings-close').click();
      assert.equal(await page.evaluate(()=>speakText('Synthetic native readback')),true);
      assert.deepEqual(await page.evaluate(()=>window.spoken),['Synthetic native readback']);
      await page.locator('#speech-stop').click();
    }
    assert.deepEqual(errors,[]);
    console.log('Mocked dictation ' + (native ? 'native IPC/readback' : 'browser') + ' tests passed');
  }finally{await browser.close();server.close();fs.rmSync(home,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
