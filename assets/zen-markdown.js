/* Shared Markdown image ingestion. Image bytes belong to the local file store. */
window.ZenMarkdown=(()=>{
 const imageType=/^image\/(png|jpeg|gif|webp|avif)$/i;
 async function remote(url){
  let response;
  if(!url.startsWith('data:')&&window.ZenFiles?.importImage)return ZenFiles.importImage(url);
  response=await fetch(url);if(!response.ok)throw Error('网络图片下载失败');
  const blob=await response.blob();if(!imageType.test(blob.type))throw Error('链接不是支持的图片');return blob;
 }
 async function localize(text,upload){
  // HTML copied from websites is converted to stable Markdown image references too.
  text=text.replace(/<img\b[^>]*\bsrc=["']([^"']+)["'][^>]*>/gi,(_,src)=>'![图片]('+src+')');
  const matches=[...text.matchAll(/!\[([^\]]*)\]\(\s*(https?:\/\/[^\s]+?|data:image\/[^\s]+?)\s*(?:\s+"[^"]*")?\)/gi)];
  const urls=new Map();for(const m of matches){if(!urls.has(m[2]))urls.set(m[2],await upload(await remote(m[2])));text=text.replace(m[0],'!['+m[1]+']('+urls.get(m[2])+')')}
  return text;
 }
 // Walk the clipboard document in order rather than separating its text and images.
 function fromHTML(doc){
  function read(node){
   if(node.nodeType===Node.TEXT_NODE)return node.textContent;
   if(node.nodeType!==Node.ELEMENT_NODE)return '';
   const tag=node.tagName.toLowerCase(),content=()=>[...node.childNodes].map(read).join('');
   if(['script','style','noscript'].includes(tag))return '';
   if(tag==='img'){const src=node.getAttribute('src');return src?'!['+(node.getAttribute('alt')||'图片')+']('+src+')':''}
   if(tag==='br')return '\n';
   if(tag==='pre')return '\n\n```'+ '\n'+node.textContent+'\n```\n\n';
   if(tag==='code')return '`'+node.textContent+'`';
   if(tag==='strong'||tag==='b')return '**'+content()+'**';
   if(tag==='em'||tag==='i')return '*'+content()+'*';
   if(tag==='a')return '['+content()+']('+(node.getAttribute('href')||'')+')';
   if(/^h[1-6]$/.test(tag))return '\n\n'+'#'.repeat(Number(tag[1]))+' '+content().trim()+'\n\n';
   if(tag==='li')return '\n'+(node.parentElement?.tagName==='OL'?(Array.from(node.parentElement.children).indexOf(node)+1)+'. ':'- ')+content().trim()+'\n';
   if(tag==='blockquote')return '\n\n'+content().trim().split('\n').map(line=>'> '+line).join('\n')+'\n\n';
   if(['p','div','section','article','ul','ol','tr'].includes(tag))return '\n\n'+content()+'\n\n';
   if(tag==='td'||tag==='th')return content()+'\t';
   return content();
  }
  return [...doc.body.childNodes].map(read).join('').replace(/\n{3,}/g,'\n\n').trim();
 }
 function bind(target,upload,notice,cm=null,onPasteResult=null){
  const host=cm?cm.getWrapperElement():target;
  host.addEventListener('paste',async e=>{
   const clip=e.clipboardData,allFiles=[...(clip?.files||[])],files=allFiles.filter(f=>imageType.test(f.type)),markdownFiles=allFiles.filter(f=>/\.(md|markdown)$/i.test(f.name)||f.type==='text/markdown');
   const doc=new DOMParser().parseFromString(clip?.getData('text/html')||'','text/html');
   const hasImages=!!doc.images.length,plain=clip?.getData('text/plain')||'',hasMarkdownImages=/!\[[^\]]*\]\(/.test(plain);
   if(!files.length&&!hasImages&&!hasMarkdownImages&&!markdownFiles.length)return;
   e.preventDefault();e.stopImmediatePropagation();
   const cursor=cm?{from:cm.getCursor('from'),to:cm.getCursor('to')}:{from:target.selectionStart,to:target.selectionEnd};
   const attempt=async()=>{host.dataset.imageBusy='true';try{let content='';
    if(markdownFiles.length)content=await localize((await Promise.all(markdownFiles.map(f=>f.text()))).join('\n\n'),upload);
    else if(hasMarkdownImages)content=await localize(plain,upload);
    else if(hasImages){
     // Clipboard file payloads may back cid/blob image references in rich text.
     let index=0;for(const img of doc.images){const src=img.getAttribute('src')||'';if(!/^(https?:|data:image\/)/i.test(src)&&files[index])img.setAttribute('src',await upload(files[index++]))}
     content=await localize(fromHTML(doc),upload);
    }else{content=plain;for(const f of files)content+=(content&&!content.endsWith('\n')?'\n':'')+'![图片]('+await upload(f)+')\n'}
    if(cm)cm.replaceRange(content,cursor.from,cursor.to);else{target.setRangeText(content,cursor.from,cursor.to,'end');target.dispatchEvent(new Event('input',{bubbles:true}))}
    onPasteResult?.(null);
   }catch(err){notice('图片未能保存：'+err.message);onPasteResult?.({error:err,retry:attempt})}finally{delete host.dataset.imageBusy}};
   await attempt();
  },true);
 }
 function liveTokens(source) {
  const tokens=ZenMarkdownParser.tokens(source);
  // Existing Chinese notes can have punctuation or horizontal whitespace
  // before a closing **, which CommonMark may pair with a later opener.
  // Reparse only when the original lexer found an unmatched delimiter. The
  // shadow text changes just the delimiter's left neighbor, never its offset.
  const stars=new Map();
  for(const [event,token] of tokens){
   if(event!=='enter'||!['data','strongSequence'].includes(token.type))continue;
   const {start,end}=token;
   if(source.slice(start.offset,end.offset)==='**')stars.set(start.offset,token.type);
  }
  let normalized='',from=0;
  for(const match of source.matchAll(/(?<![\\*])\*\*(?![\s*])([^*\\\n]+?)\*\*(?!\*)/gu)){
   const open=match.index,close=open+match[0].length-2;
   if(!stars.has(open)||!stars.has(close)||![stars.get(open),stars.get(close)].includes('data'))continue;
   if(!/\p{Script=Han}/u.test(match[1])||!/[ \t，。！？；：、）》」』】…]$/u.test(match[1]))continue;
   normalized+=source.slice(from,close-1)+'x';from=close;
  }
  return from?ZenMarkdownParser.tokens(normalized+source.slice(from)):tokens;
 }
 // Derive every editable range from the Markdown parser's UTF-16 source offsets.
 function liveDecorations(source) {
  const root={children:[]}, stack=[root], decorations=[], definitions=[];
  for (const [event,token] of liveTokens(source)) {
   if (event==='exit') { stack.pop(); continue; }
   const node={type:token.type,from:token.start.offset,to:token.end.offset,children:[]};
   stack.at(-1).children.push(node);
   stack.push(node);
   if(node.type==='definition') definitions.push(node);
  }
  const raw=({from,to})=>source.slice(from,to);
  const child=(node,type)=>node.children.find(n=>n.type===type);
  const add=(type,from,to,reveal=null,value='')=>{
   if(from<to) decorations.push({type,from,to,reveal,value});
  };
  const hide=(node,owner)=>add('hide',node.from,node.to,owner);
  const references=definitions.map(raw).join('\n\n');
  const previewTypes=new Set(['table','codeFenced','codeIndented','htmlFlow','thematicBreak']);
  const inlineTypes={strong:'strong',emphasis:'em',strikethrough:'del'};
  const blockPrefixes=new Set(['blockQuotePrefix','listItemIndent']);
  const containedMarkdown=node=>{
   // The first container prefix is outside the range. Strip subsequent ones
   // so a quoted fence still previews its literal contents.
   const prefixes=node.children.filter(n=>blockPrefixes.has(n.type));
   let text='',from=node.from;
   for(const prefix of prefixes){text+=source.slice(from,prefix.from);from=prefix.to;}
   return text+source.slice(from,node.to);
  };
  function visit(node) {
   const {type,from,to,children}=node;
   if(previewTypes.has(type)){
    add('block',from,to,node,containedMarkdown(node)+(type==='table'&&references?'\n\n'+references:''));
    return;
   }
   if(type==='image'){
    const lineBefore=source.slice(source.lastIndexOf('\n',from-1)+1,from);
    const lineEnd=source.indexOf('\n',to);
    const lineAfter=source.slice(to,lineEnd<0?source.length:lineEnd);
    const standalone=!lineBefore.trim()&&!lineAfter.trim();
    add(standalone?'block':'image',from,to,node,raw(node)+(child(node,'reference')||!child(node,'resource')?'\n\n'+references:''));
    return;
   }
   if(inlineTypes[type]){
    const content=children[1];
    add(inlineTypes[type],content.from,content.to);
    hide(children[0],node);hide(children[2],node);
    content.children.forEach(visit);
    return;
   }
   if(type==='codeText'){
    add('code',from,to);
    children.filter(n=>n.type==='codeTextSequence'||n.type==='codeTextPadding').forEach(n=>hide(n,node));
    return;
   }
   if(type==='atxHeading'||type==='setextHeading'){
    const atx=type==='atxHeading';
    const content=child(node,atx?'atxHeadingText':'setextHeadingText');
    const marker=child(node,atx?'atxHeadingSequence':'setextHeadingLine');
    if(!content)return;
    const level=atx?marker.to-marker.from:raw(marker).trim()[0]==='='?1:2;
    add('h'+level,content.from,content.to);
    hide({from,to:content.from},node);hide({from:content.to,to},node);
    content.children.forEach(visit);
    return;
   }
   if(type==='link'||type==='autolink'||type==='literalAutolink'){
    const label=type==='link'?child(child(node,'label'),'labelText'):children.find(n=>n.type!=='autolinkMarker');
    if(!label)return;
    add('link',label.from,label.to,null,raw(node));
    hide({from,to:label.from},node);hide({from:label.to,to},node);
    label.children.forEach(visit);
    return;
   }
   if(type==='characterEscape'){hide(children[0],node);return;}
   if(type==='characterReference'){add('entity',from,to,node,raw(node));return;}
   if(type==='listItemPrefix'){
    const marker=child(node,'listItemValue');
    add('prefix',from,to,node,marker?raw(marker)+'. ':'• ');
    return;
   }
   if(type==='blockQuotePrefix'){
    add('quote',from,to,node,'│ ');
    return;
   }
   if(type==='taskListCheck'){
    add('prefix',from,to,node,child(node,'taskListCheckValueChecked')?'☑':'☐');
    return;
   }
   if(!['definition','htmlText','footnoteDefinition','footnoteCall'].includes(type))children.forEach(visit);
  }
  root.children.forEach(visit);
  return {decorations,references};
 }
 return{localize,bind,remote,liveDecorations};
})();
