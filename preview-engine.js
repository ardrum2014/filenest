'use strict';
// 檔案預覽：圖片、HEIC、PDF、文字。大型元件（PDF 約 5.5 MB、HEIC 約 1.3 MB）遇到該格式才載入。
const view={file:null,version:0,stage:null,scale:1,x:0,y:0,zoomable:false,drag:null,urls:[]};
const pdf={doc:null,page:1,render:null,load:null,draw:0,timer:null};
const scriptCache=new Map(),heicCache=new WeakMap();
function loadScript(src){
  if(!scriptCache.has(src))scriptCache.set(src,new Promise((ok,fail)=>{const s=document.createElement('script');s.src=src;s.onload=ok;s.onerror=()=>{scriptCache.delete(src);s.remove();fail(new Error('找不到 '+src+'，請確認 vendor 資料夾完整'))};document.head.append(s)}));
  return scriptCache.get(src);
}
async function loadPdfEngine(){for(const f of ['pdf-worker','pdf','pdf-assets'])await loadScript(`vendor/${f}.js`)}

function paintZoom(){
  if(view.stage)view.stage.style.transform=`translate(${view.x}px,${view.y}px) scale(${view.scale})`;
  $('zoomLevel').textContent=Math.round(view.scale*100)+'%';
  $('zoomIn').disabled=!view.zoomable||view.scale>=5;$('zoomOut').disabled=!view.zoomable||view.scale<=.25;$('zoomReset').disabled=!view.zoomable;
  if(pdf.doc){clearTimeout(pdf.timer);pdf.timer=setTimeout(drawPdf,160)}
}
function resetZoom(zoomable=view.zoomable){Object.assign(view,{scale:1,x:0,y:0,zoomable,drag:null});$('viewer').classList.remove('dragging');paintZoom()}
function zoomBy(factor,x=$('viewer').clientWidth/2,y=$('viewer').clientHeight/2){
  if(!view.zoomable)return;const next=Math.min(5,Math.max(.25,view.scale*factor)),ratio=next/view.scale;
  view.x=x-(x-view.x)*ratio;view.y=y-(y-view.y)*ratio;view.scale=next;paintZoom();
}
function pdfControls(){const on=!!pdf.doc;$('pdfPages').hidden=!on||pdf.doc.numPages<2;if(!on)return;$('pdfPageInfo').textContent=`${pdf.page} / ${pdf.doc.numPages}`;$('pdfPrev').disabled=pdf.page<=1;$('pdfNext').disabled=pdf.page>=pdf.doc.numPages}
async function drawPdf(){
  const doc=pdf.doc,stage=view.stage,draw=++pdf.draw;if(!doc||!stage)return;
  if(pdf.render){pdf.render.cancel();pdf.render=null}
  try{
    const page=await doc.getPage(pdf.page);if(draw!==pdf.draw)return;
    const raw=page.getViewport({scale:1}),fit=Math.max(.05,Math.min(($('viewer').clientWidth-24)/raw.width,($('viewer').clientHeight-24)/raw.height)),base=page.getViewport({scale:fit});
    const density=Math.min(4,Math.max(1,(window.devicePixelRatio||1)*view.scale),Math.sqrt(16000000/(base.width*base.height))),viewport=page.getViewport({scale:fit*density});
    const canvas=document.createElement('canvas');canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);canvas.style.width=base.width+'px';canvas.style.height=base.height+'px';canvas.setAttribute('aria-label',`PDF 第 ${pdf.page} 頁`);
    const task=page.render({canvasContext:canvas.getContext('2d'),viewport});pdf.render=task;await task.promise;
    if(draw===pdf.draw&&stage===view.stage)stage.replaceChildren(canvas);
    if(pdf.render===task)pdf.render=null;
  }catch(e){if(e.name!=='RenderingCancelledException'&&draw===pdf.draw)stage.replaceChildren(message('這一頁無法顯示：'+e.message))}
}
function turnPdf(delta){if(!pdf.doc)return false;const next=pdf.page+delta;if(next<1||next>pdf.doc.numPages)return false;pdf.page=next;view.scale=1;view.x=view.y=0;paintZoom();clearTimeout(pdf.timer);pdfControls();drawPdf();return true}

// 檔案加入清單後若被搬走、改名、刪除或改過內容，瀏覽器就讀不到了；讀第一個位元組便知道。
async function canRead(file){try{await file.slice(0,1).arrayBuffer();return true}catch(e){return false}}
async function failMessage(file,text){return await canRead(file)?message(text,file):message('這份檔案讀不到了，可能在加入之後搬走、改名、刪除或改過內容。請把它重新加入，填好的名稱和類別會保留。')}
function objectUrl(blob){const url=URL.createObjectURL(blob);view.urls.push(url);return url}
function message(text,file){
  const box=document.createElement('div');box.className='fallback';const p=document.createElement('p');p.textContent=text;box.append(p);
  if(file){const a=document.createElement('a');a.href=objectUrl(file);a.download=file.name;a.textContent='下載原始檔案來看';box.append(a)}
  return box;
}
function showImage(file,blob,version){
  const img=document.createElement('img');img.alt=file.name;img.draggable=false;
  img.onerror=async()=>{const box=await failMessage(file,'瀏覽器無法顯示這張圖片（格式不支援或檔案損壞），仍可照常命名與匯出。');if(version!==view.version)return;resetZoom(false);view.stage.replaceChildren(box)};
  img.src=objectUrl(blob);view.stage.replaceChildren(img);resetZoom(true);
}
async function showPreview(file){
  if(file===view.file)return;
  view.file=file;const version=++view.version,stale=()=>version!==view.version;
  ++pdf.draw;clearTimeout(pdf.timer);if(pdf.render){pdf.render.cancel();pdf.render=null}if(pdf.load){pdf.load.destroy().catch(()=>{});pdf.load=null}pdf.doc=null;pdfControls();
  view.urls.forEach(u=>URL.revokeObjectURL(u));view.urls=[];
  const stage=document.createElement('div');stage.className='stage';$('viewer').replaceChildren(stage);view.stage=stage;resetZoom(false);
  if(!file)return;
  const ext=extension(file.name).toLowerCase();
  if(ext==='.pdf'||file.type==='application/pdf'){
    stage.textContent='正在讀取 PDF…';
    try{
      await loadPdfEngine();if(stale())return;
      const data=new Uint8Array(await file.arrayBuffer());if(stale())return;
      const load=pdfjsLib.getDocument({data,isEvalSupported:false,useSystemFonts:true,useWasm:true,...(window.localPdfAssets||{})});pdf.load=load;
      const doc=await load.promise;if(stale()){load.destroy().catch(()=>{});return}
      pdf.doc=doc;pdf.page=1;resetZoom(true);clearTimeout(pdf.timer);pdfControls();await drawPdf();
    }catch(e){const box=await failMessage(file,e.name==='PasswordException'?'這份 PDF 有加密，請先用 PDF 軟體解鎖後再加入。':/[\u4e00-\u9fff]/.test(e.message)?'無法預覽 PDF：'+e.message:'這份 PDF 無法預覽，檔案可能不完整，仍可照常命名與匯出。');if(!stale())stage.replaceChildren(box)}
  }else if(/^\.hei[cf]$/.test(ext)||/^image\/hei[cf]/.test(file.type)){
    stage.textContent='正在轉換 HEIC 照片，約 1～3 秒…';
    try{
      let jpg=heicCache.get(file);
      if(!jpg){await loadScript('vendor/heic2any.min.js');if(stale())return;const out=await heic2any({blob:file,toType:'image/jpeg',quality:.85});jpg=Array.isArray(out)?out[0]:out;heicCache.set(file,jpg)}
      if(!stale())showImage(file,jpg,version);
    }catch(e){const box=await failMessage(file,'這張 HEIC 照片無法轉換預覽，仍可照常命名與匯出。');if(!stale())stage.replaceChildren(box)}
  }else if(isImageFile(file))showImage(file,file,version);
  else if(/^\.(txt|csv|md|log|json)$/.test(ext)){let node;try{node=document.createElement('pre');node.textContent=await file.slice(0,300000).text()}catch(e){node=await failMessage(file,'這份文字檔無法預覽，仍可照常命名與匯出。')}if(stale())return;stage.append(node);resetZoom(node.tagName==='PRE')}
  else stage.append(message('Word、Excel 等格式不能直接預覽，仍可照常命名與匯出。',file));
}

$('zoomIn').onclick=()=>zoomBy(1.2);$('zoomOut').onclick=()=>zoomBy(1/1.2);$('zoomReset').onclick=()=>resetZoom();
$('pdfPrev').onclick=()=>turnPdf(-1);$('pdfNext').onclick=()=>turnPdf(1);
$('viewer').addEventListener('wheel',e=>{if(!view.zoomable)return;e.preventDefault();const box=$('viewer').getBoundingClientRect(),delta=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?240:1);zoomBy(Math.exp(-Math.max(-200,Math.min(200,delta))*.002),e.clientX-box.left,e.clientY-box.top)},{passive:false});
$('viewer').addEventListener('pointerdown',e=>{if(!view.zoomable||e.button!==0)return;view.drag={x:e.clientX-view.x,y:e.clientY-view.y};$('viewer').setPointerCapture(e.pointerId);$('viewer').classList.add('dragging')});
$('viewer').addEventListener('pointermove',e=>{if(!view.drag)return;view.x=e.clientX-view.drag.x;view.y=e.clientY-view.drag.y;view.stage.style.transform=`translate(${view.x}px,${view.y}px) scale(${view.scale})`});
for(const type of ['pointerup','pointercancel','lostpointercapture'])$('viewer').addEventListener(type,()=>{view.drag=null;$('viewer').classList.remove('dragging')});
$('viewer').addEventListener('keydown',e=>{if(e.key==='+'||e.key==='=')zoomBy(1.2);else if(e.key==='-')zoomBy(1/1.2);else if(e.key==='0')resetZoom();else return;e.preventDefault()});
new ResizeObserver(()=>{if(pdf.doc){clearTimeout(pdf.timer);pdf.timer=setTimeout(drawPdf,160)}}).observe($('viewer'));
