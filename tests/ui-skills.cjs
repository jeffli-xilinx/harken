'use strict';
// Synthetic API/native bridge only: never sends a real skill or CLI prompt.
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), http = require('node:http');
const root = path.resolve(__dirname, '../ui'), thread = 'a'.repeat(64);

async function scenario(browser, base, native) {
  const page = await browser.newPage();
  const errors = [], sent = [];
  let policy, status = 'idle', unavailable = false, receipt = null;
  function read(endpoint) {
    if (unavailable && endpoint === '/api/threads') throw Error('Synthetic disconnect');
    if (endpoint === '/api/health') return {status:'ok',server_version:'0.2.2',protocol_version:1};
    if (endpoint === '/api/threads') return {send_enabled:true,queue_enabled:true,attachments_enabled:true,allowed_skills:policy,threads:[{id:thread,title:'Skills fixture',cli:'claude',project:'/fixture',server:'fixture',status}]};
    if (endpoint.startsWith('/api/submission?')) return {submission:receipt};
    if (endpoint.startsWith('/api/queue?')) return {queue:{paused:true,continue_when_disconnected:true,items:[]}};
    if (endpoint === '/api/dictation/providers') return {providers:[]};
    if (endpoint.startsWith('/api/models?')) return {options:[]};
    if (endpoint.startsWith('/api/messages?')) return {messages:[]};
    throw Error('Unexpected fixture route ' + endpoint);
  }
  function send(payload) {
    assert.deepEqual(Object.keys(payload).sort(), ['request_id','text','thread']);
    sent.push(payload);
    receipt = {request_id:payload.request_id,thread,state:'observed'};
    return {submission:receipt};
  }
  page.on('pageerror', e => errors.push(e.message));
  if (native) {
    await page.exposeFunction('fixtureInvoke', async (command,args) => {
      if (command === 'app_info') return {version:'0.2.2',protocol_version:1};
      if (command === 'connect') return {};
      if (command === 'get_json') return read(args.path);
      assert.equal(command, 'send_prompt');
      assert.deepEqual(Object.keys(args).sort(), ['requestId','text','thread']);
      return send({request_id:args.requestId,thread:args.thread,text:args.text});
    });
    await page.addInitScript(() => {window.__TAURI__ = {core:{invoke:(command,args) => window.fixtureInvoke(command,args)}};});
  }
  await page.route('**/api/**', async route => {
    const request = route.request(), url = new URL(request.url());
    if (request.method() === 'POST') {
      assert.equal(url.pathname, '/api/send');
      return route.fulfill({json:send(request.postDataJSON())});
    }
    try { await route.fulfill({json:read(url.pathname + url.search)}); }
    catch { await route.fulfill({status:503,json:{error:'Synthetic disconnect'}}); }
  });
  await page.goto(base + '/#token=synthetic');
  if (native) {
    await page.locator('#ssh-target').fill('fixture.example');
    await page.locator('#server-token').fill('synthetic');
    await page.locator('#connect-button').click();
  }
  await page.locator('button.thread').filter({hasText:'Skills fixture'}).click();
  const input = page.locator('#prompt');
  const command = '/pr rereview https://example.com/project/pull/42';
  const notices = page.locator('#messages .send-rejection');
  await input.fill(command);
  await page.waitForFunction(() => !document.getElementById('send-button').disabled);
  await input.press('Enter');
  assert.equal(sent.length, 0);
  assert.match(await notices.last().textContent(), /config.json/);
  assert.equal(await input.inputValue(), command);

  policy = ['/pr','/plugin:review'];
  await page.waitForFunction(() => allowedSkills.has('/pr'));
  await page.locator('#settings-trigger').click();
  assert.match(await page.locator('#skills-policy').textContent(), /Enabled by server: \/plugin:review, \/pr/);
  assert.match(await page.locator('[aria-labelledby=skills-title]').textContent(), /config.json/);
  await page.locator('#settings-close').click();
  for (const text of ['/pr-other', '/PR', ' /pr', '/pr ', '/pr  args', '/pr\n/clear', '/pr a\tb', '/pr a' + String.fromCodePoint(0x2028) + 'b', '/compact extra', '/permissions']) {
    await input.fill(text); await input.press('Enter');
    assert.equal(sent.length, 0, 'Blocked ' + JSON.stringify(text));
    assert.equal(await input.inputValue(), text);
  }
  status = 'working';
  await page.waitForFunction(() => threads[0].status === 'working');
  await input.fill(command); await input.press('Enter');
  assert.match(await notices.last().textContent(), /Commands cannot be queued/);
  assert.equal(sent.length, 0);
  status = 'idle';
  await page.waitForFunction(() => threads[0].status === 'idle');
  await input.fill(command); await input.press('Enter');
  await page.waitForFunction(() => document.getElementById('prompt').value === '');
  assert.equal(sent.length, 1);
  assert.equal(sent[0].text, command);
  await input.fill('/plugin:review file.py && literal'); await input.press('Enter');
  await page.waitForFunction(() => document.getElementById('prompt').value === '');
  assert.equal(sent.length, 2);
  assert.equal(sent[1].text, '/plugin:review file.py && literal');

  // Malformed/removed policy fails closed, never retaining a stale whitelist.
  policy = ['/pr', '/compact'];
  await page.waitForFunction(() => allowedSkills.size === 0);
  await input.fill(command); await input.press('Enter');
  assert.equal(sent.length, 2);
  policy = ['/pr'];
  await page.waitForFunction(() => allowedSkills.has('/pr'));
  unavailable = true;
  await page.waitForFunction(() => allowedSkills.size === 0 && !sendEnabled);
  assert.equal(await input.inputValue(), command);
  unavailable = false;
  await page.waitForFunction(() => allowedSkills.has('/pr') && sendEnabled);
  // Custom skills with screenshots reject before any upload or send.
  await page.locator('input[type=file]').setInputFiles({name:'fixture.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64')});
  await input.press('Enter');
  assert.match(await notices.last().textContent(), /Screenshots cannot accompany commands/);
  assert.equal(await page.locator('#screenshot-preview img').isVisible(), true);
  assert.equal(sent.length, 2);
  assert.deepEqual(errors, []);
  await page.close();
  console.log('PASS: server-sourced skill whitelist, Settings, exact dispatch, literal arguments, stale policy/queue/image guards (' + (native ? 'native bridge' : 'browser') + ')');
}
(async () => {
  const server = http.createServer((req,res) => {
    const name = req.url === '/' ? 'index.html' : req.url.slice(1);
    if (!['index.html','app.js','style.css','vendor/marked.js','vendor/purify.js'].includes(name)) return res.writeHead(404).end();
    res.setHeader('Content-Type',name.endsWith('.js') ? 'application/javascript' : name.endsWith('.css') ? 'text/css' : 'text/html');
    res.end(fs.readFileSync(path.join(root,name)));
  });
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  const home = fs.mkdtempSync(path.join(os.tmpdir(),'harken-skills-'));
  const browser = await chromium.launch({executablePath:process.env.CHROME_BIN || '/usr/bin/google-chrome',headless:true,args:['--no-sandbox'],env:{...process.env,HOME:home}});
  try {
    const base = 'http://127.0.0.1:' + server.address().port;
    await scenario(browser,base,false);
    await scenario(browser,base,true);
  } finally {await browser.close(); fs.rmSync(home,{recursive:true,force:true}); await new Promise(resolve => server.close(resolve));}
})().catch(e => {console.error(e);process.exitCode=1;});
