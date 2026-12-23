'use strict';
// 匯出：存到資料夾（Chrome／Edge 電腦版）或打包成 ZIP 下載。
const out={directory:null,serial:0,lastSignature:null,report:[],result:''}; // report：每份的新舊檔名；result：ZIP 或單一檔案的名稱
const canPickFolder=!!window.showDirectoryPicker;
// 匯出狀態的「指紋」：檔案、新檔名、資料夾任何一項改變，就視為還沒匯出。
function exportSignature(){const names=computeNames(app.records);return JSON.stringify([out.directory?out.serial:'zip',settings.folderBy,ready().map(r=>[r.file.name,r.file.size,r.file.lastModified,names.get(r)])])}
function isExported(){return ready().length>0&&exportSignature()===out.lastSignature}
function exportStatus(text){$('exportStatus').textContent=text}
// 瀏覽器的錯誤訊息是英文，換成看得懂的中文。
function errorText(e){
  if(/[\u4e00-\u9fff]/.test(e?.message||''))return e.message;
  const text={NotReadableError:'檔案讀不到，可能搬走、改名、改過內容，或正被其他程式使用',NotFoundError:'找不到檔案或資料夾，可能搬走或刪除了',NotAllowedError:'瀏覽器沒有存檔的權限，請重新選擇資料夾，並同意讓網頁存檔',QuotaExceededError:'磁碟空間不夠',NoModificationAllowedError:'檔案正被其他程式使用，請先關掉那個程式',InvalidStateError:'資料夾的狀態改變了，請重新選擇資料夾',TypeMismatchError:'已經有同名的檔案或資料夾',TypeError:'檔名太長，或有不能使用的字'};
  text.SecurityError=text.NotAllowedError;return text[e?.name]||`發生沒有預期的問題（代碼 ${e?.name||'不明'}）`;
}
// 匯出前先確認每份都還讀得到；讀不到的記下來，畫面會列出是哪幾份。
async function checkFiles(list){let i=0;await Promise.all(Array.from({length:8},async()=>{while(i<list.length){const r=list[i++];r.broken=!await canRead(r.file)}}));return list.filter(r=>r.broken)}

function drawExport(){
  const all=ready().length,left=todoCount(),names=app.names,exported=isExported();
  $('exportCount').textContent=left?`已完成的 ${all} 份`:`${all} 份`;
  $('partialHint').hidden=!left;$('partialHint').textContent=`還有 ${left} 份沒完成，這次不會匯出，會留在清單裡。同一場活動或案件建議一次匯出，編號才會連號。`;
  const lost=ready().filter(r=>r.broken);$('brokenBox').hidden=!lost.length;
  $('brokenTitle').textContent=`有 ${lost.length} 份讀不到`;$('dropBroken').textContent=`不要這 ${lost.length} 份，從清單移除`;
  $('brokenList').replaceChildren(...lost.map(r=>el('li','',r.file.name+(r.folder?`（原本在 ${r.folder}）`:''))));
  // 直接存進資料夾時，瀏覽器不能指定修改日期；ZIP 可以保留。
  $('dateNote').textContent=out.directory?`直接存進資料夾，檔案的修改日期會變成今天。${all>1?'想保留原本的日期，請改用 ZIP。':''}`:all>1?'ZIP 裡的檔案會保留原本的修改日期。':'';$('dateNote').hidden=!$('dateNote').textContent;
  $('useZip').hidden=!out.directory;$('useZip').textContent=all>1?'不存資料夾，改用 ZIP 下載':'不存資料夾，改用下載';
  $('nextSteps').hidden=!exported;$('nextCheck').textContent=out.directory?`打開「${out.directory.name}」，核對檔名和份數。`:out.report.length>1?`到「下載」資料夾，先解壓縮「${out.result}」，再核對檔名和份數。`:`到「下載」資料夾，打開「${out.result}」看看對不對。`;
  $('dirHint').hidden=!canPickFolder||!!out.directory;$('clearAll').textContent=left?`移出已匯出的 ${all} 份，繼續整理其他 ${left} 份`:'清空，整理下一批';
  $('folderBy').value=settings.folderBy;
  $('directory').textContent=out.directory?`📁 ${out.directory.name}`:canPickFolder?'尚未選擇。直接匯出會打包成一個 ZIP 下載。':'這個瀏覽器不能指定資料夾，會打包成一個 ZIP 下載。';
  $('chooseDir').hidden=!canPickFolder;$('chooseDir').textContent=out.directory?'換一個資料夾':'選擇資料夾';
  $('export').textContent=!all?'沒有可以匯出的檔案':exported?`✓ 已匯出 ${all} 份`:out.directory?`匯出 ${all} 份到「${out.directory.name}」`:all>1?`打包 ${all} 份成 ZIP 下載`:'下載這份檔案';
  $('export').disabled=app.busy||exported||!all;$('clearAll').hidden=!exported;
  for(const id of ['chooseDir','folderBy','backToName','clearAll','useZip','dropBroken','saveReport'])$(id).disabled=app.busy;
  const folders=new Map();for(const r of app.ordered){if(missing(r).length)continue;const path=folderPath(r).join(' ＼ ')||(out.directory?out.directory.name:'全部檔案');if(!folders.has(path))folders.set(path,[]);folders.get(path).push(names.get(r))}
  $('tree').replaceChildren(...[...folders].map(([path,list])=>{const d=document.createElement('details');d.open=folders.size<=3;const s=document.createElement('summary');s.textContent=`${path}（${list.length}）`;const ul=document.createElement('ul');ul.append(...list.map(n=>{const li=document.createElement('li');li.textContent=n;return li}));d.append(s,ul);return d}));
}
function download(blob,name){const a=document.createElement('a'),url=URL.createObjectURL(blob);a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000)}
async function freeName(dir,name){let n=1,candidate=name;const ext=extension(name),stem=ext?name.slice(0,-ext.length):name;while(true){try{await dir.getFileHandle(candidate)}catch(e){if(e.name==='NotFoundError')return candidate;if(e.name!=='TypeMismatchError')throw e}candidate=`${stem} (${++n})${ext}`}}

$('chooseDir').onclick=async()=>{try{out.directory=await window.showDirectoryPicker({mode:'readwrite',id:'filenest-export',startIn:'desktop'});out.serial++;exportStatus('');drawExport()}catch(e){exportStatus(e.name==='AbortError'?'沒有選資料夾。如果 Chrome 說無法開啟，請改選「桌面」裡面的資料夾，不要選「桌面」本身。':`無法使用這個資料夾：${errorText(e)}。`)}};
$('useZip').onclick=()=>{out.directory=null;exportStatus('');drawExport()};
$('dropBroken').onclick=()=>{exportStatus('');removeRecords(ready().filter(r=>r.broken))};
$('folderBy').onchange=()=>{settings.folderBy=$('folderBy').value;saveSettings();drawExport()};
$('backToName').onclick=()=>showPanel('name');
$('export').onclick=async()=>{
  const list=ready();if(app.busy||!list.length)return; // 沒完成的留在清單，不匯出
  const names=computeNames(app.records),items=list.map(r=>({record:r,file:r.file,name:names.get(r),path:folderPath(r),group:activityFolder(r)}));
  // 上次中途失敗前已用同名存好的檔案不再存一次，避免多出 (2) 副本。
  const keyOf=i=>`${out.serial}|${[...i.path,i.name].join('/')}`,saved=i=>!!out.directory&&i.record.savedKey===keyOf(i),unread=()=>checkFiles(items.filter(i=>!saved(i)).map(i=>i.record));
  const showLost=n=>{exportStatus(`有 ${n} 份讀不到，先停下來，這次沒有匯出。`);$('brokenBox').parentElement.scrollTop=0};
  let done=0,skipped=0,now=items[0];setBusy(true);
  try{
    const lost=await unread();if(lost.length){showLost(lost.length);return}
    if(!out.directory){
      if(items.length===1){out.result=items[0].name;download(items[0].file,items[0].name);exportStatus(`✓ 已下載「${items[0].name}」。`)}
      else{
        const paths=uniqueZipNames(items.map(i=>[...i.path,i.name].join('/'))),zip=await makeZip(items.map((i,k)=>({name:paths[k],file:i.file})),n=>{now=items[n]||now;exportStatus(`正在打包 ${n} / ${items.length} 份…`)});
        const groups=new Set(items.map(i=>i.group)),zipName=(groups.size===1?[...groups][0]:`檔案命名_${fileDate(dateString(new Date()))}`)+'.zip';
        items.forEach((i,k)=>{i.savedAs=paths[k].split('/').pop()});out.result=zipName;download(zip,zipName);exportStatus(`✓ 已打包成「${zipName}」下載。`);
      }
    }else{
      for(const item of items){
        now=item;if(saved(item)){item.savedAs=item.record.savedAs;skipped++;continue}
        let dir=out.directory;for(const part of item.path)dir=await dir.getDirectoryHandle(part,{create:true});
        const name=await freeName(dir,item.name),handle=await dir.getFileHandle(name,{create:true});
        try{const stream=await handle.createWritable();try{await stream.write(item.file);await stream.close()}catch(e){await stream.abort().catch(()=>{});throw e}}
        catch(e){await dir.removeEntry(name).catch(()=>{});throw e} // 只會刪掉剛建立的空檔，不會動到原有檔案
        item.record.savedKey=keyOf(item);item.record.savedAs=item.savedAs=name;done++;exportStatus(`正在儲存 ${done+skipped} / ${items.length} 份…`);
      }
      exportStatus(`✓ 已存 ${done} 份到「${out.directory.name}」${skipped?`（另有 ${skipped} 份先前已存好）`:''}。`);
    }
    out.report=items.map(i=>({from:i.file.name,fromDir:i.record.folder||'',to:i.savedAs||i.name,toDir:i.path.join(' ＼ ')}));out.lastSignature=exportSignature();
  }catch(e){
    const lost=await unread();if(lost.length&&!done&&!skipped)showLost(lost.length);
    else exportStatus(out.directory?`存到「${now.file.name}」時中斷，已存好 ${done+skipped} 份。原因：${errorText(e)}。處理好後再按一次匯出，已存好的不會重複。`:`沒有打包成功，停在「${now.file.name}」。原因：${errorText(e)}。`);
  }
  finally{setBusy(false)}
};
// 新舊檔名對照表：Excel 可以直接開。檔名開頭若是 = + - @，前面加「'」，免得被當成公式。
$('saveReport').onclick=()=>{
  const cell=v=>`"${(/^[=+\-@]/.test(v)?"'":'')+v.replace(/"/g,'""')}"`,rows=[['原檔名','原資料夾','新檔名','新資料夾'],...out.report.map(i=>[i.from,i.fromDir,i.to,i.toDir])];
  download(new Blob(['\ufeff'+rows.map(r=>r.map(cell).join(',')).join('\r\n')+'\r\n'],{type:'text/csv'}),`新舊檔名對照表_${fileDate(dateString(new Date()))}.csv`);
};
$('clearAll').onclick=()=>{
  if(app.busy)return;const left=todoCount(),gone=ready();if(!left){resetBatch();return}
  showPanel('name');removeRecords(gone);status(`已匯出的 ${gone.length} 份移出清單，還有 ${left} 份要整理。`,'復原',undo);
};
window.addEventListener('beforeunload',e=>{if(app.records.length&&(todoCount()||!isExported())){e.preventDefault();e.returnValue=''}});
