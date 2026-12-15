'use strict';
// Fixture-only browser test. All API calls are intercepted; no sessions or audio.
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const output = process.env.SCREENSHOT_DIR || fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'harken-switcher-'));
const fixtures = Array.from({length:14}, (_, i) => ({id:'session-'+i,title:i===0?'Ticket 999':'Task '+i,project:'/workspace/'+(i%2?'beta':'alpha'),server:i%2?'remote':'local',cli:'claude',status:'idle'}));
(async () => {
  fs.mkdirSync(output,{recursive:true});
  const server = http.createServer((req,res)=>{
    const file = new URL(req.url,'http://localhost').pathname.slice(1) || 'index.html';
    if (!['index.html','app.js','style.css','vendor/marked.js','vendor/purify.js'].includes(file)) return res.writeHead(404).end();
    res.setHeader('Content-Type',file.endsWith('.js')?'application/javascript':file.endsWith('.css')?'text/css':'text/html');
    res.end(fs.readFileSync(path.resolve(__dirname,'../ui',file)));
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  let browser;
  try {
    browser = await chromium.launch({executablePath:process.env.CHROME_BIN || '/usr/bin/google-chrome',headless:true,args:['--no-sandbox'],env:{...process.env,HOME:output}});
    const page = await browser.newPage({viewport:{width:1440,height:1000}});
    const errors=[]; page.on('pageerror',e=>errors.push(e.message));
    let live = [...fixtures];
    await page.route('**/api/**',route=>{
      if (new URL(route.request().url()).pathname === '/api/health') return route.fulfill({json:{status:'ok',mode:'read-only',server_version:'0.2.1',protocol_version:1}});
      assert.equal(route.request().method(),'GET');
      const url = new URL(route.request().url());
      if(url.pathname==='/api/threads') return route.fulfill({json:{threads:live}});
      if(url.pathname==='/api/dictation/providers') return route.fulfill({json:{providers:[]}});
      assert.equal(url.pathname,'/api/messages');
      return route.fulfill({json:{messages:[{role:'assistant',text:url.searchParams.get('thread')}],notice:'Fixture'}});
    });
    const base = `http://127.0.0.1:${server.address().port}`;
    await page.goto(base+'/#token=fixture');
    await page.waitForSelector('button.thread');
    const ids = await page.locator('button.thread').evaluateAll(nodes=>nodes.map(n=>n.dataset.threadId));
    assert.deepEqual(ids, fixtures.map(t=>t.id)); // Flat discovery order until explicitly moved.
    await page.locator('button.thread').first().click();
    await page.locator('#prompt').fill('Keep this local draft');
    const open = async()=>{await page.keyboard.press('Control+Shift+k');assert.equal(await page.locator('#thread-switcher-search').evaluate(n=>n===document.activeElement),true);};
    const query = value=>page.locator('#thread-switcher-search').fill(value);
    const picked = async id=>page.waitForFunction(id=>localStorage.getItem('harken.selectedThread')===id,id);
    await open(); await query('10');
    assert.equal(await page.locator('#thread-switcher-results [role=option]').count(),1);
    assert.equal(await page.locator('#thread-switcher-results [role=option]').getAttribute('data-thread-id'),ids[9]);
    await page.keyboard.press('Enter'); await picked(ids[9]);
    await open();
    for(const number of ['0','999','15']) {await query(number);assert.equal(await page.locator('#thread-switcher-results [role=option]').count(),0);await page.keyboard.press('Enter');assert.equal(await page.locator('#thread-switcher').isVisible(),true);}
    await query('Ticket'); await page.keyboard.press('Enter'); await picked(fixtures[0].id);
    assert.equal(await page.locator('#prompt').inputValue(),'Keep this local draft');
    await page.locator('#prompt').focus(); await open(); await query('beta');
    assert.equal(await page.locator('#thread-switcher-results [role=option]').count(),7);
    await page.keyboard.press('ArrowDown'); await page.keyboard.press('Enter'); await picked(ids[3]);
    await open(); await query('remote'); assert.equal(await page.locator('#thread-switcher-results [role=option]').count(),7);
    await page.keyboard.press('Escape'); assert.equal(await page.locator('#prompt').evaluate(n=>n===document.activeElement),true);
    await open(); await page.mouse.click(2,2); assert.equal(await page.locator('#thread-switcher').isVisible(),false);
    await page.locator('#settings-trigger').click(); await page.keyboard.press('Control+Shift+k');assert.equal(await page.locator('#thread-switcher').isVisible(),false);await page.keyboard.press('Escape');
    // Browser Mod+K is not prevented by Harken.
    assert.equal(await page.evaluate(()=>{const e=new KeyboardEvent('keydown',{key:'k',ctrlKey:true,bubbles:true,cancelable:true});document.querySelector('#prompt').dispatchEvent(e);return e.defaultPrevented;}),false);
    await open(); await query('10'); live = [...fixtures].reverse();
    await page.waitForTimeout(3300);
    assert.equal(await page.locator('#thread-switcher-results [role=option]').getAttribute('data-thread-id'),ids[9]);
    await page.keyboard.press('Enter'); await picked(ids[9]);
    await open(); await query('Ticket'); live = live.filter(t=>t.id!==fixtures[0].id);
    await page.waitForTimeout(3300); await page.keyboard.press('Enter');
    assert.match(await page.locator('#thread-switcher-status').textContent(),/no longer available/);
    assert.notEqual(await page.evaluate(()=>localStorage.getItem('harken.selectedThread')),fixtures[0].id);
    await page.keyboard.press('Escape');
    await page.locator('#search').fill('beta'); await open(); await query('1');
    assert.equal(await page.locator('#thread-switcher-results [role=option]').getAttribute('data-thread-id'),await page.locator('button.thread').first().getAttribute('data-thread-id'));
    await page.keyboard.press('Escape'); await page.locator('#search').fill('');
    await page.setViewportSize({width:390,height:844}); await page.locator('#thread-switcher-trigger').click();
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    assert.equal(await page.locator('#thread-switcher').evaluate(n=>n.scrollWidth<=n.clientWidth&&n.getBoundingClientRect().right<=innerWidth-15),true);
    assert((await page.locator('#thread-switcher-trigger').boundingBox()).height>=40);
    await page.screenshot({path:path.join(output,'thread-switcher-390.png')});
    assert.deepEqual(errors,[]);
    // Desktop/Mac bindings use only mocked Tauri transport.
    for (const mac of [false,true]) {
      const desktopPage=await browser.newPage();
      await desktopPage.addInitScript(({fixtures,mac})=>{
        if(mac) Object.defineProperty(navigator,'platform',{value:'MacIntel'});
        window.__TAURI__={core:{invoke:async(command,args)=>{
          if(command==='app_info') return {version:'0.2.1',protocol_version:1};
        if(command==='get_json' && args.path==='/api/health') return {server_version:'0.2.1',protocol_version:1};
        if(command==='get_json') return args.path==='/api/threads'?{threads:fixtures}:{providers:[],messages:[]};
          if(!['connect','disconnect'].includes(command)) throw Error('Unexpected command');
        }}};
      },{fixtures,mac});
      await desktopPage.goto(base); await desktopPage.locator('#ssh-target').fill('fixture');await desktopPage.locator('#server-token').fill('fixture');await desktopPage.locator('#connect-button').click();await desktopPage.waitForSelector('button.thread');
      for(const chord of [mac?'Meta+k':'Control+k',mac?'Meta+Shift+k':'Control+Shift+k']) {await desktopPage.keyboard.press(chord);assert.equal(await desktopPage.locator('#thread-switcher').isVisible(),true);await desktopPage.keyboard.press('Escape');}
      await desktopPage.close();
    }
    console.log('PASS: exact flat numbers >9, numeric intent, text/project/server search, arrows, draft retention, focus/cancel, dialog guards, frozen polling, stale identity, filtered numbering, mobile geometry, desktop/Mac shortcuts. Screenshot: '+output);
  } finally {if(browser)await browser.close();await new Promise(resolve=>server.close(resolve));}
})().catch(error=>{console.error(error);process.exitCode=1;});
