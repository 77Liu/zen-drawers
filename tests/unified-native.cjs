// Run against an isolated --serve-only process on port 19765, with the same state directory.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require(process.env.ZEN_PLAYWRIGHT_PATH||'playwright');
const dataDir=process.env.ZEN_NATIVE_STATE_DIR;
assert.ok(dataDir,'ZEN_NATIVE_STATE_DIR must point to the isolated --data-dir');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.ZEN_CHROME,headless:true});
 try{
 const origin='http://127.0.0.1:19765',ctx=await browser.newContext(),page=await ctx.newPage();
 const initial=await(await page.request.get(origin+'/api/state')).json();
 const headers={'X-Zen-Token':initial.token};
 const qa={kind:'zen-qa',version:1,tags:[],questions:[{id:'native-q',title:'隔离原生保存验证',detail:'旧记录',answer:'',tags:[],topic:'work',createdAt:'2026-11-07T01:00:00Z',answeredAt:null}],assets:[]};
 await page.request.post(origin+'/api/item',{headers,data:{key:'zen-qa-v1',value:JSON.stringify(qa)}});
 await page.goto(origin+'/#qa');await page.locator('[data-qa-id="native-q"] .qa-question-title').click();
 await page.evaluate(()=>document.querySelector('#zen-record-dialog .CodeMirror').CodeMirror.setValue('磁盘持久化记录'));
 assert.equal(await page.evaluate(()=>ZenRecordEditor.prepareToQuit()),true,'原生退出接口须等待落盘');
 const disk=JSON.parse(fs.readFileSync(path.join(dataDir,'state.json'),'utf8'));
 assert.equal(JSON.parse(disk['zen-qa-v1']).questions[0].record,'磁盘持久化记录');
 const other=await browser.newPage();await other.goto(origin+'/#qa');await other.locator('[data-qa-id="native-q"] .qa-question-title').click();
 assert.equal(await other.evaluate(()=>document.querySelector('#zen-record-dialog .CodeMirror').CodeMirror.getValue()),'磁盘持久化记录');
 // Write from the server while the editor still has the old snapshot, then
 // save immediately before its 1.2-second poll can run.
 await other.evaluate(async()=>{
   const snapshot=await(await fetch('/api/state')).json(),q=JSON.parse(snapshot.storage['zen-qa-v1']);q.questions[0].record='另一窗口先保存的内容';
   await fetch('/api/item',{method:'POST',headers:{'Content-Type':'application/json','X-Zen-Token':snapshot.token},body:JSON.stringify({key:'zen-qa-v1',value:JSON.stringify(q)})});
   document.querySelector('#zen-record-dialog .CodeMirror').CodeMirror.setValue('过期窗口的本地输入');
   window.quitResult=await ZenRecordEditor.prepareToQuit();
 });
 assert.equal(await other.evaluate(()=>window.quitResult),false,'旧窗口不得覆盖更新的磁盘内容');
 const after=JSON.parse(fs.readFileSync(path.join(dataDir,'state.json'),'utf8'));
 assert.equal(JSON.parse(after['zen-qa-v1']).questions[0].record,'另一窗口先保存的内容');
 assert.equal(await other.locator('#zen-record-dialog[open]').count(),1);
 console.log('PASS: isolated native disk save, quit flush, independent profile read, stale-window write rejection.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1)});
