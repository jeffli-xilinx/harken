'use strict';
// All transports are fixtures. Never contacts sessions or sends prompts.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const assert=require('node:assert/strict'), fs=require('node:fs'), path=require('node:path'), http=require('node:http');
const fixtures=Array.from({length:12},(_,i)=>({id:'t'+i,title:'Task '+i,project:'/work/'+(i%2?'beta':'alpha'),cli:'claude',server:'fixture',status:'idle'}));
(async()=>{
 const output=fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'harken-order-'));
 const server=http.createServer((req,res)=>{const file=new URL(req.url,'http://localhost').pathname.slice(1)||'index.html';if(!['index.html','app.js','style.css','vendor/marked.js','vendor/purify.js'].includes(file))return res.writeHead(404).end();res.setHeader('Content-Type',file.endsWith('.js')?'application/javascript':file.endsWith('.css')?'text/css':'text/html');res.end(fs.readFileSync(path.resolve(__dirname,'../ui',file)));});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));let browser;
 try{
 browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_BIN||'/usr/bin/google-chrome',args:['--no-sandbox'],env:{...process.env,HOME:output}});
 const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message));let live=[...fixtures], messages=[{id:'before-clear',role:'user',text:'History before clear'}];
 await page.route('**/api/**',route=>{
      if (new URL(route.request().url()).pathname === '/api/health') return route.fulfill({json:{status:'ok',mode:'read-only',server_version:'0.2.2',protocol_version:1}});assert.equal(route.request().method(),'GET');const u=new URL(route.request().url());return route.fulfill({json:u.pathname==='/api/threads'?{threads:live}:u.pathname==='/api/dictation/providers'?{providers:[]}:{messages}});});
 const base=`http://127.0.0.1:${server.address().port}`;
 const ids=()=>page.locator('button.thread').evaluateAll(ns=>ns.map(n=>n.dataset.threadId));
 const menu=id=>page.locator(`.thread-row[data-thread-id="${id}"] .thread-actions`);
 const move=async(id,label)=>{await menu(id).click();await page.getByRole('menuitem',{name:label,exact:true}).click();};
 await page.goto(base);await page.waitForSelector('button.thread');await move('t0','Move down');
 assert.deepEqual((await ids()).slice(0,3),['t1','t0','t2']);assert.equal(await page.evaluate(()=>localStorage.getItem('harken.selectedThread')),null);
 await page.reload();await page.waitForSelector('button.thread');assert.equal((await ids())[0],'t1');
 await page.locator('#search').fill('alpha');await move('t0','Move down');await page.locator('#search').fill('');assert.deepEqual((await ids()).slice(0,5),['t1','t2','t0','t3','t4']);
 await page.keyboard.press('Control+1');assert.equal(await page.evaluate(()=>localStorage.getItem('harken.selectedThread')),'t1');
 await page.waitForSelector('#messages article');
 messages=[];await page.waitForTimeout(3300);assert.match(await page.locator('#messages').innerText(),/History before clear/);
 messages=[{id:'after-clear',role:'assistant',text:'Response in fresh context'}];await page.waitForTimeout(3300);
 assert.match(await page.locator('#messages').innerText(),/History before clear/);assert.match(await page.locator('#messages').innerText(),/Response in fresh context/);
 assert.equal((await ids())[0],'t1');assert.equal(await page.evaluate(()=>selected),'t1');
 await page.keyboard.press('Control+Shift+k');await page.locator('#thread-switcher-search').fill('10');assert.equal(await page.locator('#thread-switcher-results [role=option]').getAttribute('data-thread-id'),(await ids())[9]);await page.keyboard.press('Escape');
 live=[...fixtures].reverse();live.push({...fixtures[0],id:'new',title:'New task'});await page.waitForTimeout(3300);assert.equal((await ids()).at(-1),'new');assert.equal((await ids())[0],'t1');
 await menu('t1').click();await page.waitForTimeout(3300);assert.equal(await page.getByRole('menuitem',{name:'Move down',exact:true}).evaluate(n=>n===document.activeElement),true);await page.keyboard.press('Escape');assert.equal(await menu('t1').evaluate(n=>n===document.activeElement),true);
 // A stale identity cannot be moved after polling removes it.
 await menu('t0').click();live=live.filter(t=>t.id!=='t0');await page.waitForTimeout(3300);await page.getByRole('menuitem',{name:'Move down',exact:true}).click();assert(!(await ids()).includes('t0'));
 // Pointer capture and polling preserve a drag; release never selects the source.
 const before=await ids(),source=page.locator(`.thread-row[data-thread-id="${before[1]}"] .thread-drag`),target=page.locator(`.thread-row[data-thread-id="${before[3]}"]`);const s=await source.boundingBox(),t=await target.boundingBox();
 await page.mouse.move(s.x+8,s.y+12);await page.mouse.down();await page.mouse.move(t.x+80,t.y+12,{steps:8});await page.waitForTimeout(3300);await page.mouse.up();assert.equal((await ids())[3],before[1]);assert.equal(await page.evaluate(()=>localStorage.getItem('harken.selectedThread')),'t1');
 await page.setViewportSize({width:390,height:844});await page.locator('#sidebar-toggle').click();await move((await ids())[1],'Move up');assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 await page.evaluate(()=>{document.documentElement.style.setProperty('--conversation-size','16px');});assert.equal(await page.locator('.thread-number').first().evaluate(n=>getComputedStyle(n).fontSize),'16px');
 // A different browser origin must not inherit this endpoint's order.
 const other=await browser.newPage();await other.route('**/api/**',r=>r.fulfill({json:{server_version:'0.2.2',protocol_version:1,threads:fixtures,providers:[],messages:[]}}));await other.goto(base.replace('127.0.0.1','localhost'));await other.waitForSelector('button.thread');assert.equal(await other.locator('button.thread').first().getAttribute('data-thread-id'),'t0');await other.close();
 // Desktop order is isolated by the successfully connected SSH target.
 const d=await browser.newPage();await d.addInitScript(fixtures=>{window.__TAURI__={core:{invoke:async(c,a)=>c==='app_info'?{version:'0.2.2',protocol_version:1}:c==='get_json'?(a.path==='/api/health'?{server_version:'0.2.2',protocol_version:1}:a.path==='/api/threads'?{threads:fixtures}:{providers:[],messages:[]}):undefined}};},fixtures);
 await d.goto(base);const connect=async host=>{await d.locator('#ssh-target').fill(host);await d.locator('#server-token').fill('fixture');await d.locator('#connect-button').click();await d.waitForSelector('button.thread');};await connect('host-a');await d.locator('.thread-actions').first().click();await d.getByRole('menuitem',{name:'Move down',exact:true}).click();await d.locator('#disconnect-button').click();await connect('host-b');assert.equal(await d.locator('button.thread').first().getAttribute('data-thread-id'),'t0');await d.locator('#disconnect-button').click();await connect('host-a');assert.equal(await d.locator('button.thread').first().getAttribute('data-thread-id'),'t1');await d.close();
 assert.deepEqual(errors,[]);console.log('PASS: reorder, filtered hidden slots, persistence, shortcuts, switcher numbers, append/poll stability, menu focus, stale identity, pointer drag, 390px layout, number font, origin and SSH scope isolation');
 }finally{if(browser)await browser.close();await new Promise(r=>server.close(r));}
})().catch(e=>{console.error(e);process.exitCode=1;});
