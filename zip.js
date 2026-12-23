'use strict';
// 在本機把多個檔案打包成一個 ZIP（不壓縮的「儲存」模式：照片、PDF 本身已壓縮，再壓也幾乎不會變小）。
// 檔名以 UTF-8 記錄，中文檔名在 Windows 10／11 與 macOS 解壓縮都正常。不需網路、不需外部套件。
// 檔案內容不會整份複製進記憶體：每次只讀 8 MB 算檢查碼，ZIP 本體直接引用原檔，幾百張照片也不會讓分頁當掉。
const zipCrcTable=(()=>{const t=new Uint32Array(256);for(let n=0;n<256;n++){let c=n;for(let k=0;k<8;k++)c=c&1?0xEDB88320^(c>>>1):c>>>1;t[n]=c>>>0}return t})();
function zipCrc32(bytes,crc=0){let c=(crc^0xFFFFFFFF)>>>0;for(let i=0;i<bytes.length;i++)c=zipCrcTable[(c^bytes[i])&255]^(c>>>8);return (c^0xFFFFFFFF)>>>0}
// 每份檔案記下自己原本的修改日期，解壓縮後不會全部變成今天。ZIP 只能記 1980～2107 年。
function zipTime(ms){const d=new Date(ms),y=d.getFullYear();return y>=1980&&y<=2107?{time:(d.getHours()<<11)|(d.getMinutes()<<5)|(d.getSeconds()>>1),date:((y-1980)<<9)|((d.getMonth()+1)<<5)|d.getDate()}:{time:0,date:33}}
async function zipFileCrc(file){const chunk=8*1024*1024;let crc=0;for(let pos=0;pos<file.size;pos+=chunk)crc=zipCrc32(new Uint8Array(await file.slice(pos,pos+chunk).arrayBuffer()),crc);return crc}
// entries：[{name:'資料夾/檔名.jpg', file:File}]；onProgress(已完成數)
async function makeZip(entries,onProgress){
  const encoder=new TextEncoder(),parts=[],central=[],limit=0xFFFFFFFF;
  if(entries.length>0xFFFF)throw new Error('檔案超過 65535 份，請分批匯出');
  let offset=0,centralSize=0,count=0;
  for(const entry of entries){
    const name=encoder.encode(entry.name),size=entry.file.size,{time,date}=zipTime(entry.file.lastModified);
    // 檔案、每份的標頭與最後的目錄全部加起來都不能超過 4 GB（ZIP 格式的上限）。
    if(offset+30+name.length+size+centralSize+46+name.length+22>limit)throw new Error('檔案總大小超過 4 GB，請分批匯出或改選資料夾');
    const crc=await zipFileCrc(entry.file);
    const local=new DataView(new ArrayBuffer(30));
    local.setUint32(0,0x04034b50,true);local.setUint16(4,20,true);local.setUint16(6,0x0800,true);local.setUint16(8,0,true);
    local.setUint16(10,time,true);local.setUint16(12,date,true);local.setUint32(14,crc,true);local.setUint32(18,size,true);local.setUint32(22,size,true);
    local.setUint16(26,name.length,true);local.setUint16(28,0,true);
    parts.push(local,name,entry.file);
    const head=new DataView(new ArrayBuffer(46));
    head.setUint32(0,0x02014b50,true);head.setUint16(4,20,true);head.setUint16(6,20,true);head.setUint16(8,0x0800,true);head.setUint16(10,0,true);
    head.setUint16(12,time,true);head.setUint16(14,date,true);head.setUint32(16,crc,true);head.setUint32(20,size,true);head.setUint32(24,size,true);
    head.setUint16(28,name.length,true);head.setUint32(42,offset,true);
    central.push(head,name);offset+=30+name.length+size;centralSize+=46+name.length;
    onProgress&&onProgress(++count);
  }
  const end=new DataView(new ArrayBuffer(22));
  end.setUint32(0,0x06054b50,true);end.setUint16(8,entries.length,true);end.setUint16(10,entries.length,true);end.setUint32(12,centralSize,true);end.setUint32(16,offset,true);
  return new Blob([...parts,...central,end],{type:'application/zip'});
}
// 同一個 ZIP 裡不能有兩個一樣的路徑（Windows 不分大小寫），重複的加上 (2)、(3)…，和存到資料夾時的規則一樣。
function uniqueZipNames(names){
  const used=new Set();
  return names.map(full=>{
    const slash=full.lastIndexOf('/'),dir=full.slice(0,slash+1),name=full.slice(slash+1),ext=extension(name),stem=ext?name.slice(0,-ext.length):name;
    let candidate=full,n=1;while(used.has(candidate.toLowerCase()))candidate=`${dir}${stem} (${++n})${ext}`;
    used.add(candidate.toLowerCase());return candidate;
  });
}
