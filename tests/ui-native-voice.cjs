'use strict';
// Desktop-app native system voices (Enhanced/Premium voices the web view cannot list). Synthetic bridge only: the
// native commands are faked, so nothing is spoken and no provider is contacted.
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), http = require('node:http'), os = require('node:os');
const root = path.resolve(__dirname, '../ui'), thread = 'b'.repeat(64);
(async () => {
  const server = http.createServer((req,res) => {
    const name = req.url === '/' ? 'index.html' : req.url.slice(1);
    if (!['index.html','app.js','style.css','vendor/marked.js','vendor/purify.js'].includes(name)) return res.writeHead(404).end();
    res.setHeader('Content-Type',name.endsWith('.js') ? 'application/javascript' : name.endsWith('.css') ? 'text/css' : 'text/html');
    res.end(fs.readFileSync(path.join(root,name)));
  });
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  const home = fs.mkdtempSync(path.join(os.tmpdir(),'harken-native-voice-'));
  const browser = await chromium.launch({executablePath:process.env.CHROME_BIN || '/usr/bin/google-chrome',headless:true,args:['--no-sandbox'],env:{...process.env,HOME:home}});
  try {
    const context = await browser.newContext(), errors = [], speakCalls = [], other = [];
    let stops = 0, release = null, hold = false, fail = false;
    const voices = [{name:'Albert',lang:'en-US'},{name:'Samantha',lang:'en-US'},{name:'Nathan (Enhanced)',lang:'en-US'},{name:'Bad News',lang:'en-US'},{name:'Ava (Premium)',lang:'en-US'}];
    const fixture = url => {
      const endpoint = new URL(url, 'http://x').pathname;
      if (endpoint === '/api/health') return {status:'ok',server_version:'0.2.2',protocol_version:1};
      if (endpoint === '/api/threads') return {send_enabled:true,threads:[{id:thread,title:'Voice fixture',project:'/fixture',server:'fixture',cli:'claude',status:'idle'}]};
      if (endpoint === '/api/submission') return {submission:null};
      if (endpoint === '/api/models') return {options:[]};
      if (endpoint === '/api/dictation/providers') return {providers:[{id:'local',configured:true,local:true,has_cost:false,model:'fixture'}]};
      if (endpoint === '/api/messages') return {messages:[{id:'old',role:'assistant',text:'Historical'}]};
      throw Error('Unexpected fixture path ' + endpoint);
    };
    await context.exposeFunction('fixtureInvoke', async (command,args) => {
      if (command === 'native_stt_status') throw Error('Native dictation is outside this fixture');
      if (command === 'app_info') return {version:'0.2.2',protocol_version:1};
      if (command === 'connect') return {};
      if (command === 'get_json') return fixture(args.path);
      if (command === 'native_voices') return {voices};
      if (command === 'native_speak') {
        speakCalls.push(args);
        if (fail) throw Error('say failed');
        if (hold) return new Promise(resolve => {release = () => resolve({stopped:true,ok:true});});
        return {stopped:false,ok:true};
      }
      if (command === 'native_speak_stop') {stops++; release?.(); return null;}
      other.push(command); throw Error('Unexpected native command ' + command);
    });
    await context.addInitScript(() => {
      window.__TAURI__ = {core:{invoke:(command,args) => window.fixtureInvoke(command,args)}};
      window.webSpoken = [];
      window.SpeechSynthesisUtterance = class {constructor(text) {this.text = text;}};
      Object.defineProperty(window,'speechSynthesis',{value:{getVoices:() => [{localService:true,lang:'en-US',voiceURI:'web-basic',name:'Web Basic'}],cancel(){},speak(u){window.webSpoken.push(u.text);setTimeout(() => u.onend && u.onend(),20);},addEventListener(){}}});
    });
    await context.route('**/api/**', async route => {
      const request = route.request();
      if (request.method() !== 'GET') {other.push(request.url()); return route.fulfill({status:400,json:{error:'Unexpected mutation'}});}
      await route.fulfill({json:fixture(request.url())});
    });
    const page = await context.newPage(); page.on('pageerror', error => errors.push(error.message));
    await page.goto('http://127.0.0.1:' + server.address().port + '/#token=fixture');
    await page.locator('#ssh-target').fill('fixture.example'); await page.locator('#server-token').fill('fixture');
    await page.locator('#connect-button').click();
    await page.locator('button.thread').filter({hasText:'Voice fixture'}).click();
    await page.waitForFunction(() => dictProviders.length > 0 && nativeVoiceList.length === 5);
    const options = () => page.locator('#speech-voice option').evaluateAll(nodes => nodes.map(node => node.value));
    // Enhanced/Premium voices first, novelty voices last; the system list replaces the web view's basic list.
    assert.deepEqual(await options(), ['native:Ava (Premium)','native:Nathan (Enhanced)','native:Samantha','native:Albert','native:Bad News']);
    assert.equal(await page.locator('#speech-voice').inputValue(), 'native:Ava (Premium)');
    // Read-back uses the default native voice through the bridge, not the web view.
    await page.evaluate(() => speakText('Read this reply.'));
    await page.waitForFunction(() => !speaking);
    assert.deepEqual(speakCalls.at(-1), {voice:'Ava (Premium)',text:'Read this reply.'});
    assert.deepEqual(await page.evaluate(() => window.webSpoken), []);
    // The picker lives in Voice settings.
    await page.locator('#settings-trigger').click();
    if (!await page.locator('#dictation').evaluate(node => node.open)) await page.locator('#dictation summary').click();
    // Choosing a voice is remembered and used by Play sample.
    await page.locator('#speech-voice').selectOption('native:Nathan (Enhanced)');
    assert.equal(await page.evaluate(() => localStorage.getItem('harken.localVoice')), 'native:Nathan (Enhanced)');
    await page.locator('#voice-sample').click();
    await page.waitForFunction(() => !sampling);
    assert.equal(speakCalls.at(-1).voice, 'Nathan (Enhanced)'); assert.match(speakCalls.at(-1).text, /sample/);
    // Stop ends a long native speech through the bridge.
    hold = true; const before = stops;
    await page.evaluate(() => speakText('A long reply that keeps going.'));
    await page.waitForFunction(() => speaking);
    await page.evaluate(() => document.getElementById('speech-stop').click());
    await page.waitForFunction(() => !speaking);
    assert(stops > before, 'native_speak_stop was not called');
    hold = false;
    // If the system voice fails, the basic web voice takes over.
    fail = true;
    await page.evaluate(() => speakText('Fallback text.'));
    await page.waitForFunction(() => window.webSpoken.length === 1);
    assert.deepEqual(await page.evaluate(() => window.webSpoken), ['Fallback text.']);
    assert.deepEqual(other, []); assert.deepEqual(errors, []);
    console.log('PASS: native system voices are listed, ranked, spoken, sampled, stopped and fall back (desktop bridge)');
  } finally {await browser.close(); fs.rmSync(home,{recursive:true,force:true}); await new Promise(resolve => server.close(resolve));}
})().catch(error => {console.error(error);process.exitCode=1;});
