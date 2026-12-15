'use strict';
// Mocked browser only: no live Harken server or prompt dispatch.
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), http = require('node:http'), os = require('node:os');
(async () => {
  const server = http.createServer((req,res) => {
    const name = req.url === '/' ? 'index.html' : req.url.slice(1);
    if (!['index.html','app.js','style.css','vendor/marked.js','vendor/purify.js'].includes(name)) return res.writeHead(404).end();
    res.setHeader('Content-Type', name.endsWith('.js') ? 'application/javascript' : name.endsWith('.css') ? 'text/css' : 'text/html');
    res.end(fs.readFileSync(path.resolve(__dirname,'../ui',name)));
  });
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'harken-queue-browser-'));
  const browser = await chromium.launch({executablePath:process.env.CHROME_BIN || '/usr/bin/google-chrome',headless:true,args:['--no-sandbox'],env:{...process.env,HOME:home}});
  try {
    const page = await browser.newPage(), thread = 'a'.repeat(64), actions = [], errors=[];
    const queue={continue_when_disconnected:true,paused:true,reason:'Recovered; resume required',items:[]};
    page.on('pageerror', e => errors.push(e.message));
    await page.route('**/api/**', async route => {
      if (new URL(route.request().url()).pathname === '/api/health') return route.fulfill({json:{status:'ok',mode:'read-only',server_version:'0.2.2',protocol_version:1}});
      const req=route.request(), url=new URL(req.url()); let data;
      if (req.method()==='POST') {
        assert.equal(url.pathname,'/api/queue');
        const p=req.postDataJSON(); actions.push(p.action);
        if(p.action==='configure') {
          assert.deepEqual(Object.keys(p).sort(), ['action','background','thread']);
          assert.equal(typeof p.background,'boolean');
          queue.continue_when_disconnected=p.background;
        }
        if(p.action==='enqueue') queue.items.push({id:p.item_id,text:p.text,state:'queued'});
        if(p.action==='edit') queue.items.find(i=>i.id===p.item_id).text=p.text;
        if(p.action==='remove') queue.items=queue.items.filter(i=>i.id!==p.item_id);
        if(p.action==='resume') queue.paused=false;
        data={queue};
      } else if(url.pathname==='/api/threads') data={send_enabled:true,queue_enabled:true,threads:[{id:thread,title:'Queue fixture',project:'/fixture',server:'fixture',cli:'claude',status:'working'}]};
      else if(url.pathname==='/api/queue') data={queue};
      else if(url.pathname==='/api/submission') data={submission:null};
      else data={messages:[],notice:'Synthetic'};
      await route.fulfill({json:data});
    });
    await page.goto(`http://127.0.0.1:${server.address().port}/#token=synthetic`);
    await page.locator('button.thread').filter({hasText:'Queue fixture'}).click();
    assert.equal(await page.locator('#send-ack').count(),0);
    await page.locator('#prompt').fill('Queued fixture prompt');
    await page.waitForFunction(()=>!document.getElementById('send-button').disabled);
    await page.locator('#prompt').press('Enter');
    await page.getByText('Queued fixture prompt',{exact:true}).waitFor();
    assert.equal(await page.locator('#prompt').inputValue(),'');
    assert.deepEqual(actions,['enqueue']);
    const background=page.getByLabel('Continue when disconnected');
    assert.equal(await background.isChecked(),true);
    await background.uncheck();
    await page.waitForFunction(()=>!document.querySelector('#prompt-queue input').disabled);
    assert.equal(queue.continue_when_disconnected,false);
    await background.check();
    await page.waitForFunction(()=>!document.querySelector('#prompt-queue input').disabled);
    assert.equal(queue.continue_when_disconnected,true);
    assert.equal(queue.paused,true); // configuration must not resume
    await page.getByRole('button',{name:'Edit',exact:true}).click();
    await page.getByLabel('Edit queued prompt').fill('Edited fixture');
    await page.waitForTimeout(3300);
    assert.equal(await page.getByLabel('Edit queued prompt').inputValue(),'Edited fixture');
    await page.getByRole('button',{name:'Save',exact:true}).click();
    await page.getByText('Edited fixture',{exact:true}).waitFor();
    await page.getByRole('button',{name:'Resume',exact:true}).click();
    await page.getByRole('button',{name:'Pause',exact:true}).waitFor();
    await page.getByRole('button',{name:'Remove',exact:true}).click();
    await page.waitForFunction(()=>!document.querySelector('.queued-card'));
    assert(actions.includes('edit') && actions.includes('remove') && actions.includes('resume'));
    assert.equal(errors.length,0,errors.join('\n'));
    console.log('Mocked queue browser tests passed');
  } finally { await browser.close(); server.close(); fs.rmSync(home,{recursive:true,force:true}); }
})().catch(error=>{console.error(error);process.exitCode=1;});
