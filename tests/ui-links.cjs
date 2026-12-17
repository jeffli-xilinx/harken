'use strict';
// Synthetic native bridge; opens no real browser or download.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
(async()=>{
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'harken-links-'));
 const browser=await chromium.launch({executablePath:process.env.CHROME_BIN || '/usr/bin/google-chrome',headless:true,args:['--no-sandbox'],env:{...process.env,HOME:home}});
 try{
  const page=await browser.newPage();
  await page.addInitScript(()=>{window.opened=[];window.__TAURI__={core:{invoke:async(command,args)=>{
   if(command==='app_info')return {version:'0.2.2',protocol_version:1};
   if(command==='open_external'){window.opened.push(args.url);return;}
   if(command==='get_json'&&args.path==='/api/dictation/providers')return {providers:[]};
   throw Error('Unexpected command '+command);
  }}};});
  await page.goto('file://'+path.resolve(__dirname,'../ui/index.html'));
  await page.evaluate(()=>{const node=document.createElement('div');node.id='link-fixture';node.append(renderMarkdown('[Editable presentation](https://example.com/deck.pptx)\n\n[Unsafe](javascript:alert(1))\n\n[Credentials](https://user:pass@example.com)'));document.querySelector('#messages').append(node);});
  const before=page.url();
  await page.getByRole('link',{name:'Editable presentation'}).click();
  assert.deepEqual(await page.evaluate(()=>window.opened),['https://example.com/deck.pptx']);
  assert.equal(page.url(),before);
  assert.equal(await page.locator('#link-fixture a[href]').count(),1);
  console.log('PASS: desktop HTTP link invokes restricted opener without webview navigation; unsafe links disabled');
 }finally{await browser.close();fs.rmSync(home,{recursive:true,force:true});}
})().catch(error=>{console.error(error);process.exitCode=1;});
