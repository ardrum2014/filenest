'use strict';
// 匯出：存到資料夾（Chrome／Edge 電腦版）或打包成 ZIP 下載。
const out={directory:null,serial:0,lastSignature:null};
const canPickFolder=!!window.showDirectoryPicker;
// 匯出狀態的「指紋」：檔案、新檔名、資料夾任何一項改變，就視為還沒匯出。
function exportSignature(){const names=computeNames(app.records);return JSON.stringify([out.directory?out.serial:'zip',settings.folderBy,ready().map(r=>[r.file.name,r.file.size,names.get(r)])])}
function isExported(){return ready().length>0&&exportSignature()===out.lastSignature}
function exportStatus(text){$('exportStatus').textContent=text}

function drawExport(){
  const all=ready().length,left=todoCount(),names=app.names,exported=isExported();
  $('exportCount').textContent=left?`已完成的 ${all} 份`:`${all} 份`;
  $('partialHint').hidden=!left;$('partialHint').textContent=`還有 ${left} 份沒完成，這次不會匯出，會留在清單裡。同一場活動建議一次匯出，編號才會連號。`;
  $('dirHint').hidden=!canPickFolder||!!out.directory;$('clearAll').textContent=left?`移出已匯出的 ${all} 份，繼續整理其他 ${left} 份`:'清空，整理下一批';
  $('folderBy').value=settings.folderBy;
  $('directory').textContent=out.directory?`📁 ${out.directory.name}`:canPickFolder?'尚未選擇。直接匯出會打包成一個 ZIP 下載。':'這個瀏覽器不能指定資料夾，會打包成一個 ZIP 下載。';
  $('chooseDir').hidden=!canPickFolder;$('chooseDir').textContent=out.directory?'換一個資料夾':'選擇資料夾';
  $('export').textContent=!all?'沒有可以匯出的檔案':exported?`✓ 已匯出 ${all} 份`:out.directory?`匯出 ${all} 份到「${out.directory.name}」`:all>1?`打包 ${all} 份成 ZIP 下載`:'下載這份檔案';
  $('export').disabled=app.busy||exported||!all;$('clearAll').hidden=!exported;
  for(const id of ['chooseDir','folderBy','backToName','clearAll'])$(id).disabled=app.busy;
  const folders=new Map();for(const r of app.ordered){if(missing(r).length)continue;const path=folderPath(r).join(' ＼ ')||(out.directory?out.directory.name:'全部檔案');if(!folders.has(path))folders.set(path,[]);folders.get(path).push(names.get(r))}
  $('tree').replaceChildren(...[...folders].map(([path,list])=>{const d=document.createElement('details');d.open=folders.size<=3;const s=document.createElement('summary');s.textContent=`${path}（${list.length}）`;const ul=document.createElement('ul');ul.append(...list.map(n=>{const li=document.createElement('li');li.textContent=n;return li}));d.append(s,ul);return d}));
}
function download(blob,name){const a=document.createElement('a'),url=URL.createObjectURL(blob);a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000)}
async function freeName(dir,name){let n=1,candidate=name;const ext=extension(name),stem=ext?name.slice(0,-ext.length):name;while(true){try{await dir.getFileHandle(candidate)}catch(e){if(e.name==='NotFoundError')return candidate;if(e.name!=='TypeMismatchError')throw e}candidate=`${stem} (${++n})${ext}`}}

$('chooseDir').onclick=async()=>{try{out.directory=await window.showDirectoryPicker({mode:'readwrite',id:'filenest-export',startIn:'desktop'});out.serial++;exportStatus('');drawExport()}catch(e){exportStatus(e.name==='AbortError'?'沒有選資料夾。如果 Chrome 說無法開啟，請改選「桌面」裡面的資料夾，不要選「桌面」本身。':'無法使用這個資料夾：'+e.message)}};
$('folderBy').onchange=()=>{settings.folderBy=$('folderBy').value;saveSettings();drawExport()};
$('backToName').onclick=()=>showPanel('name');
$('export').onclick=async()=>{
  const list=ready();if(app.busy||!list.length)return; // 沒完成的留在清單，不匯出
  const names=computeNames(app.records),items=list.map(r=>({record:r,file:r.file,name:names.get(r),path:folderPath(r),group:activityFolder(r)}));
  let done=0,skipped=0;setBusy(true);
  try{
    if(!out.directory){
      if(items.length===1){download(items[0].file,items[0].name);exportStatus(`✓ 已下載「${items[0].name}」。`)}
      else{
        const paths=uniqueZipNames(items.map(i=>[...i.path,i.name].join('/'))),zip=await makeZip(items.map((i,k)=>({name:paths[k],file:i.file})),n=>exportStatus(`正在打包 ${n} / ${items.length} 份…`));
        const groups=new Set(items.map(i=>i.group)),zipName=(groups.size===1?[...groups][0]:`檔案命名_${roc(dateString(new Date()))}`)+'.zip';
        download(zip,zipName);exportStatus(`✓ 已打包成「${zipName}」下載，解壓縮後就能使用。`);
      }
    }else{
      for(const item of items){
        // 上次中途失敗前已用同名存好的檔案不再存一次，避免多出 (2) 副本。
        const key=`${out.serial}|${[...item.path,item.name].join('/')}`;
        if(item.record.savedKey===key){skipped++;continue}
        let dir=out.directory;for(const part of item.path)dir=await dir.getDirectoryHandle(part,{create:true});
        const name=await freeName(dir,item.name),handle=await dir.getFileHandle(name,{create:true});
        try{const stream=await handle.createWritable();try{await stream.write(item.file);await stream.close()}catch(e){await stream.abort().catch(()=>{});throw e}}
        catch(e){await dir.removeEntry(name).catch(()=>{});throw e} // 只會刪掉剛建立的空檔，不會動到原有檔案
        item.record.savedKey=key;done++;exportStatus(`正在儲存 ${done+skipped} / ${items.length} 份…`);
      }
      exportStatus(`✓ 已存 ${done} 份到「${out.directory.name}」${skipped?`（另有 ${skipped} 份先前已存好）`:''}。原始檔案沒有更動。`);
    }
    out.lastSignature=exportSignature();
  }catch(e){exportStatus(out.directory?`已存 ${done+skipped} 份後中斷：${e.message}。處理好後再按一次匯出，已存好的不會重複。`:`打包失敗：${e.message}`)}
  finally{setBusy(false)}
};
$('clearAll').onclick=()=>{
  if(app.busy)return;const left=todoCount(),gone=ready();if(!left){resetBatch();return}
  showPanel('name');removeRecords(gone);status(`已匯出的 ${gone.length} 份移出清單，還有 ${left} 份要整理。`,'復原',undo);
};
window.addEventListener('beforeunload',e=>{if(app.records.length&&(todoCount()||!isExported())){e.preventDefault();e.returnValue=''}});
