'use strict';
// 檔名規則：這個檔案只負責「資料 → 檔名」，不碰畫面。
const $=id=>document.getElementById(id);
const dateString=d=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
const validDate=value=>/^\d{4}-\d{2}-\d{2}$/.test(value||'')&&Number(value.slice(0,4))>1911;
// 年份打成民國（0115-12-15）時換成西元（2026-12-15）；不像民國年就回傳 null。
const fromRoc=value=>{const m=/^0(\d{3})(-\d{2}-\d{2})$/.exec(value||''),y=m?Number(m[1]):0;return y>=80&&y<=199?`${y+1911}${m[2]}`:null};
const roc=value=>{const [y,m,d]=value.split('-');return `${Number(y)-1911}.${m}.${d}`};
// 檔名、資料夾和清單標題用的日期：依設定寫成民國（115.12.15）或西元（2026.12.15）。
const fileDate=value=>settings.nameYear==='ad'?value.replace(/-/g,'.'):roc(value);
// 民國日期欄打的字換成 2026-12-15；115.12.15、115/12/15、1151215、115年12月15日都可以，打西元也看得懂。不是真的日期就回傳 null。
function readRoc(text){
  const t=(text||'').trim().replace(/[０-９]/g,c=>String.fromCharCode(c.charCodeAt(0)-65248)).replace(/^民國\s*/,''),m=/^(\d{2,4})\s*[.．\/／\-年]\s*(\d{1,2})\s*[.．\/／\-月]\s*(\d{1,2})\s*日?$/.exec(t)||/^(\d{2,4})(\d{2})(\d{2})$/.exec(t);if(!m)return null;
  const y=Number(m[1])+(m[1].length===4?0:1911),d=new Date(y,Number(m[2])-1,Number(m[3]),12),v=dateString(d);
  return validDate(v)&&d.getMonth()===Number(m[2])-1&&d.getDate()===Number(m[3])?v:null;
}
// 檔名不能用的符號改成長得很像的全形字（108/109 → 108／109），不會整個消失；
// 結尾的點與空白去掉；CON、NUL 這類 Windows 保留名稱後面加「_」。
const fullWidth={'<':'〈','>':'〉',':':'：','"':'＂','/':'／','\\':'＼','|':'｜','?':'？','*':'＊'};
const clean=s=>{const out=(s||'').trim().replace(/[<>:"/\\|?*]/g,c=>fullWidth[c]).replace(/[\u0000-\u001f]/g,'').replace(/[. ]+$/g,'');return /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(out)?out+'_':out};
const extension=name=>{const pos=name.lastIndexOf('.');return pos>0&&pos<name.length-1?name.slice(pos):''};

const defaultCategories=['簽到表','會議紀錄','會議附件','活動照片','通知單','實施計畫','成果報告','公文附件'];
const settings={separator:'-',customSeparator:'',categories:[...defaultCategories],folderBy:'',nameYear:'roc',dateInput:'ad'};
// 只記住設定（分隔方式、年份寫法、類別、資料夾分類）；活動名稱和檔名可能涉及個案，不會留在電腦裡。
// 舊版預設類別「會議記錄」已依法律統一用字改為「會議紀錄」，讀到舊設定時一併換掉。
function loadSettings(){try{const s=JSON.parse(localStorage.getItem('filenest.settings')||'{}');for(const k of ['separator','customSeparator','folderBy'])if(typeof s[k]==='string')settings[k]=s[k];for(const k of ['nameYear','dateInput'])if(['roc','ad'].includes(s[k]))settings[k]=s[k];if(Array.isArray(s.categories)){const list=[...new Set(s.categories.filter(c=>typeof c==='string').map(clean).filter(Boolean).map(c=>c==='會議記錄'?'會議紀錄':c))];if(list.length)settings.categories=list}}catch(e){}}
function saveSettings(){try{localStorage.setItem('filenest.settings',JSON.stringify(settings))}catch(e){}}
function separator(){return settings.separator==='custom'?settings.customSeparator.replace(/[<>:"/\\|?*\u0000-\u001f]/g,'')||'-':settings.separator}

// 一筆檔案：kind 'admin'（活動文件）或 'lit'（論文文獻）
const namingFields=['kind','date','activity','category','note','author','year','title'];
function newRecord(file,shot){return {file,shot,kind:'admin',date:'',activity:'',category:'',note:'',author:'',year:'',title:''}}
function hasActivity(r){return validDate(r.date)&&!!clean(r.activity)}
function missing(r){
  const out=[];
  if(r.kind==='lit'){if(!clean(r.author))out.push('作者');if(!/^\d{4}$/.test(r.year))out.push('年份');if(!clean(r.title))out.push('文獻名稱')}
  else{if(!hasActivity(r))out.push('活動或案件名稱');if(!clean(r.category))out.push('類別')}
  return out;
}
function baseName(r){
  if(r.kind==='lit')return `${clean(r.author)||'〔作者〕'}（${/^\d{4}$/.test(r.year)?r.year:'〔年份〕'}）${clean(r.title)||'〔文獻名稱〕'}`;
  return [validDate(r.date)?fileDate(r.date):'〔日期〕',clean(r.category)||'〔類別〕',clean(r.activity)||'〔名稱〕',clean(r.note)].filter(Boolean).join(separator());
}
// 名稱主體相同就一起編號（不分副檔名），號碼照清單順序；超過 99 份自動三位數。
// 編號後若剛好和別的檔名撞名，再加 (2)，確保整批沒有重複。
function computeNames(records){
  const groups=new Map(),names=new Map(),used=new Set();
  for(const r of records){if(missing(r).length){names.set(r,baseName(r)+extension(r.file.name));continue}const key=baseName(r).toLowerCase();if(!groups.has(key))groups.set(key,[]);groups.get(key).push(r)}
  for(const list of groups.values()){
    const width=Math.max(2,String(list.length).length);
    list.forEach((r,i)=>{const stem=baseName(r)+(list.length>1?(r.kind==='lit'?'-':separator())+String(i+1).padStart(width,'0'):''),ext=extension(r.file.name);let name=stem+ext,n=1;while(used.has(name.toLowerCase()))name=`${stem} (${++n})${ext}`;used.add(name.toLowerCase());names.set(r,name)});
  }
  return names;
}
function activityFolder(r){return r.kind==='lit'?clean(r.author):clean([fileDate(r.date),clean(r.activity)].join(separator()))}
// 匯出時的子資料夾路徑（最多兩層）；空陣列＝不分類。
function folderPath(r,by=settings.folderBy){
  if(!by)return [];if(r.kind==='lit')return [clean(r.author)];
  return by==='purpose'?[clean(r.category)]:by==='date'?[fileDate(r.date)]:by==='activity-purpose'?[activityFolder(r),clean(r.category)]:[activityFolder(r)];
}
