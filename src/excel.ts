// Ekspor/impor karyawan format Excel 54 kolom (urutan sama dengan file
// ekspor HRIS yang dicek 2026-12-23) + hasil ekspor masuk Inbox.
// Tanpa library tambahan: XLSX ditulis/dibaca manual (zip store + XML).
// Kolom sensitif (NPWP/NIK KTP/bank/BPJS/pajak) hanya untuk Super Admin;
// Admin mengekspor/mengimpor tanpa kolom itu (sesuai 3 akses Lockin).

export const EMPLOYEE_HEADERS = [
  'Employee ID','Full Name','Barcode','Organization','Job Position','Job Level',
  'Join Date','Resign Date','Status Employee','End Date','Sign Date','Email',
  'Birth Date','Age','Birth Place','Citizen ID Address','Residential Address',
  'NPWP','PTKP Status','Employee Tax Status','Tax Config','Bank Name',
  'Bank Account','Bank Account Holder','BPJS Ketenagakerjaan','BPJS Kesehatan',
  'NIK (NPWP 16 Digit)','Mobile Phone','Phone','Branch Name','Parent Branch Name',
  'Religion','Gender','Marital Status','Blood Type','Nationality Code','Currency',
  'Length Of Service','Payment Schedule','Approval Line','Manager','Grade','Class',
  'Profile Picture','Cost Center','Cost Center Category','SBU',
  'NPWP 16 digit (new)','Passport','Passport Expiration Date',
  'Jenis Dok. Referensi Bukti Potong','Nomor Dok. Referensi Bukti Potong',
  'Tanggal Dok. Referensi Bukti Potong','TIN (Taxpayer Identification Number)',
];

export const SENSITIVE_HEADERS = new Set([
  'NPWP','PTKP Status','Employee Tax Status','Tax Config','Bank Name',
  'Bank Account','Bank Account Holder','BPJS Ketenagakerjaan','BPJS Kesehatan',
  'NIK (NPWP 16 Digit)','NPWP 16 digit (new)','Passport','Passport Expiration Date',
  'Jenis Dok. Referensi Bukti Potong','Nomor Dok. Referensi Bukti Potong',
  'Tanggal Dok. Referensi Bukti Potong','TIN (Taxpayer Identification Number)',
]);

const STATUS_KE_ID: Record<string,string> = {
  Probation:'Percobaan', TRAINING:'Pelatihan', Training:'Pelatihan',
  Contract:'Kontrak', Permanent:'Tetap',
  Percobaan:'Percobaan', Pelatihan:'Pelatihan', Kontrak:'Kontrak', Tetap:'Tetap', Resign:'Resign',
};
const STATUS_KE_EN: Record<string,string> = {
  Percobaan:'Probation', Pelatihan:'TRAINING', Kontrak:'Contract', Tetap:'Permanent',
};
export const statusKeId = (s:string)=>STATUS_KE_ID[String(s||'').trim()]||String(s||'').trim();
export const statusKeEn = (s:string,raw?:string)=>raw||STATUS_KE_EN[s]||s;

// Job Level file (14 varian) -> level Lockin untuk jalur approval.
// Nilai asli disimpan di levelRaw agar ekspor kembali sama.
export function levelKeLockin(raw:string):string{
  const s=String(raw||'').trim().toLowerCase();
  if(!s) return 'Operator';
  if(s==='operator') return 'Operator';
  if(s==='staff'||s==='staf'||s.startsWith('adm')) return 'Staf';
  if(s.includes('manager')||s.includes('chief')||s.includes('director')) return 'Manajer';
  if(s.includes('leader')||s.includes('supervisor')||s.startsWith('spv')) return 'Pemimpin';
  return 'Staf';
}
export const genderKeId=(g:string)=>/female|perempuan/i.test(g||'')?'Perempuan':/male|laki/i.test(g||'')?'Laki-laki':String(g||'').trim();
export const genderKeEn=(g:string)=>g==='Perempuan'?'Female':g==='Laki-laki'?'Male':g||'';
export const maritalKeId=(m:string)=>({Married:'Menikah',Single:'Belum menikah',Widow:'Cerai',Widower:'Cerai'} as any)[String(m||'').trim()]||String(m||'').trim();
export const maritalKeEn=(m:string)=>({Menikah:'Married','Belum menikah':'Single',Cerai:'Widow'} as any)[m]||m||'';
export const religionKeId=(r:string)=>({Christian:'Kristen',Catholic:'Katolik',Buddha:'Buddha',Hindu:'Hindu',Islam:'Islam'} as any)[String(r||'').trim()]||String(r||'').trim();
export const religionKeEn=(r:string)=>({Kristen:'Christian',Katolik:'Catholic'} as any)[r]||r||'';

// ---------- tanggal ----------
export function tanggalValid(v:string):boolean{
  if(!/^\d{4}-\d{2}-\d{2}$/.test(v||'')) return false;
  const d=new Date(v+'T00:00:00Z');
  return !isNaN(d.getTime())&&d.toISOString().slice(0,10)===v;
}
export function normalTanggal(v:string):string{
  const s=String(v||'').trim();
  if(!s) return '';
  if(tanggalValid(s.slice(0,10))) return s.slice(0,10);
  const m=s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if(m){const iso=`${m[3]}-${m[2].padStart(2,'0')}-${m[1].padStart(2,'0')}`;return tanggalValid(iso)?iso:'';}
  if(/^\d+(\.\d+)?$/.test(s)){ // serial Excel
    const d=new Date(Date.UTC(1899,11,30)+Math.floor(Number(s))*86400000);
    const iso=d.toISOString().slice(0,10);return tanggalValid(iso)?iso:'';
  }
  return '';
}
function selisihTahunBulanHari(dari:string,sampai:string):string{
  if(!tanggalValid(dari)||!tanggalValid(sampai)) return '';
  let a=new Date(dari+'T00:00:00Z'), b=new Date(sampai+'T00:00:00Z');
  if(b<a) return '';
  let y=b.getUTCFullYear()-a.getUTCFullYear(), mo=b.getUTCMonth()-a.getUTCMonth(), d=b.getUTCDate()-a.getUTCDate();
  if(d<0){mo--;d+=new Date(Date.UTC(b.getUTCFullYear(),b.getUTCMonth(),0)).getUTCDate();}
  if(mo<0){y--;mo+=12;}
  return `${y} Year ${mo} Month ${d} Day`;
}

// ---------- baris ekspor dari data karyawan Lockin ----------
export function empKeBaris(e:any,opts:{superAdmin:boolean;company:string;hariIni:string}):string[]{
  const sens=(v:any)=>opts.superAdmin?String(v??''):'';
  const resign=e.resignDate||(e.status==='Resign'?e.join:'');
  const nilai:Record<string,string>={
    'Employee ID':e.nik||'','Full Name':e.name||'','Barcode':e.barcode||'',
    'Organization':e.dept||'','Job Position':e.position||e.level||'',
    'Job Level':e.levelRaw||e.level||'','Join Date':e.join||'','Resign Date':resign||'',
    'Status Employee':statusKeEn(e.status,e.statusRaw),'End Date':e.endDate||'',
    'Sign Date':e.signDate||'','Email':e.email||'','Birth Date':e.birthDate||'',
    'Age':selisihTahunBulanHari(e.birthDate||'',opts.hariIni),'Birth Place':e.birthPlace||'',
    'Citizen ID Address':e.addressKtp||e.address||'','Residential Address':e.addressDomisili||e.address||'',
    'NPWP':sens(e.npwp),'PTKP Status':sens(e.ptkp),'Employee Tax Status':sens(e.taxStatus),
    'Tax Config':sens(e.taxConfig),'Bank Name':sens(e.bankName),'Bank Account':sens(e.bankAccount),
    'Bank Account Holder':sens(e.bankHolder),'BPJS Ketenagakerjaan':sens(e.bpjsTk),
    'BPJS Kesehatan':sens(e.bpjsKes),'NIK (NPWP 16 Digit)':sens(e.nikKtp),
    'Mobile Phone':e.phone||'','Phone':e.phoneAlt||'','Branch Name':e.branch||opts.company||'',
    'Parent Branch Name':'','Religion':religionKeEn(e.religion||''),'Gender':genderKeEn(e.gender||''),
    'Marital Status':maritalKeEn(e.marital||''),'Blood Type':e.blood||'',
    'Nationality Code':'','Currency':'',
    'Length Of Service':selisihTahunBulanHari(e.join||'',resign||opts.hariIni),
    'Payment Schedule':'','Approval Line':e.approvalLine||'','Manager':e.manager||'',
    'Grade':e.grade||'','Class':e.kelas||'','Profile Picture':e.photo?'true':'false',
    'Cost Center':'','Cost Center Category':'','SBU':'',
    'NPWP 16 digit (new)':sens(e.nikKtp),'Passport':sens(e.passport),
    'Passport Expiration Date':sens(e.passportExp),
    'Jenis Dok. Referensi Bukti Potong':'','Nomor Dok. Referensi Bukti Potong':'',
    'Tanggal Dok. Referensi Bukti Potong':'','TIN (Taxpayer Identification Number)':'',
  };
  return EMPLOYEE_HEADERS.map(h=>nilai[h]??'');
}

// ---------- analisis kualitas file impor (tanpa menampilkan isi pribadi) ----------
export type AnalisisImpor={
  total:number;aktif:number;resign:number;kolomDikenal:number;kolomTotal:number;
  kolomTakDikenal:string[];kolomKosong:string[];duplikatId:number;duplikatEmail:number;
  duplikatNikKtp:number;intiKurang:number;tanggalRusak:number;status:Record<string,number>;
  organisasi:number;
};
export function analisisImpor(headers:string[],rows:Record<string,string>[]):AnalisisImpor{
  const dikenal=new Set(EMPLOYEE_HEADERS.map(h=>h.toLowerCase()));
  const dup=(k:string)=>{const c=new Map<string,number>();
    rows.forEach(r=>{const v=String(r[k]||'').trim().toLowerCase();if(v)c.set(v,(c.get(v)||0)+1)});
    return [...c.values()].filter(n=>n>1).length;};
  const status:Record<string,number>={};
  rows.forEach(r=>{const s=statusKeId(r['Status Employee']||'')||'(kosong)';status[s]=(status[s]||0)+1});
  const inti=['Employee ID','Full Name','Organization','Job Position','Join Date','Email'];
  let tanggalRusak=0;
  rows.forEach(r=>{['Join Date','Resign Date','End Date','Birth Date'].forEach(k=>{
    const v=String(r[k]||'').trim();if(v&&!normalTanggal(v))tanggalRusak++;});});
  return {
    total:rows.length,
    resign:rows.filter(r=>String(r['Resign Date']||'').trim()).length,
    aktif:rows.filter(r=>!String(r['Resign Date']||'').trim()).length,
    kolomDikenal:headers.filter(h=>dikenal.has(h.trim().toLowerCase())).length,
    kolomTotal:headers.length,
    kolomTakDikenal:headers.filter(h=>h.trim()&&!dikenal.has(h.trim().toLowerCase())),
    kolomKosong:headers.filter(h=>h.trim()&&rows.every(r=>!String(r[h]||'').trim())),
    duplikatId:dup('Employee ID'),duplikatEmail:dup('Email'),duplikatNikKtp:dup('NIK (NPWP 16 Digit)'),
    intiKurang:rows.filter(r=>inti.some(k=>!String(r[k]||'').trim())).length,
    tanggalRusak,status,
    organisasi:new Set(rows.map(r=>String(r['Organization']||'').trim()).filter(Boolean)).size,
  };
}

// Baris file -> data karyawan Lockin (sebagian; id/shift/saldo diisi pemanggil).
export function barisKeEmp(r:Record<string,string>,superAdmin:boolean):any{
  const g=(k:string)=>String(r[k]||'').trim();
  const sens=(k:string)=>superAdmin?g(k):'';
  const resignDate=normalTanggal(g('Resign Date'));
  const statusRaw=g('Status Employee');
  return {
    nik:g('Employee ID'),name:g('Full Name'),dept:g('Organization'),
    position:g('Job Position'),levelRaw:g('Job Level'),level:levelKeLockin(g('Job Level')),
    join:normalTanggal(g('Join Date')),resignDate,endDate:normalTanggal(g('End Date')),
    signDate:normalTanggal(g('Sign Date')),
    status:resignDate?'Resign':(statusKeId(statusRaw)||'Percobaan'),statusRaw,
    email:g('Email'),phone:g('Mobile Phone'),phoneAlt:g('Phone'),
    birthDate:normalTanggal(g('Birth Date')),birthPlace:g('Birth Place'),
    addressKtp:g('Citizen ID Address'),addressDomisili:g('Residential Address'),
    address:g('Residential Address')||g('Citizen ID Address'),
    gender:genderKeId(g('Gender')),marital:maritalKeId(g('Marital Status')),
    religion:religionKeId(g('Religion')),blood:g('Blood Type'),
    barcode:g('Barcode'),branch:g('Branch Name'),approvalLine:g('Approval Line'),
    manager:g('Manager'),grade:g('Grade'),kelas:g('Class'),
    // sensitif: Admin tidak menyimpan gaji/pajak/bank/BPJS/NIK KTP
    nikKtp:sens('NIK (NPWP 16 Digit)')||sens('NPWP 16 digit (new)'),
    npwp:sens('NPWP'),ptkp:sens('PTKP Status'),taxStatus:sens('Employee Tax Status'),
    taxConfig:sens('Tax Config'),bankName:sens('Bank Name'),bankAccount:sens('Bank Account'),
    bankHolder:sens('Bank Account Holder'),bpjsTk:sens('BPJS Ketenagakerjaan'),
    bpjsKes:sens('BPJS Kesehatan'),passport:sens('Passport'),
    passportExp:normalTanggal(sens('Passport Expiration Date')),
  };
}

// ---------- XLSX tulis (zip store, tanpa kompresi) ----------
const CRC_TABLE=(()=>{const t=new Int32Array(256);
  for(let n=0;n<256;n++){let c=n;for(let k=0;k<8;k++)c=c&1?0xEDB88320^(c>>>1):c>>>1;t[n]=c;}
  return t;})();
function crc32(data:Uint8Array):number{
  let c=0xFFFFFFFF;
  for(let i=0;i<data.length;i++)c=CRC_TABLE[(c^data[i])&0xFF]^(c>>>8);
  return (c^0xFFFFFFFF)>>>0;
}
async function deflateRaw(data:Uint8Array):Promise<Uint8Array|null>{
  const CS=(globalThis as any).CompressionStream;
  if(!CS) return null;
  try{
    const stream=new Blob([data as BlobPart]).stream().pipeThrough(new CS('deflate-raw'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }catch{return null;}
}
async function zipStore(files:{name:string;data:Uint8Array}[]):Promise<Blob>{
  const enc=new TextEncoder();const chunks:Uint8Array[]=[];const central:Uint8Array[]=[];
  let offset=0;
  const u16=(v:number)=>new Uint8Array([v&255,(v>>8)&255]);
  const u32=(v:number)=>new Uint8Array([v&255,(v>>8)&255,(v>>16)&255,(v>>24)&255]);
  const gabung=(...arrs:Uint8Array[])=>{const t=new Uint8Array(arrs.reduce((a,x)=>a+x.length,0));
    let p=0;arrs.forEach(x=>{t.set(x,p);p+=x.length});return t;};
  for(const f of files){
    const name=enc.encode(f.name),crc=crc32(f.data);
    const padat=await deflateRaw(f.data);
    const metode=padat&&padat.length<f.data.length?8:0;
    const isi=metode===8?padat!:f.data;
    const local=gabung(u32(0x04034b50),u16(20),u16(0x0800),u16(metode),u16(0),u16(0),
      u32(crc),u32(isi.length),u32(f.data.length),u16(name.length),u16(0),name,isi);
    chunks.push(local);
    central.push(gabung(u32(0x02014b50),u16(20),u16(20),u16(0x0800),u16(metode),u16(0),u16(0),
      u32(crc),u32(isi.length),u32(f.data.length),u16(name.length),u16(0),u16(0),u16(0),u16(0),
      u32(0),u32(offset),name));
    offset+=local.length;
  }
  const cd=gabung(...central);
  const end=gabung(u32(0x06054b50),u16(0),u16(0),u16(files.length),u16(files.length),
    u32(cd.length),u32(offset),u16(0));
  return new Blob([gabung(...chunks,cd,end) as BlobPart],
    {type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
}
const escXml=(s:string)=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;')
  .replace(/>/g,'&gt;').replace(/"/g,'&quot;');
const kolomHuruf=(i:number)=>{let s='';let n=i+1;
  while(n>0){const m=(n-1)%26;s=String.fromCharCode(65+m)+s;n=Math.floor((n-1)/26);}return s;};

export type OpsiXlsx={
  lebar?:number[];barisTebal?:number[];freeze?:string;filter?:string;
  sheetName?:string;title?:string;
  judulRows?:number[];subjudulRows?:number[];headerRows?:number[];subHeaderRows?:number[];footerRows?:number[];
  dataStartRow?:number;merges?:string[];rowHeights?:Record<number,number>;
  centerCols?:number[];rightCols?:number[];wrapCols?:number[];boldCols?:number[];headerRangeCols?:number[];
  numericCols?:number[];moneyCols?:number[];dateCols?:number[];codeCols?:number[];
  bodyFontSize?:10|11;autoWidth?:boolean;minWidth?:number;maxWidth?:number;
  print?:{orientation?:'landscape'|'portrait';paperSize?:number;fitToWidth?:number;fitToHeight?:number;
    repeatRows?:string;repeatCols?:string};
};

// Palet Lockin untuk semua ekspor: header navy, teks putih tebal, baris
// selang-seling biru sangat muda, garis tabel tipis, judul besar tebal.
const XLSX_FONTS=[
  {size:11,bold:false,color:'1F2937'}, // 0 body 11
  {size:11,bold:true,color:'FFFFFF'},  // 1 header 11
  {size:16,bold:true,color:'0F2A5C'},  // 2 judul
  {size:11,bold:true,color:'0F2A5C'},  // 3 subjudul / perusahaan
  {size:10,bold:false,color:'1F2937'}, // 4 body 10
  {size:10,bold:true,color:'FFFFFF'},  // 5 header 10
  {size:10,bold:true,color:'0F2A5C'},  // 6 subheader
  {size:11,bold:true,color:'1F2937'},  // 7 tebal 11
  {size:10,bold:true,color:'1F2937'},  // 8 tebal 10
  {size:10,bold:true,color:'137333'},  // 9 kode hadir
  {size:10,bold:true,color:'B3261E'},  // 10 kode absen/sakit tanpa surat
  {size:10,bold:true,color:'B45309'},  // 11 kode peringatan absensi
  {size:10,bold:true,color:'1D4ED8'},  // 12 kode cuti/sakit
  {size:10,bold:false,color:'64748B'}, // 13 catatan kecil
];
const XLSX_FILLS=['none','gray125','1F4E9E','DCE6F7','F2F6FC','FFFFFF','E7F6EC','FDECEC','FFF3E0','E8F0FE','E2E8F0'];
// fill: 0 none,1 gray125,2 header,3 subheader/footer,4 band,5 putih,6 hijau,7 merah,8 oranye,9 biru,10 abu
function xlsxStylesXml():{xml:string;idx:Record<string,number>}{
  const fonts='<fonts count="'+XLSX_FONTS.length+'">'+XLSX_FONTS.map(f=>
    `<font>${f.bold?'<b/>':''}<sz val="${f.size}"/><color rgb="FF${f.color}"/><name val="Calibri"/></font>`).join('')+'</fonts>';
  const fills='<fills count="'+XLSX_FILLS.length+'">'+XLSX_FILLS.map(f=>
    f==='none'?'<fill><patternFill patternType="none"/></fill>'
    :f==='gray125'?'<fill><patternFill patternType="gray125"/></fill>'
    :`<fill><patternFill patternType="solid"><fgColor rgb="FF${f}"/><bgColor rgb="FF${f}"/></patternFill></fill>`).join('')+'</fills>';
  const garis=(style:string,color:string)=>`<border>${['left','right','top','bottom'].map(sisi=>
    `<${sisi} style="${style}"><color rgb="FF${color}"/></${sisi}>`).join('')}<diagonal/></border>`;
  const borders='<borders count="4"><border/>'+garis('thin','D9E1EC')+
    '<border><left style="thin"><color rgb="FFD9E1EC"/></left><right style="thin"><color rgb="FFD9E1EC"/></right><top style="thin"><color rgb="FFD9E1EC"/></top><bottom style="medium"><color rgb="FF0F2A5C"/></bottom><diagonal/></border>'+
    '<border><left style="thin"><color rgb="FFD9E1EC"/></left><right style="thin"><color rgb="FFD9E1EC"/></right><top style="medium"><color rgb="FF0F2A5C"/></top><bottom style="thin"><color rgb="FFD9E1EC"/></bottom><diagonal/></border></borders>';
  const xfs:{name:string;font:number;fill:number;border:number;numFmt?:number;h?:string;wrap?:boolean}[]=[];
  const add=(name:string,font:number,fill:number,border:number,extra:any={})=>{xfs.push({name,font,fill,border,...extra});};
  add('normal',0,5,1);add('normalBand',0,4,1);
  add('normalCenter',0,5,1,{h:'center'});add('normalCenterBand',0,4,1,{h:'center'});
  add('normalRight',0,5,1,{h:'right'});add('normalRightBand',0,4,1,{h:'right'});
  add('normalWrap',0,5,1,{wrap:true});add('normalWrapBand',0,4,1,{wrap:true});
  add('small',4,5,1);add('smallBand',4,4,1);
  add('smallCenter',4,5,1,{h:'center'});add('smallCenterBand',4,4,1,{h:'center'});
  add('smallRight',4,5,1,{h:'right'});add('smallRightBand',4,4,1,{h:'right'});
  add('smallWrap',4,5,1,{wrap:true});add('smallWrapBand',4,4,1,{wrap:true});
  add('bold',7,5,1);add('boldBand',7,4,1);
  add('boldCenter',7,5,1,{h:'center'});add('boldCenterBand',7,4,1,{h:'center'});
  add('boldRight',7,5,1,{h:'right'});add('boldRightBand',7,4,1,{h:'right'});
  add('boldWrap',7,5,1,{wrap:true});add('boldWrapBand',7,4,1,{wrap:true});
  add('smallBold',8,5,1);add('smallBoldBand',8,4,1);
  add('smallBoldCenter',8,5,1,{h:'center'});add('smallBoldCenterBand',8,4,1,{h:'center'});
  add('smallBoldRight',8,5,1,{h:'right'});add('smallBoldRightBand',8,4,1,{h:'right'});
  add('smallBoldWrap',8,5,1,{wrap:true});add('smallBoldWrapBand',8,4,1,{wrap:true});
  add('header',1,2,2,{h:'center',wrap:true});
  add('headerSmall',5,2,2,{h:'center',wrap:true});
  add('subHeader',6,3,1,{h:'center',wrap:true});
  add('title',2,5,0);
  add('subtitle',3,5,0);
  add('footer',7,3,3);add('footerCenter',7,3,3,{h:'center'});add('footerRight',7,3,3,{h:'right'});
  add('number',0,5,1,{numFmt:164,h:'right'});add('numberBand',0,4,1,{numFmt:164,h:'right'});
  add('numberCenter',0,5,1,{numFmt:164,h:'center'});add('numberCenterBand',0,4,1,{numFmt:164,h:'center'});
  add('numberBold',7,5,1,{numFmt:164,h:'right'});add('numberBoldBand',7,4,1,{numFmt:164,h:'right'});
  add('numberBoldCenter',7,5,1,{numFmt:164,h:'center'});add('numberBoldCenterBand',7,4,1,{numFmt:164,h:'center'});
  add('smallNumber',4,5,1,{numFmt:164,h:'right'});add('smallNumberBand',4,4,1,{numFmt:164,h:'right'});
  add('smallNumberCenter',4,5,1,{numFmt:164,h:'center'});add('smallNumberCenterBand',4,4,1,{numFmt:164,h:'center'});
  add('smallNumberBold',8,5,1,{numFmt:164,h:'right'});add('smallNumberBoldBand',8,4,1,{numFmt:164,h:'right'});
  add('smallNumberBoldCenter',8,5,1,{numFmt:164,h:'center'});add('smallNumberBoldCenterBand',8,4,1,{numFmt:164,h:'center'});
  add('money',0,5,1,{numFmt:165,h:'right'});add('moneyBand',0,4,1,{numFmt:165,h:'right'});
  add('moneyBold',7,5,1,{numFmt:165,h:'right'});add('moneyBoldBand',7,4,1,{numFmt:165,h:'right'});
  add('smallMoney',4,5,1,{numFmt:165,h:'right'});add('smallMoneyBand',4,4,1,{numFmt:165,h:'right'});
  add('smallMoneyBold',8,5,1,{numFmt:165,h:'right'});add('smallMoneyBoldBand',8,4,1,{numFmt:165,h:'right'});
  add('date',0,5,1,{numFmt:166,h:'center'});add('dateBand',0,4,1,{numFmt:166,h:'center'});
  add('smallDate',4,5,1,{numFmt:166,h:'center'});add('smallDateBand',4,4,1,{numFmt:166,h:'center'});
  add('footerNumber',7,3,3,{numFmt:164,h:'right'});
  add('footerMoney',7,3,3,{numFmt:165,h:'right'});
  add('codeH',9,6,1,{h:'center'});add('codeA',10,7,1,{h:'center'});
  add('codeWarn',11,8,1,{h:'center'});add('codeInfo',12,9,1,{h:'center'});
  add('codeNeutral',8,10,1,{h:'center'});
  const idx:Record<string,number>={};xfs.forEach((x,i)=>idx[x.name]=i);
  const cellXfs='<cellXfs count="'+xfs.length+'">'+xfs.map(x=>
    `<xf numFmtId="${x.numFmt||0}" fontId="${x.font}" fillId="${x.fill}" borderId="${x.border}" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"${x.numFmt?' applyNumberFormat="1"':''}>`+
    `<alignment${x.h?` horizontal="${x.h}"`:''} vertical="center"${x.wrap?' wrapText="1"':''}/></xf>`).join('')+'</cellXfs>';
  const xml='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'+
    '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'+
    '<numFmts count="3"><numFmt numFmtId="164" formatCode="#,##0"/><numFmt numFmtId="165" formatCode="&quot;Rp&quot; #,##0"/><numFmt numFmtId="166" formatCode="yyyy-mm-dd"/></numFmts>'+
    fonts+fills+borders+
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'+
    cellXfs+'<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';
  return {xml,idx};
}
const serialTanggal=(iso:string)=>{
  const m=String(iso||'').match(/^(\d{4})-(\d{2})-(\d{2})$/);if(!m)return null;
  return Math.round((Date.UTC(Number(m[1]),Number(m[2])-1,Number(m[3]))-Date.UTC(1899,11,30))/86400000);
};
const namaSheetAman=(nama:string)=>(String(nama||'Data').replace(/[\[\]:*?/\\]/g,' ').trim()||'Data').slice(0,31);

export async function buatXlsxBaris(semuaBaris:string[][],opts:OpsiXlsx={}):Promise<Blob>{
  const enc=new TextEncoder();
  const jumlahBaris=Math.max(1,semuaBaris.length);
  const jumlahKolom=Math.max(1,...semuaBaris.map(r=>r.length));
  const grid=semuaBaris.map(r=>Array.from({length:jumlahKolom},(_,i)=>String(r[i]??'')));
  const judul=new Set(opts.judulRows||[]),subjudul=new Set(opts.subjudulRows||[]);
  const header=new Set(opts.headerRows||opts.barisTebal||[]);
  const subHeader=new Set(opts.subHeaderRows||[]),footer=new Set(opts.footerRows||[]);
  const center=new Set(opts.centerCols||[]),right=new Set(opts.rightCols||[]);
  const wrap=new Set(opts.wrapCols||[]),boldCols=new Set(opts.boldCols||[]),headerRange=new Set(opts.headerRangeCols||[]);
  const numeric=new Set(opts.numericCols||[]),money=new Set(opts.moneyCols||[]);
  const dateCols=new Set(opts.dateCols||[]),codeCols=new Set(opts.codeCols||[]);
  const kecil=(opts.bodyFontSize||(jumlahKolom>12?10:11))===10;
  const {xml:stylesXml,idx:S}=xlsxStylesXml();
  const dataStart=opts.dataStartRow||(Math.max(0,...header,...subHeader)+1)||1;
  const styleSel=(r:number,c:number,v:string):number=>{
    const row=r+1;
    if(judul.has(row))return S.title;
    if(subjudul.has(row))return S.subtitle;
    if(header.has(row))return kecil?S.headerSmall:S.header;
    if(subHeader.has(row))return headerRange.has(c)?(kecil?S.headerSmall:S.header):S.subHeader;
    if(footer.has(row)){
      if(money.has(c))return S.footerMoney;
      if(numeric.has(c))return S.footerNumber;
      if(c===0&&v)return S.footerRight;
      return center.has(c)?S.footerCenter:S.footer;
    }
    if(codeCols.has(c)&&v){
      const tokens=v.toUpperCase().split('/').map(x=>x.trim());
      if(tokens.some(k=>k==='A'||k==='S'||k==='OFF'))return S.codeA;
      if(tokens.some(k=>['SD','RI','CT','CTAB','CKA','CKM'].includes(k)))return S.codeInfo;
      if(tokens.some(k=>['LI','EO','NCI','NCO'].includes(k)))return S.codeWarn;
      if(tokens.includes('H'))return S.codeH;
      return S.codeNeutral;
    }
    const band=row>=dataStart&&((row-dataStart)%2===1);
    const akhir=band?'Band':'';
    const tebal=boldCols.has(c);
    if(money.has(c))return S[(kecil?'smallMoney':'money')+(tebal?'Bold':'')+akhir];
    if(dateCols.has(c))return S[(kecil?'smallDate':'date')+akhir];
    if(numeric.has(c))return S[(kecil?'smallNumber':'number')+(tebal?'Bold':'')+(center.has(c)?'Center':'')+akhir];
    const dasar=kecil?(tebal?'smallBold':'small'):(tebal?'bold':'normal');
    const arah=center.has(c)?'Center':right.has(c)?'Right':wrap.has(c)?'Wrap':'';
    return S[dasar+arah+akhir];
  };
  const selXml=(v:string,r:number,c:number)=>{
    const ref=`${kolomHuruf(c)}${r+1}`,style=styleSel(r,c,v);
    if(v==='')return `<c r="${ref}" s="${style}"/>`;
    if(dateCols.has(c)&&!header.has(r+1)&&!subHeader.has(r+1)){
      const serial=serialTanggal(v);
      if(serial!==null)return `<c r="${ref}" s="${style}"><v>${serial}</v></c>`;
    }
    if((numeric.has(c)||money.has(c))&&!header.has(r+1)&&!subHeader.has(r+1)){
      const n=Number(String(v).replace(/[^\d.-]/g,''));
      if(Number.isFinite(n)&&String(v).trim()!=='')return `<c r="${ref}" s="${style}"><v>${n}</v></c>`;
    }
    return `<c r="${ref}" t="inlineStr" s="${style}"><is><t xml:space="preserve">${escXml(v)}</t></is></c>`;
  };
  const tinggiBaris=(row:number)=>{
    if(opts.rowHeights?.[row])return opts.rowHeights[row];
    if(judul.has(row))return 26;
    if(subjudul.has(row))return 19;
    if(header.has(row))return jumlahKolom>20?38:34;
    if(subHeader.has(row))return 20;
    if(footer.has(row))return 21;
    return kecil?17:18;
  };
  const lebar=Array.from({length:jumlahKolom},(_,c)=>{
    if(opts.lebar?.[c])return opts.lebar[c];
    if(dateCols.has(c))return 13;
    if(money.has(c))return 17;
    if(codeCols.has(c))return 8;
    let maks=String(grid[[...header][0]-1]?.[c]||grid[0]?.[c]||'').length;
    if(opts.autoWidth!==false){
      for(const r of grid.slice(0,250))maks=Math.max(maks,String(r[c]||'').length);
    }
    return Math.min(opts.maxWidth||38,Math.max(opts.minWidth||11,money.has(c)?17:numeric.has(c)?13:11,maks+2));
  });
  let freezeXml='';
  if(opts.freeze){
    const x=/xSplit="(\d+)"/.test(opts.freeze),y=/ySplit="(\d+)"/.test(opts.freeze);
    const pane=x&&y?'bottomRight':y?'bottomLeft':'topRight';
    const topLeft=(opts.freeze.match(/topLeftCell="([A-Z]+\d+)"/)||[])[1]||'A1';
    freezeXml=`<pane ${opts.freeze} activePane="${pane}" state="frozen"/><selection pane="${pane}" activeCell="${topLeft}" sqref="${topLeft}"/>`;
  }
  const sheetName=namaSheetAman(opts.sheetName||'Data');
  const print=opts.print||{};
  const orientasi=print.orientation||(jumlahKolom>8?'landscape':'portrait');
  const paper=print.paperSize||(jumlahKolom>20?8:9); // 8=A3, 9=A4
  const judulCetak=escXml(opts.title||sheetName);
  const sheet='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'+
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'+
    '<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>'+
    `<dimension ref="A1:${kolomHuruf(jumlahKolom-1)}${jumlahBaris}"/>`+
    `<sheetViews><sheetView showGridLines="0" workbookViewId="0">${freezeXml}</sheetView></sheetViews>`+
    `<sheetFormatPr baseColWidth="8" defaultRowHeight="${kecil?15:16}"/>`+
    '<cols>'+lebar.map((w,i)=>`<col min="${i+1}" max="${i+1}" width="${w}" customWidth="1"/>`).join('')+'</cols>'+
    '<sheetData>'+grid.map((r,i)=>`<row r="${i+1}" ht="${tinggiBaris(i+1)}" customHeight="1">`+
      r.map((v,c)=>selXml(v,i,c)).join('')+'</row>').join('')+'</sheetData>'+
    (opts.filter?`<autoFilter ref="${opts.filter}"/>`:'')+
    (opts.merges?.length?`<mergeCells count="${opts.merges.length}">`+opts.merges.map(m=>`<mergeCell ref="${m}"/>`).join('')+'</mergeCells>':'')+
    '<printOptions horizontalCentered="1"/>'+
    '<pageMargins left="0.25" right="0.25" top="0.45" bottom="0.45" header="0.25" footer="0.25"/>'+
    `<pageSetup orientation="${orientasi}" paperSize="${paper}" fitToWidth="${print.fitToWidth??1}" fitToHeight="${print.fitToHeight??0}"/>`+
    `<headerFooter><oddHeader>&amp;C&amp;"Calibri,Bold"&amp;11 ${judulCetak}</oddHeader>`+
    '<oddFooter>&amp;CLockin — Halaman &amp;P dari &amp;N&amp;R&amp;D</oddFooter></headerFooter>'+
    '</worksheet>';
  const defined:string[]=[];
  if(opts.filter)defined.push(`<definedName name="_xlnm._FilterDatabase" localSheetId="0" hidden="1">'${escXml(sheetName)}'!$${opts.filter.replace(':',' :$').replace(' ','')}</definedName>`);
  const printTitles=[print.repeatRows?`'${escXml(sheetName)}'!$${print.repeatRows.replace(':',' :$').replace(' ','')}`:'',
    print.repeatCols?`'${escXml(sheetName)}'!$${print.repeatCols.replace(':',' :$').replace(' ','')}`:''].filter(Boolean).join(',');
  if(printTitles)defined.push(`<definedName name="_xlnm.Print_Titles" localSheetId="0">${printTitles}</definedName>`);
  defined.push(`<definedName name="_xlnm.Print_Area" localSheetId="0">'${escXml(sheetName)}'!$A$1:$${kolomHuruf(jumlahKolom-1)}$${jumlahBaris}</definedName>`);
  const workbook='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'+
    '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'+
    `<sheets><sheet name="${escXml(sheetName)}" sheetId="1" r:id="rId1"/></sheets>`+
    `<definedNames>${defined.join('')}</definedNames></workbook>`;
  const files=[
    {name:'[Content_Types].xml',data:enc.encode('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>')},
    {name:'_rels/.rels',data:enc.encode('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>')},
    {name:'xl/workbook.xml',data:enc.encode(workbook)},
    {name:'xl/_rels/workbook.xml.rels',data:enc.encode('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>')},
    {name:'xl/styles.xml',data:enc.encode(stylesXml)},
    {name:'xl/worksheets/sheet1.xml',data:enc.encode(sheet)},
  ];
  return zipStore(files);
}

const LEBAR_KARYAWAN:Record<string,number>={
  'Employee ID':16,'Full Name':28,'Barcode':14,'Organization':20,'Job Position':22,'Job Level':16,
  'Join Date':13,'Resign Date':13,'Status Employee':17,'End Date':13,'Sign Date':13,'Email':30,
  'Birth Date':13,'Age':20,'Birth Place':18,'Citizen ID Address':38,'Residential Address':38,
  'NPWP':22,'PTKP Status':13,'Employee Tax Status':19,'Tax Config':16,'Bank Name':16,
  'Bank Account':20,'Bank Account Holder':26,'BPJS Ketenagakerjaan':22,'BPJS Kesehatan':22,
  'NIK (NPWP 16 Digit)':22,'Mobile Phone':18,'Phone':18,'Branch Name':28,'Parent Branch Name':20,
  'Religion':14,'Gender':13,'Marital Status':16,'Blood Type':13,'Nationality Code':16,'Currency':12,
  'Length Of Service':20,'Payment Schedule':17,'Approval Line':26,'Manager':26,'Grade':12,'Class':12,
  'Profile Picture':15,'Cost Center':16,'Cost Center Category':20,'SBU':14,
  'NPWP 16 digit (new)':22,'Passport':18,'Passport Expiration Date':20,
  'Jenis Dok. Referensi Bukti Potong':24,'Nomor Dok. Referensi Bukti Potong':24,
  'Tanggal Dok. Referensi Bukti Potong':24,'TIN (Taxpayer Identification Number)':26,
};
export async function buatXlsx(headers:string[],rows:string[][],opts:OpsiXlsx={}):Promise<Blob>{
  const karyawan=headers.length===EMPLOYEE_HEADERS.length&&headers.every((h,i)=>h===EMPLOYEE_HEADERS[i]);
  const dateCols=opts.dateCols||headers.map((h,i)=>/date|tanggal|mulai|akhir/i.test(h)&&!/id/i.test(h)?i:-1).filter(i=>i>=0);
  const moneyCols=opts.moneyCols||headers.map((h,i)=>/gaji|pembayaran|payment|potongan|pajak|prorata|lembur/i.test(h)?i:-1).filter(i=>i>=0);
  const numericCols=opts.numericCols||headers.map((h,i)=>/^(jumlah|hari|total|durasi)/i.test(h)||/\(hari\)/i.test(h)?i:-1).filter(i=>i>=0);
  const centerCols=opts.centerCols||headers.map((h,i)=>
    /status|gender|level|ptkp|blood|grade|class|date|tanggal|jumlah|hari|durasi|picture/i.test(h)?i:-1).filter(i=>i>=0);
  const wrapCols=opts.wrapCols||headers.map((h,i)=>/address|alamat|catatan|alasan|keterangan/i.test(h)?i:-1).filter(i=>i>=0);
  const boldCols=opts.boldCols||headers.map((h,i)=>/total|gaji bersih|^prorata$/i.test(h)?i:-1).filter(i=>i>=0);
  return buatXlsxBaris([headers,...rows],{
    sheetName:karyawan?'Karyawan':'Data',title:karyawan?'Data Karyawan':'Data Lockin',
    headerRows:[1],dataStartRow:2,bodyFontSize:karyawan?10:11,
    freeze:'xSplit="2" ySplit="1" topLeftCell="C2"',
    filter:`A1:${kolomHuruf(headers.length-1)}${rows.length+1}`,
    lebar:karyawan?headers.map(h=>LEBAR_KARYAWAN[h]||16):opts.lebar,
    dateCols,moneyCols,numericCols,centerCols,wrapCols,boldCols,
    print:{orientation:'landscape',paperSize:karyawan?8:9,fitToWidth:karyawan?2:1,fitToHeight:0,repeatRows:'1:1',repeatCols:'A:B'},
    ...opts,
    // Opsi turunan di atas tetap dipakai bila pemanggil tidak menimpanya.
    ...(opts.print?{print:{orientation:'landscape',paperSize:karyawan?8:9,fitToWidth:karyawan?2:1,fitToHeight:0,repeatRows:'1:1',repeatCols:'A:B',...opts.print}}:{}),
  });
}

// ---------- XLSX / CSV baca ----------
async function inflateRaw(data:Uint8Array):Promise<Uint8Array>{
  const DS=(globalThis as any).DecompressionStream;
  if(!DS) throw new Error('Browser ini belum mendukung baca .xlsx. Pakai Chrome/Edge terbaru, atau simpan file sebagai CSV lalu impor CSV.');
  const stream=new Blob([data as BlobPart]).stream().pipeThrough(new DS('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
async function bacaZip(buf:ArrayBuffer):Promise<Map<string,Uint8Array>>{
  const u8=new Uint8Array(buf);const dv=new DataView(buf);
  let eocd=-1;
  for(let i=u8.length-22;i>=Math.max(0,u8.length-66000);i--)
    if(dv.getUint32(i,true)===0x06054b50){eocd=i;break;}
  if(eocd<0) throw new Error('File bukan .xlsx yang valid (zip tidak ditemukan).');
  const jumlah=dv.getUint16(eocd+10,true);let p=dv.getUint32(eocd+16,true);
  const out=new Map<string,Uint8Array>();const dec=new TextDecoder();
  for(let n=0;n<jumlah;n++){
    if(dv.getUint32(p,true)!==0x02014b50) break;
    const metode=dv.getUint16(p+10,true),ukuran=dv.getUint32(p+20,true);
    const namaLen=dv.getUint16(p+28,true),extraLen=dv.getUint16(p+30,true),komenLen=dv.getUint16(p+32,true);
    const localOff=dv.getUint32(p+42,true);
    const nama=dec.decode(u8.slice(p+46,p+46+namaLen));
    const lNamaLen=dv.getUint16(localOff+26,true),lExtraLen=dv.getUint16(localOff+28,true);
    const mulai=localOff+30+lNamaLen+lExtraLen;
    const mentah=u8.slice(mulai,mulai+ukuran);
    out.set(nama,metode===8?await inflateRaw(mentah):mentah);
    p+=46+namaLen+extraLen+komenLen;
  }
  return out;
}
const teksXml=(u8:Uint8Array)=>new TextDecoder().decode(u8);
function parseSheetXml(xml:string,shared:string[]):string[][]{
  const doc=new DOMParser().parseFromString(xml,'application/xml');
  const rows:string[][]=[];
  doc.querySelectorAll('sheetData > row').forEach(rowEl=>{
    const rIdx=Number(rowEl.getAttribute('r')||rows.length+1)-1;
    const sel:string[]=[];
    rowEl.querySelectorAll(':scope > c').forEach(c=>{
      const ref=c.getAttribute('r')||'';
      const huruf=(ref.match(/^[A-Z]+/)||[''])[0];
      let col=0;for(const ch of huruf)col=col*26+(ch.charCodeAt(0)-64);
      col=Math.max(0,col-1);
      const t=c.getAttribute('t');
      let v='';
      if(t==='inlineStr') v=[...c.querySelectorAll('t')].map(x=>x.textContent||'').join('');
      else{
        const vEl=c.querySelector('v');const mentah=vEl?vEl.textContent||'':'';
        v=t==='s'?(shared[Number(mentah)]??''):mentah;
      }
      sel[col]=v;
    });
    rows[rIdx]=sel;
  });
  return rows.map(r=>r||[]);
}
export function parseCsv(teks:string):string[][]{
  const rows:string[][]=[];let row:string[]=[],sel='',kutip=false;
  const s=teks.replace(/^\uFEFF/,'');
  for(let i=0;i<s.length;i++){
    const ch=s[i];
    if(kutip){
      if(ch==='"'){if(s[i+1]==='"'){sel+='"';i++;}else kutip=false;}
      else sel+=ch;
    }else if(ch==='"') kutip=true;
    else if(ch===','){row.push(sel);sel='';}
    else if(ch==='\n'||ch==='\r'){
      if(ch==='\r'&&s[i+1]==='\n')i++;
      row.push(sel);sel='';rows.push(row);row=[];
    }else sel+=ch;
  }
  if(sel!==''||row.length){row.push(sel);rows.push(row);}
  return rows.filter(r=>r.some(c=>String(c).trim()!==''));
}
export type HasilBaca={headers:string[];rows:Record<string,string>[];namaFile:string};
export async function bacaGridFile(f:File):Promise<string[][]>{
  let grid:string[][];
  if(/\.csv$/i.test(f.name)) grid=parseCsv(await f.text());
  else if(/\.xlsx$/i.test(f.name)){
    const zip=await bacaZip(await f.arrayBuffer());
    let shared:string[]=[];
    const ss=zip.get('xl/sharedStrings.xml');
    if(ss){
      const doc=new DOMParser().parseFromString(teksXml(ss),'application/xml');
      shared=[...doc.querySelectorAll('sst > si')].map(si=>
        [...si.querySelectorAll('t')].map(t=>t.textContent||'').join(''));
    }
    const namaSheet=[...zip.keys()].find(k=>/^xl\/worksheets\/sheet\d+\.xml$/.test(k));
    if(!namaSheet) throw new Error('Sheet tidak ditemukan di file .xlsx ini.');
    grid=parseSheetXml(teksXml(zip.get(namaSheet)!),shared);
  }else throw new Error('Format belum didukung. Pakai file .xlsx atau .csv.');
  return grid;
}
export async function bacaFileKaryawan(f:File):Promise<HasilBaca>{
  let grid=await bacaGridFile(f);
  grid=grid.filter(r=>r&&r.some(c=>String(c??'').trim()!==''));
  if(grid.length<2) throw new Error('File kosong / hanya berisi header.');
  const headers=grid[0].map(h=>String(h??'').trim());
  // samakan kapitalisasi header yang dikenal agar pemetaan stabil
  const resmi=new Map(EMPLOYEE_HEADERS.map(h=>[h.toLowerCase(),h]));
  const headersResmi=headers.map(h=>resmi.get(h.toLowerCase())||h);
  const rows=grid.slice(1).map(r=>{
    const o:Record<string,string>={};
    headersResmi.forEach((h,i)=>{if(h)o[h]=String(r[i]??'').trim();});
    return o;
  }).filter(r=>Object.values(r).some(v=>v!==''));
  return {headers:headersResmi,rows,namaFile:f.name};
}

// ---------- Laporan Absensi (Attendance Simplify, 60 kolom) ----------
// Struktur sama dengan file contoh: baris 1 judul, 2 perusahaan, 3 kosong,
// 4-6 header bertingkat, data mulai baris 7. 10 identitas + 31 hari + 19 total.
export const ATTENDANCE_IDENTITY_HEADERS=['NO','Employee ID','Name','Department','Branch','Job Position','Job Level','Join Date','Resign Date','Employment Status'];
export const ATTENDANCE_TOTAL_HEADERS=['Total Present','Total Present Workday','Total Present Day Off','Total Dayoff & Holiday','Total Dayoff','Total Company Holiday','Total National Holiday','Total Special Holiday','Total Absence','Cuti Keluarga Meninggal','Cuti Khitanan Anak','Cuti Tahunan','Cuti Tahunan Half Day','Sakit Dengan Surat Dokter','Sakit Rawat Inap','Total Late In','Total Early Out','Total No Check In','Total No Check Out'];
export const ATTENDANCE_CODE_LABELS:Record<string,string>={
  H:'Hadir',A:'Absen',LI:'Terlambat masuk',EO:'Pulang awal',NCI:'Tidak check-in',NCO:'Tidak check-out',
  SD:'Sakit dengan surat dokter',RI:'Sakit rawat inap',CT:'Cuti tahunan',CTAB:'Cuti tahunan setengah hari',
  CKA:'Cuti khitanan anak',CKM:'Cuti keluarga meninggal',S:'Sakit tanpa surat dokter',OFF:'Libur / ganti hari (OFF)',
};
export type BarisAbsensi={
  no:number;employeeId:string;name:string;department:string;branch:string;position:string;level:string;
  joinDate:string;resignDate:string;status:string;codes:string[];totals:number[];
  holidayCounts?:{company:number;national:number;special:number};
};
export type HasilBacaAbsensi={
  namaFile:string;period:string;rows:BarisAbsensi[];kolom:number;headerRow:number;
  kode:Record<string,number>;kodeTakDikenal:string[];masaDepanDibersihkan:number;
  diLuarMasaKerjaDibersihkan:number;totalTidakCocok:number;cutoff:string;
};
const BULAN_EN=['January','February','March','April','May','June','July','August','September','October','November','December'];
export const namaBulanEn=(period:string)=>BULAN_EN[Math.max(0,Math.min(11,Number(period.slice(5,7))-1))]||'';
export const hariDalamBulan=(period:string)=>new Date(Date.UTC(Number(period.slice(0,4)),Number(period.slice(5,7)),0)).getUTCDate();
const isoHari=(period:string,day:number)=>`${period}-${String(day).padStart(2,'0')}`;
const tokenKode=(code:string)=>String(code||'').toUpperCase().split('/').map(x=>x.trim()).filter(Boolean);

export function hitungTotalAbsensi(row:Pick<BarisAbsensi,'codes'|'joinDate'|'resignDate'|'holidayCounts'>,period:string,cutoff:string,holidays:Record<string,string>={}):number[]{
  const t=Array(ATTENDANCE_TOTAL_HEADERS.length).fill(0);
  const jumlahHari=hariDalamBulan(period);
  let company=row.holidayCounts?.company||0,national=row.holidayCounts?.national||0,special=row.holidayCounts?.special||0;
  for(let day=1;day<=31;day++){
    if(day>jumlahHari) continue;
    const date=isoHari(period,day);
    if(date>cutoff) continue;
    if(row.joinDate&&date<row.joinDate) continue;
    if(row.resignDate&&date>row.resignDate) continue;
    const dow=new Date(date+'T00:00:00Z').getUTCDay();
    const weekend=dow===0||dow===6;
    const holiday=holidays[date];
    if(holiday==='company')company++; else if(holiday==='national')national++; else if(holiday==='special')special++;
    const tokens=tokenKode(row.codes[day-1]||'');
    const has=(k:string)=>tokens.includes(k);
    if(weekend||has('OFF'))t[4]++;
    if(has('OFF'))continue;
    if(has('H')){t[0]++; if(weekend||holiday)t[2]++; else t[1]++;}
    if(has('A')||has('S'))t[8]++;
    if(has('CKM'))t[9]++;
    if(has('CKA'))t[10]++;
    if(has('CT'))t[11]++;
    if(has('CTAB'))t[12]++;
    if(has('SD'))t[13]++;
    if(has('RI'))t[14]++;
    if(has('LI'))t[15]++;
    if(has('EO'))t[16]++;
    if(has('NCI'))t[17]++;
    if(has('NCO'))t[18]++;
  }
  t[5]=company;t[6]=national;t[7]=special;t[3]=t[4]+company+national+special;
  return t;
}

export function barisAbsensiKeGrid(rows:BarisAbsensi[],period:string,company:string,cutoff:string,holidays:Record<string,string>={}):string[][]{
  const kosong=()=>Array(60).fill('');
  const judul=kosong();judul[0]='Attendance Simplify Report';
  const perusahaan=kosong();perusahaan[0]=company;
  const header=kosong();
  ATTENDANCE_IDENTITY_HEADERS.forEach((h,i)=>header[i]=h);
  header[10]='Date';
  ATTENDANCE_TOTAL_HEADERS.forEach((h,i)=>header[41+i]=h);
  const bulan=kosong();for(let d=0;d<31;d++)bulan[10+d]=namaBulanEn(period);
  const tanggal=kosong();for(let d=0;d<31;d++)tanggal[10+d]=String(d+1).padStart(2,'0');
  const data=rows.map((r,i)=>{
    const totals=hitungTotalAbsensi(r,period,cutoff,holidays);
    return [String(i+1),r.employeeId,r.name,r.department,r.branch,r.position,r.level,r.joinDate,r.resignDate,r.status,
      ...Array.from({length:31},(_,d)=>r.codes[d]||''),...totals.map(String)];
  });
  return [judul,perusahaan,kosong(),header,bulan,tanggal,...data];
}

export async function buatXlsxAbsensi(rows:BarisAbsensi[],period:string,company:string,cutoff:string,holidays:Record<string,string>={}):Promise<Blob>{
  const grid=barisAbsensiKeGrid(rows,period,company,cutoff,holidays);
  const lebar=[6,16,28,20,26,20,16,13,13,18,...Array(31).fill(7.5),...ATTENDANCE_TOTAL_HEADERS.map(h=>Math.min(22,Math.max(13,h.length+2)))];
  return buatXlsxBaris(grid,{lebar,sheetName:'Laporan Absensi',title:`Laporan Absensi ${namaBulanEn(period)} ${period.slice(0,4)}`,
    judulRows:[1],subjudulRows:[2],headerRows:[4],subHeaderRows:[5,6],dataStartRow:7,bodyFontSize:10,
    merges:['A1:BH1','A2:BH2',...Array.from({length:10},(_,i)=>`${kolomHuruf(i)}4:${kolomHuruf(i)}6`),'K4:AO4','K5:AO5',...Array.from({length:19},(_,i)=>`${kolomHuruf(41+i)}4:${kolomHuruf(41+i)}6`)],rowHeights:{3:6,4:24,5:19,6:19},headerRangeCols:[...Array.from({length:10},(_,i)=>i),...Array.from({length:19},(_,i)=>41+i)],
    centerCols:[0,1,6,7,8,9,...Array.from({length:50},(_,i)=>10+i)],
    wrapCols:[2,3,4,5],boldCols:Array.from({length:19},(_,i)=>41+i),
    numericCols:Array.from({length:19},(_,i)=>41+i),dateCols:[7,8],
    codeCols:Array.from({length:31},(_,i)=>10+i),
    freeze:'xSplit="10" ySplit="6" topLeftCell="K7"',filter:`A6:BH${Math.max(6,grid.length)}`,
    print:{orientation:'landscape',paperSize:8,fitToWidth:2,fitToHeight:0,repeatRows:'1:6',repeatCols:'A:J'}});
}

function periodeDariGrid(grid:string[][],fallback:string):string{
  const teks=grid.slice(0,3).flat().join(' ');
  const m=teks.match(/(20\d{2})-(\d{2})-\d{2}/);
  if(m)return `${m[1]}-${m[2]}`;
  const bulan=grid.flat().map(x=>String(x||'').trim()).find(x=>BULAN_EN.includes(x));
  const tahun=teks.match(/20\d{2}/)?.[0]||fallback.slice(0,4);
  if(bulan)return `${tahun}-${String(BULAN_EN.indexOf(bulan)+1).padStart(2,'0')}`;
  return fallback;
}

export function parseGridAbsensi(gridAsli:string[][],opts:{namaFile:string;periodFallback:string;cutoff:string;holidays?:Record<string,string>}):HasilBacaAbsensi{
  const grid=gridAsli.map(r=>Array.from({length:Math.max(60,r.length)},(_,i)=>String(r[i]??'').trim()));
  const headerIdx=grid.findIndex(r=>r[1]?.toLowerCase()==='employee id'&&r.some(c=>c.toLowerCase()==='total present'));
  if(headerIdx<0)throw new Error('Format laporan absensi tidak dikenal. Header Employee ID dan Total Present tidak ditemukan.');
  const period=periodeDariGrid(grid,opts.periodFallback);
  const kode:Record<string,number>={};const takDikenal=new Set<string>();
  let masaDepanDibersihkan=0,diLuarMasaKerjaDibersihkan=0,totalTidakCocok=0;
  const rows:BarisAbsensi[]=[];
  for(const r of grid.slice(headerIdx+3)){
    if(!r[1]&&!r[2])continue;
    const joinDate=normalTanggal(r[7]||''),resignDate=normalTanggal(r[8]||'');
    const codes=Array.from({length:31},(_,d)=>{
      let code=String(r[10+d]||'').toUpperCase().replace(/\s+/g,'');
      if(!code)return '';
      const date=isoHari(period,d+1);
      if(d+1>hariDalamBulan(period)||date>opts.cutoff){masaDepanDibersihkan++;return '';}
      if((joinDate&&date<joinDate)||(resignDate&&date>resignDate)){diLuarMasaKerjaDibersihkan++;return '';}
      if(date===opts.cutoff){
        const tokens=tokenKode(code).filter(k=>k!=='A'&&k!=='NCO');
        if(tokens.length!==tokenKode(code).length)masaDepanDibersihkan++;
        code=tokens.join('/');
        if(!code)return '';
      }
      tokenKode(code).forEach(k=>{kode[k]=(kode[k]||0)+1;if(!ATTENDANCE_CODE_LABELS[k])takDikenal.add(k);});
      return code;
    });
    const holidayCounts={
      company:Number(r[46])||0,national:Number(r[47])||0,special:Number(r[48])||0,
    };
    const row:BarisAbsensi={
      no:rows.length+1,employeeId:r[1]||'',name:r[2]||'',department:r[3]||'',branch:r[4]||'',
      position:r[5]||'',level:r[6]||'',joinDate,resignDate,status:r[9]||'',codes,totals:[],
      holidayCounts,
    };
    row.totals=hitungTotalAbsensi(row,period,opts.cutoff,opts.holidays||{});
    const totalFile=ATTENDANCE_TOTAL_HEADERS.map((_,i)=>Number(r[41+i])||0);
    if(totalFile.some((v,i)=>v!==row.totals[i]))totalTidakCocok++;
    rows.push(row);
  }
  if(!rows.length)throw new Error('Tidak ada baris karyawan pada laporan absensi ini.');
  return {namaFile:opts.namaFile,period,rows,kolom:Math.max(...grid.map(r=>r.length)),headerRow:headerIdx+1,
    kode,kodeTakDikenal:[...takDikenal],masaDepanDibersihkan,diLuarMasaKerjaDibersihkan,totalTidakCocok,cutoff:opts.cutoff};
}

export async function bacaFileAbsensi(f:File,opts:{periodFallback:string;cutoff:string;holidays?:Record<string,string>}):Promise<HasilBacaAbsensi>{
  return parseGridAbsensi(await bacaGridFile(f),{namaFile:f.name,...opts});
}

// ---------- Laporan Lembur (Overtime Report, 41 kolom) ----------
// Struktur file contoh: baris 1 perusahaan, 2 judul periode, 3 header,
// 4 kosong (header ter-merge vertikal), data mulai baris 5, baris total akhir.
// 8 identitas + 31 durasi harian HH:MM + Total Overtime + Total Payment.
export const OVERTIME_IDENTITY_HEADERS=['Employee ID','Full Name','Branch','Job Position','Organization','Job Level','Employment Status','Grade'];
export type BarisLembur={
  employeeId:string;name:string;branch:string;position:string;organization:string;level:string;
  status:string;grade:string;minutes:number[];totalMinutes:number;totalPayment:number;
};
export type HasilBacaLembur={
  namaFile:string;period:string;rows:BarisLembur[];kolom:number;headerRow:number;
  selDurasi:number;totalMenit:number;totalPembayaran:number;karyawanLembur:number;
  masaDepanDibersihkan:number;durasiTidakValid:number;totalTidakCocok:number;
  pembayaranKosong:number;pembayaranDisembunyikan:number;cutoff:string;
};
export const formatDurasi=(menit:number)=>{
  const m=Math.max(0,Math.round(Number(menit)||0));
  return String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0');
};
export function parseDurasi(v:any):number|null{
  const s=String(v??'').trim().replace(',', '.');
  if(!s)return 0;
  const hm=s.match(/^(\d{1,4}):([0-5]\d)(?::([0-5]\d))?$/);
  if(hm)return Number(hm[1])*60+Number(hm[2])+Math.round(Number(hm[3]||0)/60);
  const n=Number(s);
  if(Number.isFinite(n)&&n>=0){
    // Nilai Excel time disimpan sebagai pecahan hari; angka desimal kecil
    // dari CSV diperlakukan sama. Angka >= 1 dianggap jam desimal.
    return Math.round((n>0&&n<1?n*24:n)*60);
  }
  return null;
}
const angkaUang=(v:any)=>{
  const s=String(v??'').trim().replace(/[^\d,.-]/g,'');
  if(!s)return 0;
  // Format Indonesia 1.234.567 atau internasional 1234567.89.
  const normal=/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)?s.replace(/\./g,'').replace(',','.') : s.replace(/,/g,'');
  const n=Number(normal);return Number.isFinite(n)?Math.round(n):0;
};

export function barisLemburKeGrid(rows:BarisLembur[],period:string,company:string,opts:{sembunyikanPembayaran?:boolean}={}):string[][]{
  const kosong=()=>Array(41).fill('');
  const perusahaan=kosong();perusahaan[0]=company;
  const judul=kosong();judul[0]=`Overtime Report ${namaBulanEn(period)} ${period.slice(0,4)}`;
  const header=[...OVERTIME_IDENTITY_HEADERS,...Array.from({length:31},(_,i)=>String(i+1)),'Total Overtime','Total Payment'];
  const data=rows.map(r=>{
    const total=r.minutes.reduce((a,b)=>a+(Number(b)||0),0);
    return [r.employeeId,r.name,r.branch,r.position,r.organization,r.level,r.status,r.grade,
      ...Array.from({length:31},(_,d)=>r.minutes[d]?formatDurasi(r.minutes[d]):''),
      formatDurasi(total),opts.sembunyikanPembayaran?'':String(Math.round(r.totalPayment||0))];
  });
  const totalMenit=rows.reduce((a,r)=>a+r.minutes.reduce((x,y)=>x+(Number(y)||0),0),0);
  const totalBayar=rows.reduce((a,r)=>a+(Number(r.totalPayment)||0),0);
  const footer=kosong();footer[0]='Total';footer[39]=formatDurasi(totalMenit);
  footer[40]=opts.sembunyikanPembayaran?'':String(Math.round(totalBayar));
  return [perusahaan,judul,header,kosong(),...data,footer];
}
export async function buatXlsxLembur(rows:BarisLembur[],period:string,company:string,opts:{sembunyikanPembayaran?:boolean}={}):Promise<Blob>{
  const grid=barisLemburKeGrid(rows,period,company,opts);
  const lebar=[16,28,26,22,20,18,18,12,...Array(31).fill(8.5),16,19];
  return buatXlsxBaris(grid,{lebar,sheetName:'Laporan Lembur',title:`Laporan Lembur ${namaBulanEn(period)} ${period.slice(0,4)}`,
    subjudulRows:[1],judulRows:[2],headerRows:[3],subHeaderRows:[4],footerRows:[grid.length],dataStartRow:5,bodyFontSize:10,
    merges:['A1:AO1','A2:AO2',...Array.from({length:41},(_,i)=>`${kolomHuruf(i)}3:${kolomHuruf(i)}4`),`A${grid.length}:AM${grid.length}`],rowHeights:{1:19,2:26,3:24,4:18},headerRangeCols:Array.from({length:41},(_,i)=>i),
    centerCols:[0,5,6,7,...Array.from({length:32},(_,i)=>8+i)],wrapCols:[1,2,3,4],
    boldCols:[39,40],moneyCols:[40],
    freeze:'xSplit="2" ySplit="4" topLeftCell="C5"',filter:`A3:AO${Math.max(4,grid.length-1)}`,
    print:{orientation:'landscape',paperSize:8,fitToWidth:1,fitToHeight:0,repeatRows:'1:4',repeatCols:'A:B'}});
}
function periodeLemburDariGrid(grid:string[][],fallback:string,namaFile:string):string{
  const teks=[...grid.slice(0,3).flat(),namaFile].join(' ');
  const bulanTahun=teks.match(new RegExp('('+BULAN_EN.join('|')+')\\s+(20\\d{2})','i'));
  if(bulanTahun)return `${bulanTahun[2]}-${String(BULAN_EN.findIndex(b=>b.toLowerCase()===bulanTahun[1].toLowerCase())+1).padStart(2,'0')}`;
  const ym=teks.match(/(20\d{2})[-_/](0[1-9]|1[0-2])(?:\D|$)/);
  if(ym)return `${ym[1]}-${ym[2]}`;
  const my=teks.match(/(?:^|\D)(0[1-9]|1[0-2])[-_/](20\d{2})(?:\D|$)/);
  if(my)return `${my[2]}-${my[1]}`;
  return fallback;
}
export function parseGridLembur(gridAsli:string[][],opts:{namaFile:string;periodFallback:string;cutoff:string;sembunyikanPembayaran?:boolean}):HasilBacaLembur{
  const grid=gridAsli.map(r=>Array.from({length:Math.max(41,r.length)},(_,i)=>String(r[i]??'').trim()));
  const headerIdx=grid.findIndex(r=>r[0]?.toLowerCase()==='employee id'&&r.some(c=>c.toLowerCase()==='total overtime')&&r.some(c=>c.toLowerCase()==='total payment'));
  if(headerIdx<0)throw new Error('Format laporan lembur tidak dikenal. Header Employee ID, Total Overtime, dan Total Payment tidak ditemukan.');
  const period=periodeLemburDariGrid(grid,opts.periodFallback,opts.namaFile);
  const rows:BarisLembur[]=[];
  let selDurasi=0,masaDepanDibersihkan=0,durasiTidakValid=0,totalTidakCocok=0,pembayaranKosong=0,pembayaranDisembunyikan=0;
  for(const r of grid.slice(headerIdx+1)){
    if(!r[0]&&!r[1])continue;
    if(/^total$/i.test(r[0])&&!r[1])continue;
    const minutes=Array.from({length:31},(_,d)=>{
      const mentah=r[8+d]||'';
      if(!mentah)return 0;
      const date=isoHari(period,d+1);
      if(d+1>hariDalamBulan(period)||date>opts.cutoff){masaDepanDibersihkan++;return 0;}
      const m=parseDurasi(mentah);
      if(m===null){durasiTidakValid++;return 0;}
      if(m>0)selDurasi++;
      return m;
    });
    const totalMinutes=minutes.reduce((a,b)=>a+b,0);
    const totalFile=parseDurasi(r[39]);
    if(totalFile!==null&&totalFile!==totalMinutes)totalTidakCocok++;
    if(!String(r[40]||'').trim())pembayaranKosong++;
    let totalPayment=angkaUang(r[40]);
    if(opts.sembunyikanPembayaran&&totalPayment!==0){pembayaranDisembunyikan++;totalPayment=0;}
    rows.push({employeeId:r[0]||'',name:r[1]||'',branch:r[2]||'',position:r[3]||'',organization:r[4]||'',
      level:r[5]||'',status:r[6]||'',grade:r[7]||'',minutes,totalMinutes,totalPayment});
  }
  if(!rows.length)throw new Error('Tidak ada baris karyawan pada laporan lembur ini.');
  return {namaFile:opts.namaFile,period,rows,kolom:Math.max(...grid.map(r=>r.length)),headerRow:headerIdx+1,
    selDurasi,totalMenit:rows.reduce((a,r)=>a+r.totalMinutes,0),
    totalPembayaran:rows.reduce((a,r)=>a+r.totalPayment,0),
    karyawanLembur:rows.filter(r=>r.totalMinutes>0).length,
    masaDepanDibersihkan,durasiTidakValid,totalTidakCocok,pembayaranKosong,pembayaranDisembunyikan,cutoff:opts.cutoff};
}
export async function bacaFileLembur(f:File,opts:{periodFallback:string;cutoff:string;sembunyikanPembayaran?:boolean}):Promise<HasilBacaLembur>{
  return parseGridLembur(await bacaGridFile(f),{namaFile:f.name,...opts});
}

// ---------- Laporan Rincian Gaji (Salary Detail, 21 kolom) ----------
// Struktur file contoh: baris 1 perusahaan, 2 "Salary Report MM YYYY",
// header bertingkat baris 3-4 (Allowance G3:J3, Deduction L3:Q3),
// data mulai baris 5, baris total akhir (label ter-merge A:E).
// 5 identitas + Basic Salary + 4 tunjangan + Total Allowance +
// 6 potongan + Total Deduction + Take Home Pay + Bank Account + Holder.
// Seluruh nominal adalah data gaji: hanya Super Admin (semua karyawan)
// dan karyawan ESS (baris dirinya). Admin tidak membuka laporan ini.
export const SALARY_ALLOWANCE_HEADERS=['Tunjangan Profesi','Tunjangan Posisi','Overtime','Tax Allowance'];
export const SALARY_DEDUCTION_HEADERS=['Potongan Keterlambatan','Absence','Jaminan Pensiun Employee','BPJS K Employee','JHT Employees','PPH 21'];
export type BarisGaji={
  employeeId:string;name:string;position:string;organization:string;level:string;
  basicSalary:number;allowances:number[];totalAllowance:number;
  deductions:number[];totalDeduction:number;takeHomePay:number;
  // Iuran BPJS Kesehatan perusahaan (4% gaji pokok): informasi slip saja,
  // tidak masuk deductions/totalDeduction/takeHomePay.
  bpjsKesPerusahaan?:number;
  bankAccount:string;bankHolder:string;
};
export type HasilBacaGaji={
  namaFile:string;period:string;rows:BarisGaji[];kolom:number;headerRow:number;
  tunjanganKosong:number;potonganKosong:number;totalKosong:number;
  totalTidakCocok:number;thpTidakCocok:number;
  bankKosong:number;holderKosong:number;gajiPokokKosong:number;
};
export const hitungBarisGaji=(r:Pick<BarisGaji,'basicSalary'|'allowances'|'deductions'>)=>{
  const totalAllowance=r.allowances.reduce((a,b)=>a+(Number(b)||0),0);
  const totalDeduction=r.deductions.reduce((a,b)=>a+(Number(b)||0),0);
  return {totalAllowance,totalDeduction,
    takeHomePay:(Number(r.basicSalary)||0)+totalAllowance-totalDeduction};
};
export function barisGajiKeGrid(rows:BarisGaji[],period:string,company:string):string[][]{
  const kosong=()=>Array(21).fill('');
  const perusahaan=kosong();perusahaan[0]=company;
  const judul=kosong();judul[0]=`Salary Report ${period.slice(5,7)} ${period.slice(0,4)}`;
  const header1=['Employee ID','Full Name','Job Position','Organization','Job Level','Basic Salary',
    'Allowance','','','','Total Allowance','Deduction','','','','','','Total Deduction',
    'Take Home Pay','Bank Account','Bank Account Holder'];
  const header2=['','','','','','',...SALARY_ALLOWANCE_HEADERS,'',...SALARY_DEDUCTION_HEADERS,'','','',''];
  const data=rows.map(r=>{
    const h=hitungBarisGaji(r);
    return [r.employeeId,r.name,r.position,r.organization,r.level,String(Math.round(r.basicSalary||0)),
      ...Array.from({length:4},(_,i)=>String(Math.round(r.allowances[i]||0))),
      String(Math.round(h.totalAllowance)),
      ...Array.from({length:6},(_,i)=>String(Math.round(r.deductions[i]||0))),
      String(Math.round(h.totalDeduction)),String(Math.round(h.takeHomePay)),
      r.bankAccount||'',r.bankHolder||''];
  });
  const footer=kosong();footer[0]='GRAND TOTAL';
  for(let c=5;c<=18;c++)footer[c]=String(data.reduce((a,r)=>a+(Number(r[c])||0),0));
  return [perusahaan,judul,header1,header2,...data,footer];
}
export async function buatXlsxGaji(rows:BarisGaji[],period:string,company:string):Promise<Blob>{
  const grid=barisGajiKeGrid(rows,period,company);
  const lebar=[16,28,22,20,16,17,17,17,15,16,18,19,14,21,17,16,14,18,18,20,26];
  const vertikal=[0,1,2,3,4,5,10,17,18,19,20];
  return buatXlsxBaris(grid,{lebar,sheetName:'Rincian Gaji',
    title:`Laporan Rincian Gaji ${namaBulanEn(period)} ${period.slice(0,4)}`,
    subjudulRows:[1],judulRows:[2],headerRows:[3],subHeaderRows:[4],
    footerRows:[grid.length],dataStartRow:5,bodyFontSize:10,
    merges:['A1:U1','A2:U2','G3:J3','L3:Q3',
      ...vertikal.map(i=>`${kolomHuruf(i)}3:${kolomHuruf(i)}4`),
      `A${grid.length}:E${grid.length}`],
    rowHeights:{1:19,2:26,3:24,4:30},
    headerRangeCols:vertikal,
    centerCols:[0,4],wrapCols:[1,2,3,20],
    boldCols:[10,17,18],moneyCols:Array.from({length:14},(_,i)=>5+i),
    freeze:'xSplit="2" ySplit="4" topLeftCell="C5"',
    filter:`A3:U${Math.max(4,grid.length-1)}`,
    print:{orientation:'landscape',paperSize:8,fitToWidth:1,fitToHeight:0,repeatRows:'1:4',repeatCols:'A:B'}});
}
function periodeGajiDariGrid(grid:string[][],fallback:string,namaFile:string):string{
  const teks=[...grid.slice(0,3).flat(),namaFile].join(' ');
  const bulanTahun=teks.match(new RegExp('('+BULAN_EN.join('|')+')\\s+(20\\d{2})','i'));
  if(bulanTahun)return `${bulanTahun[2]}-${String(BULAN_EN.findIndex(b=>b.toLowerCase()===bulanTahun[1].toLowerCase())+1).padStart(2,'0')}`;
  const my=teks.match(/(?:^|\D)(0[1-9]|1[0-2])[-_/ ](20\d{2})(?:\D|$)/);
  if(my)return `${my[2]}-${my[1]}`;
  const ym=teks.match(/(20\d{2})[-_/](0[1-9]|1[0-2])(?:\D|$)/);
  if(ym)return `${ym[1]}-${ym[2]}`;
  return fallback;
}
export function parseGridGaji(gridAsli:string[][],opts:{namaFile:string;periodFallback:string}):HasilBacaGaji{
  const grid=gridAsli.map(r=>Array.from({length:Math.max(21,r.length)},(_,i)=>String(r[i]??'').trim()));
  const headerIdx=grid.findIndex(r=>r[0]?.toLowerCase()==='employee id'&&
    r.some(c=>c.toLowerCase()==='basic salary')&&r.some(c=>c.toLowerCase()==='take home pay'));
  if(headerIdx<0)throw new Error('Format rincian gaji tidak dikenal. Header Employee ID, Basic Salary, dan Take Home Pay tidak ditemukan.');
  const period=periodeGajiDariGrid(grid,opts.periodFallback,opts.namaFile);
  const rows:BarisGaji[]=[];
  let tunjanganKosong=0,potonganKosong=0,totalKosong=0,totalTidakCocok=0,thpTidakCocok=0;
  let bankKosong=0,holderKosong=0,gajiPokokKosong=0;
  for(const r of grid.slice(headerIdx+2)){
    if(!r[0]&&!r[1])continue;
    if(/total/i.test(r[0])&&!r[1])continue;
    const allowances=Array.from({length:4},(_,i)=>{
      if(!String(r[6+i]||'').trim())tunjanganKosong++;
      return angkaUang(r[6+i]);
    });
    const deductions=Array.from({length:6},(_,i)=>{
      if(!String(r[11+i]||'').trim())potonganKosong++;
      return angkaUang(r[11+i]);
    });
    if(!String(r[5]||'').trim())gajiPokokKosong++;
    const basicSalary=angkaUang(r[5]);
    const h=hitungBarisGaji({basicSalary,allowances,deductions});
    // Total file boleh kosong (file contoh memang begitu): hitung ulang,
    // dan hanya tandai tidak cocok bila total terisi tetapi berbeda.
    for(const [idx,hitung] of [[10,h.totalAllowance],[17,h.totalDeduction]] as [number,number][]){
      if(!String(r[idx]||'').trim())totalKosong++;
      else if(angkaUang(r[idx])!==hitung)totalTidakCocok++;
    }
    if(!String(r[18]||'').trim())totalKosong++;
    else if(angkaUang(r[18])!==h.takeHomePay)thpTidakCocok++;
    if(!r[19])bankKosong++;
    if(!r[20])holderKosong++;
    rows.push({employeeId:r[0]||'',name:r[1]||'',position:r[2]||'',organization:r[3]||'',level:r[4]||'',
      basicSalary,allowances,totalAllowance:h.totalAllowance,
      deductions,totalDeduction:h.totalDeduction,takeHomePay:h.takeHomePay,
      bankAccount:r[19]||'',bankHolder:r[20]||''});
  }
  if(!rows.length)throw new Error('Tidak ada baris karyawan pada rincian gaji ini.');
  return {namaFile:opts.namaFile,period,rows,kolom:Math.max(...grid.map(r=>r.length)),headerRow:headerIdx+1,
    tunjanganKosong,potonganKosong,totalKosong,totalTidakCocok,thpTidakCocok,
    bankKosong,holderKosong,gajiPokokKosong};
}
export async function bacaFileGaji(f:File,opts:{periodFallback:string}):Promise<HasilBacaGaji>{
  return parseGridGaji(await bacaGridFile(f),{namaFile:f.name,...opts});
}
