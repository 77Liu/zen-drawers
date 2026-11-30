/* Shared capture fields grow with visual lines, including wrapped text. */
window.initZenInputSize=function(){
 const fields=[...document.querySelectorAll('#capture-text,#qa-title,#qa-detail')];
 let pending=0;
 function fit(el){
  if(!el.getClientRects().length)return;
  const style=getComputedStyle(el),line=parseFloat(style.lineHeight),padding=parseFloat(style.paddingTop)+parseFloat(style.paddingBottom),border=parseFloat(style.borderTopWidth)+parseFloat(style.borderBottomWidth),minRows=el.id==='qa-title'?2:7;
  const min=minRows*line+padding+border,max=15*line+padding+border,scroll=el.scrollTop;
  el.style.height='0px';
  const content=el.scrollHeight+border;
  el.style.height=Math.min(max,Math.max(min,content))+'px';
  el.style.overflowY=content>max?'auto':'hidden';
  if(content>max)el.scrollTop=scroll;
 }
 function refresh(){if(!pending)pending=requestAnimationFrame(()=>{pending=0;fields.forEach(fit)})}
 document.addEventListener('input',e=>{if(fields.includes(e.target))fit(e.target)});
 ['resize','hashchange','zen-topic-change'].forEach(event=>window.addEventListener(event,refresh));
 new ResizeObserver(refresh).observe(document.querySelector('.layout'));
 new MutationObserver(refresh).observe(document.documentElement,{attributes:true,attributeFilter:['style','data-font','data-font-size']});
 window.ZenInputSize={refresh};fields.forEach(fit);return window.ZenInputSize;
};
