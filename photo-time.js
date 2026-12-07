'use strict';
// 照片拍攝時間：在本機讀取 JPG 內的 EXIF「拍攝日期」，不需網路、不需外部套件。
// 讀不到時（PNG、截圖、經通訊軟體傳送而被清除資料的照片）改用檔案修改時間。
const imagePattern=/\.(jpe?g|png|gif|webp|bmp|avif|heic|heif|tiff?)$/i;
function isImageFile(file){return /^image\//.test(file.type)||imagePattern.test(file.name)}
function exifTime(buffer){
  const v=new DataView(buffer);if(v.byteLength<4||v.getUint16(0)!==0xFFD8)return null;
  let p=2;
  while(p+4<=v.byteLength){
    const marker=v.getUint16(p);if((marker&0xFF00)!==0xFF00)return null;
    if(marker===0xFFDA||marker===0xFFD9)return null; // 影像資料開始，後面不會再有 EXIF
    const length=v.getUint16(p+2);
    if(marker===0xFFE1&&p+10<=v.byteLength&&v.getUint32(p+4)===0x45786966)return tiffTime(v,p+10); // "Exif"
    p+=2+length;
  }
  return null;
}
function tiffTime(v,t){
  const le=v.getUint16(t)===0x4949,u16=o=>v.getUint16(t+o,le),u32=o=>v.getUint32(t+o,le);
  const readIfd=offset=>{const tags={},count=u16(offset);for(let i=0;i<count;i++){const e=offset+2+i*12;tags[u16(e)]={type:u16(e+2),count:u32(e+4),value:e+8}}return tags};
  const text=tag=>{if(!tag||tag.type!==2)return null;const offset=tag.count>4?u32(tag.value):tag.value;let s='';for(let i=0;i<tag.count-1;i++)s+=String.fromCharCode(v.getUint8(t+offset+i));return s};
  const ifd0=readIfd(u32(4));let s=null;
  if(ifd0[0x8769]){const exif=readIfd(u32(ifd0[0x8769].value));s=text(exif[0x9003])||text(exif[0x9004])} // 拍攝日期／數位化日期
  s=s||text(ifd0[0x0132]); // 退而求其次：檔案日期
  const m=s&&s.match(/^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})/);
  if(!m||m[1]==='0000')return null;
  return new Date(+m[1],m[2]-1,+m[3],+m[4],+m[5],+m[6]).getTime();
}
// iPhone 的 HEIC／HEIF：檔案由一個個「盒子」組成，EXIF 是 meta 盒子裡標記為 Exif 的項目，
// 先在 iinf 找到它的編號，再從 iloc 查出它在檔案中的位置，最後讀出拍攝時間。
async function heicExifTime(file){
  const head=new DataView(await file.slice(0,Math.min(file.size,1048576)).arrayBuffer());
  const fourcc=p=>String.fromCharCode(head.getUint8(p),head.getUint8(p+1),head.getUint8(p+2),head.getUint8(p+3));
  const boxes=(start,end)=>{const out=[];let p=start;while(p+8<=end){let size=head.getUint32(p),header=8;if(size===1){size=Number(head.getBigUint64(p+8));header=16}else if(size===0)size=end-p;if(size<header)break;out.push({type:fourcc(p+4),body:p+header,end:Math.min(p+size,end)});p+=size}return out};
  const meta=boxes(0,head.byteLength).find(b=>b.type==='meta');if(!meta)return null;
  const inner=boxes(meta.body+4,meta.end),iinf=inner.find(b=>b.type==='iinf'),iloc=inner.find(b=>b.type==='iloc');if(!iinf||!iloc)return null;
  let p=iinf.body;p+=4+(head.getUint8(iinf.body)===0?2:4);
  let exifId=null;
  for(const infe of boxes(p,iinf.end)){if(infe.type!=='infe')continue;const ver=head.getUint8(infe.body);if(ver<2)continue;const id=ver===2?head.getUint16(infe.body+4):head.getUint32(infe.body+4),q=infe.body+4+(ver===2?2:4)+2;if(fourcc(q)==='Exif'){exifId=id;break}}
  if(exifId===null)return null;
  p=iloc.body;const ver=head.getUint8(p);p+=4;
  const sizes=head.getUint8(p),more=head.getUint8(p+1);p+=2;
  const offsetSize=sizes>>4,lengthSize=sizes&15,baseSize=more>>4,indexSize=ver===1||ver===2?more&15:0;
  const num=n=>{let x=0;for(let k=0;k<n;k++)x=x*256+head.getUint8(p+k);p+=n;return x};
  const count=ver<2?num(2):num(4);
  for(let i=0;i<count;i++){
    const id=ver<2?num(2):num(4);let method=0;if(ver===1||ver===2)method=num(2)&15;num(2);
    const base=num(baseSize),extents=num(2);let first=null;
    for(let e=0;e<extents;e++){if(indexSize)num(indexSize);const offset=num(offsetSize),length=num(lengthSize);if(!first)first={offset,length}}
    if(id===exifId){if(method!==0||!first)return null;const start=base+first.offset,v=new DataView(await file.slice(start,start+first.length).arrayBuffer());return tiffTime(v,4+v.getUint32(0))}
  }
  return null;
}
// 回傳 {time, source:'exif'|'file'}；非圖片回傳 null。
async function readShotTime(file){
  if(!isImageFile(file))return null;
  let time=null;
  if(/\.jpe?g$/i.test(file.name)||file.type==='image/jpeg'){try{time=exifTime(await file.slice(0,262144).arrayBuffer())}catch(e){time=null}}
  else if(/\.hei[cf]$/i.test(file.name)||/^image\/hei[cf]/.test(file.type)){try{time=await heicExifTime(file)}catch(e){time=null}}
  return time?{time,source:'exif'}:{time:file.lastModified,source:'file'};
}
function shotLabel(shot){return new Date(shot.time).toLocaleString('zh-TW',{hour12:false,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit'})}
