const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require(process.env.ZEN_PLAYWRIGHT_PATH || 'playwright');
const fixture = {
  drawers: {version:1,drawers:[{id:'p0',name:'P0',color:'#74816a'}],tags:[{id:'work',name:'工作记录',color:'#74816a'}],tasks:[{id:'task1',text:'统一编辑测试需求',notes:'## 旧记录\n\n保留中文与 **粗体**。\n\n```js\nconst value = 1;\n\nconsole.log(value);\n```\n\n| 名称 | 值 |\n| --- | --- |\n| 甲 | 1 |\n\n![旧图片](zen-image:image1.png)\n\n<custom>原样保留</custom>',tags:['work'],zone:'p0',topic:'work',attachments:[{id:'file1',type:'file',name:'旧附件.txt',mime:'text/plain',size:12},{id:'image1',type:'file',name:'旧图片.png',mime:'image/png',size:68}]}],done:[],theme:'light'},
  qa: {kind:'zen-qa',version:1,tags:[{id:'tag1',name:'复盘',color:'#768166'}],questions:[{id:'q1',title:'待跟进的旧问题',detail:'背景记录\n\n![旧图片](zen-image:image1.png)',answer:'',tags:['tag1'],topic:'work',createdAt:'2026-11-01T01:00:00Z',answeredAt:null},{id:'q2',title:'已有正式回答的问题',detail:'已有背景',answer:'已有正式回答',tags:['tag1'],topic:'work',createdAt:'2026-11-01T01:00:00Z',answeredAt:'2026-11-02T01:00:00Z'}],assets:[{id:'image1',name:'旧图片.png',mime:'image/png',size:68}]},
  drafts:{q1:'未提交回答草稿',q2:'不同的未提交草稿'}
};
fixture.drawers.tasks.push({id:'task2',text:'顺序应保持的第二条',notes:'',tags:[],zone:'p0',topic:'work',attachments:[]});
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.ZEN_CHROME,headless:true});
 try {
  const context=await browser.newContext({viewport:{width:1440,height:1100},acceptDownloads:true});
  await context.addInitScript(f=>{if(!localStorage.getItem('zen-drawers-v1')){localStorage.setItem('zen-drawers-v1',JSON.stringify(f.drawers));localStorage.setItem('zen-qa-v1',JSON.stringify(f.qa));localStorage.setItem('zen-qa-answer-drafts-v1',JSON.stringify(f.drafts));}},fixture);
  const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  page.on('dialog',d=>d.accept());
  await page.goto(pathToFileURL(path.resolve(__dirname,'../Zen抽屉.html')).href+'?standalone');
  await page.locator('.task[data-id="task1"]').waitFor();
  await page.evaluate(async()=>{const db=await new Promise((ok,no)=>{const r=indexedDB.open('zen-drawers-files',1);r.onupgradeneeded=()=>r.result.createObjectStore('files');r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error);});await new Promise((ok,no)=>{const tx=db.transaction('files','readwrite');tx.objectStore('files').put(new Blob(['old-content!'],{type:'text/plain'}),'file1');const bytes=Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII='),c=>c.charCodeAt(0));tx.objectStore('files').put(new Blob([bytes],{type:'image/png'}),'image1');tx.oncomplete=ok;tx.onerror=()=>no(tx.error);});db.close();});
  await page.locator('.task[data-id="task1"] .task-text').click();
  assert.equal(await page.locator('#zen-record-dialog[open]').count(),1,'单击需求标题应直接打开共用编辑器');
  const cmValue=()=>page.evaluate(()=>document.querySelector('#zen-record-dialog .CodeMirror').CodeMirror.getValue());
  const setValue=body=>page.evaluate(body=>document.querySelector('#zen-record-dialog .CodeMirror').CodeMirror.setValue(body),body);
  assert.equal(await cmValue(),fixture.drawers.tasks[0].notes);
  await page.locator('[data-record-mode="source"]').click();
  await page.locator('[data-record-mode="live"]').click();
  assert.equal(await cmValue(),fixture.drawers.tasks[0].notes,'模式往返不改变任意 Markdown 原文');
  assert.ok(await page.locator('.zen-rendered-block').count()>0,'即时渲染呈现非当前块');
  await page.locator('#zen-record-dialog').screenshot({path:path.resolve(__dirname,'../work/unified-editor-task.png')});
  const oldDownload=page.waitForEvent('download');await page.locator('#zen-record-attachments a').filter({hasText:'旧附件.txt'}).click();
  assert.equal(require('node:fs').readFileSync(await(await oldDownload).path(),'utf8'),'old-content!');
  const modified=fixture.drawers.tasks[0].notes+'\n\n新记录';await setValue(modified);
  // Clicking the backdrop is also a save-and-close path.
  await page.mouse.click(5,5);
  await page.waitForFunction(()=>!document.querySelector('#zen-record-dialog').open);
  let tasks=await page.evaluate(()=>JSON.parse(localStorage.getItem('zen-drawers-v1')));
  assert.equal(tasks.tasks[0].notes,modified);assert.deepEqual(tasks.tasks[0].attachments,fixture.drawers.tasks[0].attachments);
  await page.locator('.task[data-id="task1"] .task-text').click();
  await page.locator('#zen-record-complete').click();
  await page.waitForFunction(()=>!document.querySelector('#zen-record-dialog').open);
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('zen-drawers-v1')).done.length),0);
  await page.locator('[data-id="task1"] .task-complete').click();
  await page.waitForFunction(()=>JSON.parse(localStorage.getItem('zen-drawers-v1')).done.length===1);
  tasks=await page.evaluate(()=>JSON.parse(localStorage.getItem('zen-drawers-v1')));assert.equal(tasks.done[0].notes,modified);assert.equal(tasks.done[0].attachments.length,2);
  await page.locator('#undo').click();
  await page.locator('#nav-qa').click();await page.locator('[data-qa-id="q1"] .qa-question-title').click();
  let body=await cmValue();assert.match(body,/背景记录/);assert.match(body,/未提交回答草稿/);assert.match(body,/zen-image:image1.png/);
  await setValue(body+'\n\n新增结论');await page.locator('#zen-record-close').click();
  await page.waitForFunction(()=>!document.querySelector('#zen-record-dialog').open);
  let qa=await page.evaluate(()=>JSON.parse(localStorage.getItem('zen-qa-v1'))),q=qa.questions.find(q=>q.id==='q1');
  assert.equal(q.detail,fixture.qa.questions[0].detail);assert.equal(q.answer,'');assert.equal(q.completed,false,'正文非空不能自动完成');assert.match(q.record,/新增结论/);
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('zen-qa-answer-drafts-v1')).q1),'未提交回答草稿');
  await page.locator('[data-qa-id="q1"] .qa-question-title').click();body=await cmValue();assert.equal(body,q.record,'重复打开不重复合并旧草稿');
  await page.locator('#zen-record-dialog').screenshot({path:path.resolve(__dirname,'../work/unified-editor-qa.png')});
  await page.locator('#zen-record-complete').click();await page.waitForFunction(()=>!document.querySelector('#zen-record-dialog').open);
  await page.locator('[data-qa-id="q1"] .task-complete').click();
  await page.waitForFunction(()=>JSON.parse(localStorage.getItem('zen-qa-v1')).questions.find(q=>q.id==='q1').completed===true);
  assert.equal(await page.locator('#qa-answer-dialog[open]').count(),0);
  await page.locator('#undo').click();await page.locator('[data-qa-id="q1"] .qa-question-title').click();
  // A failed store write must retain the open editor and unsaved text.
  await page.evaluate(()=>{window.originalStorageSet=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(k==='zen-qa-v1')throw Error('test disk full');return window.originalStorageSet.call(this,k,v);};});
  await setValue(body+'\n\n保存失败仍应保留');await page.locator('#zen-record-close').click();
  await page.waitForFunction(()=>document.querySelector('#zen-record-status').textContent.includes('失败'));
  assert.equal(await page.locator('#zen-record-dialog[open]').count(),1);assert.match(await cmValue(),/保存失败仍应保留/);
  await page.evaluate(()=>{Storage.prototype.setItem=window.originalStorageSet;});await page.locator('#zen-record-close').click();await page.waitForFunction(()=>!document.querySelector('#zen-record-dialog').open);
  // Validate legacy completed answer + distinct draft directly through the real shared model.
  const merged=await page.evaluate(()=>{const q=JSON.parse(localStorage.getItem('zen-qa-v1')).questions.find(q=>q.id==='q2');return{body:ZenRecordModel.questionBody(q,'不同的未提交草稿'),done:ZenRecordModel.questionDone(q)};});
  assert.match(merged.body,/已有背景/);assert.match(merged.body,/已有正式回答/);assert.match(merged.body,/不同的未提交草稿/);assert.equal(merged.done,true);
  // The QA export includes both legacy image bytes and newly added arbitrary files.
  await page.locator('[data-qa-id="q1"] .qa-question-title').click();
  await page.locator('#zen-record-files').setInputFiles({name:'新增附件.txt',mimeType:'text/plain',buffer:Buffer.from('new attachment')});
  await page.locator('#zen-record-attachments a').filter({hasText:'新增附件.txt'}).waitFor();
  await page.locator('#zen-record-close').click();await page.waitForFunction(()=>!document.querySelector('#zen-record-dialog').open);
  await page.locator('#settings').click();const exported=page.waitForEvent('download');await page.locator('#export').click();
  const backup=JSON.parse(require('node:fs').readFileSync(await(await exported).path(),'utf8'));
  assert.match(backup.questions.find(q=>q.id==='q1').record,/保存失败仍应保留/);
  assert.equal(backup.questions.find(q=>q.id==='q1').attachments[0].data,'data:text/plain;base64,bmV3IGF0dGFjaG1lbnQ=');
  assert.ok(backup.assets[0].data.startsWith('data:image/png;base64,'));assert.equal(backup.drafts.q2,'不同的未提交草稿');
  const restored=await browser.newContext({acceptDownloads:true});const importedPage=await restored.newPage();
  await importedPage.goto(pathToFileURL(path.resolve(__dirname,'../Zen抽屉.html')).href+'?standalone');await importedPage.locator('#nav-qa').click();
  await importedPage.locator('#qa-import-file').setInputFiles({name:'qa-backup.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(backup))});
  await importedPage.locator('#qa-confirm-import').click();await importedPage.waitForFunction(()=>!document.querySelector('#qa-import-dialog').open);
  await importedPage.locator('[data-qa-id="q1"] .qa-question-title').click();
  assert.match(await importedPage.evaluate(()=>document.querySelector('#zen-record-dialog .CodeMirror').CodeMirror.getValue()),/保存失败仍应保留/);
  const restoredFile=importedPage.waitForEvent('download');await importedPage.locator('#zen-record-attachments a').filter({hasText:'新增附件.txt'}).click();
  assert.equal(require('node:fs').readFileSync(await(await restoredFile).path(),'utf8'),'new attachment');
  await importedPage.locator('#zen-record-close').click();await importedPage.locator('#completed').click();
  await importedPage.locator('#qa-history-list .qa-history-title').filter({hasText:'已有正式回答的问题'}).click();await importedPage.locator('#qa-history-edit-question').click();
  const legacyBody=await importedPage.evaluate(()=>document.querySelector('#zen-record-dialog .CodeMirror').CodeMirror.getValue());
  assert.match(legacyBody,/已有背景/);assert.match(legacyBody,/已有正式回答/);assert.match(legacyBody,/不同的未提交草稿/);
  assert.equal(await importedPage.locator('#zen-record-complete').innerText(),'确定');
  for(const size of [{width:800,height:600},{width:390,height:844}]){await importedPage.setViewportSize(size);const bounds=await importedPage.locator('#zen-record-dialog').boundingBox();assert.ok(bounds.x>=0&&bounds.y>=0&&bounds.x+bounds.width<=size.width+1&&bounds.y+bounds.height<=size.height+1);assert.ok(await importedPage.locator('#zen-record-complete').isVisible());}
  await importedPage.locator('#zen-record-close').click();
  await importedPage.locator('#qa-history-dialog [data-qa-close]').last().click();
  await importedPage.locator('[data-qa-id="q1"] .qa-question-title').click();
  await importedPage.evaluate(()=>{window.originalPut=IDBObjectStore.prototype.put;IDBObjectStore.prototype.put=function(){throw Error('test file write failed')};});
  await importedPage.locator('#zen-record-files').setInputFiles({name:'应可重试的附件.txt',mimeType:'text/plain',buffer:Buffer.from('retry payload')});
  await importedPage.waitForFunction(()=>document.querySelector('#zen-record-status').textContent.includes('失败'));
  await importedPage.locator('#zen-record-close').click();
  assert.equal(await importedPage.locator('#zen-record-dialog[open]').count(),1,'附件写入失败不能静默关闭');
  await importedPage.evaluate(()=>{IDBObjectStore.prototype.put=window.originalPut;});
  await importedPage.locator('#zen-record-retry').click();
  await importedPage.locator('#zen-record-attachments a').filter({hasText:'应可重试的附件.txt'}).waitFor();
  await importedPage.locator('#zen-record-close').click();
  // A capture made while filtering work may explicitly choose a different topic.
  await importedPage.locator('#qa-topics [data-topic="work"]').click();
  await importedPage.locator('#qa-title').fill('课题应为生活的收集记录');await importedPage.locator('#qa-expand-detail').click();
  await importedPage.locator('#zen-record-topic-button').click();await importedPage.locator('#zen-record-properties-panel button').filter({hasText:'生活'}).click();
  await importedPage.locator('#zen-record-close').click();await importedPage.locator('#qa-capture button[type=submit]').click();
  assert.equal(await importedPage.evaluate(()=>JSON.parse(localStorage.getItem('zen-qa-v1')).questions.find(q=>q.title==='课题应为生活的收集记录').topic),'life');
  await importedPage.locator('[data-qa-id="q1"] .qa-question-title').click();
  await importedPage.route('https://example.invalid/paste.png',r=>r.abort());
  await importedPage.evaluate(()=>{const dt=new DataTransfer();dt.setData('text/html','<p>失败粘贴的文字必须保留</p><img src="https://example.invalid/paste.png">');document.querySelector('#zen-record-dialog .CodeMirror').dispatchEvent(new ClipboardEvent('paste',{clipboardData:dt,bubbles:true,cancelable:true}));});
  await importedPage.waitForFunction(()=>document.querySelector('#zen-record-status').textContent.includes('图片未能保存'));
  await importedPage.locator('#zen-record-close').click();assert.equal(await importedPage.locator('#zen-record-dialog[open]').count(),1,'整次粘贴失败不能误报已保存并关闭');
  await importedPage.unroute('https://example.invalid/paste.png');
  await importedPage.route('https://example.invalid/paste.png',r=>r.fulfill({status:200,contentType:'image/png',headers:{'access-control-allow-origin':'*'},body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=','base64')}));
  await importedPage.locator('#zen-record-retry').click();await importedPage.waitForFunction(()=>document.querySelector('#zen-record-dialog .CodeMirror').CodeMirror.getValue().includes('失败粘贴的文字必须保留'));
  await importedPage.locator('#zen-record-close').click();
  await restored.close();
  assert.deepEqual(errors,[]);
  console.log('PASS: unified entry, Markdown round-trip, legacy QA/draft preservation, independent completion, task attachment retention, save failure retention.');
 } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exit(1)});
