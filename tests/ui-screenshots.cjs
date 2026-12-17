'use strict';
// Local synthetic HTTP fixtures only. No Harken server, provider or live CLI.
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), http = require('node:http'), os = require('node:os');
(async () => {
 const root = path.resolve(__dirname, '../ui');
 const server = http.createServer((req,res) => { const name = req.url === '/' ? 'index.html' : req.url.slice(1); if (!['index.html','app.js','style.css','vendor/marked.js','vendor/purify.js'].includes(name)) return res.writeHead(404).end(); res.setHeader('Content-Type', name.endsWith('.js') ? 'application/javascript' : name.endsWith('.css') ? 'text/css' : 'text/html'); res.end(fs.readFileSync(path.join(root,name))); });
 await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
 const home = fs.mkdtempSync(path.join(os.tmpdir(), 'harken-images-browser-'));
 const browser = await chromium.launch({executablePath:process.env.CHROME_BIN || '/usr/bin/google-chrome',headless:true,args:['--no-sandbox'],env:{...process.env,HOME:home}});
 try {
  const page = await browser.newPage(); const a='a'.repeat(64), b='b'.repeat(64); let uploads=0, sends=0, fail=false, release=null, hold=false; const errors=[];
  page.on('pageerror', e=>errors.push(e.message));
  await page.route('**/api/**', async route=> {
      if (new URL(route.request().url()).pathname === '/api/health') return route.fulfill({json:{status:'ok',mode:'read-only',server_version:'0.2.2',protocol_version:1}});
   const req=route.request(), url=new URL(req.url()); assert.equal(req.headers().authorization,'Bearer synthetic');
   if(url.pathname==='/api/attachments') { uploads++; if(hold) await new Promise(resolve=>release=resolve); if(fail) return route.fulfill({status:400,json:{error:'Synthetic image rejection'}}); return route.fulfill({json:{attachment_id:req.postDataJSON().upload_id}}); }
   if(url.pathname==='/api/send') { sends++; const body=req.postDataJSON(); assert.equal(body.thread,a); assert.equal(body.attachment_ids.length,1); return route.fulfill({json:{submission:{state:'submitted',request_id:body.request_id,thread:a}}}); }
   const data=url.pathname==='/api/threads' ? {send_enabled:true,attachments_enabled:true,threads:[{id:a,title:'Alpha fixture',project:'/fixture',server:'fixture',cli:'claude',status:'idle'},{id:b,title:'Beta fixture',project:'/fixture',server:'fixture',cli:'claude',status:'idle'}]} : url.pathname==='/api/submission' ? {send_enabled:true,submission:null} : {messages:[]};
   return route.fulfill({json:data});
  });
  await page.goto(`http://127.0.0.1:${server.address().port}/#token=synthetic`);
  await page.locator('button.thread').filter({hasText:'Alpha fixture'}).click();
  await page.waitForFunction(()=>!document.getElementById('attach-screenshot').disabled);
  const paste=()=>page.evaluate(()=> { const dt=new DataTransfer(); dt.items.add(new File([new Uint8Array([137,80,78,71])],'fixture.png',{type:'image/png'})); document.getElementById('prompt').dispatchEvent(new ClipboardEvent('paste',{clipboardData:dt,bubbles:true,cancelable:true})); });
  await paste(); assert.equal(await page.locator('#screenshot-preview img').count(),1); assert.equal(uploads,0); assert.equal(sends,0);
  await page.locator('button.thread').filter({hasText:'Beta fixture'}).click(); assert.equal(await page.locator('#screenshot-preview img').count(),0);
  await page.locator('button.thread').filter({hasText:'Alpha fixture'}).click(); assert.equal(await page.locator('#screenshot-preview img').count(),1);
  await page.locator('#screenshot-preview button').click(); assert.equal(await page.locator('#screenshot-preview img').count(),0);
  await paste(); fail=true; await page.locator('#send-button').click(); await page.waitForFunction(()=>document.querySelector('#messages .send-rejection')?.textContent.includes('Synthetic image rejection'));
  assert.equal(sends,0); assert.equal(await page.locator('#screenshot-preview img').count(),1);
  fail=false; hold=true; await page.locator('#send-button').click(); await page.waitForTimeout(80);
  await page.locator('button.thread').filter({hasText:'Beta fixture'}).click(); release();
  await page.waitForFunction(()=>!document.getElementById('attach-screenshot').disabled); assert.equal(sends,0);
  await page.locator('button.thread').filter({hasText:'Alpha fixture'}).click(); hold=false; await page.locator('#send-button').click();
  await page.waitForFunction(()=>document.getElementById('delivery-status').textContent.includes('Waiting for session confirmation'));
  assert.equal(sends,1); assert.equal(uploads,2); assert.equal(await page.locator('#screenshot-preview img').count(),0); assert.deepEqual(errors,[]);
  console.log('PASS screenshot local paste, remove, thread scope, failure preservation, upload acknowledgement, thread-change guard and image-only send');
 } finally { await browser.close(); await new Promise(resolve=>server.close(resolve)); fs.rmSync(home,{recursive:true,force:true}); }
})().catch(e=>{ console.error(e); process.exitCode=1; });
