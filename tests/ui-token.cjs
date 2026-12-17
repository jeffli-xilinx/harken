'use strict';
// Synthetic browser/server restart fixtures only. No live agent or prompt traffic.
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), http = require('node:http'), os = require('node:os');
const root = path.resolve(__dirname, '../ui'), thread = 'a'.repeat(64);
async function scenario(browser, base, mobile, missing) {
  const page = await browser.newPage({viewport:mobile ? {width:390,height:844} : {width:1280,height:900}});
  const errors = [], requests = [], posts = [];
  let current = missing ? 'first_token' : 'old_token', reloads = 0, failure = null;
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => { if (request.isNavigationRequest() && request.frame() === page.mainFrame()) reloads++; });
  await page.route('**/api/**', async route => {
    const request = route.request(), endpoint = new URL(request.url()).pathname;
    requests.push({url:request.url(),auth:request.headers().authorization,method:request.method()});
    if (request.method() !== 'GET') { posts.push(endpoint); return route.fulfill({status:400,json:{error:'No mutation expected'}}); }
    if (failure === 'network') return route.abort('connectionfailed');
    if (failure === 'timeout') return route.abort('timedout');
    if (failure === 'server') return route.fulfill({status:503,json:{error:'Synthetic server unavailable'}});
    if (failure === 'forbidden') return route.fulfill({status:403,json:{error:'Synthetic host forbidden'}});
    if (request.headers().authorization !== 'Bearer ' + current) return route.fulfill({status:401,json:{error:'Authentication required'}});
    const data = endpoint === '/api/health' ? {status:'ok',server_version:'0.2.2',protocol_version:1}
      : endpoint === '/api/threads' ? {send_enabled:true,queue_enabled:true,threads:[{id:thread,title:'Token fixture',project:'/fixture',cli:'claude',server:'fixture',status:'idle'}]}
      : endpoint === '/api/submission' ? {submission:null}
      : endpoint === '/api/queue' ? {queue:{paused:true,continue_when_disconnected:true,items:[]}}
      : endpoint === '/api/dictation/providers' ? {providers:[]}
      : endpoint === '/api/models' ? {options:[]}
      : {messages:[{id:'fixture-message',role:'assistant',text:'Fixture response'}]};
    await route.fulfill({json:data});
  });
  await page.goto(base + '/' + (missing ? '' : '#token=old_token'));
  const address = base + '/';
  const input = page.locator('#web-token');
  if (!missing) {
    if (mobile) await page.locator('#sidebar-toggle').click();
    await page.locator('button.thread').filter({hasText:'Token fixture'}).click();
    await page.waitForFunction(() => statusReady.has(selected));
    await page.locator('#prompt').fill('Keep my unsent draft');
    // Preserve a pending request UUID across reconnection, never replay it.
    await page.evaluate(() => {
      const pending = {request_id:'pending-fixture',state:'unknown',text:'Previously attempted fixture',startedAt:Date.now()};
      submissions.set(selected,pending); save('submission',selected,pending); composer();
    });
    for (const kind of ['network', 'timeout', 'server', 'forbidden']) {
      failure = kind;
      await page.evaluate(() => refresh());
      await page.waitForFunction(() => !busy && document.getElementById('connection').textContent === 'Disconnected / retrying');
      assert.equal(await page.locator('#update-token').count(), 0, kind + ' must not offer token replacement');
      const notice = page.locator('main #notice');
      assert.equal(await notice.isVisible(), true);
      assert.match(await notice.textContent(), /network|timeout/.test(kind) ? /Connection lost - retrying/ : /Server request failed - retrying/);
      assert.equal(await notice.getAttribute('role'), 'status');
      assert(await notice.evaluate(node => {
        const box = node.getBoundingClientRect(), messages = document.getElementById('messages').getBoundingClientRect();
        return box.top >= 0 && box.bottom <= innerHeight && box.height > 0 && box.bottom <= messages.top + 1;
      }), 'Connection notice must be visible above the thread, outside its scroll area');
      if (mobile) assert.equal(await page.locator('aside').isVisible(), false);
      if (kind === 'network') {
        await page.waitForTimeout(3300);
        assert.equal(await notice.isVisible(), true);
        assert.match(await notice.textContent(), /Connection lost - retrying/);
      }
      assert.equal(await page.evaluate(() => sessionStorage.getItem('harken.token')), 'old_token');
      assert.equal(await page.locator('#prompt').inputValue(), 'Keep my unsent draft');
      failure = null;
      await page.evaluate(() => refresh());
      await page.waitForFunction(() => !busy && document.getElementById('connection').textContent.startsWith('Connected'));
      assert.equal(await page.locator('#update-token').count(), 0);
      assert.equal(await page.locator('#notice').textContent(), '');
      assert.equal(await page.locator('#notice').isVisible(), false);
      assert.equal(await page.locator('#notice').getAttribute('data-connection'), null);
    }
    current = 'new_token';
    await page.evaluate(() => refresh());
  }
  await page.locator('#update-token').waitFor();
  assert.equal(page.url(), address);
  assert.match(await page.locator('#notice').textContent(), /Server rejected the connection token/);
  assert.equal(await page.locator('#connection').textContent(), 'Token rejected');
  // A later transport failure must remove a stale token-rejection button.
  failure = 'network';
  await page.evaluate(() => refresh());
  await page.waitForFunction(() => !busy && document.getElementById('connection').textContent === 'Disconnected / retrying');
  assert.equal(await page.locator('#update-token').count(), 0);
  failure = null;
  await page.evaluate(() => refresh());
  await page.locator('#update-token').waitFor();
  await page.locator('#update-token').click();
  assert.equal(await input.getAttribute('type'), 'password');
  assert.equal(await input.getAttribute('autocomplete'), 'off');
  assert.equal(await page.locator('#web-token-form p:not(#web-token-status)').count(),0);
  assert.equal(await page.locator('#web-token-connect').textContent(),'Reconnect');
  const fieldBox=await input.boundingBox(),buttonBox=await page.locator('#web-token-connect').boundingBox();
  assert(Math.abs(fieldBox.y-buttonBox.y)<2,'Token and Reconnect must share a row');
  assert(fieldBox.width>=100,'Token entry must retain usable width on mobile');
  assert(fieldBox.x+fieldBox.width<=buttonBox.x,'Token and button must not overlap');
  assert(buttonBox.x+buttonBox.width<=(await page.viewportSize()).width,'Reconnect must fit the viewport');
  await input.fill('wrong_token');
  await page.locator('#web-token-connect').click();
  await page.waitForFunction(() => document.getElementById('web-token-status').textContent.startsWith('Token rejected'));
  assert.equal(await input.inputValue(), '');
  assert.equal(await page.evaluate(() => sessionStorage.getItem('harken.token')), missing ? null : 'old_token');
  assert.equal(reloads, 1);
  if (!missing) assert.equal(await page.locator('#prompt').inputValue(), 'Keep my unsent draft');
  // Reject a full URL locally; never fetch its destination or store it as a token.
  const count = requests.length;
  await input.fill('https://other.example/#token=secret');
  await page.locator('#web-token-connect').click();
  assert.match(await page.locator('#web-token-status').textContent(), /token only/);
  assert.equal(requests.length, count);
  assert.equal(await input.inputValue(), '');
  // Closing Settings clears an unsaved credential.
  await input.fill('unsaved_secret');
  await page.locator('#settings-close').click();
  await page.waitForFunction(() => document.getElementById('web-token').value === '');
  assert.equal(await input.inputValue(), '');
  await page.locator('#settings-trigger').click();
  await input.fill(current);
  await page.locator('#web-token-connect').click();
  await page.waitForFunction(expected => sessionStorage.getItem('harken.token') === expected && document.getElementById('connection').textContent.startsWith('Connected'), current);
  assert.equal(page.url(), address);
  assert.equal(reloads, 2);
  assert.equal(await input.inputValue(), '');
  assert.equal(await page.evaluate(() => Object.values(localStorage).some(value => value.includes('new_token') || value.includes('first_token') || value.includes('old_token'))), false);
  assert(requests.every(request => !/token=|old_token|new_token|wrong_token|first_token/.test(request.url)));
  if (!missing) {
    assert.equal(await page.locator('#title').textContent(), 'Token fixture');
    assert.equal(await page.locator('#prompt').inputValue(), 'Keep my unsent draft');
    assert.equal(await page.evaluate(() => (submissions.get(selected) || saved('submission', selected)).request_id), 'pending-fixture');
    assert.equal(await page.locator('#send-button').isDisabled(), true);
    assert.equal(await page.locator('#outgoing-text').textContent(), 'Previously attempted fixture');
  }
  assert.deepEqual(posts, []);
  assert.deepEqual(errors, []);
  await page.close();
  console.log('PASS: same-tab token update, rejected credentials, secret handling, draft/receipt preservation and no replay (' + (missing ? 'no initial token' : mobile ? 'mobile' : 'browser') + ')');
}
(async () => {
  const server = http.createServer((req,res) => {
    const name = req.url === '/' ? 'index.html' : req.url.slice(1);
    if (!['index.html','app.js','style.css','vendor/marked.js','vendor/purify.js'].includes(name)) return res.writeHead(404).end();
    res.setHeader('Content-Type', name.endsWith('.js') ? 'application/javascript' : name.endsWith('.css') ? 'text/css' : 'text/html');
    res.end(fs.readFileSync(path.join(root,name)));
  });
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  const home = fs.mkdtempSync(path.join(os.tmpdir(),'harken-token-'));
  const browser = await chromium.launch({executablePath:process.env.CHROME_BIN || '/usr/bin/google-chrome',headless:true,args:['--no-sandbox'],env:{...process.env,HOME:home}});
  try {
    const base = 'http://127.0.0.1:' + server.address().port;
    await scenario(browser,base,false,false);
    await scenario(browser,base,true,false);
    await scenario(browser,base,false,true);
  } finally {await browser.close();fs.rmSync(home,{recursive:true,force:true});await new Promise(resolve => server.close(resolve));}
})().catch(error => {console.error(error);process.exitCode=1;});
