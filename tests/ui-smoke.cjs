'use strict';
// PLAYWRIGHT_MODULE=/scratch/.../node_modules/playwright node tests/ui-smoke.cjs
// No companion/model calls: serves repository UI and mocks the read-only API.
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const root = path.resolve(__dirname, '../ui');
const output = process.env.SCREENSHOT_DIR || fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'harken-ui-smoke-'));
const fixtures = [
  {id:'one',title:'Refine session navigation',project:'/workspace/demo',server:'local',cli:'claude',model:'verified-session-model',status:'idle'},
  {id:'two',title:'Check connection handling',project:'/workspace/demo',server:'local',cli:'claude',model:null,status:'running'},
];
(async () => {
  fs.mkdirSync(output, {recursive:true});
  const server = http.createServer((req,res) => {
    const pathname = new URL(req.url, 'http://localhost').pathname;
    const relative = pathname === '/' ? 'index.html' : pathname.slice(1);
    if (!['index.html','style.css','app.js','vendor/marked.js','vendor/purify.js'].includes(relative)) {res.writeHead(404).end();return;}
    res.setHeader('Content-Type',relative.endsWith('.css') ? 'text/css' : relative.endsWith('.js') ? 'application/javascript' : 'text/html');
    res.end(fs.readFileSync(path.join(root,relative)));
  });
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  let browser;
  try {
    browser = await chromium.launch({executablePath:process.env.CHROME_BIN || '/usr/bin/google-chrome',headless:true,args:['--no-sandbox'],env:{...process.env,HOME:output}});
    const page = await browser.newPage({viewport:{width:1440,height:1000}});
    const errors=[], requests=[];
    page.on('pageerror', e=>errors.push(e.message));
    await page.route('**/api/**', async route => {
      const request = route.request(); requests.push({url:request.url(),method:request.method(),auth:request.headers().authorization});
      assert.equal(request.method(),'GET'); assert.equal(request.headers().authorization,'Bearer fixture-token');
      const url = new URL(request.url());
      if (url.pathname === '/api/dictation/providers') return route.fulfill({json:{providers:[]}});
      assert.ok(['/api/threads','/api/messages'].includes(url.pathname));
      const data = url.pathname === '/api/threads' ? {threads:fixtures} : {model:url.searchParams.get('thread') === 'two' ? null : 'verified-session-model',notice:'Read-only attached session. Fixture data.',bounded:false,messages:[
        {role:'user',text:url.searchParams.get('thread') === 'two' ? 'Review connection recovery.' : 'Can we make the thread navigation easier to scan?'},
        {role:'assistant',text:'## Session navigation\n\nThe sidebar groups existing threads by project. The terminal remains in control.\n\n- Search projects and thread titles\n- Inspect the attached provider and model\n- Keep connection credentials in this tab\n\n```js\nconst session = await companion.readThread(id);\n```\n\n| Capability | Status |\n| --- | --- |\n| View recent messages | Available |\n| Send or change model | Disabled |'},
      ]};
      await route.fulfill({json:data});
    });
    const base = `http://127.0.0.1:${server.address().port}`;
    await page.goto(base+'/#token=fixture-token');
    await page.getByRole('button',{name:/Refine session/}).click();
    await page.waitForSelector('article');
    assert.equal(await page.locator('article.assistant .role .read-aloud').count() > 0,true);
    await page.locator('#copy-selection').check();
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    const firstMessage = page.locator('article .markdown').first();
    await firstMessage.click({clickCount:3});
    const expectedSelection = await page.evaluate(() => getSelection().toString());
    assert(expectedSelection.trim());
    const actualClipboard = await page.evaluate(() => navigator.clipboard.readText());
    assert.equal(actualClipboard,expectedSelection);
    assert.equal(await page.locator('#copy-status').textContent(),'Copied');
    assert.equal(await page.locator('.project-initials').first().textContent(),'DE');
    assert.equal(await page.locator('.thread-state').first().textContent(),'idle');
    const resize = page.getByRole('separator', {name:'Resize project sidebar'});
    await resize.focus(); await page.keyboard.press('ArrowRight');
    assert.equal(await resize.getAttribute('aria-valuenow'),'270');
    await page.reload(); await page.waitForSelector('article');
    assert.equal(await resize.getAttribute('aria-valuenow'),'270');
    await resize.dblclick();
    assert.equal(await resize.getAttribute('aria-valuenow'),'260');
    assert.equal(await page.locator('#desktop-connect').isVisible(),false);
    await page.locator('#search').fill('connection'); assert.equal(await page.locator('.thread').count(),1);
    await page.locator('#search').fill('');
    await page.locator('[data-cli="codex"]').click(); assert.match(await page.locator('#filter-status').textContent(),/not implemented/);
    assert.equal(await page.locator('.thread').count(),0); await page.locator('[data-cli="all"]').click();
    await page.screenshot({path:path.join(output,'t3-conversation.png')});
    await page.keyboard.press('Control+Shift+m');
    assert.equal(await page.locator('#model-search').evaluate(el=>el===document.activeElement),true);
    await page.keyboard.press('Control+Shift+ArrowDown');
    assert.equal(await page.locator('[data-provider="codex"]').getAttribute('aria-pressed'),'true');
    await page.keyboard.press('Control+Shift+ArrowUp');
    assert.match(await page.locator('#picker-status').textContent(),/locked/);
    assert.match(await page.locator('#model-results').textContent(),/verified-session-model/);
    await page.locator('#model-search').fill('codex'); assert.match(await page.locator('#model-results').textContent(),/not implemented/);
    await page.locator('#model-search').fill('not-a-real-model'); assert.match(await page.locator('#model-results').textContent(),/No matching/);
    await page.locator('#model-search').fill(''); await page.locator('[data-provider="claude"]').click();
    await page.waitForTimeout(3300);
    assert.equal(await page.locator('[data-provider="claude"]').evaluate(el=>el===document.activeElement),true);
    await page.screenshot({path:path.join(output,'t3-picker.png')});
    await page.keyboard.press('Escape'); assert.equal(await page.locator('#model-popup').isVisible(),false);
    assert.equal(await page.locator('#model-trigger').evaluate(el=>el===document.activeElement),true);
    await page.locator('#model-trigger').click(); await page.locator('#title').click(); assert.equal(await page.locator('#model-popup').isVisible(),false);
    await page.getByRole('button',{name:/Check connection/}).click();
    await page.waitForFunction(()=>document.querySelector('#messages').textContent.includes('Review connection recovery.'));
    await page.locator('#model-trigger').click(); assert.match(await page.locator('#model-results').textContent(),/Unknown \/ not exposed/);
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#send-button').isDisabled(),true); assert.equal(await page.locator('#prompt').isDisabled(),false);
    await page.locator('#prompt').fill('Local draft while session is busy/read-only');
    assert.equal(await page.locator('#send-button').isDisabled(),true);
    await page.locator('#font-family').selectOption('mono');
    await page.locator('#font-size').fill('18'); await page.locator('#font-size').dispatchEvent('change');
    assert.equal(await page.locator('.markdown').first().evaluate(el=>getComputedStyle(el).fontSize),'18px');
    await page.locator('#conversation-width').selectOption('full'); await page.reload(); await page.waitForSelector('article');
    assert.equal(await page.locator('#font-family').inputValue(),'mono');
    assert.equal(await page.locator('#font-size').inputValue(),'18');
    await page.locator('#font-reset').click();
    assert.equal(await page.locator('#font-size').inputValue(),'13');
    assert.equal(await page.locator('#conversation-width').inputValue(),'full');
    assert.equal(await page.locator('#title').textContent(),'Check connection handling');
    assert.ok(!page.url().includes('token')); assert.deepEqual(errors,[]);
    await page.setViewportSize({width:480,height:850}); await page.locator('#model-trigger').click();
    assert.ok(await page.locator('#model-popup').evaluate(el=>el.getBoundingClientRect().right<=innerWidth));
    await page.screenshot({path:path.join(output,'t3-mobile-picker.png')});
    // Separate desktop context: no browser token, only mocked Tauri read commands.
    const desktopPage = await browser.newPage({viewport:{width:1440,height:1000}});
    await desktopPage.addInitScript(({fixtures})=>{
      window.desktopCalls=[];
      window.__TAURI__={core:{invoke:async(command,args)=>{
        window.desktopCalls.push({command,args});
        if(command==='get_json') return args.path==='/api/threads' ? {threads:fixtures} : {notice:'Read-only desktop fixture',messages:[{role:'assistant',text:'Desktop connection verified.'}]};
        if(!['connect','disconnect'].includes(command)) throw Error('Unexpected command');
      }}};
    },{fixtures});
    await desktopPage.goto(base);
    assert.equal(await desktopPage.locator('#desktop-connect').isVisible(),true);
    await desktopPage.locator('#ssh-target').fill('fixture-host'); await desktopPage.locator('#companion-token').fill('fixture-secret');
    await desktopPage.locator('#connect-button').click(); await desktopPage.getByRole('button',{name:/Refine session/}).click(); await desktopPage.waitForSelector('article');
    assert.equal(await desktopPage.locator('#companion-token').inputValue(),'');
    await desktopPage.screenshot({path:path.join(output,'t3-desktop.png')});
    await desktopPage.locator('#disconnect-button').click(); assert.equal(await desktopPage.locator('article').count(),0);
    const calls=await desktopPage.evaluate(()=>window.desktopCalls); assert.ok(calls.every(call=>['connect','disconnect','get_json'].includes(call.command)));
    console.log('PASS: picker search/lock/unknown/Escape/outside/focus polling, filters, thread switch, no send, width/auth refresh, mobile, desktop connect/disconnect. Read-only mocked requests:',requests.length);
  } finally {if(browser) await browser.close(); await new Promise(resolve=>server.close(resolve));}
})().catch(error=>{console.error(error);process.exitCode=1;});
