'use strict';
// 主畫面：清單、選取、活動與類別、復原。
const app={records:[],ordered:[],visible:[],subs:new Map(),names:new Map(),ticked:new Set(),current:null,anchor:null,busy:false,panel:'name',tab:'admin',history:[],collapsed:new Set(),dirtyDate:false,dirtyActivity:false,carried:false,fieldList:[],loadedFor:null,serial:0,twins:new Map(),twinNoteOff:false,moreActs:false};
const fileDay=r=>dateString(new Date(r.shot.time));
const shortDay=v=>{const d=new Date(v+'T12:00:00');return `${d.getMonth()+1}/${d.getDate()}（${'日一二三四五六'[d.getDay()]}）`};
const groupKey=r=>r.kind==='lit'?'lit':hasActivity(r)?`a:${r.date}|${clean(r.activity)}`:`d:${fileDay(r)}`;
// 要處理的檔案：有勾選就是勾選的那些，沒有就是目前預覽的這份。
function targets(){return app.ticked.size?app.ordered.filter(r=>app.ticked.has(r)):app.current?[app.current]:[]}
function scopeText(){return app.ticked.size?`勾選的 ${app.ticked.size} 份`:'目前這份'}
const todoCount=()=>app.records.filter(r=>missing(r).length).length;
const ready=()=>app.records.filter(r=>!missing(r).length); // 名稱和類別都填好、可以匯出的檔案

// ===== 狀態列與復原 =====
let statusHandler=null;
function status(text,label,handler){$('status').textContent=text||'';$('status').title=text||'';statusHandler=handler||null;$('statusAction').hidden=!handler;$('statusAction').textContent=label||'';$('welcomeStatus').textContent=app.records.length?'':text||''}
$('statusAction').onclick=()=>{const run=statusHandler;status('');run&&run()};
function remember(label){app.history.push({label,records:[...app.records],data:app.records.map(r=>Object.fromEntries(namingFields.map(k=>[k,r[k]]))),current:app.current});if(app.history.length>60)app.history.shift()}
function undo(){
  if(app.busy)return;const last=app.history.pop();if(!last)return;
  app.records=last.records;app.records.forEach((r,i)=>Object.assign(r,last.data[i]));
  app.ticked.clear();app.current=app.records.includes(last.current)?last.current:app.records[0]||null;app.anchor=app.current;
  app.dirtyDate=app.dirtyActivity=app.carried=false;showPanel('name');refresh();status(`已復原：${last.label}`);
}
$('undo').onclick=undo;

// ===== 加入檔案 =====
// 系統隱藏檔直接略過；捷徑、Office 開檔時的暫存檔（~$）、還沒下載完的檔案也不加入，但會告訴使用者略過幾個。
const systemFile=/^(\.|thumbs\.db$|desktop\.ini$)/i,junkFile=/^~\$|\.(lnk|url|tmp|crdownload|partial|part)$/i;
// 拖資料夾或選資料夾時，記下檔案原本在哪個子資料夾（滑鼠移到檔名上、對照表裡會顯示）。
const origins=new WeakMap(),folderOf=f=>origins.get(f)||(f.webkitRelativePath||'').split('/').slice(0,-1).join(' ＼ ');
// 清單裡的檔案搬走或改過後讀不到，使用者重新加入時，換成新的檔案，名稱和類別都保留。
function renew(r,f){r.file=f;r.folder=folderOf(f)||r.folder;r.broken=false;r.savedKey=r.print=r.twin=null}
async function findLost(f,done){for(const r of app.records)if(!done.has(r)&&(r.file.name===f.name||r.file.size===f.size&&r.file.lastModified===f.lastModified)&&!await canRead(r.file))return r;return null}
async function addFiles(list){
  if(app.busy)return;const found=[...list].filter(f=>!systemFile.test(f.name)&&!/(^|\/)\./.test(f.webkitRelativePath||'')),files=found.filter(f=>!junkFile.test(f.name)),junk=found.length-files.length;
  if(!files.length){status(junk?`這 ${junk} 個是捷徑或暫存檔，不需要整理，沒有加入。`:'沒有找到可加入的檔案。');return}
  const sig=f=>`${f.name}|${f.size}|${f.lastModified}`,known=new Map(app.records.map(r=>[sig(r.file),r])),seen=new Set(),renewed=new Set(),fresh=[];
  setBusy(true);
  for(const f of files){
    const key=sig(f);if(seen.has(key))continue;seen.add(key);
    const old=known.get(key),lost=old?(await canRead(old.file)?null:old):await findLost(f,renewed);
    if(lost){renew(lost,f);renewed.add(lost)}else if(!old)fresh.push(f);
  }
  const skipped=files.length-fresh.length-renewed.size,again=renewed.size?`重新讀取 ${renewed.size} 份，名稱和類別都保留。`:'';
  if(!fresh.length){
    setBusy(false);if(renewed.size){refresh();if(app.panel==='export')exportStatus('');findTwins()}
    status(again+(skipped?`${again?'另外':'這'} ${skipped} 份已經在清單裡，沒有重複加入。`:'')+(junk?`另外略過 ${junk} 個捷徑或暫存檔。`:''));return;
  }
  status(`正在讀取 ${fresh.length} 份檔案的日期…`);
  const made=new Array(fresh.length);let next=0;
  await Promise.all(Array.from({length:8},async()=>{while(next<fresh.length){const i=next++,f=fresh[i];let shot=null;try{shot=await readShotTime(f)}catch(e){}made[i]=newRecord(f,shot||{time:f.lastModified,source:'file'});made[i].id=++app.serial;made[i].folder=folderOf(f)}}));
  made.sort((a,b)=>a.shot.time-b.shot.time||a.file.name.localeCompare(b.file.name,'zh-Hant',{numeric:true}));
  setBusy(false);commitPending();remember(`加入 ${made.length} 份`);app.records=[...app.records,...made];
  if(!app.current)app.current=made.slice().sort((a,b)=>fileDay(a)<fileDay(b)?-1:fileDay(a)>fileDay(b)?1:0)[0];
  if(made.some(r=>/\.pdf$/i.test(r.file.name)))loadPdfEngine().catch(()=>{});
  showPanel('name');refresh();
  status(`已加入 ${made.length} 份${skipped?`，略過 ${skipped} 份重複的`:''}${junk?`，略過 ${junk} 個捷徑或暫存檔`:''}。${again}請勾選同一場活動或案件的檔案，再填名稱。`);
  app.twinNoteOff=false;findTwins();
}
// 拖進來的若是資料夾，就展開裡面（含子資料夾）的所有檔案；系統隱藏檔略過。
async function droppedFiles(transfer){
  const entries=[...(transfer.items||[])].map(i=>i.webkitGetAsEntry?.()).filter(Boolean);if(!entries.length)return [...transfer.files];
  const found=[];
  const walk=async entry=>{
    if(systemFile.test(entry.name))return;
    if(entry.isFile){const f=await new Promise((ok,fail)=>entry.file(ok,fail)),dir=entry.fullPath.split('/').slice(1,-1).join(' ＼ ');if(dir)origins.set(f,dir);found.push(f);return}
    const reader=entry.createReader();let batch;do{batch=await new Promise((ok,fail)=>reader.readEntries(ok,fail));for(const c of batch)await walk(c)}while(batch.length);
  };
  for(const e of entries)await walk(e);return found;
}
$('pick').onclick=$('addMore').onclick=()=>$('files').click();
// 選資料夾：瀏覽器會問要不要「上傳」，其實只是讓網頁讀取；不支援的裝置（部分手機）就不顯示按鈕。
const canPickDir='webkitdirectory' in $('folder');for(const id of ['pickFolder','addFolder','folderHint'])$(id).hidden=!canPickDir;
$('pickFolder').onclick=$('addFolder').onclick=()=>$('folder').click();
$('files').onchange=$('folder').onchange=e=>{const list=[...e.target.files];e.target.value='';if(list.length)addFiles(list)};
// 檔案拖到網頁任何地方都能加入，不會變成瀏覽器直接打開檔案。
const hasFiles=e=>!!e.dataTransfer&&[...e.dataTransfer.types].includes('Files');
window.addEventListener('dragover',e=>{if(!hasFiles(e))return;e.preventDefault();$('dropOverlay').hidden=app.busy});
window.addEventListener('dragleave',e=>{if(!e.relatedTarget)$('dropOverlay').hidden=true});
window.addEventListener('drop',e=>{$('dropOverlay').hidden=true;if(!hasFiles(e))return;e.preventDefault();droppedFiles(e.dataTransfer).then(addFiles).catch(err=>status(`有檔案讀不到，這次沒有加入：${errorText(err)}。`))});

// ===== 內容相同的檔案 =====
// 大小相同的才比對：先比頭尾各 64 KB，一樣再整份比，完全相同才標示。只標示，不會自動移除。
let twinRun=0;
async function printOf(f){const n=65536,read=async(a,b)=>zipCrc32(new Uint8Array(await f.slice(a,b).arrayBuffer()));return `${await read(0,n)}|${await read(Math.max(0,f.size-n),f.size)}`}
async function sameContent(a,b){const n=4194304;for(let p=0;p<a.size;p+=n){const [x,y]=(await Promise.all([a,b].map(f=>f.slice(p,p+n).arrayBuffer()))).map(v=>new Uint8Array(v));if(x.length!==y.length||x.some((v,i)=>v!==y[i]))return false}return true}
async function findTwins(){
  const run=++twinRun,sizes=new Map();let changed=false;
  for(const r of app.records)if(r.file.size){if(!sizes.has(r.file.size))sizes.set(r.file.size,[]);sizes.get(r.file.size).push(r)}
  for(const list of sizes.values()){
    if(list.length<2)continue;const kinds=[]; // 每種內容的第一份
    for(const r of list){
      try{
        r.print=r.print||await printOf(r.file);let first=null;
        for(const k of kinds)if(k.print===r.print&&(k.twin&&k.twin===r.twin||await sameContent(k.file,r.file))){first=k;break}
        if(run!==twinRun)return;
        if(!first)kinds.push(r);else if(!first.twin||first.twin!==r.twin){first.twin=first.twin||++app.serial;r.twin=first.twin;changed=true}
      }catch(e){} // 讀不到的檔案，匯出時會另外提醒
      if(run!==twinRun)return;
    }
  }
  if(changed)drawList();
}
// 每組相同的檔案留一份（已命名的、檔名沒有「(1)」「副本」的優先），其餘算重複。
const copyName=/[(（]\d+[)）]|副本|複製|copy/i;
function twinExtras(){
  const rank=r=>[missing(r).length?1:0,copyName.test(r.file.name)?1:0,r.file.name.length],by=(a,b)=>{const x=rank(a),y=rank(b);for(let i=0;i<3;i++)if(x[i]!==y[i])return x[i]-y[i];return 0};
  return [...app.twins.values()].flatMap(list=>[...list].sort(by).slice(1));
}
function drawTwinNote(){const n=twinExtras().length;$('twinNote').hidden=!n||app.twinNoteOff;$('twinText').textContent=`有 ${n} 份和別份內容相同`;$('twinTick').textContent=`勾選重複的 ${n} 份`}
$('twinTick').onclick=()=>{const list=twinExtras();app.ticked.clear();for(const r of list)app.collapsed.delete(groupKey(r));app.current=list[0];tick(list,true);reveal();status(`已勾選 ${list.length} 份重複的檔案。確定不要，按清單下方的「移除選取」；電腦裡的檔案不會被刪掉。`)};
$('twinClose').onclick=()=>{app.twinNoteOff=true;drawTwinNote()};

// ===== 清單 =====
function buildGroups(){
  const days=new Map(),acts=new Map(),lits=[];
  for(const r of app.records){const key=groupKey(r);if(key==='lit')lits.push(r);else{const m=key[0]==='a'?acts:days;if(!m.has(key))m.set(key,[]);m.get(key).push(r)}}
  const groups=[];
  for(const [key,list] of days){const exif=list.filter(r=>r.shot.source==='exif').length;groups.push({key,title:shortDay(key.slice(2)),tag:exif===list.length?'拍攝日':exif?'拍攝／檔案日期':'檔案日期',subs:[{list}]})}
  for(const [key,list] of acts){
    const cats=new Map();for(const r of list){const c=clean(r.category);if(!cats.has(c))cats.set(c,[]);cats.get(c).push(r)}
    const rank=c=>c===''?-1:settings.categories.includes(c)?settings.categories.indexOf(c):999;
    groups.push({key,title:`${fileDate(list[0].date)} ${clean(list[0].activity)}`,activity:true,date:list[0].date,name:list[0].activity,subs:[...cats].sort((a,b)=>rank(a[0])-rank(b[0])).map(([category,l])=>({category,label:category||'未分類',list:l}))});
  }
  // 已命名的活動和還沒命名的日期一起照日期排，命名後大致留在原位，不會跳到清單另一頭。
  groups.sort((a,b)=>{const x=a.key.slice(2,12),y=b.key.slice(2,12);return x<y?-1:x>y?1:(a.activity?0:1)-(b.activity?0:1)});
  if(lits.length)groups.push({key:'lit',title:'論文文獻',subs:[{list:lits}]});
  return groups;
}
function el(tag,cls,text){const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n}
function headBox(list,label){const box=el('input');box.type='checkbox';const n=list.filter(r=>app.ticked.has(r)).length;box.checked=n===list.length;box.indeterminate=n>0&&n<list.length;box.setAttribute('aria-label',label);return box}
function drawList(){
  const onlyTodo=$('onlyTodo').checked,frag=document.createDocumentFragment(),keep=document.activeElement?.closest?.('#list [data-focus]')?.dataset.focus,top=$('list').scrollTop;
  app.names=computeNames(app.records);app.twins=new Map();for(const r of app.records)if(r.twin){if(!app.twins.has(r.twin))app.twins.set(r.twin,[]);app.twins.get(r.twin).push(r)}
  for(const [k,l] of app.twins)if(l.length<2)app.twins.delete(k);
  app.ordered=[];app.visible=[];app.subs=new Map();app.groups=buildGroups();
  for(const g of app.groups){
    const all=g.subs.flatMap(s=>s.list),left=all.filter(r=>missing(r).length).length;app.ordered.push(...all);
    for(const s of g.subs)for(const r of s.list)app.subs.set(r,s.list);
    if(onlyTodo&&!left)continue;
    const closed=app.collapsed.has(g.key),head=el('div','group-head');head.dataset.key=g.key;
    const fold=el('button','fold',closed?'▸':'▾');fold.type='button';fold.dataset.act='fold';fold.dataset.focus='fold:'+g.key;fold.setAttribute('aria-label',(closed?'展開 ':'收合 ')+g.title);fold.setAttribute('aria-expanded',String(!closed));
    const box=headBox(all,`選取 ${g.title} 全部 ${all.length} 份`);box.dataset.act='group';box.dataset.focus='group:'+g.key;
    const title=el('strong','',g.title);title.title=g.title;head.append(fold,box,title);if(g.tag)head.append(el('em','',g.tag));
    head.append(el('span',left&&g.activity?'left':'',g.activity&&left?`${all.length} 份，剩 ${left}`:`${all.length} 份`));frag.append(head);
    if(closed)continue;
    for(const s of g.subs){
      if(onlyTodo&&!s.list.some(r=>missing(r).length))continue;
      if(s.label){const sub=el('div','sub-head'+(s.category?'':' todo'));sub.dataset.key=g.key;sub.dataset.category=s.category;const b=headBox(s.list,`選取${s.label}`);b.dataset.act='sub';b.dataset.focus=`sub:${g.key}:${s.category}`;sub.append(b,el('span','',s.label),el('small','',String(s.list.length)));
        // 有拍攝時間的就是相機照片（掃描檔沒有），可一次選起來分類。
        const photos=s.category?[]:s.list.filter(r=>r.shot.source==='exif');if(photos.length>1&&photos.length<s.list.length){const p=el('button','link',`選取 ${photos.length} 張照片`);p.type='button';p.dataset.act='photos';p.dataset.focus='photos:'+g.key;sub.append(p)}
        frag.append(sub)}
      for(const r of s.list){if(onlyTodo&&!missing(r).length)continue;app.visible.push(r);frag.append(drawRow(r))}
    }
  }
  if(!app.visible.length&&app.records.length)frag.append(el('p','empty-list',onlyTodo?'沒有未完成的檔案。':'群組都收合了，點 ▸ 展開。'));
  $('list').replaceChildren(frag);$('list').scrollTop=top;drawTwinNote();
  if(keep)[...$('list').querySelectorAll('[data-focus]')].find(n=>n.dataset.focus===keep)?.focus({preventScroll:true});
}
function drawRow(r){
  const lack=missing(r),row=el('div','row'+(r===app.current?' current':'')+(app.ticked.has(r)?' ticked':'')+(lack.length?'':' done'));row.dataset.id=r.id;row.draggable=true;
  const box=el('input');box.type='checkbox';box.checked=app.ticked.has(r);box.dataset.act='tick';box.dataset.focus='tick:'+r.id;box.setAttribute('aria-label','勾選 '+r.file.name);
  const pick=el('button','pick');pick.type='button';pick.dataset.act='pick';pick.dataset.focus='pick:'+r.id;pick.tabIndex=-1;if(r===app.current)pick.setAttribute('aria-current','true');
  // 完成後只顯示新檔名；開頭過長時省略前段，保留最後的編號與副檔名。
  const name=lack.length?r.file.name:app.names.get(r),cut=Math.max(0,name.length-Math.min(name.length,extension(name).length+(lack.length?4:3)));
  pick.append(el('span','head',name.slice(0,cut)),el('span','tail',name.slice(cut)));
  if(lack.length&&r.category&&!hasActivity(r))pick.append(el('small','chip',clean(r.category)));
  const twins=(app.twins.get(r.twin)||[]).filter(x=>x!==r);
  if(r.broken)pick.append(el('small','chip bad','讀不到'));else if(twins.length)pick.append(el('small','chip twin','內容相同'));
  pick.title=(lack.length?`${r.file.name}\n還缺：${lack.join('、')}`:`${name}\n原檔名：${r.file.name}`)+(r.folder?`\n原資料夾：${r.folder}`:'')+(twins.length?`\n內容相同：${twins.map(x=>x.file.name+(x.folder?`（${x.folder}）`:'')).join('、')}`:'');
  const tools=el('span','row-tools');for(const [act,mark,label] of [['up','↑','往上移'],['down','↓','往下移'],['remove','×','從清單移除']]){const b=el('button','',mark);b.type='button';b.tabIndex=-1;b.dataset.act=act;b.title=label;b.setAttribute('aria-label',`${label} ${r.file.name}`);tools.append(b)}
  row.append(box,pick,tools);return row;
}
const recordOf=node=>{const id=Number(node?.closest?.('.row')?.dataset.id);return app.records.find(r=>r.id===id)};
const groupOf=node=>app.groups.find(g=>g.key===node.closest('[data-key]')?.dataset.key);
function tick(list,on){for(const r of list)on?app.ticked.add(r):app.ticked.delete(r);if(on&&list.length&&!app.ticked.has(app.current))app.current=list[0];afterSelect()}
$('list').addEventListener('click',e=>{
  if(app.busy)return;const act=e.target.closest('[data-act]')?.dataset.act,r=recordOf(e.target);
  if(act==='fold'){const k=groupOf(e.target).key;app.collapsed.has(k)?app.collapsed.delete(k):app.collapsed.add(k);drawList();return}
  if(act==='group'){tick(groupOf(e.target).subs.flatMap(s=>s.list),e.target.checked);return}
  if(act==='sub'){const c=e.target.closest('.sub-head').dataset.category;tick(groupOf(e.target).subs.find(s=>s.category===c).list,e.target.checked);return}
  if(act==='photos'){const list=groupOf(e.target).subs.find(s=>s.category==='').list.filter(x=>x.shot.source==='exif');app.ticked.clear();app.current=list[0];tick(list,true);return}
  if(!r){const g=e.target.closest('.group-head')&&groupOf(e.target);if(g){app.ticked.clear();tick(g.subs.flatMap(s=>s.list),true)}return}
  if(act==='up'||act==='down'){moveInGroup(r,act==='up'?-1:1);return}
  if(act==='remove'){removeRecords([r]);return}
  if(e.shiftKey){const a=Math.max(0,app.visible.indexOf(app.anchor)),b=app.visible.indexOf(r);app.ticked=new Set(app.visible.slice(Math.min(a,b),Math.max(a,b)+1));app.current=r;afterSelect();return}
  if(act==='tick'){app.anchor=r;if(e.target.checked){app.ticked.add(r);app.current=r}else app.ticked.delete(r);afterSelect();return}
  if(e.ctrlKey||e.metaKey){if(!app.ticked.size&&app.current)app.ticked.add(app.current);app.ticked.has(r)?app.ticked.delete(r):app.ticked.add(r);app.anchor=app.current=r;afterSelect();return}
  if(!app.ticked.has(r))app.ticked.clear();app.anchor=app.current=r;afterSelect();
});
function afterSelect(){loadFields();draw();showPreview(app.current?.file||null)}
function goTo(r){if(!r)return;app.current=app.anchor=r;app.ticked.clear();const k=groupKey(r);if(app.collapsed.has(k))app.collapsed.delete(k);afterSelect();reveal()}
function reveal(){const row=$('list').querySelector('.row.current');if(!row)return;const b=$('list').getBoundingClientRect(),r=row.getBoundingClientRect(),pad=70;const far=r.bottom<b.top||r.top>b.bottom;if(far)$('list').scrollTop+=r.top-b.top-b.height/4;else if(r.top<b.top+pad)$('list').scrollTop-=b.top+pad-r.top;else if(r.bottom>b.bottom-pad)$('list').scrollTop+=r.bottom-b.bottom+pad}
function page(delta){
  const pool=app.ticked.has(app.current)?app.visible.filter(r=>app.ticked.has(r)):app.visible,i=pool.indexOf(app.current),r=pool[i<0?0:i+delta];if(!r)return;
  app.current=app.anchor=r;if(!app.ticked.has(r))app.ticked.clear();afterSelect();reveal();
}
$('prevFile').onclick=()=>page(-1);$('nextFile').onclick=()=>page(1);
function nextTodo(from=app.current){const i=app.ordered.indexOf(from);return [...app.ordered.slice(i+1),...app.ordered.slice(0,i+1)].find(r=>missing(r).length)}
function goNextTodo(){const r=nextTodo();if(r)goTo(r)}
// 離開目前這份之前，先把打好但沒按「套用」的日期和名稱存下來；填錯時停在原地。
function leaveFields(){
  if(app.dirtyDate)fixRocYear();
  if(app.tab==='admin'&&app.dirtyActivity&&activityError()){$('activityError').textContent=activityError();return null}
  const saved=commitPending(true,true);if(saved)refresh();return saved;
}
$('goNext').onclick=()=>{const saved=leaveFields();if(saved===null)return;todoCount()?goNextTodo():showPanel('export');if(saved)status(saved,'復原',undo)};
function openExport(){
  if(app.busy||!app.records.length||app.panel==='export')return;const saved=leaveFields();if(saved===null)return;
  if(!ready().length){status('還沒有完成的檔案可以匯出。每份都要有名稱和類別。');return}
  showPanel('export');if(saved)status(saved,'復原',undo);
}
$('exportReady').onclick=openExport;$('step3').firstElementChild.onclick=openExport;
$('step2').firstElementChild.onclick=()=>{if(!app.busy&&app.records.length&&app.panel!=='name')showPanel('name')};
$('onlyTodo').onchange=()=>{drawList();reveal()};
$('selectAll').onchange=()=>{if($('selectAll').checked)tick(app.visible,true);else{app.ticked.clear();afterSelect()}};

// ===== 順序、移除、拖曳 =====
function moveInGroup(r,delta){
  const sub=app.subs.get(r),other=sub&&sub[sub.indexOf(r)+delta];if(!other)return;commitPending();remember('調整順序');
  const a=app.records.indexOf(r),b=app.records.indexOf(other);[app.records[a],app.records[b]]=[app.records[b],app.records[a]];app.current=r;loadFields();draw();showPreview(r.file);reveal();
}
function removeRecords(list){
  if(!list.length)return;commitPending();remember(`移除 ${list.length} 份`);const gone=new Set(list),i=app.ordered.indexOf(app.current);
  const next=[...app.ordered.slice(Math.max(0,i)),...app.ordered.slice(0,Math.max(0,i)).reverse()].find(r=>!gone.has(r));
  app.records=app.records.filter(r=>!gone.has(r));for(const r of gone)app.ticked.delete(r);if(gone.has(app.current))app.current=next||null;refresh();status(`已從清單移除 ${list.length} 份，電腦裡的檔案還在。`,'復原',undo);
}
$('removeSelected').onclick=()=>removeRecords(targets());
$('sortMode').onchange=()=>{
  const mode=$('sortMode').value;$('sortMode').value='';if(!mode)return;commitPending();remember('重新排序');
  const byName=(a,b)=>a.file.name.localeCompare(b.file.name,'zh-Hant',{numeric:true,sensitivity:'base'});
  app.records=[...app.records].sort(mode==='name'?byName:(a,b)=>a.shot.time-b.shot.time||byName(a,b));refresh();status(mode==='name'?'已依原檔名排序，編號跟著更新。':'已依時間排序，編號跟著更新。');
};
let dragging=null;
const clearMarks=()=>$('list').querySelectorAll('.drop-before,.drop-after,.drop-into').forEach(n=>n.classList.remove('drop-before','drop-after','drop-into'));
function dropPlace(e){
  const row=e.target.closest?.('.row'),head=e.target.closest?.('.sub-head,.group-head');
  if(row){const target=recordOf(row),box=row.getBoundingClientRect();if(!target||dragging.includes(target)||target.kind==='lit'&&dragging.some(r=>r.kind!=='lit'))return null;if(!hasActivity(target)&&dragging.some(r=>groupKey(r)!==groupKey(target)))return null;return {node:row,target,after:e.clientY>box.top+box.height/2}}
  if(head){const g=groupOf(head);if(!g?.activity)return null;return {node:head,group:g,category:head.dataset.category}}
  return null;
}
$('list').addEventListener('dragstart',e=>{const r=recordOf(e.target);if(!r||app.busy){e.preventDefault();return}dragging=app.ticked.has(r)?app.ordered.filter(x=>app.ticked.has(x)):[r];e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',r.file.name)});
$('list').addEventListener('dragover',e=>{if(!dragging)return;clearMarks();const p=dropPlace(e);if(!p)return;e.preventDefault();p.node.classList.add(p.target?(p.after?'drop-after':'drop-before'):'drop-into')});
$('list').addEventListener('drop',e=>{
  if(!dragging)return;e.preventDefault();const p=dropPlace(e),items=dragging;dragging=null;clearMarks();if(!p)return;commitPending();remember(`移動 ${items.length} 份`);
  const to=p.target||{kind:'admin',date:p.group.date,activity:p.group.name,category:p.category};
  for(const r of items)if(to.kind==='admin'&&(p.group||hasActivity(to))){r.kind='admin';r.date=to.date;r.activity=to.activity;if(to.category!==undefined)r.category=to.category}
  if(p.target){const rest=app.records.filter(r=>!items.includes(r));rest.splice(rest.indexOf(p.target)+(p.after?1:0),0,...items);app.records=rest}
  app.current=items[0];refresh();reveal();status(`已移動 ${items.length} 份。`);
});
$('list').addEventListener('dragend',()=>{dragging=null;clearMarks()});

// ===== 命名欄位 =====
function same(list,key){const v=list[0]?.[key]??'';return list.every(r=>r[key]===v)?v:null}
// 改了日期或名稱卻沒按「套用」就換檔、選類別或匯出時，把修改存進原本那幾份，不讓它不見。
// 還沒命名的檔案：打好的名稱先留在欄位裡（可能是先打名稱、再去勾選檔案），all 為 true 才套用；
// 只改了日期時，saveDate 為 true 就記在那份檔案上。回傳要告訴使用者的話，沒有修改就回傳空字串。
function commitPending(all=false,saveDate=false){
  if(app.dirtyDate)fixRocYear();
  const d=app.dirtyDate,date=$('date').value,ok=validDate(date),activity=app.dirtyActivity?clean($('activity').value):'';
  const list=app.fieldList.filter(r=>r.kind!=='lit'&&app.records.includes(r)),named=list.some(hasActivity);
  if(!list.length||!(d||activity))return '';
  if(!named&&(app.tab==='lit'||!all&&(activity||!saveDate)))return '';
  app.dirtyDate=app.dirtyActivity=app.carried=false;
  const changes=list.map(r=>({r,date:hasActivity(r)?(d&&ok?date:r.date):ok?date:r.date,activity:activity&&(hasActivity(r)||ok)?activity:r.activity})).filter(c=>c.date!==c.r.date||c.activity!==c.r.activity);
  const badDate=d&&!ok?'日期沒有填完整，維持原本的日期。':'';if(!changes.length)return badDate;
  remember(`修改 ${changes.length} 份的日期或名稱`);for(const c of changes){c.r.date=c.date;c.r.activity=c.activity}
  const first=changes[0],alike=changes.every(c=>c.date===first.date&&c.activity===first.activity);
  return (!alike?`已存下 ${changes.length} 份的修改。`:first.activity?`已存下修改：${changes.length} 份是 ${fileDate(first.date)}「${first.activity}」。`:`已記下剛才那${changes.length>1?` ${changes.length} `:''}份的日期 ${fileDate(first.date)}。`)+badDate;
}
// 換檔時載入該檔的資料；還沒套用的輸入（例如先打好名稱、再去勾選檔案）會保留，並提醒還沒套用。
function loadFields(){
  const list=targets(),moved=app.loadedFor!==app.current,saved=commitPending(false,moved&&!app.ticked.size),typed=clean($('activity').value);
  if(moved&&!app.ticked.size&&!app.dirtyActivity)app.dirtyDate=false;
  app.fieldList=list;app.loadedFor=app.current;if(!list.length)return;
  if(list.every(r=>r.kind==='lit'))app.tab='lit';else if(list.some(hasActivity)&&list.every(r=>r.kind!=='lit'))app.tab='admin';
  const named=list.some(hasActivity),waiting=moved&&app.dirtyActivity&&typed;if(named)app.dirtyDate=app.dirtyActivity=false;
  app.carried=app.dirtyDate&&(app.carried||moved);
  if(saved)status(saved,'復原',undo);else if(waiting)status(named?`剛才填的「${typed}」沒有套用到任何檔案，已清掉。`:`「${typed}」還沒套用。要用在${app.ticked.size?`勾選的 ${list.length} 份`:'這份'}，請按 Enter 或「套用」。`);
  if(!app.dirtyActivity){const v=same(list,'activity');$('activity').value=v??'';$('activity').placeholder=v===null?'（選到不同的名稱）':'例如：霸凌審查會議、午餐費調查'}
  if(!app.dirtyDate){const v=same(list,'date');$('date').value=v||list.map(fileDay).sort()[0];showRoc(true)}
  if(document.activeElement!==$('note')){const v=same(list,'note');$('note').value=v??'';$('note').placeholder=v===null?'（各份說明不同）':'例如：調查報告'}
  for(const [id,key] of [['author','author'],['year','year'],['paperTitle','title']])$(id).value=same(list,key)??'';
  $('activityError').textContent=$('litError').textContent='';
}
function drawHint(){
  const list=targets(),v=$('date').value,days=[...new Set(list.map(fileDay))].sort(),exif=list.length&&list.every(r=>r.shot.source==='exif');let text='',warn=true;
  if(!validDate(v)&&rocInput())text='請填完整的民國日期，例如 '+roc(dateString(new Date()));
  else if(!validDate(v)){const ad=fromRoc(v)?.slice(0,4);text=ad?`年份要填西元。民國 ${ad-1911} 年會自動換成 ${ad} 年`:`請填完整的日期，年份用西元（今年是 ${new Date().getFullYear()}）`}
  else if(days.length>1)text=`選到的檔案橫跨 ${shortDay(days[0])}～${shortDay(days.at(-1))}，請確認活動日期`;
  else if(days.length&&days[0]!==v&&app.carried){text=`日期沿用剛才填的；${list.length>1?'這些檔案':'這份'}的${exif?'拍攝日':'檔案日期'}是 ${shortDay(days[0])}，請確認`}
  else if(days.length&&days[0]!==v){text=`${exif?'照片拍攝日':'檔案日期'}是 ${shortDay(days[0])}，和填的不同`;warn=exif}
  else if(exif){text='依照片拍攝日填入';warn=false}
  else if(!list.every(hasActivity))text='依檔案日期填入，請確認是不是活動當天';
  $('dateHint').textContent=text;$('dateHint').classList.toggle('warn',warn);$('roc').textContent=!validDate(v)?'':rocInput()?'西元 '+v.replace(/-/g,'.'):'民國 '+roc(v);
}
function activityError(){return !validDate($('date').value)?(rocInput()?'請填完整的民國日期，例如 115.12.15。':'請填完整的日期，年份用西元。'):!clean($('activity').value)?'請填活動或案件名稱。':''}
// 年份打成民國（例如 115）：打字途中不換，離開欄位或要用到日期時才換成西元。
function fixRocYear(){const ad=fromRoc($('date').value);if(ad)$('date').value=ad;return !!ad}
// 設定成用民國填日期時，改用文字欄 dateRoc；真正的日期一律存在 date 欄（西元），其他程式只看 date。
const rocInput=()=>settings.dateInput==='roc';
// 正在打字時不改欄位內容；打錯的字也留著，讓使用者自己改。
function showRoc(force){
  $('date').hidden=rocInput();$('dateRoc').hidden=!rocInput();$('dateLabel').htmlFor=rocInput()?'dateRoc':'date';
  const v=$('date').value;if(force||document.activeElement!==$('dateRoc')&&validDate(v))$('dateRoc').value=validDate(v)?roc(v):'';
}
function setActivity(list,date,activity){for(const r of list){r.kind='admin';r.date=date;r.activity=activity}app.dirtyDate=app.dirtyActivity=app.carried=false}
function applyActivity(){
  fixRocYear();
  const list=targets(),error=activityError();if(app.busy||!list.length)return;$('activityError').textContent=error;if(error){(error.includes('日期')?$(rocInput()?'dateRoc':'date'):$('activity')).focus();return}
  const date=$('date').value,activity=clean($('activity').value),wasDone=list.every(r=>!missing(r).length),day=list.length===1&&!hasActivity(list[0])?fileDay(list[0]):null;
  remember(`名稱「${activity}」套用到 ${list.length} 份`);setActivity(list,date,activity);drawList();
  const mates=day?app.records.filter(r=>r.kind==='admin'&&!hasActivity(r)&&fileDay(r)===day):[];
  if(wasDone){loadFields();draw();reveal()}else goTo(app.ordered.find(r=>list.includes(r)&&!clean(r.category))||nextTodo()||list[0]);
  $('list').focus({preventScroll:true});
  const text=`「${activity}」已套用到 ${list.length} 份。`+(wasDone?'':'接著看預覽，按數字鍵選類別。');
  if(mates.length)status(text,`同一天另外 ${mates.length} 份也套用`,()=>{const now=mates.filter(r=>app.records.includes(r)&&!hasActivity(r));remember(`名稱「${activity}」套用到 ${now.length} 份`);setActivity(now,date,activity);refresh();reveal();status(`「${activity}」也套用到同一天的 ${now.length} 份。`)});
  else status(text);
}
function setCategory(name){
  const list=targets();if(app.busy||app.tab!=='admin'||app.panel!=='name'||!list.length)return;
  // 已命名的檔案改過日期或名稱：先存下來。還沒命名的：名稱已經打好但沒按套用，選類別時一起套用。
  const saved=commitPending(false,true);
  const pending=app.dirtyActivity&&!!clean($('activity').value);if(pending&&activityError()){$('activityError').textContent=activityError();return}
  const wasDone=list.every(r=>!missing(r).length),clear=list.every(r=>r.category===name),order=[...app.ordered],at=order.indexOf(list.at(-1)),key=groupKey(list.at(-1));
  const mates=order.filter(r=>groupKey(r)===key);
  remember(clear?`取消類別「${name}」`:`${list.length} 份分到「${name}」`);
  if(pending)setActivity(list,$('date').value,clean($('activity').value));
  for(const r of list){r.kind='admin';r.category=clear?'':name}
  const after=pool=>{const open=pool.filter(r=>!clean(r.category)&&r.kind!=='lit');return open.find(r=>order.indexOf(r)>at)||open[0]};
  if(wasDone||clear){refresh();reveal()}else{drawList();const next=after(mates)||after(order)||nextTodo();if(next)goTo(next);else{app.ticked.clear();refresh();reveal()}}
  const left=todoCount();status(saved+(clear?`已取消「${name}」。`:`${list.length} 份分到「${name}」。${left?'':'全部完成，可以匯出了。'}`));return true;
}
// 「＋ 自訂」：新增類別後直接套用到目前的檔案；已經有同名類別就直接套用，不重複新增。
function openCustom(open){
  $('customForm').hidden=!open;$('customError').textContent='';$('customCategory').value='';drawPanel();
  if(open){$('customCategory').focus({preventScroll:true});$('customForm').scrollIntoView({block:'nearest'})}else $('list').focus({preventScroll:true});
}
function saveCustom(){
  const list=targets(),name=clean($('customCategory').value);if(app.busy||!list.length)return;
  if(!name){$('customError').textContent='請輸入類別名稱。';$('customCategory').focus();return}
  const added=createCategory(name);openCustom(false);
  if(list.every(r=>clean(r.category)===name)){status(`這 ${list.length} 份已經是「${name}」。`);return}
  if(setCategory(name)&&added)status(`已新增類別「${name}」。${$('status').textContent}`);
}
$('saveCustom').onclick=saveCustom;$('cancelCustom').onclick=()=>openCustom(false);
$('customCategory').oninput=()=>{$('customError').textContent=''};
$('customCategory').addEventListener('keydown',e=>{if(e.key==='Escape'&&!e.isComposing){e.preventDefault();openCustom(false)}});
function applyLit(){
  const list=targets(),v={author:clean($('author').value),year:$('year').value.trim(),title:clean($('paperTitle').value)};if(app.busy||!list.length)return;
  let error='';if(list.length===1)error=!v.author?'請填作者。':!/^\d{4}$/.test(v.year)?'請填四位數西元年份。':!v.title?'請填文獻名稱。':'';else if(v.year&&!/^\d{4}$/.test(v.year))error='請填四位數西元年份。';else if(!v.author&&!v.year&&!v.title)error='請至少填一項要套用的資料。';
  $('litError').textContent=error;if(error)return;
  const wasDone=list.every(r=>!missing(r).length);remember(`文獻資料套用到 ${list.length} 份`);for(const r of list){r.kind='lit';for(const k in v)if(v[k])r[k]=v[k]}
  drawList();const next=wasDone?null:list.find(r=>missing(r).length)||nextTodo();if(next)goTo(next);else{refresh();reveal()}status(`文獻資料已套用到 ${list.length} 份。`);
}
$('applyActivity').onclick=applyActivity;$('applyLit').onclick=applyLit;
const onEnter=(id,run)=>$(id).addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.isComposing&&e.keyCode!==229){e.preventDefault();run()}});
onEnter('activity',applyActivity);onEnter('customCategory',saveCustom);onEnter('note',()=>$('list').focus({preventScroll:true}));for(const id of ['author','year','paperTitle'])onEnter(id,applyLit);
$('activity').oninput=()=>{app.dirtyActivity=!!$('activity').value.trim();$('activityError').textContent='';drawPanel()};
function dateChanged(){app.dirtyDate=true;app.carried=false;$('activityError').textContent='';drawPanel()}
$('date').oninput=dateChanged;
$('dateRoc').oninput=()=>{$('date').value=readRoc($('dateRoc').value)||'';dateChanged()};
$('dateRoc').onblur=()=>showRoc();onEnter('dateRoc',()=>$('activity').focus());
$('date').onblur=()=>{if(fixRocYear()){const y=Number($('date').value.slice(0,4));dateChanged();status(`民國 ${y-1911} 年已換成西元 ${y} 年。`)}};
const shiftDay=n=>{const d=new Date(($('date').value||dateString(new Date()))+'T12:00:00');d.setDate(d.getDate()+n);$('date').value=dateString(d);dateChanged()};
$('dayPrev').onclick=()=>shiftDay(-1);$('dayNext').onclick=()=>shiftDay(1);
let noteSaved=false;$('note').onfocus=()=>{noteSaved=false};
$('note').oninput=()=>{const list=targets();if(!list.length)return;if(!noteSaved){remember('補充說明');noteSaved=true}for(const r of list)r.note=$('note').value;draw()};
$('tabAdmin').onclick=()=>{app.tab='admin';drawPanel()};$('tabLit').onclick=()=>{app.tab='lit';drawPanel()};

// ===== 繪製 =====
function drawPanel(){
  const list=targets(),scope=scopeText(),lit=app.tab==='lit',left=todoCount();showRoc();
  $('adminForm').hidden=lit;$('litForm').hidden=!lit;$('tabAdmin').setAttribute('aria-pressed',String(!lit));$('tabLit').setAttribute('aria-pressed',String(lit));
  for(const id of ['activityScope','categoryScope','litScope'])$(id).textContent=scope;
  $('applyActivity').textContent=$('applyLit').textContent=`套用到${app.ticked.size?` ${app.ticked.size} 份`:'這份'}（Enter）`;$('enterTip').hidden=!(app.dirtyActivity&&/[1-9１-９]$/.test($('activity').value.trim()));
  $('applyActivity').classList.toggle('primary',list.some(r=>!hasActivity(r))||app.dirtyActivity||app.dirtyDate);
  const acts=app.groups.filter(g=>g.activity);
  // 超過 6 個時先列出日期最接近目前這份的 5 個，其餘按「另外 ○ 個」展開。
  const many=acts.length>6,here=app.current,day=!here?'':hasActivity(here)?here.date:fileDay(here),gap=g=>(here&&g.key===groupKey(here)?-1:Math.abs(new Date(g.date)-new Date(day))),near=new Set(many?[...acts].sort((a,b)=>gap(a)-gap(b)).slice(0,5):acts);
  const more=el('button','more',app.moreActs?'收合 ▴':`另外 ${acts.length-5} 個 ▾`);more.type='button';more.setAttribute('aria-expanded',String(app.moreActs));more.onclick=()=>{app.moreActs=!app.moreActs;drawPanel();$('activityChips').querySelector('.more')?.focus()};
  $('activityChips').hidden=!acts.length;$('activityChips').replaceChildren(el('small','','加到：'),...acts.filter(g=>app.moreActs||near.has(g)).map(g=>{const b=el('button','',`${shortDay(g.date).split('（')[0]} ${g.name}`);b.type='button';b.title=g.title;b.setAttribute('aria-pressed',String(list.length>0&&list.every(r=>groupKey(r)===g.key)));b.onclick=()=>{$('date').value=g.date;$('activity').value=g.name;applyActivity()};return b}),...(many?[more]:[]));
  $('categories').replaceChildren(...settings.categories.map((c,i)=>{const b=el('button');b.type='button';const on=list.length>0&&list.every(r=>clean(r.category)===c);b.setAttribute('aria-pressed',String(on));if(i<9)b.append(el('kbd','',String(i+1)));b.append(el('span','',c));b.title=on?'再按一次取消':c;b.onclick=()=>setCategory(c);return b}));
  const add=el('button','add-category','＋ 自訂');add.type='button';add.setAttribute('aria-expanded',String(!$('customForm').hidden));add.onclick=()=>openCustom($('customForm').hidden);$('categories').append(add);
  $('saveCustom').textContent=`新增，並套用到${app.ticked.size?` ${app.ticked.size} 份`:'這份'}`;
  // 還沒套用的輸入也先反映在檔名預覽上。
  const r=app.current;let name='';
  if(r){if(lit)name=baseName({...r,kind:'lit',author:$('author').value,year:$('year').value.trim(),title:$('paperTitle').value})+extension(r.file.name);else name=app.dirtyActivity||app.dirtyDate||!hasActivity(r)||r.kind==='lit'?baseName({...r,kind:'admin',date:$('date').value,activity:$('activity').value})+extension(r.file.name):app.names.get(r);if(lit&&!missing(r).length&&name.replace(extension(name),'')===baseName(r))name=app.names.get(r)}
  $('resultName').textContent=name;$('resultName').classList.toggle('draft',name.includes('〔'));
  $('goNext').textContent=left?`下一份未完成（還有 ${left} 份）→`:'全部完成，前往匯出 →';$('goNext').classList.toggle('primary',!left);
  const done=app.records.length-left;$('exportReady').hidden=!left||!done;$('exportReady').textContent=`先匯出已完成的 ${done} 份`;
  drawHint();
}
for(const id of ['author','year','paperTitle'])$(id).oninput=()=>{$('litError').textContent='';drawPanel()};
function draw(){
  const all=app.records.length,done=all-todoCount();
  $('welcome').hidden=!!all;$('workspace').hidden=!all;document.body.classList.toggle('is-empty',!all);
  drawList();
  $('progressText').textContent=`已完成 ${done} / ${all} 份`;$('progressBar').style.width=all?done/all*100+'%':'0';
  $('selectAll').checked=app.visible.length>0&&app.visible.every(r=>app.ticked.has(r));$('selectAll').indeterminate=app.ticked.size>0&&!$('selectAll').checked;
  $('selectedText').textContent=app.ticked.size?`已勾選 ${app.ticked.size} 份`:'';$('removeSelected').hidden=!app.ticked.size;
  $('previewName').textContent=app.current?.file.name||'';$('previewName').title=app.current?app.current.file.name+(app.current.folder?`\n原資料夾：${app.current.folder}`:''):'';
  $('undo').disabled=app.busy||!app.history.length;$('undo').title=app.history.length?`復原：${app.history.at(-1).label}（Ctrl+Z）`:'沒有可復原的步驟';
  const step=!all?1:app.panel==='export'?3:2;for(const n of [1,2,3]){$('step'+n).classList.toggle('current',n===step);$('step'+n).classList.toggle('done',n<step)}
  for(const n of [2,3])$('step'+n).firstElementChild.disabled=!all||app.busy;
  drawPanel();if(app.panel==='export')drawExport();
}
function refresh(){for(const r of [...app.ticked])if(!app.records.includes(r))app.ticked.delete(r);loadFields();draw();showPreview(app.current?.file||null)}
function showPanel(name){app.panel=name;$('namePanel').hidden=name!=='name';$('exportPanel').hidden=name!=='export';if(name==='export'){app.ticked.clear();exportStatus('')}if(app.records.length){loadFields();draw()}}
function setBusy(on){app.busy=on;$('workspace').inert=on;$('pick').disabled=$('pickFolder').disabled=on;if(app.records.length)draw()}
function resetBatch(){app.records=[];app.ticked.clear();app.current=app.anchor=null;app.history=[];app.collapsed.clear();app.dirtyDate=app.dirtyActivity=app.carried=false;app.fieldList=[];app.loadedFor=null;app.tab='admin';app.moreActs=false;out.lastSignature=null;out.report=[];$('onlyTodo').checked=false;$('activity').value='';$('customForm').hidden=true;status('');showPanel('name');refresh()}

// ===== 快速鍵 =====
document.addEventListener('keydown',e=>{
  if($('settings').open||app.busy||!app.records.length||e.isComposing)return;
  if(e.target.matches?.('input:not([type=checkbox]),select,textarea'))return;
  const mod=e.ctrlKey||e.metaKey;
  if(mod&&e.key.toLowerCase()==='z'&&!e.shiftKey){e.preventDefault();undo();return}
  if(mod&&e.key.toLowerCase()==='a'&&app.panel==='name'){e.preventDefault();tick(app.visible,true);return}
  if(mod)return;
  const digit=/^(?:Digit|Numpad)([1-9])$/.exec(e.code);
  if(digit&&!e.altKey&&!e.shiftKey){const c=settings.categories[digit[1]-1];if(c&&!e.repeat){e.preventDefault();setCategory(c)}return}
  if(e.key==='ArrowUp'||e.key==='ArrowDown'){e.preventDefault();const d=e.key==='ArrowUp'?-1:1;if(e.altKey){if(app.current)moveInGroup(app.current,d)}else page(d)}
  else if((e.key==='ArrowLeft'||e.key==='ArrowRight')&&!e.altKey){if(turnPdf(e.key==='ArrowLeft'?-1:1))e.preventDefault()}
  else if(e.key==='Delete'&&app.panel==='name')removeRecords(targets());
  else if(e.key==='Escape'&&app.ticked.size){app.ticked.clear();afterSelect()}
});

// ===== 設定 =====
function drawSettings(){
  $('nameYear').value=settings.nameYear;$('dateInput').value=settings.dateInput;
  $('separator').value=settings.separator;$('customSeparator').value=settings.customSeparator;$('customSeparator').hidden=settings.separator!=='custom';
  $('categoryEditor').replaceChildren(...settings.categories.map((c,i)=>{const li=el('li');li.append(el('span','',c));for(const [mark,label,run,off] of [['↑','往前移',()=>{const l=settings.categories;[l[i-1],l[i]]=[l[i],l[i-1]]},i===0],['×','刪除',()=>settings.categories.splice(i,1),settings.categories.length===1]]){const b=el('button','',mark);b.type='button';b.disabled=off;b.setAttribute('aria-label',`${label} ${c}`);b.onclick=()=>{run();changedSettings()};li.append(b)}return li}));
}
function changedSettings(){saveSettings();drawSettings();if(app.records.length)draw()}
$('openSettings').onclick=()=>{$('categoryError').textContent='';drawSettings();$('settings').showModal()};$('closeSettings').onclick=()=>$('settings').close();
$('separator').onchange=()=>{settings.separator=$('separator').value;changedSettings()};$('customSeparator').onchange=()=>{settings.customSeparator=$('customSeparator').value;changedSettings()};
for(const id of ['nameYear','dateInput'])$(id).onchange=()=>{settings[id]=$(id).value;changedSettings()};
function createCategory(name){if(settings.categories.includes(name))return false;settings.categories.push(name);changedSettings();return true}
function addCategory(){const c=clean($('newCategory').value);$('categoryError').textContent=!c?'請輸入類別名稱。':settings.categories.includes(c)?'已經有這個類別。':'';if($('categoryError').textContent)return;$('newCategory').value='';createCategory(c)}
$('addCategory').onclick=addCategory;onEnter('newCategory',addCategory);
$('resetCategories').onclick=()=>{settings.categories=[...defaultCategories];changedSettings()};

loadSettings();for(const n of [1,2,3])$('step'+n).classList.toggle('current',n===1);
