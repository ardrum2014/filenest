'use strict';
const namingFields=['date','purpose','activity','separator','customSeparator','namingMode','author','year','paperTitle'];
let folderSerial=0,records=[],batchPromptDone=false,batchApplied=false,lastFilled=null,prefillHinted=false,lastExportSig=null;
function readNaming(){return Object.fromEntries(namingFields.map(id=>[id,$(id).value]))}
function loadNaming(data){for(const id of namingFields)$(id).value=data[id]??''}
function recordSeparator(d){return d.separator==='custom'?d.customSeparator.replace(/[<>:"/\\|?*\u0000-\u001f]/g,''):d.separator}
function recordBase(d){return d.namingMode==='literature'?`${clean(d.author)}（${d.year.trim()}）${clean(d.paperTitle)}`:[roc(d.date),clean(d.purpose),clean(d.activity)].join(recordSeparator(d))}
function recordError(d){if(d.namingMode==='literature'){if(!clean(d.author))return '請填入作者';if(!/^\d{4}$/.test(d.year.trim()))return '請填入四位數西元年份';if(!clean(d.paperTitle))return '請填入文獻名稱'}else{if(!d.date||Number(d.date.slice(0,4))<=1911)return '請選擇有效日期';if(!clean(d.activity))return '請填入活動名稱';if(!clean(d.purpose))return '請選擇文件用途（看右側預覽判斷）'}if(d.separator==='custom'&&d.namingMode!=='literature'&&!recordSeparator(d))return '請填入有效的自訂分隔符號';return ''}
// 檔名主體相同就一起編號（不分 JPG／PNG 等副檔名），號碼照清單順序。
function recordName(i){const r=records[i],raw=recordBase(r.data)+extension(r.file.name),key=recordBase(r.data).toLowerCase();const equal=records.filter(x=>recordBase(x.data).toLowerCase()===key);if(equal.length===1)return raw;const pos=equal.indexOf(r)+1,width=Math.max(2,String(equal.length).length);return recordBase(r.data)+(r.data.namingMode==='literature'?'-':recordSeparator(r.data))+String(pos).padStart(width,'0')+extension(r.file.name)} // 超過 99 份自動改成三位數
function saveNaming(){if(!records[active])return;const data=readNaming();if(JSON.stringify(data)!==JSON.stringify(records[active].data)){records[active].data=data;records[active].confirmed=false;records[active].touched=true;records[active].userEdited=true}if(!recordError(records[active].data))lastFilled={...records[active].data}}
// 還沒動過的檔案，自動帶入最近一份填好的命名資料（照片若已依拍攝日填好日期，保留它的日期）。
function prefill(r){if(!r||r.touched||!lastFilled)return false;const ownDate=r.autoDate?r.data.date:null;r.data={...lastFilled};if(ownDate)r.data.date=ownDate;r.touched=true;r.confirmed=false;return true}
function announcePrefill(){if(prefillHinted)return;prefillHinted=true;status('已自動帶入上一份的日期、用途與活動名稱，不同的地方直接修改即可。')}
// 換檔時不再捲動整個網頁；只在清單框內部捲動，讓目前這份保持可見。
function goFile(index){if(busy||!records.length)return;saveNaming();active=Math.max(0,Math.min(index,records.length-1));const filled=prefill(records[active]);if(filled)refreshConfirmedNames();loadNaming(records[active].data);drawBatch();preview();keepActiveVisible();if(filled)announcePrefill()}
function scrollInside(box,row){if(!box||!row)return;const b=box.getBoundingClientRect(),r=row.getBoundingClientRect();if(r.top<b.top)box.scrollTop-=b.top-r.top+4;else if(r.bottom>b.bottom)box.scrollTop+=r.bottom-b.bottom+4}
function keepActiveVisible(){scrollInside($('list'),$('list').children[active])}
// 確認時記下當時的新檔名；之後若因同名檔案增加而改了序號，清單會標出來。
function markConfirmed(i,value){const r=records[i];r.confirmed=value;r.confirmedName=value?recordName(i):null}
// 使用者自己排序、移動或一次命名時，序號本來就會變，不需要再提醒。
function refreshConfirmedNames(){records.forEach((r,i)=>{if(r.confirmed)r.confirmedName=recordName(i)})}
// 還沒填完時的檔名預覽：缺的欄位用〔用途〕這類標示，不會出現「115.11.28---01」這種怪檔名。
function draftName(d,file){const ph=(v,label)=>clean(v||'')||`〔${label}〕`;const base=d.namingMode==='literature'?`${ph(d.author,'作者')}（${/^\d{4}$/.test((d.year||'').trim())?d.year.trim():'〔年份〕'}）${ph(d.paperTitle,'文獻名稱')}`:[d.date&&Number(d.date.slice(0,4))>1911?roc(d.date):'〔日期〕',ph(d.purpose,'用途'),ph(d.activity,'活動名稱')].join(recordSeparator(d));return base+extension(file.name)}
function setConfirmed(i,value){if(busy||!records[i])return;saveNaming();if(value&&recordError(records[i].data)){drawBatch();status(recordError(records[i].data));return}markConfirmed(i,value);drawBatch()}
function confirmAndNext(){if(busy||!records[active])return;saveNaming();const error=recordError(records[active].data);if(error){drawBatch();status(error);return}markConfirmed(active,true);const i=pendingIndex();if(i>=0)goFile(i);else{drawBatch();status('全部已確認，請核對檔案清單後匯出。');$('export').scrollIntoView({behavior:'smooth',block:'nearest'})}}
function drawBatch(){
  const ready=records.filter(r=>r.confirmed&&!recordError(r.data)).length,all=records.length;
  $('progress').textContent=all?`已確認 ${ready} / ${all} 份`:'尚未加入檔案';
  // 檔案清單與匯出核對合成一份：☐ 原檔名 → 新檔名 ×
  const listTop=$('list').scrollTop;
  $('list').replaceChildren();
  records.forEach((r,i)=>{
    const err=recordError(r.data);
    const row=document.createElement('div');row.className='file'+(i===active?' active':'')+(r.confirmed&&!err?' done':'');
    const box=document.createElement('input');box.type='checkbox';box.checked=r.confirmed&&!err;box.disabled=busy||!!err;box.title=err?`還不能確認：${err}`:'勾選表示這份命名已確認';box.setAttribute('aria-label',`已確認：${r.file.name}`);box.onchange=()=>setConfirmed(i,box.checked);
    const pick=document.createElement('button');pick.className='select';pick.setAttribute('aria-current',i===active?'true':'false');pick.title='開啟這份';
    const title=document.createElement('small');title.textContent=`${i+1}. ${r.file.name}`;
    const detail=document.createElement('strong');detail.className=err?'pending':'';detail.textContent=err?`→ 尚未完成：${err}`:`→ ${recordName(i)}`;pick.append(title,detail);pick.onclick=()=>goFile(i);
    if(r.confirmed&&!err&&r.confirmedName&&r.confirmedName!==recordName(i)){const note=document.createElement('small');note.className='renamed';note.textContent=`↻ 序號已更新（確認時是 ${r.confirmedName}）`;note.title='因為有其他同名檔案，系統自動加上或調整了序號；確認狀態保留。';pick.append(note)}
    if(r.shot){const shot=document.createElement('small');shot.className='shot'+(r.shot.source==='file'?' warn':'');shot.textContent=r.shot.source==='exif'?`📷 ${shotLabel(r.shot)}`:`⚠ 用檔案時間 ${shotLabel(r.shot)}`;shot.title=r.shot.source==='exif'?'照片內記錄的拍攝時間':'這張讀不到拍攝時間，改用檔案修改時間排序，可能不準';pick.append(shot)}
    const remove=document.createElement('button');remove.className='remove';remove.textContent='×';remove.setAttribute('aria-label','移除 '+r.file.name);remove.onclick=()=>{if(busy)return;saveNaming();records.splice(i,1);files.splice(i,1);if(i<active)active--;active=Math.max(0,Math.min(active,records.length-1));if(records[active])loadNaming(records[active].data);refreshConfirmedNames();drawBatch();preview()};
    // ↑ ↓ 調整順序：序號照清單順序，所以順序一改號碼就跟著變。
    const order=document.createElement('div');order.className='order';
    const up=document.createElement('button');up.textContent='↑';up.disabled=busy||i===0;up.setAttribute('aria-label',`把 ${r.file.name} 往上移`);up.onclick=()=>moveRecord(i,-1);
    const down=document.createElement('button');down.textContent='↓';down.disabled=busy||i===records.length-1;down.setAttribute('aria-label',`把 ${r.file.name} 往下移`);down.onclick=()=>moveRecord(i,1);
    order.append(up,down);
    row.append(box,pick,order,remove);$('list').append(row);
  });
  $('list').scrollTop=listTop;
  // 加入檔案後，大拖曳區縮成一列。
  $('drop').classList.toggle('compact',!!all);$('dropTitle').textContent=all?'拖曳到這裡，或':'把檔案拖曳到這裡';$('pick').textContent=all?'＋ 加入更多檔案':'選擇本機檔案';
  const fillable=records.filter(r=>!recordError(r.data)),fillConfirmed=fillable.filter(r=>r.confirmed).length;
  $('reviewAllRow').hidden=!all;$('reviewAll').disabled=busy||!fillable.length;
  $('reviewAll').checked=fillable.length>0&&fillConfirmed===fillable.length;$('reviewAll').indeterminate=fillConfirmed>0&&fillConfirmed<fillable.length;
  $('reviewAllLabel').textContent=fillable.length===all?`全部勾選為已確認（共 ${all} 份）`:`勾選全部已填妥的檔案（${fillable.length} / ${all} 份已填妥，其餘需先補資料）`;
  // 匯出資料夾：加入檔案後若尚未指定，就在清單下方提示；指定後只留「變更」按鈕。
  const canPickFolder=!!window.showDirectoryPicker;
  $('folderPrompt').hidden=!all||!!directory||!canPickFolder;
  $('chooseDir').textContent=directory?'變更':'選擇資料夾';$('chooseDir').disabled=busy;$('promptChooseDir').disabled=busy;
  $('directory').textContent=directory?`儲存位置：${directory.name}`:canPickFolder?'尚未選擇資料夾（未選擇時，會把全部檔案打包成一個 ZIP 下載）':'此瀏覽器不支援指定資料夾，會把全部檔案打包成一個 ZIP 下載';
  $('directory').classList.toggle('set',!!directory);
  const d=readNaming(),isLit=d.namingMode==='literature',error=recordError(d);
  $('adminFields').hidden=isLit;$('literatureFields').hidden=!isLit;$('separatorField').hidden=isLit;$('customSeparator').hidden=d.separator!=='custom';
  const sepText=d.separator==='custom'?`自訂「${d.customSeparator||'…'}」`:($('separator').selectedOptions[0]?.textContent||'');
  $('advancedSummary').textContent=`⚙ 進階設定　·　${isLit?'論文文獻模式':`行政文件 · ${sepText}`}${all>=2?' · 套用到整批':''}`;
  $('roc').textContent=d.date?'民國 '+roc(d.date):'';
  $('name').textContent=records[active]?(error?draftName(d,records[active].file):recordName(active)):'加入檔案後，即可逐份命名';$('name').classList.toggle('draft',!records[active]||!!error);
  $('currentFile').textContent=records[active]?`第 ${active+1} / ${all} 份 · ${records[active].file.name}`:'加入檔案後，從清單選一份';
  $('validation').textContent=all?(error||(records[active].confirmed?'✓ 這份已確認，修改後需再次確認。':'命名資料已填妥，請確認內容與檔名。')):'可先填共同資料，再加入一批檔案。';
  const typed=[d.purpose,d.activity,d.author,d.paperTitle].join('');
  if(all&&illegalChars.test(typed))$('validation').textContent+=' 提醒：檔名不能用 / : ? * " < > | \\ 這些符號，已自動換成長得很像的全形字（例如 ／ ：），檔名不會缺字。';
  // 全部確認完成時，主按鈕改成「前往匯出」；否則照常「確認命名，下一份」。
  const allDone=!!all&&ready===all;
  // 還沒加入檔案時，底部操作列的按鈕都不能按，先藏起來讓畫面乾淨。
  document.querySelector('.action-bar').hidden=!all;document.body.classList.toggle('has-bar',!!all);
  $('confirmNext').textContent=allDone?'前往匯出 ↓':'確認命名，下一份 →';
  $('confirmNext').disabled=busy||!all||(!allDone&&!!error);$('prevFile').disabled=busy||active<=0;$('nextFile').disabled=busy||active>=all-1;
  $('previewConfirm').checked=!!(records[active]&&records[active].confirmed&&!error);$('previewConfirm').disabled=busy||!all||!!error;
  $('previewConfirmHint').textContent=!all?'':error?`還不能確認：${error}`:`新檔名：${recordName(active)}`;
  // 底部列直接說出還差什麼，按鈕灰掉時才知道原因。
  $('barInfo').textContent=!all?'先在上方加入檔案':allDone?`全部 ${all} 份已確認，可以匯出`:`第 ${active+1} / ${all} 份 · ${error?`⚠ ${error}`:records[active].confirmed?'✓ 已確認':'○ 待確認，命名正確就按上方按鈕'} · 已確認 ${ready} / ${all}`;
  $('barInfo').classList.toggle('warn',!!all&&!allDone&&!!error);
  // 新檔名直接顯示在底部列，不必捲到「整理後的檔名」框（那裡可能被操作列擋住）。
  $('barName').hidden=!all||allDone;if(all&&!allDone){$('barName').textContent=`→ ${error?draftName(d,records[active].file):recordName(active)}`;$('barName').classList.toggle('draft',!!error)}
  $('nextPending').disabled=busy||!all||ready===all;
  // 排序收成一個下拉選單，清單上方不再擠三顆按鈕。
  $('sortMode').hidden=all<2;$('sortMode').disabled=busy;$('sortTimeOption').disabled=!records.some(r=>r.shot);$('sortTimeOption').textContent=records.some(r=>r.shot)?'依拍攝時間':'依拍攝時間（沒有照片）';
  // 「一次命名全部」提示：2 份以上、還沒用過或沒按「不是」時顯示。
  // 「一次命名全部」可以重複使用：第一次是完整說明，用過或按「不是」後縮成一行，隨時可再套用。
  $('batchPrompt').hidden=all<2;$('batchPrompt').classList.toggle('compact',batchPromptDone);
  $('batchPromptTitle').textContent=batchPromptDone?'一次命名全部':`這 ${all} 份是同一類文件嗎？`;
  $('batchApplyAll').textContent=batchApplied?'用目前這份重新套用到全部':'一次命名全部';
  // 按之前先看到會套用哪個名字；目前這份沒填完就說缺什麼，不會偷偷改用別份的名字。
  $('batchPreview').textContent=!all?'':error?`目前這份還沒填完：${error}。填好才能套用。`:`將套用：${recordBase(d)}`;
  $('batchPreview').classList.toggle('warn',!!error);
  const photoCount=records.filter(r=>isImageFile(r.file)).length,mixed=photoCount>0&&photoCount<all;
  $('batchPhotosOnlyRow').hidden=!mixed;$('batchPhotosOnlyLabel').textContent=`只套用到 ${photoCount} 張照片（其餘 ${all-photoCount} 份文件另外命名）`;$('batchApplyAll').disabled=busy;$('batchDismiss').disabled=busy;$('applyCommon').disabled=busy||all<2;
  // 子資料夾分類：用目前這份示範存放位置；文獻模式一律依作者分。
  const lit=d.namingMode==='literature',by=$('folderBy').value;
  for(const o of $('folderBy').options)if(o.value)o.disabled=lit&&o.value!=='activity';
  $('folderBy').options[1].textContent=lit?'依作者':'依活動（日期-活動名稱）';
  $('subfolderLabel').textContent='匯出時分類到子資料夾';
  $('folderExample').textContent=!all||!by?'':`存放位置示範：${[directory?directory.name:'ZIP 檔',...folderPath(records[active]),recordName(active)].join(' \\ ')}`;
  // 匯出後：同一批、同一個資料夾不能再按一次（避免產生 (2) 重複檔），改出現「清空清單」。
  const exported=!!all&&exportSignature()===lastExportSig;
  $('export').disabled=busy||!all||ready!==all||exported;
  $('export').textContent=exported?`✓ 已匯出 ${all} 份${directory?`至「${directory.name}」`:''}`:all?(directory||all<2?`核對完成，匯出 ${all} 份檔案 ↗`:`核對完成，打包 ${all} 份成 ZIP 下載 ↗`):'另存並歸檔 ↗';
  $('export').title=exported?'這一批已經匯出。若要另存一份，請先「變更」資料夾。':'';
  $('clearAll').hidden=!exported;$('clearAll').disabled=busy;
  // 匯出完成後，底部主按鈕直接變成「清空」，一鍵開始下一批。
  if(exported){$('confirmNext').textContent='✓ 已匯出 · 清空，整理下一批';$('confirmNext').disabled=busy;$('barName').hidden=true;$('barInfo').textContent=`這 ${all} 份已匯出完成，原始檔案不受影響。`;$('barInfo').classList.remove('warn')}
  // 步驟列與引導合一：目前步驟亮起，旁邊一句話說明。
  const step=!all?1:ready===all?3:2;
  for(const n of [1,2,3]){$('step'+n).classList.toggle('current',n===step);$('step'+n).classList.toggle('done',n<step)}
  $('guide').textContent=step===1?'可一次拖入多份檔案，原檔名是亂數也沒關係。':step===3?(exported?'這一批已匯出完成！按底部「清空，整理下一批」就能開始下一批。':directory?`全部確認完成！核對清單後按「匯出」，會存到「${directory.name}」。`:'全部確認完成！核對清單、選擇資料夾後匯出。'):batchApplied?`已一次命名，請核對清單的順序與新檔名，沒問題就按清單上方「全部勾選」。還有 ${all-ready} 份待確認。`:`看右側預覽填好命名，按底部「確認命名」。還有 ${all-ready} 份待確認。${all>=2&&!batchPromptDone?'同一類文件可按清單下方的「一次命名全部」。':''}`;
}
update=function(){saveNaming();drawBatch()};
// 提示訊息：除了寫在匯出區，也浮在底部操作列上方，捲到哪裡都看得到，幾秒後自動消失。
let toastTimer=null;
status=function(message){
  $('status').textContent=message;const toast=$('toast');clearTimeout(toastTimer);
  if(!message){toast.hidden=true;return}
  toast.textContent=message;toast.hidden=false;toast.classList.remove('show');void toast.offsetWidth;toast.classList.add('show');
  if(!/^正在處理/.test(message))toastTimer=setTimeout(()=>{toast.hidden=true},Math.min(9000,3500+message.length*60));
};
$('toast').onclick=()=>{$('toast').hidden=true};
add=function(incoming){if(busy)return;batchPromptDone=false;saveNaming();const common=readNaming(),start=files.length;for(const file of incoming){files.push(file);records.push({file,data:{...common,purpose:'',paperTitle:''},confirmed:false})}let filled=false;if(files.length>start){active=start;filled=prefill(records[active]);loadNaming(records[active].data)}lastExportSig=null;drawBatch();preview();keepActiveVisible();status('');if(filled)announcePrefill();if(files.length>start)arrangeByShot(records.slice(start))};
// ===== 照片依拍攝時間排序（序號照清單順序，排好序號就跟著拍攝時間走）=====
const shotKey=r=>r.shot?r.shot.time:r.file.lastModified;
function reorderByShot(subset){
  const positions=subset.map(r=>records.indexOf(r)).filter(i=>i>=0).sort((a,b)=>a-b);
  const items=positions.map(i=>records[i]),sorted=[...items].sort((a,b)=>shotKey(a)-shotKey(b)),current=records[active];
  positions.forEach((p,k)=>{records[p]=sorted[k];files[p]=sorted[k].file});
  active=Math.max(0,records.indexOf(current));
  return {positions,sorted,moved:sorted.some((r,k)=>r!==items[k])};
}
async function arrangeByShot(batch){
  // 讀拍攝時間要一點時間（HEIC 較久），這段期間使用者可能已經換到別張、改了日期：那些都要尊重，不能蓋掉或跳走。
  const startActive=records[active];
  await Promise.all(batch.map(async r=>{r.shot=await readShotTime(r.file)}));
  const alive=batch.filter(r=>records.includes(r)),photos=alive.filter(r=>r.shot);
  if(busy||!photos.length){drawBatch();return}
  saveNaming();const activeInBatch=alive.includes(records[active])&&records[active]===startActive;
  reorderByShot(photos); // 只在照片原本的位置間重排，文件不動
  let message=`已依拍攝時間排序 ${photos.length} 張照片，序號會照這個順序。`;
  // 同一批照片都拍於同一天，就把活動日期填成那天。
  const exifPhotos=photos.filter(r=>r.shot.source==='exif'),days=new Set(exifPhotos.map(r=>dateString(new Date(r.shot.time))));
  if(exifPhotos.length===photos.length&&days.size===1){const day=[...days][0];let changed=0;for(const r of photos){if(r.data.namingMode!=='literature'&&!r.userEdited&&!r.confirmed){r.autoDate=true;if(r.data.date!==day){r.data.date=day;r.confirmed=false;changed++}}}if(changed)message+=`活動日期已依拍攝日填入 ${roc(day)}。`}
  const fallback=photos.length-exifPhotos.length;if(fallback)message+=`其中 ${fallback} 張讀不到拍攝時間，改用檔案時間（清單標 ⚠，請核對）。`;
  if(activeInBatch){active=Math.min(...alive.map(r=>records.indexOf(r)));prefill(records[active]);loadNaming(records[active].data);preview()}else if(records[active])loadNaming(records[active].data);
  drawBatch();keepActiveVisible();status(message);
}
// ===== 多份同類文件：一次命名全部、調整順序 =====
function moveRecord(i,delta){
  const j=i+delta;if(busy||j<0||j>=records.length)return;saveNaming();const current=records[active];
  [records[i],records[j]]=[records[j],records[i]];[files[i],files[j]]=[files[j],files[i]];
  active=records.indexOf(current);refreshConfirmedNames();drawBatch();scrollInside($('list'),$('list').children[j]);
}
function sortListByName(){
  if(busy||records.length<2)return;saveNaming();const current=records[active],before=[...records];
  records.sort((a,b)=>a.file.name.localeCompare(b.file.name,'zh-Hant',{numeric:true,sensitivity:'base'}));
  records.forEach((r,k)=>files[k]=r.file);active=records.indexOf(current);refreshConfirmedNames();
  drawBatch();keepActiveVisible();status(records.some((r,k)=>r!==before[k])?'已依原檔名排序，序號已跟著更新。':'清單已經是原檔名順序。');
};
$('batchApplyAll').onclick=()=>{
  if(busy||records.length<2)return;saveNaming();
  // 只用畫面上「目前這一份」的命名：看到什麼就套用什麼。沒填完就提示缺什麼，不改用其他份的資料。
  const source=readNaming(),error=recordError(source);
  if(error){drawBatch();status(`目前這份還沒填完：${error}。請先在「02」填好，再按「一次命名全部」。`);const first=source.namingMode==='literature'?['author','year','paperTitle']:['activity','purpose'];const target=first.find(id=>!clean($(id).value));if(target)$(target).focus({preventScroll:true});return}
  const photoCount=records.filter(r=>isImageFile(r.file)).length,mixed=photoCount>0&&photoCount<records.length,onlyPhotos=mixed&&$('batchPhotosOnly').checked;
  const targets=onlyPhotos?records.filter(r=>isImageFile(r.file)):records;
  // 會蓋掉其他已確認、而且名字不同的檔案時，先問一聲。
  const overwrite=targets.filter(r=>r!==records[active]&&r.confirmed&&recordBase(r.data)!==recordBase(source)).length;
  if(overwrite&&!confirm(`有 ${overwrite} 份已確認的檔案會改成「${recordBase(source)}」並需要重新確認。\n確定要套用嗎？`))return;
  for(const r of targets){if(JSON.stringify(r.data)!==JSON.stringify(source)){r.data={...source};r.confirmed=false}r.touched=true}
  loadNaming(records[active].data);batchPromptDone=true;batchApplied=true;refreshConfirmedNames();drawBatch();
  status(`已將「${recordBase(source)}」套用到 ${onlyPhotos?`${targets.length} 張照片（其餘 ${records.length-targets.length} 份文件請另外命名）`:`全部 ${targets.length} 份`}，並依清單順序自動編號。核對順序（可用 ↑ ↓ 調整）後，按清單上方「全部勾選」。`);
};
$('batchDismiss').onclick=()=>{batchPromptDone=true;drawBatch()};
$('sortMode').onchange=async()=>{const mode=$('sortMode').value;$('sortMode').value='';if(mode==='name')sortListByName();else if(mode==='time')await sortListByTime()};
async function sortListByTime(){
  if(busy||records.length<2)return;saveNaming();
  await Promise.all(records.filter(r=>r.shot===undefined).map(async r=>{r.shot=await readShotTime(r.file)}));
  if(busy)return; // 讀取期間若已開始匯出，就不再重排
  const before=records[active],{moved}=reorderByShot(records.filter(r=>r.shot));
  if(records[active]!==before){loadNaming(records[active].data);preview()}
  refreshConfirmedNames();drawBatch();keepActiveVisible();status(moved?'已依拍攝時間重新排序，序號已跟著更新。':'清單已經是拍攝時間順序。');
};
render=function(){drawBatch();preview()};
for(const id of namingFields)$(id).addEventListener('input',()=>update());
$('prevFile').onclick=()=>goFile(active-1);$('nextFile').onclick=()=>goFile(active+1);
function pendingIndex(){for(let step=1;step<=records.length;step++){const i=(active+step)%records.length;if(!records[i].confirmed||recordError(records[i].data))return i}return -1}
$('nextPending').onclick=()=>{const i=pendingIndex();if(i>=0)goFile(i)};
$('confirmNext').onclick=()=>{if(records.length&&exportSignature()===lastExportSig){$('clearAll').click();return}if(records.length&&records.every(r=>r.confirmed&&!recordError(r.data))){document.querySelector('.export').scrollIntoView({behavior:'smooth',block:'center'});return}confirmAndNext()};
// 兩個選資料夾按鈕共用 app.js 原本的選擇流程，選完後重畫畫面。
const pickFolderOriginal=$('chooseDir').onclick;
// 每選一次資料夾就換一個編號：即使新資料夾剛好同名（D:\照片 → E:\照片），也能再匯出一次。
async function pickFolder(){const before=directory;await pickFolderOriginal();if(directory!==before)folderSerial++;drawBatch()}
$('chooseDir').onclick=pickFolder;$('promptChooseDir').onclick=pickFolder;
// 預覽區勾選：勾起＝確認並跳下一份；取消勾選＝這份改回待確認。
$('previewConfirm').onchange=()=>{if($('previewConfirm').checked)confirmAndNext();else setConfirmed(active,false)};
// 匯出清單的全選：只會勾選資料已填妥的檔案。
$('reviewAll').onchange=()=>{if(busy)return;saveNaming();const value=$('reviewAll').checked;let n=0;records.forEach((r,i)=>{if(!recordError(r.data)&&r.confirmed!==value){markConfirmed(i,value);n++}});drawBatch();status(value?`已勾選 ${n} 份為已確認。`:`已取消 ${n} 份的確認。`)};
$('applyCommon').onclick=()=>{if(busy)return;saveNaming();const source=readNaming(),fields=source.namingMode==='literature'?['namingMode','author','year']:['namingMode','date','activity','separator','customSeparator'];if($('includePurpose').checked&&source.namingMode!=='literature')fields.push('purpose');let changed=0;for(const r of records){if(r===records[active])continue;let different=false;for(const key of fields){if(r.data[key]!==source[key]){r.data[key]=source[key];different=true}}if(different){r.confirmed=false;changed++}}drawBatch();status(`已將共同資料套用到 ${changed} 份檔案；請逐份確認。`)};
$('export').onclick=async()=>{
  if(busy)return;saveNaming();if(!records.length||records.some(r=>!r.confirmed||recordError(r.data))){drawBatch();status('請先確認每一份檔案的命名。');return}
  const snapshot=records.map((r,i)=>({record:r,file:r.file,name:recordName(i),path:folderPath(r),group:activityFolder(r)}));
  const root=directory;let done=0,skipped=0;busy=true;drawBatch();document.querySelector('.layout').inert=true;
  // 沒有指定資料夾、又有 2 份以上：打包成一個 ZIP，只下載一次，不必一份一份存。
  if(!root&&snapshot.length>1){
    try{
      const names=uniqueZipNames(snapshot.map(item=>[...item.path,item.name].join('/')));
      const entries=snapshot.map((item,k)=>({name:names[k],file:item.file}));
      const zip=await makeZip(entries,n=>status(`正在打包 ${n} / ${entries.length} 份…`));
      const folders=new Set(snapshot.map(item=>item.group)),zipName=(folders.size===1?[...folders][0]:`檔案命名_${roc(dateString(new Date()))}`)+'.zip';
      const a=document.createElement('a'),url=URL.createObjectURL(zip);a.href=url;a.download=zipName;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
      lastExportSig=exportSignature();status(`✓ 已把 ${entries.length} 份打包成「${zipName}」下載，請到瀏覽器的下載清單開啟並解壓縮。原始檔案完整保留。`);
    }catch(e){status(`打包失敗：${e.message}`)}finally{busy=false;document.querySelector('.layout').inert=false;drawBatch()}
    return;
  }
  try{
    for(const item of snapshot){
      // 已經用同一個名字存進同一個資料夾的檔案（例如上次中途失敗前存好的），不再存一次，避免多出 (2) 副本。
      const key=`${folderSerial}|${[...item.path,item.name].join('/')}`;
      if(root&&item.record.savedKey===key){skipped++;done++;continue}
      let dir=root;if(dir)for(const part of item.path)dir=await dir.getDirectoryHandle(part,{create:true});
      if(dir){const name=await unique(dir,item.name),handle=await dir.getFileHandle(name,{create:true}),stream=await handle.createWritable();try{await stream.write(item.file);await stream.close()}catch(e){await stream.abort().catch(()=>{});await dir.removeEntry(name).catch(()=>{});throw e}item.record.savedKey=key} // 存失敗時刪掉剛建立的空檔（名字由 unique() 產生，一定是新檔，不會刪到原有檔案）
      else{const a=document.createElement('a'),url=URL.createObjectURL(item.file);a.href=url;a.download=item.name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000)}
      done++;status(`正在處理 ${done} / ${snapshot.length} 份…`);
    }
    lastExportSig=exportSignature();
    status(root?`✓ 已匯出 ${done-skipped} 份至「${root.name}」${skipped?`（另有 ${skipped} 份先前已存好，未重複儲存）`:''}，原始檔案完整保留。要整理下一批，按「清空清單，整理下一批」。`:`✓ 已下載「${snapshot[0].name}」，請到瀏覽器的下載清單查看。`);
  }catch(e){status(`已完成 ${done} 份，處理中斷：${e.message}。請檢查資料夾權限或剩餘空間後再按一次匯出，已存好的檔案不會重複儲存。`)}
  finally{busy=false;document.querySelector('.layout').inert=false;drawBatch()}
};
// 匯出狀態的「指紋」：檔案、新檔名、資料夾任何一項改變，就視為還沒匯出。
function exportSignature(){return JSON.stringify([directory?folderSerial:'(download)',$('folderBy').value,records.map((r,i)=>[r.file.name,r.file.size,recordError(r.data)?'':recordName(i)])])}
// ===== 匯出時分類到子資料夾 =====
// 回傳資料夾路徑（陣列，可兩層）；空陣列＝不分類。欄位空白時放進「未分類」。
function activityFolder(r){const d=r.data;return d.namingMode==='literature'?clean(d.author):clean(roc(d.date)+recordSeparator(d)+d.activity)}
function folderPath(r){
  if(!r)return [];const d=r.data,by=$('folderBy').value,part=s=>clean(s)||'未分類';if(!by)return [];
  if(d.namingMode==='literature')return [part(d.author)];
  return by==='purpose'?[part(d.purpose)]:by==='date'?[part(roc(d.date))]:by==='activity-purpose'?[part(activityFolder(r)),part(d.purpose)]:[part(activityFolder(r))];
}
try{const saved=localStorage.getItem('folderBy');if(saved!==null&&[...$('folderBy').options].some(o=>o.value===saved))$('folderBy').value=saved}catch(e){}
$('folderBy').addEventListener('change',()=>{try{localStorage.setItem('folderBy',$('folderBy').value)}catch(e){}drawBatch()});
$('clearAll').onclick=()=>{
  if(busy)return;records.length=0;files.length=0;active=0;lastExportSig=null;lastFilled=null;batchPromptDone=false;batchApplied=false;prefillHinted=false;
  for(const id of ['purpose','activity','author','year','paperTitle'])$(id).value='';$('date').value=dateString(new Date()); // 下一批從乾淨的表單開始
  preview();drawBatch();window.scrollTo({top:0,behavior:'smooth'});status('已清空清單，可以加入下一批檔案。匯出資料夾保留不變。');
};
// 還有沒匯出的命名就要關閉或重新整理分頁時，先跳出確認。
window.addEventListener('beforeunload',e=>{if(records.length&&exportSignature()!==lastExportSig){e.preventDefault();e.returnValue=''}});
drawBatch();
