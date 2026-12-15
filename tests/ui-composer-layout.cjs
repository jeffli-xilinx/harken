'use strict';
// Fixture-only: no live server, microphone, settings writes, or model calls.
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const output = process.env.SCREENSHOT_DIR || fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'harken-composer-'));
const model = 'A very long attached session model name '.repeat(8);
const threads = ['claude','codex','unknown'].map(cli => ({id:cli,title:cli,cli,model,project:'/fixture',server:'fixture',status:'idle'}));
(async () => {
  fs.mkdirSync(output,{recursive:true});
  const server = http.createServer((req,res) => {
    const name = new URL(req.url,'http://localhost').pathname.slice(1) || 'index.html';
    if (!['index.html','app.js','style.css','vendor/marked.js','vendor/purify.js'].includes(name)) return res.writeHead(404).end();
    res.setHeader('Content-Type',name.endsWith('.js')?'application/javascript':name.endsWith('.css')?'text/css':'text/html');
    res.end(fs.readFileSync(path.join(__dirname,'../ui',name)));
  });
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  let browser;
  try {
    browser = await chromium.launch({executablePath:process.env.CHROME_BIN || '/usr/bin/google-chrome',headless:true,args:['--no-sandbox'],env:{...process.env,HOME:output}});
    const page = await browser.newPage(); const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/api/**',route=>{
      if (new URL(route.request().url()).pathname === '/api/health') return route.fulfill({json:{status:'ok',mode:'read-only',server_version:'0.2.1',protocol_version:1}});
      assert.equal(route.request().method(),'GET');
      const p=new URL(route.request().url()).pathname;
      return route.fulfill({json:p==='/api/threads'?{threads}:p==='/api/dictation/providers'?{providers:[]}:{model,messages:[{role:'assistant',text:'Fixture only.'}]}});
    });
    await page.goto(`http://127.0.0.1:${server.address().port}/#token=fixture`);
    await page.locator('button.thread').filter({hasText:'claude'}).click();
    await page.waitForSelector('article');
    for (const cli of ['claude','codex','unknown','claude']) {
      await page.evaluate(cli=>document.querySelector(`button.thread[data-thread-id="${cli}"]`).click(),cli);
      await page.waitForFunction(cli=>document.querySelector('#title').textContent===cli,cli);
      const svg=page.locator('#model-trigger > svg');
      assert.equal(await svg.count(),1);
      assert.equal(await svg.getAttribute('data-provider-icon'),cli==='claude'?'claude':'generic');
      if(cli==='claude') {
        assert.equal(await svg.getAttribute('viewBox'),'0 0 256 257');
        assert.equal(await svg.locator('path').getAttribute('fill'),'#D97757');
      }
    }
    let cases=0;
    for(const width of [1440,1024,901,900,650,390,320]) for(const font of [16,24]) for(const state of ['idle','recording','recording-draft','speaking','recording-speaking']) {
      await page.setViewportSize({width,height:1000});
      await page.evaluate(({font,state})=>{
        document.documentElement.style.setProperty('--conversation-size',font+'px');
        const recording=state.includes('recording');
        const composer=document.querySelector('.composer');
        composer.classList.toggle('is-recording',recording);
        composer.classList.toggle('has-draft',state==='recording-draft');
        document.querySelector('#recording-progress').hidden=!recording;
        document.querySelector('#speech-stop').hidden=!state.includes('speaking');
        document.querySelector('#prompt').value=state==='recording-draft'?'Retained draft':'';
      },{font,state});
      const result=await page.evaluate(()=>{
        const nodes=[...document.querySelectorAll('.composer button:not(#model-popup button),#prompt,#recording-progress')].filter(el=>el.getClientRects().length);
        const rects=nodes.map(el=>({id:el.id,...Object.fromEntries(['left','right','top','bottom','width'].map(k=>[k,el.getBoundingClientRect()[k]]))}));
        const collisions=[];
        for(let i=0;i<rects.length;i++) for(let j=i+1;j<rects.length;j++) {
          const a=rects[i],b=rects[j];
          if(Math.min(a.right,b.right)-Math.max(a.left,b.left)>.5 && Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>.5) collisions.push([a.id,b.id]);
        }
        return {collisions,rects,overflow:document.documentElement.scrollWidth>innerWidth,font:getComputedStyle(document.querySelector('#prompt')).fontSize,label:getComputedStyle(document.querySelector('#model-label')).position};
      });
      assert.deepEqual(result.collisions,[],JSON.stringify({width,font,state,result}));
      assert.equal(result.overflow,false);
      assert(result.rects.every(r=>r.left>=0 && r.right<=width+.5));
      assert.equal(result.font,font+'px');
      if(width<=900) assert.equal(result.label,'absolute');
      else {
        const trigger = page.locator('#model-trigger');
        const anchor = page.locator('.picker-anchor');
        assert(Math.abs((await trigger.boundingBox()).width - (await anchor.boundingBox()).width) < 1, 'Model button must fill its reserved anchor');
        assert.equal(await page.locator('#model-cli-label').textContent(),'');
        assert.equal(await page.locator('#model-cli-label').isVisible(),false);
        assert((await trigger.boundingBox()).width > 80, 'Desktop picker must not collapse to icon width');
      }
      const prompt=result.rects.find(r=>r.id==='prompt'); if(prompt) assert(prompt.width>=80);
      await page.locator('#model-trigger').click();
      const popup=await page.locator('#model-popup').boundingBox();
      assert(popup.x>=0 && popup.x+popup.width<=width+.5,JSON.stringify({width,popup}));
      await page.keyboard.press('Escape');
      await page.screenshot({path:path.join(output,`${width}-${font}-${state}.png`)});
      cases++;
    }
    assert.deepEqual(errors,[]);
    console.log(`PASS: ${cases} composer geometry/font/state/popup screenshots; Claude/Codex/unknown icon transitions. ${output}`);
  } finally {if(browser) await browser.close();await new Promise(r=>server.close(r));}
})().catch(e=>{console.error(e);process.exitCode=1;});
