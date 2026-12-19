'use strict';
// Synthetic local voices, microphone and API only. No real audio or agent calls.
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), http = require('node:http'), os = require('node:os');
const root = path.resolve(__dirname, '../ui'), thread = 'a'.repeat(64);
async function scenario(browser, base, native) {
  const context = await browser.newContext();
  const errors = [], mutations = [];
  let messages = [{id:'old',role:'assistant',text:'Historical response'}];
  const fixture = url => {
    const endpoint = new URL(url, base).pathname;
    if (endpoint === '/api/health') return {status:'ok',server_version:'0.2.2',protocol_version:1};
    if (endpoint === '/api/threads') return {send_enabled:true,threads:[{id:thread,title:'Readback fixture',project:'/fixture',server:'fixture',cli:'claude',status:'idle'}]};
    if (endpoint === '/api/submission') return {submission:null};
    if (endpoint === '/api/models') return {options:[]};
    if (endpoint === '/api/dictation/providers') return {providers:[{id:'local',configured:true,local:true,has_cost:false,model:'fixture'}]};
    if (endpoint === '/api/messages') return {messages};
    throw Error('Unexpected fixture path ' + endpoint);
  };
  await context.addInitScript(() => {
    // Reproduce the stale preference left by earlier builds/another tab.
    localStorage.setItem('harken.autoRead', 'true');
    window.spoken = []; window.cancellations = 0;
    window.SpeechSynthesisUtterance = class {constructor(text) {this.text=text;}};
    Object.defineProperty(window,'speechSynthesis',{value:{getVoices:() => [{localService:true,lang:'en-US'}],cancel(){window.cancellations++;},speak(value){window.spoken.push(value.text);window.utterance=value;},addEventListener(){}}});
    Object.defineProperty(navigator.mediaDevices,'getUserMedia',{value:async () => ({getTracks:() => [{stop(){}}]})});
    window.MediaRecorder = class {static isTypeSupported(){return true;} start(){this.state='recording';} stop(){this.state='inactive';this.ondataavailable({data:new Blob(['fixture'])});setTimeout(() => this.onstop(),0);}};
    window.AudioContext = class {constructor(){this.state='running';}createAnalyser(){return {fftSize:256,getByteTimeDomainData(array){array.fill(128);}};}createMediaStreamSource(){return {connect(){}};}resume(){return Promise.resolve();}close(){return Promise.resolve();}};
  });
  if (native) {
    await context.exposeFunction('fixtureInvoke', async (command,args) => {if(command==='native_stt_status'||command==='native_voices')throw Error('Native dictation and voices are outside this fixture');
      if (command === 'app_info') return {version:'0.2.2',protocol_version:1};
      if (command === 'connect') return {};
      if (command === 'get_json') return fixture(args.path);
      mutations.push(command); throw Error('Unexpected native mutation');
    });
    await context.addInitScript(() => {window.__TAURI__ = {core:{invoke:(command,args) => window.fixtureInvoke(command,args)}};});
  }
  await context.route('**/api/**', async route => {
    const request = route.request();
    if (request.method() !== 'GET') {mutations.push(request.url());return route.fulfill({status:400,json:{error:'Unexpected mutation'}});}
    await route.fulfill({json:fixture(request.url())});
  });
  async function open() {
    const page = await context.newPage(); page.on('pageerror', error => errors.push(error.message));
    await page.goto(base + '/#token=fixture');
    if (native) {
      await page.locator('#ssh-target').fill('fixture.example'); await page.locator('#server-token').fill('fixture');
      await page.locator('#connect-button').click();
    }
    await page.locator('button.thread').filter({hasText:'Readback fixture'}).click();
    await page.waitForFunction(() => Boolean(readSnapshots.get(selected)) && dictProviders.length > 0);
    return page;
  }
  async function refresh(page) {
    await page.waitForFunction(() => !busy); await page.evaluate(() => refresh());
    await page.waitForFunction(() => !busy);
  }
  async function changeReadback(page, enabled) {
    await page.locator('#settings-trigger').click();
    if (!await page.locator('#dictation').evaluate(node => node.open)) await page.locator('#dictation summary').click();
    await page.locator('#auto-read').setChecked(enabled);
    await page.locator('#settings-close').click();
  }
  const page = await open();
  // A stale persisted flag must never arm a fresh page, even with hands-free off.
  assert.equal(await page.locator('#auto-read').isChecked(), false);
  assert.equal(await page.evaluate(() => handsfree), false);
  messages.push({id:'new-off',role:'assistant',text:'Must remain silent'}); await refresh(page);
  assert.deepEqual(await page.evaluate(() => window.spoken), []);
  // Browser checkbox restoration alone is not an activation grant.
  await page.evaluate(() => {document.getElementById('auto-read').checked=true;});
  messages.push({id:'restored-checkbox',role:'assistant',text:'Restored checkbox is not opt-in'}); await refresh(page);
  assert.deepEqual(await page.evaluate(() => window.spoken), []);
  await page.evaluate(() => {document.getElementById('auto-read').checked=false;});
  // One-off playback must not opt into automatic playback.
  await page.locator('article.assistant .read-aloud').first().click();
  assert.equal(await page.locator('#auto-read').isChecked(), false);
  await page.evaluate(() => window.utterance.onend());
  messages.push({id:'after-manual',role:'assistant',text:'Still silent after manual read'}); await refresh(page);
  assert.equal(await page.evaluate(() => window.spoken.length), 1);
  // Explicit auto-read establishes a baseline, then speaks new responses only.
  await changeReadback(page,true); await refresh(page);
  assert.equal(await page.evaluate(() => window.spoken.length), 1);
  messages.push({id:'enabled',role:'assistant',text:'Explicitly enabled response'}); await refresh(page);
  assert.equal(await page.evaluate(() => window.spoken.at(-1)), 'Explicitly enabled response');
  const lateEnd = await page.evaluate(() => {window.lateEnd=window.utterance.onend;return window.cancellations;});
  await changeReadback(page,false);
  assert.equal(await page.evaluate(() => speaking), false);
  assert(await page.evaluate(() => window.cancellations) > lateEnd);
  await page.evaluate(() => window.lateEnd());
  const spoken = await page.evaluate(() => window.spoken.length);
  messages.push({id:'disabled',role:'assistant',text:'Silent after disabling'}); await refresh(page);
  assert.equal(await page.evaluate(() => window.spoken.length), spoken);
  // Enabling one tab cannot arm another tab, even if it shares localStorage.
  await changeReadback(page,true); await refresh(page);
  const other = await open();
  assert.equal(await other.locator('#auto-read').isChecked(), false);
  messages.push({id:'other-tab',role:'assistant',text:'Only the explicitly armed tab speaks'});
  await refresh(other); assert.deepEqual(await other.evaluate(() => window.spoken), []);
  await other.close(); await changeReadback(page,false);
  // Hands-free still defaults to readback, but the grant ends with hands-free.
  await page.locator('#handsfree').click();
  await page.waitForFunction(() => handsfree && dictRecorder?.state === 'recording');
  assert.equal(await page.locator('#auto-read').isChecked(), true);
  await refresh(page);
  messages.push({id:'handsfree',role:'assistant',text:'Hands-free response'}); await refresh(page);
  assert.equal(await page.evaluate(() => window.spoken.at(-1)), 'Hands-free response');
  await page.evaluate(() => {window.lateHandsfreeEnd=window.utterance.onend;});
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(() => handsfree), false);
  assert.equal(await page.evaluate(() => speaking), false);
  assert.equal(await page.locator('#auto-read').isChecked(), false);
  await page.evaluate(() => window.lateHandsfreeEnd());
  messages.push({id:'after-handsfree',role:'assistant',text:'Silent after leaving hands-free'}); await refresh(page);
  assert.notEqual(await page.evaluate(() => window.spoken.at(-1)), 'Silent after leaving hands-free');
  // A reload/reconnect must never silently restore an enabled audio mode.
  await changeReadback(page,true);
  await page.reload();
  if (native) {
    await page.locator('#ssh-target').fill('fixture.example'); await page.locator('#server-token').fill('fixture');
    await page.locator('#connect-button').click();
    await page.locator('button.thread').filter({hasText:'Readback fixture'}).click();
  }
  await page.waitForFunction(() => Boolean(readSnapshots.get(selected)));
  assert.equal(await page.locator('#auto-read').isChecked(), false);
  messages.push({id:'reloaded',role:'assistant',text:'Silent after reload'}); await refresh(page);
  assert.deepEqual(await page.evaluate(() => window.spoken), []);
  assert.deepEqual(mutations, []); assert.deepEqual(errors, []);
  await context.close();
  console.log('PASS: explicit page-local readback, stale preference/checkbox defense, stop cancellation, temporary hands-free and silent reload (' + (native ? 'native bridge' : 'browser') + ')');
}
(async () => {
  const server = http.createServer((req,res) => {
    const name = req.url === '/' ? 'index.html' : req.url.slice(1);
    if (!['index.html','app.js','style.css','vendor/marked.js','vendor/purify.js'].includes(name)) return res.writeHead(404).end();
    res.setHeader('Content-Type',name.endsWith('.js') ? 'application/javascript' : name.endsWith('.css') ? 'text/css' : 'text/html');
    res.end(fs.readFileSync(path.join(root,name)));
  });
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  const home = fs.mkdtempSync(path.join(os.tmpdir(),'harken-readback-'));
  const browser = await chromium.launch({executablePath:process.env.CHROME_BIN || '/usr/bin/google-chrome',headless:true,args:['--no-sandbox'],env:{...process.env,HOME:home}});
  try {const base='http://127.0.0.1:'+server.address().port;await scenario(browser,base,false);await scenario(browser,base,true);}
  finally {await browser.close();fs.rmSync(home,{recursive:true,force:true});await new Promise(resolve => server.close(resolve));}
})().catch(error => {console.error(error);process.exitCode=1;});
