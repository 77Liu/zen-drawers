/* Shared history filters keep the two notebooks' structure and spacing identical. */
window.ZenHistoryControls={markup(prefix,doneValue,placeholder){return `<div class="qa-history-controls"><input type="search" id="${prefix}-search" aria-label="搜索历史记录" placeholder="${placeholder}"><select id="${prefix}-topic" aria-label="历史记录课题"><option value="all">全部课题</option><option value="work">工作</option><option value="study">学习</option><option value="life">生活</option></select><select id="${prefix}-status" aria-label="历史完成状态"><option value="all">全部记录</option><option value="${doneValue}">已完成</option><option value="open">未完成</option></select></div>`}};
/* One toolbar, with actions bound to the currently selected notebook. */
window.initZenToolbar=function({qa,drawers}){
 const $=s=>document.querySelector(s),bar=$('.toolbar');
 const current=()=>location.hash==='#qa'?qa:drawers;
 const undo=$('#undo'),redo=$('#redo'),history=$('#completed'),tags=$('#task-tags-manage'),settings=$('#settings');
 const backupButtons=['export','import','theme'].map(id=>document.getElementById(id));
 bar.replaceChildren(undo,redo,history,tags,settings);
 undo.onclick=()=>current().undo();redo.onclick=()=>current().redo();history.onclick=()=>current().history();tags.onclick=()=>current().tags();
 const backup=document.createElement('section');backup.className='settings-backup';
 backup.innerHTML='<h3>数据与备份</h3><p class="tiny muted" id="backup-scope"></p><div class="settings-backup-actions"></div>';
 // Export/import/theme are moved out of the toolbar, keeping their existing handlers.
 const actions=backup.querySelector('.settings-backup-actions');
 backupButtons.forEach(button=>{button.type='button';if(button.id==='theme'){button.textContent='切换深浅色';$('#settings-dialog .appearance-settings').append(button)}else actions.append(button)});
 $('#settings-form .dialog-body').append(backup);
 $('#import').addEventListener('click',()=>$('#settings-dialog').close());
 settings.addEventListener('click',()=>{$('#backup-scope').textContent=location.hash==='#qa'?'当前页面：Zen QA · 问题、回答与图片':'当前页面：Zen 抽屉 · 需求、抽屉与附件'});
 function refresh(){undo.disabled=!current().canUndo();redo.disabled=!current().canRedo()}
 window.addEventListener('zen-history-change',refresh);window.addEventListener('hashchange',refresh);
 document.addEventListener('keydown',e=>{if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='z'&&!e.target.closest('textarea,input,[contenteditable],.CodeMirror')&&!$('dialog[open]')){e.preventDefault();current()[e.shiftKey?'redo':'undo']()}});
 refresh();
};
