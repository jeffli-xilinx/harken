'use strict';
// Synthetic HTTP/Herdr fixtures only. Never connects to a Harken server.
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const os = require('node:os');
const root = path.resolve(__dirname, '../ui');
(async () => {
  const server = http.createServer((req,res) => {
    const name = req.url === '/' ? 'index.html' : req.url.slice(1);
    if (!['index.html','app.js','style.css','vendor/marked.js','vendor/purify.js'].includes(name)) return res.writeHead(404).end();
    res.setHeader('Content-Type', name.endsWith('.js') ? 'application/javascript' : name.endsWith('.css') ? 'text/css' : 'text/html');
    res.end(fs.readFileSync(path.join(root,name)));
  });
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  const browserHome = fs.mkdtempSync(path.join(os.tmpdir(), 'harken-browser-'));
  const browser = await chromium.launch({executablePath:process.env.CHROME_BIN || '/usr/bin/google-chrome',headless:true,args:['--no-sandbox'],env:{...process.env,HOME:browserHome}});
  try {
    const page = await browser.newPage();
    const a='a'.repeat(64), b='b'.repeat(64);
    const records = new Map(); let posts=0, resolutions=0, unknown=false, identityChanged=false;
    const errors=[]; page.on('pageerror', error=>errors.push(error.message));
    await page.route('**/api/**', async route => {
      if (new URL(route.request().url()).pathname === '/api/health') return route.fulfill({json:{status:'ok',mode:'read-only',server_version:'0.2.2',protocol_version:1}});
      const req=route.request(), url=new URL(req.url());
      assert.equal(req.headers().authorization,'Bearer synthetic');
      if(url.pathname==='/api/send') {
        assert.equal(req.method(),'POST'); posts++;
        const body=req.postDataJSON();
        assert.equal(Object.hasOwn(body,'confirmed_clear'),false); // /clear is immediate, not a confirmed action.
        if (body.text === '/compact') assert.equal(body.confirmed_compact,true);
        else assert.equal(Object.hasOwn(body,'confirmed_compact'),false);
        records.set(body.thread,{request_id:body.request_id,thread:body.thread,state:unknown?'unknown':'submitted',detail:'Synthetic acknowledgement'});
        return route.fulfill({json:{submission:records.get(body.thread)}});
      }
      if(['/api/reconciliation','/api/reconcile'].includes(url.pathname)) {
        resolutions++;
        assert.fail('Automatic expiry must not request manual reconciliation');
      }
      assert.equal(req.method(),'GET');
      const data=url.pathname==='/api/threads' ? {send_enabled:true,threads:[{id:identityChanged ? 'c'.repeat(64) : a,title:'Alpha fixture',project:'/fixture',server:'fixture',cli:'claude',status:'idle'},{id:b,title:'Beta fixture',project:'/fixture',server:'fixture',cli:'claude',status:'done'}]} : url.pathname==='/api/submission' ? {send_enabled:true,submission:records.get(url.searchParams.get('thread')) || null} : {notice:'Synthetic only',messages:[]};
      return route.fulfill({json:data});
    });
    await page.goto(`http://127.0.0.1:${server.address().port}/#token=synthetic`);
    await page.locator('button.thread').filter({hasText:'Alpha fixture'}).click();
    assert.equal(await page.locator('#prompt').isDisabled(),false);
    assert.equal(await page.locator('#send-ack').count(),0);
    await page.waitForFunction(()=>!document.getElementById('prompt').disabled);
    await page.locator('#prompt').fill('Synthetic alpha');
    await page.keyboard.press('Control+Enter'); assert.equal(posts,0);
    await page.keyboard.press('Shift+Enter'); assert.equal(posts,0);
    await page.locator('#prompt').fill('Synthetic alpha');
    await page.keyboard.press('Enter');
    await page.waitForFunction(()=>document.getElementById('delivery-status').textContent.includes('Waiting for session confirmation'));
    assert.equal(await page.locator('#prompt').inputValue(),'');
    assert.equal(await page.locator('#outgoing-text').textContent(),'Synthetic alpha');
    assert.equal(await page.locator('#send-button').isDisabled(),true);
    assert.equal(await page.locator('#send-button svg').count(),1);
    assert.equal(await page.locator('#send-button').textContent(),'');
    assert.match(await page.locator('#send-button').getAttribute('aria-label'),/Pending/);
    await page.locator('button.thread').filter({hasText:'Beta fixture'}).click();
    await page.waitForFunction(()=>!document.getElementById('prompt').disabled);
    await page.locator('#prompt').fill('Beta draft');
    const alpha=records.get(a); records.set(a,{...alpha,state:'observed',observed_uuid:'fixture-uuid'});
    await page.locator('button.thread').filter({hasText:'Alpha fixture'}).click();
    await page.waitForFunction(()=>document.getElementById('delivery-status').textContent === '');
    assert.equal(await page.locator('#prompt').inputValue(),'');
    await page.locator('button.thread').filter({hasText:'Beta fixture'}).click();
    await page.waitForFunction(()=>!document.getElementById('prompt').disabled);
    assert.equal(await page.locator('#prompt').inputValue(),'Beta draft');
    await page.locator('#settings-trigger').click();
    await page.locator('#send-shortcut').selectOption('mod-enter');
    await page.locator('#settings-close').click();
    await page.locator('#prompt').focus();
    await page.keyboard.press('Enter'); assert.equal(posts,1);
    await page.locator('#prompt').fill('Beta draft');
    unknown=true; await page.keyboard.press('Control+Enter');
    await page.waitForFunction(()=>document.getElementById('delivery-status').textContent.includes('Delivery not confirmed'));
    await page.reload();
    await page.waitForFunction(()=>document.getElementById('delivery-status').textContent.includes('Delivery not confirmed'));
    assert.equal(await page.locator('#send-button').isDisabled(),true);
    assert.equal(posts,2);
    assert.equal(await page.getByRole('button',{name:'Resolve delivery',exact:true}).count(),0);
    // The server expires unconfirmed requests after 30 seconds; polling must
    // release the UI without a receipt decision or retrying the old request.
    records.set(b,{...records.get(b),state:'discarded',detail:'Unconfirmed receipt discarded after timeout; not resent and delivery unproven'});
    await page.evaluate(()=>refresh());
    await page.waitForFunction(()=>submissions.get(selected)?.state==='discarded');
    assert.equal(await page.locator('#prompt').inputValue(),'');
    assert.equal(resolutions,0); assert.equal(posts,2);
    await page.reload(); await page.waitForTimeout(3500);
    assert.equal(posts,2); assert.equal(resolutions,0);
    await page.locator('button.thread').filter({hasText:'Alpha fixture'}).click();
    await page.locator('#settings-trigger').click();
    await page.locator('#send-shortcut').selectOption('enter');
    await page.locator('#settings-close').click();
    await page.locator('#prompt').fill('/clear');
    await page.locator('#prompt').press('Enter');
    assert.equal(await page.locator('#clear-confirmation').isVisible(),false);
    await page.waitForFunction(()=>document.getElementById('delivery-status').textContent.includes('Delivery not confirmed'));
    assert.equal(posts,3);
    await page.reload(); await page.waitForTimeout(3500); assert.equal(posts,3);
    identityChanged=true;
    await page.waitForFunction(()=>document.getElementById('notice').textContent.includes('Explicitly select'));
    assert.equal(await page.locator('#title').textContent(),'Select a thread');
    assert.equal(await page.locator('#prompt').isDisabled(),true);
    assert.equal(posts,3);
    await page.locator('button.thread').filter({hasText:'Alpha fixture'}).click();
    await page.locator('#prompt').fill('New UUID draft only');
    await page.waitForFunction(()=>!document.getElementById('send-button').disabled);
    assert.equal(posts,3);
    await page.locator('#prompt').fill('/compact extra'); await page.locator('#prompt').press('Enter');
    assert.equal(posts,3);
    await page.locator('#prompt').fill('/compact'); await page.locator('#prompt').press('Enter');
    assert.equal(await page.locator('#compact-confirmation').isVisible(),true);
    assert.match(await page.locator('#compact-confirmation').textContent(),/may take time/);
    await page.locator('#prompt').press('Enter'); assert.equal(posts,3);
    await page.getByRole('button',{name:'Cancel',exact:true}).click(); assert.equal(posts,3);
    assert.equal(await page.locator('#compact-confirmation').isVisible(),false);
    await page.locator('#prompt').press('Enter'); await page.locator('#prompt').fill('/compact ');
    assert.equal(await page.locator('#compact-confirmation').isVisible(),false);
    await page.locator('#prompt').fill('/compact'); await page.locator('#prompt').press('Enter');
    await page.locator('button.thread').filter({hasText:'Beta fixture'}).click();
    assert.equal(await page.locator('#compact-confirmation').isVisible(),false);
    await page.locator('button.thread').filter({hasText:'Alpha fixture'}).click();
    await page.waitForFunction(()=>!document.getElementById('send-button').disabled);
    await page.locator('#prompt').press('Enter');
    await page.getByRole('button',{name:'Confirm /compact',exact:true}).click();
    await page.waitForFunction(()=>document.getElementById('delivery-status').textContent.includes('Delivery not confirmed'));
    assert.equal(posts,4);
    await page.reload(); await page.waitForTimeout(3500); assert.equal(posts,4);
    assert.deepEqual(errors,[]);
    console.log('PASS: explicit consent/click, no CtrlEnter, submitted gate, exact observed draft clear, per-thread draft, unknown refresh/no resend.');
  } finally {await browser.close(); fs.rmSync(browserHome,{recursive:true,force:true}); await new Promise(resolve=>server.close(resolve));}
})().catch(error=>{console.error(error);process.exitCode=1;});
