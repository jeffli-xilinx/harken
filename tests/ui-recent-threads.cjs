'use strict';
// Synthetic sessions/native bridge only. No live agent, audio or mutations.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),http=require('node:http'),os=require('node:os');
const root=path.resolve(__dirname,'../ui');
const fixtures=['Alpha','Beta','Gamma','Delta'].map((title,i)=>({id:'fixture-'+i,title,project:'/fixture/project-'+i,server:i%2?'remote':'local',cli:'claude',status:'idle'}));
async function scenario(browser,base,native,mac=false){
 const page=await browser.newPage(),errors=[],mutations=[];let live=[...fixtures];
 page.on('pageerror',e=>errors.push(e.message));
 function data(url){const p=new URL(url,base).pathname;if(p==='/api/health')return{status:'ok',server_version:'0.2.2',protocol_version:1};if(p==='/api/threads')return{threads:live};if(p==='/api/dictation/providers')return{providers:[]};return{messages:[]};}
 if(native){await page.exposeFunction('fixtureInvoke',async(command,args)=>{if(command==='native_stt_status'||command==='native_voices')throw Error('Native dictation and voices are outside this fixture');if(command==='app_info')return{version:'0.2.2',protocol_version:1};if(command==='connect'||command==='disconnect')return{};if(command==='get_json')return data(args.path);mutations.push(command);throw Error('Unexpected mutation');});await page.addInitScript(mac=>{if(mac)Object.defineProperty(navigator,'platform',{value:'MacIntel'});window.__TAURI__={core:{invoke:(command,args)=>window.fixtureInvoke(command,args)}};},mac);}
 await page.route('**/api/**',route=>{if(route.request().method()!=='GET'){mutations.push(route.request().url());return route.abort();}return route.fulfill({json:data(route.request().url())});});
 await page.goto(base+'/#token=fixture');
 if(native){await page.locator('#ssh-target').fill('fixture.example');await page.locator('#server-token').fill('fixture');await page.locator('#connect-button').click();}
 await page.locator('button.thread').first().waitFor();
 const choose=async title=>{await page.locator('button.thread').filter({hasText:title}).click();await page.waitForFunction(title=>document.getElementById('title').textContent===title,title);};
 const selected=()=>page.evaluate(()=>selected);
 const chord=native?'Tab':'q',modifier=native?'Control':'Alt';
 const start=async(reverse=false)=>{await page.keyboard.down(modifier);if(reverse)await page.keyboard.down('Shift');await page.keyboard.press(chord);if(reverse)await page.keyboard.up('Shift');};
 const finish=()=>page.keyboard.up(modifier);
 await choose('Alpha');await page.locator('#prompt').fill('Unsent alpha');
 await choose('Beta');await page.locator('#prompt').fill('Unsent beta');
 await choose('Gamma');await page.locator('#prompt').fill('Unsent gamma');
 // Hold previews the previous thread but does not navigate until modifier up.
 await start();assert.equal(await page.locator('#recent-threads').isVisible(),true);
 assert.equal(await page.locator('#recent-results [aria-selected=true]').getAttribute('data-thread-id'),'fixture-1');
 assert.equal(await selected(),'fixture-2');assert.equal(await page.locator('#prompt').inputValue(),'Unsent gamma');
 await finish();assert.equal(await selected(),'fixture-1');assert.equal(await page.locator('#prompt').inputValue(),'Unsent beta');
 assert.equal(await page.locator('#prompt').evaluate(n=>n===document.activeElement),true);
 await start();await finish();assert.equal(await selected(),'fixture-2','Quick chord toggles last two');
 // Repeated cycling uses frozen MRU, not discovery/sidebar order; unvisited
 // Delta is absent. Polling/filtering while open does not retarget candidates.
 await start();assert.equal(await page.locator('#recent-results [role=option]').count(),3);
 live=[...fixtures].reverse();await page.waitForFunction(()=>!busy);await page.evaluate(()=>refresh());
 await page.keyboard.press(chord);assert.equal(await page.locator('#recent-results [aria-selected=true]').getAttribute('data-thread-id'),'fixture-0');
 await finish();assert.equal(await selected(),'fixture-0');assert.equal(await page.locator('#prompt').inputValue(),'Unsent alpha');
 await start(true);assert.equal(await page.locator('#recent-results [aria-selected=true]').getAttribute('data-thread-id'),'fixture-1');
 await finish();assert.equal(await selected(),'fixture-1','Shift cycles reverse MRU');
 // Cancel restores focus, doesn't update selection/recency or stop local voice.
 await start();await page.keyboard.press('Escape');await finish();assert.equal(await selected(),'fixture-1');assert.equal(await page.locator('#prompt').evaluate(n=>n===document.activeElement),true);
 await start();await page.evaluate(()=>window.dispatchEvent(new Event('blur')));await finish();assert.equal(await selected(),'fixture-1');
 // Search filters don't prevent returning to a recently visited, still-live ID.
 await page.locator('#search').fill('Beta');await page.locator('#prompt').focus();await start();await finish();assert.equal(await selected(),'fixture-0');
 await page.locator('#search').fill('');
 // Missing frozen candidate is rejected, not replaced by the next list row.
 await start();live=live.filter(t=>t.id!=='fixture-1');await page.waitForFunction(()=>!busy);await page.evaluate(()=>refresh());await finish();
 assert.equal(await selected(),'fixture-0');assert.equal(await page.locator('#recent-threads').isVisible(),true);assert.match(await page.locator('#recent-status').textContent(),/no longer available/);
 await page.keyboard.press('Escape');live=[...fixtures];await page.waitForFunction(()=>!busy);await page.evaluate(()=>refresh());
 // Dialogs and model picker retain their keys.
 await page.locator('#settings-trigger').click();await start();await finish();assert.equal(await page.locator('#recent-threads').isVisible(),false);await page.locator('#settings-close').click();
 await page.locator('#thread-switcher-trigger').click();await start();await finish();assert.equal(await page.locator('#recent-threads').isVisible(),false);await page.keyboard.press('Escape');
 // Browser Ctrl+Tab remains untouched, while Alt+Q is available everywhere.
 if(!native){const prevented=await page.evaluate(()=>{const event=new KeyboardEvent('keydown',{key:'Tab',ctrlKey:true,bubbles:true,cancelable:true});document.getElementById('prompt').dispatchEvent(event);return event.defaultPrevented;});assert.equal(prevented,false);}
 else {await page.keyboard.down('Alt');await page.keyboard.press('q');assert.equal(await page.locator('#recent-threads').isVisible(),true);await page.keyboard.up('Alt');}
 // Endpoint recency is scoped and changing endpoints cancels a pending choice.
 await start();await page.evaluate(()=>connectionGeneration++);await finish();assert.equal(await page.locator('#recent-threads').isVisible(),true);await page.keyboard.press('Escape');
 assert.deepEqual(mutations,[]);assert.deepEqual(errors,[]);
 await page.close();console.log('PASS: MRU toggle/cycle/reverse, frozen IDs, stale reject, drafts/focus, dialog/browser guards ('+(native?mac?'native Mac':'native Windows':'browser')+')');
}
(async()=>{const server=http.createServer((req,res)=>{const name=req.url==='/'?'index.html':req.url.slice(1);if(!['index.html','app.js','style.css','vendor/marked.js','vendor/purify.js'].includes(name))return res.writeHead(404).end();res.setHeader('Content-Type',name.endsWith('.js')?'application/javascript':name.endsWith('.css')?'text/css':'text/html');res.end(fs.readFileSync(path.join(root,name)));});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const home=fs.mkdtempSync(path.join(os.tmpdir(),'harken-recent-'));
 const browser=await chromium.launch({executablePath:process.env.CHROME_BIN||'/usr/bin/google-chrome',headless:true,args:['--no-sandbox'],env:{...process.env,HOME:home}});
 try{const base='http://127.0.0.1:'+server.address().port;await scenario(browser,base,false);await scenario(browser,base,true);await scenario(browser,base,true,true);}finally{await browser.close();fs.rmSync(home,{recursive:true,force:true});await new Promise(resolve=>server.close(resolve));}
})().catch(error=>{console.error(error);process.exitCode=1;});
