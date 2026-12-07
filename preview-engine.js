'use strict';
let pdfDocument=null,pdfPage=1,pdfRenderTask=null,pdfTimer=null,pdfDrawVersion=0,pdfLoadTask=null;
// HEIC 解碼器（vendor/heic2any.min.js，約 1.3 MB）只在第一次遇到 HEIC 時才載入。
let heicUrl=null,heicLoader=null;const heicCache=new WeakMap();
function loadHeicDecoder(){if(window.heic2any)return Promise.resolve();if(!heicLoader)heicLoader=new Promise((resolve,reject)=>{const s=document.createElement('script');s.src='vendor/heic2any.min.js';s.onload=()=>window.heic2any?resolve():reject(new Error('HEIC 元件載入失敗'));s.onerror=()=>{heicLoader=null;reject(new Error('找不到 vendor/heic2any.min.js'))};document.head.append(s)});return heicLoader}
const originalPaintPreview=paintPreviewZoom;
paintPreviewZoom=function(){originalPaintPreview();if(pdfDocument){clearTimeout(pdfTimer);pdfTimer=setTimeout(()=>drawPdfPage(),160)}};
function pdfControls(){const visible=!!pdfDocument;$('pdfPages').hidden=!visible;$('pdfPageInfo').textContent=visible?`${pdfPage} / ${pdfDocument.numPages}`:'';$('pdfPrev').disabled=!visible||pdfPage<=1;$('pdfNext').disabled=!visible||pdfPage>=pdfDocument.numPages;}
async function drawPdfPage(){
  const doc=pdfDocument,stage=previewStage,draw=++pdfDrawVersion;if(!doc||!stage)return;
  if(pdfRenderTask){pdfRenderTask.cancel();pdfRenderTask=null}
  try{
    const page=await doc.getPage(pdfPage);if(draw!==pdfDrawVersion||doc!==pdfDocument||stage!==previewStage)return;
    const raw=page.getViewport({scale:1});const fit=Math.min(($('viewer').clientWidth-24)/raw.width,($('viewer').clientHeight-24)/raw.height);
    const base=page.getViewport({scale:fit});const density=Math.min(4,Math.max(1,(window.devicePixelRatio||1)*previewScale),Math.sqrt(16000000/(base.width*base.height)));
    const viewport=page.getViewport({scale:fit*density});const canvas=document.createElement('canvas');canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);canvas.style.width=base.width+'px';canvas.style.height=base.height+'px';canvas.setAttribute('aria-label',`PDF 第 ${pdfPage} 頁`);
    const task=page.render({canvasContext:canvas.getContext('2d'),viewport});pdfRenderTask=task;await task.promise;
    if(draw===pdfDrawVersion&&doc===pdfDocument&&stage===previewStage)stage.replaceChildren(canvas);
    if(pdfRenderTask===task)pdfRenderTask=null;
  }catch(e){if(e.name!=='RenderingCancelledException'&&draw===pdfDrawVersion)status('PDF 預覽失敗：'+e.message)}
}
preview=async function(){
  const version=++previewVersion;++pdfDrawVersion;clearTimeout(pdfTimer);
  if(pdfRenderTask){pdfRenderTask.cancel();pdfRenderTask=null}
  if(pdfLoadTask){pdfLoadTask.destroy().catch(()=>{});pdfLoadTask=null}
  pdfDocument=null;pdfControls();
  if(previewUrl)URL.revokeObjectURL(previewUrl);previewUrl=null;if(heicUrl)URL.revokeObjectURL(heicUrl);heicUrl=null;
  const viewport=$('viewer');viewport.replaceChildren();previewStage=null;resetPreviewZoom(false);
  const stage=document.createElement('div');stage.className='preview-stage';viewport.append(stage);previewStage=stage;
  const file=files[active];$('previewName').textContent=file?.name||'';
  if(!file){const empty=document.createElement('div');empty.className='empty';empty.textContent='加入檔案後，在這裡確認內容';stage.append(empty);return}
  const ext=extension(file.name).toLowerCase();
  if(ext==='.pdf'){
    stage.textContent='正在讀取 PDF…';
    try{
      if(!window.pdfjsLib)throw new Error('找不到本機 PDF 元件，請確認 vendor 資料夾完整');
      const data=new Uint8Array(await file.arrayBuffer());if(version!==previewVersion)return;
      const load=pdfjsLib.getDocument({data,isEvalSupported:false,useSystemFonts:true,useWasm:true,...(window.localPdfAssets||{})});pdfLoadTask=load;
      const doc=await load.promise;if(version!==previewVersion){await load.destroy();return}
      pdfDocument=doc;pdfPage=1;resetPreviewZoom(true);pdfControls();await drawPdfPage();
    }catch(e){if(version===previewVersion){stage.textContent=e.name==='PasswordException'?'這份 PDF 已加密，請先以 PDF 軟體解鎖後再加入。':'無法預覽 PDF：'+e.message;resetPreviewZoom(false)}}
    return;
  }
  previewUrl=URL.createObjectURL(file);
  if(['.heic','.heif'].includes(ext)||/^image\/hei[cf]/.test(file.type)){
    // iPhone 的 HEIC：用本機的 heic2any 轉成 JPG 再顯示（第一次要等幾秒，轉過的會記住）。
    stage.textContent='正在轉換 HEIC 照片，請稍候（約 1～3 秒）…';
    try{
      let jpg=heicCache.get(file);
      if(!jpg){await loadHeicDecoder();if(version!==previewVersion)return;const out=await heic2any({blob:file,toType:'image/jpeg',quality:.85});jpg=Array.isArray(out)?out[0]:out;heicCache.set(file,jpg)}
      if(version!==previewVersion)return;
      heicUrl=URL.createObjectURL(jpg);const img=document.createElement('img');img.alt=file.name;img.src=heicUrl;stage.replaceChildren(img);resetPreviewZoom(true);
    }catch(e){if(version!==previewVersion)return;resetPreviewZoom(false);stage.replaceChildren(previewFallback(file,'這張 HEIC 照片無法轉換預覽（可能是檔案損壞，或缺少 vendor/heic2any.min.js），但仍可照常命名與匯出。'))}
    return;
  }
  const imageExts=['.png','.jpg','.jpeg','.jfif','.gif','.webp','.bmp','.avif','.tif','.tiff'];
  if(imageExts.includes(ext)||/^image\//.test(file.type)){
    // 圖片載入失敗時（例如 iPhone 的 HEIC、或檔案損壞）顯示說明，不再只留一片空白。
    const img=document.createElement('img');img.alt=file.name;
    img.onerror=()=>{if(version!==previewVersion)return;resetPreviewZoom(false);stage.replaceChildren(previewFallback(file,['.heic','.heif'].includes(ext)?'這是 iPhone 的 HEIC 照片，Chrome／Edge 無法直接預覽，但仍可照常命名與匯出。若想看內容，可在 iPhone「設定 → 相機 → 格式」改為「最相容」拍 JPG，或先轉成 JPG 再加入。':'這張圖片無法預覽，可能是瀏覽器不支援的格式或檔案已損壞；仍可照常命名與匯出。'))};
    img.src=previewUrl;stage.append(img);resetPreviewZoom(true);
  }
  else if(['.txt','.csv','.md','.log','.json'].includes(ext)){const text=await file.slice(0,300000).text();if(version!==previewVersion)return;const pre=document.createElement('pre');pre.textContent=text;stage.append(pre);resetPreviewZoom(true)}
  else stage.append(previewFallback(file,'此格式請使用電腦上的對應軟體開啟。'));
};
function previewFallback(file,message){const box=document.createElement('div');box.className='fallback';const p=document.createElement('p');p.textContent=message;const a=document.createElement('a');a.href=previewUrl;a.download=file.name;a.textContent='下載原始檔案';box.append(p,a);return box}
function turnPdf(delta){if(!pdfDocument)return;const next=pdfPage+delta;if(next<1||next>pdfDocument.numPages)return;pdfPage=next;previewScale=1;previewX=previewY=0;originalPaintPreview();pdfControls();clearTimeout(pdfTimer);drawPdfPage()}
$('pdfPrev').onclick=()=>turnPdf(-1);$('pdfNext').onclick=()=>turnPdf(1);
new ResizeObserver(()=>{if(pdfDocument){clearTimeout(pdfTimer);pdfTimer=setTimeout(drawPdfPage,160)}}).observe($('viewer'));
