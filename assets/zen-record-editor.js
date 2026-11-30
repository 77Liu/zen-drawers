/* One document, one Markdown source. Both products supply persistence adapters. */
window.ZenRecordEditor = (() => {
  const dialog = document.createElement('dialog');
  dialog.id = 'zen-record-dialog';
  dialog.setAttribute('aria-label', '编辑记录');
  dialog.innerHTML = `<div class="zen-record-shell">
    <header class="zen-record-chrome"><span>ZEN <span class="zen-record-slash">/</span> <span id="zen-record-kind"></span></span><div><button type="button" id="zen-record-more" aria-label="更多操作" aria-expanded="false">···</button><button type="button" id="zen-record-close" aria-label="保存并关闭">×</button></div></header>
    <div class="zen-record-menu" id="zen-record-menu" hidden><button type="button" id="zen-record-export">导出当前 Markdown</button><button type="button" id="zen-record-discard" hidden>放弃未保存修改并关闭…</button><button type="button" id="zen-record-delete" class="danger">删除这条记录…</button></div>
    <div class="zen-record-scroll"><div class="zen-record-document">
      <textarea id="zen-record-title" rows="1" aria-label="标题" placeholder="写一个标题" spellcheck="false"></textarea>
      <div class="zen-record-heading"><div class="zen-record-tools" role="toolbar" aria-label="正文工具">
        <button type="button" data-insert="heading" aria-label="插入标题" title="标题"><span aria-hidden="true">H₂</span></button>
        <button type="button" data-insert="bold" aria-label="加粗" title="加粗"><b aria-hidden="true">B</b></button>
        <button type="button" data-insert="list" aria-label="插入列表" title="列表"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6h11M9 12h11M9 18h11"/><path d="M4 6h.1M4 12h.1M4 18h.1" stroke-width="3"/></svg></button>
        <button type="button" data-insert="quote" aria-label="插入引用" title="引用"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 5v14M11 7h9M11 12h9M11 17h6"/></svg></button>
        <button type="button" data-insert="link" aria-label="插入链接" title="链接"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 15 6-6M8 16l-1 1a4 4 0 0 1-6-6l5-5a4 4 0 0 1 6 0M16 8l1-1a4 4 0 0 1 6 6l-5 5a4 4 0 0 1-6 0" transform="translate(1 0) scale(.92)"/></svg></button>
        <button type="button" id="zen-record-add-image" aria-label="添加图片" title="图片"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8" cy="9" r="1.5"/><path d="m4 18 5-5 3 3 4-5 5 6"/></svg></button>
        <button type="button" id="zen-record-add-file" aria-label="添加文件" title="文件"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 16 7-7a3 3 0 0 0-4-4l-8 8a5 5 0 0 0 7 7l9-9M7 14l7-7"/></svg></button>
      </div><div class="zen-record-mode" aria-label="编辑模式"><button type="button" data-record-mode="live">即时渲染</button><button type="button" data-record-mode="source">源码</button></div></div>
      <textarea id="zen-record-body" aria-label="记录正文"></textarea>
      <div class="zen-record-count-row"><span id="zen-record-count"></span></div>
      <div id="zen-record-attachments" aria-label="附件与链接"></div>
    </div></div>
    <div class="zen-record-properties"><button type="button" id="zen-record-topic-button" aria-expanded="false"></button><button type="button" id="zen-record-zone-button" aria-expanded="false"></button><span class="zen-record-property-divider"></span><div id="zen-record-tag-summary"></div><button type="button" id="zen-record-tags-button" aria-expanded="false">＋ 标签</button></div>
    <div id="zen-record-properties-panel" popover="manual" aria-label="选择属性" hidden></div>
    <footer class="zen-record-foot"><span id="zen-record-status" role="status"></span><button type="button" id="zen-record-retry" hidden>重试保存</button><button type="button" id="zen-record-complete" class="primary">确定</button></footer>
    <input type="file" id="zen-record-files" multiple hidden><input type="file" id="zen-record-images" accept="image/png,image/jpeg,image/gif,image/webp,image/avif" multiple hidden>
  </div>`;
  document.body.append(dialog);
  const $ = selector => dialog.querySelector(selector);
  const $$ = selector => Array.from(dialog.querySelectorAll(selector));
  const clone = value => JSON.parse(JSON.stringify(value));
  const topicNames = {work:'工作',study:'学习',life:'生活'};
  const positions = new Map(), urls = new Map(), failedFiles = new Set();
  let options, value, editor, cm, timer, renderingTimer, saving, pasteRetry, marks = [], initializing = false, composing = false, savedJSON = '', pending = 0, closing = false;
  let mode = 'live';
  try { if (localStorage.getItem('zen-record-mode-v1') === 'source') mode = 'source'; } catch (_) {}
  function setStatus(text, error = false) { $('#zen-record-status').textContent = text; $('#zen-record-status').classList.toggle('error', error); $('#zen-record-retry').hidden = !error; $('#zen-record-discard').hidden = !error; }
  function status() { setStatus((value.done ? '✓ 已完成' : '○ 待完成') + ' · 内容已保存'); }
  function fitTitle() { const title=$('#zen-record-title'); title.style.height='auto'; title.style.height=title.scrollHeight+'px'; }
  function snapshot() { return {...clone(value), title:$('#zen-record-title').value, body:cm.getValue()}; }
  function changed() {
    if (initializing || !dialog.open) return;
    $('#zen-record-count').textContent = cm.getValue().replace(/\s/g,'').length + ' 字';
    setStatus('尚未保存'); clearTimeout(timer); timer=setTimeout(()=>flush().catch(()=>{}),500);
  }
  function clearMarks() { marks.forEach(({mark})=>mark.clear()); marks=[]; }
  function clearReplacedAt(from,to) {
    cm.operation(()=>{
      marks=marks.filter(entry=>{
        const range=entry.mark.find();
        if(!range)return false;
        if(entry.replaced && cm.indexFromPos(range.from)<to && cm.indexFromPos(range.to)>from){
          entry.mark.clear();return false;
        }
        return true;
      });
    });
  }
  function sanitizedMarkdown(text) {
    return DOMPurify.sanitize(editor.markdown(text),{ADD_ATTR:['data-zen-image'],FORBID_TAGS:['style','iframe','form','input','button'],FORBID_ATTR:['style']});
  }
  async function loadImages(node) {
    const reader=options?.readFile;
    for(const img of node.querySelectorAll('img[data-zen-image]')) {
      const id=img.dataset.zenImage;
      try {
        if(!urls.has(id)) urls.set(id,URL.createObjectURL(await reader(id)));
        img.src=urls.get(id);
      } catch(_) { img.alt='图片缺失，请从完整备份恢复'; }
    }
  }
  function createLiveMark(spec) {
    const {type,from,to,value}=spec, start=cm.posFromIndex(from),end=cm.posFromIndex(to);
    if(type==='hide')return cm.markText(start,end,{collapsed:true});
    if(!spec.reveal) {
      return cm.markText(start,end,{className:'zen-md-'+type,
        attributes:type==='link'?{'data-zen-link':value,title:'按住 Command 或 Ctrl 点击打开链接'}:undefined});
    }
    const node=document.createElement('span');
    if(type==='block'||type==='image'){
      node.className=type==='block'?'zen-rendered-block qa-markdown':'zen-rendered-image';
      node.innerHTML=sanitizedMarkdown(value);
      if(type==='image'&&node.firstElementChild?.tagName==='P'){
        node.replaceChildren(...node.firstElementChild.childNodes);
      }
      node.querySelectorAll('a').forEach(a=>{a.target='_blank';a.rel='noopener noreferrer';});
    } else {
      node.className='zen-md-'+type;
      if(type==='entity'){
        const decoder=document.createElement('textarea');
        decoder.innerHTML=value;node.textContent=decoder.value;
      } else node.textContent=value;
    }
    node.addEventListener('mousedown',e=>{
      if(e.button!==0||e.target.closest('a'))return;
      e.preventDefault();
      const range=mark.find();
      if(!range)return;
      const index=cm.indexFromPos(range.from);
      mark.clear();
      cm.setCursor(cm.posFromIndex(index+(type==='block'||type==='prefix'||type==='quote'?0:1)));
      cm.focus();
      renderLive();
    });
    const mark=cm.markText(start,end,{replacedWith:node,handleMouseEvents:true,clearOnEnter:true});
    node.addEventListener('load',()=>{if(mark.find())mark.changed();},true);
    if(type==='block'||type==='image')loadImages(node);
    return mark;
  }
  let parsedSource, parsed;
  function renderLive() {
    if(!cm || initializing || composing || !dialog.open || mode!=='live') return;
    const text=cm.getValue();
    if(text!==parsedSource){parsed=ZenMarkdown.liveDecorations(text);parsedSource=text;}
    const selections=cm.hasFocus()?cm.listSelections().map(s=>({from:cm.indexFromPos(s.from()),to:cm.indexFromPos(s.to())})):[];
    const visible=parsed.decorations.filter(({reveal,type})=>!reveal||!selections.some(s=>{
      if(s.from!==s.to)return s.from<reveal.to&&s.to>reveal.from;
      if(['block','prefix','quote'].includes(type))return s.from>=reveal.from&&s.from<=reveal.to;
      return s.from>reveal.from&&s.from<reveal.to;
    }));
    cm.operation(()=>{
      const reusable=new Map();
      const key=(from,to,id)=>JSON.stringify([from,to,id]);
      for(const entry of marks){
        const range=entry.mark.find();
        if(range)reusable.set(key(cm.indexFromPos(range.from),cm.indexFromPos(range.to),entry.id),entry);
      }
      const next=visible.map(spec=>{
        const id=JSON.stringify([spec.type,spec.value]);
        const lookup=key(spec.from,spec.to,id),existing=reusable.get(lookup);
        if(existing)reusable.delete(lookup);
        return {spec,id,existing};
      });
      reusable.forEach(({mark})=>mark.clear());
      marks=next.map(({spec,id,existing})=>existing||{id,mark:createLiveMark(spec),replaced:!!spec.reveal});
    });
  }
  function queueRender() { clearTimeout(renderingTimer);renderingTimer=setTimeout(renderLive,40); }
  function ensureEditor() {
    if(editor)return;
    editor=new EasyMDE({element:$('#zen-record-body'),autoDownloadFontAwesome:false,spellChecker:false,status:false,toolbar:false,autofocus:false,minHeight:'280px',placeholder:'写下你的结论、进展或想法…',indentWithTabs:false,tabSize:2});
    cm=editor.codemirror;cm.getInputField().setAttribute('aria-label','记录正文');
    cm.setOption('mode','null');
    cm.on('change',()=>{changed();queueRender();});cm.on('cursorActivity',queueRender);
    cm.on('focus',queueRender);cm.on('blur',queueRender);
    const host=cm.getWrapperElement();
    host.addEventListener('keydown',e=>{
      if(mode!=='live'||e.isComposing||!['Backspace','Delete'].includes(e.key))return;
      for(const selection of cm.listSelections()){
        let from=cm.indexFromPos(selection.from()),to=cm.indexFromPos(selection.to());
        if(from===to){if(e.key==='Backspace')from--;else to++;}
        clearReplacedAt(from,to);
      }
    },true);
    host.addEventListener('mousedown',e=>{
      const link=e.target.closest('[data-zen-link]');
      if(!link||e.button!==0||!(e.metaKey||e.ctrlKey))return;
      const node=document.createElement('template');
      node.innerHTML=sanitizedMarkdown(link.dataset.zenLink+'\n\n'+(parsed?.references||''));
      const anchor=node.content.querySelector('a[href]');
      if(anchor){e.preventDefault();e.stopPropagation();window.open(anchor.href,'_blank','noopener,noreferrer');}
    },true);
    host.addEventListener('compositionstart',()=>{composing=true;});host.addEventListener('compositionend',()=>{composing=false;changed();queueRender();});
    ZenMarkdown.bind(null,uploadImage,msg=>setStatus(msg,true),cm,result=>{pasteRetry=result?.retry||null;});
    host.addEventListener('dragover',e=>{if([...e.dataTransfer.items].some(i=>i.kind==='file'))e.preventDefault();});
    host.addEventListener('drop',e=>{const files=[...e.dataTransfer.files];if(!files.length)return;e.preventDefault();e.stopPropagation();const pos=cm.coordsChar({left:e.clientX,top:e.clientY});cm.setCursor(pos);ingest(files);},true);
  }
  function updateMeta() {
    $('#zen-record-topic-button').textContent=topicNames[value.topic]+' ⌄';
    $('#zen-record-zone-button').textContent=options.zones?.find(z=>z.id===value.zone)?.name+' ⌄';
    if(!options.zones)$('#zen-record-zone-button').textContent=value.done?'已完成':'待完成';
    $('#zen-record-complete').textContent='确定';
    $('#zen-record-zone-button').disabled=!options.zones;
    const summary=$('#zen-record-tag-summary');summary.replaceChildren();
    (options.tags||[]).filter(tag=>value.tags.includes(tag.id)).forEach(tag=>{const b=document.createElement('button');b.type='button';b.textContent='# '+tag.name;b.onclick=()=>toggleProperties('tags',$('#zen-record-tags-button'));summary.append(b);});
  }
  let propertyKind=null, propertyAnchor=null;
  function positionMenu(panel,anchor,side=false) {
    const bounds=dialog.getBoundingClientRect(),r=anchor.getBoundingClientRect();
    if(side&&panel.showPopover){panel.style.left=Math.max(8,Math.min(r.right+6,innerWidth-panel.offsetWidth-8))+'px';panel.style.top=Math.max(8,Math.min(r.top+(r.height-panel.offsetHeight)/2,innerHeight-panel.offsetHeight-8))+'px';return;}
    panel.style.left=Math.max(10,Math.min((side?r.right+6:r.left)-bounds.left,bounds.width-panel.offsetWidth-12))+'px';
    panel.style.top=Math.max(48,Math.min(r.top-bounds.top-panel.offsetHeight-8,bounds.height-panel.offsetHeight-12))+'px';
  }
  function hideProperties(){ const panel=$('#zen-record-properties-panel');if(panel.hidePopover&&panel.matches(':popover-open'))panel.hidePopover();panel.hidden=true;propertyKind=null;['topic','zone','tags'].forEach(k=>$('#zen-record-'+k+'-button').setAttribute('aria-expanded','false')); }
  function renderProperties(){
    const panel=$('#zen-record-properties-panel');panel.replaceChildren();
    panel.setAttribute('aria-label',{topic:'课题',zone:'抽屉',tags:'标签'}[propertyKind]);
    const items=propertyKind==='topic'?Object.entries(topicNames).map(([id,name])=>({id,name})):propertyKind==='zone'?options.zones:options.tags||[];
    for(const item of items||[]){const b=document.createElement('button');b.type='button';b.textContent=item.name;b.setAttribute('aria-label',item.name);b.setAttribute('aria-pressed',String(propertyKind==='tags'?value.tags.includes(item.id):value[propertyKind]===item.id));b.onclick=()=>{
      if(propertyKind==='tags'){value.tags=value.tags.includes(item.id)?value.tags.filter(id=>id!==item.id):[...value.tags,item.id];renderProperties();}else{value[propertyKind]=item.id;hideProperties();}
      updateMeta();changed();
    };panel.append(b);}
    if(!items?.length){const empty=document.createElement('span');empty.textContent='暂无标签，可从顶部管理标签新增。';panel.append(empty);}
    positionMenu(panel,propertyAnchor,true);
  }
  function toggleProperties(kind,anchor){
    if(propertyKind===kind&&!$('#zen-record-properties-panel').hidden){hideProperties();return;}
    hideProperties();
    propertyKind=kind;propertyAnchor=anchor;$('#zen-record-properties-panel').hidden=false;$('#zen-record-properties-panel').showPopover?.();$('#zen-record-'+kind+'-button').setAttribute('aria-expanded','true');renderProperties();
  }
  function renderAttachments() {
    const list=$('#zen-record-attachments');list.replaceChildren();
    for(const a of value.attachments) {
      const row=document.createElement('div');row.className='zen-record-attachment';
      const link=document.createElement('a');link.textContent=a.name;
      if(a.type==='link'){link.href=a.url;link.target='_blank';link.rel='noopener noreferrer';}
      else{link.href='#';link.onclick=async e=>{e.preventDefault();try{const blob=await options.readFile(a.id),url=URL.createObjectURL(blob),download=document.createElement('a');download.href=url;download.download=a.name;download.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}catch(error){setStatus('附件无法打开：'+error.message,true);}};}
      const remove=document.createElement('button');remove.type='button';remove.textContent='×';remove.setAttribute('aria-label','移除附件：'+a.name);remove.onclick=()=>{
        if(a.type==='file'&&cm.getValue().includes('zen-image:'+a.id)){setStatus('这张图片仍在正文中，请先删除正文里的图片引用。',true);return;}
        value.attachments=value.attachments.filter(item=>item.id!==a.id);renderAttachments();changed();
      };row.append(link,remove);list.append(row);
    }
  }
  async function uploadImage(file) {
    if(!/^image\/(png|jpeg|gif|webp|avif)$/.test(file.type))throw Error('支持 PNG、JPG、GIF、WebP、AVIF 图片');
    pending++;
    try{const id=options.uid();await options.storeFiles([[id,file]]);failedFiles.delete(file);value.attachments.push({id,type:'file',name:file.name||'记录图片.'+file.type.split('/')[1],mime:file.type,size:file.size});renderAttachments();return 'zen-image:'+id+'.'+file.type.split('/')[1];}catch(error){failedFiles.add(file);throw error;}finally{pending--;}
  }
  async function ingest(files) {
    pending++;setStatus('正在保存附件…');const bookmark=cm.setBookmark(cm.getCursor());
    try{for(const file of files){try{if(file.type.startsWith('image/')){const url=await uploadImage(file),pos=bookmark.find()||cm.getCursor();cm.replaceRange((pos.ch?'\n':'')+'![图片]('+url+')\n',pos);}
      else{const id=options.uid();await options.storeFiles([[id,file]]);failedFiles.delete(file);value.attachments.push({id,type:'file',name:file.name,mime:file.type||'application/octet-stream',size:file.size});}}
      catch(error){failedFiles.add(file);setStatus('附件保存失败：'+error.message,true);}}
      renderAttachments();if(!failedFiles.size)changed();
    }finally{bookmark.clear();pending--;}
  }
  async function waitForFiles() { while(pending || cm.getWrapperElement().dataset.imageBusy)await new Promise(resolve=>setTimeout(resolve,50)); }
  function flush() {
    clearTimeout(timer);
    if(saving)return saving.then(()=>flush());
    if(!dialog.open)return Promise.resolve(true);
    if(pending || cm.getWrapperElement().dataset.imageBusy)return waitForFiles().then(()=>flush());
    if(pasteRetry){setStatus('粘贴保存失败，内容仍可重试。',true);return Promise.reject(Error('粘贴内容尚未保存'));}
    if(failedFiles.size){setStatus('附件保存失败，请重试保存。',true);return Promise.reject(Error('附件尚未保存'));}
    const next=snapshot();
    if(JSON.stringify(next)===savedJSON){status();return Promise.resolve(true);}
    if(!next.title.trim()){setStatus('请填写标题，正文仍保留在此处。',true);return Promise.reject(Error('标题不能为空'));}
    setStatus('正在保存…');
    // Call the adapter synchronously before creating the promise. Local metadata
    // writes also run during beforeunload; file bytes are already durable here.
    try {
      const result=options.save(next);
      saving=Promise.resolve(result).then(()=>{savedJSON=JSON.stringify(next);status();return true;}).catch(error=>{setStatus('保存失败：'+error.message,true);throw error;}).finally(()=>{saving=null;});
      return saving.then(()=>JSON.stringify(snapshot())!==savedJSON?flush():true);
    }catch(error){setStatus('保存失败：'+error.message,true);return Promise.reject(error);}
  }
  async function close() {
    if(!dialog.open)return true;
    if(closing)return false;closing=true;
    try{await flush();positions.set(options.key,cm.getCursor());dialog.close();clearMarks();return true;}catch(_){return false;}finally{closing=false;}
  }
  function open(config) {
    if(dialog.open)return;
    options=config;failedFiles.clear();pasteRetry=null;value={topic:'work',tags:[],attachments:[],done:false,...clone(config.value)};
    $('#zen-record-kind').textContent=config.kind;
    $('#zen-record-title').value=value.title;
    $('#zen-record-complete').hidden=false;
    $('#zen-record-delete').hidden=!config.remove;
    ['#zen-record-menu','#zen-record-properties-panel'].forEach(s=>$(s).hidden=true);
    hideProperties();
    initializing=true;ensureEditor();clearMarks();cm.setValue(value.body||'');cm.clearHistory();initializing=false;
    savedJSON=JSON.stringify(snapshot());updateMeta();renderAttachments();status();
    dialog.showModal();$('#zen-record-title').focus();fitTitle();
    setMode(mode,false);$('#zen-record-count').textContent=cm.getValue().replace(/\s/g,'').length+' 字';
    requestAnimationFrame(()=>{cm.refresh();cm.setCursor(positions.get(config.key)||cm.posFromIndex(cm.getValue().length));if(value.title)cm.focus();else $('#zen-record-title').focus();renderLive();$('.zen-record-scroll').scrollTop=0;});
  }
  function setMode(next,remember=true) {
    const scroll=$('.zen-record-scroll').scrollTop;mode=next;clearMarks();
    $$('[data-record-mode]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.recordMode===mode)));
    dialog.dataset.mode=mode;cm.refresh();renderLive();$('.zen-record-scroll').scrollTop=scroll;
    if(remember)try{localStorage.setItem('zen-record-mode-v1',mode);}catch(_){}
  }
  $('#zen-record-title').addEventListener('input',()=>{fitTitle();changed();});
  $('#zen-record-title').addEventListener('keydown',e=>{if(e.key==='Tab'&&!e.shiftKey){e.preventDefault();cm.focus();}});
  ['topic','zone','tags'].forEach(kind=>$('#zen-record-'+kind+'-button').onclick=e=>toggleProperties(kind,e.currentTarget));
  $('#zen-record-close').onclick=close;$('#zen-record-complete').onclick=close;$('#zen-record-retry').onclick=async()=>{if(pasteRetry)await pasteRetry();if(!pasteRetry&&failedFiles.size)await ingest([...failedFiles]);flush().catch(()=>{});};
  $('#zen-record-more').onclick=()=>{const show=$('#zen-record-menu').hidden;$('#zen-record-menu').hidden=!show;$('#zen-record-more').setAttribute('aria-expanded',String(show));};
  $('#zen-record-delete').onclick=async()=>{if(!confirm('删除这条记录？可通过撤销恢复。'))return;try{await flush();await options.remove();dialog.close();clearMarks();}catch(error){setStatus('删除失败：'+error.message,true);}};
  $('#zen-record-export').onclick=()=>{const text='# '+$('#zen-record-title').value+'\n\n'+cm.getValue(),url=URL.createObjectURL(new Blob([text],{type:'text/markdown;charset=utf-8'})),a=document.createElement('a');a.href=url;a.download='Zen记录.md';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
  $('#zen-record-discard').onclick=async()=>{if(!confirm('放弃尚未保存的修改并关闭？已保存的内容不会撤回。需要保留正文时，请先导出当前 Markdown。'))return;await waitForFiles();clearTimeout(timer);failedFiles.clear();dialog.close();clearMarks();};
  $$('.zen-record-tools button').forEach(button=>button.addEventListener('mousedown',e=>e.preventDefault()));
  $$('[data-insert]').forEach(button=>button.onclick=()=>{clearReplacedAt(cm.indexFromPos(cm.getCursor('from')),cm.indexFromPos(cm.getCursor('to')));const selected=cm.getSelection();const text={heading:'\n\n## '+(selected||'小标题'),bold:'**'+(selected||'文字')+'**',list:'\n- '+(selected||'记录'),quote:'\n> '+(selected||'引用'),link:'['+(selected||'链接文字')+'](https://)'}[button.dataset.insert];cm.replaceSelection(text);cm.focus();});
  for(const kind of ['files','images']){const input=$('#zen-record-'+kind);input.onchange=()=>{ingest([...input.files]);input.value='';};}
  $('#zen-record-add-file').onclick=()=>$('#zen-record-files').click();$('#zen-record-add-image').onclick=()=>$('#zen-record-images').click();
  $$('[data-record-mode]').forEach(b=>b.onclick=()=>setMode(b.dataset.recordMode));
  dialog.addEventListener('click',e=>{if(!e.target.closest('#zen-record-properties-panel,.zen-record-properties'))hideProperties();});
  dialog.addEventListener('cancel',event=>{event.preventDefault();close();});
  dialog.addEventListener('click',event=>{if(event.target!==dialog)return;const r=dialog.getBoundingClientRect();if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom){event.preventDefault();event.stopImmediatePropagation();if(propertyKind){hideProperties();return;}close();}},true);
  dialog.addEventListener('keydown',event=>{if(event.isComposing)return;if((event.metaKey||event.ctrlKey)&&event.key.toLowerCase()==='s'){event.preventDefault();event.stopPropagation();flush().catch(()=>{});}if((event.metaKey||event.ctrlKey)&&event.key==='Enter'){event.preventDefault();event.stopPropagation();close();}});
  window.addEventListener('beforeunload',event=>{if(dialog.open){flush().catch(()=>{});if(pending||pasteRetry||failedFiles.size||JSON.stringify(snapshot())!==savedJSON){event.preventDefault();event.returnValue='记录尚未保存';}}});
  new ResizeObserver(()=>{if(dialog.open){fitTitle();cm?.refresh();}}).observe($('.zen-record-document'));
  return {open,flush,prepareToQuit:close,insertFiles:ingest,focus(){cm?.focus();},get isOpen(){return dialog.open;}};
})();
