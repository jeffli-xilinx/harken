'use strict';
// Synthetic version fixtures only; no sessions or mutation requests.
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
  await new Promise(r => server.listen(0,'127.0.0.1',r));
  const home = fs.mkdtempSync(path.join(os.tmpdir(),'harken-versions-'));
  const browser = await chromium.launch({executablePath:process.env.CHROME_BIN || '/usr/bin/google-chrome',headless:true,args:['--no-sandbox'],env:{...process.env,HOME:home}});
  try {
    for (const health of [{server_version:'0.2.1',protocol_version:1},{},{server_version:'0.3.0',protocol_version:1},{server_version:'0.2.1',protocol_version:2}]) {
      const page = await browser.newPage(); const requests = [];
      await page.route('**/api/**', route => {
        assert.equal(route.request().method(),'GET');
        const name = new URL(route.request().url()).pathname; requests.push(name);
        return route.fulfill({json:name === '/api/health' ? health : name === '/api/threads' ? {send_enabled:true,queue_enabled:true,threads:[]} : {providers:[]}});
      });
      await page.goto(`http://127.0.0.1:${server.address().port}/#token=synthetic`);
      const compatible = health.server_version === '0.2.1' && health.protocol_version === 1;
      await page.waitForFunction(() => document.getElementById('about-compatibility').textContent.length > 0);
      await page.locator('#settings-trigger').click();
      assert.match(await page.locator('#about-ui').textContent(), /0.2.1.*protocol 1/);
      assert.equal(await page.locator('#about-desktop').isVisible(), false);
      if (compatible) assert.match(await page.locator('#about-compatibility').textContent(), /Matching/);
      else {
        assert.match(await page.locator('#notice').textContent(), /version mismatch.*0.2.1.*Install matching/);
        assert.equal(requests.includes('/api/threads'), false);
        assert.equal(await page.locator('#send-button').isDisabled(), true);
        const error = await page.evaluate(() => mutationFetch('/api/queue',{method:'POST'}).catch(e => e.message));
        assert.match(error, /version mismatch/);
      }
      assert.equal(requests.filter(p=>p==='/api/health').length,1);
      await page.close();
    }
    console.log('PASS: matching, legacy, version and protocol mismatch; About and blocked mutations.');
  } finally { await browser.close(); await new Promise(r=>server.close(r)); }
})().catch(error=>{console.error(error);process.exitCode=1;});
