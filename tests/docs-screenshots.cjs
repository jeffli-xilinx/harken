'use strict';
// Public documentation capture. ALL sessions, text, models and media are synthetic.
// No live Harken/Herdr server, credentials, device, provider or external URL is used.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),os=require('node:os');
const root=path.resolve(__dirname,'../ui');
const output=process.env.SCREENSHOT_DIR || path.resolve(__dirname,'../docs/images');
const version=JSON.parse(fs.readFileSync(path.resolve(__dirname,'../package.json'))).version;
const threads=[
 {id:'a'.repeat(64),title:'Polish the welcome screen',project:'/workspace/atlas',server:'demo-host',cli:'claude',status:'idle'},
 {id:'b'.repeat(64),title:'Review keyboard navigation',project:'/workspace/atlas',server:'demo-host',cli:'claude',status:'working'},
 {id:'c'.repeat(64),title:'Add connection recovery tests',project:'/workspace/beacon',server:'demo-host',cli:'claude',status:'done'},
 {id:'d'.repeat(64),title:'Improve the settings layout',project:'/workspace/beacon',server:'demo-host',cli:'claude',status:'idle'},
 {id:'e'.repeat(64),title:'Write the getting-started guide',project:'/workspace/atlas',server:'demo-host',cli:'claude',status:'idle'}
];
const messages=[
 {id:'demo-user',role:'user',timestamp:'2026-01-01T09:40:00Z',text:'Make the welcome screen easier to use on a phone. Keep the layout compact and preserve keyboard navigation.'},
 {id:'demo-assistant',role:'assistant',timestamp:'2026-01-01T09:41:00Z',text:'## A clearer welcome screen\n\nThe update keeps the same workflow with less visual clutter.\n\n- **Compact layout:** the composer grows as your prompt gets longer.\n- **Keyboard friendly:** numbered threads and recent-thread switching stay available.\n- **Phone ready:** secondary actions live in the More menu.\n\nThe layout checks pass at desktop and phone widths. Paste a screenshot if you want to discuss a specific detail.'}
];
(async()=>{
 fs.mkdirSync(output,{recursive:true});
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'harken-docs-browser-'));
 const server=http.createServer((req,res)=>{
  const name=new URL(req.url,'http://localhost').pathname.slice(1)||'index.html';
  if(!['index.html','app.js','style.css','vendor/marked.js','vendor/purify.js','favicon.svg','favicon.png'].includes(name))return res.writeHead(404).end();
  res.setHeader('Content-Type',name.endsWith('.js')?'application/javascript':name.endsWith('.css')?'text/css':name.endsWith('.svg')?'image/svg+xml':name.endsWith('.png')?'image/png':'text/html');
  res.end(fs.readFileSync(path.join(root,name)));
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const base='http://127.0.0.1:'+server.address().port;
 const browser=await chromium.launch({executablePath:process.env.CHROME_BIN||'/usr/bin/google-chrome',headless:true,args:['--no-sandbox'],env:{...process.env,HOME:home}});
 const evidence=[];
 try{
  const context=await browser.newContext({viewport:{width:1440,height:960},locale:'en-US',timezoneId:'UTC',colorScheme:'dark'});
  const errors=[],mutations=[];
  await context.route('**/*',async route=>{
   const request=route.request(),url=new URL(request.url());
   assert.equal(url.origin,base,'Documentation capture must never access an external service');
   if(!url.pathname.startsWith('/api/'))return route.continue();
   assert.equal(request.headers().authorization,'Bearer synthetic-docs-only');
   if(request.method()!=='GET'){mutations.push(url.pathname);return route.fulfill({status:400,json:{error:'Documentation fixture never dispatches actions'}});}
   let data;
   if(url.pathname==='/api/health')data={status:'ok',server_version:version,protocol_version:1};
   else if(url.pathname==='/api/threads')data={send_enabled:true,queue_enabled:true,attachments_enabled:true,interrupt_enabled:true,allowed_skills:[],threads};
   else if(url.pathname==='/api/submission')data={submission:null};
   else if(url.pathname==='/api/queue')data={queue:{paused:true,reason:'Paused for review',continue_when_disconnected:false,items:[]}};
   else if(url.pathname==='/api/models')data={options:[{model:'demo-balanced',label:'Configured model',description:'Synthetic model label for documentation'}]};
   else if(url.pathname==='/api/dictation/providers')data={providers:[{id:'local',configured:true,local:true,has_cost:false,model:'Whisper medium.en (demo)'}]};
   else if(url.pathname==='/api/messages')data={model:'demo-balanced',messages};
   else throw Error('Unexpected API route '+url.pathname);
   return route.fulfill({json:data});
  });
  const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
  await page.goto(base+'/#token=synthetic-docs-only');
  await page.locator('button.thread').first().click();
  await page.waitForFunction(()=>statusReady.has(selected)&&document.querySelector('article.assistant')&&!busy);
  await page.evaluate(()=>loadModelCatalog());
  await page.addStyleTag({content:'.docs-demo-mark{position:fixed;top:8px;left:50%;transform:translateX(-50%);z-index:9999;background:#202023;color:#c3c3c8;border:1px solid #45454b;border-radius:5px;padding:2px 7px;font:10px system-ui;pointer-events:none}'});
  await page.evaluate(()=>{const mark=document.createElement('div');mark.className='docs-demo-mark';mark.textContent='SYNTHETIC DEMO';document.body.append(mark);});
  async function capture(name,locator=page){
   assert(!page.url().includes('token'));
   assert.equal(await page.locator('#web-token').inputValue(),'');
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Page must not overflow');
   const text=await page.locator('body').innerText();
   assert(!/gitenterprise|\.amd\.com|\.xilinx\.com|\/(?:scratch|home|proj|wrk)\/|synthetic-docs-only/.test(text),'Private or credential text must not be visible');
   const destination=path.join(output,name+'.png');
   assert(!fs.existsSync(destination),'Use a new output directory instead of overwriting uninspected images');
   await locator.screenshot({path:destination,animations:'disabled'});
   const size=await locator.boundingBox?.()||page.viewportSize();
   evidence.push({file:name+'.png',width:Math.round(size.width),height:Math.round(size.height),bytes:fs.statSync(destination).size,fixture:'synthetic-only',visibleText:text});
  }
  await page.locator('#prompt').fill('Keep the welcome screen compact. Add a short keyboard hint.');
  await capture('desktop-conversation');
  // Generate a mock application screenshot in memory, not a real captured screen.
  const png=await page.evaluate(()=>{
   const canvas=document.createElement('canvas');canvas.width=640;canvas.height=360;
   const c=canvas.getContext('2d');c.fillStyle='#f5f5f7';c.fillRect(0,0,640,360);c.fillStyle='#202023';c.fillRect(0,0,640,56);
   c.fillStyle='#fff';c.font='bold 20px sans-serif';c.fillText('Atlas - welcome screen',24,36);
   c.fillStyle='#242428';c.font='bold 28px sans-serif';c.fillText('Start something useful.',36,120);
   c.fillStyle='#666';c.font='18px sans-serif';c.fillText('A synthetic screenshot for this demo.',36,158);
   c.fillStyle='#405b91';c.fillRect(36,195,170,48);c.fillStyle='#fff';c.fillText('Create project',53,226);
   c.fillStyle='#777';c.font='14px sans-serif';c.fillText('EXAMPLE ONLY - NO REAL DATA',36,324);
   return canvas.toDataURL('image/png').split(',')[1];
  });
  await page.evaluate(base64=>{
   const bytes=Uint8Array.from(atob(base64),char=>char.charCodeAt(0)),clipboard=new DataTransfer();
   clipboard.items.add(new File([bytes],'synthetic-welcome.png',{type:'image/png'}));
   document.getElementById('prompt').dispatchEvent(new ClipboardEvent('paste',{clipboardData:clipboard,bubbles:true,cancelable:true}));
  },png);
  assert.equal(await page.locator('#screenshot-preview img').count(),1);
  await page.locator('#prompt').fill('Here is the welcome screen. Please keep the button aligned on small screens.');
  await capture('screenshot-paste');
  await page.locator('#screenshot-preview button').click();
  await page.locator('#thread-switcher-trigger').click();await page.locator('#thread-switcher-search').fill('3');
  await capture('thread-switcher',page.locator('#thread-switcher'));
  await page.keyboard.press('Escape');
  await page.locator('#settings-trigger').click();
  await capture('connection-settings',page.locator('#settings-dialog'));
  await page.locator('#dictation').evaluate(node=>node.open=true);
  await page.locator('#voice-settings').scrollIntoViewIfNeeded();
  await capture('voice-settings',page.locator('#settings-dialog'));
  await page.locator('#settings-close').click();
  await page.setViewportSize({width:390,height:844});
  await page.locator('#prompt').fill('Keep the layout simple and easy to scan.');
  await capture('mobile-conversation');
  await page.locator('#sidebar-toggle').click();
  await capture('mobile-threads');
  assert.deepEqual(errors,[]);assert.deepEqual(mutations,[]);
  const manifest=path.join(process.env.DOCS_CAPTURE_REPORT_DIR||home,'capture-evidence.json');
  fs.writeFileSync(manifest,JSON.stringify({version,captures:evidence,errors,mutations},null,2));
  console.log('PASS: '+evidence.length+' sanitized documentation captures; synthetic API/data only; no mutations or external requests.');
  console.log('Evidence: '+manifest);
 }finally{await browser.close();await new Promise(resolve=>server.close(resolve));fs.rmSync(home,{recursive:true,force:true});}
})().catch(error=>{console.error(error);process.exitCode=1;});
