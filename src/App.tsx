import { Children, isValidElement, useEffect, useMemo, useRef, useState } from 'react';
import { ATTENDANCE_CODE_LABELS, ATTENDANCE_TOTAL_HEADERS, EMPLOYEE_HEADERS, SALARY_ALLOWANCE_HEADERS, SALARY_DEDUCTION_HEADERS, analisisImpor, bacaFileAbsensi, bacaFileGaji, bacaFileKaryawan, barisKeEmp, buatXlsx, buatXlsxAbsensi, buatXlsxGaji, buatXlsxLembur, bacaFileLembur, formatDurasi, empKeBaris, hariDalamBulan, hitungBarisGaji, hitungTotalAbsensi } from './excel';
import type { BarisAbsensi, BarisGaji, BarisLembur, HasilBacaAbsensi, HasilBacaGaji, HasilBacaLembur } from './excel';
import { jarakMeter, ringkasSampelKalibrasi } from './gps';


// ---- Validasi semua form: tandai field yang belum sesuai, scroll ke sana,
// fokuskan, dan beri pesan tepat di bawah field. Dipakai form native,
// wizard tambah karyawan, login, dan validasi khusus (tanggal/kata sandi).
type FieldValidasi=HTMLInputElement|HTMLSelectElement|HTMLTextAreaElement;
const labelField=(el:HTMLElement)=>{
  const lab=el.closest('label');
  if(lab){const c=lab.cloneNode(true) as HTMLElement;c.querySelectorAll('input,select,textarea,button,small,.customField').forEach(x=>x.remove());
    const t=(c.textContent||'').replace(/\s+/g,' ').replace(/\*$/,'').trim();if(t)return t}
  const row=el.closest('.detailRow');const rowLabel=row?.querySelector(':scope > span')?.textContent?.trim();if(rowLabel)return rowLabel;
  return el.getAttribute('aria-label')||el.getAttribute('placeholder')||(el as FieldValidasi).name||'Field ini';
};
const pesanField=(el:FieldValidasi)=>{
  const v=el.validity,label=labelField(el);
  if(v.valueMissing)return label+' wajib diisi.';
  if(v.typeMismatch)return el.type==='email'?'Format email belum sesuai.':label+' belum sesuai formatnya.';
  if(v.tooShort)return label+' minimal '+(el as HTMLInputElement).minLength+' karakter.';
  if(v.tooLong)return label+' maksimal '+(el as HTMLInputElement).maxLength+' karakter.';
  if(v.rangeUnderflow)return label+' minimal '+(el as HTMLInputElement).min+'.';
  if(v.rangeOverflow)return label+' maksimal '+(el as HTMLInputElement).max+'.';
  if(v.stepMismatch||v.badInput)return label+' belum sesuai, periksa lagi angkanya.';
  if(v.patternMismatch)return label+' belum sesuai formatnya.';
  return el.validationMessage||label+' belum sesuai.';
};
const bersihkanSalah=(el:HTMLElement)=>{
  el.classList.remove('fieldInvalid','fieldShake');el.removeAttribute('aria-invalid');
  const wadah=el.closest('label')||el.closest('.detailRow')||el.parentElement;
  wadah?.classList.remove('fieldLabelInvalid');wadah?.removeAttribute('data-validation-error');
};
const tandaiSalah=(target:HTMLElement|string|null|undefined,pesan?:string,scroll=true)=>{
  let el=(typeof target==='string'?document.querySelector(target):target) as HTMLElement|null;
  if(el&&el.tagName==='INPUT'&&(el as HTMLInputElement).type==='hidden')
    el=(el.closest('.customField')?.querySelector('.customTrigger') as HTMLElement|null)||el;
  if(!el)return null;
  const msg=pesan||(('validity' in el)?pesanField(el as FieldValidasi):'Bagian ini wajib dilengkapi dulu.');
  el.classList.add('fieldInvalid');el.setAttribute('aria-invalid','true');
  const wadah=el.closest('label')||el.closest('.detailRow')||el.parentElement;
  if(wadah){wadah.classList.add('fieldLabelInvalid');wadah.setAttribute('data-validation-error',msg)}
  el.classList.remove('fieldShake');void el.offsetWidth;el.classList.add('fieldShake');
  window.setTimeout(()=>el.classList.remove('fieldShake'),520);
  if(scroll){
    const reduce=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollIntoView({behavior:reduce?'auto':'smooth',block:'center',inline:'nearest'});
    window.setTimeout(()=>{try{(el as HTMLElement).focus({preventScroll:true})}catch{(el as HTMLElement).focus()}},reduce?0:90);
  }
  return el;
};
const tandaiSalahForm=(form:HTMLFormElement,name:string,pesan:string)=>
  tandaiSalah(form.querySelector(`[name="${name}"]`) as HTMLElement|null,pesan);
const fieldSudahBenar=(el:FieldValidasi)=>{
  if(el.type==='checkbox'||el.type==='radio')return (el as HTMLInputElement).checked;
  if(!el.value.trim())return false;
  return el.checkValidity();
};

type View = 'home'|'profile'|'employees'|'onboarding'|'offboarding'|'addEmployee'|'transfer'|'resignation'|'prorate'|'ptkp'|'attendance'|'timeoff'|'overtime'|'calendar'|'liveness'|'shift'|'approval'|'recap'|'payroll'|'company'|'settings'|'inbox'|'account';
type Emp = { id:number; nik:string; name:string; dept:string; level:string; status:string; gender:string; shift:string; join:string; leaveBalance:number; email?:string; phone?:string; birthPlace?:string; birthDate?:string; marital?:string; religion?:string; blood?:string; address?:string;
  // hasil impor/ekspor Excel 54 kolom (opsional; sensitif hanya Super Admin)
  position?:string; levelRaw?:string; statusRaw?:string; resignDate?:string; resignReason?:string; endDate?:string; signDate?:string;
  phoneAlt?:string; addressKtp?:string; addressDomisili?:string; barcode?:string; branch?:string;
  approvalLine?:string; manager?:string; grade?:string; kelas?:string; photo?:string;
  nikKtp?:string; npwp?:string; ptkp?:string; taxStatus?:string; taxConfig?:string;
  bankName?:string; bankAccount?:string; bankHolder?:string; bpjsTk?:string; bpjsKes?:string;
  passport?:string; passportExp?:string; sourceId?:string };
type Shift = { id:number; name:string; start:string|null; end:string|null; grace:number; isOff?:boolean };
type Att = { id:number; empId:number; date:string; type:'Masuk'|'Pulang'; time:string; lat?:number; lng?:number; dist?:number; acc?:number; status:string; selfie?:string; note:string; detail?:any };
type Req = { id:number; empId:number; kind:string; date:string; reason:string; status:'Menunggu'|'Disetujui'|'Ditolak'|'Dibatalkan'; approverType?:string; approverPosition?:string|null; policy?:string; policyCode?:string; endDate?:string; days?:number; attachment?:boolean; detail?:any };
type Mode = 'memeriksa'|'lokal'|'server';
// 3 akses: Super Admin (tertinggi, approval default + gaji/pajak),
// Admin (input data, tanpa gaji/pajak), User/Employee = ESS.
const ROLE_LABEL:any={super_admin:'Super Admin',admin:'Admin',karyawan:'User (Employee) · ESS'};
const JABATAN=['Operator','Staf','Pemimpin','Manajer'];
const RUTE_AWAL:any={Operator:'Pemimpin',Staf:'Pemimpin',Pemimpin:'Manajer'};
const ruteUntuk=(jabatan:string,rute:any)=>{const t=(rute||RUTE_AWAL)[jabatan];return t?{approverType:'job_position',approverPosition:t}:{approverType:'super_admin',approverPosition:null}};
const labelApprover=(r:Req)=>r.approverType==='job_position'?('Jabatan '+r.approverPosition):'Super Admin (default)';
async function api(path:string,token:string,opts:any={}){
  let r:Response;
  try{ r=await fetch(path,{...opts,headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{}),...(opts.headers||{})}}); }
  catch{ throw new Error('Tidak bisa menghubungi server. Periksa koneksi lalu coba lagi.'); }
  const j=await r.json().catch(()=>null);
  if(!r.ok) throw new Error(j?.error||('Server menjawab '+r.status+'. Coba lagi.'));
  return j;
}
const mapEmp=(e:any):Emp=>({id:e.id,nik:e.nik,name:e.name,dept:e.department,level:e.level,status:e.status,gender:e.gender||'',shift:e.shift_name||'Pagi',join:String(e.join_date||'').slice(0,10),leaveBalance:e.leave_balance??0,
  position:e.position||'',levelRaw:e.level_raw||'',statusRaw:e.status_raw||'',resignDate:String(e.resign_date||'').slice(0,10),resignReason:e.resign_reason||'',endDate:String(e.end_date||'').slice(0,10),signDate:String(e.sign_date||'').slice(0,10),
  email:e.email||'',phone:e.phone||'',phoneAlt:e.phone_alt||'',birthPlace:e.birth_place||'',birthDate:String(e.birth_date||'').slice(0,10),
  marital:e.marital||'',religion:e.religion||'',blood:e.blood||'',addressKtp:e.address_ktp||'',addressDomisili:e.address_domisili||'',
  barcode:e.barcode||'',branch:e.branch||'',approvalLine:e.approval_line||'',manager:e.manager||'',grade:e.grade||'',kelas:e.kelas||'',
  nikKtp:e.nik_ktp||'',npwp:e.npwp||'',ptkp:e.ptkp||'',taxStatus:e.tax_status||'',taxConfig:e.tax_config||'',
  bankName:e.bank_name||'',bankAccount:e.bank_account||'',bankHolder:e.bank_holder||'',bpjsTk:e.bpjs_tk||'',bpjsKes:e.bpjs_kes||'',
  passport:e.passport||'',passportExp:String(e.passport_exp||'').slice(0,10),sourceId:e.source_employee_id||''});
const SHIFT_OFF:Shift={id:5,name:'OFF',start:null,end:null,grace:0,isOff:true};
const shiftOff=(x:any)=>!!x&&(x.isOff===true||x.is_off===true||String(x.name||x||'').trim().toUpperCase()==='OFF');
const labelShift=(x:any)=>shiftOff(x)?'OFF — Libur':x?`${x.name} (${x.start} – ${x.end})`:'-';
const jamShift=(x:any)=>shiftOff(x)?'Libur / ganti hari':x?.start&&x?.end?`${x.start} – ${x.end}`:'-';
const namaShiftTampil=(nama:any)=>String(nama||'').trim().toUpperCase()==='OFF'?'OFF — Libur':String(nama||'-');
const mapShift=(x:any):Shift=>shiftOff(x)?{...SHIFT_OFF,id:x.id||SHIFT_OFF.id}:{id:x.id,name:x.name,start:x.start_time?String(x.start_time).slice(0,5):null,end:x.end_time?String(x.end_time).slice(0,5):null,grace:x.grace_minutes,isOff:false};
const pastikanShiftOff=(daftar:Shift[]=[]):Shift[]=>{
  const bersih=(daftar||[]).filter(Boolean).map(x=>shiftOff(x)?{...SHIFT_OFF,id:x.id||SHIFT_OFF.id}:x);
  const off=bersih.find(shiftOff)||SHIFT_OFF;
  return [...bersih.filter(x=>!shiftOff(x)),off];
};
const opsiShift=(daftar:Shift[]=[],tanpaOff=false)=>(tanpaOff?daftar.filter(x=>!shiftOff(x)):daftar)
  .map(x=><option key={x.id} value={x.name} className={shiftOff(x)?'shiftOffOption':undefined}>{labelShift(x)}</option>);
const mapAtt=(a:any):Att=>({id:a.id,empId:a.employee_id,date:String(a.work_date).slice(0,10),type:a.type,time:new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Jakarta',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(a.clock_time)).slice(0,5),lat:a.latitude??undefined,lng:a.longitude??undefined,dist:a.distance_m??undefined,acc:a.accuracy_m??undefined,status:a.status,selfie:a.selfie_url||undefined,note:a.note||'',detail:a.detail||{}});
const mapReq=(r:any):Req=>({id:r.id,empId:r.employee_id,kind:r.kind,date:String(r.request_date).slice(0,10),endDate:r.end_date?String(r.end_date).slice(0,10):undefined,days:r.days?Number(r.days):undefined,policy:r.policy||undefined,reason:r.reason||'',status:r.status,approverType:r.approver_type||'super_admin',approverPosition:r.approver_position||null,detail:r.detail||{},attachment:!!(r.detail?.attachments?.length||r.detail?.files?.length)});
// ---------- aturan telat, lembur otomatis, BPJS (simulasi payroll) ----------
// Telat: toleransi keterlambatan perusahaan diatur Super Admin di
// Pengaturan -> Umum & GPS (default 5 menit, berlaku semua shift).
// Masuk <= toleransi = Tepat waktu, tanpa potongan. Lewat toleransi =
// Telat, dan menit potongan dihitung dari AWAL jam masuk shift
// (bukan dari akhir toleransi).
// Lembur: otomatis dari clock out user sendiri setelah jam pulang shift.
// Admin/Super Admin tidak menginput durasi lembur manual.
const menitDariJam=(t?:string)=>{if(!t)return null;const[a,b]=String(t).split(':').map(Number);return isFinite(a)&&isFinite(b)?a*60+b:null};
const telatDariAwalShift=(sh:any,clockIn?:string)=>{
  if(shiftOff(sh))return 0;
  const masuk=menitDariJam(clockIn),awal=menitDariJam(sh?.start);
  if(masuk==null||awal==null)return 0;
  let selisih=masuk-awal; if(selisih<-720)selisih+=1440; if(selisih>720)selisih-=1440;
  return Math.max(0,selisih);
};
const lemburDariClockOut=(sh:any,clockOut?:string)=>{
  if(shiftOff(sh))return 0;
  const pulang=menitDariJam(clockOut),awal=menitDariJam(sh?.start),akhir=menitDariJam(sh?.end);
  if(pulang==null||awal==null||akhir==null)return 0;
  const akhirAbs=akhir<=awal?akhir+1440:akhir; // shift malam lewat tengah malam
  let pulangAbs=pulang; if(pulangAbs<awal)pulangAbs+=1440;
  const menit=pulangAbs-akhirAbs;
  return menit>0&&menit<=720?menit:0; // batas wajar 12 jam, di atas itu cek koreksi absensi
};
const pulangLebihAwalMenit=(sh:any,clockOut?:string)=>{
  if(shiftOff(sh))return 0;
  const pulang=menitDariJam(clockOut),awal=menitDariJam(sh?.start),akhir=menitDariJam(sh?.end);
  if(pulang==null||awal==null||akhir==null)return 0;
  const akhirAbs=akhir<=awal?akhir+1440:akhir;
  let pulangAbs=pulang; if(pulangAbs<awal)pulangAbs+=1440;
  const m=akhirAbs-pulangAbs;
  return m>0&&m<=1440?m:0;
};
const labelPulangAwal=(d:any)=>d?.earlyClockOut
  ?`Pulang lebih awal ${d.earlyMinutes} menit · shift ${d.shiftName||'-'} ${d.shiftStart||'-'}–${d.shiftEnd||'-'} · clock out ${d.clockOut||'-'} · alasan: ${d.earlyReason||'-'}`:'';
const toleransiTelatMenit=(settings:any)=>{if(settings?.toleransiTelatMenit==null)return 5;const n=Number(settings.toleransiTelatMenit);
  return Number.isFinite(n)?Math.min(240,Math.max(0,Math.round(n))):5};
const menitPotonganTelat=(sh:any,clockIn:string|undefined,toleransi:number)=>{
  const m=telatDariAwalShift(sh,clockIn);return m>toleransi?m:0};
const formatDurasiMenit=(m:number)=>m>0?Math.floor(m/60)+'j '+String(m%60).padStart(2,'0')+'m':'-';
// BPJS (simulasi, bukan hitungan resmi) dasarnya HANYA gaji pokok;
// tunjangan tidak masuk dasar. Kesehatan total 5%: karyawan 1% memotong
// gaji, perusahaan 4% hanya informasi di slip dan tidak memotong gaji.
// Plafon dasar Kesehatan Rp12 jt. JHT karyawan 2%, Jaminan Pensiun
// karyawan 1% (plafon Rp10.547.400). Bila Super Admin memilih komponen
// ditanggung perusahaan, bagian karyawan tidak dipotong dan iuran
// perusahaan Kesehatan menjadi 5% (4% + bagian karyawan 1%).
const hitungBpjsKaryawan=(gajiPokok:number,opsi:any={})=>{
  const dasar=Math.max(0,Number(gajiPokok)||0);
  const dasarKes=Math.min(dasar,12000000);
  const kes=opsi.biayaBpjsKes==='Ditanggung perusahaan'?0:Math.round(dasarKes*0.01);
  const kesPerusahaan=Math.round(dasarKes*(opsi.biayaBpjsKes==='Ditanggung perusahaan'?0.05:0.04));
  const jht=opsi.biayaJht==='Ditanggung perusahaan'?0:Math.round(dasar*0.02);
  const jp=opsi.biayaPensiun==='Ditanggung perusahaan'?0:Math.round(Math.min(dasar,10547400)*0.01);
  return {dasar,kes,kesPerusahaan,jht,jp,total:kes+jht+jp};
};
const sudahResign=(e:Emp)=>!!e.resignDate||e.status==='Resign';
// Cuti tahunan: 0 sebelum genap 1 tahun; tahun genap prorata bulan genap-Des
// inklusif, aktif tepat tanggal genap; Januari berikutnya normal 12.
// Sisa tahun berjalan tidak carry-over sampai HR memutuskan lain.
const tanggalGenapSatuTahun=(join?:string)=>{const m=String(join||'').match(/^(\d{4})-(\d{2})-(\d{2})$/);if(!m)return '';
 const y=+m[1]+1,mo=+m[2],d=Math.min(+m[3],new Date(y,mo,0).getDate());
 return y+'-'+String(mo).padStart(2,'0')+'-'+String(d).padStart(2,'0')};
const kuotaCutiTahunan=(join:string|undefined,year:number,annual=12)=>{const m=String(join||'').match(/^(\d{4})-(\d{2})/);if(!m)return annual;
 const ay=+m[1]+1;return year<ay?0:year===ay?Math.min(annual,13-(+m[2])):annual};
const infoCutiTahunan=(emp:any,reqs:any[]=[],leaveTx:any[]=[],date=today(),annual=12)=>{
 const year=Number(String(date).slice(0,4)),kuota=kuotaCutiTahunan(emp?.join,year,annual),genap=tanggalGenapSatuTahun(emp?.join);
 const aktif=!genap||date>=genap;
 const terpakai=reqs.filter(r=>r.empId===emp?.id&&r.status==='Disetujui'&&(r.policy||(r.kind==='Cuti'?'Cuti Tahunan':''))==='Cuti Tahunan')
  .reduce((total,r)=>{let cur=new Date(r.date+'T00:00:00');const end=new Date((r.endDate||r.date)+'T00:00:00');let n=0;
   while(cur<=end){if(cur.getFullYear()===year)n++;cur.setDate(cur.getDate()+1)}return total+n},0);
 const penyesuaian=leaveTx.filter(t=>t.empId===emp?.id&&t.policy==='Cuti Tahunan'&&String(t.end||t.start||'').startsWith(String(year))&&!String(t.id).startsWith('req-'))
  .reduce((a,t)=>a+(Number(t.amount)||0),0);
 return {kuota,terpakai,penyesuaian,sisa:aktif?Math.max(0,kuota-terpakai+penyesuaian):0,aktif,genap,year};
};
// Onboarding = karyawan aktif (baru masuk). Offboarding = khusus karyawan
// resign. Checklist terhubung ke data karyawan yang sama: karyawan baru
// otomatis masuk Onboarding, karyawan yang diproses Resign otomatis masuk
// Offboarding, dan yang diaktifkan kembali keluar dari Offboarding.
type JenisChecklist='onboarding'|'offboarding';
const CHECKLIST_KARYAWAN:Record<JenisChecklist,{key:string;label:string;desc:string}[]> = {
 onboarding:[
  {key:'data',label:'Data karyawan & dokumen lengkap',desc:'Identitas, kontak, dan dokumen pendukung sudah diperiksa.'},
  {key:'akun',label:'Akun login dibuat / undangan aktivasi terkirim',desc:'User membuat kata sandi sendiri lewat tautan aktivasi.'},
  {key:'shift',label:'Shift & jadwal ditetapkan',desc:'Jam masuk/pulang dan toleransi telat sudah sesuai.'},
  {key:'atasan',label:'Atasan & jalur approval ditentukan',desc:'Pengajuan diteruskan ke jabatan/Super Admin yang benar.'},
  {key:'orientasi',label:'Orientasi & aturan perusahaan',desc:'Absensi radius GPS, cuti, lembur, dan tata tertib dijelaskan.'},
  {key:'aset',label:'Aset / seragam / APD diserahkan',desc:'Barang perusahaan yang diterima karyawan dicatat.'},
  {key:'bpjs',label:'BPJS & data penggajian dilengkapi',desc:'Kelengkapan dicek; nominal gaji/pajak hanya Super Admin.'},
 ],
 offboarding:[
  {key:'resign',label:'Tanggal & alasan resign tercatat',desc:'Sesuai data Resign, bukan Hapus karyawan.'},
  {key:'serah',label:'Serah terima pekerjaan selesai',desc:'Tugas, file, dan tanggung jawab dialihkan.'},
  {key:'aset',label:'Aset / seragam / APD dikembalikan',desc:'Semua barang perusahaan sudah kembali / dicatat kekurangannya.'},
  {key:'akun',label:'Akun login dinonaktifkan',desc:'Akses ESS karyawan resign sudah dicabut.'},
  {key:'gaji',label:'Gaji terakhir & BPJS dicek Super Admin',desc:'Perhitungan akhir diperiksa sebelum dibayarkan.'},
  {key:'dokumen',label:'Surat / dokumen keluar diterbitkan',desc:'Dokumen yang menjadi hak karyawan sudah disiapkan.'},
  {key:'arsip',label:'Data & riwayat diarsipkan',desc:'Data tetap tersimpan di Data Resign, tidak dihapus.'},
 ],
};
const kunciChecklist=(empId:number,kind:JenisChecklist)=>empId+':'+kind;
const progresChecklist=(checks:any,empId:number,kind:JenisChecklist)=>{
 const items=CHECKLIST_KARYAWAN[kind];
 const done=items.filter(i=>checks?.[kunciChecklist(empId,kind)]?.items?.[i.key]).length;
 return {done,total:items.length,pct:items.length?Math.round(done/items.length*100):0,
  status:done===0?'Belum mulai':done===items.length?'Selesai':'Berlangsung'};
};

const DEPTS=['Produksi','Cutting','QC','Gudang','PPIC','HR & GA','Keuangan','Ekspor-Impor'];
const SHIFT_AWAL:Shift[]=[{id:1,name:'Pagi',start:'07:00',end:'15:00',grace:10},{id:2,name:'Siang',start:'15:00',end:'23:00',grace:10},{id:3,name:'Malam',start:'23:00',end:'07:00',grace:10},{id:4,name:'Kantor',start:'08:00',end:'17:00',grace:15},SHIFT_OFF];
const today=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Jakarta'}).format(new Date());
function load<T>(k:string,fallback:T):T{try{const v=localStorage.getItem('lockin-'+k);return v?JSON.parse(v):fallback}catch{return fallback}}
// Data contoh HANYA untuk mode lokal/GitHub Pages agar presentasi tidak mulai
// dari layar kosong: Rezi (Super Admin), Redo (Admin), dan 5 karyawan dummy.
// Semua akun contoh sudah Aktif (tidak perlu aktivasi email) dengan kata sandi
// contoh yang ditampilkan di layar masuk. Absensi dan pengajuan sengaja kosong.
// Server/VPS tidak diisi data ini: production tetap mulai kosong dan Super
// Admin pertama dibuat lewat setup + SETUP_TOKEN.
const KATA_SANDI_CONTOH='lockin123';
const HASH_KATA_SANDI_CONTOH='34be7df3d760a4a47943d08a3129a6bd41dd518628da91140e6edfa3166d712b';
const KARYAWAN_CONTOH:Emp[]=[
 {id:1,nik:'JWN0000',name:'Rezi Palifta Nadaredo',dept:'HR & GA',level:'Manajer',status:'Tetap',gender:'Laki-laki',shift:'Kantor',join:'2026-05-01',leaveBalance:0,email:'rezi@contoh.id',position:'Super Admin'},
 {id:2,nik:'JWN0001',name:'Redo',dept:'HR & GA',level:'Staf',status:'Tetap',gender:'',shift:'Kantor',join:'2026-05-01',leaveBalance:0,email:'redo@contoh.id',position:'Admin'},
 {id:3,nik:'JWN0002',name:'Andi Pratama',dept:'Produksi',level:'Operator',status:'Tetap',gender:'Laki-laki',shift:'Pagi',join:'2026-01-05',leaveBalance:0,email:'andi.pratama@contoh.id',position:'Operator Produksi'},
 {id:4,nik:'JWN0003',name:'Budi Santoso',dept:'Cutting',level:'Operator',status:'Kontrak',gender:'Laki-laki',shift:'Pagi',join:'2026-02-02',leaveBalance:0,email:'budi.santoso@contoh.id',position:'Operator Cutting'},
 {id:5,nik:'JWN0004',name:'Citra Lestari',dept:'QC',level:'Staf',status:'Tetap',gender:'Perempuan',shift:'Siang',join:'2026-03-02',leaveBalance:0,email:'citra.lestari@contoh.id',position:'Staf QC'},
 {id:6,nik:'JWN0005',name:'Dewi Anggraini',dept:'Gudang',level:'Staf',status:'Percobaan',gender:'Perempuan',shift:'Pagi',join:'2026-06-01',leaveBalance:0,email:'dewi.anggraini@contoh.id',position:'Staf Gudang'},
 {id:7,nik:'JWN0006',name:'Eko Prasetyo',dept:'PPIC',level:'Pemimpin',status:'Tetap',gender:'Laki-laki',shift:'Kantor',join:'2026-01-12',leaveBalance:0,email:'eko.prasetyo@contoh.id',position:'Pemimpin PPIC'},
];
const AKUN_CONTOH=KARYAWAN_CONTOH.map((e,i)=>({id:101+i,name:e.name,email:e.email,
  role:i===0?'super_admin':i===1?'admin':'karyawan',employee_id:e.id,employee_name:e.name,
  employee_code:e.nik,status:'Aktif',passwordHash:HASH_KATA_SANDI_CONTOH,
  activated_at:'2026-12-29T00:00:00.000Z'}));
const hostContoh=(()=>{try{const h=location.hostname.toLowerCase();
  return h.endsWith('.github.io')||h==='localhost'||h==='127.0.0.1'||location.protocol==='file:'||
    new URLSearchParams(location.search).has('demo')}catch{return false}})();
// Migrasi sekali ke data contoh lokal. Ini mengganti data lokal lama di
// browser presentasi (termasuk akun setup percobaan) agar Rezi/Redo/5 dummy
// langsung tampil. Tombol "Kosongkan data lokal" tetap bisa mengosongkannya
// lagi tanpa data contoh muncul kembali.
const VERSI_DATA_LOCKIN='contoh-rezi-redo-1';
try{if(hostContoh&&localStorage.getItem('lockin-versi-data')!==VERSI_DATA_LOCKIN){
  const settingsLama=localStorage.getItem('lockin-settings');
  Object.keys(localStorage).filter(k=>k.startsWith('lockin-')).forEach(k=>localStorage.removeItem(k));
  if(settingsLama)localStorage.setItem('lockin-settings',settingsLama);
  localStorage.setItem('lockin-emps',JSON.stringify(KARYAWAN_CONTOH));
  localStorage.setItem('lockin-accounts',JSON.stringify(AKUN_CONTOH));
  localStorage.setItem('lockin-atts','[]');
  localStorage.setItem('lockin-reqs','[]');
  localStorage.setItem('lockin-shifts',JSON.stringify(SHIFT_AWAL));
  localStorage.setItem('lockin-employeeCodeNext',String(KARYAWAN_CONTOH.length));
  localStorage.setItem('lockin-versi-data',VERSI_DATA_LOCKIN);}}catch{}
// ID karyawan Lockin selalu JWN + angka mulai 0: JWN0000, JWN0001, …
// Form tambah mengisinya otomatis, tetapi Super Admin/Admin boleh mengeditnya
// sebelum simpan dan saat edit data. Nomor hanya boleh dipakai bila benar-benar
// kosong: karyawan aktif maupun resign yang datanya masih tersimpan tetap
// mengunci nomornya. Setelah data dihapus, nomor kosong boleh dipakai lagi.
// ID sumber impor disimpan di sourceId agar impor ulang file yang sama
// memperbarui orang yang sama, bukan membuat duplikat.
const formatIdKaryawan=(n:number)=>'JWN'+String(Math.max(0,Math.floor(n))).padStart(4,'0');
const nomorIdKaryawan=(v:any)=>{const m=String(v||'').replace(/\s+/g,'').toUpperCase().match(/^JWN(\d+)$/);if(!m)return null;const n=Number(m[1]);return Number.isSafeInteger(n)?n:null};
const normalisasiIdKaryawan=(v:any)=>{const n=nomorIdKaryawan(v);return n==null?null:formatIdKaryawan(n)};
const validasiIdKaryawan=(v:any,daftar:any[]=[],abaikanId?:number)=>{
  const nik=normalisasiIdKaryawan(v);
  if(!nik)return{error:'Format ID karyawan harus JWN diikuti angka, contoh JWN0007.'};
  const bentrok=daftar.find((e:any)=>Number(e?.id)!==Number(abaikanId)&&normalisasiIdKaryawan(e?.nik)===nik);
  if(bentrok)return{error:`ID karyawan ${nik} sudah dipakai oleh ${bentrok.name||'karyawan lain'}${bentrok.status==='Resign'||bentrok.resignDate?' (data resign masih tersimpan)':''}. Pilih nomor JWN yang kosong.`};
  return{nik};
};
const nomorIdBerikutnya=(daftar:any[]=[],mulai=0)=>Math.max(0,Math.floor(mulai)||0,
  ...daftar.map((e:any)=>{const n=nomorIdKaryawan(e?.nik);return n==null?0:n+1}));
const bacaNomorIdBerikutnya=()=>{try{return Math.max(0,Math.floor(Number(localStorage.getItem('lockin-employeeCodeNext')||0))||0)}catch{return 0}};
const simpanNomorIdBerikutnya=(n:number)=>{try{localStorage.setItem('lockin-employeeCodeNext',String(Math.max(0,Math.floor(n))))}catch{}};
function migrasiIdKaryawanLokal(){
  try{
    const emps=load<any[]>('emps',[]); if(!Array.isArray(emps))return;
    const akun=load<any[]>('accounts',[]);
    const peringkat=new Map<any,number>();
    (Array.isArray(akun)?akun:[]).forEach((a:any)=>{const r=a?.role==='super_admin'?0:a?.role==='admin'?1:a?.role==='karyawan'?2:3;
      if(a?.employee_id!=null&&(!peringkat.has(a.employee_id)||r<peringkat.get(a.employee_id)!))peringkat.set(a.employee_id,r)});
    const urutan=emps.map((e:any,i:number)=>({e,i})).sort((a,b)=>
      ((peringkat.get(a.e?.id)??3)-(peringkat.get(b.e?.id)??3))||a.i-b.i);
    let berikut=nomorIdBerikutnya(emps,bacaNomorIdBerikutnya());
    const terpakai=new Set<string>(); const pertahankan=new Set<any>();
    for(const {e} of urutan){const n=nomorIdKaryawan(e?.nik);const kode=n==null?'':formatIdKaryawan(n);
      if(kode&&e.nik===kode&&!terpakai.has(kode)){terpakai.add(kode);pertahankan.add(e)}}
    const petaLama=new Map<string,string>(); const lamaAmbigu=new Set<string>(); let berubah=false;
    for(const {e} of urutan){
      if(pertahankan.has(e))continue;
      const lama=String(e?.nik||'').trim(); const baru=formatIdKaryawan(berikut++);
      if(lama&&!e.sourceId)e.sourceId=lama;
      e.nik=baru; berubah=true;
      if(lama){const k=lama.toUpperCase(); if(petaLama.has(k)&&petaLama.get(k)!==baru)lamaAmbigu.add(k); else petaLama.set(k,baru)}
    }
    berikut=Math.max(berikut,nomorIdBerikutnya(emps,0));
    if(berubah){
      localStorage.setItem('lockin-emps',JSON.stringify(emps));
      if(Array.isArray(akun)){akun.forEach((a:any)=>{const e=emps.find((x:any)=>x.id===a?.employee_id);if(e)a.employee_code=e.nik});
        localStorage.setItem('lockin-accounts',JSON.stringify(akun))}
      // Snapshot laporan lama mengikuti ID baru bila pemetaannya tidak ambigu.
      ['attendanceSnapshot','overtimeSnapshot'].forEach(k=>{const snap=load<any>(k,null);
        if(snap?.rows&&Array.isArray(snap.rows)){snap.rows.forEach((r:any)=>{const kunci=String(r?.employeeId||'').toUpperCase();
          if(petaLama.has(kunci)&&!lamaAmbigu.has(kunci))r.employeeId=petaLama.get(kunci)});
          localStorage.setItem('lockin-'+k,JSON.stringify(snap))}});
    }
    simpanNomorIdBerikutnya(berikut);
  }catch{}
}
migrasiIdKaryawanLokal();
const distM=jarakMeter;
const hashDemo=async(v:string)=>{const b=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(v));return [...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,'0')).join('')};
const tokenAktivasiAwal=()=>{const m=location.hash.match(/^#\/(aktivasi|reset)\?token=([^&]+)/);return m?{purpose:m[1],token:decodeURIComponent(m[2])}:null};
const SPONSOR=[
 {nama:'zeerp',tag:'ERP Garmen',judul:'Produksi, inventori & PPIC dalam satu dashboard',cta:'Buka zeerp',url:'https://rezipn.github.io/zeerp/',cls:'spZeerp',metrik:'LIVE EFF 86%',bars:[42,68,55,86,72]},
 {nama:'ZeeCRM',tag:'CRM Demo',judul:'Kelola pelanggan & pipeline penjualan lebih rapi',cta:'Buka ZeeCRM',url:'https://rezipn.github.io/zeecrm/',cls:'spCrm',metrik:'Pipeline aktif',bars:[30,52,44,70,62]},
 {nama:'Codekita',tag:'Web-to-Print',judul:'Katalog & pemesanan cetak online untuk bisnis Anda',cta:'Buka Codekita',url:'https://rezipn.github.io/gajahprint/',cls:'spCode',metrik:'Semarang · Solo',bars:[58,40,76,52,84]},
 {nama:'lp-codekita',tag:'Landing Page',judul:'Katalog produk + tombol WhatsApp siap jualan',cta:'Buka lp-codekita',url:'https://rezipn.github.io/lp-codekita/',cls:'spLp',metrik:'59 produk contoh',bars:[36,62,50,80,66]},
 {nama:'Porto Rezi',tag:'Portofolio',judul:'Lihat karya & sistem yang sudah dibangun Rezi',cta:'Buka portofolio',url:'https://rezipn.github.io/porto-rezi/',cls:'spPorto',metrik:'Selected works',bars:[48,74,60,90,70]},
];
const initials=(n:string)=>n.split(' ').map(x=>x[0]).slice(0,2).join('').toUpperCase();
const Avatar=({user,cls=''}:{user:any;cls?:string})=>user?.photo
  ?<img className={'avatar avatarImg '+cls} src={user.photo} alt={'Foto profil '+user.name}/>
  :<span className={'avatar '+cls}>{initials(user?.name||'?')}</span>;
// Peta radius GPS: Leaflet + tile OpenStreetMap (ringan, dimuat lazy hanya
// saat peta tampil). Lingkaran radius & pin akurat menurut koordinat.
// Tile provider: demo memakai tile.openstreetmap.org (kebijakan OSM: hanya
// pemakaian ringan, bukan untuk aplikasi terdistribusi/berat). Untuk produksi
// ~400 karyawan di domain sendiri, isi VITE_MAP_TILE_URL dengan CARTO Voyager
// berkunci gratis (komersial gratis s.d. 1 jt tile/bulan; estimasi Lockin
// ±125–250 rb tile/bulan) atau provider/self-host lain. Atribusi wajib tampil.
const TILE_URL=(import.meta as any).env?.VITE_MAP_TILE_URL||'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const TILE_ATTRIBUTION=(import.meta as any).env?.VITE_MAP_TILE_ATTRIBUTION||'&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors';
function PetaRadius({lat,lng,radius,gps,gpsLabel='Posisi GPS',editable,onPick,height=320}:{lat:number;lng:number;radius:number;gps?:any;gpsLabel?:string;editable?:boolean;onPick?:(lat:number,lng:number)=>void;height?:number}){
  const wadah=useRef<HTMLDivElement>(null);
  const petaRef=useRef<any>(null);
  const layerRef=useRef<any>(null);
  const pickRef=useRef(onPick); pickRef.current=onPick;
  const editableRef=useRef(editable); editableRef.current=editable;
  const [gagal,setGagal]=useState(false);
  // Inisialisasi sekali; Leaflet + CSS-nya chunk terpisah (lazy).
  useEffect(()=>{let hidup=true;
    (async()=>{try{
      const L=(await import('leaflet')).default;
      await import('leaflet/dist/leaflet.css');
      if(!hidup||!wadah.current||petaRef.current)return;
      const map=L.map(wadah.current,{zoomControl:true,scrollWheelZoom:false,attributionControl:true}).setView([lat,lng],17);
      map.attributionControl.setPrefix(false);
      L.tileLayer(TILE_URL,{maxZoom:19,attribution:TILE_ATTRIBUTION,detectRetina:false,updateWhenIdle:true,keepBuffer:1}).addTo(map);
      map.on('click',(e:any)=>{if(editableRef.current&&pickRef.current)pickRef.current(Number(e.latlng.lat.toFixed(6)),Number(e.latlng.lng.toFixed(6)))});
      petaRef.current={L,map};layerRef.current=L.layerGroup().addTo(map);
      gambar();
    }catch(err){ console.error('Peta Leaflet gagal dimuat',err); if(hidup)setGagal(true); }})();
    return ()=>{hidup=false;if(petaRef.current){petaRef.current.map.remove();petaRef.current=null;layerRef.current=null}};
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[]);
  const gambar=()=>{
    const ctx=petaRef.current;if(!ctx||!layerRef.current)return;
    const {L,map}=ctx;const layer=layerRef.current;layer.clearLayers();
    const kantor=L.latLng(lat,lng);
    const lingkaran=L.circle(kantor,{radius,color:'#12a150',weight:2.5,dashArray:'8 6',fillColor:'#12a150',fillOpacity:.14}).addTo(layer);
    const pin=L.divIcon({className:'petaPinIcon',html:'<span class="petaPinBentuk"><i></i></span><b>Kantor</b>',iconSize:[64,54],iconAnchor:[32,46]});
    L.marker(kantor,{icon:pin,keyboard:false}).addTo(layer);
    let batas=kantor.toBounds(Math.max(60,radius*2));
    if(gps&&isFinite(gps.lat)&&isFinite(gps.lng)){
      const posisi=L.latLng(gps.lat,gps.lng);
      if(gps.acc)L.circle(posisi,{radius:gps.acc,color:'#0b5cad',weight:1,fillColor:'#0b5cad',fillOpacity:.12}).addTo(layer);
      L.circleMarker(posisi,{radius:8,color:'#fff',weight:3,fillColor:'#0b5cad',fillOpacity:1}).addTo(layer)
        .bindTooltip(gpsLabel+(gps.dist!=null?` · ${gps.dist} m dari titik hasil`:''),{direction:'top',offset:[0,-10]});
      batas=batas.extend(posisi);
    }
    map.invalidateSize();map.fitBounds(batas,{padding:[36,36],maxZoom:17,animate:false});setTimeout(()=>{if(petaRef.current){map.invalidateSize();map.fitBounds(batas,{padding:[36,36],maxZoom:17,animate:false})}},450);
  };
  useEffect(()=>{gambar();/* eslint-disable-next-line */},[lat,lng,radius,gps?.lat,gps?.lng,gps?.acc,gps?.dist]);
  return <div className="petaWrap">
    <div ref={wadah} className={'petaLeaflet'+(editable?' editable':'')} style={{height}} role="img"
      aria-label={`Peta OpenStreetMap radius GPS ${radius} meter dari kantor${editable?', klik peta untuk memindah titik kantor':''}`}>
      {gagal&&<div className="petaGagal">Peta belum bisa dimuat (koneksi/tile). Koordinat kantor {lat.toFixed(5)}, {lng.toFixed(5)} · radius {radius} m.</div>}
    </div>
    <div className="petaLegend"><span><em className="dot" style={{background:'#06231f'}}/>Kantor</span><span><em className="dot" style={{background:'#12a150'}}/>Radius {radius} m</span>{gps&&<span><em className="dot" style={{background:'#0b5cad'}}/>{gpsLabel}{gps.dist!=null?` · ${gps.dist} m`:''}</span>}{editable&&<span>Klik peta untuk memindah titik kantor</span>}</div>
  </div>;
}
const ICONS:Record<string,string>={home:'M3 11l9-8 9 8v10a1 1 0 0 1-1 1h-5v-7h-6v7H4a1 1 0 0 1-1-1z',user:'M12 12a5 5 0 1 0 0-10 5 5 0 0 0 0 10zm0 2c-5 0-9 2.5-9 6v2h18v-2c0-3.5-4-6-9-6z',users:'M8 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm8 0a4 4 0 1 0-1.5-7.7M2 21v-2c0-3 2.7-5 6-5s6 2 6 5v2M16 14.3c3 .4 6 2.2 6 4.7v2',flag:'M5 21V4h11l-2 4 2 4H5',clock:'M12 21a9 9 0 1 1 0-18 9 9 0 0 1 0 18zm0-13v5l3 2',calendar:'M4 6h16v15H4zM4 10h16M8 3v4M16 3v4',check:'M4 12l5 5L20 6',report:'M6 3h9l4 4v14H6zM9 13h6M9 17h6M15 3v4h4',wallet:'M3 7h18v12H3zM3 7l3-3h12l3 3M16 13h2',pay:'M4 5h16v14H4zM4 10h16M7 15h4',task:'M5 4h14v17H5zM9 12l2 2 4-4',building:'M5 21V4h10v17M15 10h4v11M3 21h18M8 8h2M8 12h2M8 16h2',apps:'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',link:'M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1.5 1.5M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7L12.5 18.5',gear:'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zm7-3a7 7 0 0 1-.1 1.2l2 1.6-2 3.4-2.4-1a7 7 0 0 1-2 1.2L14 21h-4l-.5-2.6a7 7 0 0 1-2-1.2l-2.4 1-2-3.4 2-1.6A7 7 0 0 1 5 12a7 7 0 0 1 .1-1.2l-2-1.6 2-3.4 2.4 1a7 7 0 0 1 2-1.2L10 3h4l.5 2.6a7 7 0 0 1 2 1.2l2.4-1 2 3.4-2 1.6c.07.4.1.8.1 1.2z',plus:'M12 5v14M5 12h14',search:'M11 5a6 6 0 1 0 0 12 6 6 0 0 0 0-12zm5 11l5 5',bell:'M18 16H6c1.5-1.5 2-3 2-6a4 4 0 0 1 8 0c0 3 .5 4.5 2 6zm-8 4a2.5 2.5 0 0 0 4 0',grid:'M5 5h.01M12 5h.01M19 5h.01M5 12h.01M12 12h.01M19 12h.01M5 19h.01M12 19h.01M19 19h.01',sparkle:'M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9z',swap:'M7 8h13l-3-3M17 16H4l3 3',mail:'M3 6h18v12H3zM3 7l9 6 9-6',trash:'M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14M10 11v6M14 11v6',eye:'M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12zm10 3a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',help:'M12 21a9 9 0 1 1 0-18 9 9 0 0 1 0 18zm-1-6h.01M9.5 9a2.5 2.5 0 1 1 3.4 2.3c-.8.3-.9 1-.9 1.7',logout:'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9',external:'M14 4h6v6M20 4L11 13M9 5H5a1 1 0 0 0-1 1v13a1 1 0 0 0 1 1h13a1 1 0 0 0 1-1v-4',menu:'M4 7h16M4 12h16M4 17h16',chevR:'M9 6l6 6-6 6',chevD:'M6 9l6 6 6-6',chart:'M4 20V10M10 20V4M16 20v-8M22 20H2',form:'M6 3h12v18H6zM9 8h6M9 12h6M9 16h4',book:'M5 4h13v16H5zM5 4v16M9 8h6',play:'M7 5l12 7-12 7z',info:'M12 21a9 9 0 1 1 0-18 9 9 0 0 1 0 18zm0-13h.01M12 11v5',warn:'M12 3L2.5 20h19zM12 10v4M12 17.5h.01',dots:'M12 5h.01M12 12h.01M12 19h.01',arrowR:'M4 12h15M13 6l6 6-6 6',x:'M6 6l12 12M18 6L6 18',minus:'M5 12h14',chevL:'M15 6l-6 6 6 6',camera:'M4 8h3l2-3h6l2 3h3v11H4zM12 16a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z',target:'M12 21a9 9 0 1 1 0-18 9 9 0 0 1 0 18zm0-5a4 4 0 1 1 0-8 4 4 0 0 1 0 8zm0-3.5h.01',folder:'M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',filter:'M4 5h16l-6 7v5l-4 2v-7z',pin:'M12 21s-7-5.5-7-11a7 7 0 0 1 14 0c0 5.5-7 11-7 11zm0-8.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z'};
const Icon=({n,size=20}:{n:string;size?:number})=>n==='grid'?<svg className="ic" width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">{[5,12,19].map(y=>[5,12,19].map(x=><circle key={x+'-'+y} cx={x} cy={y} r="1.9"/>))}</svg>:<svg className="ic" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={ICONS[n]||ICONS.apps}/></svg>;

/* Skeleton transisi menu: bentuk shell Lockin (topbar, sidebar, banner,
   kartu, tabel) + spinner. Hanya tampil selama pergantian menu singkat. */
type SkeletonVariant='dashboard'|'table'|'form'|'profile'|'cards';
const LABEL_VIEW:Record<View,string>={home:'Beranda',profile:'Profil Karyawan',employees:'Daftar Karyawan',onboarding:'Onboarding',offboarding:'Offboarding',addEmployee:'Tambah Karyawan',transfer:'Pindah Karyawan',resignation:'Pengunduran Diri',prorate:'Prorata',ptkp:'Status PTKP',attendance:'Absensi',timeoff:'Cuti',overtime:'Lembur',calendar:'Kalender',liveness:'Liveness',shift:'Penjadwal',approval:'Persetujuan',recap:'Laporan Waktu',payroll:'Penggajian',company:'Info Perusahaan',settings:'Pengaturan',inbox:'Inbox',account:'Pengaturan Akun'};
const variantSkeleton=(v:View):SkeletonVariant=>v==='home'?'dashboard':v==='profile'?'profile':['settings','account','company','addEmployee'].includes(v)?'form':['calendar','shift','liveness'].includes(v)?'cards':'table';
function SkeletonHalaman({label,variant,leaving}:{label:string;variant:SkeletonVariant;leaving?:boolean}){
  const bar=(cls='')=><span className={'skelBar '+cls} aria-hidden="true"/>;
  const spinner=(cls='')=><span className={'skelSpinner '+cls} aria-hidden="true"/>;
  return <div className={'pageSkeleton variant-'+variant+(leaving?' leaving':'')} role="status" aria-live="polite" aria-label={'Memuat '+label}>
    <div className="skelTopbar" aria-hidden="true">
      <span className="skelLogo"/>{bar('w150')}{bar('w72 hideMobile')}
      <span className="skelTopRight">{bar('w110 hideMobile')}<i/><i/><i/><i className="wide"/></span>
    </div>
    <div className="skelBody" aria-hidden="true">
      <aside className="skelSidebar">
        {[62,78,54,84,68,76,58,82,66].map((w,i)=><span className="skelSideRow" key={i}><i/>{bar('w'+w)}</span>)}
        <span className="skelSideSep"/>
        {[70,56,80].map((w,i)=><span className="skelSideRow" key={'b'+i}><i/>{bar('w'+w)}</span>)}
      </aside>
      <section className="skelContent">
        <div className="skelBanner">{bar('w58p')}{bar('w72')}</div>
        <div className="skelTitleRow"><div>{bar('title')}{bar('w220')}</div>{bar('button')}</div>
        {variant==='dashboard'&&<>
          <div className="skelHero"><div>{bar('title')}{bar('w240')}<span className="skelPills">{bar('pill')}{bar('pill')}{bar('pill')}</span></div><span className="skelHeroArt"/></div>
          <div className="skelGrid4">{[0,1,2,3].map(i=><div className="skelCard stat" key={i}>{bar('w62')}{bar('num')}{bar('w84')}</div>)}</div>
          <div className="skelGrid3">
            <div className="skelCard">{bar('w110')}{[0,1,2,3].map(i=><span className="skelListRow" key={i}><i/>{bar(i%2?'w68':'w82')}</span>)}</div>
            <div className="skelCard skelCenter">{bar('w150')}{spinner()}</div>
            <div className="skelCard skelCenter">{bar('w110')}{spinner('small')}</div>
          </div>
        </>}
        {variant==='table'&&<>
          <div className="skelGrid4">{[0,1,2,3].map(i=><div className="skelCard stat" key={i}>{bar('w72')}{bar('num')}</div>)}</div>
          <div className="skelCard skelTableCard">
            <div className="skelToolbar">{bar('search')}{bar('button')}{bar('button')}</div>
            <div className="skelTableHead">{[18,14,16,12,18,10].map((w,i)=><span key={i} style={{width:w+'%'}}>{bar('full')}</span>)}</div>
            {[0,1,2,3,4].map(r=><div className="skelTableRow" key={r}><i className="skelAvatar"/>{[24,16,14,18,12].map((w,i)=><span key={i} style={{width:w+'%'}}>{bar('full')}</span>)}</div>)}
            {spinner('tableSpinner')}
          </div>
        </>}
        {variant==='form'&&<div className="skelFormGrid">
          <div className="skelCard">{bar('w150')}{[0,1,2,3].map(i=><span className="skelField" key={i}>{bar('w110')}{bar('input')}</span>)}</div>
          <div className="skelCard skelCenter">{bar('w130')}{spinner()}{bar('w180')}</div>
        </div>}
        {variant==='profile'&&<div className="skelProfileGrid">
          <div className="skelCard skelProfileSide"><span className="skelProfileAvatar"/>{bar('w150')}{bar('w110')}{[0,1,2,3,4].map(i=><span className="skelListRow" key={i}><i/>{bar(i%2?'w62':'w78')}</span>)}</div>
          <div className="skelCard">{bar('title')}{[0,1,2,3,4].map(i=><span className="skelField" key={i}>{bar('w130')}{bar('input')}</span>)}{spinner('cornerSpinner')}</div>
        </div>}
        {variant==='cards'&&<>
          <div className="skelGrid3">{[0,1,2].map(i=><div className="skelCard tall" key={i}>{bar('w110')}{bar('num')}{bar('w84')}{bar('w68')}</div>)}</div>
          <div className="skelCard skelCenter wideCenter">{spinner()}{bar('w220')}</div>
        </>}
      </section>
    </div>
    <div className="skelBottomNav" aria-hidden="true">{[0,1,2,3,4].map(i=><span key={i}><i/>{bar('w42')}</span>)}</div>
    <div className="skelStatus" aria-hidden="true">{spinner('statusSpinner')}<span>Memuat {label}…</span></div>
  </div>;
}

/* ===== Kontrol custom: dropdown, jam, tanggal, bulan =====
   Menggantikan <PilihCustom> dan input time/date/month native yang kaku.
   API meniru elemen aslinya (name/value/defaultValue/onChange e.target.value)
   supaya semua form lama tetap jalan, termasuk FormData lewat hidden input. */
type KontrolProps={children?:any;name?:string;value?:any;defaultValue?:any;onChange?:(e:any)=>void;className?:string;disabled?:boolean;required?:boolean;min?:string;max?:string;[k:string]:any};
const teksAnak=(n:any):string=>{
  if(n==null||typeof n==='boolean')return '';
  if(typeof n==='string'||typeof n==='number')return String(n);
  if(Array.isArray(n))return n.map(teksAnak).join('');
  if(isValidElement(n))return teksAnak((n.props as any).children);
  return '';
};
const opsiDariAnak=(children:any):{value:string;label:string;className?:string}[]=>{
  const out:{value:string;label:string;className?:string}[]=[];
  const jalan=(n:any)=>{
    Children.forEach(n,(c:any)=>{
      if(!isValidElement(c))return;
      if(c.type==='option'){const label=teksAnak((c.props as any).children).trim();
        out.push({value:String((c.props as any).value??label),label,className:(c.props as any).className});}
      else jalan((c.props as any).children);
    });
  };
  jalan(children);return out;
};
function usePopover(){
  const [open,setOpen]=useState(false);
  const [pos,setPos]=useState<any>(null);
  const wrapRef=useRef<HTMLDivElement>(null);
  const buka=()=>{
    const r=wrapRef.current?.getBoundingClientRect();
    if(r){const lebar=Math.max(r.width,220);
      const keAtas=window.innerHeight-r.bottom<340&&r.top>340;
      setPos({left:Math.max(8,Math.min(r.left,window.innerWidth-lebar-8)),width:lebar,
        ...(keAtas?{bottom:window.innerHeight-r.top+6}:{top:r.bottom+6})});}
    setOpen(true);
  };
  useEffect(()=>{
    if(!open)return;
    const klik=(e:MouseEvent)=>{if(wrapRef.current&&!wrapRef.current.contains(e.target as Node))setOpen(false)};
    const esc=(e:KeyboardEvent)=>{if(e.key==='Escape')setOpen(false)};
    const gulir=(e:Event)=>{const t=e.target as HTMLElement;
      if(t&&t.closest&&t.closest('.customPop'))return;setOpen(false)};
    document.addEventListener('mousedown',klik);
    document.addEventListener('keydown',esc);
    window.addEventListener('scroll',gulir,true);
    window.addEventListener('resize',gulir);
    return ()=>{document.removeEventListener('mousedown',klik);
      document.removeEventListener('keydown',esc);
      window.removeEventListener('scroll',gulir,true);
      window.removeEventListener('resize',gulir)};
  },[open]);
  return{open,setOpen,pos,wrapRef,buka,toggle:()=>open?setOpen(false):buka()};
}
const pisahProps=(props:any)=>{
  const data:any={};const sisa:any={};
  Object.entries(props).forEach(([k,v])=>{if(k.startsWith('data-'))data[k]=v;else sisa[k]=v});
  return{data,sisa};
};
function PilihCustom(props:KontrolProps){
  const{children,name,value,defaultValue,onChange,className,disabled,required}=props;
  const{data}=pisahProps(props);
  const opsi=useMemo(()=>opsiDariAnak(children),[children]);
  const terkendali=value!==undefined;
  const[nilaiDalam,setNilaiDalam]=useState(()=>String(defaultValue??opsi[0]?.value??''));
  const nilai=String(terkendali?value:nilaiDalam);
  const[cari,setCari]=useState('');
  const{open,setOpen,pos,wrapRef,toggle}=usePopover();
  const terpilih=opsi.find(o=>o.value===nilai);
  const tampil=cari?opsi.filter(o=>o.label.toLowerCase().includes(cari.toLowerCase())):opsi;
  const pilih=(v:string)=>{
    if(!terkendali)setNilaiDalam(v);
    setOpen(false);setCari('');
    if(wrapRef.current)bersihkanSalah(wrapRef.current.querySelector('.customTrigger') as HTMLElement);
    onChange?.({target:{value:v,name},currentTarget:{value:v,name}});
  };
  return <div ref={wrapRef} className={'customField '+(className||'')}>
    {name&&<input type="hidden" name={name} value={nilai}/>}
    <button type="button" {...data} disabled={disabled} aria-haspopup="listbox" aria-expanded={open}
      aria-label={props['aria-label']} aria-required={required||undefined}
      className={'customTrigger'+(open?' open':'')+(!terpilih?' placeholder':'')+(terpilih?.className?' '+terpilih.className:'')}
      onClick={e=>{e.preventDefault();if(!disabled)toggle()}}>
      <span className="customTriggerText">{terpilih?terpilih.label:'Pilih…'}</span>
      <span className="customChev"><Icon n="chevD" size={16}/></span>
    </button>
    {open&&<div className="customPop" role="listbox" style={pos||undefined}>
      {opsi.length>8&&<div className="customSearch"><Icon n="search" size={15}/>
        <input autoFocus value={cari} placeholder="Cari…" aria-label="Cari pilihan"
          onClick={e=>e.stopPropagation()} onChange={e=>setCari(e.target.value)}/></div>}
      <div className="customList">
        {tampil.map(o=><button key={o.value+'|'+o.label} type="button" role="option" aria-selected={o.value===nilai}
          className={'customOption'+(o.value===nilai?' selected':'')+(o.className?' '+o.className:'')}
          onClick={e=>{e.preventDefault();e.stopPropagation();pilih(o.value)}}>
          <span>{o.label}</span>{o.value===nilai&&<Icon n="check" size={16}/>}</button>)}
        {!tampil.length&&<p className="customEmpty">Tidak ada pilihan yang cocok.</p>}
      </div>
    </div>}
  </div>;
}
function JamCustom(props:KontrolProps){
  const{name,value,defaultValue,onChange,className,disabled,required}=props;
  const{data}=pisahProps(props);
  const terkendali=value!==undefined;
  const[nilaiDalam,setNilaiDalam]=useState(()=>String(defaultValue??''));
  const nilai=String(terkendali?value:nilaiDalam);
  const{open,setOpen,pos,wrapRef,toggle}=usePopover();
  const[jam,menit]=nilai?nilai.split(':'):[null,null];
  const atur=(v:string)=>{
    if(!terkendali)setNilaiDalam(v);
    if(wrapRef.current)bersihkanSalah(wrapRef.current.querySelector('.customTrigger') as HTMLElement);
    onChange?.({target:{value:v,name},currentTarget:{value:v,name}});
  };
  const pilihJam=(j:number)=>atur(String(j).padStart(2,'0')+':'+(menit??'00'));
  const pilihMenit=(m:number)=>{atur((jam??'00')+':'+String(m).padStart(2,'0'));setOpen(false)};
  const sekarang=()=>{const d=new Date();atur(String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0'));setOpen(false)};
  return <div ref={wrapRef} className={'customField '+(className||'')}>
    {name&&<input type="hidden" name={name} value={nilai}/>}
    <button type="button" {...data} disabled={disabled} aria-haspopup="dialog" aria-expanded={open}
      aria-label={props['aria-label']} aria-required={required||undefined}
      className={'customTrigger'+(open?' open':'')+(!nilai?' placeholder':'')}
      onClick={e=>{e.preventDefault();if(!disabled)toggle()}}>
      <span className="customTriggerText">{nilai||'--:--'}</span>
      <span className="customChev"><Icon n="clock" size={17}/></span>
    </button>
    {open&&<div className="customPop customPopJam" style={pos?{...pos,width:Math.max(pos.width,240)}:undefined}>
      <div className="jamKolomWrap">
        <div className="jamKolom"><small>Jam</small><div className="jamList">
          {Array.from({length:24},(_,j)=><button key={j} type="button"
            className={'jamItem'+(jam===String(j).padStart(2,'0')?' selected':'')}
            ref={jam===String(j).padStart(2,'0')?(el:any)=>{if(el&&el.parentElement)el.parentElement.scrollTop=el.offsetTop-90}:undefined}
            onClick={e=>{e.preventDefault();e.stopPropagation();pilihJam(j)}}>{String(j).padStart(2,'0')}</button>)}
        </div></div>
        <div className="jamKolom"><small>Menit</small><div className="jamList">
          {Array.from({length:60},(_,m)=><button key={m} type="button"
            className={'jamItem'+(menit===String(m).padStart(2,'0')?' selected':'')}
            ref={menit===String(m).padStart(2,'0')?(el:any)=>{if(el&&el.parentElement)el.parentElement.scrollTop=el.offsetTop-90}:undefined}
            onClick={e=>{e.preventDefault();e.stopPropagation();pilihMenit(m)}}>{String(m).padStart(2,'0')}</button>)}
        </div></div>
      </div>
      <div className="customPopFoot">
        {!required&&<button type="button" className="link dangerLink" onClick={e=>{e.preventDefault();e.stopPropagation();atur('');setOpen(false)}}>Hapus</button>}
        <button type="button" className="link" onClick={e=>{e.preventDefault();e.stopPropagation();sekarang()}}>Sekarang</button>
      </div>
    </div>}
  </div>;
}
const NAMA_BULAN=['Januari','Februari','Maret','April','Mei','Juni','Juli','Agustus','September','Oktober','November','Desember'];
const NAMA_HARI=['Sen','Sel','Rab','Kam','Jum','Sab','Min'];
const isoTanggal=(y:number,m:number,d:number)=>y+'-'+String(m+1).padStart(2,'0')+'-'+String(d).padStart(2,'0');
const labelTanggal=(v:string)=>{
  if(!v)return '';
  const[y,m,d]=v.split('-').map(Number);
  return d+' '+NAMA_BULAN[(m||1)-1].slice(0,3)+' '+y;
};
function TanggalCustom(props:KontrolProps){
  const{name,value,defaultValue,onChange,className,disabled,required,min,max}=props;
  const{data}=pisahProps(props);
  const terkendali=value!==undefined;
  const[nilaiDalam,setNilaiDalam]=useState(()=>String(defaultValue??''));
  const nilai=String(terkendali?value:nilaiDalam);
  const{open,setOpen,pos,wrapRef,toggle,buka}=usePopover();
  const awal=nilai?nilai.split('-').map(Number):null;
  const[lihat,setLihat]=useState(()=>{const d=new Date();
    return{y:awal?awal[0]:d.getFullYear(),m:awal?awal[1]-1:d.getMonth()}});
  const[mode,setMode]=useState<'hari'|'bulan'|'tahun'>('hari');
  const atur=(v:string)=>{
    if(!terkendali)setNilaiDalam(v);
    if(wrapRef.current)bersihkanSalah(wrapRef.current.querySelector('.customTrigger') as HTMLElement);
    onChange?.({target:{value:v,name},currentTarget:{value:v,name}});
  };
  const geser=(dm:number)=>setLihat(s=>{const t=s.y*12+s.m+dm;return{y:Math.floor(t/12),m:((t%12)+12)%12}});
  const hariPertama=(new Date(lihat.y,lihat.m,1).getDay()+6)%7;
  const jumlahHari=new Date(lihat.y,lihat.m+1,0).getDate();
  const hariIni=(()=>{const d=new Date();return isoTanggal(d.getFullYear(),d.getMonth(),d.getDate())})();
  const sel=[];
  for(let i=0;i<hariPertama;i++)sel.push(null);
  for(let d=1;d<=jumlahHari;d++)sel.push(d);
  const tahunAwal=lihat.y-5;
  const bulanMati=(y:number,m:number)=>{
    const awalBulan=isoTanggal(y,m,1);
    const akhirBulan=isoTanggal(y,m,new Date(y,m+1,0).getDate());
    return !!((min&&akhirBulan<min)||(max&&awalBulan>max));
  };
  const tahunMati=(y:number)=>!!((min&&y<Number(min.slice(0,4)))||(max&&y>Number(max.slice(0,4))));
  const judul=mode==='hari'?NAMA_BULAN[lihat.m]+' '+lihat.y:mode==='bulan'?String(lihat.y):tahunAwal+' – '+(tahunAwal+11);
  const geserJudul=(arah:number)=>{
    if(mode==='hari')geser(arah);
    else if(mode==='bulan')setLihat(s=>({...s,y:s.y+arah}));
    else setLihat(s=>({...s,y:s.y+arah*12}));
  };
  return <div ref={wrapRef} className={'customField '+(className||'')}>
    {name&&<input type="hidden" name={name} value={nilai}/>}
    <button type="button" {...data} disabled={disabled} aria-haspopup="dialog" aria-expanded={open}
      aria-label={props['aria-label']} aria-required={required||undefined}
      className={'customTrigger'+(open?' open':'')+(!nilai?' placeholder':'')}
      onClick={e=>{e.preventDefault();if(disabled)return;
        if(!open){const a=nilai?nilai.split('-').map(Number):null;const d=new Date();
          setLihat({y:a?a[0]:d.getFullYear(),m:a?a[1]-1:d.getMonth()});setMode('hari');buka()}else setOpen(false)}}>
      <span className="customTriggerText">{nilai?labelTanggal(nilai):'Pilih tanggal'}</span>
      <span className="customChev"><Icon n="calendar" size={17}/></span>
    </button>
    {open&&<div className="customPop customPopTanggal" style={pos?{...pos,width:Math.min(Math.max(pos.width,300),340),left:Math.min(pos.left,window.innerWidth-348)}:undefined}>
      <div className="kalHead">
        <button type="button" aria-label={mode==='hari'?'Bulan sebelumnya':mode==='bulan'?'Tahun sebelumnya':'12 tahun sebelumnya'} onClick={e=>{e.preventDefault();e.stopPropagation();geserJudul(-1)}}><Icon n="chevL" size={16}/></button>
        {mode==='tahun'
          ?<b>{judul}</b>
          :<button type="button" className="kalJudulBtn" aria-label={mode==='hari'?'Pilih bulan dan tahun':'Pilih tahun'}
            onClick={e=>{e.preventDefault();e.stopPropagation();setMode(mode==='hari'?'bulan':'tahun')}}>
            <b>{judul}</b><Icon n="chevD" size={15}/>
          </button>}
        <button type="button" aria-label={mode==='hari'?'Bulan berikutnya':mode==='bulan'?'Tahun berikutnya':'12 tahun berikutnya'} onClick={e=>{e.preventDefault();e.stopPropagation();geserJudul(1)}}><Icon n="chevR" size={16}/></button>
      </div>
      {mode==='hari'&&<>
        <div className="kalGrid kalHari">{NAMA_HARI.map(h=><span key={h}>{h}</span>)}</div>
        <div className="kalGrid">
          {sel.map((d,i)=>{
            if(!d)return <span key={'k'+i}/>;
            const iso=isoTanggal(lihat.y,lihat.m,d);
            const mati=(min&&iso<min)||(max&&iso>max);
            return <button key={iso} type="button" disabled={!!mati}
              className={'kalHariBtn'+(iso===nilai?' selected':'')+(iso===hariIni?' hariIni':'')}
              onClick={e=>{e.preventDefault();e.stopPropagation();atur(iso);setOpen(false)}}>{d}</button>;
          })}
        </div>
      </>}
      {mode==='bulan'&&<div className="bulanGrid kalPilihGrid">
        {NAMA_BULAN.map((b,i)=><button key={b} type="button" disabled={bulanMati(lihat.y,i)}
          className={'bulanBtn'+(i===lihat.m?' selected':'')}
          onClick={e=>{e.preventDefault();e.stopPropagation();setLihat(s=>({...s,m:i}));setMode('hari')}}>{b.slice(0,3)}</button>)}
      </div>}
      {mode==='tahun'&&<div className="bulanGrid kalPilihGrid">
        {Array.from({length:12},(_,i)=>tahunAwal+i).map(y=><button key={y} type="button" disabled={tahunMati(y)}
          className={'bulanBtn'+(y===lihat.y?' selected':'')}
          onClick={e=>{e.preventDefault();e.stopPropagation();setLihat(s=>({...s,y}));setMode('bulan')}}>{y}</button>)}
      </div>}
      <div className="customPopFoot">
        {!required&&<button type="button" className="link dangerLink" onClick={e=>{e.preventDefault();e.stopPropagation();atur('');setOpen(false)}}>Hapus</button>}
        <button type="button" className="link" onClick={e=>{e.preventDefault();e.stopPropagation();atur(hariIni);setOpen(false)}}>Hari ini</button>
      </div>
    </div>}
  </div>;
}
function BulanCustom(props:KontrolProps){
  const{name,value,defaultValue,onChange,className,disabled,required}=props;
  const{data}=pisahProps(props);
  const terkendali=value!==undefined;
  const[nilaiDalam,setNilaiDalam]=useState(()=>String(defaultValue??''));
  const nilai=String(terkendali?value:nilaiDalam);
  const{open,setOpen,pos,wrapRef,toggle,buka}=usePopover();
  const[tahun,setTahun]=useState(()=>nilai?Number(nilai.split('-')[0]):new Date().getFullYear());
  const[mode,setMode]=useState<'bulan'|'tahun'>('bulan');
  const atur=(v:string)=>{
    if(!terkendali)setNilaiDalam(v);
    if(wrapRef.current)bersihkanSalah(wrapRef.current.querySelector('.customTrigger') as HTMLElement);
    onChange?.({target:{value:v,name},currentTarget:{value:v,name}});
  };
  const label=nilai?NAMA_BULAN[Number(nilai.split('-')[1])-1]+' '+nilai.split('-')[0]:'Pilih bulan';
  const tahunAwal=tahun-5;
  return <div ref={wrapRef} className={'customField '+(className||'')}>
    {name&&<input type="hidden" name={name} value={nilai}/>}
    <button type="button" {...data} disabled={disabled} aria-haspopup="dialog" aria-expanded={open}
      aria-label={props['aria-label']} aria-required={required||undefined}
      className={'customTrigger'+(open?' open':'')+(!nilai?' placeholder':'')}
      onClick={e=>{e.preventDefault();if(disabled)return;
        if(!open){setTahun(nilai?Number(nilai.split('-')[0]):new Date().getFullYear());setMode('bulan');buka()}else setOpen(false)}}>
      <span className="customTriggerText">{label}</span>
      <span className="customChev"><Icon n="calendar" size={17}/></span>
    </button>
    {open&&<div className="customPop customPopTanggal" style={pos?{...pos,width:Math.min(Math.max(pos.width,280),340),left:Math.min(pos.left,window.innerWidth-348)}:undefined}>
      <div className="kalHead">
        <button type="button" aria-label={mode==='bulan'?'Tahun sebelumnya':'12 tahun sebelumnya'} onClick={e=>{e.preventDefault();e.stopPropagation();setTahun(t=>t+(mode==='bulan'?-1:-12))}}><Icon n="chevL" size={16}/></button>
        {mode==='bulan'
          ?<button type="button" className="kalJudulBtn" aria-label="Pilih tahun"
            onClick={e=>{e.preventDefault();e.stopPropagation();setMode('tahun')}}>
            <b>{tahun}</b><Icon n="chevD" size={15}/>
          </button>
          :<b>{tahunAwal} – {tahunAwal+11}</b>}
        <button type="button" aria-label={mode==='bulan'?'Tahun berikutnya':'12 tahun berikutnya'} onClick={e=>{e.preventDefault();e.stopPropagation();setTahun(t=>t+(mode==='bulan'?1:12))}}><Icon n="chevR" size={16}/></button>
      </div>
      {mode==='bulan'
        ?<div className="bulanGrid">
          {NAMA_BULAN.map((b,i)=>{
            const v=tahun+'-'+String(i+1).padStart(2,'0');
            return <button key={b} type="button" className={'bulanBtn'+(v===nilai?' selected':'')}
              onClick={e=>{e.preventDefault();e.stopPropagation();atur(v);setOpen(false)}}>{b.slice(0,3)}</button>;
          })}
        </div>
        :<div className="bulanGrid kalPilihGrid">
          {Array.from({length:12},(_,i)=>tahunAwal+i).map(y=><button key={y} type="button"
            className={'bulanBtn'+(y===tahun?' selected':'')}
            onClick={e=>{e.preventDefault();e.stopPropagation();setTahun(y);setMode('bulan')}}>{y}</button>)}
        </div>}
    </div>}
  </div>;
}

// Input nominal Rupiah: tampil dengan pemisah ribuan titik saat mengetik
// (cth. 5.000.000), tetapi nilai yang disimpan/dikirim angka murni (5000000).
const formatRibuan=(v:any)=>{
  if(v===''||v===null||v===undefined)return '';
  const digit=String(v).replace(/\D/g,'').replace(/^0+(?=\d)/,'');
  return digit?Number(digit).toLocaleString('id-ID'):'0';
};
function NominalRupiah(props:any){
  const{value,onChangeValue,name,placeholder,required,disabled,className}=props;
  const{data}=pisahProps(props);
  const[teks,setTeks]=useState(()=>formatRibuan(value));
  const fokus=useRef(false);
  const inputRef=useRef<HTMLInputElement>(null);
  const kursorDigit=useRef<number|null>(null);
  useEffect(()=>{if(!fokus.current)setTeks(formatRibuan(value))},[value]);
  useEffect(()=>{
    if(kursorDigit.current===null||!inputRef.current||document.activeElement!==inputRef.current)return;
    let sisa=kursorDigit.current,pos=teks.length;
    for(let i=0;i<teks.length;i++){if(/\d/.test(teks[i])){if(sisa===0){pos=i;break}sisa--}if(sisa===0){pos=i+1;break}}
    if(sisa>0)pos=teks.length;
    try{inputRef.current.setSelectionRange(pos,pos)}catch{}
    kursorDigit.current=null;
  },[teks]);
  return <input ref={inputRef} {...data} name={name} type="text" inputMode="numeric" autoComplete="off"
    className={className} placeholder={placeholder} required={required} disabled={disabled}
    aria-label={props['aria-label']} value={teks}
    onFocus={e=>{fokus.current=true;if(teks==='0')e.currentTarget.select()}}
    onBlur={()=>{fokus.current=false;setTeks(formatRibuan(value))}}
    onChange={e=>{
      const mentah=e.target.value;
      const sebelum=mentah.slice(0,e.target.selectionStart??mentah.length);
      kursorDigit.current=(sebelum.match(/\d/g)||[]).length;
      const digit=mentah.replace(/\D/g,'').slice(0,15).replace(/^0+(?=\d)/,'');
      setTeks(digit?Number(digit).toLocaleString('id-ID'):'');
      onChangeValue?.(digit?Number(digit):0);
    }}/>;
}

const JENIS_CUTI=['Sakit Dengan Surat Dokter','Sakit Rawat Inap','Sakit Tanpa Surat Dokter','Cuti Tahunan','Cuti Menikah (special leave)','Cuti Menikahkan Anak (special leave)','Cuti Khitanan Anak (special leave)','Cuti Baptis Anak (special leave)','Cuti Istri Melahirkan atau Keguguran (special leave)','Cuti Keluarga Meninggal (special leave)','Cuti Anggota Keluarga Dalam Satu Rumah Meninggal (special leave)','Cuti Melahirkan','Cuti Haji / Umrah','Izin Khusus'];
const rpMobile=(n:number)=>'Rp'+Math.round(n||0).toLocaleString('id-ID');
function LampiranMobile({files,setFiles,max=5,say}:any){
  const pilih=async(list:FileList|null)=>{
    if(!list)return;
    const baru=[...files];
    for(const f of Array.from(list)){
      if(baru.length>=max){say('Maksimal '+max+' file.');break}
      if(f.size>2*1024*1024){say('File '+f.name+' melebihi 2 MB. Kompres dulu.');continue}
      const dataUrl=await new Promise<string>((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(String(r.result));r.onerror=reject;r.readAsDataURL(f)});
      baru.push({name:f.name,size:f.size,dataUrl});
    }
    setFiles(baru);
  };
  return <div className="reqAttach">
    <span>Lampiran</span>
    <div className="reqAttachGrid">
      {files.map((f:any,i:number)=><div className="reqFile" key={f.name+i}><Icon n="report" size={24}/><b>{f.name}</b><small>{Math.max(1,Math.round(f.size/1024))} KB</small><button type="button" aria-label={'Hapus '+f.name} onClick={()=>setFiles(files.filter((_:any,x:number)=>x!==i))}><Icon n="x" size={15}/></button></div>)}
      {files.length<max&&<label className="reqAttachAdd"><Icon n="plus" size={34}/><input type="file" multiple={max>1} hidden accept=".pdf,.jpg,.jpeg,.png,.xlsx,.xls,.docx,.doc,.csv,.txt,.ppt,.pptx" onChange={e=>pilih(e.target.files)}/></label>}
    </div>
    <p>Anda dapat mengunggah maksimal {max} file, dan harus berformat PDF, JPG, PNG, XLSX, XLS, JPEG, DOCX, DOC, CSV, TXT, PPT, dan PPTX maksimum 2 MB per file. Di VPS isi file tersimpan di server; mode lokal hanya nama file yang tercatat.</p>
  </div>;
}
function PengajuanMobileForm({kind,emps,shifts,ownEmp,dataChanges,onClose,onSubmit,say}:any){
  const [step,setStep]=useState(kind==='Perubahan data'?'list':'form');
  const [year,setYear]=useState(String(new Date().getFullYear()));
  const [files,setFiles]=useState<any[]>([]);
  const [items,setItems]=useState<any[]>([]);
  const [cutiPicker,setCutiPicker]=useState(false);
  const [cutiQ,setCutiQ]=useState('');
  const [d,setD]=useState<any>({policy:'',date:today(),endDate:today(),reason:'',description:'',delegate:'',shift:(shifts.find((x:any)=>!shiftOff(x))||shifts[0])?.name||'',otBefore:'',otBeforeBreak:'',otAfter:'',otAfterBreak:'',compensation:'Uang lembur',field:'Nomor telepon',oldValue:'',newValue:''});
  const set=(k:string,v:any)=>setD((s:any)=>({...s,[k]:v}));
  const total=items.reduce((a,x)=>a+(Number(x.amount)||0),0);
  const keMenit=(t:string)=>{const[a,b]=(t||'').split(':').map(Number);return (a||0)*60+(b||0)};
  const judul:any={Reimbursement:'Pengajuan reimburse',Cuti:'Pengajuan Cuti',Absensi:'Pengajuan presensi','Perubahan shift':'Pengajuan ganti shift',Lembur:'Pengajuan lembur','Perubahan data':'Ubah data'};
  const gagal=(form:any,name:string,msg:string)=>{tandaiSalahForm(form,name,msg);say(msg);return false};
  const kirim=async(e:any)=>{
    e.preventDefault();const form=e.currentTarget;
    const base={empId:ownEmp?.id,date:d.date,reason:d.reason||d.description||kind,attachment:files.length>0,attachments:files.map((f:any)=>({name:f.name,dataUrl:f.dataUrl}))};
    let payload:any=null;
    if(kind==='Reimbursement'){
      if(!d.policy)return gagal(form,'policy','Kebijakan reimburse wajib dipilih.');
      if(!items.length||total<=0)return gagal(form,'itemAmount','Tambahkan minimal satu item benefit dengan nominal.');
      if(items.some(x=>!x.name.trim()))return gagal(form,'itemName','Nama item benefit wajib diisi.');
      payload={...base,kind:'Reimbursement',policy:d.policy,reason:d.description||d.policy,detail:{items:items.map((x:any)=>({name:x.name,amount:Number(x.amount)||0})),total,files:files.map((f:any)=>f.name)}};
    }else if(kind==='Cuti'){
      if(!d.policy)return gagal(form,'policy','Jenis cuti wajib dipilih.');
      if(d.endDate<d.date)return gagal(form,'endDate','Tanggal akhir cuti tidak boleh sebelum tanggal mulai.');
      if(!d.reason.trim())return gagal(form,'reason','Alasan cuti wajib diisi.');
      const days=Math.max(1,Math.round((new Date(d.endDate).getTime()-new Date(d.date).getTime())/86400000)+1);
      payload={...base,kind:d.policy.startsWith('Sakit')?'Sakit':'Cuti',policy:d.policy,endDate:d.endDate,days,detail:{delegate:d.delegate,files:files.map((f:any)=>f.name)}};
    }else if(kind==='Absensi'){
      if(!d.reason.trim())return gagal(form,'reason','Alasan presensi wajib diisi.');
      payload={...base,kind:'Koreksi Absensi',detail:{files:files.map((f:any)=>f.name)}};
    }else if(kind==='Perubahan shift'){
      if(!d.shift)return gagal(form,'shift','Shift baru wajib dipilih.');
      if(!d.reason.trim())return gagal(form,'reason','Alasan ganti shift wajib diisi.');
      payload={...base,kind:'Ganti Shift',detail:{shiftBaru:d.shift,shiftLama:ownEmp?.shift}};
    }else if(kind==='Lembur'){
      // Durasi TIDAK diinput: otomatis dari clock out user setelah jam pulang.
      if(!d.reason.trim())return gagal(form,'reason','Alasan lembur wajib diisi.');
      payload={...base,kind:'Lembur',detail:{shift:d.shift,compensation:d.compensation,otomatisDariClockOut:true,files:files.map((f:any)=>f.name)}};
    }else if(kind==='Perubahan data'){
      if(!d.newValue.trim())return gagal(form,'newValue','Data baru wajib diisi.');
      if(!d.reason.trim())return gagal(form,'reason','Alasan perubahan data wajib diisi.');
      payload={...base,kind:'Perubahan Data',date:today(),detail:{field:d.field,oldValue:d.oldValue,newValue:d.newValue,files:files.map((f:any)=>f.name)}};
    }
    if(!payload)return;
    const ok=await onSubmit(payload);
    if(ok){if(kind==='Perubahan data')setStep('list');else onClose();}
  };
  const alasan=(label='Alasan',required=true)=><label className="reqLine"><span>{label}</span><textarea name="reason" required={required} maxLength={200} value={d.reason} onChange={e=>set('reason',e.target.value)} placeholder={'Tulis '+label.toLowerCase()}/><em>{d.reason.length}/200</em></label>;
  const tombol=(teks='Kirim')=><div className="reqActions"><button className="reqSubmit">{teks}</button><button type="button" className="reqCancel" onClick={onClose}>Batal</button></div>;
  if(kind==='Perubahan data'&&step==='list'){
    const rows=dataChanges.filter((x:any)=>String(x.date||'').startsWith(year));
    return <div className="reqOverlay" role="dialog" aria-modal="true" aria-label="Ubah data">
      <header className="reqHead plain"><button aria-label="Kembali" onClick={onClose}><Icon n="chevL" size={27}/></button><div><h1>Ubah data</h1><label className="reqYear"><PilihCustom value={year} onChange={(e:any)=>setYear(e.target.value)}>{[2027,2026,2025].map(y=><option key={y} value={y}>{y}</option>)}</PilihCustom></label></div><button aria-label="Filter perubahan data" onClick={()=>say('Filter tahun '+year+' aktif.')}><Icon n="filter" size={25}/></button></header>
      <main className="reqBody reqDataList">
        {rows.length===0?<section className="reqEmpty"><span className="reqFolder"><Icon n="folder" size={92}/><em>?</em></span><h2>Belum ada pengajuan perubahan data</h2><p>Semua pengajuan perubahan data akan tampil di sini.</p><small>MODE LOKAL</small></section>
        :rows.map((x:any)=><article className="reqDataRow" key={x.id}><span><b>{x.field}</b><small>{x.oldValue||'-'} → {x.newValue}</small><small>{labelTanggal(x.date)} · {x.reason}</small></span><em>{x.status}</em></article>)}
      </main>
      <footer className="reqFoot"><button className="reqSubmit" onClick={()=>setStep('form')}>Ajukan perubahan data</button></footer>
    </div>;
  }
  return <div className="reqOverlay" role="dialog" aria-modal="true" aria-label={judul[kind]}>
    <header className={'reqHead '+(kind==='Cuti'?'red':'plain')}><button aria-label="Kembali" onClick={kind==='Perubahan data'?()=>setStep('list'):onClose}><Icon n="chevL" size={27}/></button><h1>{kind==='Perubahan data'?'Ajukan perubahan data':judul[kind]}</h1><span/></header>
    <form className="reqBody" onSubmit={kirim}>
      <p className="reqDummy">Pengajuan untuk {ownEmp?.name||'kamu sendiri'}</p>
      {kind==='Reimbursement'&&<>
        <section className="reqCard">
          <label className="reqLine"><span>Kebijakan reimburse</span><PilihCustom name="policy" value={d.policy} onChange={(e:any)=>set('policy',e.target.value)}><option value="">Pilih kebijakan</option><option>Transportasi</option><option>Kesehatan</option><option>Komunikasi</option><option>Perjalanan dinas</option><option>Operasional kerja</option></PilihCustom></label>
          <label className="reqLine"><span>Tanggal transaksi<em>*</em></span><TanggalCustom name="date" value={d.date} onChange={(e:any)=>set('date',e.target.value)} required/></label>
          <LampiranMobile files={files} setFiles={setFiles} max={5} say={say}/>
          <label className="reqLine"><span>Deskripsi</span><textarea value={d.description} onChange={e=>set('description',e.target.value)} placeholder="Tulis deskripsi"/></label>
        </section>
        <section className="reqCard"><h2>Item benefit</h2><p>Tambahkan rincian benefit yang akan diajukan.</p>
          {items.map((x,i)=><div className="reqItem" key={i}>
            <input name="itemName" value={x.name} placeholder="Nama item" onChange={e=>setItems(items.map((y,j)=>j===i?{...y,name:e.target.value}:y))}/>
            <NominalRupiah name="itemAmount" value={x.amount} placeholder="Nominal (Rp)" onChangeValue={(v:number)=>setItems(items.map((y,j)=>j===i?{...y,amount:v}:y))}/>
            <button type="button" aria-label="Hapus item" onClick={()=>setItems(items.filter((_,j)=>j!==i))}><Icon n="trash" size={18}/></button>
          </div>)}
          <button type="button" className="reqAddItem" onClick={()=>setItems([...items,{name:'',amount:''}])}><Icon n="plus" size={22}/> Tambahkan item</button>
          <div className="reqTotal"><span>Total jumlah pengajuan</span><b>{rpMobile(total)}</b></div>
          {tombol('Kirim')}
        </section>
      </>}
      {kind==='Cuti'&&<section className="reqCard cutiCard">
        <div className="reqIconLine"><Icon n="building" size={24}/><button type="button" data-validasi="policy" className={d.policy?'':'placeholder'} onClick={()=>setCutiPicker(true)}><span>{d.policy||'Jenis cuti'}</span><Icon n="chevD" size={20}/></button><input type="hidden" name="policy" value={d.policy}/></div>
        <div className="reqIconLine"><Icon n="calendar" size={24}/><div className="reqDates"><label><span>Tanggal mulai</span><TanggalCustom name="date" value={d.date} onChange={(e:any)=>set('date',e.target.value)} required/></label><label><span>Tanggal selesai</span><TanggalCustom name="endDate" value={d.endDate} onChange={(e:any)=>set('endDate',e.target.value)} required/></label></div></div>
        <div className="reqIconLine top"><Icon n="form" size={24}/>{alasan('Alasan')}</div>
        <div className="reqIconLine"><Icon n="user" size={24}/><label className="reqLine"><span>Delegasi ke (opsional)</span><PilihCustom name="delegate" value={d.delegate} onChange={(e:any)=>set('delegate',e.target.value)}><option value="">Pilih rekan kerja</option>{emps.filter((e:any)=>e.id!==ownEmp?.id).map((e:any)=><option key={e.id} value={e.name}>{e.name} — {e.dept}</option>)}</PilihCustom><small>Delegasikan persetujuan kepada rekan kerja Anda</small></label></div>
        <div className="reqIconLine top"><Icon n="report" size={24}/><LampiranMobile files={files} setFiles={setFiles} max={5} say={say}/></div>
        {d.policy==='Cuti Tahunan'&&<p className="muted">{ownEmp?.cutiInfo&&!ownEmp.cutiInfo.aktif?<>Cuti tahunan belum aktif. Hak prorata <b>{ownEmp.cutiInfo.kuota} hari</b> aktif pada <b>{ownEmp.cutiInfo.genap}</b> (tanggal genap 1 tahun).</>:<>Sisa cuti tahunanmu: <b>{ownEmp?.leaveBalance??0} hari</b> dari kuota {ownEmp?.cutiInfo?.kuota??12} hari tahun ini. Saldo berkurang setelah disetujui; sisa tidak carry-over sampai ada keputusan HR.</>}</p>}
        <button className="reqSubmit cutiSubmit">Kirim pengajuan</button>
      </section>}
      {kind==='Absensi'&&<section className="reqCard">
        <label className="reqLine"><span>Tanggal presensi<em>*</em></span><TanggalCustom name="date" value={d.date} onChange={(e:any)=>set('date',e.target.value)} required/></label>
        {alasan('Alasan')}
        <LampiranMobile files={files} setFiles={setFiles} max={5} say={say}/>
        {tombol('Kirim')}
      </section>}
      {kind==='Perubahan shift'&&<section className="reqCard">
        <label className="reqLine"><span>Tanggal pengajuan<em>*</em></span><TanggalCustom name="date" value={d.date} onChange={(e:any)=>set('date',e.target.value)} required/></label>
        <label className="reqLine"><span>Shift saat ini</span><input value={namaShiftTampil(ownEmp?.shift)} disabled/></label>
        <label className="reqLine"><span>Shift baru</span><PilihCustom name="shift" value={d.shift} onChange={(e:any)=>set('shift',e.target.value)}>{opsiShift(shifts)}</PilihCustom></label>
        {alasan('Alasan')}
        {tombol('Kirim')}
      </section>}
      {kind==='Lembur'&&<>
        <section className="reqCard"><h2>Izin lembur</h2>
          <p className="muted">Durasi lembur <b>tidak diinput manual</b>. Setelah kamu clock out melewati jam pulang shift, durasinya terhitung otomatis sesuai jam clock out kamu. Admin juga tidak bisa menginput durasi lemburmu.</p>
          <label className="reqLine"><span>Tanggal lembur<em>*</em></span><TanggalCustom name="date" value={d.date} onChange={(e:any)=>set('date',e.target.value)} required/></label>
          <label className="reqLine"><span>Shift</span><PilihCustom name="shift" value={d.shift} onChange={(e:any)=>set('shift',e.target.value)}>{opsiShift(shifts,true)}</PilihCustom></label>
        </section>
        <section className="reqCard"><h2>Informasi tambahan</h2>
          <label className="reqLine"><span>Kompensasi</span><PilihCustom name="compensation" value={d.compensation} onChange={(e:any)=>set('compensation',e.target.value)}><option>Uang lembur</option><option>Cuti pengganti</option></PilihCustom></label>
          {alasan('Alasan')}
          <LampiranMobile files={files} setFiles={setFiles} max={5} say={say}/>
          {tombol('Kirim')}
        </section>
      </>}
      {kind==='Perubahan data'&&<section className="reqCard">
        <label className="reqLine"><span>Data yang diubah</span><PilihCustom name="field" value={d.field} onChange={(e:any)=>set('field',e.target.value)}><option>Nomor telepon</option><option>Email</option><option>Alamat domisili</option><option>Kontak darurat</option><option>Rekening bank</option><option>Status perkawinan</option></PilihCustom></label>
        <label className="reqLine"><span>Data lama</span><input name="oldValue" value={d.oldValue} onChange={e=>set('oldValue',e.target.value)} placeholder="Data lama (opsional)"/></label>
        <label className="reqLine"><span>Data baru<em>*</em></span><input name="newValue" required value={d.newValue} onChange={e=>set('newValue',e.target.value)} placeholder="Data baru"/></label>
        {alasan('Alasan')}
        <LampiranMobile files={files} setFiles={setFiles} max={5} say={say}/>
        {tombol('Kirim')}
      </section>}
    </form>
    {cutiPicker&&<div className="reqPicker" role="dialog" aria-modal="true" aria-label="Jenis cuti">
      <header><button aria-label="Tutup jenis cuti" onClick={()=>setCutiPicker(false)}><Icon n="x" size={28}/></button><h2>Jenis cuti</h2><span/></header>
      <label className="reqSearch"><Icon n="search" size={22}/><input autoFocus value={cutiQ} onChange={e=>setCutiQ(e.target.value)} placeholder="Cari..."/></label>
      <div className="reqPickerList">{JENIS_CUTI.filter(x=>x.toLowerCase().includes(cutiQ.toLowerCase())).map(x=><button type="button" key={x} onClick={()=>{set('policy',x);setCutiPicker(false)}}><span>{x}</span><em className={d.policy===x?'on':''}/></button>)}</div>
    </div>}
  </div>;
}

function EditAbsensiForm({modal,shifts,onSave,onClose,say}:any){
  const e=modal.emp;const ed=modal.ed||{};
  const awal={shift:modal.shiftNama,clockIn:modal.masuk?.time||'',clockOut:modal.pulang?.time||'',kemarin:!!ed.kemarin,timeOff:ed.timeOff||'',otBefore:ed.otBefore||'00:00',otBeforeBreak:ed.otBeforeBreak||'00:00',otAfter:ed.otAfter||'00:00',otAfterBreak:ed.otAfterBreak||'00:00'};
  const[d,setD]=useState<any>(awal);
  const set=(k:string,v:any)=>setD((s:any)=>({...s,[k]:v}));
  const keM=(t:string)=>{const[a,b]=(t||'').split(':').map(Number);return (a||0)*60+(b||0)};
  const off=shiftOff(d.shift);
  const pilihShift=(nama:string)=>setD((s:any)=>nama==='OFF'
    ?{...s,shift:'OFF',clockIn:'',clockOut:'',kemarin:false,timeOff:''}
    :{...s,shift:nama});
  const simpan=(ev:any)=>{
    ev.preventDefault();
    const baru=off?{...d,shift:'OFF',clockIn:'',clockOut:'',kemarin:false,timeOff:'',hapus:false}:{...d,hapus:false};
    if(!off&&!baru.timeOff&&!baru.clockIn&&!baru.clockOut){tandaiSalahForm(ev.currentTarget,'clockIn','Isi Clock In, atau pilih kebijakan cuti/izin.');return say('Isi Clock In atau pilih cuti/izin dulu.');}
    if(baru.clockIn&&baru.clockOut&&!baru.kemarin&&keM(baru.clockOut)<=keM(baru.clockIn)){tandaiSalahForm(ev.currentTarget,'clockOut','Clock Out harus setelah Clock In (atau centang clock in kemarin / shift malam).');return say('Clock Out harus setelah Clock In.');}
    // Durasi lembur tidak disimpan dari form ini: otomatis dari Clock Out.
    baru.otBefore='00:00';baru.otBeforeBreak='00:00';baru.otAfter='00:00';baru.otAfterBreak='00:00';
    onSave(baru,awal);
  };
  return <form className="attEditForm" onSubmit={simpan}>
    <div className="drawerHead"><h2>Edit Absensi — {e.name} ({e.nik})</h2>
    <p className="muted">Jam dapat diubah fleksibel oleh Super Admin & Admin. Setiap simpan tercatat di riwayat (audit log).</p></div>
    <div className="grid2 mini"><label>Tanggal<TanggalCustom value={modal.tanggal} disabled/></label>
    <label>Shift<PilihCustom name="shift" value={d.shift} onChange={(ev:any)=>pilihShift(ev.target.value)} required>{opsiShift(shifts)}</PilihCustom></label></div>
    {off&&<div className="banner offBanner" role="status"><b>OFF — Libur / ganti hari.</b><span>Tidak ada jam kerja pada tanggal ini. Karyawan tidak dihitung telat, alpha, atau lembur, dan clock in ditolak.</span></div>}
    <div className="attEditSection"><div className="attEditHead"><b>Absensi</b><button type="button" className="link dangerLink" onClick={()=>setD((s:any)=>({...s,clockIn:'',clockOut:'',kemarin:false}))}>Bersihkan</button></div>
      <label className="check"><input type="checkbox" name="kemarin" disabled={off} checked={d.kemarin} onChange={ev=>set('kemarin',ev.target.checked)}/> Clock in kemarin / shift malam (Clock Out boleh lewat tengah malam)</label>
      <div className="grid2 mini"><label>Clock In<JamCustom name="clockIn" disabled={off} value={d.clockIn} onChange={(ev:any)=>set('clockIn',ev.target.value)}/></label>
      <label>Clock Out<JamCustom name="clockOut" disabled={off} value={d.clockOut} onChange={(ev:any)=>set('clockOut',ev.target.value)}/></label></div>
    </div>
    <div className="attEditSection"><div className="attEditHead"><b>Cuti / Izin</b><button type="button" className="link dangerLink" onClick={()=>set('timeOff','')}>Bersihkan</button></div>
      <label>Kebijakan cuti / izin<PilihCustom name="timeOff" disabled={off} value={d.timeOff} onChange={(ev:any)=>set('timeOff',ev.target.value)}><option value="">— Tidak cuti —</option><option>Cuti Tahunan</option><option>Sakit Dengan Surat Dokter</option><option>Sakit Tanpa Surat Dokter</option><option>Cuti Melahirkan</option><option>Izin Khusus</option></PilihCustom></label>
    </div>
    <div className="attEditSection"><div className="attEditHead"><b>Lembur (otomatis)</b></div>
      <p className="muted">Durasi lembur <b>tidak diinput Admin/Super Admin</b>. Lembur terhitung otomatis dari <b>Clock Out user</b> setelah jam pulang shift{(()=>{const sh=shifts.find((x:any)=>x.name===d.shift);const m=lemburDariClockOut(sh,d.clockOut);
        return off?<> — <b>OFF tidak menghasilkan lembur</b></>:sh?<> ({sh.name} pulang {sh.end}){d.clockOut?<> — Clock Out {d.clockOut} = lembur <b>{formatDurasiMenit(m)}</b></>:' — isi Clock Out untuk melihat hitungannya'}</>:''})()}.</p>
    </div>
    <div className="row attEditActions drawerFoot"><button type="button" onClick={onClose}>Batal</button><button className="primary">Simpan perubahan</button></div>
  </form>;
}

export default function App(){
 const [user,setUser]=useState(()=>{const lama=load<any>('user',null);
   if(lama&&!lama.roleKey)lama.roleKey=lama.role==='Supervisor'?'admin':lama.role==='Karyawan'?'karyawan':'super_admin';
   if(lama)lama.role=ROLE_LABEL[lama.roleKey]||lama.role;
   return lama});
 const [view,setView]=useState<View>(()=>(new URLSearchParams(location.search).get('view') as View)||'home');
 const [navFx,setNavFx]=useState(0); const [navDir,setNavDir]=useState<'next'|'prev'>('next');
 const [navLoading,setNavLoading]=useState<{id:number;label:string;variant:SkeletonVariant;leaving?:boolean}|null>(null); const navLoadingRef=useRef(0); const navLoadingTimers=useRef<number[]>([]);
 const [emps,setEmps]=useState<Emp[]>(()=>load<Emp[]>('emps',hostContoh?KARYAWAN_CONTOH:[]));
 const [shifts,setShifts]=useState<Shift[]>(()=>pastikanShiftOff(load('shifts',SHIFT_AWAL)));
 const [rosterShifts,setRosterShifts]=useState<any>(()=>load('rosterShifts',{})); const [rosterDate,setRosterDate]=useState(today()); const [rosterSearch,setRosterSearch]=useState('');
 const [atts,setAtts]=useState<Att[]>(()=>load('atts',[]));
 const [reqs,setReqs]=useState<Req[]>(()=>load('reqs',[]));
 const [toast,setToast]=useState(''); const [modal,setModal]=useState<any>(null);
 const [query,setQuery]=useState(''); const [drawer,setDrawer]=useState(false); const [pop,setPop]=useState('');
 const [flyOpen,setFlyOpen]=useState(''); const [settingsTab,setSettingsTab]=useState('umum'); const [attTab,setAttTab]=useState('aktivitas'); const [attDate,setAttDate]=useState(today()); const [attQ,setAttQ]=useState(''); const [attLock,setAttLock]=useState(false); const [attSel,setAttSel]=useState<number[]>([]); const [attStatFilter,setAttStatFilter]=useState(''); const [attAksi,setAttAksi]=useState(0); const [attEdits,setAttEdits]=useState<any>(()=>load('attEdits',{})); const [attLog,setAttLog]=useState<any[]>(()=>load('attLog',[])); const [cutiTab,setCutiTab]=useState('pengajuan'); const [cutiYear,setCutiYear]=useState('2026'); const [cutiStatus,setCutiStatus]=useState('Semua status'); const [cutiQ,setCutiQ]=useState(''); const [cutiSel,setCutiSel]=useState<number[]>([]); const [cutiAksi,setCutiAksi]=useState(0); const [cutiFilter,setCutiFilter]=useState(false); const [cutiPolicy,setCutiPolicy]=useState('Semua kebijakan'); const [calMonth,setCalMonth]=useState(()=>{const d=new Date();return d.getFullYear()*12+d.getMonth()}); const [liveStep,setLiveStep]=useState(0); const [slide,setSlide]=useState(0); const [tilt,setTilt]=useState({x:0,y:0}); const [promoPause,setPromoPause]=useState(false); const [announceTab,setAnnounceTab]=useState('Pengumuman'); const [dashFilter,setDashFilter]=useState<{card:string;group:string;q:string}|null>(null); const [dashSel,setDashSel]=useState<Record<string,{cabang:string[];org:string[]}>>({}); const [inboxCat,setInboxCat]=useState('Kotak Masuk'); const [inboxQ,setInboxQ]=useState(''); const [inboxSel,setInboxSel]=useState<number[]>([]); const [inboxRead,setInboxRead]=useState<number[]>([]); const [inboxGone,setInboxGone]=useState<number[]>([]); const [inboxPage,setInboxPage]=useState(1); const [exportJobs,setExportJobs]=useState<any[]>(()=>load('exports',[])); const [reqSheet,setReqSheet]=useState(false); const [reqForm,setReqForm]=useState<string|null>(null); const [inboxTab,setInboxTab]=useState<'notif'|'approval'>('notif'); const [inboxApprovalCat,setInboxApprovalCat]=useState(''); const [inboxBanner,setInboxBanner]=useState(true); const [dataChanges,setDataChanges]=useState<any[]>(()=>load('dataChanges',[]));
 const [settings,setSettings]=useState(()=>{const tersimpan:any=load('settings',{});const lat=Number(tersimpan?.lat),lng=Number(tersimpan?.lng),radius=Number(tersimpan?.radius);
  return {company:'PT Jumpwin Sports Indonesia',gpsAccuracyMax:50,radiusStrict:true,selfie:true,gps:true,industry:'Manufaktur garmen',company_email:'',company_phone:'',address:'',npwp:'',signature:'',quota:'unlimited',toleransiTelatMenit:5,otpEmailEnabled:true,tarifLemburPerJam:25000,potonganTelatPerMenit:1000,cutiTahunanPerTahun:12,...tersimpan,
    lat:Number.isFinite(lat)&&lat>=-90&&lat<=90?lat:-6.9667,
    lng:Number.isFinite(lng)&&lng>=-180&&lng<=180?lng:110.4167,
    radius:Number.isFinite(radius)&&radius>=10&&radius<=5000?radius:200}});
 const [gps,setGps]=useState<any>(null); const [kalibrasiGps,setKalibrasiGps]=useState<any>(null); const [kalibrasiBusy,setKalibrasiBusy]=useState(false); const [kalibrasiProgres,setKalibrasiProgres]=useState(''); const [selfie,setSelfie]=useState(''); const [camOn,setCamOn]=useState(false); const [clockFlow,setClockFlow]=useState<any>(null); const [clockNote,setClockNote]=useState(''); const [clockBusy,setClockBusy]=useState(false); const [gpsBusy,setGpsBusy]=useState(false);
 const forceLocal=new URLSearchParams(location.search).has('lokal')||new URLSearchParams(location.search).has('demo');
 const [mode,setMode]=useState<Mode>(forceLocal?'lokal':'memeriksa');
 const [dbMode,setDbMode]=useState('');
 const [token,setToken]=useState(()=>localStorage.getItem('lockin-token')||'');
 const [apiError,setApiError]=useState('');
 const [recapApi,setRecapApi]=useState<any[]|null>(null);
 const [loginEmail,setLoginEmail]=useState(''); const [loginMode,setLoginMode]=useState<'email'|'employee'|'phone'|'sso'|'forgot'>('email'); const [loginId,setLoginId]=useState(''); const [loginPhone,setLoginPhone]=useState(''); const [loginSso,setLoginSso]=useState(''); const [showPw,setShowPw]=useState(false); const [captchaOk,setCaptchaOk]=useState(false); const [captchaToken,setCaptchaToken]=useState(''); const [captchaCfg,setCaptchaCfg]=useState<any>(null); const [loginLang,setLoginLang]=useState<'id'|'en'>('id'); const [loginInfo,setLoginInfo]=useState(''); const [loginBusy,setLoginBusy]=useState(false); const captchaRef=useRef<HTMLDivElement>(null);
 const [rute,setRute]=useState<any>(()=>load('rute',RUTE_AWAL));
 const [akunLogin,setAkunLogin]=useState<any[]>(()=>load('accounts',hostContoh?AKUN_CONTOH:[]));
 const [akunEmailSiap,setAkunEmailSiap]=useState<boolean|null>(null);
 const [akunPesan,setAkunPesan]=useState(''); const [akunTautanDemo,setAkunTautanDemo]=useState('');
 const [akunForm,setAkunForm]=useState({empId:0,email:'',emailDiubah:false,role:'karyawan'});
 const [aktivasi,setAktivasi]=useState<any>(()=>tokenAktivasiAwal());
 const [aktivasiPw,setAktivasiPw]=useState(''); const [aktivasiPw2,setAktivasiPw2]=useState(''); const [aktivasiBusy,setAktivasiBusy]=useState(false);
 const [profileTab,setProfileTab]=useState(()=>new URLSearchParams(location.search).get('tab')||'umum'); const [umumTab,setUmumTab]=useState(()=>new URLSearchParams(location.search).get('sub')||'pribadi'); const [waktuTab,setWaktuTab]=useState('cuti'); const [profilEmpId,setProfilEmpId]=useState(0); const [profileOpenGroup,setProfileOpenGroup]=useState(()=>{const t=new URLSearchParams(location.search).get('tab')||'umum';return ['umum','waktu','penggajian','keuangan','riwayat'].includes(t)?t:''});
 const [profAttMonth,setProfAttMonth]=useState(()=>today().slice(0,7)); const [profAttStatus,setProfAttStatus]=useState<string[]>([]); const [profAttStatusOpen,setProfAttStatusOpen]=useState(false); const [profAttSel,setProfAttSel]=useState<string[]>([]); const [profAttDetail,setProfAttDetail]=useState<any>(null); const [profAttAction,setProfAttAction]=useState(''); const [profAttRows,setProfAttRows]=useState(10); const [profAttPage,setProfAttPage]=useState(1); const [profAttShowMore,setProfAttShowMore]=useState(false);
 const [profOtMonth,setProfOtMonth]=useState(()=>today().slice(0,7)); const [profOtStatus,setProfOtStatus]=useState('Semua status');
 const [profShiftMonth,setProfShiftMonth]=useState(()=>today().slice(0,7)); const [profShiftStatus,setProfShiftStatus]=useState('Semua status');
 const [profFileTab,setProfFileTab]=useState('karyawan'); const [profFileCat,setProfFileCat]=useState('Semua kategori'); const [profFileQ,setProfFileQ]=useState(''); const [profFiles,setProfFiles]=useState<any[]>(()=>load('profileFiles',[]));
 const [profAssetCat,setProfAssetCat]=useState('Semua kategori aset'); const [profAssetQ,setProfAssetQ]=useState(''); const [profAssets,setProfAssets]=useState<any[]>(()=>load('profileAssets',[])); const [profAssetForm,setProfAssetForm]=useState(false);
 const [profHistQ,setProfHistQ]=useState('');
 const profilPertama=useRef(true);
 const [transfers,setTransfers]=useState<any[]>(()=>load('transfers',[]));
 const [lifecycleChecks,setLifecycleChecks]=useState<any>(()=>load('lifecycleChecks',{})); const [lifecycleEmpId,setLifecycleEmpId]=useState(0);
 const [saldoTab,setSaldoTab]=useState('ringkasan'); const [txAksi,setTxAksi]=useState(0); const [txQ,setTxQ]=useState(''); const [logJenis,setLogJenis]=useState('Semua jenis');
 const [leaveTx,setLeaveTx]=useState<any[]>(()=>load('leaveTx',[]));
 const [leaveBlocks,setLeaveBlocks]=useState<any[]>(()=>load('leaveBlocks',[])); const [holidays,setHolidays]=useState<any[]>(()=>load('holidays',[{id:'2026-12-25',date:'2026-12-25',name:'Hari Raya Natal',type:'national'},{id:'2027-01-01',date:'2027-01-01',name:'Tahun Baru',type:'national'}])); const [masterItems,setMasterItems]=useState<any[]>(()=>load('masterItems',[])); const [prorateRows,setProrateRows]=useState<any[]>(()=>load('prorateRows',[])); const [announcements,setAnnouncements]=useState<any[]>(()=>load('announcements',[])); const [configStatus,setConfigStatus]=useState<any>(null); const [profilVersi,setProfilVersi]=useState(0);
 const [payrollApi,setPayrollApi]=useState<any[]|null>(null);
 const [payrollTab,setPayrollTab]=useState(()=>new URLSearchParams(location.search).get('payrollTab')||'proses'); const [payrollReport,setPayrollReport]=useState(()=>new URLSearchParams(location.search).get('report')||'absensi');
 const [recapPeriod,setRecapPeriod]=useState(()=>new URLSearchParams(location.search).get('period')||today().slice(0,7));
 const [recapQ,setRecapQ]=useState(''); const [recapDept,setRecapDept]=useState('Semua departemen');
 const [recapPanel,setRecapPanel]=useState(''); const [recapPage,setRecapPage]=useState(1);
 const [imporAbsensi,setImporAbsensi]=useState<HasilBacaAbsensi|null>(null);
 const [snapshotAbsensi,setSnapshotAbsensi]=useState<any>(()=>load('attendanceSnapshot',null));
 const [lemburPeriod,setLemburPeriod]=useState(()=>new URLSearchParams(location.search).get('period')||today().slice(0,7));
 const [lemburQ,setLemburQ]=useState(''); const [lemburDept,setLemburDept]=useState('Semua organisasi');
 const [lemburPanel,setLemburPanel]=useState(''); const [lemburPage,setLemburPage]=useState(1);
 const [imporLembur,setImporLembur]=useState<HasilBacaLembur|null>(null);
 const [snapshotLembur,setSnapshotLembur]=useState<any>(()=>load('overtimeSnapshot',null));
 const [gajiPeriod,setGajiPeriod]=useState(()=>new URLSearchParams(location.search).get('period')||today().slice(0,7));
 const [gajiQ,setGajiQ]=useState(''); const [gajiDept,setGajiDept]=useState('Semua organisasi');
 const [gajiPanel,setGajiPanel]=useState(''); const [gajiPage,setGajiPage]=useState(1);
 const [imporGaji,setImporGaji]=useState<HasilBacaGaji|null>(null);
 // Snapshot rincian gaji SENGAJA hanya di memori sesi (tidak localStorage):
 // nominal gaji + nomor rekening tidak boleh menetap di browser demo.
 const [snapshotGaji,setSnapshotGaji]=useState<any>(null);
 const [loginPw,setLoginPw]=useState('');
 const [otpChallenge,setOtpChallenge]=useState<any>(null); const [otpDigits,setOtpDigits]=useState<string[]>(['','','','','','']);
 const [otpRemember,setOtpRemember]=useState(true); const [otpBusy,setOtpBusy]=useState(false); const [otpSeconds,setOtpSeconds]=useState(0);
 const [setupServer,setSetupServer]=useState<boolean|null>(null);
 const [setupForm,setSetupForm]=useState({name:'',email:'',nik:'JWN0000',phone:'',dept:'HR & GA',password:'',confirmation:'',setupToken:''});
 const [setupBusy,setSetupBusy]=useState(false); const [peranWizard,setPeranWizard]=useState('karyawan');
 const server=mode==='server';
 const modeLabel=server?(dbMode==='postgresql-ok'?'Terhubung VPS':'Server lokal (memori)'):'Mode lokal';
 const simpanSettingsLokal=(baru:any)=>{try{localStorage.setItem('lockin-settings',JSON.stringify(baru))}catch{}};
 // Jarak GPS SELALU dihitung ulang dari titik kantor aktif. Jangan memakai
 // gps.dist lama: setelah kalibrasi/manual pindah titik, jarak lama membuat
 // UI/clock-in terlihat "masih sama saja" padahal titik sudah berubah.
 const gpsTerkini=gps&&Number.isFinite(gps.lat)&&Number.isFinite(gps.lng)
   ?{...gps,dist:distM(settings.lat,settings.lng,gps.lat,gps.lng)}:gps;
 const gpsSangatTidakPresisi=!!gpsTerkini&&Number(gpsTerkini.acc)>1000;
 const peringatanGpsTidakPresisi=gpsSangatTidakPresisi
   ?`Perangkat/browser ini tidak memberi GPS presisi (akurasi ±${Number(gpsTerkini.acc).toLocaleString('id-ID')} m). Ini biasanya lokasi perkiraan PC/jaringan, bukan GPS HP. Buka Lockin dari HP, aktifkan Lokasi presisi, lalu ambil GPS ulang.`:'';
 const peringatanTitikLokal=!server
   ?'Mode lokal/Pages: titik kantor hanya tersimpan di browser ini. Kalibrasi di HP tidak mengubah titik di PC/browser lain.':'';
 const gpsDiLuarRadius=!!gpsTerkini&&(settings.radiusStrict===false?gpsTerkini.dist>settings.radius:gpsTerkini.dist+gpsTerkini.acc>settings.radius);
 const bisaJalanPintasKalibrasi=user?.roleKey==='super_admin'&&gpsDiLuarRadius&&!gpsSangatTidakPresisi;
 const videoRef=useRef<HTMLVideoElement>(null); const streamRef=useRef<MediaStream|null>(null);
 useEffect(()=>{if(mode==='lokal')localStorage.setItem('lockin-emps',JSON.stringify(emps))},[emps,mode]);
 useEffect(()=>{if(mode==='lokal')localStorage.setItem('lockin-shifts',JSON.stringify(shifts))},[shifts,mode]);
 useEffect(()=>{if(mode==='lokal')localStorage.setItem('lockin-rosterShifts',JSON.stringify(rosterShifts))},[rosterShifts,mode]);
 useEffect(()=>{if(mode==='lokal')localStorage.setItem('lockin-atts',JSON.stringify(atts))},[atts,mode]);
 useEffect(()=>{if(mode==='lokal')localStorage.setItem('lockin-reqs',JSON.stringify(reqs))},[reqs,mode]);
 useEffect(()=>{if(mode==='lokal')localStorage.setItem('lockin-settings',JSON.stringify(settings))},[settings,mode]);
 useEffect(()=>{if(mode==='lokal')localStorage.setItem('lockin-rute',JSON.stringify(rute))},[rute,mode]);
 useEffect(()=>{if(mode==='lokal')localStorage.setItem('lockin-accounts',JSON.stringify(akunLogin))},[akunLogin,mode]);
  useEffect(()=>{if(mode==='lokal')localStorage.setItem('lockin-dataChanges',JSON.stringify(dataChanges))},[dataChanges,mode]);
 useEffect(()=>{if(mode==='lokal')localStorage.setItem('lockin-transfers',JSON.stringify(transfers))},[transfers,mode]);
 useEffect(()=>{if(mode==='lokal')localStorage.setItem('lockin-lifecycleChecks',JSON.stringify(lifecycleChecks))},[lifecycleChecks,mode]);
 useEffect(()=>{if(mode==='lokal')localStorage.setItem('lockin-leaveTx',JSON.stringify(leaveTx))},[leaveTx,mode]);
  useEffect(()=>{if(mode==='lokal')localStorage.setItem('lockin-leaveBlocks',JSON.stringify(leaveBlocks))},[leaveBlocks,mode]);
 useEffect(()=>{if(mode==='lokal')localStorage.setItem('lockin-attEdits',JSON.stringify(attEdits))},[attEdits,mode]);
 useEffect(()=>{if(mode==='lokal')localStorage.setItem('lockin-attLog',JSON.stringify(attLog.slice(0,300)))},[attLog,mode]);
 useEffect(()=>{localStorage.setItem('lockin-user',JSON.stringify(user))},[user]);
 useEffect(()=>{try{localStorage.setItem('lockin-exports',JSON.stringify(exportJobs.filter((j:any)=>!j.sensitif).slice(0,10)))}catch{/* file ekspor besar: tetap di memori sesi ini */}},[exportJobs]);
 useEffect(()=>{try{if(snapshotAbsensi)localStorage.setItem('lockin-attendanceSnapshot',JSON.stringify(snapshotAbsensi));else localStorage.removeItem('lockin-attendanceSnapshot')}catch{/* snapshot besar: tetap di memori sesi ini */}},[snapshotAbsensi]);
 useEffect(()=>{try{if(snapshotLembur)localStorage.setItem('lockin-overtimeSnapshot',JSON.stringify(snapshotLembur));else localStorage.removeItem('lockin-overtimeSnapshot')}catch{/* snapshot besar: tetap di memori sesi ini */}},[snapshotLembur]);
 useEffect(()=>{if(token)localStorage.setItem('lockin-token',token);else localStorage.removeItem('lockin-token')},[token]);
 useEffect(()=>{if(mode==='lokal'){localStorage.setItem('lockin-holidays',JSON.stringify(holidays));localStorage.setItem('lockin-masterItems',JSON.stringify(masterItems));localStorage.setItem('lockin-prorateRows',JSON.stringify(prorateRows));localStorage.setItem('lockin-announcements',JSON.stringify(announcements))}},[holidays,masterItems,prorateRows,announcements,mode]);
 useEffect(()=>{if(promoPause||window.matchMedia('(prefers-reduced-motion: reduce)').matches)return;const t=setInterval(()=>setSlide(s=>(s+1)%SPONSOR.length),5000);return ()=>clearInterval(t)},[promoPause]);
 useEffect(()=>{if(!otpChallenge)return;const hitung=()=>{const akhir=Number(otpChallenge.resendAt||0);setOtpSeconds(Math.max(0,Math.ceil((akhir-Date.now())/1000)))};
   hitung();const t=setInterval(hitung,500);return ()=>clearInterval(t)},[otpChallenge]);
 useEffect(()=>{if(view!=='profile')return;if(profilPertama.current){profilPertama.current=false;return}
   if(window.innerWidth>900)return;const t=setTimeout(()=>document.querySelector('.profileMain')?.scrollIntoView({behavior:'smooth',block:'start'}),80);return ()=>clearTimeout(t)},[view,profileTab,umumTab,waktuTab]);
 // Ripple halus dari titik kursor/sentuhan untuk navigasi (sidebar, topbar, bottom nav)
 useEffect(()=>{if(window.matchMedia('(prefers-reduced-motion: reduce)').matches)return;
   const h=(e:PointerEvent)=>{const t=(e.target as HTMLElement).closest('.sidebar button,.topbar button,.bottomNav button') as HTMLElement|null;if(!t)return;
     const r=t.getBoundingClientRect();if(!r.width||!r.height)return;
     t.style.setProperty('--rx',(((e.clientX-r.left)/r.width)*100)+'%');
     t.style.setProperty('--ry',(((e.clientY-r.top)/r.height)*100)+'%');
     t.classList.remove('rippling');void t.offsetWidth;t.classList.add('rippling');
     window.setTimeout(()=>t.classList.remove('rippling'),620)};
   document.addEventListener('pointerdown',h);return ()=>document.removeEventListener('pointerdown',h)},[]);
 useEffect(()=>{
   let terakhirFokus=0;
   const invalid=(e:Event)=>{
     const el=e.target as FieldValidasi;
     if(!el||!('validity' in el)||el.type==='hidden')return;
     e.preventDefault();
     const sekarang=Date.now(),fokus=sekarang-terakhirFokus>650;
     if(fokus)terakhirFokus=sekarang;
     tandaiSalah(el,pesanField(el),fokus);
   };
   const berubah=(e:Event)=>{
     const el=e.target as FieldValidasi;
     if(el?.classList?.contains('fieldInvalid')&&fieldSudahBenar(el))bersihkanSalah(el);
   };
   // Form tanpa <form> (profil, prorata, dsb): tombol simpan/kirim dicek dulu.
   // Hanya field yang memang punya aturan (required/type/min/max/minLength)
   // yang menghalangi; field opsional kosong tetap boleh disimpan.
   const klikSimpan=(e:MouseEvent)=>{
     const btn=(e.target as HTMLElement).closest('button') as HTMLButtonElement|null;
     if(!btn||btn.disabled||btn.type==='submit')return;
     const teks=(btn.textContent||'').replace(/\s+/g,' ').trim();
     if(!/^(Simpan|Kirim|Terbitkan|Tetapkan|Tambah ke daftar|Proses( \d+)? pengunduran|Absen Masuk|Absen Pulang)/i.test(teks)&&!(teks==='Berikutnya'&&btn.closest('.wizardWrap')))return;
     if(/Tambah (anggota|kontak|shift|blokir)/i.test(teks))return;
     const wadah=btn.closest('form,.modal,.wizardForm,.personalWrap,.detailSection,.card,section') as HTMLElement|null;
     if(!wadah)return;
     const fields=[...wadah.querySelectorAll<FieldValidasi>('input,select,textarea')]
       .filter(el=>el.type!=='hidden'&&el.type!=='file'&&!el.disabled&&el.offsetParent!==null&&!el.checkValidity());
     if(!fields.length)return;
     e.preventDefault();e.stopPropagation();
     fields.forEach((el,i)=>tandaiSalah(el,pesanField(el),i===0));
   };
   document.addEventListener('invalid',invalid,true);
   document.addEventListener('input',berubah,true);
   document.addEventListener('change',berubah,true);
   document.addEventListener('click',klikSimpan,true);
   return ()=>{document.removeEventListener('invalid',invalid,true);
     document.removeEventListener('input',berubah,true);
     document.removeEventListener('change',berubah,true);
     document.removeEventListener('click',klikSimpan,true)};
 },[]);
 const say=(m:string)=>{setToast(m);setTimeout(()=>setToast(''),3200)};
 const roleKey=user?.roleKey||'super_admin'; const isSuper=roleKey==='super_admin'; const isAdmin=roleKey==='admin'; const isKaryawan=roleKey==='karyawan'; const bisaInput=isSuper||isAdmin;
 const catatAttLog=(empId:number,date:string,aksi:string,detail:string)=>setAttLog((prev:any[])=>[{id:Date.now()+Math.random(),empId,date,waktu:new Date().toISOString(),oleh:user?.name||roleKey,role:ROLE_LABEL[roleKey]||roleKey,aksi,detail},...prev].slice(0,300));
 const jalankanSkeleton=(label:string,variant:SkeletonVariant,aksi:()=>void)=>{
   if(window.matchMedia('(prefers-reduced-motion: reduce)').matches){aksi();return}
   navLoadingTimers.current.forEach(t=>window.clearTimeout(t));navLoadingTimers.current=[];
   const id=++navLoadingRef.current;
   setNavLoading({id,label,variant});
   // Dua frame: skeleton sempat terlukis, lalu konten tujuan dirender di
   // belakangnya. Overlay hilang segera setelah konten siap (total <0,3 dtk),
   // jadi ini penanda transisi nyata, bukan loading palsu yang ditahan lama.
   requestAnimationFrame(()=>requestAnimationFrame(()=>{
     if(navLoadingRef.current!==id)return;
     aksi();
     requestAnimationFrame(()=>{
       if(navLoadingRef.current!==id)return;
       navLoadingTimers.current.push(window.setTimeout(()=>{
         if(navLoadingRef.current!==id)return;
         setNavLoading(cur=>cur&&cur.id===id?{...cur,leaving:true}:cur);
         navLoadingTimers.current.push(window.setTimeout(()=>{
           if(navLoadingRef.current===id)setNavLoading(null);
         },95));
       },155));
     });
   }));
 };
 const gantiSubmenu=(label:string,aksi:()=>void)=>jalankanSkeleton(label,variantSkeleton(view),aksi);
 const go=(v:View,paksa=false)=>{
   setDrawer(false);setPop('');setFlyOpen('');
   if(v===view&&!paksa){window.scrollTo({top:0,behavior:'smooth'});return}
   const urutan:View[]=['home','profile','employees','onboarding','offboarding','addEmployee','transfer','resignation','prorate','ptkp','attendance','timeoff','overtime','calendar','liveness','shift','approval','recap','payroll','company','settings','inbox','account'];
   setNavDir(urutan.indexOf(v)>=urutan.indexOf(view)?'next':'prev');
   jalankanSkeleton(LABEL_VIEW[v],variantSkeleton(v),()=>{
     setNavFx(n=>n+1);setView(v);
     window.scrollTo({top:0,behavior:'auto'});
   });
 };
 const gagal=(e:any)=>{const m=e?.message||'Terjadi kesalahan. Coba lagi.';setApiError(m);say(m)};
 const simpanRecordServer=async(domain:string,key:string,empId:any,payload:any)=>{
   if(!server)return true;
   try{await api('/api/records/'+domain+'/'+encodeURIComponent(key),token,{method:'PUT',body:JSON.stringify({employee_id:empId??null,payload})});return true}
   catch(err){gagal(err);return false}};
 const hapusRecordServer=async(domain:string,key:string)=>{
   if(!server)return true;
   try{await api('/api/records/'+domain+'/'+encodeURIComponent(key),token,{method:'DELETE'});return true}
   catch(err){gagal(err);return false}};
 const shiftDariNama=(nama:any)=>pastikanShiftOff(shifts).find(x=>x.name===nama)||(String(nama||'').toUpperCase()==='OFF'?SHIFT_OFF:undefined);
 const namaShiftEfektif=(emp:any,date:string)=>attEdits[emp?.id+'|'+date]?.shift||rosterShifts[emp?.id+'|'+date]||emp?.shift||'Pagi';
 const shiftEfektif=(emp:any,date:string)=>shiftDariNama(namaShiftEfektif(emp,date))||SHIFT_OFF;
 const simpanRosterShift=async(emp:any,date:string,nama:string)=>{
   if(!bisaInput)return say('Hanya Super Admin/Admin yang bisa mengubah roster.');
   if(!shiftDariNama(nama))return say('Shift tidak ditemukan.');
   const kunci=emp.id+'|'+date;
   if(nama===emp.shift){
     if(!await hapusRecordServer('roster_shifts',emp.id+'_'+date))return false;
     setRosterShifts((lama:any)=>{const baru={...lama};delete baru[kunci];return baru});
   }else{
     if(!await simpanRecordServer('roster_shifts',emp.id+'_'+date,emp.id,{empId:emp.id,date,shift:nama}))return false;
     setRosterShifts((lama:any)=>({...lama,[kunci]:nama}));
   }
   say(nama==='OFF'?`Roster ${emp.name} pada ${date} diatur OFF (libur/ganti hari).`:`Roster ${emp.name} pada ${date} diatur ${nama}.`);
   return true;
 };
 const muatServer=async(tk:string)=>{
   const [e,sh,at,rq,st,rc,rt]=await Promise.all([
     api('/api/employees?semua=1',tk),api('/api/shifts',tk),api('/api/attendance?limit=300',tk),
     api('/api/requests',tk),api('/api/settings',tk),api('/api/recap',tk),api('/api/approval-routes',tk)]);
   setRute(rt.routes||{});
   try{const py=await api('/api/payroll',tk);setPayrollApi(py.rows||[])}catch{setPayrollApi(null)} // Admin: 403 gaji/pajak
   const attList:Att[]=at.map(mapAtt);
   // Thumbnail selfie butuh token: ambil sebagai blob (hanya Super Admin/Admin yang diberi URL).
   await Promise.all(attList.slice(0,30).map(async(a)=>{
     if(a.selfie&&a.selfie.startsWith('/api/')){
       try{const r=await fetch(a.selfie,{headers:{Authorization:'Bearer '+tk}});if(r.ok)a.selfie=URL.createObjectURL(await r.blob());else a.selfie=undefined}catch{a.selfie=undefined}
     }}));
   setEmps(e.map(mapEmp));setShifts(pastikanShiftOff(sh.map(mapShift)));setAtts(attList);setReqs(rq.map(mapReq));
   setSettings((lama:any)=>({...lama,...st,selfie:st.selfie!==false,gps:st.gps!==false,quota:'unlimited'}));
   setRecapApi(rc);setApiError('');
   try{const ak=await api('/api/accounts',tk);setAkunLogin(ak.accounts||[]);setAkunEmailSiap(!!ak.emailConfigured)}catch{setAkunLogin([]);setAkunEmailSiap(null)}
   try{const ck=await api('/api/employee-checklists',tk);const peta:any={};
     (ck.checklists||[]).forEach((c:any)=>{peta[kunciChecklist(Number(c.employee_id),c.kind)]={items:c.items||{},note:c.note||'',updatedBy:c.updated_by_name||'',updatedAt:c.updated_at||''}});
     setLifecycleChecks(peta)}catch{setLifecycleChecks({})} // ESS: checklist khusus Super Admin/Admin
   const ambilDomain=async(domain:string)=>{try{const j=await api('/api/records/'+domain,tk);return j.records||[]}catch{return []}};
   const [lt,lb,hol,master,tr,dc,ae,assets,prof,paycomp,ptkpRec,prorateRec,annRec,rosterRec]=await Promise.all([
     ambilDomain('leave_transactions'),ambilDomain('leave_blocks'),ambilDomain('holidays'),
     ambilDomain('master_items'),ambilDomain('transfers'),ambilDomain('data_changes'),
     ambilDomain('attendance_edits'),ambilDomain('employee_assets'),ambilDomain('profile_sections'),
     ambilDomain('payroll_components'),ambilDomain('ptkp'),ambilDomain('prorate_rows'),ambilDomain('announcements'),ambilDomain('roster_shifts')]);
   setLeaveTx(lt.map((r:any)=>r.payload)); setLeaveBlocks(lb.map((r:any)=>r.payload));
   setHolidays(hol.map((r:any)=>r.payload)); setProrateRows(prorateRec.map((r:any)=>r.payload)); setAnnouncements(annRec.map((r:any)=>r.payload));
   setMasterItems(master.map((r:any)=>r.payload)); setTransfers(tr.map((r:any)=>r.payload));
   setDataChanges(dc.map((r:any)=>r.payload));
   const petaEdit:any={}; ae.forEach((r:any)=>{petaEdit[r.record_key]=r.payload}); setAttEdits(petaEdit);
   const petaRoster:any={}; rosterRec.forEach((r:any)=>{const d=r.payload||{};if(d.empId&&d.date&&d.shift)petaRoster[d.empId+'|'+d.date]=d.shift}); setRosterShifts(petaRoster);
   setProfAssets(assets.map((r:any)=>r.payload));
   prof.forEach((r:any)=>{const [empId,section]=String(r.record_key).split(':');
     const kunci=section==='personal'?'personal-'+empId:section==='employment'?'employment-'+empId:
       section==='payrollinfo'?'payrollinfo-'+empId:'profil-'+section+'-'+empId;
     try{localStorage.setItem('lockin-'+kunci,JSON.stringify(r.payload?.data??r.payload))}catch{}});
   paycomp.forEach((r:any)=>{try{const lama=load('payrollinfo-'+r.employee_id,{});
     localStorage.setItem('lockin-payrollinfo-'+r.employee_id,JSON.stringify({...lama,...r.payload}))}catch{}});
   if(ptkpRec.length){const peta:any={};ptkpRec.forEach((r:any)=>{peta[r.employee_id]=r.payload?.status||r.payload?.ptkp||'TK/0'});
     try{localStorage.setItem('lockin-ptkp',JSON.stringify(peta))}catch{}}
   setProfilVersi(v=>v+1);
   try{const fl=await api('/api/employee-files',tk);setProfFiles(fl.files||[])}catch{setProfFiles([])}
   try{const au=await api('/api/audit-log?limit=300',tk);
     setAttLog((au.rows||[]).filter((a:any)=>a.entity==='attendance').map((a:any)=>({id:a.id,empId:a.employee_id,
       date:String(a.entity_id).split('|')[1]||'',waktu:a.created_at,oleh:a.actor_name,role:a.actor_role,
       aksi:a.action==='attendance.delete'?'Hapus':'Edit',detail:JSON.stringify(a.detail||{})})));}catch{setAttLog([])}
 };
 useEffect(()=>{ if(forceLocal)return; let hidup=true;
   (async()=>{ try{
     const ctl=new AbortController();const t=setTimeout(()=>ctl.abort(),3000);
     const r=await fetch('/api/health',{signal:ctl.signal});clearTimeout(t);
     const j=await r.json().catch(()=>null);
     if(!r.ok||j?.status!=='ok')throw new Error('bukan backend');
     if(!hidup)return; setDbMode(j.database||''); setSetupServer(!!j.setupRequired); setMode('server'); try{const o=await fetch('/api/auth/options').then(r=>r.json()); if(hidup)setCaptchaCfg(o)}catch{}
     const tk=localStorage.getItem('lockin-token')||'';
     if(tk){ try{await muatServer(tk)}catch(e:any){ if(hidup){setToken('');setUser(null);setApiError('Sesi berakhir atau server bermasalah: '+(e?.message||''))} } }
     else if(hidup) setUser(null);
   }catch{ if(hidup){setSetupServer(null);setMode('lokal')} } })();
   return ()=>{hidup=false};
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[]);

 useEffect(()=>{ const c=captchaCfg?.captcha; if(user||!c?.siteKey||!captchaRef.current)return; const w=window as any; let id:any;
   const render=()=>{ if(!captchaRef.current)return; captchaRef.current.innerHTML='';
     if(c.provider==='turnstile'&&w.turnstile)id=w.turnstile.render(captchaRef.current,{sitekey:c.siteKey,callback:(t:string)=>{setCaptchaToken(t);setCaptchaOk(true)},'expired-callback':()=>{setCaptchaToken('');setCaptchaOk(false)},'error-callback':()=>{setCaptchaToken('');setCaptchaOk(false)}});
     else if(c.provider==='recaptcha'&&w.grecaptcha?.render)id=w.grecaptcha.render(captchaRef.current,{sitekey:c.siteKey,callback:(t:string)=>{setCaptchaToken(t);setCaptchaOk(true)},'expired-callback':()=>{setCaptchaToken('');setCaptchaOk(false)}}); };
   const src=c.provider==='turnstile'?'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit':'https://www.google.com/recaptcha/api.js?render=explicit';
   let sc=document.querySelector(`script[src="${src}"]`) as HTMLScriptElement|null;
   if(!sc){sc=document.createElement('script');sc.src=src;sc.async=true;sc.defer=true;document.head.appendChild(sc)}
   sc.addEventListener('load',render); render();
   return ()=>{sc?.removeEventListener('load',render); try{if(id!=null&&w.turnstile)w.turnstile.remove(id)}catch{}};
 },[captchaCfg,user,loginMode]);
 const samarkanEmail=(email:string)=>{const[nama,domain]=String(email||'').split('@');if(!nama||!domain)return'email terdaftar';
   return (nama.length<=2?nama[0]+'*':nama.slice(0,2)+'*'.repeat(Math.min(6,nama.length-2)))+'@'+domain};
 const bacaBrowserDipercayaLokal=()=>{try{const v=JSON.parse(localStorage.getItem('lockin-trusted-browser')||'null');
   return v&&Number(v.expiresAt)>Date.now()?v:null}catch{return null}};
 const simpanBrowserDipercayaLokal=async(akun:any)=>{const token=Array.from(crypto.getRandomValues(new Uint8Array(24)),b=>b.toString(16).padStart(2,'0')).join('');
   localStorage.setItem('lockin-trusted-browser',JSON.stringify({accountId:akun.id,email:akun.email,tokenHash:await hashDemo(token),expiresAt:Date.now()+30*24*3600*1000}))};
 const cabutBrowserDipercayaLokal=()=>{try{localStorage.removeItem('lockin-trusted-browser')}catch{}};
 const mulaiTantanganOtp=async(akun:any)=>{
   const kode=String(Math.floor(Math.random()*1000000)).padStart(6,'0');
   const id=Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('');
   setOtpDigits(['','','','','','']);setOtpRemember(true);setLoginPw('');
   setOtpChallenge({local:true,id,accountId:akun.id,email:akun.email,maskedEmail:samarkanEmail(akun.email),
     codeHash:await hashDemo(id+':'+akun.id+':'+kode),demoOtp:kode,demo:true,emailSent:false,
     expiresAt:Date.now()+5*60*1000,lastSentAt:Date.now(),resendAt:Date.now()+60*1000,attempts:0,resends:0});
 };
 const selesaikanMasukServer=async(j:any)=>{
   setToken(j.token);setOtpChallenge(null);setOtpDigits(['','','','','','']);setLoginPw('');
   setUser({name:j.user.name,role:ROLE_LABEL[j.user.role]||j.user.role,roleKey:j.user.role,email:j.user.email,employeeId:j.user.employee_id,photo:j.user.photo||'',passwordChangedAt:j.user.password_changed_at||''});
   await muatServer(j.token);say('Berhasil masuk. Data dimuat dari server.');
 };
 const verifikasiOtp=async()=>{
   if(!otpChallenge||otpBusy)return;
   const kode=otpDigits.join('');
   if(!/^\d{6}$/.test(kode)){setApiError('Masukkan kode OTP 6 digit dari email Anda.');tandaiSalah('.otpBoxes input','Kode OTP wajib 6 digit.');return}
   setOtpBusy(true);setApiError('');
   try{
     if(otpChallenge.local){
       if(Date.now()>otpChallenge.expiresAt)throw new Error('Kode OTP sudah kedaluwarsa. Tekan Kirim ulang kode atau masuk ulang.');
       if(otpChallenge.attempts>=5)throw new Error('Kode OTP dibatalkan karena terlalu banyak percobaan salah. Masuk ulang untuk meminta kode baru.');
       const cocok=await hashDemo(otpChallenge.id+':'+otpChallenge.accountId+':'+kode)===otpChallenge.codeHash;
       if(!cocok){const attempts=otpChallenge.attempts+1;setOtpChallenge({...otpChallenge,attempts});
         throw new Error(attempts>=5?'Kode OTP salah dan sudah dibatalkan. Masuk ulang untuk meminta kode baru.':`Kode OTP salah. Sisa percobaan ${5-attempts} kali.`)}
       const akun=akunLogin.find((a:any)=>a.id===otpChallenge.accountId&&a.status==='Aktif');
       if(!akun)throw new Error('Akun tidak ditemukan. Masuk ulang.');
       if(otpRemember)await simpanBrowserDipercayaLokal(akun);
       setOtpChallenge(null);setOtpDigits(['','','','','','']);
       setUser({name:akun.name,role:ROLE_LABEL[akun.role],roleKey:akun.role,email:akun.email,employeeId:akun.employee_id});
       say(otpRemember?'OTP benar. Browser ini dipercaya 30 hari.':'OTP benar. Browser ini tidak disimpan sebagai browser dipercaya.');
       return;
     }
     const j=await api('/api/auth/otp/verify','',{method:'POST',body:JSON.stringify({challengeId:otpChallenge.challengeId,code:kode,rememberBrowser:otpRemember})});
     await selesaikanMasukServer(j);
   }catch(err){gagal(err)}finally{setOtpBusy(false)}
 };
 const kirimUlangOtp=async()=>{
   if(!otpChallenge||otpBusy||otpSeconds>0)return;
   setOtpBusy(true);setApiError('');
   try{
     if(otpChallenge.local){
       if(otpChallenge.resends>=3)throw new Error('Batas kirim ulang OTP tercapai. Masuk ulang setelah beberapa menit.');
       const akun=akunLogin.find((a:any)=>a.id===otpChallenge.accountId);
       if(!akun)throw new Error('Akun tidak ditemukan. Masuk ulang.');
       const kode=String(Math.floor(Math.random()*1000000)).padStart(6,'0');
       setOtpDigits(['','','','','','']);
       setOtpChallenge({...otpChallenge,demoOtp:kode,codeHash:await hashDemo(otpChallenge.id+':'+akun.id+':'+kode),
         expiresAt:Date.now()+5*60*1000,lastSentAt:Date.now(),resendAt:Date.now()+60*1000,attempts:0,resends:otpChallenge.resends+1});
       setLoginInfo('MODE DEMO: email tidak dikirim. Kode demo baru ditampilkan di layar ini untuk presentasi.');
       return;
     }
     const j=await api('/api/auth/otp/resend','',{method:'POST',body:JSON.stringify({challengeId:otpChallenge.challengeId})});
     setOtpDigits(['','','','','','']);
     setOtpChallenge({...otpChallenge,...j,resendAt:Date.now()+(Number(j.resendAfterSeconds)||60)*1000});
     setLoginInfo(j.demo?'MODE DEMO: email tidak dikirim. Kode demo baru ditampilkan di layar ini untuk presentasi.':'Kode OTP baru sudah dikirim ke email terdaftar.');
   }catch(err){gagal(err)}finally{setOtpBusy(false)}
 };
 const masuk=async()=>{
   const identifier=loginMode==='employee'?loginId.trim():loginMode==='phone'?loginPhone.trim():loginEmail.trim();
   if(!identifier){const m=loginLang==='id'?'Identitas wajib diisi dulu.':'Enter your identifier first.';setApiError(m);tandaiSalah('[data-login-field="identifier"]',m);return}
   if(loginMode==='email'&&!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(identifier)){const m=loginLang==='id'?'Format email belum sesuai.':'Enter a valid email address.';setApiError(m);tandaiSalah('[data-login-field="identifier"]',m);return}
   if(!loginPw){const m=loginLang==='id'?'Kata sandi wajib diisi dulu.':'Enter your password first.';setApiError(m);tandaiSalah('[data-login-field="password"]',m);return}
   if(!captchaOk){const m=loginLang==='id'?'Centang “Saya bukan robot” dulu.':'Complete the “I’m not a robot” check first.';setApiError(m);tandaiSalah('.captchaCheck input, .captchaWidget',m);return}
   setLoginBusy(true);setApiError('');setLoginInfo('');
   try{
     if(!server){
       // Mode lokal: akun contoh aktif di browser ini, atau akun setup/undangan yang dibuat di sini.
       const norm=(v:string)=>v.replace(/\D/g,'').replace(/^62/,'0');
       const akun=akunLogin.find((a:any)=>a.status==='Aktif'&&(loginMode==='email'
         ?a.email===identifier.toLowerCase()
         :loginMode==='employee'
           ?[emps.find(e=>e.id===a.employee_id)?.nik,emps.find(e=>e.id===a.employee_id)?.sourceId].some(v=>(normalisasiIdKaryawan(v)||String(v||'').replace(/\s+/g,'').toUpperCase())===(normalisasiIdKaryawan(identifier)||identifier.replace(/\s+/g,'').toUpperCase()))
           :norm(emps.find(e=>e.id===a.employee_id)?.phone||'')===norm(identifier)));
       if(!akun||akun.passwordHash!==await hashDemo(loginPw))throw new Error('Identitas atau kata sandi salah. Akun yang baru diundang harus diaktifkan dulu lewat tautan aktivasi.');
       const dipercaya=bacaBrowserDipercayaLokal();
       if(settings.otpEmailEnabled!==false&&!(dipercaya&&Number(dipercaya.accountId)===Number(akun.id)&&dipercaya.email===akun.email)){
         await mulaiTantanganOtp(akun);return;
       }
       setLoginPw('');
       setUser({name:akun.name,role:ROLE_LABEL[akun.role],roleKey:akun.role,email:akun.email,employeeId:akun.employee_id});
       return;
     }
     const j=await api('/api/auth/login','',{method:'POST',body:JSON.stringify({identifierType:loginMode,identifier,email:loginEmail,password:loginPw,captchaToken,captchaSimulation:!captchaCfg?.captcha?.siteKey&&captchaOk})});
     if(j.otpRequired){setOtpDigits(['','','','','','']);setOtpRemember(true);setLoginPw('');
       setOtpChallenge({...j,resendAt:Date.now()+(Number(j.resendAfterSeconds)||60)*1000});
       setLoginInfo(j.demo?'MODE DEMO: email tidak dikirim karena server demo belum memakai SMTP. Kode demo ditampilkan untuk presentasi.':'');
       return}
     await selesaikanMasukServer(j);
   }catch(e){gagal(e);setCaptchaOk(false);setCaptchaToken('')}finally{setLoginBusy(false)}
 };
 const lupaSandi=async()=>{
   const identifier=(loginEmail||loginId||loginPhone).trim();
   if(!identifier){setApiError('Isi email, ID karyawan, atau nomor telepon dulu.');tandaiSalah('[data-login-field="identifier"]','Email, ID karyawan, atau nomor telepon wajib diisi.');return}
   if(!captchaOk){setApiError('Centang “Saya bukan robot” dulu.');tandaiSalah('.captchaCheck input, .captchaWidget','Centang “Saya bukan robot” dulu.');return}
   setLoginBusy(true);setApiError('');
   try{
     if(!server){setLoginInfo('Mode lokal belum punya server email, jadi tautan reset tidak dikirim. Minta Super Admin/Admin mengirim ulang undangan aktivasi, atau reset lewat VPS setelah SMTP terpasang.');return}
     const j=await api('/api/auth/forgot','',{method:'POST',body:JSON.stringify({identifier,captchaToken,captchaSimulation:!captchaCfg?.captcha?.siteKey&&captchaOk})});
     setLoginInfo(j.message||'Jika akun ditemukan, petunjuk reset akan dikirim ke email terdaftar.');
   }catch(e){gagal(e)}finally{setLoginBusy(false)}
 };
 const mulaiSso=async()=>{
   const domain=loginSso.trim();
   if(!domain){setApiError('Isi email kerja atau domain perusahaan dulu.');tandaiSalah('[data-login-field="identifier"]','Email kerja atau domain perusahaan wajib diisi.');return}
   setLoginBusy(true);setApiError('');setLoginInfo('');
   try{
     if(!server){setLoginInfo('SAML SSO belum terhubung ke Identity Provider. Produksi membutuhkan metadata IdP, sertifikat, Entity ID, dan ACS URL dari IT perusahaan.');return}
     const j=await api('/api/auth/sso/start','',{method:'POST',body:JSON.stringify({domain})});
     if(j.redirectUrl)location.href=j.redirectUrl; else setLoginInfo(j.message||'SSO belum dikonfigurasi.');
   }catch(e){gagal(e)}finally{setLoginBusy(false)}
 };
 const undangAkun=async(emp:Emp,email:string,role:string)=>{
   const bersih=email.trim().toLowerCase();
   if(server){
     const j=await api('/api/accounts/invite',token,{method:'POST',body:JSON.stringify({employee_id:emp.id,email:bersih,role})});
     setAkunEmailSiap(!!j.emailConfigured);setAkunPesan(j.message||'');
     if(j.activationLink)setAkunTautanDemo(j.activationLink);
     try{const ak=await api('/api/accounts',token);setAkunLogin(ak.accounts||[])}catch{}
     return j;
   }
   // Demo lokal/GitHub Pages tidak punya SMTP: jangan pura-pura email terkirim.
   // Tautan aktivasi ditampilkan hanya di browser demo ini agar alurnya bisa diuji.
   const lama=akunLogin.find((a:any)=>a.email===bersih||a.employee_id===emp.id);
   if(lama?.status==='Aktif')throw new Error('Karyawan/email ini sudah punya akun aktif.');
   const tokenDemo=Array.from(crypto.getRandomValues(new Uint8Array(24)),b=>b.toString(16).padStart(2,'0')).join('');
   const akun={id:lama?.id||Date.now(),name:emp.name,email:bersih,role,employee_id:emp.id,employee_name:emp.name,
     employee_code:emp.nik,status:'Menunggu aktivasi',token:tokenDemo,expiresAt:new Date(Date.now()+72*3600*1000).toISOString()};
   setAkunLogin(lama?akunLogin.map((a:any)=>a.id===lama.id?akun:a):[akun,...akunLogin]);
   const link=`${location.origin}${location.pathname}?lokal=1#/aktivasi?token=${tokenDemo}`;
   setAkunEmailSiap(false);setAkunTautanDemo(link);
   const message='MODE LOKAL: email tidak dikirim karena belum ada VPS/SMTP. Akun pending dibuat; buka tautan aktivasi di browser yang sama agar user membuat kata sandi sendiri. Di VPS, tautan ini dikirim ke email user.';
   setAkunPesan(message);
   return {ok:true,emailSent:false,emailConfigured:false,message,activationLink:link,account:akun};
 };
 const kirimUlangUndangan=async(akun:any)=>{
   const emp=emps.find(e=>e.id===akun.employee_id);
   if(!emp)return say('Data karyawan akun ini tidak ditemukan.');
   try{
     if(server){const j=await api(`/api/accounts/${akun.id}/resend`,token,{method:'POST',body:'{}'});
       setAkunEmailSiap(!!j.emailConfigured);setAkunPesan(j.message||'');if(j.activationLink)setAkunTautanDemo(j.activationLink);
       const ak=await api('/api/accounts',token);setAkunLogin(ak.accounts||[]);say(j.message||'Undangan dikirim ulang.');}
     else{const j=await undangAkun(emp,akun.email,akun.role);say(j.message)}
   }catch(err){gagal(err)}
 };
 const aktifkanAkun=async()=>{
   if(!aktivasi||aktivasiBusy)return;
   if(aktivasiPw.length<8){setApiError('Kata sandi minimal 8 karakter.');tandaiSalah('[data-aktivasi-field="password"]','Kata sandi minimal 8 karakter.');return}
   if(aktivasiPw!==aktivasiPw2){setApiError('Konfirmasi kata sandi tidak sama.');tandaiSalah('[data-aktivasi-field="confirmation"]','Konfirmasi kata sandi tidak sama.');return}
   setAktivasiBusy(true);setApiError('');
   try{
     if(server){
       const j=await api('/api/auth/activate','',{method:'POST',body:JSON.stringify({token:aktivasi.token,password:aktivasiPw,password_confirmation:aktivasiPw2})});
       setToken(j.token);setUser({name:j.user.name,role:ROLE_LABEL[j.user.role]||j.user.role,roleKey:j.user.role,email:j.user.email,employeeId:j.user.employee_id,photo:j.user.photo||''});
       history.replaceState(null,'',location.pathname+location.search);setAktivasi(null);
       await muatServer(j.token);say(j.message||'Akun berhasil diaktifkan.');
     }else{
       const akun=akunLogin.find((a:any)=>a.token===aktivasi.token&&a.status!=='Aktif'&&new Date(a.expiresAt).getTime()>Date.now());
       if(!akun)throw new Error('Tautan sudah kedaluwarsa atau sudah dipakai. Minta Super Admin/Admin mengirim ulang undangan.');
       const aktif={...akun,status:'Aktif',token:'',passwordHash:await hashDemo(aktivasiPw),activated_at:new Date().toISOString()};
       setAkunLogin(akunLogin.map((a:any)=>a.id===akun.id?aktif:a));await simpanBrowserDipercayaLokal(aktif);
       setUser({name:akun.name,role:ROLE_LABEL[akun.role],roleKey:akun.role,email:akun.email,employeeId:akun.employee_id});
       history.replaceState(null,'',location.pathname+location.search);setAktivasi(null);
       say('Akun berhasil diaktifkan. Kamu sudah masuk.');
     }
   }catch(err){gagal(err)}finally{setAktivasiBusy(false)}
 };
 const buatSuperAdmin=async()=>{
   const nama=setupForm.name.trim(),email=setupForm.email.trim().toLowerCase(),nik=formatIdKaryawan(0);
   if(!nama){setApiError('Nama Super Admin wajib diisi.');tandaiSalah('[data-setup-field="name"]','Nama Super Admin wajib diisi.');return}
   if(!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)){setApiError('Format email belum sesuai.');tandaiSalah('[data-setup-field="email"]','Format email belum sesuai.');return}
   if(setupForm.password.length<8){setApiError('Kata sandi minimal 8 karakter.');tandaiSalah('[data-setup-field="password"]','Kata sandi minimal 8 karakter.');return}
   if(setupForm.password!==setupForm.confirmation){setApiError('Konfirmasi kata sandi tidak sama.');tandaiSalah('[data-setup-field="confirmation"]','Konfirmasi kata sandi tidak sama.');return}
   if(server&&!captchaOk){setApiError('Centang “Saya bukan robot” dulu.');tandaiSalah('.captchaCheck input, .captchaWidget','Centang “Saya bukan robot” dulu.');return}
   setSetupBusy(true);setApiError('');
   try{
     if(server){
       const j=await api('/api/auth/setup','',{method:'POST',body:JSON.stringify({name:nama,email,phone:setupForm.phone.trim(),dept:setupForm.dept,password:setupForm.password,password_confirmation:setupForm.confirmation,setup_token:setupForm.setupToken.trim(),captchaToken,captchaSimulation:!captchaCfg?.captcha?.siteKey&&captchaOk})});
       setToken(j.token);setSetupServer(false);
       setUser({name:j.user.name,role:ROLE_LABEL[j.user.role]||j.user.role,roleKey:j.user.role,email:j.user.email,employeeId:j.user.employee_id,photo:j.user.photo||''});
       await muatServer(j.token);
     }else{
       if(akunLogin.length)throw new Error('Akun sudah ada. Setup Super Admin hanya untuk Lockin yang masih kosong.');
       const emp:Emp={id:Date.now(),nik,name:nama,dept:setupForm.dept,level:'Manajer',status:'Tetap',gender:'',shift:'Kantor',join:today(),leaveBalance:0,email,phone:setupForm.phone.trim()};
       const akun={id:Date.now()+1,name:nama,email,role:'super_admin',employee_id:emp.id,employee_name:nama,employee_code:nik,status:'Aktif',passwordHash:await hashDemo(setupForm.password),activated_at:new Date().toISOString()};
       simpanNomorIdBerikutnya(1);setEmps([emp]);setAkunLogin([akun]);await simpanBrowserDipercayaLokal(akun);
       setUser({name:nama,role:ROLE_LABEL.super_admin,roleKey:'super_admin',email,employeeId:emp.id});
     }
     setSetupForm({...setupForm,password:'',confirmation:'',setupToken:''});
     setView('home');say('Super Admin aktif dan sudah masuk. Langkah berikutnya: buat Admin dari Tambah Karyawan, lalu Admin aktivasi & masuk.');
   }catch(err){gagal(err)}finally{setSetupBusy(false)}
 };
 const keluar=()=>{setToken('');setUser(null);setRecapApi(null);setPayrollApi(null)};
 const kompresFoto=(f:File,ukuran:number,cb:(d:string)=>void)=>{const img=new Image();img.onload=()=>{const c=document.createElement('canvas');c.width=ukuran;c.height=ukuran;const sisi=Math.min(img.width,img.height);c.getContext('2d')?.drawImage(img,(img.width-sisi)/2,(img.height-sisi)/2,sisi,sisi,0,0,ukuran,ukuran);cb(c.toDataURL('image/jpeg',0.82))};img.src=URL.createObjectURL(f)};
 const simpanFotoProfil=async(photo:string)=>{
   if(server){try{await api('/api/auth/photo',token,{method:'PUT',body:JSON.stringify({photo})})}catch(err){return gagal(err)}}
   setUser({...user,photo});say(photo?'Foto profil tersimpan.':'Foto profil dihapus.');};
 const simpanInfoPerusahaan=async(baru:any)=>{
   if(server){try{const tersimpan=await api('/api/settings',token,{method:'PUT',body:JSON.stringify(baru)});
     setSettings((lama:any)=>({...lama,...tersimpan,quota:'unlimited'}));await muatServer(token)}catch(err){return gagal(err)}}
   else{simpanSettingsLokal(baru);setSettings(baru)}
   say('Info perusahaan tersimpan.');};
 const empName=(id:number)=>emps.find(e=>e.id===id)?.name||'-';
 const pending=reqs.filter(r=>r.status==='Menunggu').length;
 const present=new Set(atts.filter(a=>a.date===today()&&a.type==='Masuk'&&namaShiftEfektif(emps.find(e=>e.id===a.empId),a.date)!=='OFF').map(a=>a.empId)).size;
 const late=atts.filter(a=>a.date===today()&&a.type==='Masuk'&&telatDariAwalShift(shiftEfektif(emps.find(e=>e.id===a.empId),a.date),a.time)>toleransiTelatMenit(settings)).length;
 const jam=new Date().getHours();
 const sapaan=(jam<11?'Selamat pagi':jam<15?'Selamat siang':jam<19?'Selamat sore':'Selamat malam');
 const namaSapaan=user&&!['Super','Admin'].includes(user.name.split(' ')[0])?', '+user.name.split(' ')[0]:'';

 if(!user){
   const en=loginLang==='en';
   const identifier=loginMode==='employee'?loginId:loginMode==='phone'?loginPhone:loginEmail;
   const canSubmit=!!identifier.trim()&&!!loginPw&&captchaOk&&!loginBusy;
   const canForgot=!!(loginEmail||loginId||loginPhone).trim()&&captchaOk&&!loginBusy;
   const captchaReal=!!captchaCfg?.captcha?.siteKey;
   const captchaBox=<div className="captchaBox">
     {captchaReal?<div ref={captchaRef} className="captchaWidget" aria-label={captchaCfg.captcha.provider==='turnstile'?'Cloudflare Turnstile':'Google reCAPTCHA'}/>
     :<><label className="captchaCheck"><input type="checkbox" checked={captchaOk} onChange={e=>{setCaptchaOk(e.target.checked);setCaptchaToken('')}}/><span>{en?'I’m not a robot':'Saya bukan robot'}</span></label>
       <div className="captchaMark"><Icon n="check" size={25}/><b>Lockin Verify</b><small>{en?'Demo simulation':'Simulasi demo'}</small></div></>}
   </div>;
   const passwordField=<label className="loginField"><span>{en?'Password':'Kata sandi'}</span><span className="pwWrap"><input data-login-field="password" type={showPw?'text':'password'} autoComplete="current-password" value={loginPw} onChange={e=>setLoginPw(e.target.value)} onKeyDown={e=>e.key==='Enter'&&masuk()}/><button type="button" aria-label={showPw?(en?'Hide password':'Sembunyikan kata sandi'):(en?'Show password':'Tampilkan kata sandi')} onClick={()=>setShowPw(!showPw)}><Icon n="eye" size={21}/></button></span></label>;
   if(otpChallenge){
     const aturDigit=(i:number,v:string)=>{
       const bersih=v.replace(/\D/g,'');
       if(bersih.length>1){const potong=bersih.slice(0,6).split('');const baru=[...otpDigits];
         potong.forEach((d,j)=>{if(i+j<6)baru[i+j]=d});setOtpDigits(baru);
         document.querySelector<HTMLInputElement>(`[data-otp-index="${Math.min(5,i+potong.length)}"]`)?.focus();return}
       const baru=[...otpDigits];baru[i]=bersih;setOtpDigits(baru);
       if(bersih&&i<5)document.querySelector<HTMLInputElement>(`[data-otp-index="${i+1}"]`)?.focus();
     };
     return <div className="loginPage"><main className="loginMain"><section className="loginCard activationCard otpCard reveal" aria-label="Verifikasi OTP email Lockin">
       <div className="loginBrand"><div className="brandLockin"><img className="lockinLogo" src="lockin-logo.svg" alt="Logo Lockin"/><div><span>lockin</span><b>account</b></div></div></div>
       <h1>Masukkan OTP untuk melakukan verifikasi</h1>
       <p className="otpIntro">{otpChallenge.demo
         ?<>MODE DEMO · EMAIL TIDAK DIKIRIM. Di VPS, OTP dikirim ke <b>{otpChallenge.maskedEmail}</b>. Untuk presentasi, kode demo ditampilkan di bawah.</>
         :<>OTP telah dikirim melalui email ke <b>{otpChallenge.maskedEmail}</b>. Verifikasi ini diperlukan karena perusahaan Anda telah mengaktifkan autentikasi dua faktor untuk browser baru.</>}</p>
       {otpChallenge.demo&&<div className="banner warn otpDemo" role="status"><Icon n="warn" size={17}/><span><b>DEMO · DATA DUMMY</b><br/>Kode demo: <code>{otpChallenge.demoOtp}</code>. Ini bukan email nyata dan tidak boleh dipakai di production.</span></div>}
       {apiError&&<div className="banner error" role="alert">{apiError}</div>}
       {loginInfo&&<div className="banner info" role="status">{loginInfo}</div>}
       <div className="otpBoxes" role="group" aria-label="Kode OTP 6 digit">
         {otpDigits.map((d,i)=><input key={i} data-otp-index={i} value={d} inputMode="numeric" autoComplete={i===0?'one-time-code':'off'}
           aria-label={'Digit OTP '+(i+1)} maxLength={6} autoFocus={i===0}
           onChange={e=>aturDigit(i,e.target.value)}
           onKeyDown={e=>{if(e.key==='Enter')verifikasiOtp();
             if(e.key==='Backspace'&&!otpDigits[i]&&i>0)document.querySelector<HTMLInputElement>(`[data-otp-index="${i-1}"]`)?.focus()}}/>)}
       </div>
       <label className="check otpRemember"><input type="checkbox" checked={otpRemember} onChange={e=>setOtpRemember(e.target.checked)}/>
         <span>Jangan tanyakan lagi di browser ini<small>Browser dipercaya 30 hari dan bisa dicabut dari Pengaturan Akun.</small></span></label>
       <button className="loginSubmit" disabled={otpBusy} onClick={verifikasiOtp}>{otpBusy?'Memverifikasi…':'Verifikasi'}</button>
       <p className="otpResend">Tidak menerima OTP? {otpSeconds>0
         ?<span>Kirim ulang dalam 00:{String(otpSeconds).padStart(2,'0')}</span>
         :<button type="button" disabled={otpBusy} onClick={kirimUlangOtp}>Kirim ulang kode</button>}</p>
       <div className="otpDivider"><span>atau</span></div>
       <button type="button" className="otpBack" disabled={otpBusy} onClick={()=>{setOtpChallenge(null);setOtpDigits(['','','','','','']);setApiError('');setLoginInfo('')}}>Kembali ke halaman masuk</button>
       <p className="loginHint">Kode berlaku 5 menit, sekali pakai, maksimal 5 percobaan salah. Jangan bagikan OTP kepada siapa pun.</p>
     </section></main>{toast&&<div className="toast">{toast}</div>}</div>;
   }
   if(aktivasi){
     return <div className="loginPage"><main className="loginMain"><section className="loginCard activationCard reveal" aria-label="Aktivasi akun Lockin">
       <div className="loginBrand"><div className="brandLockin"><img className="lockinLogo" src="lockin-logo.svg" alt="Logo Lockin"/><div><span>lockin</span><b>account</b></div></div></div>
       <div className="loginHero"><div className="loginAppIcon"><img src="lockin-logo.svg" alt="Logo Lockin"/></div>
       <h1>{aktivasi.purpose==='reset'?'Buat kata sandi baru':'Aktifkan akun Lockin'}</h1>
       <p>Buat kata sandi sendiri untuk masuk dari HP kamu. Admin tidak mengetahui kata sandi ini.</p></div>
       <p className="loginModeLine"><span className={'modeTag '+(server?'server':'local')}>{mode==='memeriksa'?'Memeriksa server…':modeLabel}</span>{!server&&<small>MODE LOKAL · EMAIL TIDAK DIKIRIM</small>}</p>
       {apiError&&<div className="banner error" role="alert">{apiError}</div>}
       <label className="loginField"><span>Kata sandi baru</span><input data-aktivasi-field="password" type="password" autoComplete="new-password" minLength={8} value={aktivasiPw} onChange={e=>setAktivasiPw(e.target.value)} placeholder="Minimal 8 karakter"/></label>
       <label className="loginField"><span>Konfirmasi kata sandi</span><input data-aktivasi-field="confirmation" type="password" autoComplete="new-password" minLength={8} value={aktivasiPw2} onChange={e=>setAktivasiPw2(e.target.value)} onKeyDown={e=>e.key==='Enter'&&aktifkanAkun()}/></label>
       <button className="loginSubmit" disabled={aktivasiBusy||mode==='memeriksa'} onClick={aktifkanAkun}>{aktivasiBusy?'Mengaktifkan…':mode==='memeriksa'?'Memeriksa server…':'Aktifkan & masuk'}</button>
       <button className="loginForgot" onClick={()=>{history.replaceState(null,'',location.pathname+location.search);setAktivasi(null);setApiError('')}}>Kembali ke halaman masuk</button>
     </section></main>{toast&&<div className="toast">{toast}</div>}</div>;
   }
   const perluSetup=mode!=='memeriksa'&&(server?setupServer===true:akunLogin.length===0);
   if(perluSetup){
     return <div className="loginPage"><main className="loginMain"><section className="loginCard activationCard reveal" aria-label="Setup awal Lockin">
       <div className="loginBrand"><div className="brandLockin"><img className="lockinLogo" src="lockin-logo.svg" alt="Logo Lockin"/><div><span>lockin</span><b>account</b></div></div></div>
       <div className="loginHero"><div className="loginAppIcon"><img src="lockin-logo.svg" alt="Logo Lockin"/></div>
       <h1>Buat Super Admin pertama</h1>
       <p>Lockin masih kosong. Buat akun Super Admin untuk masuk pertama kali. Setelah itu Super Admin membuat Admin, Admin mengaktifkan akunnya, lalu user pertama dibuat.</p></div>
       <p className="loginModeLine"><span className={'modeTag '+(server?'server':'local')}>{modeLabel}</span>{!server&&<small>MODE LOKAL · BROWSER INI</small>}</p>
       {apiError&&<div className="banner error" role="alert">{apiError}</div>}
       {!server&&<div className="banner warn"><Icon n="warn" size={17}/><span>Mode lokal: data tersimpan hanya di browser ini dan tidak berpindah ke HP lain. Jangan pakai kata sandi penting. Untuk data perusahaan asli, pakai VPS + domain.</span></div>}
       <label className="loginField"><span>Nama Super Admin</span><input data-setup-field="name" autoComplete="name" value={setupForm.name} onChange={e=>setSetupForm({...setupForm,name:e.target.value})} placeholder="Nama lengkap"/></label>
       <label className="loginField"><span>Email login</span><input data-setup-field="email" type="email" autoComplete="username" value={setupForm.email} onChange={e=>setSetupForm({...setupForm,email:e.target.value})} placeholder="nama@perusahaan.id"/></label>
       <div className="grid2 mini">
         <label className="loginField"><span>ID karyawan (otomatis)</span><input data-setup-field="nik" value={setupForm.nik} readOnly aria-readonly="true"/><small className="muted">Super Admin pertama mendapat JWN0000; berikutnya JWN0001, JWN0002, dan seterusnya.</small></label>
         <label className="loginField"><span>Nomor telepon</span><input type="tel" inputMode="tel" autoComplete="tel" value={setupForm.phone} onChange={e=>setSetupForm({...setupForm,phone:e.target.value})} placeholder="08xx-xxxx-xxxx"/></label>
       </div>
       <label className="loginField"><span>Departemen</span><PilihCustom value={setupForm.dept} onChange={e=>setSetupForm({...setupForm,dept:e.target.value})}>{DEPTS.map(x=><option key={x}>{x}</option>)}</PilihCustom></label>
       <label className="loginField"><span>Buat kata sandi</span><input data-setup-field="password" type="password" autoComplete="new-password" minLength={8} value={setupForm.password} onChange={e=>setSetupForm({...setupForm,password:e.target.value})} placeholder="Minimal 8 karakter"/></label>
       <label className="loginField"><span>Konfirmasi kata sandi</span><input data-setup-field="confirmation" type="password" autoComplete="new-password" minLength={8} value={setupForm.confirmation} onChange={e=>setSetupForm({...setupForm,confirmation:e.target.value})} onKeyDown={e=>e.key==='Enter'&&buatSuperAdmin()}/></label>
       {server&&<label className="loginField"><span>Kode setup server</span><input type="password" autoComplete="off" value={setupForm.setupToken} onChange={e=>setSetupForm({...setupForm,setupToken:e.target.value})} placeholder="Dari SETUP_TOKEN di .env VPS"/><small className="loginHint">Wajib di production agar orang lain tidak bisa mengklaim Super Admin pertama.</small></label>}
       {server&&captchaBox}
       <button className="loginSubmit" disabled={setupBusy} onClick={buatSuperAdmin}>{setupBusy?'Membuat akun…':'Buat Super Admin & masuk'}</button>
       <p className="loginHint">Urutan berikutnya: 1) Super Admin tambah karyawan Admin + undang akun Admin. 2) Admin buka tautan aktivasi, buat kata sandi, masuk. 3) Admin/Super Admin buat user pertama.</p>
     </section></main>{toast&&<div className="toast">{toast}</div>}</div>;
   }
   const loginStatusCards=[
     {title:en?'GPS + selfie attendance':'Absensi GPS + selfie',detail:en?'Ready for today':'Siap untuk hari ini',state:en?'Active':'Aktif'},
     {title:en?'Approval workflow':'Alur persetujuan',detail:en?'Leave, overtime & corrections':'Cuti, lembur & koreksi',state:en?'Done':'Selesai'},
     {title:en?'Payroll reports':'Laporan penggajian',detail:en?'Attendance, overtime & salary detail':'Absensi, lembur & rincian gaji',state:en?'Ready':'Siap'}
   ];
   return <div className="loginPage">
     <main className="loginMain">
      <div className="loginShell">
       <section className="loginCard reveal" aria-label={en?'Lockin sign in':'Masuk Lockin'}>
         <div className="loginBrand" aria-label="Lockin">
           <div className="brandLockin"><img className="lockinLogo" src="lockin-logo.svg" alt="Logo Lockin"/><div><span>lockin</span><b>account</b></div></div>
         </div>
         <div className="loginHero"><div className="loginAppIcon"><img src="lockin-logo.svg" alt="Logo Lockin"/></div>
         <h1>{loginMode==='forgot'?(en?'Forgot password':'Lupa kata sandi'):loginMode==='sso'?'SAML SSO':en?'Welcome back!':'Selamat datang kembali!'}</h1>
         <p>{en?'Sign in to Lockin HRIS and Attendance':'Masuk ke Lockin HRIS dan Absensi'}</p></div>
         <p className="loginModeLine"><span className={'modeTag '+(server?'server':'local')}>{mode==='memeriksa'?(en?'Checking server…':'Memeriksa server…'):modeLabel}</span>{!server&&<small>MODE LOKAL · BROWSER INI</small>}</p>
         {mode==='lokal'&&<section className="sampleLogin" aria-label="Akun data contoh">
           <b>Data contoh sudah aktif</b>
           <p>Rezi = Super Admin (JWN0000) · Redo = Admin (JWN0001) · 5 karyawan dummy (JWN0002–JWN0006). Belum ada data absensi. Semua akun sudah aktif, jadi tidak perlu aktivasi email. Browser baru tetap diminta OTP demo berlabel jelas; email asli tidak dikirim dari Pages.</p>
           <p>Kata sandi semua akun contoh: <code>{KATA_SANDI_CONTOH}</code></p>
           <div>
             {AKUN_CONTOH.slice(0,3).map(a=><button type="button" key={a.id} onClick={()=>{setLoginMode('email');setLoginEmail(a.email||'');setLoginPw(KATA_SANDI_CONTOH);setApiError('');setLoginInfo('Akun contoh '+a.name+' terisi. Centang “Saya bukan robot”, lalu klik Masuk.')}}>{a.name} · {ROLE_LABEL[a.role]}</button>)}
           </div>
           <small>Klik nama untuk mengisi email + kata sandi. Akun karyawan lain memakai email @contoh.id masing-masing dengan kata sandi yang sama.</small>
         </section>}
         {apiError&&<div className="banner error" role="alert">{apiError}</div>}
         {loginInfo&&<div className="banner info" role="status">{loginInfo}</div>}
         {loginMode==='email'&&<label className="loginField"><span>Email</span><input data-login-field="identifier" type="email" autoComplete="username" value={loginEmail} onChange={e=>setLoginEmail(e.target.value)} onKeyDown={e=>e.key==='Enter'&&masuk()}/></label>}
         {loginMode==='employee'&&<label className="loginField"><span>{en?'Employee ID':'ID Karyawan'}</span><input data-login-field="identifier" autoComplete="username" placeholder="ID karyawan kamu" value={loginId} onChange={e=>setLoginId(e.target.value)} onKeyDown={e=>e.key==='Enter'&&masuk()}/></label>}
         {loginMode==='phone'&&<label className="loginField"><span>{en?'Phone number':'Nomor telepon'}</span><input data-login-field="identifier" type="tel" inputMode="tel" autoComplete="tel" placeholder="08xx-xxxx-xxxx" value={loginPhone} onChange={e=>setLoginPhone(e.target.value)} onKeyDown={e=>e.key==='Enter'&&masuk()}/></label>}
         {loginMode==='sso'&&<><label className="loginField"><span>{en?'Work email or company domain':'Email kerja atau domain perusahaan'}</span><input data-login-field="identifier" value={loginSso} onChange={e=>setLoginSso(e.target.value)} placeholder="nama@perusahaan.id" onKeyDown={e=>e.key==='Enter'&&mulaiSso()}/></label>
           <p className="loginHint">{en?'You will be redirected to your company Identity Provider after SAML is configured.':'Kamu akan diarahkan ke Identity Provider perusahaan setelah SAML dikonfigurasi.'}</p>
           <button className={"loginSubmit"+(!loginSso.trim()?" isDisabled":"")} aria-disabled={!loginSso.trim()} disabled={loginBusy} onClick={mulaiSso}>{loginBusy?(en?'Checking…':'Memeriksa…'):(en?'Continue with SAML SSO':'Lanjut dengan SAML SSO')}</button></>}
         {loginMode==='forgot'&&<><label className="loginField"><span>{en?'Email, Employee ID, or phone':'Email, ID karyawan, atau nomor telepon'}</span><input data-login-field="identifier" value={loginEmail} onChange={e=>setLoginEmail(e.target.value)} onKeyDown={e=>e.key==='Enter'&&lupaSandi()}/></label>
           {captchaBox}
           <button className={"loginSubmit"+(!canForgot?" isDisabled":"")} aria-disabled={!canForgot} disabled={loginBusy} onClick={lupaSandi}>{loginBusy?(en?'Sending…':'Mengirim…'):(en?'Send reset instructions':'Kirim petunjuk reset')}</button></>}
         {(loginMode==='email'||loginMode==='employee'||loginMode==='phone')&&<>{passwordField}{captchaBox}
           {!captchaReal&&<p className="captchaNote">{en?'Simulation only — not a security verification. Production uses Turnstile/reCAPTCHA verified by the backend.':'Simulasi tampilan saja — bukan verifikasi keamanan. Produksi memakai Turnstile/reCAPTCHA yang diverifikasi backend.'}</p>}
           <button className={"loginSubmit"+(!canSubmit?" isDisabled":"")} aria-disabled={!canSubmit} disabled={loginBusy} onClick={masuk}>{loginBusy?(en?'Signing in…':'Masuk…'):(en?'Sign in':'Masuk')}</button></>}
         <div className="loginDivider"><span>{en?'or':'atau'}</span></div>
         <div className="loginAlt">
           {loginMode!=='employee'&&<button onClick={()=>{setLoginMode('employee');setApiError('');setLoginInfo('')}}>{en?'Sign in with Employee ID':'Masuk dengan ID Karyawan'}</button>}
           {loginMode!=='phone'&&<button onClick={()=>{setLoginMode('phone');setApiError('');setLoginInfo('')}}>{en?'Sign in with phone number':'Masuk dengan nomor telepon'}</button>}
           {loginMode!=='sso'&&<button onClick={()=>{setLoginMode('sso');setApiError('');setLoginInfo('')}}>{en?'Sign in with SAML SSO':'Masuk dengan SAML SSO'}</button>}
           {loginMode!=='email'&&<button onClick={()=>{setLoginMode('email');setApiError('');setLoginInfo('')}}>{en?'Sign in with email':'Masuk dengan email'}</button>}
         </div>
         <button className="loginForgot" onClick={()=>{setLoginMode('forgot');setApiError('');setLoginInfo('')}}>{en?'Forgot password':'Lupa kata sandi'}</button>
       </section>
       <aside className="loginVisual" aria-hidden="true">
         <div className="loginVisualCopy"><h2>{en?'Manage attendance, people & payroll':'Kelola absensi, karyawan & penggajian'}</h2><p>{en?'One secure workspace for attendance, approvals, employee data, and payroll reports.':'Satu ruang kerja aman untuk absensi, persetujuan, data karyawan, dan laporan penggajian.'}</p></div>
         <div className="loginGridFloor"/><div className="loginLogoTile"><img src="lockin-logo.svg" alt=""/></div>
         <div className="loginStatusStack">
           <div className="loginStatusTrack">
             {[0,1].map(copy=><div className="loginStatusGroup" key={copy} aria-hidden={copy===1||undefined}>
               {loginStatusCards.map(card=><div className="loginStatusCard" key={card.title}><span className="statusDot"/><p><b>{card.title}</b><small>{card.detail}</small></p><em>{card.state}</em></div>)}
             </div>)}
           </div>
         </div>
       </aside>
      </div>
       <footer className="loginFooter reveal">
         <div className="loginLegal">
           <button onClick={()=>setLoginInfo(en?'Privacy: Lockin processes employee data only for HRIS and attendance under company authorization.':'Privasi: Lockin memproses data karyawan hanya untuk HRIS dan absensi atas izin perusahaan.')}>{en?'Privacy policy':'Kebijakan privasi'}</button><span>•</span>
           <button onClick={()=>setLoginInfo(en?'Terms: use only your own account and keep your password private.':'Ketentuan: gunakan akunmu sendiri dan jaga kata sandi tetap rahasia.')}>{en?'Terms of use':'Ketentuan penggunaan'}</button><span aria-hidden="true">•</span>
           <button onClick={()=>setLoginInfo(en?'Lockin Account is the single sign-in for Lockin HRIS and Attendance.':'Akun Lockin adalah akses tunggal untuk Lockin HRIS dan Absensi.')}>{en?'About Lockin Account':'Tentang Akun Lockin'}</button>
         </div>
         <label className="loginLang"><span className="srOnly">{en?'Language':'Bahasa'}</span><PilihCustom value={loginLang} onChange={e=>setLoginLang(e.target.value as 'id'|'en')}><option value="id">Bahasa Indonesia</option><option value="en">English</option></PilihCustom></label>
         <div className="loginFootBrand"><img className="lockinLogo" src="lockin-logo.svg" alt="Logo Lockin"/><b>lockin</b></div>
         <p>{en?'One account for Lockin HRIS and Attendance':'Satu akun untuk Lockin HRIS dan Absensi'}<br/>© 2026 PT Jumpwin Sports Indonesia</p>
       </footer>
     </main>
     {toast&&<div className="toast">{toast}</div>}
   </div>;
 }

 const simpanProfilServer=async(section:string,empId:number,data:any)=>{
   const ok=await simpanRecordServer('profile_sections',empId+':'+section,empId,{section,data});
   if(ok&&section==='payrollinfo'){
     await simpanRecordServer('payroll_components',String(empId),empId,{
       gajiPokok:Number(data.gajiPokok)||0,tunjanganProfesi:Number(data.tunjanganProfesi)||0,
       tunjanganPosisi:Number(data.tunjanganPosisi)||0,biayaBpjsKes:data.biayaBpjsKes||'Ditanggung karyawan',
       ptkp:data.ptkp||'TK/0'});
   }
   return ok;};
 const unggahBerkasProfil=async(f:File,orang:any)=>{
   if(f.size>2*1024*1024)return say('Berkas melebihi 2 MB. Kompres dulu.');
   if(server){try{const dataUrl=await new Promise<string>((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(String(r.result));r.onerror=reject;r.readAsDataURL(f)});
     const j=await api('/api/employee-files',token,{method:'POST',body:JSON.stringify({employee_id:orang.id,category:'Dokumen karyawan',file:{name:f.name,dataUrl}})});
     setProfFiles([j.file,...profFiles]);say('Berkas '+f.name+' terunggah ke server.');}catch(err){gagal(err)}return}
   const item={id:Date.now(),empId:orang.id,name:f.name,cat:'Dokumen karyawan',by:user.name};
   const next=[item,...profFiles];setProfFiles(next);localStorage.setItem('lockin-profileFiles',JSON.stringify(next));
   say('Mode lokal: nama berkas dicatat di browser ini. Di VPS isi file terunggah ke server.');};
 const hapusBerkasProfil=async(f:any)=>{
   if(!confirm('Hapus berkas ini?'))return;
   if(server){try{await api('/api/employee-files/'+f.id,token,{method:'DELETE'})}catch(err){return gagal(err)}}
   const next=profFiles.filter((x:any)=>x.id!==f.id);setProfFiles(next);
   if(!server)localStorage.setItem('lockin-profileFiles',JSON.stringify(next));say('Berkas dihapus.');};
 const unduhBerkasProfil=async(f:any)=>{
   if(!server)return say('Mode lokal hanya mencatat nama berkas. Isi file tersedia setelah diunggah di VPS.');
   try{const r=await fetch('/api/employee-files/'+f.id+'/download',{headers:{Authorization:'Bearer '+token}});
     if(!r.ok)throw new Error('Unduhan gagal.');
     const url=URL.createObjectURL(await r.blob());const a=document.createElement('a');a.href=url;a.download=f.name;a.click();URL.revokeObjectURL(url);
   }catch(err){gagal(err)}};
 const deptOptions=[...new Set([...DEPTS,...masterItems.filter((x:any)=>x.kind==='organisasi').map((x:any)=>x.name),...emps.map(e=>e.dept)].filter(Boolean))];
 const nav:[View,string,string][]=isKaryawan
   ?[['home','home','Beranda ESS'],['profile','user','Profil Saya'],['payroll','pay','Slip Gaji Saya']]
   :[['home','home','Beranda'],['profile','user','Profil Karyawan']];
 const saya=emps.find(e=>e.id===user.employeeId);
 const ownEmpId=user.employeeId??0;
 const ownEmp=saya||emps.find(e=>e.id===ownEmpId);
 const ownShiftName=ownEmp?namaShiftEfektif(ownEmp,today()):'Kantor';
 const ownShift=shiftDariNama(ownShiftName)||SHIFT_OFF;
 const ownOff=shiftOff(ownShift);
 const attSayaHariIni=atts.filter(a=>a.empId===ownEmpId&&a.date===today());
 const clockInSaya=attSayaHariIni.find(a=>a.type==='Masuk');
 const clockOutSaya=attSayaHariIni.find(a=>a.type==='Pulang');
 const bisaMemutuskan=(r:Req)=>isSuper||(isKaryawan&&r.approverType==='job_position'&&!!saya&&saya.level===r.approverPosition&&r.empId!==user.employeeId);
 const reqTampil=isKaryawan?reqs.filter(r=>r.empId===user.employeeId||bisaMemutuskan(r)):reqs;
 const pendingSaya=reqTampil.filter(r=>r.status==='Menunggu'&&(isSuper||bisaMemutuskan(r))).length;

 const request=(kind:string)=>setModal({type:'request',kind});
 const blokirBentrok=(empId:number,policy:string,start:string,end:string)=>leaveBlocks.find((b:any)=>b.active&&b.start<=end&&b.end>=start&&(!b.policy||b.policy===policy)&&(!b.scope||['Semua departemen','Semua karyawan','Semua'].includes(b.scope)||b.scope===emps.find(x=>x.id===empId)?.dept));
 const saldoCuti=(emp:any,date=today())=>infoCutiTahunan(emp,reqs,leaveTx,date,Number(settings.cutiTahunanPerTahun)||12);
 const submitRequest=async(e:any)=>{e.preventDefault();const f=new FormData(e.currentTarget);
   const kind=String(f.get('kind'));const date=String(f.get('date'));
   const endDate=String(f.get('endDate')||date);const policy=String(f.get('policy')||(kind==='Cuti'?'Cuti Tahunan':''));
   const days=Math.max(1,Math.round((new Date(endDate).getTime()-new Date(date).getTime())/86400000)+1);
   const payload={empId:Number(f.get('empId')),kind,date,endDate,days,policy,reason:String(f.get('reason'))};
   if(kind==='Lembur'&&(isAdmin||payload.empId!==user.employeeId))
     return say('Lembur tidak diinput Admin/orang lain. Durasi lembur otomatis dari clock out user sendiri setelah jam pulang shift.');
   const pemohon=emps.find(x=>x.id===payload.empId);
   const blokir=blokirBentrok(payload.empId,policy,date,endDate); if(blokir&&['Cuti','Sakit','Izin'].includes(kind))return say('Tanggal masuk blokir cuti '+blokir.start+' s.d. '+blokir.end+'. Pengajuan ditolak otomatis.');
   if(policy==='Cuti Tahunan'&&pemohon){const sc=saldoCuti(pemohon,date);
     if(!sc.aktif)return say('Cuti tahunan '+pemohon.name+' belum aktif. Hak prorata '+sc.kuota+' hari aktif pada tanggal genap 1 tahun ('+sc.genap+').');
     if(days>sc.sisa)return say('Saldo cuti tahunan '+pemohon.name+' tinggal '+sc.sisa+' hari (kuota '+sc.kuota+', terpakai '+sc.terpakai+'), pengajuan '+days+' hari melebihi saldo.');}
   if(server){ try{await api('/api/requests',token,{method:'POST',body:JSON.stringify({employee_id:payload.empId,kind:payload.kind,request_date:payload.date,end_date:endDate,days,policy,reason:payload.reason})});await muatServer(token)}catch(err){return gagal(err)} }
   else setReqs([{id:Date.now(),...payload,status:'Menunggu',...ruteUntuk(emps.find(e=>e.id===payload.empId)?.level||'',rute)},...reqs]);
   setModal(null);say('Pengajuan terkirim — diteruskan ke '+(ruteUntuk(emps.find(e=>e.id===payload.empId)?.level||'',rute).approverType==='job_position'?('jabatan '+ruteUntuk(emps.find(e=>e.id===payload.empId)?.level||'',rute).approverPosition):'Super Admin (default)')+'.')};

 const buatPengajuanMobile=async(payload:any)=>{
   const emp=emps.find(e=>e.id===payload.empId);
   const ruteReq=ruteUntuk(emp?.level||'',rute);
   if(payload.kind==='Lembur'&&(isAdmin||payload.empId!==user.employeeId)){say('Lembur tidak diinput Admin/orang lain. Durasi lembur otomatis dari clock out kamu sendiri.');return false}
   if(payload.kind==='Lembur'&&(payload.detail?.shift==='OFF'||(emp&&namaShiftEfektif(emp,payload.date)==='OFF'))){say('Tanggal itu OFF (libur/ganti hari), lembur tidak bisa diajukan.');return false}
   if(payload.kind==='Ganti Shift'&&!shiftDariNama(payload.detail?.shiftBaru)){say('Shift tujuan tidak ditemukan.');return false}
   const blokirM=blokirBentrok(payload.empId,payload.policy||'',payload.date,payload.endDate||payload.date); if(blokirM&&['Cuti','Sakit','Izin'].includes(payload.kind)){say('Tanggal masuk blokir cuti '+blokirM.start+' s.d. '+blokirM.end+'. Pengajuan ditolak otomatis.');return false}
   if(payload.policy==='Cuti Tahunan'&&emp){const sc=saldoCuti(emp,payload.date);
     if(!sc.aktif){say('Cuti tahunanmu belum aktif. Hak prorata '+sc.kuota+' hari aktif pada tanggal genap 1 tahun ('+sc.genap+').');return false}
     if((payload.days||1)>sc.sisa){say('Saldo cuti tahunanmu tinggal '+sc.sisa+' hari (kuota '+sc.kuota+', terpakai '+sc.terpakai+'), pengajuan '+(payload.days||1)+' hari melebihi saldo.');return false}}
   if(server){try{await api('/api/requests',token,{method:'POST',body:JSON.stringify({employee_id:payload.empId,kind:payload.kind,request_date:payload.date,end_date:payload.endDate||payload.date,days:payload.days||1,policy:payload.policy||'',reason:payload.reason,detail:payload.detail||{},attachments:payload.attachments||[]})});await muatServer(token)}catch(err){gagal(err);return false}}
   else setReqs((prev:Req[])=>[{id:Date.now(),...payload,status:'Menunggu',...ruteReq},...prev]);
   say('Pengajuan '+payload.kind+' terkirim — diteruskan ke '+(ruteReq.approverType==='job_position'?('jabatan '+ruteReq.approverPosition):'Super Admin (default)')+'.');
   return true;
 };
 const putuskan=async(r:Req,keputusan:'Disetujui'|'Ditolak')=>{
   if(!server&&!bisaMemutuskan(r))return say('Pengajuan ini diteruskan ke '+labelApprover(r)+'. Akunmu tidak bisa memutuskannya.');
   const kebijakan=r.policy||(r.kind==='Cuti'?'Cuti Tahunan':'');
   const hari=r.days||1;const pemohon=emps.find(x=>x.id===r.empId);
   if(keputusan==='Disetujui'&&kebijakan==='Cuti Tahunan'&&r.status!=='Disetujui'&&pemohon){const sc=saldoCuti(pemohon,r.date);
     if(!sc.aktif)return say('Cuti tahunan belum aktif sampai tanggal genap 1 tahun ('+sc.genap+').');
     if(hari>sc.sisa)return say('Saldo cuti tahunan '+pemohon.name+' tinggal '+sc.sisa+' hari, tidak cukup untuk '+hari+' hari.');}
   if(server){ try{await api(`/api/requests/${r.id}/decide`,token,{method:'POST',body:JSON.stringify({decision:keputusan})});await muatServer(token)}catch(err){return gagal(err)} }
   else{
     setReqs(reqs.map(x=>x.id===r.id?{...x,status:keputusan}:x));
     if(r.detail?.earlyClockOut)catatAttLog(r.empId,r.date,keputusan==='Disetujui'?'Pulang awal disetujui':'Pulang awal ditolak',
       labelPulangAwal(r.detail)+' · diputuskan oleh '+(user?.name||roleKey)+'.');
     if(keputusan==='Disetujui'&&r.kind==='Ganti Shift'&&r.detail?.shiftBaru&&pemohon){
       if(r.detail.shiftBaru===pemohon.shift)setRosterShifts((lama:any)=>{const baru={...lama};delete baru[pemohon.id+'|'+r.date];return baru});
       else setRosterShifts((lama:any)=>({...lama,[pemohon.id+'|'+r.date]:r.detail.shiftBaru}));
     }
     if(keputusan==='Disetujui'&&kebijakan==='Cuti Tahunan'&&r.status!=='Disetujui'&&pemohon){
       setEmps(emps.map(x=>x.id===pemohon.id?{...x,leaveBalance:Math.max(0,saldoCuti(pemohon,r.date).sisa-hari)}:x));
       setLeaveTx([{id:Date.now(),empId:pemohon.id,policy:'Cuti Tahunan',type:'Pemakaian',amount:-hari,start:r.date,end:r.endDate||r.date,note:'Pengajuan cuti tahunan disetujui',created:today()},...leaveTx]);
     }
   }
   say(keputusan==='Disetujui'?'Pengajuan disetujui.'+(kebijakan==='Cuti Tahunan'?' Saldo cuti tahunan berkurang '+hari+' hari.':''):'Pengajuan ditolak.')};
 const catatTx=async(tx:any)=>{
   if(server){try{await api('/api/leave-transactions',token,{method:'POST',body:JSON.stringify({tx})});await muatServer(token);return}catch(err){return gagal(err)}}
   setLeaveTx([tx,...leaveTx]);
   const emp=emps.find(e=>e.id===tx.empId);
   if(emp&&(tx.type==='Penetapan'||tx.type==='Penyesuaian'||tx.type==='Pemakaian')){
     const baru=Math.max(0,(tx.policy==='Cuti Tahunan'?saldoCuti(emp,tx.start||today()).sisa:(emp.leaveBalance||0))+tx.amount);
     setEmps(emps.map(x=>x.id===emp.id?{...x,leaveBalance:baru}:x));
   }};
 const simpanKaryawan=async(emp:Emp,editId?:number,diam=false)=>{
   const cekId=validasiIdKaryawan(emp.nik,emps,editId);
   if(cekId.error){say(cekId.error);window.setTimeout(()=>tandaiSalah('[data-employee-id-field="nik"]',cekId.error),0);return false}
   const empBersih={...emp,nik:cekId.nik!};
   if(server){ try{
     const body={...empKeBody(empBersih)};
     let tersimpan=empBersih;
     if(editId){const j=await api(`/api/employees/${editId}`,token,{method:'PUT',body:JSON.stringify(body)});tersimpan={...empBersih,...(j?.id?mapEmp(j):{})};}
     else{const j=await api('/api/employees',token,{method:'POST',body:JSON.stringify(body)});tersimpan=j?.id?mapEmp(j):empBersih;}
     await muatServer(token);
     setModal(null);if(!diam)say('Data karyawan tersimpan dengan ID '+tersimpan.nik+'.');return tersimpan;
   }catch(err){gagal(err);return false} }
   else{
     if(editId){const lama=emps.find(x=>x.id===editId);const tersimpan={...empBersih,id:editId,sourceId:lama?.sourceId||empBersih.sourceId};
       setEmps(emps.map(x=>x.id===editId?tersimpan:x));
       setAkunLogin(akunLogin.map((a:any)=>Number(a.employee_id)===Number(editId)?{...a,employee_code:tersimpan.nik}:a));
       simpanNomorIdBerikutnya(Math.max(bacaNomorIdBerikutnya(),(nomorIdKaryawan(tersimpan.nik)??-1)+1));
       setModal(null);if(!diam)say('Data karyawan tersimpan dengan ID '+tersimpan.nik+'.');return tersimpan}
     const tersimpan={...empBersih};
     simpanNomorIdBerikutnya(Math.max(bacaNomorIdBerikutnya(),(nomorIdKaryawan(tersimpan.nik)??-1)+1));
     setEmps([tersimpan,...emps]);
     setModal(null);if(!diam)say('Data karyawan tersimpan dengan ID '+tersimpan.nik+'.');return tersimpan;
   }};
 // Hapus != Resign. Resign: status berubah, data + riwayat tetap ada di
 // daftar Resign. Hapus: karyawan hilang dari daftar (server menonaktifkan
 // barisnya agar riwayat absensi lama tetap bisa diaudit, tidak tampil lagi).
 const hapusKaryawan=async(emp:Emp)=>{
   if(server){ try{await api(`/api/employees/${emp.id}`,token,{method:'DELETE'});await muatServer(token)}catch(err){return gagal(err)} }
   else{setEmps(emps.filter(x=>x.id!==emp.id));setAkunLogin(akunLogin.filter((a:any)=>a.employee_id!==emp.id));const sisa={...lifecycleChecks};delete sisa[kunciChecklist(emp.id,'onboarding')];delete sisa[kunciChecklist(emp.id,'offboarding')];setLifecycleChecks(sisa);}
   say(emp.name+' dihapus dari daftar karyawan. Ini bukan resign.')};
 const prosesResign=async(emp:Emp,tanggal:string,alasan:string)=>{
   const baru={...emp,status:'Resign',resignDate:tanggal,resignReason:alasan};
   if(server){ try{await api(`/api/employees/${emp.id}`,token,{method:'PUT',body:JSON.stringify(empKeBody(baru))});await muatServer(token)}catch(err){return gagal(err)} }
   else setEmps(emps.map(x=>x.id===emp.id?baru:x));
   say(emp.name+' berstatus Resign efektif '+tanggal+'. Data tetap tersimpan di daftar Resign.'); return true};
 const aktifkanKembali=async(emp:Emp)=>{
   const baru={...emp,status:'Tetap',resignDate:'',resignReason:''};
   if(server){ try{await api(`/api/employees/${emp.id}`,token,{method:'PUT',body:JSON.stringify(empKeBody(baru))});await muatServer(token)}catch(err){return gagal(err)} }
   else setEmps(emps.map(x=>x.id===emp.id?baru:x));
   say(emp.name+' diaktifkan kembali.'); return true};
 const simpanChecklist=async(emp:Emp,kind:JenisChecklist,items:any,note:string)=>{
   const kunci=kunciChecklist(emp.id,kind); const sebelum=lifecycleChecks;
   const entri={items,note,updatedBy:user?.name||ROLE_LABEL[roleKey]||roleKey,updatedAt:new Date().toISOString()};
   setLifecycleChecks({...lifecycleChecks,[kunci]:entri});
   if(server){ try{
     const j=await api(`/api/employee-checklists/${emp.id}/${kind}`,token,{method:'PUT',body:JSON.stringify({items,note})});
     const c=j.checklist; if(c)setLifecycleChecks((prev:any)=>({...prev,[kunci]:{items:c.items||items,note:c.note||'',updatedBy:c.updated_by_name||entri.updatedBy,updatedAt:c.updated_at||entri.updatedAt}}));
   }catch(err){setLifecycleChecks(sebelum);return gagal(err)} }
   say('Checklist '+(kind==='onboarding'?'Onboarding':'Offboarding')+' '+emp.name+' tersimpan.'); return true};
 const prosesResignMassal=async(ids:number[],tanggal=today(),alasan='Pengunduran diri')=>{
   const target=emps.filter(x=>ids.includes(x.id));
   if(server){ try{ for(const emp of target){ await api(`/api/employees/${emp.id}`,token,{method:'PUT',body:JSON.stringify(empKeBody({...emp,status:'Resign',resignDate:tanggal,resignReason:alasan}))}); } await muatServer(token); }catch(err){return gagal(err)} }
   else setEmps(emps.map(x=>ids.includes(x.id)?{...x,status:'Resign',resignDate:tanggal,resignReason:alasan}:x));
   say(target.length+' karyawan diproses pengunduran dirinya efektif '+tanggal+'.'); return true};
 const ubahShiftKaryawan=async(emp:Emp,shiftBaru:string)=>{
   if(server){ try{
     await api(`/api/employees/${emp.id}`,token,{method:'PUT',body:JSON.stringify({nik:emp.nik,name:emp.name,department:emp.dept,level:emp.level,status:emp.status,gender:emp.gender,shift_name:shiftBaru,join_date:emp.join||null,leave_balance:emp.leaveBalance})});
     await muatServer(token);
   }catch(err){return gagal(err)} }
   else setEmps(emps.map(x=>x.id===emp.id?{...x,shift:shiftBaru}:x));
   say('Jadwal '+emp.name+' diubah ke '+shiftBaru)};
 const tambahShift=async(s:Shift)=>{
   if(shiftOff(s)||shifts.some(x=>x.name.toLowerCase()===s.name.trim().toLowerCase()))return say('Nama shift sudah ada. OFF adalah shift sistem libur/ganti hari dan tidak bisa dibuat ulang.');
   if(server){ try{await api('/api/shifts',token,{method:'POST',body:JSON.stringify({name:s.name,start_time:s.start,end_time:s.end,grace_minutes:s.grace})});await muatServer(token)}catch(err){return gagal(err)} }
   else setShifts(pastikanShiftOff([...shifts,s]));
   setModal(null);say('Shift ditambahkan.')};
 const hapusShift=async(s:Shift)=>{
   if(shiftOff(s))return say('OFF adalah shift sistem libur/ganti hari dan tidak bisa dihapus.');
   if(server){ try{await api(`/api/shifts/${s.id}`,token,{method:'DELETE'});await muatServer(token)}catch(err){return gagal(err)} }
   else setShifts(shifts.filter(x=>x.id!==s.id));
   say('Shift '+s.name+' dihapus.')};;

 const getGps=(diam=false)=>{
   if(!navigator.geolocation){say('GPS tidak didukung browser ini.');return}
   setGpsBusy(true);
   let terbaik:any=null;let selesai=false;
   const baca=(p:GeolocationPosition)=>{
     const d=distM(settings.lat,settings.lng,p.coords.latitude,p.coords.longitude);
     const hasil={lat:p.coords.latitude,lng:p.coords.longitude,acc:Math.round(p.coords.accuracy),dist:d,timestamp:p.timestamp};
     if(!terbaik||hasil.acc<terbaik.acc)terbaik=hasil;
     return hasil;
   };
   const akhir=(hasil:any)=>{
     if(selesai)return;selesai=true;navigator.geolocation.clearWatch(watchId);setGpsBusy(false);
     if(!hasil){say('Izin lokasi ditolak atau GPS belum terbaca. Aktifkan GPS di area terbuka lalu coba lagi.');return}
     setGps(hasil);
     if(!diam){
       const batas=settings.gpsAccuracyMax??50;
       const dalam=settings.radiusStrict===false?hasil.dist<=settings.radius:hasil.dist+hasil.acc<=settings.radius;
       say(hasil.acc>1000?`Perangkat/browser ini tidak memberi GPS presisi (akurasi ±${hasil.acc.toLocaleString('id-ID')} m). Ini biasanya lokasi perkiraan PC/jaringan, bukan GPS HP. Buka Lockin dari HP, aktifkan Lokasi presisi, lalu ambil GPS ulang.`
         :hasil.acc>batas?`GPS belum cukup akurat (±${hasil.acc} m, batas ±${batas} m). Pindah ke area terbuka lalu muat ulang.`
         :dalam?'Lokasi terbukti di dalam radius ketat kantor.':'Di luar radius ketat — clock tetap tercatat dan masuk persetujuan.');
     }
   };
   const watchId=navigator.geolocation.watchPosition(p=>{
     const hasil=baca(p);setGps(hasil);
     if(hasil.acc<=20)akhir(hasil);
   },()=>akhir(terbaik),{enableHighAccuracy:true,timeout:10000,maximumAge:0});
   window.setTimeout(()=>akhir(terbaik),6500);
 };
 const ambilKalibrasiGps=()=>{
   if(!isSuper)return say('Kalibrasi titik kantor hanya untuk Super Admin.');
   if(!navigator.geolocation)return say('GPS tidak didukung browser ini. Buka Lockin di HP yang berada di titik kantor.');
   if(kalibrasiBusy)return;
   setKalibrasiBusy(true);setKalibrasiGps(null);setKalibrasiProgres('Mencari sampel GPS presisi… tetap di titik kantor dan area terbuka.');
   const samples:any[]=[];let selesai=false;let watchId=0;
   const akhir=(pesanError='')=>{
     if(selesai)return;selesai=true;navigator.geolocation.clearWatch(watchId);setKalibrasiBusy(false);
     const hasil=ringkasSampelKalibrasi(samples,{lat:settings.lat,lng:settings.lng},settings.gpsAccuracyMax??50);
     if(!hasil){
       const terbaik=samples.length?Math.min(...samples.map(x=>x.acc)):null;
       setKalibrasiProgres('');
       say(pesanError||(terbaik?`GPS belum cukup akurat untuk kalibrasi (terbaik ±${terbaik} m, batas ±${Math.min(50,settings.gpsAccuracyMax??50)} m). Pindah ke area terbuka, tunggu beberapa detik, lalu coba lagi.`:'Izin lokasi ditolak atau GPS belum terbaca. Aktifkan GPS lalu coba lagi.'));
       return;
     }
     setKalibrasiGps(hasil);setKalibrasiProgres('');
     setGps({lat:hasil.lat,lng:hasil.lng,acc:hasil.akurasiEstimasi,dist:hasil.jarakDariTitikLama,timestamp:Date.now()});
     say(`Kalibrasi selesai: ${hasil.jumlahDipakai} sampel akurat dipakai. Periksa hasil lalu konfirmasi sebelum simpan.`);
   };
   watchId=navigator.geolocation.watchPosition(pos=>{
     const sampel={lat:pos.coords.latitude,lng:pos.coords.longitude,acc:Math.round(pos.coords.accuracy),timestamp:pos.timestamp};
     samples.push(sampel);
     setGps({...sampel,dist:distM(settings.lat,settings.lng,sampel.lat,sampel.lng)});
     const akurat=samples.filter(x=>x.acc<=Math.min(50,settings.gpsAccuracyMax??50)).length;
     setKalibrasiProgres(`Mengambil sampel GPS… ${samples.length} sampel masuk, ${akurat} cukup akurat. Tetap diam di titik kantor.`);
     if(akurat>=8)akhir();
   },err=>akhir(err?.code===1?'Izin lokasi ditolak. Aktifkan izin lokasi untuk Lockin lalu coba lagi.':''),{enableHighAccuracy:true,timeout:15000,maximumAge:0});
   window.setTimeout(()=>akhir(),10000);
 };
 const simpanKalibrasiGps=async()=>{
   if(!isSuper||!kalibrasiGps)return;
   const baru={...settings,lat:kalibrasiGps.lat,lng:kalibrasiGps.lng};
   if(server){try{const tersimpan=await api('/api/settings',token,{method:'PUT',body:JSON.stringify(baru)});
     setSettings((lama:any)=>({...lama,...tersimpan,quota:'unlimited'}));await muatServer(token)}catch(err){return gagal(err)}}
   else{simpanSettingsLokal(baru);setSettings(baru)}
   setGps((lama:any)=>lama?{...lama,dist:distM(baru.lat,baru.lng,lama.lat,lama.lng)}:lama);
   setKalibrasiGps(null);
   say(server?`Titik kantor tersimpan terpusat di server (${baru.lat.toFixed(7)}, ${baru.lng.toFixed(7)}). Semua HP memakai titik yang sama.`
     :`Titik kantor tersimpan hanya di browser ini (${baru.lat.toFixed(7)}, ${baru.lng.toFixed(7)}). HP/browser lain tidak ikut berubah; gunakan VPS agar terpusat.`);
 };
 const bukaKalibrasiGps=()=>{
   if(!isSuper)return say('Kalibrasi titik kantor hanya untuk Super Admin.');
   setClockFlow(null);setSettingsTab('umum');go('settings',true);
   window.setTimeout(()=>document.getElementById('kalibrasi-gps')?.scrollIntoView({behavior:'smooth',block:'start'}),180);
 };
 const startCam=async()=>{try{const s=await navigator.mediaDevices.getUserMedia({video:{facingMode:'user'},audio:false});streamRef.current=s;setCamOn(true);setTimeout(()=>{if(videoRef.current)videoRef.current.srcObject=s},50)}catch{say('Kamera tidak bisa dibuka. Pakai tombol upload foto.')}};
 const stopCam=()=>{streamRef.current?.getTracks().forEach(t=>t.stop());setCamOn(false)};
 const capture=()=>{const v=videoRef.current;if(!v)return;const c=document.createElement('canvas');const w=640;c.width=w;c.height=Math.round(w*v.videoHeight/Math.max(1,v.videoWidth));c.getContext('2d')?.drawImage(v,0,0,c.width,c.height);setSelfie(c.toDataURL('image/jpeg',0.72));stopCam();say('Selfie terambil & terkompres (±80–120 KB).')};
 const uploadSelfie=(f:File)=>{const img=new Image();img.onload=()=>{const c=document.createElement('canvas');const w=Math.min(640,img.width);c.width=w;c.height=Math.round(w*img.height/img.width);c.getContext('2d')?.drawImage(img,0,0,c.width,c.height);setSelfie(c.toDataURL('image/jpeg',0.72));say('Foto terunggah & terkompres.')};img.src=URL.createObjectURL(f)};
 const clock=async(type:'Masuk'|'Pulang',catatan='')=>{
    const sudahMasuk=atts.some(a=>a.empId===ownEmpId&&a.date===today()&&a.type==='Masuk');
    if(ownOff&&type==='Masuk'){say('Hari ini jadwal kamu OFF (libur/ganti hari), clock in tidak diperlukan.');return null}
    if(ownOff&&type==='Pulang'&&!sudahMasuk){say('Hari ini jadwal kamu OFF dan belum ada clock in, clock out tidak diperlukan.');return null}
    if(settings.gps&&!gpsTerkini){tandaiSalah('[data-validasi="gps"]','Ambil lokasi GPS dulu.');say('Ambil lokasi GPS dulu.');return null}
    // Swafoto opsional seperti Talenta mobile; GPS tetap mengikuti pengaturan Super Admin.
    const now=new Date();const time=now.toTimeString().slice(0,5);
    if(settings.gps&&gpsTerkini&&(gpsTerkini.acc>(settings.gpsAccuracyMax??50)||Math.abs(Date.now()-(gpsTerkini.timestamp||0))>60000)){
      tandaiSalah('[data-validasi="gps"]','GPS belum cukup akurat atau sudah basi. Muat ulang GPS di area terbuka.');
      say(gpsSangatTidakPresisi?peringatanGpsTidakPresisi:`GPS belum cukup akurat (±${gpsTerkini.acc} m, batas ±${settings.gpsAccuracyMax??50} m) atau sudah basi. Muat ulang GPS lalu segera kirim.`);
      return null;
    }
    const outside=!!(gpsTerkini&&(settings.radiusStrict===false?gpsTerkini.dist>settings.radius:gpsTerkini.dist+gpsTerkini.acc>settings.radius));
    const menit=(v:string)=>Number(v.slice(0,2))*60+Number(v.slice(3,5));
    let selisih=ownShift.start?menit(time)-menit(ownShift.start):0; if(selisih<-720)selisih+=1440;
    const telat=!ownOff&&type==='Masuk'&&selisih>toleransiTelatMenit(settings);
    const awalMenit=!ownOff&&type==='Pulang'?pulangLebihAwalMenit(ownShift,time):0;
    if(awalMenit>0&&!catatan.trim()){
      tandaiSalah('[data-validasi="alasan-pulang-awal"]','Alasan pulang lebih awal wajib diisi.');
      say(`Clock out ${awalMenit} menit sebelum jam selesai shift (${ownShift.end}). Isi alasan pulang lebih awal dulu; clock out akan masuk persetujuan atasan/Super Admin.`);
      return null;
    }
    const detailAwal=awalMenit>0?{earlyClockOut:true,shiftName:ownShiftName,shiftStart:ownShift.start,shiftEnd:ownShift.end,clockOut:time,earlyMinutes:awalMenit,earlyReason:catatan.trim(),outsideRadius:outside}:outside?{outsideRadius:true}:{};
    const status=outside?'Di luar radius':awalMenit>0?'Pulang lebih awal':telat?'Telat':'Tepat waktu';
    const note=catatan.trim()||(outside?'Menunggu persetujuan':selfie?'GPS + swafoto':'GPS · swafoto opsional tidak diambil');
    if(server){
      try{
        const j=await api('/api/attendance/clock',token,{method:'POST',body:JSON.stringify({employee_id:ownEmpId,type,lat:gpsTerkini?.lat,lng:gpsTerkini?.lng,accuracy:gpsTerkini?.acc,gps_timestamp:gpsTerkini?.timestamp,selfie,note:catatan.trim(),early_reason:awalMenit>0?catatan.trim():'',idempotency_key:ownEmpId+'-'+today()+'-'+type})});
        await muatServer(token); setSelfie('');
        return {type,time,status:j.status||status,outside:j.status==='Di luar radius'||!!j.detail?.outsideRadius,telat:(j.status||status)==='Telat',dist:j.distance??gpsTerkini?.dist,lemburMenit:type==='Pulang'?lemburDariClockOut(ownShift,time):0,awalMenit:j.earlyMinutes??awalMenit,alasanAwal:catatan.trim()};
      }catch(err){gagal(err);return null}
    }
    const rec:Att={id:Date.now(),empId:ownEmpId,date:today(),type,time,lat:gpsTerkini?.lat,lng:gpsTerkini?.lng,dist:gpsTerkini?.dist,acc:gpsTerkini?.acc,status,selfie,note,detail:detailAwal};
    setAtts([rec,...atts]);
    if(outside||awalMenit>0)setReqs([{id:Date.now()+1,empId:rec.empId,kind:'Koreksi Absensi',date:today(),
      reason:awalMenit>0?`Pulang lebih awal ${awalMenit} menit (shift ${ownShiftName} ${ownShift.start}–${ownShift.end}, clock out ${time}): ${catatan.trim()}${outside?` · juga di luar radius ketat (${gpsTerkini.dist} m, akurasi ±${gpsTerkini.acc} m, radius ${settings.radius} m)`:''}`
        :`Absen ${type} di luar radius ketat (${gpsTerkini.dist} m, akurasi ±${gpsTerkini.acc} m, radius ${settings.radius} m)`,
      status:'Menunggu',detail:{...detailAwal,attendance_id:rec.id,distance:gpsTerkini.dist,accuracy:gpsTerkini.acc},...ruteUntuk(ownEmp?.level||'',rute)},...reqs]);
    if(awalMenit>0)catatAttLog(rec.empId,today(),'Pulang lebih awal',labelPulangAwal(detailAwal)+' · menunggu persetujuan.');
    setSelfie('');
    return {type,time,status,outside,telat,dist:gpsTerkini?.dist,lemburMenit:type==='Pulang'?lemburDariClockOut(ownShift,time):0,awalMenit,alasanAwal:catatan.trim()};
  };
 const openClock=(type:'Masuk'|'Pulang')=>{
   const sudahMasuk=atts.some(a=>a.empId===ownEmpId&&a.date===today()&&a.type==='Masuk');
   if(ownOff&&type==='Masuk')return say('Hari ini jadwal kamu OFF (libur/ganti hari), clock in tidak diperlukan.');
   if(ownOff&&type==='Pulang'&&!sudahMasuk)return say('Hari ini jadwal kamu OFF dan belum ada clock in, clock out tidak diperlukan.');
   setClockNote('');setClockFlow({type,step:'map'});if(settings.gps)getGps(true)};
 const submitClock=async()=>{if(!clockFlow||clockBusy)return;setClockBusy(true);const hasil=await clock(clockFlow.type,clockNote);setClockBusy(false);if(hasil)setClockFlow({type:clockFlow.type,step:'success',hasil})};

 const empKeBody=(emp:Emp)=>({nik:emp.nik,name:emp.name,department:emp.dept,level:emp.level,status:emp.status,gender:emp.gender,shift_name:emp.shift,join_date:emp.join||null,leave_balance:emp.leaveBalance,
   position:emp.position||'',level_raw:emp.levelRaw||'',status_raw:emp.statusRaw||'',resign_date:emp.resignDate||null,resign_reason:emp.resignReason||'',end_date:emp.endDate||null,sign_date:emp.signDate||null,
   email:emp.email||'',phone:emp.phone||'',phone_alt:emp.phoneAlt||'',birth_place:emp.birthPlace||'',birth_date:emp.birthDate||null,
   marital:emp.marital||'',religion:emp.religion||'',blood:emp.blood||'',address_ktp:emp.addressKtp||'',address_domisili:emp.addressDomisili||'',
   barcode:emp.barcode||'',branch:emp.branch||'',approval_line:emp.approvalLine||'',manager:emp.manager||'',grade:emp.grade||'',kelas:emp.kelas||'',
   nik_ktp:emp.nikKtp||'',npwp:emp.npwp||'',ptkp:emp.ptkp||'',tax_status:emp.taxStatus||'',tax_config:emp.taxConfig||'',
   bank_name:emp.bankName||'',bank_account:emp.bankAccount||'',bank_holder:emp.bankHolder||'',bpjs_tk:emp.bpjsTk||'',bpjs_kes:emp.bpjsKes||'',
   passport:emp.passport||'',passport_exp:emp.passportExp||null,source_employee_id:emp.sourceId||''});
 // Ekspor karyawan: pilih filter (aktif / aktif+resign / resign) -> Oke ->
 // file .xlsx 54 kolom dibuat, hasilnya muncul di Inbox (Pembuat Laporan)
 // untuk diunduh, sama seperti alur ekspor HRIS.
 const buatEksporKaryawan=async(cakupan:string)=>{
   let sumber=emps;
   if(server){try{const semua=await api('/api/employees?semua=1',token);sumber=semua.map(mapEmp);}catch(err){return gagal(err)}}
   const resign=(e:Emp)=>!!e.resignDate||e.status==='Resign';
   const terpilih=sumber.filter(e=>cakupan==='aktif'?!resign(e):cakupan==='resign'?resign(e):true)
     .sort((a,b)=>a.name.localeCompare(b.name));
   if(!terpilih.length)return say('Tidak ada karyawan pada filter itu, ekspor dibatalkan.');
   const blob=await buatXlsx(EMPLOYEE_HEADERS,terpilih.map(e=>empKeBaris(e,{superAdmin:isSuper,company:settings.company,hariIni:today()})));
   const cap=new Date();const pad=(n:number)=>String(n).padStart(2,'0');
   const namaFile=`Employee_${cap.getFullYear()}${pad(cap.getMonth()+1)}${pad(cap.getDate())}${pad(cap.getHours())}${pad(cap.getMinutes())}${pad(cap.getSeconds())}.xlsx`;
   const dataUrl=await new Promise<string>(res=>{const fr=new FileReader();fr.onload=()=>res(String(fr.result));fr.readAsDataURL(blob);});
   const label=cakupan==='aktif'?'Karyawan aktif saja':cakupan==='resign'?'Karyawan resign saja':'Aktif + resign (semua)';
   setExportJobs([{id:Date.now(),title:'Ekspor Karyawan Selesai',cat:'Pembuat Laporan',namaFile,jumlah:terpilih.length,filter:label,ukuran:blob.size,
     waktu:cap.toLocaleString('id-ID'),dataUrl,oleh:user.name},...exportJobs]);
   say(`Ekspor ${terpilih.length} karyawan selesai — hasilnya ada di Inbox (lonceng) untuk diunduh.`);
 };
 const hitungEkspor=async()=>{
   if(!server)return null;
   try{const semua=(await api('/api/employees?semua=1',token)).map(mapEmp);
     const r=semua.filter((e:Emp)=>!!e.resignDate||e.status==='Resign').length;
     return {aktif:semua.length-r,resign:r,semua:semua.length};}catch{return null}};
 const unduhEkspor=(job:any)=>{
   const a=document.createElement('a');a.href=job.dataUrl;a.download=job.namaFile;a.click();
   say(job.namaFile+' terunduh ('+job.jumlah+' karyawan, filter: '+job.filter+').');};
 // Impor karyawan dari .xlsx/.csv 54 kolom. Mode 'perbarui': Employee ID sama
 // diperbarui (shift & saldo cuti lama dipertahankan); mode 'tambah': yang
 // sudah ada dilewati. Admin: kolom sensitif tidak disimpan.
 const imporKaryawan=async(rows:Record<string,string>[],modeImpor:string)=>{
   // Employee ID di file adalah ID sumber. Baris baru diberi ID JWN otomatis;
   // ID JWN yang benar-benar kosong dipertahankan (ekspor Lockin / nomor data
   // terhapus), sedangkan ID aktif/resign yang masih tersimpan tidak pernah
   // diberikan ke orang lain. ID sumber lama disimpan agar impor ulang
   // memperbarui orang yang sama. ID kosong boleh: tetap diberi JWN baru,
   // tetapi impor ulang file tanpa ID bisa duplikat.
   const masuk=rows.map(r=>barisKeEmp(r,isSuper)).filter((e:any)=>e.name&&e.dept);
   const dilewati=rows.length-masuk.length;
   if(server){
     try{
       const j=await api('/api/employees/import',token,{method:'POST',body:JSON.stringify({mode:modeImpor,rows:masuk.map((e:any)=>empKeBody(e))})});
       await muatServer(token);
       say(`Impor selesai: ${j.baru} baru, ${j.diperbarui} diperbarui, ${j.dilewati+dilewati} dilewati.`);
       return true;
     }catch(err){gagal(err);return false}
   }
   let nextId=Math.max(0,...emps.map(e=>e.id))+1;
   let nomorBerikut=nomorIdBerikutnya(emps,bacaNomorIdBerikutnya());
   let baru=0,diperbarui=0,lewat=dilewati;const hasil=[...emps];
   const kunci=(v:any)=>String(v||'').replace(/\s+/g,'').toUpperCase();
   for(const e of masuk){
     const idSumber=String(e.nik||'').trim();
     const idSumberJwn=normalisasiIdKaryawan(idSumber);
     const lama=idSumber?hasil.find(x=>normalisasiIdKaryawan(x.nik)===(idSumberJwn||kunci(idSumber)))
       ||hasil.find(x=>x.sourceId&&kunci(x.sourceId)===kunci(idSumber)):undefined;
     if(lama){
       if(modeImpor!=='perbarui'){lewat++;continue;}
       const i=hasil.findIndex(x=>x.id===lama.id);
       hasil[i]={...lama,...e,id:lama.id,nik:lama.nik,sourceId:lama.sourceId||(idSumberJwn!==normalisasiIdKaryawan(lama.nik)?idSumber:''),
         shift:lama.shift,leaveBalance:lama.leaveBalance};
       diperbarui++;
     }else{
       const nik=idSumberJwn&&!hasil.some(x=>normalisasiIdKaryawan(x.nik)===idSumberJwn)
         ?idSumberJwn:formatIdKaryawan(nomorBerikut);
       nomorBerikut=Math.max(nomorBerikut,(nomorIdKaryawan(nik)??-1)+1);
       const emp:Emp={...e,id:nextId++,nik,sourceId:idSumberJwn!==nik?idSumber:'',shift:'Pagi',leaveBalance:kuotaCutiTahunan(e.join,Number(today().slice(0,4)))&&today()>=tanggalGenapSatuTahun(e.join)?kuotaCutiTahunan(e.join,Number(today().slice(0,4))):0};
       hasil.push(emp);baru++;
     }
   }
   simpanNomorIdBerikutnya(nomorBerikut);
   setEmps(hasil);
   say(`Impor selesai: ${baru} baru, ${diperbarui} diperbarui, ${lewat} dilewati.${isAdmin?' Kolom NPWP/bank/BPJS/pajak tidak disimpan (akses Admin).':''}`);
   return true;
 };
 const exportCsv=(name:string,rows:string[][])=>{const csv=rows.map(r=>r.map(x=>`"${String(x).replaceAll('"','""')}"`).join(',')).join('\n');const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([csv],{type:'text/csv'}));a.download=name;a.click();say('File CSV terunduh, bisa dibuka di Excel.')};
 const exportExcel=async(name:string,rows:string[][])=>{const judul=name.replace(/\.xlsx$/i,'').replaceAll('-',' ').replace(/\b\w/g,c=>c.toUpperCase());
   const blob=await buatXlsx(rows[0]||[],rows.slice(1),{sheetName:judul,title:judul});
   const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;a.click();
   say('File Excel terunduh: tabel rapi, header tebal, filter dan freeze aktif.')}

  // Laporan Absensi format Attendance Simplify 60 kolom.
  // Lokasi: Penggajian -> Proses Penggajian -> Laporan -> Absensi.
  // Cutoff: tanggal setelah hari ini selalu kosong, tidak pernah dihitung absen.
  const LIBUR_ABSENSI:Record<string,string>=Object.fromEntries(holidays.map((h:any)=>[h.date,h.type||'national']));
  const cutoffAbsensi=recapPeriod<today().slice(0,7)?`${recapPeriod}-${String(hariDalamBulan(recapPeriod)).padStart(2,'0')}`:recapPeriod>today().slice(0,7)?`${recapPeriod}-00`:today();
  const kodePengajuan=(r:Req)=>{
    if(r.policyCode)return r.policyCode;
    const pol=(r.policy||'').toLowerCase();
    if(pol.includes('keluarga meninggal'))return 'CKM';
    if(pol.includes('khitanan'))return 'CKA';
    if(pol.includes('rawat inap'))return 'RI';
    if(pol.includes('tanpa surat'))return 'S';
    if(r.kind==='Sakit'||pol.includes('sakit'))return 'SD';
    if(pol.includes('setengah'))return 'CTAB';
    return 'CT';
  };
  const buatBarisAbsensi=():BarisAbsensi[]=>{
    if(snapshotAbsensi?.period===recapPeriod){
      const rows=(snapshotAbsensi.rows as BarisAbsensi[]).filter(r=>!isKaryawan||r.employeeId===(saya?.nik||''));
      return rows.map((r,i)=>({...r,no:i+1,totals:hitungTotalAbsensi(r,recapPeriod,cutoffAbsensi,LIBUR_ABSENSI)}));
    }
    const awal=`${recapPeriod}-01`,akhir=`${recapPeriod}-${String(hariDalamBulan(recapPeriod)).padStart(2,'0')}`;
    const sumber=emps.filter(e=>(!isKaryawan||e.id===user.employeeId)&&(!e.join||e.join<=akhir)&&(!e.resignDate||e.resignDate>=awal))
      .sort((a,b)=>a.name.localeCompare(b.name));
    return sumber.map((e,idx)=>{
      const codes=Array.from({length:31},(_,i)=>{
        const day=i+1;if(day>hariDalamBulan(recapPeriod))return '';
        const date=`${recapPeriod}-${String(day).padStart(2,'0')}`;
        if(date>cutoffAbsensi||(e.join&&date<e.join)||(e.resignDate&&date>e.resignDate))return '';
        const ed=attEdits[e.id+'|'+date];
        const shift=shiftEfektif(e,date);
        if(shiftOff(shift))return 'OFF';
        if(ed?.timeOff)return ed.timeOff==='Cuti Tahunan'?'CT':ed.timeOff==='Sakit'?'SD':'CT';
        const pengajuan=reqs.find(r=>r.empId===e.id&&r.status==='Disetujui'&&['Cuti','Sakit','Izin'].includes(r.kind)&&date>=r.date&&date<=(r.endDate||r.date));
        if(pengajuan)return kodePengajuan(pengajuan);
        const masukWaktu=ed?.clockIn!==undefined?ed.clockIn:atts.find(a=>a.empId===e.id&&a.date===date&&a.type==='Masuk')?.time;
        const pulangWaktu=ed?.clockOut!==undefined?ed.clockOut:atts.find(a=>a.empId===e.id&&a.date===date&&a.type==='Pulang')?.time;
        const masuk=masukWaktu?{time:masukWaktu}:null;
        const pulang=pulangWaktu?{time:pulangWaktu}:null;
        if(masuk||pulang){
          const tokens=['H'];
          if(masuk&&telatDariAwalShift(shift,masuk.time)>toleransiTelatMenit(settings))tokens.push('LI');
          if(pulang&&shift.start&&shift.end&&shift.end>shift.start&&pulang.time<shift.end)tokens.push('EO');
          if(!masuk&&pulang)tokens.push('NCI');
          if(masuk&&!pulang&&date<today())tokens.push('NCO');
          return tokens.join('/');
        }
        const dow=new Date(date+'T00:00:00Z').getUTCDay();
        if(dow===0||dow===6||LIBUR_ABSENSI[date])return '';
        if(date===today())return '';
        return 'A';
      });
      const row:BarisAbsensi={no:idx+1,employeeId:e.nik,name:e.name,department:e.dept,branch:e.branch||settings.company,
        position:e.position||e.level,level:e.levelRaw||e.level,joinDate:e.join||'',resignDate:e.resignDate||'',
        status:e.statusRaw||({Percobaan:'Probation',Pelatihan:'TRAINING',Kontrak:'Contract',Tetap:'Permanent',Resign:'Resign'} as any)[e.status]||e.status,
        codes,totals:[]};
      row.totals=hitungTotalAbsensi(row,recapPeriod,cutoffAbsensi,LIBUR_ABSENSI);
      return row;
    });
  };
  const barisAbsensi=buatBarisAbsensi();
  const buatEksporAbsensi=async()=>{
    const terpilih=barisAbsensi.filter(r=>(recapDept==='Semua departemen'||r.department===recapDept)&&(r.name+r.employeeId+r.department).toLowerCase().includes(recapQ.toLowerCase()));
    if(!terpilih.length)return say('Tidak ada karyawan pada saringan itu, ekspor dibatalkan.');
    const blob=await buatXlsxAbsensi(terpilih,recapPeriod,settings.company,cutoffAbsensi,LIBUR_ABSENSI);
    const cap=new Date();const pad=(n:number)=>String(n).padStart(2,'0');
    const akhir=`${recapPeriod}-${String(hariDalamBulan(recapPeriod)).padStart(2,'0')}`;
    const namaFile=`attendance-simplify-report${recapPeriod}-01_${akhir}_${cap.getFullYear()}${pad(cap.getMonth()+1)}${pad(cap.getDate())}${pad(cap.getHours())}${pad(cap.getMinutes())}${pad(cap.getSeconds())}.xlsx`;
    const dataUrl=await new Promise<string>(res=>{const fr=new FileReader();fr.onload=()=>res(String(fr.result));fr.readAsDataURL(blob);});
    setExportJobs([{id:Date.now(),title:'Ekspor Laporan Absensi Selesai',cat:'Absensi',namaFile,jumlah:terpilih.length,
      filter:`Periode ${recapPeriod} · cutoff ${cutoffAbsensi} · 60 kolom`,ukuran:blob.size,
      waktu:cap.toLocaleString('id-ID'),dataUrl,oleh:user.name},...exportJobs]);
    say(`Ekspor laporan absensi ${terpilih.length} karyawan selesai — hasilnya ada di Inbox (lonceng) untuk diunduh.`);
  };
  const unduhTemplateAbsensi=async()=>{
    const contoh:BarisAbsensi[]=[{no:1,employeeId:'JWN0001',name:'Karyawan Contoh',department:'Produksi',branch:settings.company,position:'Operator',level:'Operator',joinDate:`${recapPeriod}-01`,resignDate:'',status:'Probation',codes:Array.from({length:31},(_,i)=>i<5?'H':''),totals:[]}];
    const blob=await buatXlsxAbsensi(contoh,recapPeriod,settings.company,cutoffAbsensi,LIBUR_ABSENSI);
    const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='template-laporan-absensi-lockin.xlsx';a.click();
    say('Template laporan absensi 60 kolom terunduh (data contoh).');
  };
 const recapRows=server&&recapApi?recapApi.map((r:any)=>({e:{id:r.employee_id,nik:r.nik,name:r.name,dept:r.department} as Emp,hadir:r.hadir,telat:r.telat,izin:r.izin,sakit:r.sakit,alpha:r.alpha,off:r.off||0,lembur:r.lembur}))
   :emps.map(e=>{const mine=atts.filter(a=>a.empId===e.id&&namaShiftEfektif(e,a.date)!=='OFF');const rq=reqs.filter(r=>r.empId===e.id&&r.status==='Disetujui');
     const off=Object.entries(rosterShifts).filter(([k,v])=>k.startsWith(e.id+'|')&&v==='OFF').length+(e.shift==='OFF'?1:0);
     return{e,hadir:mine.filter(a=>a.type==='Masuk').length,telat:mine.filter(a=>a.type==='Masuk'&&telatDariAwalShift(shiftEfektif(e,a.date),a.time)>toleransiTelatMenit(settings)).length,izin:rq.filter(r=>r.kind==='Izin'||r.kind==='Cuti').length,sakit:rq.filter(r=>r.kind==='Sakit').length,alpha:0,off,lembur:Math.round(mine.filter(a=>a.type==='Pulang').reduce((t,a)=>t+lemburDariClockOut(shiftEfektif(e,a.date),a.time),0)/60*10)/10}});
 const hitungStatus=(st:string)=>emps.filter(e=>e.status===st).length;
 const totalEmp=emps.length;
 const perempuan=emps.filter(e=>e.gender==='Perempuan').length;
 const laki=emps.filter(e=>e.gender==='Laki-laki').length;
 const dashFaktor=(card:string)=>{const sel=dashSel[card];if(!sel)return 1;const fc=sel.cabang.length?1:0;const fo=sel.org.length?sel.org.length/DEPTS.length:1;return fc*fo};
 const dashTotal=(card:string)=>Math.round(totalEmp*dashFaktor(card));
 const dashToggle=(card:string,group:'cabang'|'org',val:string)=>setDashSel(prev=>{const cur=prev[card]||{cabang:['PT Jumpwin Sports Indonesia'],org:[]};const list=cur[group].includes(val)?cur[group].filter(x=>x!==val):[...cur[group],val];return{...prev,[card]:{...cur,[group]:list}}});
 const dashFilterUI=(card:string)=>{const sel=dashSel[card]||{cabang:['PT Jumpwin Sports Indonesia'],org:[]};const aktif=sel.org.length+(sel.cabang.length?0:1);const open=dashFilter?.card===card;const grup=dashFilter?.group||'cabang';const opsi=grup==='cabang'?['PT Jumpwin Sports Indonesia']:DEPTS;const q=(dashFilter?.q||'').toLowerCase();
  return <div className="cardFoot dashFoot"><button className={'link dashFilterBtn'+(aktif?' aktif':'')} aria-expanded={open} onClick={()=>setDashFilter(open?null:{card,group:'cabang',q:''})}>Filter{aktif?` · ${aktif}`:''}<Icon n="chevD" size={15}/></button>
  {open&&<><button className="dashScrim" aria-label="Tutup filter" onClick={()=>setDashFilter(null)}/><div className="dashFilterPop" role="menu">
    <div className="dashFilterMain">{[['cabang','Cabang'],['organisasi','Organisasi']].map(([g,l])=><button key={g} className={grup===g?'on':''} onMouseEnter={()=>setDashFilter({card,group:g,q:''})} onClick={()=>setDashFilter({card,group:g,q:''})}>{l}<Icon n="chevR" size={15}/></button>)}</div>
    <div className="dashFilterSub slideDown" key={grup}><label className="dashSearch"><Icon n="search" size={16}/><input autoFocus placeholder="Cari..." value={dashFilter?.q||''} onChange={e=>setDashFilter({card,group:grup,q:e.target.value})}/></label>
    {grup==='cabang'&&<label className="dashCheck"><input type="checkbox" checked={sel.cabang.length>0} onChange={()=>dashToggle(card,'cabang','PT Jumpwin Sports Indonesia')}/><span>Pilih semua cabang</span></label>}
    {grup==='organisasi'&&<label className="dashCheck"><input type="checkbox" checked={sel.org.length===DEPTS.length} onChange={()=>setDashSel(prev=>({...prev,[card]:{...sel,org:sel.org.length===DEPTS.length?[]:[...DEPTS]}}))}/><span>Pilih semua organisasi</span></label>}
    <div className="dashCheckList">{opsi.filter(o=>o.toLowerCase().includes(q)).map(o=><label className="dashCheck" key={o}><input type="checkbox" checked={(grup==='cabang'?sel.cabang:sel.org).includes(o)} onChange={()=>dashToggle(card,grup==='cabang'?'cabang':'org',o)}/><span>{o}</span></label>)}
    {opsi.filter(o=>o.toLowerCase().includes(q)).length===0&&<p className="dashEmpty">Tidak ditemukan</p>}</div>
    {grup==='cabang'&&<p className="dashFilterNote">1 cabang terdaftar. Cabang lain akan muncul di sini setelah ditambahkan di menu Perusahaan.</p>}
    </div></div></>}</div>};


  const laporanAbsensi=(()=>{
    const depts=[...new Set(barisAbsensi.map(r=>r.department).filter(Boolean))].sort();
    const terfilter=barisAbsensi.filter(r=>(recapDept==='Semua departemen'||r.department===recapDept)&&(r.name+r.employeeId+r.department+r.position).toLowerCase().includes(recapQ.toLowerCase()));
    const perPage=25,pages=Math.max(1,Math.ceil(terfilter.length/perPage)),page=Math.min(recapPage,pages);
    const tampil=terfilter.slice((page-1)*perPage,page*perPage);
    const total=(i:number)=>terfilter.reduce((a,r)=>a+(r.totals[i]||0),0);
    const labelPeriode=new Date(recapPeriod+'-01T00:00:00').toLocaleDateString('id-ID',{month:'long',year:'numeric'});
    return <section className="card reveal attendanceReport">
      <div className="breadcrumb" aria-label="Lokasi menu"><span>Penggajian</span><Icon n="chevR" size={14}/><span>Proses Penggajian</span><Icon n="chevR" size={14}/><span>Laporan</span><Icon n="chevR" size={14}/><b>Absensi</b></div>
      <div className="headRow"><div><h1 className="pageTitle">{isKaryawan?'Laporan Absensi Saya':'Laporan Absensi'}</h1>
        <p className="muted">Format Attendance Simplify 60 kolom · {labelPeriode} · cutoff {cutoffAbsensi<recapPeriod+'-01'?'belum mulai':cutoffAbsensi}. Tanggal setelah cutoff kosong, bukan absen.{snapshotAbsensi?.period===recapPeriod?' Sumber: snapshot impor '+snapshotAbsensi.namaFile+'.':server?' Sumber: data server.':' Sumber: data lokal browser ini.'}</p></div>
        <div className="row wrap">
          {!isKaryawan&&<button onClick={()=>setRecapPanel(recapPanel==='impor'?'':'impor')}><Icon n="report" size={16}/> Impor</button>}
          <button onClick={()=>window.print()}>Cetak</button>
          <button className="primary" onClick={buatEksporAbsensi}><Icon n="external" size={16}/> Ekspor ke Inbox</button>
        </div></div>
      <div className="banner info"><Icon n="info" size={17}/><span><b>Cutoff payroll:</b> hari berjalan masih sementara; tidak check-out hari ini belum dihitung NCO. Tanggal masa depan tidak dihitung absen. Total dihitung ulang dari kode harian.</span></div>
      {recapPanel==='impor'&&!isKaryawan&&<div className="panelEkspor reveal">
        <h3>Impor laporan absensi (.xlsx / .csv, 60 kolom)</h3>
        <p className="muted">Parser membaca header bertingkat baris 4–6, mengenali kode H/A/LI/EO/NCI/NCO/SD/RI/CT/CTAB/CKA/CKM/S/OFF, membersihkan kode masa depan, lalu menghitung ulang 19 total. Jangan impor data asli ke demo publik.</p>
        <div className="row wrap">
          <label className="fileBtn primaryFile">Pilih file<input type="file" accept=".xlsx,.csv" hidden onChange={async e=>{const f=e.target.files?.[0];if(!f)return;try{const h=await bacaFileAbsensi(f,{periodFallback:recapPeriod,cutoff:today(),holidays:LIBUR_ABSENSI});setImporAbsensi(h);say('Pratinjau impor siap: '+h.rows.length+' karyawan, periode '+h.period+'.')}catch(err){gagal(err)}e.target.value='';}}/></label>
          <button onClick={unduhTemplateAbsensi}>Unduh template contoh</button>
          {snapshotAbsensi&&<button className="danger" onClick={()=>{setSnapshotAbsensi(null);say('Snapshot impor dihapus. Laporan kembali ke data Lockin.')}}>Hapus snapshot impor</button>}
        </div>
        {imporAbsensi&&<div className="importPreview">
          <div className="grid4 statGrid">
            <div className="stat"><span>Periode terbaca</span><b>{imporAbsensi.period}</b></div>
            <div className="stat"><span>Karyawan</span><b>{imporAbsensi.rows.length}</b></div>
            <div className="stat"><span>Kolom / header</span><b>{imporAbsensi.kolom} / baris {imporAbsensi.headerRow}</b></div>
            <div className="stat"><span>Masa depan dibersihkan</span><b>{imporAbsensi.masaDepanDibersihkan} sel</b></div>
          </div>
          <p className="muted">Kode: {Object.entries(imporAbsensi.kode).map(([k,v])=>k+' '+v).join(' · ')||'-'}<br/>
          Di luar masa kerja dibersihkan: {imporAbsensi.diLuarMasaKerjaDibersihkan} sel · total file tidak cocok setelah hitung ulang: {imporAbsensi.totalTidakCocok} baris{imporAbsensi.kodeTakDikenal.length?' · kode tak dikenal: '+imporAbsensi.kodeTakDikenal.join(', '):''}.</p>
          <div className="row wrap"><button className="primary" onClick={()=>{setSnapshotAbsensi({...imporAbsensi,diimporPada:new Date().toLocaleString('id-ID')});setRecapPeriod(imporAbsensi.period);setRecapPage(1);setRecapPanel('');say('Snapshot laporan absensi diterapkan untuk periode '+imporAbsensi.period+'.')}}>Terapkan snapshot</button>
          <button onClick={()=>setImporAbsensi(null)}>Batal</button></div>
        </div>}
      </div>}
      <div className="filterRow reportFilters">
        <label>Periode<BulanCustom value={recapPeriod} onChange={e=>{setRecapPeriod(e.target.value);setRecapPage(1)}}/></label>
        <label>Departemen<PilihCustom value={recapDept} onChange={e=>{setRecapDept(e.target.value);setRecapPage(1)}}><option>Semua departemen</option>{depts.map(d=><option key={d}>{d}</option>)}</PilihCustom></label>
        <label className="grow">Cari karyawan<input placeholder="Nama, Employee ID, departemen, jabatan" value={recapQ} onChange={e=>{setRecapQ(e.target.value);setRecapPage(1)}}/></label>
      </div>
      <div className="grid4 statGrid reportStats">
        <div className="stat"><span>Karyawan tampil</span><b>{terfilter.length}</b></div>
        <div className="stat"><span>Total hadir</span><b>{total(0)}</b></div>
        <div className="stat"><span>Total absen</span><b>{total(8)}</b></div>
        <div className="stat"><span>Terlambat / NCO</span><b>{total(15)} / {total(18)}</b></div>
      </div>
      <div className="codeLegend">{Object.entries(ATTENDANCE_CODE_LABELS).map(([k,v])=><span key={k}><b className={'codePill code-'+k}>{k}</b>{v}</span>)}</div>
      <div className="tableWrap attendanceWrap"><table className="attendanceTable">
        <thead><tr><th className="stickyCol c1">NO</th><th className="stickyCol c2">Employee ID</th><th className="stickyCol c3">Name</th><th>Department</th><th>Branch</th><th>Job Position</th><th>Job Level</th><th>Join Date</th><th>Resign Date</th><th>Employment Status</th>
          {Array.from({length:31},(_,i)=><th key={i} className={'dayCol'+(`${recapPeriod}-${String(i+1).padStart(2,'0')}`>cutoffAbsensi?' futureDay':'')}>{String(i+1).padStart(2,'0')}</th>)}
          {ATTENDANCE_TOTAL_HEADERS.map(h=><th key={h} className="totalCol">{h}</th>)}</tr></thead>
        <tbody>{tampil.map(r=><tr key={r.employeeId+r.no}>
          <td className="stickyCol c1">{r.no}</td><td className="stickyCol c2">{r.employeeId}</td><td className="stickyCol c3"><b>{r.name}</b></td>
          <td>{r.department}</td><td>{r.branch}</td><td>{r.position}</td><td>{r.level}</td><td>{r.joinDate||'-'}</td><td>{r.resignDate||'-'}</td><td>{r.status}</td>
          {r.codes.map((c,i)=><td key={i} className="dayCell">{c?<span className={'codePill code-'+c.split('/')[0]} title={c.split('/').map(k=>ATTENDANCE_CODE_LABELS[k]||k).join(' · ')}>{c}</span>:<span className="muted">·</span>}</td>)}
          {r.totals.map((v,i)=><td key={i} className="totalCell">{v}</td>)}
        </tr>)}</tbody></table>
        {tampil.length===0&&<p className="emptyNote">Tidak ada karyawan pada saringan ini.</p>}
      </div>
      <div className="row wrap reportPager"><span className="muted">Menampilkan {tampil.length} dari {terfilter.length} karyawan · geser tabel untuk 31 hari + 19 total</span>
        <span className="spacer"/><button disabled={page<=1} onClick={()=>setRecapPage(page-1)}>Sebelumnya</button><b>Halaman {page} / {pages}</b><button disabled={page>=pages} onClick={()=>setRecapPage(page+1)}>Berikutnya</button></div>
    </section>;
  })();


  // Laporan Lembur format Overtime Report 41 kolom.
  // Lokasi: Penggajian -> Proses Penggajian -> Laporan -> Lembur.
  // Nominal Total Payment adalah data gaji: Admin hanya melihat jam lembur.
  const cutoffLembur=lemburPeriod<today().slice(0,7)?`${lemburPeriod}-${String(hariDalamBulan(lemburPeriod)).padStart(2,'0')}`:lemburPeriod>today().slice(0,7)?`${lemburPeriod}-00`:today();
  const tarifLemburSimulasi=Number(settings.tarifLemburPerJam)||25000;
  const buatBarisLembur=():BarisLembur[]=>{
    if(snapshotLembur?.period===lemburPeriod){
      return (snapshotLembur.rows as BarisLembur[])
        .filter(r=>!isKaryawan||r.employeeId===(saya?.nik||''))
        .map(r=>({...r,totalMinutes:r.minutes.reduce((a,b)=>a+(Number(b)||0),0),totalPayment:isAdmin?0:r.totalPayment}))
        .sort((a,b)=>a.name.localeCompare(b.name));
    }
    const awal=`${lemburPeriod}-01`,akhir=`${lemburPeriod}-${String(hariDalamBulan(lemburPeriod)).padStart(2,'0')}`;
    const sumber=emps.filter(e=>(!isKaryawan||e.id===user.employeeId)&&(!e.join||e.join<=akhir)&&(!e.resignDate||e.resignDate>=awal))
      .sort((a,b)=>a.name.localeCompare(b.name));
    return sumber.map(e=>{
      const minutes=Array.from({length:31},(_,i)=>{
        const day=i+1;if(day>hariDalamBulan(lemburPeriod))return 0;
        const date=`${lemburPeriod}-${String(day).padStart(2,'0')}`;
        if(date>cutoffLembur||(e.join&&date<e.join)||(e.resignDate&&date>e.resignDate))return 0;
        // Lembur otomatis: clock out user sendiri setelah jam pulang shift
        // (termasuk koreksi Clock Out di Edit Absensi). Admin tidak input manual.
        const ed=attEdits[e.id+'|'+date];
        if(ed?.hapus)return 0;
        const sh=shiftEfektif(e,date);
        if(shiftOff(sh))return 0;
        const pulang=ed?.clockOut!==undefined?ed.clockOut:atts.find(a=>a.empId===e.id&&a.date===date&&a.type==='Pulang')?.time;
        return lemburDariClockOut(sh,pulang);
      });
      const totalMinutes=minutes.reduce((a,b)=>a+b,0);
      return {employeeId:e.nik,name:e.name,branch:e.branch||settings.company,position:e.position||e.level,
        organization:e.dept,level:e.levelRaw||e.level,
        status:e.statusRaw||({Percobaan:'Probation',Pelatihan:'TRAINING',Kontrak:'Contract',Tetap:'Permanent',Resign:'Resign'} as any)[e.status]||e.status,
        grade:e.grade||'',minutes,totalMinutes,
        totalPayment:isAdmin?0:Math.round(totalMinutes/60*tarifLemburSimulasi)};
    });
  };
  const barisLembur=buatBarisLembur();
  const saringLembur=(rows:BarisLembur[])=>rows.filter(r=>(lemburDept==='Semua organisasi'||r.organization===lemburDept)&&
    (r.name+r.employeeId+r.organization+r.position).toLowerCase().includes(lemburQ.toLowerCase()));
  const buatEksporLembur=async()=>{
    const terpilih=saringLembur(barisLembur);
    if(!terpilih.length)return say('Tidak ada karyawan pada saringan itu, ekspor dibatalkan.');
    const blob=await buatXlsxLembur(terpilih,lemburPeriod,settings.company,{sembunyikanPembayaran:isAdmin});
    const cap=new Date();const pad=(n:number)=>String(n).padStart(2,'0');
    const namaFile=`Overtime_Report_${pad(Number(lemburPeriod.slice(5,7)))}-${lemburPeriod.slice(0,4)}_${cap.getFullYear()}${pad(cap.getMonth()+1)}${pad(cap.getDate())}${pad(cap.getHours())}${pad(cap.getMinutes())}${pad(cap.getSeconds())}.xlsx`;
    const dataUrl=await new Promise<string>(res=>{const fr=new FileReader();fr.onload=()=>res(String(fr.result));fr.readAsDataURL(blob);});
    setExportJobs([{id:Date.now(),title:'Ekspor Laporan Lembur Selesai',cat:'Lembur',namaFile,jumlah:terpilih.length,
      filter:`Periode ${lemburPeriod} · cutoff ${cutoffLembur} · 41 kolom${isAdmin?' · Total Payment dikosongkan untuk Admin':''}`,
      ukuran:blob.size,waktu:cap.toLocaleString('id-ID'),dataUrl,oleh:user.name},...exportJobs]);
    say(`Ekspor laporan lembur ${terpilih.length} karyawan selesai — hasilnya ada di Inbox (lonceng) untuk diunduh.`);
  };
  const unduhTemplateLembur=async()=>{
    const contoh:BarisLembur[]=[{employeeId:'JWN0001',name:'Karyawan Contoh',branch:settings.company,position:'Operator',
      organization:'Produksi',level:'Operator',status:'Probation',grade:'',
      minutes:Array.from({length:31},(_,i)=>i<5?120:0),totalMinutes:600,totalPayment:isAdmin?0:250000}];
    const blob=await buatXlsxLembur(contoh,lemburPeriod,settings.company,{sembunyikanPembayaran:isAdmin});
    const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='template-laporan-lembur-lockin.xlsx';a.click();
    say('Template laporan lembur 41 kolom terunduh (data contoh).');
  };
  const laporanLembur=(()=>{
    const orgs=[...new Set(barisLembur.map(r=>r.organization).filter(Boolean))].sort();
    const terfilter=saringLembur(barisLembur);
    const perPage=25,pages=Math.max(1,Math.ceil(terfilter.length/perPage)),page=Math.min(lemburPage,pages);
    const tampil=terfilter.slice((page-1)*perPage,page*perPage);
    const totalMenit=terfilter.reduce((a,r)=>a+r.totalMinutes,0);
    const totalBayar=terfilter.reduce((a,r)=>a+r.totalPayment,0);
    const labelPeriode=new Date(lemburPeriod+'-01T00:00:00').toLocaleDateString('id-ID',{month:'long',year:'numeric'});
    return <section className="card reveal attendanceReport">
      <div className="breadcrumb" aria-label="Lokasi menu"><span>Penggajian</span><Icon n="chevR" size={14}/><span>Proses Penggajian</span><Icon n="chevR" size={14}/><span>Laporan</span><Icon n="chevR" size={14}/><b>Lembur</b></div>
      <div className="headRow"><div><h1 className="pageTitle">{isKaryawan?'Laporan Lembur Saya':'Laporan Lembur'}</h1>
        <p className="muted">Format Overtime Report 41 kolom · {labelPeriode} · cutoff {cutoffLembur<lemburPeriod+'-01'?'belum mulai':cutoffLembur}. Durasi harian HH:MM; tanggal setelah cutoff kosong.{snapshotLembur?.period===lemburPeriod?' Sumber: snapshot impor '+snapshotLembur.namaFile+'.':server?' Sumber: pengajuan lembur disetujui di server.':' Sumber: data lokal browser ini.'}</p></div>
        <div className="row wrap">
          {!isKaryawan&&<button onClick={()=>setLemburPanel(lemburPanel==='impor'?'':'impor')}><Icon n="report" size={16}/> Impor</button>}
          <button onClick={()=>window.print()}>Cetak</button>
          <button className="primary" onClick={buatEksporLembur}><Icon n="external" size={16}/> Ekspor ke Inbox</button>
        </div></div>
      <div className="banner info"><Icon n="info" size={17}/><span>{isAdmin?<><b>Akses Admin:</b> jam lembur dapat diperiksa dan diekspor, tetapi <b>Total Payment dikosongkan</b> karena nominal gaji khusus Super Admin.</>:<><b>Cutoff payroll:</b> total lembur dihitung ulang dari durasi harian. Pembayaran demo memakai tarif simulasi Rp{tarifLemburSimulasi.toLocaleString('id-ID')}/jam, bukan hitungan payroll resmi.</>}</span></div>
      {lemburPanel==='impor'&&!isKaryawan&&<div className="panelEkspor reveal">
        <h3>Impor laporan lembur (.xlsx / .csv, 41 kolom)</h3>
        <p className="muted">Parser membaca header baris 3, durasi harian HH:MM, membersihkan tanggal masa depan, dan menghitung ulang Total Overtime.{isAdmin?' Total Payment tidak disimpan untuk Admin.':''} Jangan impor data asli ke demo publik.</p>
        <div className="row wrap">
          <label className="fileBtn primaryFile">Pilih file<input type="file" accept=".xlsx,.csv" hidden onChange={async e=>{const f=e.target.files?.[0];if(!f)return;try{const h=await bacaFileLembur(f,{periodFallback:lemburPeriod,cutoff:today(),sembunyikanPembayaran:isAdmin});setImporLembur(h);say('Pratinjau impor siap: '+h.rows.length+' karyawan, periode '+h.period+'.')}catch(err){gagal(err)}e.target.value='';}}/></label>
          <button onClick={unduhTemplateLembur}>Unduh template contoh</button>
          {snapshotLembur&&<button className="danger" onClick={()=>{setSnapshotLembur(null);say('Snapshot impor lembur dihapus. Laporan kembali ke data Lockin.')}}>Hapus snapshot impor</button>}
        </div>
        {imporLembur&&<div className="importPreview">
          <div className="grid4 statGrid">
            <div className="stat"><span>Periode terbaca</span><b>{imporLembur.period}</b></div>
            <div className="stat"><span>Karyawan</span><b>{imporLembur.rows.length}</b></div>
            <div className="stat"><span>Total lembur</span><b>{formatDurasi(imporLembur.totalMenit)}</b></div>
            <div className="stat"><span>{isAdmin?'Pembayaran':'Total pembayaran'}</span><b>{isAdmin?'Terkunci':'Rp'+imporLembur.totalPembayaran.toLocaleString('id-ID')}</b></div>
          </div>
          <p className="muted">Kolom {imporLembur.kolom} · header baris {imporLembur.headerRow} · {imporLembur.selDurasi} sel durasi · {imporLembur.karyawanLembur} karyawan lembur.<br/>
          Masa depan dibersihkan: {imporLembur.masaDepanDibersihkan} sel · durasi tidak valid: {imporLembur.durasiTidakValid} · total file tidak cocok: {imporLembur.totalTidakCocok} baris · pembayaran kosong: {imporLembur.pembayaranKosong} baris{isAdmin?' · pembayaran disembunyikan: '+imporLembur.pembayaranDisembunyikan+' baris':''}.</p>
          <div className="row wrap"><button className="primary" onClick={()=>{setSnapshotLembur({...imporLembur,diimporPada:new Date().toLocaleString('id-ID')});setLemburPeriod(imporLembur.period);setLemburPage(1);setLemburPanel('');say('Snapshot laporan lembur diterapkan untuk periode '+imporLembur.period+'.')}}>Terapkan snapshot</button>
          <button onClick={()=>setImporLembur(null)}>Batal</button></div>
        </div>}
      </div>}
      <div className="filterRow reportFilters">
        <label>Periode<BulanCustom value={lemburPeriod} onChange={e=>{setLemburPeriod(e.target.value);setLemburPage(1)}}/></label>
        <label>Organisasi<PilihCustom value={lemburDept} onChange={e=>{setLemburDept(e.target.value);setLemburPage(1)}}><option>Semua organisasi</option>{orgs.map(d=><option key={d}>{d}</option>)}</PilihCustom></label>
        <label className="grow">Cari karyawan<input placeholder="Nama, Employee ID, organisasi, jabatan" value={lemburQ} onChange={e=>{setLemburQ(e.target.value);setLemburPage(1)}}/></label>
      </div>
      <div className="grid4 statGrid reportStats">
        <div className="stat"><span>Karyawan tampil</span><b>{terfilter.length}</b></div>
        <div className="stat"><span>Karyawan lembur</span><b>{terfilter.filter(r=>r.totalMinutes>0).length}</b></div>
        <div className="stat"><span>Total lembur</span><b>{formatDurasi(totalMenit)}</b></div>
        <div className="stat"><span>Total pembayaran</span><b>{isAdmin?'Terkunci':'Rp'+totalBayar.toLocaleString('id-ID')}</b></div>
      </div>
      <div className="tableWrap attendanceWrap"><table className="attendanceTable overtimeTable">
        <thead><tr><th className="stickyCol oc1">Employee ID</th><th className="stickyCol oc2">Full Name</th><th>Branch</th><th>Job Position</th><th>Organization</th><th>Job Level</th><th>Employment Status</th><th>Grade</th>
          {Array.from({length:31},(_,i)=><th key={i} className={'dayCol'+(`${lemburPeriod}-${String(i+1).padStart(2,'0')}`>cutoffLembur?' futureDay':'')}>{i+1}</th>)}
          <th className="totalCol">Total Overtime</th><th className="totalCol">Total Payment</th></tr></thead>
        <tbody>{tampil.map(r=><tr key={r.employeeId+r.name}>
          <td className="stickyCol oc1">{r.employeeId}</td><td className="stickyCol oc2"><b>{r.name}</b></td>
          <td>{r.branch}</td><td>{r.position}</td><td>{r.organization}</td><td>{r.level}</td><td>{r.status}</td><td>{r.grade||'-'}</td>
          {r.minutes.map((m,i)=><td key={i} className="dayCell">{m?<span className="codePill code-CT">{formatDurasi(m)}</span>:<span className="muted">·</span>}</td>)}
          <td className="totalCell">{formatDurasi(r.totalMinutes)}</td>
          <td className="totalCell">{isAdmin?'Terkunci':'Rp'+Math.round(r.totalPayment).toLocaleString('id-ID')}</td>
        </tr>)}</tbody></table>
        {tampil.length===0&&<p className="emptyNote">Tidak ada karyawan pada saringan ini.</p>}
      </div>
      <div className="row wrap reportPager"><span className="muted">Menampilkan {tampil.length} dari {terfilter.length} karyawan · geser tabel untuk 31 hari + total</span>
        <span className="spacer"/><button disabled={page<=1} onClick={()=>setLemburPage(page-1)}>Sebelumnya</button><b>Halaman {page} / {pages}</b><button disabled={page>=pages} onClick={()=>setLemburPage(page+1)}>Berikutnya</button></div>
    </section>;
  })();

  // Laporan Rincian Gaji format Salary Detail 21 kolom.
  // Lokasi: Penggajian -> Proses Penggajian -> Laporan -> Rincian Gaji.
  // Akses: Super Admin semua karyawan; karyawan ESS hanya baris dirinya;
  // Admin TERKUNCI (nominal gaji, potongan, pajak, rekening bukan wewenangnya).
  const rp=(n:number)=>'Rp'+Math.round(n||0).toLocaleString('id-ID');
  const buatBarisGaji=():BarisGaji[]=>{
    if(isAdmin)return [];
    if(snapshotGaji?.period===gajiPeriod){
      return (snapshotGaji.rows as BarisGaji[])
        .filter(r=>!isKaryawan||r.employeeId===(saya?.nik||''))
        .map(r=>({...r,...hitungBarisGaji(r)}))
        .sort((a,b)=>a.name.localeCompare(b.name));
    }
    const awal=`${gajiPeriod}-01`,akhir=`${gajiPeriod}-${String(hariDalamBulan(gajiPeriod)).padStart(2,'0')}`;
    const sumber=emps.filter(e=>(!isKaryawan||e.id===user.employeeId)&&(!e.join||e.join<=akhir)&&(!e.resignDate||e.resignDate>=awal))
      .sort((a,b)=>a.name.localeCompare(b.name));
    const lemburMap=new Map(barisLembur.map(r=>[r.employeeId,r.totalPayment]));
    return sumber.map(e=>{
      const apiRow=server&&payrollApi?payrollApi.find((r:any)=>r.employee_id===e.id):null;
      const info=load<any>('payrollinfo-'+e.id,{});
      const basicSalary=apiRow?Number(apiRow.gaji_pokok)||0:Number(info.gajiPokok)||0; // belum diisi Super Admin = 0, tidak dikarang
      const overtime=gajiPeriod===lemburPeriod?(lemburMap.get(e.nik)||0):(apiRow?Number(apiRow.lembur)||0:0);
      const allowances=[Number(info.tunjanganProfesi)||0,Number(info.tunjanganPosisi)||0,overtime,0];
      // BPJS otomatis HANYA dari gaji pokok (tunjangan tidak dihitung);
      // potongan telat dari menit telat dihitung dari awal shift x tarif.
      const bpjs=hitungBpjsKaryawan(basicSalary,info);
      const menitTelat=apiRow&&apiRow.telat_menit!=null?Number(apiRow.telat_menit)||0
        :atts.filter(a=>a.empId===e.id&&a.type==='Masuk'&&a.date.startsWith(gajiPeriod))
          .reduce((t,a)=>t+menitPotonganTelat(shiftEfektif(e,a.date),a.time,toleransiTelatMenit(settings)),0);
      const potonganTelat=menitTelat*(Number(settings.potonganTelatPerMenit)||0);
      const deductions=[potonganTelat,0,bpjs.jp,bpjs.kes,bpjs.jht,Number(info.potonganPph)||(apiRow?Number(apiRow.pajak)||0:0)];
      const row:BarisGaji={employeeId:e.nik,name:e.name,position:e.position||e.level,
        organization:e.dept,level:e.levelRaw||e.level,basicSalary,allowances,totalAllowance:0,
        deductions,totalDeduction:0,takeHomePay:0,bpjsKesPerusahaan:bpjs.kesPerusahaan,
        bankAccount:e.bankAccount||'',bankHolder:e.bankHolder||''};
      return {...row,...hitungBarisGaji(row)};
    });
  };
  const barisGaji=buatBarisGaji();
  const saringGaji=(rows:BarisGaji[])=>rows.filter(r=>(gajiDept==='Semua organisasi'||r.organization===gajiDept)&&
    (r.name+r.employeeId+r.organization+r.position).toLowerCase().includes(gajiQ.toLowerCase()));
  const buatEksporGaji=async()=>{
    if(isAdmin)return say('Rincian gaji terkunci untuk Admin.');
    const terpilih=saringGaji(barisGaji);
    if(!terpilih.length)return say('Tidak ada karyawan pada saringan itu, ekspor dibatalkan.');
    const blob=await buatXlsxGaji(terpilih,gajiPeriod,settings.company);
    const cap=new Date();const pad=(n:number)=>String(n).padStart(2,'0');
    const namaFile=`Report_Salary_Detail_${gajiPeriod.slice(5,7)}_${gajiPeriod.slice(0,4)}_${cap.getFullYear()}${pad(cap.getMonth()+1)}${pad(cap.getDate())}${pad(cap.getHours())}${pad(cap.getMinutes())}${pad(cap.getSeconds())}.xlsx`;
    const dataUrl=await new Promise<string>(res=>{const fr=new FileReader();fr.onload=()=>res(String(fr.result));fr.readAsDataURL(blob);});
    // sensitif: hasil ekspor gaji tidak disimpan ke localStorage, hanya sesi ini.
    setExportJobs([{id:Date.now(),title:'Ekspor Laporan Rincian Gaji Selesai',cat:'Penggajian',namaFile,jumlah:terpilih.length,
      filter:`Periode ${gajiPeriod} · 21 kolom · ${isKaryawan?'baris sendiri (ESS)':'semua karyawan terpilih'}`,
      ukuran:blob.size,waktu:cap.toLocaleString('id-ID'),dataUrl,oleh:user.name,sensitif:true},...exportJobs]);
    say(`Ekspor rincian gaji ${terpilih.length} karyawan selesai — hasilnya ada di Inbox (lonceng) untuk diunduh.`);
  };
  const unduhTemplateGaji=async()=>{
    const contoh:BarisGaji[]=[{employeeId:'JWN0001',name:'Karyawan Contoh',position:'Operator',
      organization:'Produksi',level:'Operator',basicSalary:4200000,
      allowances:[0,0,250000,0],totalAllowance:250000,
      deductions:[0,0,42000,42000,84000,42000],totalDeduction:210000,takeHomePay:4240000,
      bankAccount:'1234567890',bankHolder:'Karyawan Contoh'}];
    const blob=await buatXlsxGaji(contoh,gajiPeriod,settings.company);
    const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='template-rincian-gaji-lockin.xlsx';a.click();
    say('Template rincian gaji 21 kolom terunduh (data contoh).');
  };
  const laporanGaji=(()=>{
    if(isAdmin)return <section className="card reveal lockCard">
      <div className="breadcrumb" aria-label="Lokasi menu"><span>Penggajian</span><Icon n="chevR" size={14}/><span>Proses Penggajian</span><Icon n="chevR" size={14}/><span>Laporan</span><Icon n="chevR" size={14}/><b>Rincian Gaji</b></div>
      <div className="lockIcon"><Icon n="eye" size={30}/></div>
      <h1 className="pageTitle">Rincian Gaji Khusus Super Admin</h1>
      <p className="muted">Akses Admin sama seperti Super Admin untuk input data — karyawan baru, saldo cuti, absensi, jadwal, Laporan Absensi dan Lembur — <b>kecuali informasi gaji dan pajak</b>. Gaji pokok, tunjangan, potongan, BPJS, PPh 21, Take Home Pay, dan nomor rekening tidak ditampilkan, tidak diekspor, dan tidak bisa diimpor dari akun Admin.</p>
      <div className="row wrap"><button className="primary" onClick={()=>gantiSubmenu('Laporan Absensi',()=>setPayrollReport('absensi'))}>Buka Laporan Absensi</button><button onClick={()=>gantiSubmenu('Laporan Lembur',()=>setPayrollReport('lembur'))}>Buka Laporan Lembur</button><button onClick={()=>go('employees')}>Input data karyawan</button></div>
    </section>;
    const orgs=[...new Set(barisGaji.map(r=>r.organization).filter(Boolean))].sort();
    const terfilter=saringGaji(barisGaji);
    const perPage=25,pages=Math.max(1,Math.ceil(terfilter.length/perPage)),page=Math.min(gajiPage,pages);
    const tampil=terfilter.slice((page-1)*perPage,page*perPage);
    const jumlah=(f:(r:BarisGaji)=>number)=>terfilter.reduce((a,r)=>a+f(r),0);
    const labelPeriode=new Date(gajiPeriod+'-01T00:00:00').toLocaleDateString('id-ID',{month:'long',year:'numeric'});
    return <section className="card reveal attendanceReport">
      <div className="breadcrumb" aria-label="Lokasi menu"><span>Penggajian</span><Icon n="chevR" size={14}/><span>Proses Penggajian</span><Icon n="chevR" size={14}/><span>Laporan</span><Icon n="chevR" size={14}/><b>Rincian Gaji</b></div>
      <div className="headRow"><div><h1 className="pageTitle">{isKaryawan?'Rincian Gaji Saya':'Laporan Rincian Gaji'}</h1>
        <p className="muted">Format Salary Detail 21 kolom · {labelPeriode}. Total tunjangan, total potongan, dan Take Home Pay dihitung ulang dari komponennya.{snapshotGaji?.period===gajiPeriod?' Sumber: snapshot impor '+snapshotGaji.namaFile+' (hanya sesi ini).':server?' Sumber: data server (simulasi).':' Sumber: data lokal browser ini.'}</p></div>
        <div className="row wrap">
          {isSuper&&<button onClick={()=>setGajiPanel(gajiPanel==='impor'?'':'impor')}><Icon n="report" size={16}/> Impor</button>}
          <button onClick={()=>window.print()}>Cetak</button>
          <button className="primary" onClick={buatEksporGaji}><Icon n="external" size={16}/> Ekspor ke Inbox</button>
        </div></div>
      <div className="banner info"><Icon n="info" size={17}/><span>{isKaryawan?<><b>ESS:</b> kamu hanya melihat dan mengekspor rincian gajimu sendiri. Nominal demo adalah simulasi, bukan slip resmi.</>:<><b>Khusus Super Admin:</b> Admin tidak dapat membuka, mengekspor, atau mengimpor laporan ini. Komponen BPJS/JHT/PPh 21 demo adalah simulasi, bukan hitungan payroll resmi.</>}</span></div>
      {gajiPanel==='impor'&&isSuper&&<div className="panelEkspor reveal">
        <h3>Impor rincian gaji (.xlsx / .csv, 21 kolom)</h3>
        <p className="muted">Parser membaca header bertingkat baris 3–4, menghitung ulang Total Allowance, Total Deduction, dan Take Home Pay (total kosong di file tidak dipercaya). Pratinjau hanya agregat hitungan, tanpa nominal individu. Snapshot hanya di memori sesi ini dan hilang saat keluar/muat ulang. Jangan impor data asli ke demo publik.</p>
        <div className="row wrap">
          <label className="fileBtn primaryFile">Pilih file<input type="file" accept=".xlsx,.csv" hidden onChange={async e=>{const f=e.target.files?.[0];if(!f)return;try{const h=await bacaFileGaji(f,{periodFallback:gajiPeriod});setImporGaji(h);say('Pratinjau impor siap: '+h.rows.length+' karyawan, periode '+h.period+'.')}catch(err){gagal(err)}e.target.value='';}}/></label>
          <button onClick={unduhTemplateGaji}>Unduh template contoh</button>
          {snapshotGaji&&<button className="danger" onClick={()=>{setSnapshotGaji(null);say('Snapshot impor rincian gaji dihapus dari sesi ini.')}}>Hapus snapshot impor</button>}
        </div>
        {imporGaji&&<div className="importPreview">
          <div className="grid4 statGrid">
            <div className="stat"><span>Periode terbaca</span><b>{imporGaji.period}</b></div>
            <div className="stat"><span>Karyawan</span><b>{imporGaji.rows.length}</b></div>
            <div className="stat"><span>Kolom / header</span><b>{imporGaji.kolom} / baris {imporGaji.headerRow}</b></div>
            <div className="stat"><span>Total kosong di file</span><b>{imporGaji.totalKosong} sel</b></div>
          </div>
          <p className="muted">Komponen tunjangan kosong: {imporGaji.tunjanganKosong} sel · komponen potongan kosong: {imporGaji.potonganKosong} sel · gaji pokok kosong: {imporGaji.gajiPokokKosong} baris.<br/>
          Total file tidak cocok setelah hitung ulang: {imporGaji.totalTidakCocok} sel · Take Home Pay tidak cocok: {imporGaji.thpTidakCocok} baris · rekening kosong: {imporGaji.bankKosong} baris · pemilik rekening kosong: {imporGaji.holderKosong} baris.</p>
          <div className="row wrap"><button className="primary" onClick={()=>{setSnapshotGaji({...imporGaji,diimporPada:new Date().toLocaleString('id-ID')});setGajiPeriod(imporGaji.period);setGajiPage(1);setGajiPanel('');say('Snapshot rincian gaji diterapkan untuk periode '+imporGaji.period+' (hanya sesi ini).')}}>Terapkan snapshot</button>
          <button onClick={()=>setImporGaji(null)}>Batal</button></div>
        </div>}
      </div>}
      <div className="filterRow reportFilters">
        <label>Periode<BulanCustom value={gajiPeriod} onChange={e=>{setGajiPeriod(e.target.value);setGajiPage(1)}}/></label>
        {!isKaryawan&&<label>Organisasi<PilihCustom value={gajiDept} onChange={e=>{setGajiDept(e.target.value);setGajiPage(1)}}><option>Semua organisasi</option>{orgs.map(d=><option key={d}>{d}</option>)}</PilihCustom></label>}
        {!isKaryawan&&<label className="grow">Cari karyawan<input placeholder="Nama, Employee ID, organisasi, jabatan" value={gajiQ} onChange={e=>{setGajiQ(e.target.value);setGajiPage(1)}}/></label>}
      </div>
      <div className="grid4 statGrid reportStats">
        <div className="stat"><span>Karyawan tampil</span><b>{terfilter.length}</b></div>
        <div className="stat"><span>Total tunjangan</span><b>{rp(jumlah(r=>r.totalAllowance))}</b></div>
        <div className="stat"><span>Total potongan</span><b>{rp(jumlah(r=>r.totalDeduction))}</b></div>
        <div className="stat"><span>Total Take Home Pay</span><b>{rp(jumlah(r=>r.takeHomePay))}</b></div>
      </div>
      <div className="tableWrap attendanceWrap"><table className="attendanceTable salaryTable">
        <thead>
          <tr><th className="stickyCol oc1" rowSpan={2}>Employee ID</th><th className="stickyCol oc2" rowSpan={2}>Full Name</th>
            <th rowSpan={2}>Job Position</th><th rowSpan={2}>Organization</th><th rowSpan={2}>Job Level</th>
            <th rowSpan={2}>Basic Salary</th><th className="groupCol" colSpan={4}>Allowance</th>
            <th className="totalCol" rowSpan={2}>Total Allowance</th>
            <th className="groupCol" colSpan={6}>Deduction</th>
            <th className="totalCol" rowSpan={2}>Total Deduction</th>
            <th className="totalCol" rowSpan={2}>Take Home Pay</th>
            <th rowSpan={2}>Bank Account</th><th rowSpan={2}>Bank Account Holder</th></tr>
          <tr>{SALARY_ALLOWANCE_HEADERS.map(h=><th key={h} className="subCol">{h}</th>)}
            {SALARY_DEDUCTION_HEADERS.map(h=><th key={h} className="subCol">{h}</th>)}</tr>
        </thead>
        <tbody>{tampil.map(r=><tr key={r.employeeId+r.name}>
          <td className="stickyCol oc1">{r.employeeId}</td><td className="stickyCol oc2"><b>{r.name}</b></td>
          <td>{r.position}</td><td>{r.organization}</td><td>{r.level}</td>
          <td className="moneyCell">{rp(r.basicSalary)}</td>
          {r.allowances.map((v,i)=><td key={'a'+i} className="moneyCell">{rp(v)}</td>)}
          <td className="totalCell moneyCell">{rp(r.totalAllowance)}</td>
          {r.deductions.map((v,i)=><td key={'d'+i} className="moneyCell">{rp(v)}</td>)}
          <td className="totalCell moneyCell">{rp(r.totalDeduction)}</td>
          <td className="totalCell moneyCell">{rp(r.takeHomePay)}</td>
          <td>{r.bankAccount||'-'}</td><td>{r.bankHolder||'-'}</td>
        </tr>)}</tbody></table>
        {tampil.length===0&&<p className="emptyNote">Tidak ada karyawan pada saringan ini.</p>}
      </div>
      <div className="row wrap reportPager"><span className="muted">Menampilkan {tampil.length} dari {terfilter.length} karyawan · geser tabel untuk 21 kolom</span>
        <span className="spacer"/><button disabled={page<=1} onClick={()=>setGajiPage(page-1)}>Sebelumnya</button><b>Halaman {page} / {pages}</b><button disabled={page>=pages} onClick={()=>setGajiPage(page+1)}>Berikutnya</button></div>
    </section>;
  })();

 const akunAdmin=akunLogin.find((a:any)=>a.role==='admin');
 const akunUser=akunLogin.find((a:any)=>a.role==='karyawan');
 const checklistAwal=!isKaryawan&&!(akunAdmin?.status==='Aktif'&&akunUser?.status==='Aktif')&&<section className="card reveal setupChecklist" aria-label="Langkah awal Lockin">
   <h3>Langkah awal Lockin</h3>
   <ol>
     <li className="done"><span><Icon n="check" size={15}/></span><div><b>Super Admin aktif</b><small>{akunLogin.find((a:any)=>a.role==='super_admin')?.email||user.email||''}</small></div></li>
     <li className={akunAdmin?.status==='Aktif'?'done':''}><span>{akunAdmin?.status==='Aktif'?<Icon n="check" size={15}/>:'2'}</span><div><b>{akunAdmin?(akunAdmin.status==='Aktif'?'Admin aktif':'Admin menunggu aktivasi'):'Buat Admin'}</b><small>{akunAdmin?akunAdmin.email+' · '+(akunAdmin.status||'Menunggu aktivasi'):'Super Admin tambah karyawan Admin, lalu undang akun Admin. Admin membuat kata sandi sendiri lewat tautan aktivasi.'}</small></div>
       {!akunAdmin&&isSuper&&<button className="primary small" onClick={()=>{setPeranWizard('admin');go('addEmployee')}}>Buat Admin</button>}
       {akunAdmin&&akunAdmin.status!=='Aktif'&&<button className="small" onClick={()=>{setSettingsTab('akun');go('settings',true)}}>Lihat undangan</button>}</li>
     <li className={akunUser?.status==='Aktif'?'done':''}><span>{akunUser?.status==='Aktif'?<Icon n="check" size={15}/>:'3'}</span><div><b>{akunUser?(akunUser.status==='Aktif'?'User pertama aktif':'User pertama menunggu aktivasi'):'Buat user pertama'}</b><small>{akunUser?akunUser.email+' · '+(akunUser.status||'Menunggu aktivasi'):'Setelah Admin masuk, Admin/Super Admin tambah karyawan user dan undang akun ESS.'}</small></div>
       {!akunUser&&<button className="primary small" onClick={()=>{setPeranWizard('karyawan');go('addEmployee')}}>Buat user</button>}
       {akunUser&&akunUser.status!=='Aktif'&&<button className="small" onClick={()=>{setSettingsTab('akun');go('settings',true)}}>Lihat undangan</button>}</li>
   </ol>
   {!server&&<p className="muted">Mode lokal: tautan aktivasi dibuka di browser yang sama. Di VPS, tautan dikirim ke email Admin/user.</p>}
 </section>;
 const tanggalJadwal=new Date().toLocaleDateString('id-ID',{weekday:'short',day:'numeric',month:'short',year:'numeric'});
 const mobileHome=<section className="mobileHome" aria-label="Beranda mobile Lockin">
   <div className="mobileGreet"><Avatar user={user}/><div><span>{sapaan},</span><b>{user.name}</b><small>{user.role} · {modeLabel}</small></div></div>
   <div className={'mobileShiftCard'+(ownOff?' offShiftCard':'')}>
     <div className="mobileShiftHead">Jadwal shift untuk {tanggalJadwal}</div>
     <div className="mobileShiftBody">
       <b className={ownOff?'offText':''}>{ownOff?'OFF — Libur':ownShiftName}</b><span>{jamShift(ownShift)}</span>
       <div className="mobileClockBtns">
         <button disabled={ownOff} onClick={()=>openClock('Masuk')}><Icon n="logout" size={22}/>{ownOff?'OFF · Libur':'Clock in'}</button>
         <button disabled={ownOff&&!clockInSaya} onClick={()=>openClock('Pulang')}><Icon n="logout" size={22}/>Clock out</button>
       </div>
       <p>{ownOff&&!clockInSaya?'Hari ini libur / ganti hari. Clock in tidak diperlukan.':clockOutSaya?`Anda telah berhasil clock out pada pukul ${clockOutSaya.time}`:clockInSaya?`Anda telah berhasil clock in pada pukul ${clockInSaya.time}`:'Anda belum clock in hari ini'}</p>
     </div>
   </div>
   <div className="mobileShortcuts">
     {[
       ['wallet','Reimbursement',()=>setReqForm('Reimbursement')],
       ['calendar','Cuti',()=>setReqForm('Cuti')],
       ['pin','Presensi Online',()=>openClock(clockInSaya&&!clockOutSaya?'Pulang':'Masuk')],
       ['clock','Lembur',()=>setReqForm('Lembur')],
       ['form','Daftar Kehadiran',()=>go('attendance')],
       ['pay','Slip Gaji',()=>go('payroll')],
       ['calendar','Kalender',()=>go('calendar')],
       ['apps','Semua Aplikasi',()=>setDrawer(true)],
     ].map(([ic,label,aksi]:any,i)=><button key={label} onClick={aksi}><span className={'mobileShortcutIcon c'+(i%4)}><Icon n={ic} size={25}/></span><span>{label}</span></button>)}
   </div>
   <div className="mobileAnnounce">
     <div><h2>Pengumuman</h2><button className="link" onClick={()=>go('inbox')}>Lihat semua</button></div>
     <span className="mobileAnnounceIcon"><Icon n="form" size={42}/></span>
     <b>Belum ada pengumuman</b><p>Pengumuman perusahaan akan muncul di sini</p>
   </div>
 </section>;
 const clockOverlay=clockFlow&&<div className="clockOverlay" role="dialog" aria-modal="true" aria-label={clockFlow.type==='Masuk'?'Clock in':'Clock out'}>
   {clockFlow.step==='map'?<>
     <header className="clockHead"><button aria-label="Kembali" onClick={()=>{stopCam();setClockFlow(null)}}><Icon n="chevL" size={27}/></button><h1>Clock {clockFlow.type==='Masuk'?'in':'out'}</h1><button aria-label="Muat ulang GPS" onClick={()=>getGps()}><Icon n="swap" size={24}/></button></header>
     <div className={'clockShiftChip'+(ownOff?' offShiftChip':'')}><span>{ownOff?'OFF — Libur':ownShiftName}</span><b><Icon n="calendar" size={18}/>{tanggalJadwal} ({jamShift(ownShift)})</b></div>
     <div className="clockMap"><PetaRadius lat={settings.lat} lng={settings.lng} radius={settings.radius} gps={gpsTerkini} height={430}/></div>
     <section className="clockSheet">
       <div className="clockGpsStatus" data-validasi="gps" tabIndex={-1}>{gpsTerkini?<><Icon n="pin" size={20}/><span><b>{(settings.radiusStrict===false?gpsTerkini.dist<=settings.radius:gpsTerkini.dist+gpsTerkini.acc<=settings.radius)?'Di dalam radius ketat kantor':'Di luar radius ketat kantor'}</b><small>{gpsTerkini.dist.toLocaleString('id-ID')} m dari kantor · akurasi ±{gpsTerkini.acc.toLocaleString('id-ID')} m · batas akurasi ±{settings.gpsAccuracyMax??50} m{(settings.radiusStrict===false?gpsTerkini.dist>settings.radius:gpsTerkini.dist+gpsTerkini.acc>settings.radius)?' · tetap tercatat, masuk persetujuan':''}</small></span></>:<><Icon n="pin" size={20}/><span><b>{gpsBusy?'Mencari lokasi GPS…':'Lokasi belum terdeteksi'}</b><small>Aktifkan izin lokasi, lalu muat ulang GPS.</small></span><button onClick={()=>getGps()}>Ambil GPS</button></>}</div>
       {gpsSangatTidakPresisi&&<div className="banner warn" role="alert"><Icon n="warn" size={17}/><span>{peringatanGpsTidakPresisi}</span></div>}
       {peringatanTitikLokal&&<div className="banner info"><Icon n="info" size={17}/><span>{peringatanTitikLokal}</span></div>}
       {bisaJalanPintasKalibrasi&&<div className="banner warn"><Icon n="target" size={17}/><span>GPS HP sudah akurat tetapi titik kantor masih jauh. Bila kamu sedang berdiri di titik kantor sebenarnya, kalibrasi ulang titiknya.</span><button type="button" onClick={bukaKalibrasiGps}>Kalibrasi titik kantor</button></div>}
       {(()=>{const awal=clockFlow.type==='Pulang'&&!ownOff?pulangLebihAwalMenit(ownShift,new Date().toTimeString().slice(0,5)):0;
         return awal>0?<div className="banner warn" role="alert"><Icon n="warn" size={17}/><span>Clock out sekarang <b>{awal} menit lebih awal</b> dari jam selesai shift {ownShiftName} ({jamShift(ownShift)}). Alasan wajib diisi dan clock out masuk persetujuan atasan/Super Admin sesuai jalur approval.</span></div>:null})()}
       <label className="clockNote"><Icon n="form" size={21}/><input data-validasi={clockFlow.type==='Pulang'&&!ownOff&&pulangLebihAwalMenit(ownShift,new Date().toTimeString().slice(0,5))>0?'alasan-pulang-awal':undefined} aria-required={clockFlow.type==='Pulang'&&!ownOff&&pulangLebihAwalMenit(ownShift,new Date().toTimeString().slice(0,5))>0} value={clockNote} onChange={e=>setClockNote(e.target.value)} placeholder={clockFlow.type==='Pulang'&&!ownOff&&pulangLebihAwalMenit(ownShift,new Date().toTimeString().slice(0,5))>0?'Alasan pulang lebih awal (wajib)':'Catatan (opsional)'}/></label>
       <div className="clockSelfie">
         {camOn?<><video ref={videoRef} autoPlay playsInline muted/><div><button className="primary" onClick={capture}>Ambil swafoto</button><button onClick={stopCam}>Tutup kamera</button></div></>
         :selfie?<><img src={selfie} alt="Swafoto absensi"/><div><b>Swafoto siap</b><button onClick={()=>setSelfie('')}>Hapus</button></div></>
         :<button className="clockSelfieBtn" onClick={startCam}><span><Icon n="camera" size={22}/>Ambil swafoto (opsional)</span><Icon n="chevR" size={20}/></button>}
         {!camOn&&!selfie&&<label className="clockUpload">Unggah foto<input type="file" accept="image/*" capture="user" hidden onChange={e=>e.target.files?.[0]&&uploadSelfie(e.target.files[0])}/></label>}
       </div>
       <button className="clockSubmit" disabled={clockBusy||gpsBusy||(settings.gps&&(!gpsTerkini||gpsTerkini.acc>(settings.gpsAccuracyMax??50)))} onClick={submitClock}>{clockBusy?'Mengirim…':'Kirim'}</button>
     </section>
   </>:<>
     <header className="clockSuccessHead"><button aria-label="Tutup" onClick={()=>setClockFlow(null)}><Icon n="x" size={28}/></button></header>
     <section className="clockSuccess">
       <span className="clockSuccessIcon"><Icon n="check" size={72}/></span>
       <h1>Jam {clockFlow.type==='Masuk'?'masuk':'pulang'} berhasil</h1>
       <p>Jadwal: {tanggalJadwal}<br/><b className={ownOff?'offText':''}>{ownOff?'OFF — Libur':ownShiftName}</b><br/>{jamShift(ownShift)}</p>
       <strong className={clockFlow.hasil.telat||clockFlow.hasil.outside?'late':''}>{clockFlow.hasil.time}</strong>
       <span className={'clockSuccessStatus '+(clockFlow.hasil.telat||clockFlow.hasil.outside||clockFlow.hasil.awalMenit?'late':'ok')}>{clockFlow.hasil.awalMenit?`Pulang lebih awal ${clockFlow.hasil.awalMenit} menit · menunggu persetujuan${clockFlow.hasil.outside?' · juga di luar radius':''}`:clockFlow.hasil.outside?'Di luar radius · menunggu persetujuan':clockFlow.hasil.telat?'Terlambat hadir':clockFlow.type==='Masuk'?'Tepat waktu':'Clock out tercatat'}</span>
       {clockFlow.hasil.awalMenit>0&&<p>Alasan: {clockFlow.hasil.alasanAwal}</p>}
       {clockFlow.type==='Pulang'&&clockFlow.hasil.lemburMenit>0&&<span className="clockSuccessStatus ok">Lembur otomatis {formatDurasiMenit(clockFlow.hasil.lemburMenit)} dari clock out kamu</span>}
       <p>Presensi Anda berhasil terkirim. Data akan muncul di log dalam beberapa saat.</p>
       <button className="clockSubmit" onClick={()=>{setClockFlow(null);go('home')}}>Kembali ke beranda</button>
       <button className="clockListLink" onClick={()=>{setClockFlow(null);go('attendance')}}><Icon n="form" size={21}/><span>Lihat daftar absensi</span><Icon n="chevR" size={20}/></button>
     </section>
   </>}
 </div>;

 return <div className={'shell'+(view==='home'?' homeShell':'')}>
  <header className="topbar">
    <button className="iconBtn burger" aria-label="Menu" onClick={()=>setDrawer(!drawer)}><Icon n="menu"/></button>
    <div className="brand"><img className="logo" src="logo.svg" alt="Logo Jumpwin"/><b>Jumpwin Sports Indonesia</b><span className="hris">HRIS<Icon n="chevD" size={14}/></span><span className={'modeTag '+(server?'server':'local')}>{modeLabel}</span><span className={'roleTag '+roleKey}>{user.role}</span></div>
    <div className="topRight">
      <button className="summarize" onClick={()=>go('recap')}><Icon n="sparkle" size={17}/> Ringkas data</button>
      <div className="popWrap"><button className={'iconBtn'+(pop==='plus'?' on':'')} aria-label="Tambah atau buat pengajuan" onClick={()=>setPop(pop==='plus'?'':'plus')}><Icon n="plus"/></button>
        {pop==='plus'&&<div className="popover plusMenu">
          {bisaInput&&<><small>TAMBAH / BUAT</small>
          <button onClick={()=>go('addEmployee')}><Icon n="users" size={18}/>Karyawan baru</button>
          <button onClick={()=>go('transfer')}><Icon n="swap" size={18}/>Pindah karyawan</button>
          <div className="plusSep"/></>}<small>PENGAJUAN</small>
          <button onClick={()=>request('Cuti')}><Icon n="calendar" size={18}/>Cuti</button>
          <button onClick={()=>{setPop('');go('attendance')}}><Icon n="clock" size={18}/>Absensi</button>
          <button onClick={()=>request('Lembur')}><Icon n="chart" size={18}/>Lembur</button>
          <button onClick={()=>isKaryawan?request('Izin'):go('shift')}><Icon n="swap" size={18}/>Ganti shift</button>
        </div>}</div>
      {!isKaryawan&&<div className="popWrap searchWrap"><button className={'iconBtn'+(pop==='search'?' on':'')} aria-label="Cari" onClick={()=>setPop(pop==='search'?'':'search')}><Icon n="search"/></button>
        {pop==='search'&&<div className="popover wide searchPop"><input autoFocus placeholder="Cari karyawan…" value={query} onChange={e=>setQuery(e.target.value)} onKeyDown={e=>{if(e.key==='Enter')go('employees')}}/><button onClick={()=>go('employees')}><Icon n="search" size={17}/>Cari karyawan</button></div>}</div>}
      <button className={'iconBtn'+(view==='inbox'?' on':'')} aria-label="Pesan dan notifikasi" onClick={()=>go('inbox')}><Icon n="bell"/>{(isKaryawan?pendingSaya:pending)>0&&<em>{isKaryawan?pendingSaya:pending}</em>}</button>
      <div className="popWrap"><button className={'iconBtn gridBtn'+(pop==='grid'?' on':'')} aria-label="Ganti aplikasi" onClick={()=>setPop(pop==='grid'?'':'grid')}><Icon n="grid" size={21}/></button>
        {pop==='grid'&&<div className="popover appsMenu"><button onClick={()=>go('home')}><Icon n="home" size={18}/>HRIS</button><button onClick={()=>go('attendance')}><Icon n="clock" size={18}/>Absensi</button>{!isAdmin&&<button onClick={()=>go('payroll')}><Icon n="pay" size={18}/>{isKaryawan?'Slip Gaji Saya':'Penggajian'}</button>}</div>}</div>
      <div className="popWrap"><button className={'userChip'+(pop==='user'?' on':'')} onClick={()=>setPop(pop==='user'?'':'user')}><Avatar user={user}/><span className="userText"><b>{user.name}</b><small>{settings.company}</small></span></button>
        {pop==='user'&&<div className="accountPanel withPromo">
          <div className="zeerpPromo">
            <div className="zeerpArt"><div className="zeerpGlow"/><div className="zeerpScene">
              <div className="zeerpDash">
                <div className="zdHead"><span className="zdLogo">z</span><b>zeerp</b><em>LIVE EFF</em></div>
                <div className="zdEff"><span>Produksi Per Jam</span><b>86%</b></div>
                <div className="zdBars">{[38,55,44,70,58,82,66].map((h,i)=><i key={i} style={{height:h+'%'}}/>)}</div>
                <div className="zdRows"><span>PPIC · Order berjalan</span><b>12</b></div>
                <div className="zdRows"><span>Inventori fabric</span><b>aman</b></div>
              </div>
              <div className="zeerpCard zc2"><Icon n="apps" size={15}/>Inventori</div>
              <div className="zeerpCard zc3"><Icon n="clock" size={15}/>PPIC</div>
              <div className="zeerpCard zc1"><Icon n="chart" size={15}/>Dashboard</div>
            </div><div className="zeerpBase"/></div>
            <h3>Lebih optimal dengan zeerp</h3>
            <p>Atasi tantangan pengelolaan produksi, inventori, dan operasional pabrik dengan sistem ERP yang terhubung langsung dengan data karyawan di Lockin.</p>
            <button className="link" onClick={()=>window.open('https://rezipn.github.io/zeerp-showcase/','_blank')}>Lihat selengkapnya</button>
            <div className="zeerpFoot"><span/><button className="primary" onClick={()=>window.open('https://rezipn.github.io/zeerp-showcase/','_blank','noopener')}>Jadwalkan diskusi</button></div>
          </div>
          <div className="accountMenu">
            <div className="accountHead"><Avatar user={user} cls="lg"/><b>{user.name}</b><small>{settings.company}</small></div>
            <button onClick={()=>go('account')}><Icon n="gear" size={18}/>Pengaturan akun</button>
            <button onClick={()=>go('company')}><Icon n="building" size={18}/>Info perusahaan</button>
            <div className="plusSep"/>
            <button onClick={()=>{setSettingsTab('akun');go('settings',true)}}><Icon n="users" size={18}/>Minta kontak PIC</button>
            <button onClick={()=>go('attendance')}><Icon n="help" size={18}/>Pusat bantuan<em className="newTag">Baru</em><span className="ext"><Icon n="external" size={15}/></span></button>
            <button onClick={()=>say('Yang baru: panel akun, kotak pesan, dan menu tambah yang lebih rapi.')}><Icon n="sparkle" size={18}/>Yang baru<span className="ext"><Icon n="external" size={15}/></span></button>
            <button onClick={()=>say('Bantuan: hubungi Admin perusahaan untuk kendala akun dan absensi.')}><Icon n="help" size={18}/>Bantuan</button>
            <button onClick={keluar}><Icon n="logout" size={18}/>Keluar</button>
            <div className="accountLegal"><button onClick={()=>say('Kebijakan privasi Lockin.')}>Privasi</button><button onClick={()=>say('Syarat penggunaan Lockin.')}>Syarat</button><button onClick={()=>say('Tentang akun Lockin.')}>Tentang Akun Lockin</button><small>Lockin © 2026</small></div>
          </div>
        </div>}</div>
    </div>
  </header>

  <aside className={'sidebar '+(drawer?'open':'')}>
    {nav.map(([v,ic,label])=><button key={v} className={view===v?'active':''} onClick={()=>go(v)}><span><Icon n={ic} size={19}/></span>{label}</button>)}
    {!isKaryawan&&<>
    <button className={['employees','onboarding','offboarding','addEmployee','transfer','resignation','prorate','ptkp'].includes(view)?'active':''} onClick={()=>setFlyOpen(flyOpen==='karyawan'?'':'karyawan')} aria-expanded={flyOpen==='karyawan'} aria-haspopup="menu"><span><Icon n="users" size={19}/></span>Karyawan<i><Icon n={flyOpen==='karyawan'?'chevD':'chevR'} size={15}/></i></button>
    <button className={['timeoff','attendance','overtime','calendar','shift','recap','liveness','approval'].includes(view)?'active':''} onClick={()=>setFlyOpen(flyOpen==='waktu'?'':'waktu')} aria-expanded={flyOpen==='waktu'} aria-haspopup="menu"><span><Icon n="clock" size={19}/></span>Waktu<i><Icon n={flyOpen==='waktu'?'chevD':'chevR'} size={15}/></i></button>
    <button className={view==='payroll'?'active':''} onClick={()=>setFlyOpen(flyOpen==='penggajian'?'':'penggajian')} aria-expanded={flyOpen==='penggajian'} aria-haspopup="menu"><span><Icon n="pay" size={19}/></span>Penggajian<i><Icon n={flyOpen==='penggajian'?'chevD':'chevR'} size={15}/></i></button>
    <button className={view==='company'?'active':''} onClick={()=>go('company')}><span><Icon n="building" size={19}/></span>Perusahaan</button>
    <div className="sideSep"/>
    <button className={view==='settings'?'active':''} onClick={()=>setFlyOpen(flyOpen==='pengaturan'?'':'pengaturan')} aria-expanded={flyOpen==='pengaturan'} aria-haspopup="menu"><span><Icon n="gear" size={19}/></span>Pengaturan<i><Icon n={flyOpen==='pengaturan'?'chevD':'chevR'} size={15}/></i></button></>}
    <div className="sideFoot"><b>{user.role}</b><br/>{isSuper?'Approval default + gaji/pajak':isAdmin?'Input data · tanpa gaji/pajak':'ESS · data sendiri'}{server?' · '+modeLabel:<> · DEMO LOKAL</>}</div>
  </aside>
    {flyOpen==='karyawan'&&<div className="menuFlyout" style={{'--flyTop':'158px'} as any} role="menu" aria-label="Menu Karyawan">
      <small>KARYAWAN</small>
      {([['employees','Daftar karyawan'],['onboarding','Onboarding'],['offboarding','Offboarding'],['transfer','Pindah karyawan'],['resignation','Pengunduran diri massal'],['prorate','Impor/ekspor prorata'],['ptkp','Penyesuaian status PTKP']] as [View,string][]).map(([v,label])=>
        <button key={v} role="menuitem" className={view===v?'on':''} onClick={()=>go(v)}>{label}{(v==='onboarding'||v==='offboarding')&&<em className="newTag">Baru</em>}</button>)}
      <small className="addons">TAMBAHAN</small>
      <button role="menuitem" className={view==='addEmployee'?'on':''} onClick={()=>go('addEmployee')}>Tambah karyawan</button>
    </div>}
    {flyOpen==='waktu'&&<div className="menuFlyout" style={{'--flyTop':'202px'} as any} role="menu" aria-label="Menu Waktu">
      <small>WAKTU</small>
      {([['timeoff','Cuti'],['attendance','Absensi'],['overtime','Lembur'],['calendar','Kalender'],['shift','Penjadwal'],['recap','Laporan Waktu']] as [View,string][]).map(([v,label])=>
        <button key={v} role="menuitem" className={view===v?'on':''} onClick={()=>go(v)}>{label}{v==='recap'&&<em className="newTag">Baru</em>}</button>)}
      <button role="menuitem" className={view==='approval'?'on':''} onClick={()=>go('approval')}>Persetujuan{pending>0&&<em className="badge">{pending}</em>}</button>
      <small className="addons">TAMBAHAN</small>
      <button role="menuitem" className={view==='liveness'?'on':''} onClick={()=>go('liveness')}>Liveness<span className="liveDot"><Icon n="eye" size={14}/></span></button>
    </div>}
    {flyOpen==='penggajian'&&<div className="menuFlyout" style={{'--flyTop':'246px'} as any} role="menu" aria-label="Menu Penggajian">
      <small>PENGGAJIAN</small>
      <button role="menuitem" className={view==='payroll'&&payrollTab==='proses'?'on':''} onClick={()=>{setPayrollTab('proses');go('payroll',true)}}>Proses Penggajian</button>
      <small className="addons">LAPORAN</small>
      {([['absensi','Laporan Absensi'],['lembur','Laporan Lembur'],['gaji','Rincian Gaji']] as [string,string][]).map(([r,label])=>
        <button key={r} role="menuitem" className={view==='payroll'&&payrollTab==='laporan'&&payrollReport===r?'on':''} onClick={()=>{setPayrollReport(r);setPayrollTab('laporan');go('payroll',true)}}>{label}{r==='gaji'&&<em className="newTag">{isAdmin?'Terkunci':'Baru'}</em>}</button>)}
    </div>}
    {flyOpen==='pengaturan'&&<div className="menuFlyout" style={{'--flyTop':'346px'} as any} role="menu" aria-label="Menu Pengaturan">
      <small>PENGATURAN</small>
      {([['umum','Umum & GPS'],['akun','Akun Login & Aktivasi'],['approval','Jalur Approval'],['akses','3 Akses Lockin']] as [string,string][]).map(([t,label])=>
        <button key={t} role="menuitem" className={view==='settings'&&settingsTab===t?'on':''} onClick={()=>{setSettingsTab(t);go('settings',true)}}>{label}{t==='akun'&&<em className="newTag">Baru</em>}</button>)}
      <small className="addons">LAINNYA</small>
      <button role="menuitem" className={view==='account'?'on':''} onClick={()=>go('account')}>Pengaturan Akun Saya</button>
      <button role="menuitem" className={view==='company'?'on':''} onClick={()=>go('company')}>Info Perusahaan</button>
    </div>}
  {drawer&&<div className="scrim" onClick={()=>{setDrawer(false);setFlyOpen('')}}/>}

  {navFx>0&&<div className={'navSweep '+navDir} key={'sweep-'+navFx} aria-hidden="true"><i/></div>}
  {navLoading&&<SkeletonHalaman key={navLoading.id} label={navLoading.label} variant={navLoading.variant} leaving={navLoading.leaving}/>}
  <main className={'main pageTransition '+navDir} key={view+'-'+navFx} aria-busy={!!navLoading}>
  {apiError&&<div className="banner error"><Icon n="warn" size={17}/><span>{apiError}</span><button onClick={()=>setApiError('')}>Tutup</button></div>}
  {view==='home'&&mobileHome}
  {view==='home'&&checklistAwal}
  {view==='home'&&isKaryawan&&<>
    <section className="card heroCard essHero reveal"><div className="heroText">
      <h1>{sapaan}{namaSapaan}!</h1>
      <div className="heroMeta"><span><Icon n="calendar" size={15}/>{new Date().toLocaleDateString('id-ID',{weekday:'long',day:'numeric',month:'long',year:'numeric'})}</span><span><Icon n="building" size={15}/>{saya?`${saya.dept} · ${saya.level}`:settings.company}</span>{saya&&<span className={ownOff?'offText':''}><Icon n="clock" size={15}/>{ownOff?'OFF — Libur':'Shift '+ownShiftName}</span>}</div>
      <small className="label">Pintasan ESS</small><div className="row wrap heroPills">
        <button className="pill" onClick={()=>go('attendance')}>Absen masuk/pulang</button>
        <button className="pill" onClick={()=>request('Cuti')}>Ajukan cuti</button>
        <button className="pill" onClick={()=>request('Lembur')}>Ajukan lembur</button>
        <button className="pill" onClick={()=>go('payroll')}>Slip gaji saya</button>
      </div></div>
      <div className="essStats">
        <div className="stat essStat cuti"><Icon n="calendar" size={20}/><b>{saya?saldoCuti(saya).sisa:0} hari</b><span>Sisa saldo cuti{saya&&!saldoCuti(saya).aktif?' · aktif '+saldoCuti(saya).genap:''}</span></div>
        <div className="stat essStat pengajuan"><Icon n="form" size={20}/><b>{reqs.filter(r=>r.empId===user.employeeId&&r.status==='Menunggu').length}</b><span>Pengajuan saya menunggu</span></div>
        <div className="stat essStat approval"><Icon n="check" size={20}/><b>{pendingSaya}</b><span>Menunggu persetujuan saya{saya?` (${saya.level})`:''}</span></div>
      </div>
    </section>
    <section className="card reveal"><h3>Pengajuan saya</h3>
      {reqs.filter(r=>r.empId===user.employeeId).length===0?<p className="emptyNote">Belum ada pengajuan. Ajukan cuti/lembur dari pintasan di atas — diteruskan ke Super Admin, kecuali ada jalur approval berdasarkan jabatanmu.</p>
      :<div className="tableWrap"><table><thead><tr><th>Jenis</th><th>Tanggal</th><th>Diteruskan ke</th><th>Status</th></tr></thead><tbody>
      {reqs.filter(r=>r.empId===user.employeeId).map(r=><tr key={r.id}><td>{r.kind}</td><td>{r.date}</td><td>{labelApprover(r)}</td><td><span className={'tag '+(r.status==='Disetujui'?'ok':r.status==='Ditolak'?'bad':'warnTag')}>{r.status}</span></td></tr>)}
      </tbody></table></div>}
      <div className="row wrap essActions"><button className="primary" onClick={()=>go('approval')}>Lihat pengajuan & persetujuan</button><button onClick={()=>go('recap')}>Rekap saya</button><button onClick={()=>go('profile')}>Profil saya</button></div>
    </section>
  </>}
  {view==='home'&&!isKaryawan&&<>
    <div className="banner info reveal"><Icon n="info" size={17}/><span>Kuota karyawan <b>Unlimited</b> — {totalEmp} karyawan terdaftar, tanpa batas kuota.</span><button onClick={()=>go('company')}>Info perusahaan</button></div>
    <div className="banner warn reveal"><Icon n="warn" size={17}/><span>Ada {pending} pengajuan menunggu{isAdmin?' — keputusan oleh Super Admin / jabatan yang ditunjuk jalur approval (Admin input data saja)':' persetujuan'}.</span><button onClick={()=>go('approval')}>Lihat</button></div>
    <section className="card heroCard reveal">
      <div className="heroText"><h1>{sapaan}{namaSapaan}!</h1>
      <div className="heroMeta"><span><Icon n="calendar" size={15}/>{new Date().toLocaleDateString('id-ID',{weekday:'long',day:'numeric',month:'long',year:'numeric'})}</span><span className="ok"><Icon n="users" size={15}/><b>{present}</b>&nbsp;hadir hari ini</span><span className={late?'warnChip':''}><Icon n="clock" size={15}/><b>{late}</b>&nbsp;telat</span></div>
      <small className="label">Pintasan</small><div className="row heroPills">
        <button className="pill" onClick={()=>request('Cuti')}>Ajukan cuti</button>
        <button className="pill" onClick={()=>request('Lembur')}>Ajukan lembur</button>
        <button className="pill" onClick={()=>go('attendance')}>Ajukan koreksi absensi</button>
        <button className="pill" onClick={()=>request('Sakit')}>Pengajuan lain<Icon n="chevD" size={15}/></button>
      </div></div>
      <div className="heroArtWrap" aria-hidden="true"><svg className="heroArt" viewBox="-12 -8 324 206" aria-hidden="true"><rect x="212" y="10" width="72" height="52" rx="14" fill="#12a150"/><path d="M228 62l-6 20 30-20" fill="#12a150"/><path d="M228 36l13 13 24-27" fill="none" stroke="#fff" strokeWidth="8" strokeLinecap="round" strokeLinejoin="round"/><circle cx="218" cy="72" r="27" fill="#f2b28a"/><path d="M190 72c0-30 14-44 30-44s28 16 27 44l-4 34h-50z" fill="#5b3428"/><path d="M178 176c2-42 18-64 42-64s38 22 40 64z" fill="#b4233a"/><rect x="112" y="118" width="112" height="62" rx="5" fill="#344054"/><rect x="120" y="126" width="96" height="46" rx="3" fill="#dbeafe"/><path d="M96 182h150l14 8H82z" fill="#98a2b3"/><rect x="70" y="184" width="210" height="6" rx="3" fill="#d0d5dd"/></svg></div>
    </section>
    <div className="grid4 statGrid">
      {(()=>{const f=dashFaktor('status'),tot=dashTotal('status');const rows:[string,string][]=[['Kontrak','#1593d1'],['Percobaan','#f26d21'],['Pelatihan','#5b3df5']];return <section className={'card reveal statCard'+(dashFilter?.card==='status'?' filterOpen':'')}><div className="cardHead"><h3>Status Kepegawaian <span className="info"><Icon n="info" size={15}/></span></h3><button className="dots" aria-label="Lihat data karyawan" onClick={()=>go('employees')}><Icon n="dots" size={19}/></button></div><div className="stackBar">{rows.map(([k,c])=><i key={k} style={{width:(tot?Math.round(hitungStatus(k)*f)/Math.max(tot,1)*100:0)+'%',background:c}}/>)}</div><div className="barScale"><span>0%</span><span>100%</span></div>
        <div className="kv total"><span>Total</span><b>{tot}</b></div>
        {rows.map(([k,c])=>{const v=Math.round(hitungStatus(k)*f);return <div className="kv" key={k}><span><em className="dot" style={{background:c}}/>{k}</span><span className="kvNum"><b>{v}</b><small>{tot?(v/tot*100).toFixed(1).replace('.',',')+'%':'-'}</small></span></div>})}{dashFilterUI('status')}</section>})()}
      {(()=>{const f=dashFaktor('masa');const thn=(e:Emp)=>e.join?(Date.now()-new Date(e.join+'T00:00:00').getTime())/(365.25*86400000):0;const a=Math.round(emps.filter(e=>thn(e)<1).length*f),b=Math.round(emps.filter(e=>thn(e)>=1&&thn(e)<=3).length*f),mx=Math.max(a,b,1);return <section className={'card reveal statCard'+(dashFilter?.card==='masa'?' filterOpen':'')}><div className="cardHead"><h3>Masa Kerja <span className="info"><Icon n="info" size={15}/></span></h3><button className="dots" aria-label="Lihat data karyawan" onClick={()=>go('employees')}><Icon n="dots" size={19}/></button></div><div className="bars"><div className="yAxis"><span>{mx}</span><span>{Math.round(mx*2/3)}</span><span>{Math.round(mx/3)}</span><span>0</span></div><div><i style={{height:Math.round(a/mx*100)+'%'}}/><small>&lt; 1 thn · {a}</small></div><div><i style={{height:Math.round(b/mx*100)+'%'}}/><small>1–3 thn · {b}</small></div></div>{dashFilterUI('masa')}</section>})()}
      {(()=>{const f=dashFaktor('level'),tot=dashTotal('level');const rows:[string,number,string][]=[['Manajer',0,'#5b3df5'],['Pemimpin',0,'#f26d21'],['Staf',0,'#1593d1'],['Operator',0,'#c81e2b']];const val=(k:string)=>Math.round(emps.filter(e=>e.level===k).length*f);return <section className={'card reveal statCard'+(dashFilter?.card==='level'?' filterOpen':'')}><div className="cardHead"><h3>Level Jabatan <span className="info"><Icon n="info" size={15}/></span></h3><button className="dots" aria-label="Lihat data karyawan" onClick={()=>go('employees')}><Icon n="dots" size={19}/></button></div><div className="stackBar">{rows.map(([k,v0,c])=><i key={k} style={{width:(tot?val(k)/tot*100:0)+'%',background:c}}/>)}</div><div className="barScale"><span>0%</span><span>100%</span></div>
        <div className="kv total"><span>Total</span><b>{tot}</b></div>
        {rows.map(([k,v0,c])=>{const v=val(k);return <div className="kv" key={k}><span><em className="dot" style={{background:c}}/>{k}</span><span className="kvNum"><b>{v}</b><small>{tot?(v/tot*100).toFixed(1).replace('.',',')+'%':'-'}</small></span></div>})}{dashFilterUI('level')}</section>})()}
      {(()=>{const f=dashFaktor('gender'),tot=dashTotal('gender'),pr=Math.round(perempuan*f),lk=Math.round(laki*f);const pct=tot?Math.round(pr/tot*100):0;return <section className={'card reveal statCard'+(dashFilter?.card==='gender'?' filterOpen':'')}><div className="cardHead"><h3>Keragaman Gender <span className="info"><Icon n="info" size={15}/></span></h3><button className="dots" aria-label="Lihat data karyawan" onClick={()=>go('employees')}><Icon n="dots" size={19}/></button></div><div className="donut" style={{background:`conic-gradient(#1593d1 0 ${pct}%,#0b4f9e ${pct}% 100%)`}}><b>{tot}</b></div><div className="kv"><span><em className="dot" style={{background:'#1593d1'}}/>Perempuan</span><span className="kvNum"><b>{pr}</b><small>{tot?(pr/tot*100).toFixed(1).replace('.',',')+'%':'-'}</small></span></div><div className="kv"><span><em className="dot" style={{background:'#0b4f9e'}}/>Laki-laki</span><span className="kvNum"><b>{lk}</b><small>{tot?(lk/tot*100).toFixed(1).replace('.',',')+'%':'-'}</small></span></div>{dashFilterUI('gender')}</section>})()}
    </div>
    <div className="homeLower">
      <section className="card reveal sideCard"><h3>Tautan Cepat</h3>
        {([['profile','user','Profil Karyawan'],['addEmployee','users','Tambah Karyawan'],['transfer','swap','Pindah Karyawan'],['settings','building','Pengaturan Perusahaan']] as [View,string,string][]).map(([v,ic,l])=><button className="quick" key={l} onClick={()=>go(v)}><span><Icon n={ic} size={18}/></span>{l}</button>)}
        <h3 className="appsTitle">Fitur</h3>
        {([['recap','eye','Wawasan'],['attendance','clock','Lembar Waktu'],['company','report','Templat Dokumen'],['recap','chart','Analitik']] as [View,string,string][]).map(([v,ic,l])=><button className="quick" key={l} onClick={()=>go(v)}><span><Icon n={ic} size={18}/></span>{l}</button>)}
      </section>
      <div className="homeCenter">
        {(()=>{const sp=SPONSOR[slide%SPONSOR.length];return <section key={slide} className={'promo sponsorPromo reveal promoIn '+sp.cls} onMouseEnter={()=>setPromoPause(true)} onMouseLeave={()=>{setPromoPause(false);setTilt({x:0,y:0})}} onMouseMove={e=>{if(window.matchMedia('(prefers-reduced-motion: reduce)').matches)return;const r=e.currentTarget.getBoundingClientRect();setTilt({x:((e.clientX-r.left)/r.width-.5)*14,y:-((e.clientY-r.top)/r.height-.5)*12})}}>
          <a className="sponsorLink" href={sp.url} target="_blank" rel="noreferrer" aria-label={sp.cta+' (tab baru)'}>
            <div className="sponsor3d" aria-hidden="true" style={{transform:`perspective(900px) rotateY(${tilt.x}deg) rotateX(${tilt.y}deg)`}}>
              {sp.cls==='spZeerp'&&<div className="sponsorCard3d modelErp"><div className="modelHead"><b>zeerp</b><span>LIVE EFF</span></div><div className="erpGauge"><b>86%</b><small>Produksi Per Jam</small></div><div className="erpRows"><i style={{width:'86%'}}/><i style={{width:'64%'}}/><i style={{width:'42%'}}/></div></div>}
              {sp.cls==='spCrm'&&<div className="sponsorCard3d modelCrm"><div className="modelHead"><b>ZeeCRM</b><span>Pipeline</span></div><div className="crmBoard">{[['Baru',3],['Proses',2],['Deal',2]].map(([t,n])=><div className="crmCol" key={t}><small>{t}</small>{Array.from({length:n as number}).map((_,i)=><i key={i}><b/><em/></i>)}</div>)}</div></div>}
              {sp.cls==='spCode'&&<div className="sponsorCard3d modelCode"><div className="modelHead"><b>Codekita</b><span>Katalog</span></div><div className="codeGrid">{[0,1,2,3].map(i=><i key={i}><b/><em/></i>)}</div><div className="codeCart"><span>Keranjang</span><b>QRIS demo</b></div></div>}
              {sp.cls==='spLp'&&<div className="sponsorCard3d modelLp"><div className="lpPhone"><div className="lpNotch"/><b>lp-codekita</b><i className="lpHero"/><i className="lpLine"/><i className="lpLine short"/><span className="lpWa">Chat WhatsApp</span></div></div>}
              {sp.cls==='spPorto'&&<div className="sponsorCard3d modelPorto"><div className="portoTop"><i/><i/><i/></div><div className="portoBig">REZI</div><div className="portoGrid">{[0,1,2].map(i=><i key={i}/>)}</div><small>Selected works</small></div>}
              <div className="sponsorChip chipA">{sp.tag}</div><div className="sponsorChip chipB">{sp.metrik}</div>
              <div className="sponsorShadow"/>
            </div>
            <div className="sponsorText"><small>Sponsor · {sp.tag}</small><h2>{sp.judul}</h2><span className="promoLink">{sp.cta}<Icon n="arrowR" size={16}/></span></div>
          </a>
          <div className="promoDots">{SPONSOR.map((x,i)=><button key={x.nama} aria-label={'Banner '+x.nama} className={slide===i?'on':''} onClick={()=>setSlide(i)}/>)}</div>
        </section>})()}
        <section className="card reveal announceCard">
          <div className="tabs">{['Pengumuman','Kontrak & Percobaan','Tugas'].map(t=><button key={t} className={announceTab===t?'on':''} onClick={()=>setAnnounceTab(t)}>{t}</button>)}</div>
          <div className="announceTools"><PilihCustom aria-label="Filter pengumuman" onChange={e=>say('Filter: '+e.target.value)}><option>Filter</option><option>Semua</option><option>HR</option><option>Operasional</option></PilihCustom><input placeholder="Cari" onKeyDown={e=>{if(e.key==='Enter')say('Pencarian pengumuman: '+(e.target as HTMLInputElement).value)}}/></div>
          <div key={announceTab} className="tabFade">{announceTab==='Pengumuman'?<>{!isKaryawan&&<button className="announceInput" onClick={()=>setModal({type:'announce'})}><span className="avatar sm">{initials(user.name)}</span>Apa yang ingin kamu umumkan?</button>}{announcements.length===0?<p className="emptyNote">Belum ada pengumuman untuk ditampilkan</p>:announcements.slice(0,5).map((a:any)=><article key={a.id} className="announceItem"><b>{a.title}</b><p>{a.body}</p><small className="muted">{a.by} · {a.date}</small>{!isKaryawan&&<button className="small danger" onClick={async()=>{if(!confirm('Hapus pengumuman ini?'))return;if(!await hapusRecordServer('announcements',String(a.id)))return;setAnnouncements(announcements.filter((x:any)=>x.id!==a.id))}}>Hapus</button>}</article>)}</>
          :announceTab==='Kontrak & Percobaan'?<p className="emptyNote">{hitungStatus('Percobaan')} karyawan masa percobaan · {hitungStatus('Kontrak')} karyawan kontrak .</p>
          :<p className="emptyNote">{pending} tugas persetujuan menunggu. <button className="link" onClick={()=>go('approval')}>Buka persetujuan</button></p>}</div>
        </section>
      </div>
      <div className="homeRight">
        <section className="card reveal sickCard"><h3>Sakit Dengan Surat Dokter <span className="info"><Icon n="info" size={15}/></span><br/>Saldo</h3><p className="bigNum">{reqs.filter(r=>r.status==='Disetujui'&&(r.policy||'').includes('Surat Dokter')).length} pengajuan</p><button className="link" onClick={()=>request('Sakit')}>Ajukan sakit dengan surat dokter<Icon n="arrowR" size={16}/></button>
          <h3 className="appsTitle">Sakit Rawat Inap Terpakai</h3><p className="bigNum">{reqs.filter(r=>r.status==='Disetujui'&&(r.policy||'').includes('Rawat Inap')).length} pengajuan</p><button className="link" onClick={()=>request('Sakit')}>Ajukan sakit rawat inap<Icon n="arrowR" size={16}/></button>
          <div className="cardFoot"><button className="link" onClick={()=>go('profile')}>Lihat semua</button></div></section>
        <section className="card reveal sickCard"><div className="cardHead"><h3>Yang Sedang Izin</h3><PilihCustom className="miniSelect" onChange={e=>say('Menampilkan izin: '+e.target.value)}><option>Hari ini</option><option>Besok</option><option>Minggu ini</option></PilihCustom></div>
          <p className="emptyNote">{reqs.filter(r=>r.status==='Disetujui').length?reqs.filter(r=>r.status==='Disetujui').length+' karyawan izin hari ini.':'Tidak ada karyawan izin hari ini'}</p></section>
      </div>
    </div>
  </>}

  {view==='attendance'&&(()=>{
    const daftarEmp=(isKaryawan?emps.filter(e=>e.id===user.employeeId):emps).filter(e=>!(e.resignDate&&e.resignDate<attDate)&&!(e.status==='Resign'&&!e.resignDate));
    const keMenit=(t?:string)=>{if(!t)return null;const[a,b]=t.split(':').map(Number);return a*60+b};
    const fmtDurasi=(m:number)=>m>0?Math.floor(m/60)+'j '+String(m%60).padStart(2,'0')+'m':'-';
    const kodeCuti=(pol?:string)=>!pol?'-':pol.includes('Surat Dokter')?'SD':pol.startsWith('Sakit')?'S':pol.includes('Melahirkan')?'CM':'CT';
    const baris=daftarEmp.map(e=>{
      const ed=attEdits[e.id+'|'+attDate]||null;
      const shiftNama=namaShiftEfektif(e,attDate);
      const sh=shiftEfektif(e,attDate);
      const off=shiftOff(sh);
      let masuk=atts.find(a=>a.empId===e.id&&a.date===attDate&&a.type==='Masuk');
      let pulang=atts.find(a=>a.empId===e.id&&a.date===attDate&&a.type==='Pulang');
      if(ed?.hapus){masuk=undefined;pulang=undefined}
      else if(ed){
        if(ed.clockIn!==undefined)masuk=ed.clockIn?{...(masuk||{id:-e.id,empId:e.id,date:attDate,type:'Masuk' as const,note:'Diedit manual'}),time:ed.clockIn,status:'Tepat waktu'}:undefined;
        if(ed.clockOut!==undefined)pulang=ed.clockOut?{...(pulang||{id:-1000-e.id,empId:e.id,date:attDate,type:'Pulang' as const,note:'Diedit manual'}),time:ed.clockOut,status:'Tepat waktu'}:undefined;
      }
      const telatHitung=!off&&!!(masuk&&telatDariAwalShift(sh,masuk.time)>toleransiTelatMenit(settings));
      if(masuk)masuk={...masuk,status:telatHitung?'Telat':'Tepat waktu'};
      const otMenit=lemburDariClockOut(sh,pulang?.time); // otomatis dari clock out user
      const reqAwal=reqs.find(r=>r.empId===e.id&&r.date===attDate&&r.detail?.earlyClockOut);
      const awalMenit=pulang?.detail?.earlyMinutes||reqAwal?.detail?.earlyMinutes||pulangLebihAwalMenit(sh,pulang?.time);
      const kode=off?'OFF':ed?.hapus?'-':ed?.timeOff?kodeCuti(ed.timeOff):masuk?(telatHitung?'LI':'H')+(pulang?'':'/NCO'):(attDate<today()?'A':attDate===today()?'NCI':'-');
      return {e,masuk:off?undefined:masuk,pulang:off?undefined:pulang,masukMentah:masuk,pulangMentah:pulang,sh,kode,ed,shiftNama,otMenit:off?0:otMenit,off,reqAwal,awalMenit:off?0:awalMenit};
    }).filter(({e,shiftNama})=>(e.name+' '+e.nik+' '+e.dept+' '+e.shift+' '+shiftNama).toLowerCase().includes(attQ.toLowerCase()));
    const hadir=baris.filter(b=>b.masuk).length;
    const telat=baris.filter(b=>b.masuk?.status==='Telat'&&!b.ed?.timeOff).length;
    const belum=baris.filter(b=>!b.off&&!b.masuk).length;
    const offCount=baris.filter(b=>b.off).length;
    const barisTampil=attStatFilter==='hadir'?baris.filter(b=>b.masuk)
      :attStatFilter==='telat'?baris.filter(b=>b.masuk?.status==='Telat'&&!b.ed?.timeOff)
      :attStatFilter==='belum'?baris.filter(b=>!b.off&&!b.masuk):attStatFilter==='off'?baris.filter(b=>b.off):baris;
    const labelFilterAtt:any={hadir:'Hadir',telat:'Telat',belum:'Belum absen / belum clock in',off:'OFF (libur/ganti hari)'};
    const menuAtt=[['aktivitas','Data Aktivitas','clock'],['laporan','Laporan','report'],['potongan','Potongan','wallet'],['pengaturan','Pengaturan','gear']];
    return <>
    <div className="headRow"><div><h1 className="pageTitle">Absensi</h1><p className="muted">Data aktivitas absensi karyawan yang tercatat.</p></div>
      <span className="modeTag local">{modeLabel}</span></div>
    <div className="attLayout">
      <aside className="card attSide" aria-label="Submenu Absensi">
        {menuAtt.map(([k,label,ic])=><button key={k} className={attTab===k?'on':''} aria-current={attTab===k?'page':undefined} onClick={()=>{if(attTab!==k)gantiSubmenu(label,()=>setAttTab(k))}}><Icon n={ic} size={18}/>{label}</button>)}
        <p className="attSideNote">Radius GPS hanya dapat diubah Super Admin di menu Pengaturan/Perusahaan. Di menu Absensi peta hanya untuk dilihat (read-only) semua role.</p>
      </aside>
      <div className="attMain">
      {attTab==='aktivitas'&&<>
        <section className="card reveal attCard">
          <div className="attFilter">
            <label>Tanggal<TanggalCustom value={attDate} max={today()} onChange={e=>setAttDate(e.target.value||today())}/></label>
            <label className="attSearch">Cari karyawan<span className="searchBox"><Icon n="search" size={17}/><input value={attQ} onChange={e=>setAttQ(e.target.value)} placeholder="Nama / ID / departemen / shift"/></span></label>
            {!isKaryawan&&<label className={'fileBtn'+(attLock?' isDisabled':'')} aria-disabled={attLock}><Icon n="form" size={17}/>Impor<input type="file" accept=".xlsx,.csv" hidden disabled={attLock} onChange={async e=>{const f=e.target.files?.[0];if(f){try{const h=await bacaFileAbsensi(f,{periodFallback:attDate.slice(0,7),cutoff:today(),holidays:LIBUR_ABSENSI});setImporAbsensi(h);setPayrollTab('laporan');setPayrollReport('absensi');go('payroll',true);say('Pratinjau impor absensi siap di Laporan Absensi: '+h.rows.length+' karyawan. Terapkan snapshot dari sana.')}catch(err){gagal(err)}}e.target.value=''}}/></label>}
            {!isKaryawan&&<button className={attLock?'primary':''} onClick={()=>{setAttLock(!attLock);say(attLock?'Data absensi dibuka kuncinya.':'Data absensi dikunci — impor dan aksi dinonaktifkan.')}}><Icon n={attLock?'check':'warn'} size={17}/>{attLock?'Buka kunci':'Kunci data'}</button>}
          </div>
          {attLock&&<div className="banner warn"><Icon n="warn" size={17}/><span>Data tanggal ini terkunci. Impor dan aksi tabel dinonaktifkan sampai dibuka kuncinya.</span></div>}
          <div className="grid4 attStats attStatsOff" role="group" aria-label="Filter statistik absensi">
            <button type="button" className={'stat statBtn'+(attStatFilter==='hadir'?' on':'')} aria-pressed={attStatFilter==='hadir'} onClick={()=>setAttStatFilter(attStatFilter==='hadir'?'':'hadir')}><b>{hadir}</b><span>Hadir · klik untuk daftar</span></button>
            <button type="button" className={'stat statBtn'+(attStatFilter==='telat'?' on':'')} aria-pressed={attStatFilter==='telat'} onClick={()=>setAttStatFilter(attStatFilter==='telat'?'':'telat')}><b>{telat}</b><span>Telat (LI) · klik untuk daftar</span></button>
            <button type="button" className={'stat statBtn'+(attStatFilter==='belum'?' on':'')} aria-pressed={attStatFilter==='belum'} onClick={()=>setAttStatFilter(attStatFilter==='belum'?'':'belum')}><b>{belum}</b><span>Belum clock in (NCI/A) · klik untuk daftar</span></button>
            <button type="button" className={'stat statBtn offStat'+(attStatFilter==='off'?' on':'')} aria-pressed={attStatFilter==='off'} onClick={()=>setAttStatFilter(attStatFilter==='off'?'':'off')}><b>{offCount}</b><span>OFF · libur/ganti hari · klik daftar</span></button>
            <button type="button" className="stat statBtn" onClick={()=>go('approval')}><b>{pending}</b><span>Menunggu persetujuan · klik untuk buka</span></button>
          </div>
          {attStatFilter&&<div className="banner info"><Icon n="info" size={17}/><span>Menampilkan <b>{barisTampil.length} karyawan {labelFilterAtt[attStatFilter]}</b> pada {attDate}{attStatFilter==='belum'?' — semua user yang belum absen tampil di tabel bawah':''}.</span><button className="link" onClick={()=>setAttStatFilter('')}>Tampilkan semua</button></div>}
          <div className="tableWrap"><table className="attTable"><thead><tr>
            {!isKaryawan&&<th><input type="checkbox" aria-label="Pilih semua karyawan tampil" checked={baris.length>0&&attSel.length===baris.length} onChange={e=>setAttSel(e.target.checked?baris.map(b=>b.e.id):[])}/></th>}
            <th>Karyawan</th><th>Shift</th><th>Jadwal</th><th>Clock In</th><th>Clock Out</th><th>Kode</th><th>Kode Cuti</th><th>Total Lembur</th><th>Status</th><th>Aksi</th></tr></thead>
            <tbody>{barisTampil.map(({e,masuk,pulang,sh,kode,ed,shiftNama,otMenit,off,reqAwal,awalMenit})=><tr key={e.id} className={attAksi===e.id?'attRowOpen':''}>
              {!isKaryawan&&<td><input type="checkbox" aria-label={'Pilih '+e.name} checked={attSel.includes(e.id)} onChange={ev=>setAttSel(ev.target.checked?[...attSel,e.id]:attSel.filter(x=>x!==e.id))}/></td>}
              <td><span className="attEmp"><span className="avatar sm">{initials(e.name)}</span><span><b>{e.name}</b><small>{e.nik} · {e.dept}</small></span></span></td>
              <td>{off?<span className="offBadge">OFF</span>:shiftNama}{ed&&!ed.hapus&&<small className="cellSub">diedit manual</small>}{!ed&&rosterShifts[e.id+'|'+attDate]&&<small className="cellSub">roster tanggal ini</small>}</td><td>{jamShift(sh)}</td>
              <td>{masuk?masuk.time:'-'}{masuk?.dist!=null&&<small className="cellSub">{masuk.dist} m dari kantor</small>}</td>
              <td>{pulang?pulang.time:'-'}{awalMenit>0&&<small className="cellSub">Pulang awal {awalMenit} menit{reqAwal?' · '+reqAwal.status:''}</small>}</td>
              <td><span className={'attCode'+(off?' offCode':'')}>{kode}</span></td>
              <td>{ed?.timeOff?kodeCuti(ed.timeOff):'-'}</td>
              <td>{fmtDurasi(otMenit)}</td>
              <td><span className={'tag '+(off?'offTag':ed?.hapus?'badTag':ed?.timeOff?'warnTag':masuk?(masuk.status==='Telat'?'warnTag':'ok'):'bad')}>{off?'OFF · Libur':ed?.hapus?'Dihapus':ed?.timeOff?ed.timeOff:masuk?masuk.status:(attDate>today()?'Belum terjadwal':'Belum absen')}</span></td>
              <td className="aksiCell">{isKaryawan
                ?<button className="small" onClick={()=>setModal({type:'attDetail',emp:e,masuk,pulang,sh,kode,tanggal:attDate,ed})}>Lihat detail</button>
                :<><button className="aksiBtn" aria-haspopup="menu" aria-expanded={attAksi===e.id} onClick={()=>setAttAksi(attAksi===e.id?0:e.id)}>Aksi <Icon n="chevD" size={14}/></button>
                {attAksi===e.id&&<div className="aksiMenu" role="menu">
                  <button disabled={attLock} onClick={()=>{setAttAksi(0);setModal({type:'attEdit',emp:e,tanggal:attDate,masuk,pulang,sh,shiftNama,ed})}}>Edit absensi</button>
                  <button onClick={()=>{setAttAksi(0);setModal({type:'attHistory',emp:e,tanggal:attDate,shiftNama,sh,masuk,pulang,reqAwal,awalMenit})}}>Lihat riwayat</button>
                  <button disabled={attLock||ed?.hapus} onClick={async()=>{setAttAksi(0);if(confirm('Hapus data absensi '+e.name+' tanggal '+attDate+'? Tindakan ini tercatat di riwayat.')){const baru={...(ed||{}),hapus:true};if(server){try{await api('/api/attendance/edit',token,{method:'PUT',body:JSON.stringify({employee_id:e.id,date:attDate,edit:baru})})}catch(err){return gagal(err)}}setAttEdits({...attEdits,[e.id+'|'+attDate]:baru});catatAttLog(e.id,attDate,'Hapus','Data absensi dihapus manual.');say('Absensi '+e.name+' dihapus dan tercatat di riwayat.')}}}>Hapus</button>
                </div>}</>}</td>
            </tr>)}
            {barisTampil.length===0&&<tr><td colSpan={11}><p className="emptyNote">{attStatFilter?'Tidak ada karyawan pada filter '+labelFilterAtt[attStatFilter]+' tanggal ini.':'Tidak ada karyawan cocok dengan pencarian.'}</p></td></tr>}
            </tbody></table></div>
          <p className="muted attFoot">{barisTampil.length} dari {baris.length} karyawan tampil{attSel.length?` · ${attSel.length} dipilih`:''} · Kode H hadir, LI telat, NCI belum clock in, NCO belum clock out, A tidak hadir, OFF libur/ganti hari (tidak dihitung telat/alpha/lembur).{!isKaryawan&&' Super Admin & Admin dapat Edit / Lihat riwayat / Hapus lewat tombol Aksi; setiap perubahan tercatat di riwayat.'}</p>
        </section>
        <div className="grid2">
          <section className="card reveal"><h3>Absen Masuk / Pulang — {user.name}</h3>
            <div className="camBox" data-validasi="selfie" tabIndex={-1}>{camOn?<video ref={videoRef} autoPlay playsInline muted/>:selfie?<img src={selfie} alt="Selfie"/>:<div className="camEmpty"><Icon n="camera" size={52}/><span>Swafoto belum diambil (opsional)</span></div>}</div>
            <div className="row wrap">
              {!camOn?<button className="primary" onClick={startCam}>Buka kamera</button>:<><button className="primary" onClick={capture}>Ambil selfie</button><button onClick={stopCam}>Tutup kamera</button></>}
              <label className="fileBtn">Unggah foto<input type="file" accept="image/*" capture="user" hidden onChange={e=>e.target.files?.[0]&&uploadSelfie(e.target.files[0])}/></label>
              <button data-validasi="gps" onClick={()=>getGps()}><Icon n="pin" size={17}/>Ambil GPS</button>
            </div>
            <p className="muted">{gpsTerkini?`Lokasi ${gpsTerkini.lat.toFixed(5)}, ${gpsTerkini.lng.toFixed(5)} · akurasi ±${gpsTerkini.acc.toLocaleString('id-ID')} m · jarak kantor ${gpsTerkini.dist.toLocaleString('id-ID')} m (radius ${settings.radius} m)`:'Lokasi belum diambil.'} Di luar radius tetap tercatat lalu masuk persetujuan, bukan penolakan otomatis.</p>
            {gpsSangatTidakPresisi&&<div className="banner warn" role="alert"><Icon n="warn" size={17}/><span>{peringatanGpsTidakPresisi}</span></div>}
            {peringatanTitikLokal&&<div className="banner info"><Icon n="info" size={17}/><span>{peringatanTitikLokal}</span></div>}
            {bisaJalanPintasKalibrasi&&<div className="banner warn"><Icon n="target" size={17}/><span>GPS sudah akurat tetapi titik kantor masih jauh. Bila kamu sedang di titik kantor sebenarnya, kalibrasi ulang.</span><button type="button" onClick={bukaKalibrasiGps}>Kalibrasi titik kantor</button></div>}
            {ownOff&&<div className="banner offBanner"><b>Hari ini OFF — Libur / ganti hari.</b><span>Clock in tidak diperlukan dan tidak dihitung alpha.</span></div>}<div className="row"><button className="primary big" disabled={ownOff} onClick={()=>openClock('Masuk')}>{ownOff?'OFF · Libur':'Absen Masuk'}</button><button className="big" disabled={ownOff&&!clockInSaya} onClick={()=>openClock('Pulang')}>Absen Pulang</button></div>
          </section>
          <section className="card reveal attendanceSummary"><h3>Peta radius GPS kantor</h3>
            <PetaRadius lat={settings.lat} lng={settings.lng} radius={settings.radius} gps={gpsTerkini} height={300}/>
            <p className="muted">Peta read-only untuk semua role di menu Absensi. Mengubah titik/radius hanya Super Admin lewat Pengaturan atau Perusahaan.</p>
            <button className="primary attendanceRecapBtn" onClick={()=>go('recap')}>Lihat rekap</button>
          </section>
        </div>
      </>}
      {attTab==='laporan'&&<section className="card reveal attCard"><h3>Laporan Absensi</h3>
        <p className="muted">Rekap harian dan laporan format payroll (60 kolom) dari absensi tercatat. Tanggal masa depan dikosongkan, bukan dihitung tidak hadir.</p>
        <div className="grid4 attStats">
          <button type="button" className="stat statBtn" onClick={()=>{setAttStatFilter('hadir');setAttTab('aktivitas')}}><b>{hadir}</b><span>Hadir {attDate} · klik daftar</span></button>
          <button type="button" className="stat statBtn" onClick={()=>{setAttStatFilter('telat');setAttTab('aktivitas')}}><b>{telat}</b><span>Telat · klik daftar</span></button>
          <button type="button" className="stat statBtn" onClick={()=>{setAttStatFilter('belum');setAttTab('aktivitas')}}><b>{belum}</b><span>Belum clock in · klik daftar</span></button>
          <button type="button" className="stat statBtn" onClick={()=>{setAttStatFilter('');setAttTab('aktivitas')}}><b>{baris.length}</b><span>Total tampil · {offCount} OFF · klik semua</span></button></div>
        <div className="row wrap"><button className="primary" onClick={()=>go('recap')}>Buka Laporan Waktu</button>
        <button onClick={()=>{setPayrollTab('laporan');setPayrollReport('absensi');go('payroll',true)}}>Laporan Absensi Penggajian</button></div>
      </section>}
      {attTab==='potongan'&&<section className="card reveal attCard"><h3>Potongan Keterlambatan</h3>
        <p className="muted">Toleransi keterlambatan <b>{toleransiTelatMenit(settings)} menit</b> (Pengaturan → Umum & GPS): masuk dalam toleransi = Tepat waktu tanpa potongan; lewat toleransi = Telat dan <b>menit potongan dihitung dari awal jam masuk shift</b>. Tarif simulasi Rp{(Number(settings.potonganTelatPerMenit)||0).toLocaleString('id-ID')}/menit{isAdmin?' — nominal tidak ditampilkan untuk Admin':''}. Lembur dihitung terpisah sesuai jam clock out user.</p>
        {isSuper&&<form className="row wrap" onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);
          const baru={...settings,potonganTelatPerMenit:Math.max(0,Number(f.get('tarifTelat'))||0),tarifLemburPerJam:Math.max(0,Number(f.get('tarifLembur'))||0)};
          if(server){api('/api/settings',token,{method:'PUT',body:JSON.stringify(baru)}).then(()=>muatServer(token)).catch(gagal)}else setSettings(baru);
          say('Tarif potongan telat & lembur tersimpan.')}}>
          <label>Potongan telat (Rp/menit)<input name="tarifTelat" type="number" min="0" defaultValue={settings.potonganTelatPerMenit??1000}/></label>
          <label>Tarif lembur (Rp/jam)<input name="tarifLembur" type="number" min="0" defaultValue={settings.tarifLemburPerJam??25000}/></label>
          <button className="primary">Simpan tarif</button></form>}
        <div className="tableWrap"><table className="attTable"><thead><tr><th>Karyawan</th><th>Shift</th><th>Jadwal masuk</th><th>Clock In</th><th>Telat dari awal shift</th><th>Potongan</th><th>Lembur hari ini</th></tr></thead>
        <tbody>{baris.filter(b=>b.masuk?.status==='Telat').map(({e,masuk,sh,otMenit})=>{
          const menit=telatDariAwalShift(sh,masuk?.time);
          const potongan=menit*(Number(settings.potonganTelatPerMenit)||0);
          return <tr key={e.id}><td><span className="attEmp"><span className="avatar sm">{initials(e.name)}</span><span><b>{e.name}</b><small>{e.nik} · {e.dept}</small></span></span></td><td>{sh?.name||e.shift}</td><td>{sh?.start} <small className="cellSub">toleransi {toleransiTelatMenit(settings)} mnt</small></td><td>{masuk?.time}</td><td><b>{menit} menit</b></td><td>{isAdmin?<span className="tag">Terkunci Admin</span>:<b>Rp{potongan.toLocaleString('id-ID')}</b>}</td><td>{fmtDurasi(otMenit)}</td></tr>})}
        {telat===0&&<tr><td colSpan={7}><p className="emptyNote">Tidak ada keterlambatan pada tanggal ini.</p></td></tr>}
        </tbody></table></div>
        {!isAdmin&&telat>0&&<p className="muted">Total potongan telat {attDate}: <b>Rp{baris.filter(b=>b.masuk?.status==='Telat').reduce((t,b)=>t+telatDariAwalShift(b.sh,b.masuk?.time)*(Number(settings.potonganTelatPerMenit)||0),0).toLocaleString('id-ID')}</b> (simulasi, masuk Rincian Gaji).</p>}
      </section>}
      {attTab==='pengaturan'&&<section className="card reveal attCard"><h3>Pengaturan Absensi</h3>
        <div className="kv"><span>Titik kantor</span><b>{settings.lat.toFixed(5)}, {settings.lng.toFixed(5)}</b></div>
        <div className="kv"><span>Radius GPS</span><b>{settings.radius} meter</b></div>
        <div className="kv"><span>Mode radius</span><b>{settings.radiusStrict===false?'Biasa':'Ketat (jarak + akurasi ≤ radius)'}</b></div>
        <div className="kv"><span>Batas akurasi GPS</span><b>±{settings.gpsAccuracyMax??50} meter</b></div>
        <div className="kv"><span>Toleransi keterlambatan</span><b>{toleransiTelatMenit(settings)} menit</b></div>
        <div className="kv"><span>Swafoto opsional</span><b>{settings.selfie?'Ya':'Tidak'}</b></div>
        <div className="kv"><span>Wajib GPS</span><b>{settings.gps?'Ya':'Tidak'}</b></div>
        <p className="muted">Hanya <b>Super Admin</b> yang dapat mengubah titik dan radius, melalui menu Pengaturan atau Perusahaan. Admin dan Karyawan hanya melihat (read-only), termasuk di menu Absensi ini.</p>
        <PetaRadius lat={settings.lat} lng={settings.lng} radius={settings.radius} gps={gpsTerkini} height={300}/>
        {isSuper?<div className="row wrap attActions"><button className="primary" onClick={()=>go('settings')}>Ubah di Pengaturan</button><button onClick={()=>go('company')}>Ubah di Perusahaan</button></div>
        :<div className="banner warn"><Icon n="warn" size={17}/><span>Terkunci untuk role kamu — perubahan radius khusus Super Admin.</span></div>}
      </section>}
      </div>
    </div>
  </>})()}



  {view==='inbox'&&(()=>{const cats=['Kotak Masuk','Reimbursement','Lembur','Cuti','Presensi','Perubahan Shift','Perubahan Data','Goals','Timesheet','Penambahan Karyawan','Pemindahan Karyawan','Pembuat Laporan','Delegasi','Ganti Shift','Absensi','Ganti Data','Penggantian Biaya','Tambah Karyawan','Pindah Karyawan','MPP','Tujuan','Ulasan','Formulir','Lembar Waktu','Tugas',...(isAdmin?[]:['Penggajian']),'Pengingat','Terkirim'];
    const msgs=[
      ...exportJobs.map((j:any)=>({id:j.id,cat:j.cat||'Pembuat Laporan',from:'LOCKIN',title:j.title||'Ekspor Karyawan Selesai',when:j.waktu,isNew:true,job:j})),
      ...reqs.map(r=>({id:100+r.id,cat:r.kind==='Reimbursement'?'Reimbursement':r.kind==='Lembur'?'Lembur':['Cuti','Sakit'].includes(r.kind)?'Cuti':r.kind==='Ganti Shift'?'Perubahan Shift':r.kind==='Perubahan Data'?'Perubahan Data':'Presensi',from:empName(r.empId),title:'Pengajuan '+r.kind+' — '+r.status,when:r.date,isNew:r.status==='Menunggu'}))];
    const visible=msgs.filter(m=>!(isAdmin&&m.cat==='Penggajian')).filter(m=>!inboxGone.includes(m.id)&&(inboxCat==='Kotak Masuk'||m.cat===inboxCat)&&(m.from+m.title).toLowerCase().includes(inboxQ.toLowerCase()));
    const perPage=8;const pages=Math.max(1,Math.ceil(visible.length/perPage));const page=Math.min(inboxPage,pages);
    const rows=visible.slice((page-1)*perPage,page*perPage);
    const unread=msgs.filter(m=>m.isNew&&!inboxRead.includes(m.id)&&!inboxGone.includes(m.id)).length;
    const toggle=(id:number)=>setInboxSel(inboxSel.includes(id)?inboxSel.filter(x=>x!==id):[...inboxSel,id]);
    const kategoriApproval:[string,string,string][]=[
      ['Reimbursement','wallet','#0e9384'],['Cuti','calendar','#2e6ff2'],['Presensi','pin','#f79009'],['Lembur','clock','#f04438'],
      ['Perubahan shift','swap','#06aed4'],['Perubahan data','user','#9e77ed'],['Formulir','form','#7a5af8'],['Goals','target','#d92d20'],
      ['Timesheet','report','#175cd3'],['Tugas','task','#12b76a'],['Penambahan karyawan','user','#f79009'],['Pemindahan karyawan','folder','#f79009']];
    const catDariReq=(r:Req)=>r.kind==='Reimbursement'?'Reimbursement':['Cuti','Sakit'].includes(r.kind)?'Cuti':r.kind==='Koreksi Absensi'?'Presensi':r.kind==='Lembur'?'Lembur':r.kind==='Ganti Shift'?'Perubahan shift':r.kind==='Perubahan Data'?'Perubahan data':'Presensi';
    const approvalRows=(cat:string)=>reqs.filter(r=>catDariReq(r)===cat).map(r=>({...r,cat,dummy:false}));
    const jumlahApproval=(cat:string)=>approvalRows(cat).filter((r:any)=>r.status==='Menunggu').length;
    const notifRows=[
      ...exportJobs.map((j:any)=>({id:'job'+j.id,name:'LOCKIN',title:j.title||'Ekspor selesai',sub:'File siap diunduh · '+(j.waktu||'Hari ini'),job:j})),
      ...reqs.slice(0,14).map(r=>({id:'req'+r.id,name:empName(r.empId),title:'Pengajuan '+r.kind+' pada '+labelTanggal(r.date),sub:r.status==='Menunggu'?'Menunggu persetujuan':r.status==='Disetujui'?'Pengajuan disetujui':r.status==='Ditolak'?'Pengajuan ditolak':'Pengajuan dibatalkan',req:r}))];
    const mobileInbox=<section className="mobileInbox" aria-label="Inbox mobile">
      <h1>Inbox</h1>
      <div className="mobileInboxTabs" role="tablist">
        <button role="tab" aria-selected={inboxTab==='notif'} className={inboxTab==='notif'?'on':''} onClick={()=>{if(inboxTab!=='notif')gantiSubmenu('Notifikasi',()=>{setInboxTab('notif');setInboxApprovalCat('')})}}>Notifikasi</button>
        <button role="tab" aria-selected={inboxTab==='approval'} className={inboxTab==='approval'?'on':''} onClick={()=>{if(inboxTab!=='approval')gantiSubmenu('Perlu Persetujuan',()=>setInboxTab('approval'))}}>Perlu Persetujuan</button>
      </div>
      {inboxTab==='notif'&&<div className="mobileNotifList">
        {inboxBanner&&<article className="inboxDataBanner"><span><Icon n="info" size={22}/></span><div><h2>Ketersediaan data</h2><p>Anda hanya dapat mengakses data dari 2 tahun terakhir. Untuk mengakses data yang lebih lama, silakan hubungi kami melalui email.</p><div><button onClick={()=>say('Hubungi Super Admin/Admin perusahaan.')}>Hubungi kami</button><button onClick={()=>setInboxBanner(false)}>Oke, mengerti</button></div></div></article>}
        {notifRows.map((m:any)=><button className="mobileNotifRow" key={m.id} onClick={()=>{if(m.job)unduhEkspor(m.job);else if(m.req)setModal({type:'reqDetail',req:m.req});else say(m.title+' — '+m.sub+'.')}}>
          <span className="mobileNotifAvatar">{initials(m.name)}</span><span><b>{m.name}</b><small>{m.title}</small><small>{m.sub}</small></span><Icon n="chevR" size={21}/>
        </button>)}
        {notifRows.length===0&&<p className="emptyNote">Belum ada notifikasi.</p>}
      </div>}
      {inboxTab==='approval'&&!inboxApprovalCat&&<div className="mobileApprovalCats">
        {kategoriApproval.map(([cat,ic,warna])=><button key={cat} onClick={()=>setInboxApprovalCat(cat)}><span style={{background:warna}}><Icon n={ic} size={23}/></span><b>{cat}</b>{jumlahApproval(cat)>0&&<em>{jumlahApproval(cat)}</em>}<Icon n="chevR" size={22}/></button>)}
      </div>}
      {inboxTab==='approval'&&inboxApprovalCat&&<div className="mobileApprovalList">
        <button className="mobileApprovalBack" onClick={()=>setInboxApprovalCat('')}><Icon n="chevL" size={22}/> {inboxApprovalCat}</button>
        {approvalRows(inboxApprovalCat).length===0&&<p className="emptyNote">Belum ada pengajuan {inboxApprovalCat.toLowerCase()}.</p>}
        {approvalRows(inboxApprovalCat).map((r:any)=><article className="mobileApprovalRow" key={r.id}>
          <button onClick={()=>setModal({type:'reqDetail',req:r})}>
            <span className="mobileNotifAvatar">{initials(empName(r.empId))}</span>
            <span><b>{empName(r.empId)}</b><small>{r.detail?.earlyClockOut?'Pulang lebih awal':r.kind} · {labelTanggal(r.date)}</small><small>{r.reason}</small>{r.detail?.earlyClockOut&&<small>{labelPulangAwal(r.detail)}</small>}</span>
            <em className={r.status==='Disetujui'?'ok':r.status==='Ditolak'?'bad':''}>{r.status}</em>
          </button>
          {r.status==='Menunggu'&&bisaMemutuskan(r)&&<div><button className="primary" onClick={()=>putuskan(r,'Disetujui')}>Setujui</button><button onClick={()=>putuskan(r,'Ditolak')}>Tolak</button></div>}
        </article>)}
      </div>}
    </section>;
    return <>{mobileInbox}<div className="inboxWrap desktopInbox reveal">
      <div className="inboxHead"><h1>Pesan</h1><div className="row wrap">
        <button onClick={()=>go('approval')}><Icon n="check" size={17}/> DAFTAR PERSETUJUAN{pending>0&&<em className="badge">{pending}</em>}</button>
        <button onClick={()=>setModal({type:'announce'})}><Icon n="mail" size={17}/> PESAN BARU</button></div></div>
      <section className="inboxCard">
        <div className="inboxToolbar">
          <div className="inboxTitle">KOTAK MASUK {unread>0&&<em>{unread}</em>}</div>
          <label className="check inboxCheck"><input type="checkbox" checked={rows.length>0&&rows.every(m=>inboxSel.includes(m.id))} onChange={e=>setInboxSel(e.target.checked?rows.map(m=>m.id):[])}/> Pilih Semua</label>
          <button className="toolBtn" disabled={!inboxSel.length} onClick={()=>{setInboxGone([...inboxGone,...inboxSel]);setInboxSel([]);say('Pesan terpilih dihapus.')}}><Icon n="trash" size={16}/> Hapus</button>
          <button className="toolBtn" disabled={!inboxSel.length} onClick={()=>{setInboxRead([...new Set([...inboxRead,...inboxSel])]);setInboxSel([]);say('Pesan terpilih ditandai sudah dibaca.')}}><Icon n="eye" size={16}/> Dibaca</button>
          <div className="inboxSearch"><input placeholder="CARI" value={inboxQ} onChange={e=>{setInboxQ(e.target.value);setInboxPage(1)}}/><Icon n="search" size={17}/></div>
        </div>
        <div className="inboxBody">
          <nav className="inboxCats">{cats.map(c=><button key={c} className={inboxCat===c?'on':''} onClick={()=>{if(inboxCat!==c)gantiSubmenu(c,()=>{setInboxCat(c);setInboxPage(1);setInboxSel([])})}}>{c.toUpperCase()}{c==='Kotak Masuk'&&unread>0&&<em>{unread}</em>}</button>)}</nav>
          <div className="inboxList">
            {rows.length===0&&<p className="emptyNote">Tidak ada pesan di kategori ini.</p>}
            {rows.map((m,i)=><div className={'msgRow'+(m.isNew&&!inboxRead.includes(m.id)?' unread':'')} key={m.id} style={{animationDelay:(i*0.06)+'s'}}>
              <input type="checkbox" aria-label={'Pilih pesan '+m.title} checked={inboxSel.includes(m.id)} onChange={()=>toggle(m.id)}/>
              <button className="msgMain" onClick={()=>{setInboxRead([...new Set([...inboxRead,m.id])]);if((m as any).job)unduhEkspor((m as any).job);else say(m.title+' — dibuka.')}}>
                <span className="msgFrom">{m.from}{m.isNew&&!inboxRead.includes(m.id)&&<em className="newTag">baru</em>}</span>
                <span className="msgTitle">{m.title}</span>
                {(m as any).job&&<span className="msgDetail">{(m as any).job.namaFile} · {(m as any).job.jumlah} karyawan · filter {(m as any).job.filter} · {Math.max(1,Math.round((m as any).job.ukuran/1024))} KB — klik untuk unduh .xlsx</span>}</button>
              {(m as any).job&&<button className="small primary" onClick={()=>{setInboxRead([...new Set([...inboxRead,m.id])]);unduhEkspor((m as any).job)}}><Icon n="external" size={15}/> Unduh</button>}
              <span className="msgWhen">{m.when}</span></div>)}
            <div className="inboxPager"><button disabled={page<=1} onClick={()=>setInboxPage(page-1)}>«</button>
              {Array.from({length:pages},(_,i)=>i+1).map(n=><button key={n} className={n===page?'on':''} onClick={()=>setInboxPage(n)}>{n}</button>)}
              <button disabled={page>=pages} onClick={()=>setInboxPage(page+1)}>»</button></div>
            <p className="inboxNote"><Icon n="help" size={15}/> Kamu hanya bisa mengakses data 2 tahun terakhir. Untuk data lebih lama, hubungi Admin perusahaan.</p>
          </div>
        </div>
      </section>
    </div></>})()}


  {view==='addEmployee'&&(isKaryawan
    ?<section className="card reveal lockCard"><h1 className="pageTitle">Khusus Super Admin & Admin</h1><p className="muted">Menambah karyawan dilakukan Super Admin/Admin. Sebagai User (Employee), gunakan ESS.</p><button className="primary" onClick={()=>go('home')}>Ke Beranda ESS</button></section>
    :<WizardTambah shifts={shifts} emps={emps} isSuper={isSuper} initialRole={peranWizard} say={say} go={go} onCancel={()=>go('employees')}
      onSave={async(emp:Emp,undang:boolean,email:string,role:string)=>{
        const tersimpan=await simpanKaryawan(emp,undefined,true);
        if(tersimpan){
          if(undang){
            try{const j=await undangAkun(tersimpan,email,role);setSettingsTab('akun');go('settings',true);say(`Karyawan ${emp.name} tersimpan. ${j.message}`)}
            catch(err){setSettingsTab('akun');go('settings',true);gagal(err)}
          }else{go('employees');say(`Karyawan ${emp.name} tersimpan tanpa undangan.`)}
        }
        return tersimpan;}}/>)}
  {view==='transfer'&&(isKaryawan
    ?<section className="card reveal lockCard"><h1 className="pageTitle">Khusus Super Admin & Admin</h1><p className="muted">Pindah karyawan diatur Super Admin/Admin.</p><button className="primary" onClick={()=>go('home')}>Ke Beranda ESS</button></section>
    :<PindahKaryawan emps={emps} shifts={shifts} transfers={transfers} say={say} go={go} exportCsv={exportCsv} exportExcel={exportExcel}
      onCreate={async(t:any)=>{
        const emp=emps.find(e=>e.id===t.empId); if(!emp)return false;
        const ok=await simpanKaryawan({...emp,dept:t.keDept,level:t.keLevel,shift:t.keShift},emp.id,true);
        if(ok&&await simpanRecordServer('transfers',String(t.id),t.empId,t)){setTransfers([t,...transfers]);say(`Pindah karyawan ${emp.name} tercatat: ${t.dariDept} → ${t.keDept}, efektif ${t.tanggal}.`)}
        return ok;}}
      onImport={async(rows:any[])=>{for(const t of rows)await simpanRecordServer('transfers',String(t.id||Date.now()+Math.random()),t.empId,t);setTransfers([...rows,...transfers]);say(rows.length+' riwayat pindah terimpor.')}}/>)}

  {(['resignation','prorate','ptkp'] as View[]).includes(view)&&isKaryawan&&<section className="card reveal lockCard"><h1 className="pageTitle">Khusus Super Admin & Admin</h1><p className="muted">Menu direktori karyawan diatur Super Admin/Admin.</p><button className="primary" onClick={()=>go('home')}>Ke Beranda ESS</button></section>}
  {view==='resignation'&&!isKaryawan&&<PengunduranMassal emps={emps} go={go} say={say} onProcess={prosesResignMassal}/>}
  {view==='prorate'&&!isKaryawan&&(isSuper?<ProrataKaryawan emps={emps} go={go} say={say} exportCsv={exportCsv} exportExcel={exportExcel} rowsAwal={prorateRows} simpanServer={server?async(rows:any[])=>{for(const r of rows)await simpanRecordServer('prorate_rows',String(r.id),r.empId||null,r);setProrateRows(rows)}:async(rows:any[])=>setProrateRows(rows)} hapusServer={server?(id:any)=>hapusRecordServer('prorate_rows',String(id)):undefined}/>:<section className="card reveal lockCard"><h1 className="pageTitle">Impor/ekspor prorata</h1><p className="muted">Prorata memuat nominal gaji, jadi khusus <b>Super Admin</b>. Admin tetap bisa input karyawan, absensi, dan jadwal tanpa gaji/pajak.</p><button className="primary" onClick={()=>go('employees')}>Ke Daftar karyawan</button></section>)}
  {view==='ptkp'&&!isKaryawan&&<PenyesuaianPtkp key={profilVersi} emps={emps} go={go} say={say} exportExcel={exportExcel} isSuper={isSuper} simpanServer={server?(id:number,v:string)=>simpanRecordServer('ptkp',String(id),id,{empId:id,status:v}):undefined}/>}

  {(['onboarding','offboarding'] as View[]).includes(view)&&isKaryawan&&<section className="card reveal lockCard"><h1 className="pageTitle">Khusus Super Admin & Admin</h1><p className="muted">Checklist Onboarding/Offboarding diatur Super Admin/Admin.</p><button className="primary" onClick={()=>go('home')}>Ke Beranda ESS</button></section>}
  {view==='onboarding'&&!isKaryawan&&<ChecklistKaryawan kind="onboarding" emps={emps} checks={lifecycleChecks} akunLogin={akunLogin} selectedId={lifecycleEmpId} setSelectedId={setLifecycleEmpId} onSave={simpanChecklist} go={go} goAkun={()=>{setSettingsTab('akun');go('settings',true)}} server={server} bukaProfil={(id:number)=>{setProfilEmpId(id);setProfileTab('umum');setUmumTab('pribadi');setProfileOpenGroup('umum');go('profile')}}/>}
  {view==='offboarding'&&!isKaryawan&&<ChecklistKaryawan kind="offboarding" emps={emps} checks={lifecycleChecks} akunLogin={akunLogin} selectedId={lifecycleEmpId} setSelectedId={setLifecycleEmpId} onSave={simpanChecklist} go={go} goAkun={()=>{setSettingsTab('akun');go('settings',true)}} server={server} bukaProfil={(id:number)=>{setProfilEmpId(id);setProfileTab('umum');setUmumTab('pribadi');setProfileOpenGroup('umum');go('profile')}}/>}
  {view==='employees'&&isKaryawan&&<section className="card reveal lockCard"><h1 className="pageTitle">Khusus Super Admin & Admin</h1><p className="muted">Data semua karyawan hanya untuk Super Admin/Admin. Sebagai User (Employee), data dirimu ada di Profil Saya (ESS).</p><button className="primary" onClick={()=>go('profile')}>Ke Profil Saya</button></section>}
  {view==='employees'&&!isKaryawan&&<Employees emps={emps.map(e=>({...e,leaveBalance:saldoCuti(e).sisa}))} onDelete={hapusKaryawan} onResign={(e:Emp)=>setModal({type:'resign',emp:e})} onReactivate={aktifkanKembali} server={server} query={query} setQuery={setQuery} say={say} setModal={setModal} go={go} isSuper={isSuper} buatEkspor={buatEksporKaryawan} imporKaryawan={imporKaryawan} hitungEkspor={hitungEkspor} bukaProfil={(id:number)=>{setProfilEmpId(id);setProfileTab('umum');setUmumTab('pribadi');setProfileOpenGroup('umum');go('profile')}} onLifecycle={(kind:JenisChecklist,id:number)=>{setLifecycleEmpId(id);go(kind)}}/>}
  {view==='shift'&&isKaryawan&&<section className="card reveal lockCard"><h1 className="pageTitle">Shift Saya</h1><p className="muted">{saya?<>{ownOff?<b className="offText">OFF — Libur / ganti hari</b>:<>Shift {ownShiftName} · {jamShift(ownShift)}</>} · {saya.dept} · {saya.level}</>:'Shift belum terhubung.'} Perubahan jadwal diajukan lewat pengajuan, diatur Admin/Super Admin.</p><button className="primary" onClick={()=>setReqForm('Perubahan shift')}>Ajukan perubahan shift</button></section>}
  {view==='shift'&&!isKaryawan&&<section className="card reveal"><div className="headRow"><div><h1 className="pageTitle">Shift & Jadwal</h1><p className="muted">Shift fleksibel banyak pola. Roster per tanggal untuk libur/ganti hari; <b className="offText">OFF</b> tidak dihitung telat, alpha, atau lembur.</p></div><button className="primary" onClick={()=>setModal({type:'shift'})}><Icon n="plus" size={17}/>Tambah shift</button></div>
    <div className="grid4">{pastikanShiftOff(shifts).map(s=><div className={'shiftCard'+(shiftOff(s)?' offShiftCard':'')} key={s.id}><b className={shiftOff(s)?'offText':''}>{shiftOff(s)?'OFF — Libur':s.name}</b><span>{jamShift(s)}</span><small>{shiftOff(s)?'Libur / ganti hari · bukan jam kerja':`Toleransi telat ${toleransiTelatMenit(settings)} menit (Pengaturan Umum & GPS)`}</small>{shiftOff(s)?<span className="offBadge">Shift sistem</span>:<button className="dangerLink" onClick={()=>{if(confirm('Hapus shift '+s.name+'?'))hapusShift(s)}}>Hapus</button>}</div>)}</div>
    <div className="headRow rosterHead"><div><h3>Roster per tanggal</h3><p className="muted">Pilih tanggal, lalu atur shift efektif karyawan pada tanggal itu. Mengubah roster tidak mengubah shift bawaan. Pilih <b className="offText">OFF — Libur</b> untuk karyawan yang libur/ganti hari.</p></div>
      <label>Tanggal roster<TanggalCustom value={rosterDate} onChange={e=>setRosterDate(e.target.value||today())}/></label>
      <label>Cari karyawan<input value={rosterSearch} onChange={e=>setRosterSearch(e.target.value)} placeholder="Nama, ID, atau departemen"/></label></div>
    <div className="tableWrap"><table><thead><tr><th>Karyawan</th><th>Departemen</th><th>Shift bawaan</th><th>Shift efektif {rosterDate}</th><th>Sumber</th></tr></thead><tbody>
    {emps.filter(e=>!sudahResign(e)&&(!rosterSearch.trim()||(e.name+' '+e.nik+' '+e.dept).toLowerCase().includes(rosterSearch.trim().toLowerCase()))).map(e=>{const efektif=namaShiftEfektif(e,rosterDate);const sumber=attEdits[e.id+'|'+rosterDate]?.shift?'Edit Absensi':rosterShifts[e.id+'|'+rosterDate]?'Roster tanggal ini':'Shift bawaan';return <tr key={e.id}><td><b>{e.name}</b><small className="cellSub">{e.nik}</small></td><td>{e.dept}</td><td>{e.shift==='OFF'?<span className="offBadge">OFF</span>:e.shift}<small className="cellSub"><button type="button" className="link" onClick={()=>setModal({type:'emp',emp:e})}>Ubah bawaan</button></small></td><td><PilihCustom value={efektif} disabled={sumber==='Edit Absensi'} onChange={ev=>simpanRosterShift(e,rosterDate,ev.target.value)}>{opsiShift(pastikanShiftOff(shifts))}</PilihCustom>{sumber==='Edit Absensi'&&<small className="cellSub">Dikunci Edit Absensi tanggal ini — ubah dari menu Absensi.</small>}</td><td>{efektif==='OFF'?<span className="tag offTag">OFF · Libur</span>:<span className="tag">{sumber}</span>}{efektif==='OFF'&&<small className="cellSub">{sumber}</small>}</td></tr>})}
    </tbody></table></div>
    <p className="muted">Menampilkan {emps.filter(e=>!sudahResign(e)&&(!rosterSearch.trim()||(e.name+' '+e.nik+' '+e.dept).toLowerCase().includes(rosterSearch.trim().toLowerCase()))).length} karyawan aktif. Di mode server roster tersimpan terpusat; di Pages/local roster hanya di browser ini.</p></section>}

  {view==='approval'&&<section className="card reveal"><h1 className="pageTitle">{isKaryawan?'Pengajuan & Persetujuan Saya':'Persetujuan'}</h1>
    <p className="muted">{isSuper?'Kamu Super Admin: semua pengajuan diteruskan ke kamu secara default, kecuali jalur approval berdasarkan job position — kamu tetap bisa memutuskan semuanya.'
      :isAdmin?'Admin menginput & memantau data. Keputusan persetujuan oleh Super Admin, kecuali jalur approval berdasarkan job position pemohon.'
      :'Pengajuanmu diteruskan ke Super Admin, kecuali ada jalur approval berdasarkan jabatanmu. Kamu hanya bisa memutuskan pengajuan yang diteruskan ke jabatanmu.'}</p>
    <div className="tableWrap"><table><thead><tr><th>Karyawan</th><th>Jenis</th><th>Tanggal</th><th>Alasan</th><th>Diteruskan ke</th><th>Status</th><th>Aksi</th></tr></thead><tbody>
    {reqTampil.map(r=><tr key={r.id}><td>{empName(r.empId)}{r.empId===user.employeeId?' (saya)':''}</td><td>{r.detail?.earlyClockOut?'Pulang lebih awal':r.kind}</td><td>{r.date}</td><td>{r.reason}{r.detail?.earlyClockOut&&<small className="cellSub">{labelPulangAwal(r.detail)}</small>}</td><td><span className="tag">{labelApprover(r)}</span></td><td><span className={'tag '+(r.status==='Disetujui'?'ok':r.status==='Ditolak'?'bad':'warnTag')}>{r.status}</span></td>
    <td>{r.status==='Menunggu'?(bisaMemutuskan(r)?<span className="row"><button className="primary small" onClick={()=>putuskan(r,'Disetujui')}>Setujui</button><button className="small" onClick={()=>putuskan(r,'Ditolak')}>Tolak</button></span>:<span className="muted">Menunggu {labelApprover(r)}</span>):'-'}</td></tr>)}
    </tbody></table></div>
    {reqTampil.length===0&&<p className="emptyNote">Belum ada pengajuan.</p>}</section>}

  {view==='recap'&&laporanAbsensi}
  {view==='timeoff'&&(()=>{const fmt=(d:string)=>d?new Date(d+'T00:00:00').toLocaleDateString('id-ID',{day:'numeric',month:'short',year:'numeric'}):'-';
    const pol=(r:Req)=>r.policy||(r.kind==='Sakit'?'Sakit Dengan Surat Dokter':r.kind==='Cuti'?'Cuti Tahunan':r.kind);
    const kode=(r:Req)=>r.policyCode||(pol(r)==='Cuti Tahunan'?'CT':pol(r).includes('Tanpa')?'S':pol(r).includes('Sakit')?'SD':'-');
    const cutiAll=reqs.filter(r=>['Cuti','Sakit','Izin'].includes(r.kind)&&(isKaryawan?r.empId===user.employeeId:true));
    const rows=cutiAll.filter(r=>r.date.startsWith(cutiYear)&&(cutiStatus==='Semua status'||r.status===cutiStatus)&&(cutiPolicy==='Semua kebijakan'||pol(r)===cutiPolicy)&&empName(r.empId).toLowerCase().includes(cutiQ.toLowerCase())).sort((a,b)=>b.date.localeCompare(a.date));
    const txRows=leaveTx.filter(t=>(isKaryawan?t.empId===user.employeeId:true)&&empName(t.empId).toLowerCase().includes(txQ.toLowerCase())).sort((a,b)=>String(b.created).localeCompare(String(a.created)));
    const terpakai=(id:number)=>cutiAll.filter(r=>r.empId===id&&r.status==='Disetujui'&&pol(r)==='Cuti Tahunan').reduce((a,r)=>a+(r.days||1),0);
    const disesuaikan=(id:number)=>leaveTx.filter(t=>t.empId===id&&t.type==='Penyesuaian').reduce((a,t)=>a+t.amount,0);
    const diblokir=leaveBlocks.filter(b=>b.active).length;
    const logRows=[...leaveTx.map(t=>({key:'tx'+t.id,empId:t.empId,jenis:t.type,policy:t.policy,amount:t.amount,start:t.start,end:t.end,note:t.note,created:t.created})),
      ...cutiAll.filter(r=>r.status==='Disetujui').map(r=>({key:'rq'+r.id,empId:r.empId,jenis:'Pemakaian',policy:pol(r),amount:-(r.days||1),start:r.date,end:r.endDate||r.date,note:'Pengajuan disetujui',created:r.date}))]
      .filter(l=>(isKaryawan?l.empId===user.employeeId:true)&&(logJenis==='Semua jenis'||l.jenis===logJenis)).sort((a,b)=>String(b.created).localeCompare(String(a.created)));
    const sub:[string,string][]=[['pengajuan','Pengajuan cuti'],['transaksi','Transaksi cuti'],['saldo','Riwayat saldo'],['roster','Cuti roster'],['pengaturan','Pengaturan']];
    return <div className="dirLayout">
    <aside className="dirNav card reveal"><small>CUTI</small>
      {sub.map(([k,l])=><button key={k} className={cutiTab===k?'on':''} onClick={()=>{if(cutiTab!==k)gantiSubmenu(l,()=>setCutiTab(k))}}>{l}{k==='pengaturan'&&<span className="ext"><Icon n="external" size={14}/></span>}</button>)}
    </aside>
    <section className="card reveal dirMain">
    {cutiTab==='pengajuan'&&<>
      <div className="headRow"><h1 className="pageTitle">Pengajuan Cuti</h1><div className="row wrap">
        <button onClick={()=>say('Bantuan: ajukan cuti, lalu diteruskan ke Super Admin kecuali jalur approval jabatanmu.')}>Bantuan</button>
        <button className="primary" onClick={()=>request('Cuti')}>Ajukan Cuti</button></div></div>
      <p className="muted">Karyawan yang sudah didaftarkan Super Admin/Admin.</p>
      <div className="cutiFilters">
        <label className="filterField"><input type="number" min="2020" max="2035" value={cutiYear} onChange={e=>setCutiYear(e.target.value)} aria-label="Tahun"/></label>
        <label className="filterField"><PilihCustom value={cutiStatus} onChange={e=>setCutiStatus(e.target.value)} aria-label="Status"><option>Semua status</option><option>Menunggu</option><option>Disetujui</option><option>Ditolak</option><option>Dibatalkan</option></PilihCustom></label>
        <button className="link" onClick={()=>setCutiFilter(!cutiFilter)}>Semua filter</button>
        <span className="filterSpacer"/>
        <button className="iconBtn" aria-label="Cetak pengajuan cuti" onClick={()=>window.print()}><Icon n="report" size={19}/></button>
        <button className="iconBtn" aria-label="Ekspor pengajuan cuti" onClick={()=>exportExcel('pengajuan-cuti.xlsx',[['Nama','ID Pengajuan','Tanggal pengajuan','Kebijakan','Tanggal cuti','Status'],...rows.map(r=>[empName(r.empId),r.date.replaceAll('-','')+String(r.id).padStart(4,'0'),r.date,pol(r),r.endDate||r.date,r.status])])}><Icon n="external" size={19}/></button>
        <label className="filterField searchField"><input placeholder="Cari nama karyawan…" value={cutiQ} onChange={e=>setCutiQ(e.target.value)}/></label>
      </div>
      {cutiFilter&&<div className="cutiFilters extra"><label className="filterField"><PilihCustom value={cutiPolicy} onChange={e=>setCutiPolicy(e.target.value)} aria-label="Kebijakan"><option>Semua kebijakan</option><option>Cuti Tahunan</option><option>Sakit Dengan Surat Dokter</option><option>Sakit Tanpa Surat Dokter</option></PilihCustom></label>
        <button onClick={()=>{setCutiStatus('Semua status');setCutiPolicy('Semua kebijakan');setCutiQ('');setCutiYear('2026')}}>Atur ulang filter</button>
        {cutiSel.length>0&&<span className="muted">{cutiSel.length} dipilih <button className="link" onClick={()=>setCutiSel([])}>Batalkan pilihan</button></span>}</div>}
      <div className="tableWrap"><table className="cutiTable"><thead><tr>
        <th><input type="checkbox" aria-label="Pilih semua" checked={rows.length>0&&cutiSel.length===rows.length} onChange={e=>setCutiSel(e.target.checked?rows.map(r=>r.id):[])}/></th>
        <th>Nama karyawan</th><th>ID Pengajuan</th><th>Tanggal pengajuan</th><th>Kebijakan</th><th>Tanggal cuti</th><th>Status</th><th>Aksi</th></tr></thead><tbody>
      {rows.map(r=>{const e=emps.find(x=>x.id===r.empId);return <tr key={r.id}>
        <td><input type="checkbox" aria-label={'Pilih pengajuan '+empName(r.empId)} checked={cutiSel.includes(r.id)} onChange={ev=>setCutiSel(ev.target.checked?[...cutiSel,r.id]:cutiSel.filter(x=>x!==r.id))}/></td>
        <td><span className="empCell"><span className="avatar sm grey">{initials(empName(r.empId))}</span><span><b>{empName(r.empId)}</b><small>{e?.nik||'JWN0000'} | {(e?.dept||'-').toUpperCase()}</small></span></span></td>
        <td>{r.date.replaceAll('-','')}{String(r.id).padStart(4,'0')}</td><td>{fmt(r.date)}</td>
        <td>{pol(r)}<small className="cellSub">{kode(r)}</small></td>
        <td>{fmt(r.endDate||r.date)}<small className="cellSub">{r.days||1} hari</small>{r.attachment&&<button className="link attachLink" onClick={()=>setModal({type:'cutiDetail',req:r})}>Lihat lampiran</button>}</td>
        <td><span className={'tag '+(r.status==='Disetujui'?'ok':r.status==='Ditolak'?'bad':r.status==='Dibatalkan'?'greyTag':'warnTag')}>{r.status}</span></td>
        <td className="aksiCell"><button className="aksiBtn" onClick={()=>setCutiAksi(cutiAksi===r.id?0:r.id)}>Aksi <Icon n="chevD" size={14}/></button>
          {cutiAksi===r.id&&<div className="aksiMenu">
            <button onClick={()=>{setCutiAksi(0);setModal({type:'cutiDetail',req:r})}}>Lihat detail</button>
            {r.status==='Menunggu'&&bisaMemutuskan(r)&&<><button onClick={()=>{setCutiAksi(0);putuskan(r,'Disetujui')}}>Setujui</button><button onClick={()=>{setCutiAksi(0);putuskan(r,'Ditolak')}}>Tolak</button></>}
            {r.status==='Menunggu'&&(isSuper||r.empId===user.employeeId)&&<button onClick={async()=>{setCutiAksi(0);if(server){try{await api('/api/requests/'+r.id+'/cancel',token,{method:'POST',body:'{}'});await muatServer(token)}catch(err){return gagal(err)}}else setReqs(reqs.map(x=>x.id===r.id?{...x,status:'Dibatalkan'}:x));say('Pengajuan dibatalkan.')}}>Batalkan pengajuan</button>}
          </div>}</td></tr>})}
      </tbody></table></div>
      {rows.length===0&&<p className="emptyNote">Tidak ada pengajuan cuti sesuai filter.</p>}
    </>}
    {cutiTab==='transaksi'&&<>
      <div className="headRow"><div><h1 className="pageTitle">Transaksi Cuti</h1><p className="muted">Penetapan & penyesuaian saldo cuti karyawan</p></div>
      {!isKaryawan&&<div className="row wrap"><button onClick={()=>setModal({type:'txAdjust'})}>Sesuaikan saldo</button>
        <button className="primary" onClick={()=>setModal({type:'txAssign'})}>Tetapkan karyawan</button></div>}</div>
      <div className="cutiFilters"><label className="filterField searchField"><input placeholder="Cari nama karyawan…" value={txQ} onChange={e=>setTxQ(e.target.value)}/></label>
        <span className="filterSpacer"/>
        <button className="iconBtn" aria-label="Ekspor transaksi cuti" onClick={()=>exportExcel('transaksi-cuti.xlsx',[['Nama','Kebijakan','Jenis','Jumlah (hari)','Tanggal mulai','Tanggal akhir','Catatan'],...txRows.map(t=>[empName(t.empId),t.policy,t.type,String(t.amount),t.start,t.end,t.note])])}><Icon n="external" size={19}/></button></div>
      <div className="tableWrap"><table className="cutiTable"><thead><tr><th>Nama karyawan</th><th>Kebijakan</th><th>Jenis transaksi</th><th>Jumlah</th><th>Tanggal mulai</th><th>Tanggal akhir</th><th>Saldo sekarang</th><th>Aksi</th></tr></thead><tbody>
      {txRows.map(t=>{const e=emps.find(x=>x.id===t.empId);return <tr key={t.id}>
        <td><span className="empCell"><span className="avatar sm grey">{initials(empName(t.empId))}</span><span><b>{empName(t.empId)}</b><small>{e?.nik||'JWN0000'} | {(e?.dept||'-').toUpperCase()}</small></span></span></td>
        <td>{t.policy}</td><td><span className={'tag '+(t.type==='Penetapan'?'ok':t.type==='Penyesuaian'?'warnTag':'greyTag')}>{t.type}</span></td>
        <td><b className={t.amount<0?'danger':''}>{t.amount>0?'+':''}{t.amount} hari</b></td>
        <td>{fmt(t.start)}</td><td>{fmt(t.end)}</td><td>{e?saldoCuti(e).sisa:'-'} hari</td>
        <td className="aksiCell"><button className="aksiBtn" onClick={()=>setTxAksi(txAksi===t.id?0:t.id)}>Aksi <Icon n="chevD" size={14}/></button>
          {txAksi===t.id&&<div className="aksiMenu">
            <button onClick={()=>{setTxAksi(0);setModal({type:'txDetail',tx:t})}}>Lihat detail</button>
            {!isKaryawan&&<><button onClick={()=>{setTxAksi(0);setModal({type:'txAssign',empId:t.empId,policy:t.policy})}}>Tetapkan karyawan</button>
            <button onClick={()=>{setTxAksi(0);setModal({type:'txAdjust',empId:t.empId,policy:t.policy})}}>Sesuaikan saldo</button>
            <button onClick={async()=>{setTxAksi(0);if(confirm('Hapus transaksi ini? Saldo karyawan tidak berubah otomatis.')){if(await hapusRecordServer('leave_transactions',String(t.id))){setLeaveTx(leaveTx.filter(x=>x.id!==t.id));say('Transaksi dihapus.')}}}}>Hapus transaksi</button></>}
          </div>}</td></tr>})}
      </tbody></table></div>
      {txRows.length===0&&<p className="emptyNote">Belum ada transaksi cuti.</p>}
    </>}
    {cutiTab==='saldo'&&<>
      <div className="headRow"><div><h1 className="pageTitle">Riwayat Saldo</h1><p className="muted">Ringkasan, log perubahan, dan blokir cuti</p></div>
      {!isKaryawan&&saldoTab==='blokir'&&<button className="primary" onClick={()=>setModal({type:'blockAdd'})}><Icon n="plus" size={17}/>Tambah blokir cuti</button>}</div>
      <div className="cutiTabs saldoTabs">{[['ringkasan','RINGKASAN'],['log','LOG'],['blokir','BLOKIR CUTI']].map(([k,l])=>
        <button key={k} className={saldoTab===k?'on':''} onClick={()=>setSaldoTab(k)}>{l}{k==='blokir'&&diblokir>0&&<em className="badge">{diblokir}</em>}</button>)}</div>
      {saldoTab==='ringkasan'&&<>
        <div className="grid4 saldoCards">
          <div className="stat"><span>Kuota cuti tahunan</span><b>{settings.cutiTahunanPerTahun??12} hari/tahun</b></div>
          <div className="stat"><span>Total sisa saldo</span><b>{emps.filter(e=>!sudahResign(e)).reduce((a,e)=>a+saldoCuti(e).sisa,0)} hari</b></div>
          <div className="stat"><span>Cuti terpakai (disetujui)</span><b>{emps.reduce((a,e)=>a+terpakai(e.id),0)} hari</b></div>
          <div className="stat"><span>Blokir cuti aktif</span><b>{diblokir} periode</b></div>
          <div className="stat"><span>Karyawan</span><b>{isKaryawan?1:emps.length} orang</b></div>
        </div>
        <div className="tableWrap"><table className="cutiTable"><thead><tr><th>Nama karyawan</th><th>Kebijakan</th><th>Penyesuaian</th><th>Terpakai</th><th>Sisa saldo</th><th>Tanggal akhir saldo</th></tr></thead><tbody>
        {(isKaryawan?emps.filter(e=>e.id===user.employeeId):emps.filter(e=>!sudahResign(e))).map(e=>{const tx=leaveTx.filter(t=>t.empId===e.id).sort((a,b)=>String(b.end).localeCompare(String(a.end)))[0];return <tr key={e.id}>
          <td><span className="empCell"><span className="avatar sm grey">{initials(e.name)}</span><span><b>{e.name}</b><small>{e.nik} | {e.dept.toUpperCase()}</small></span></span></td>
          <td>Cuti Tahunan<small className="cellSub">CT · kuota {saldoCuti(e).kuota} hari ({saldoCuti(e).year}){saldoCuti(e).aktif?'':' · aktif '+saldoCuti(e).genap}</small></td>
          <td>{disesuaikan(e.id)>0?'+':''}{disesuaikan(e.id)} hari</td><td>{terpakai(e.id)} hari</td>
          <td><b>{saldoCuti(e).sisa} hari</b></td><td>{'31 Des '+saldoCuti(e).year}</td></tr>})}
        </tbody></table></div></>}
      {saldoTab==='log'&&<>
        <div className="cutiFilters"><label className="filterField"><PilihCustom value={logJenis} onChange={e=>setLogJenis(e.target.value)} aria-label="Jenis log"><option>Semua jenis</option><option>Penetapan</option><option>Penyesuaian</option><option>Pemakaian</option></PilihCustom></label>
          <span className="filterSpacer"/>
          <button className="iconBtn" aria-label="Ekspor log saldo" onClick={()=>exportExcel('log-saldo-cuti.xlsx',[['Nama','Jenis','Kebijakan','Jumlah','Mulai','Tanggal akhir','Catatan'],...logRows.map(l=>[empName(l.empId),l.jenis,l.policy,String(l.amount),l.start,l.end,l.note])])}><Icon n="external" size={19}/></button></div>
        <div className="tableWrap"><table className="cutiTable"><thead><tr><th>Tanggal dicatat</th><th>Nama karyawan</th><th>Jenis</th><th>Kebijakan</th><th>Jumlah</th><th>Periode</th><th>Catatan</th></tr></thead><tbody>
        {logRows.map(l=><tr key={l.key}><td>{fmt(l.created)}</td><td><b>{empName(l.empId)}</b></td>
          <td><span className={'tag '+(l.jenis==='Penetapan'?'ok':l.jenis==='Penyesuaian'?'warnTag':'greyTag')}>{l.jenis}</span></td>
          <td>{l.policy}</td><td><b className={l.amount<0?'danger':''}>{l.amount>0?'+':''}{l.amount} hari</b></td>
          <td>{fmt(l.start)} – {fmt(l.end)}</td><td>{l.note}</td></tr>)}
        </tbody></table></div>
        {logRows.length===0&&<p className="emptyNote">Belum ada log saldo.</p>}</>}
      {saldoTab==='blokir'&&<>
        <p className="muted">Periode blokir: pengajuan cuti/sakit/izin yang bentrok ditolak otomatis, di mode lokal maupun server.</p>
        <div className="tableWrap"><table className="cutiTable"><thead><tr><th>Periode blokir</th><th>Cakupan</th><th>Kebijakan</th><th>Alasan</th><th>Status</th><th>Aksi</th></tr></thead><tbody>
        {leaveBlocks.map(b=><tr key={b.id}><td><b>{fmt(b.start)}</b> – {fmt(b.end)}</td><td>{b.scope}</td><td>{b.policy}</td><td>{b.reason}</td>
          <td><span className={'tag '+(b.active?'bad':'greyTag')}>{b.active?'Diblokir':'Nonaktif'}</span></td>
          <td>{!isKaryawan?<span className="row"><button className="small" onClick={async()=>{const baru={...b,active:!b.active};if(await simpanRecordServer('leave_blocks',String(b.id),null,baru)){setLeaveBlocks(leaveBlocks.map(x=>x.id===b.id?baru:x));say(b.active?'Blokir cuti dinonaktifkan.':'Blokir cuti diaktifkan.')}}}>{b.active?'Nonaktifkan':'Aktifkan'}</button>
            <button className="small danger" onClick={async()=>{if(confirm('Hapus blokir cuti ini?')&&await hapusRecordServer('leave_blocks',String(b.id))){setLeaveBlocks(leaveBlocks.filter(x=>x.id!==b.id));say('Blokir cuti dihapus.')}}}>Hapus</button></span>:'-'}</td></tr>)}
        </tbody></table></div>
        {leaveBlocks.length===0&&<p className="emptyNote">Belum ada blokir cuti.</p>}</>}
    </>}
    {cutiTab==='roster'&&<>
      <h1 className="pageTitle">Cuti Roster</h1><p className="muted">Karyawan yang sedang / akan cuti dari pengajuan disetujui</p>
      <div className="tableWrap"><table className="cutiTable"><thead><tr><th>Nama karyawan</th><th>Kebijakan</th><th>Tanggal cuti</th><th>Durasi</th><th>Shift</th></tr></thead><tbody>
      {cutiAll.filter(r=>r.status==='Disetujui').map(r=>{const e=emps.find(x=>x.id===r.empId);return <tr key={r.id}><td><b>{empName(r.empId)}</b><small className="cellSub">{e?.dept}</small></td><td>{pol(r)}</td><td>{fmt(r.date)} – {fmt(r.endDate||r.date)}</td><td>{r.days||1} hari</td><td>{e?.shift==='OFF'?<span className="offBadge">OFF</span>:(e?.shift||'-')}</td></tr>})}
      </tbody></table></div>
      {cutiAll.filter(r=>r.status==='Disetujui').length===0&&<p className="emptyNote">Belum ada cuti disetujui.</p>}</>}
    {cutiTab==='pengaturan'&&<>
      <h1 className="pageTitle">Pengaturan Cuti</h1><p className="muted">Kebijakan cuti perusahaan. Cuti tahunan aktif tepat tanggal genap 1 tahun; sisa tidak carry-over sampai HR memutuskan lain.{isKaryawan?' Hanya Super Admin/Admin yang mengubah.':''}</p>
      <div className="tableWrap"><table className="cutiTable"><thead><tr><th>Kebijakan</th><th>Kode</th><th>Kuota</th><th>Lampiran</th><th>Status</th></tr></thead><tbody>
      {[['Cuti Tahunan','CT','0 sebelum 1 tahun; tahun genap prorata bulan genap–Des; lalu 12/tahun','Tidak wajib'],['Sakit Dengan Surat Dokter','SD','3 hari','Surat dokter wajib'],['Sakit Tanpa Surat Dokter','S','1 hari','Tidak wajib'],['Cuti Melahirkan','CM','90 hari','Surat keterangan wajib']].map(([n,c,q,l])=>
        <tr key={c}><td><b>{n}</b></td><td>{c}</td><td>{q}</td><td>{l}</td><td><span className="tag ok">Aktif</span></td></tr>)}
      </tbody></table></div>
      {!isKaryawan&&<button className="primary" onClick={async()=>{const pol={cutiTahunan:'0 sebelum genap 1 tahun; tahun genap prorata bulan genap-Desember; Januari berikutnya '+(settings.cutiTahunanPerTahun??12)+' hari',carryOver:'Belum ditentukan HR — sisa tidak carry-over',sakitDokter:3,sakitTanpaDokter:1,melahirkan:90};if(await simpanRecordServer('leave_policies','default',null,pol))say('Kebijakan cuti tersimpan.')}}>Simpan pengaturan</button>}</>}
    </section></div>})()}

  {view==='overtime'&&(()=>{
    // Lembur OTOMATIS dari clock out user sendiri setelah jam pulang shift.
    // Admin tidak menginput durasi lembur; tampilan user mengikuti clock
    // out yang ia input sendiri.
    const sumber=isKaryawan?emps.filter(e=>e.id===user.employeeId):emps;
    const otomatis=sumber.flatMap(e=>{
      const tanggal=[...new Set(atts.filter(a=>a.empId===e.id&&a.type==='Pulang').map(a=>a.date))];
      return tanggal.map(date=>{
        const ed=attEdits[e.id+'|'+date];
        if(ed?.hapus)return null;
        const shiftNama=namaShiftEfektif(e,date);
        const shx=shiftEfektif(e,date);
        if(shiftOff(shx))return null;
        const pulang=ed?.clockOut!==undefined?ed.clockOut:atts.find(a=>a.empId===e.id&&a.date===date&&a.type==='Pulang')?.time;
        const menit=lemburDariClockOut(shx,pulang);
        return menit>0?{key:e.id+'-'+date,e,date,shiftNama,sh:shx,pulang,menit}:null;
      }).filter(Boolean);
    }).sort((a:any,b:any)=>b.date.localeCompare(a.date));
    const rows=reqs.filter(r=>r.kind==='Lembur'&&(isKaryawan?r.empId===user.employeeId:true));
    const tarif=Number(settings.tarifLemburPerJam)||25000;
    return <section className="card reveal"><div className="headRow"><div><h1 className="pageTitle">{isKaryawan?'Lembur Saya':'Lembur'}</h1>
    <p className="muted">Durasi lembur <b>otomatis dari clock out user</b> setelah jam pulang shift — sesuai jam yang user input sendiri. <b>Admin tidak menginput lembur manual.</b> Tarif simulasi Rp{tarif.toLocaleString('id-ID')}/jam{isAdmin?' (nominal terkunci untuk Admin)':''}.</p></div>
    <div className="row wrap"><button onClick={()=>say('Lembur terhitung otomatis saat user clock out melewati jam pulang shift. Pengajuan lembur hanya izin/kompensasi, durasi final dari clock out.')}>Bantuan</button>
    {isKaryawan&&<button className="primary" onClick={()=>request('Lembur')}>Ajukan Izin Lembur</button>}</div></div>
    {isAdmin&&<div className="banner info"><Icon n="info" size={17}/><span>Akses Admin: pantau jam lembur dari clock out karyawan. Input durasi lembur manual dinonaktifkan.</span></div>}
    <div className="grid3">
      <div className="stat"><span>Catatan lembur otomatis</span><b>{otomatis.length}</b></div>
      <div className="stat"><span>Total durasi</span><b>{formatDurasiMenit(otomatis.reduce((t:any,r:any)=>t+r.menit,0))}</b></div>
      <div className="stat"><span>{isAdmin?'Nominal lembur':'Perkiraan bayar lembur'}</span><b>{isAdmin?'Terkunci':'Rp'+Math.round(otomatis.reduce((t:any,r:any)=>t+r.menit,0)/60*tarif).toLocaleString('id-ID')}</b></div>
    </div>
    <div className="tableWrap"><table className="cutiTable"><thead><tr><th>Nama karyawan</th><th>Tanggal</th><th>Shift / jam pulang</th><th>Clock out user</th><th>Durasi lembur</th>{!isAdmin&&<th>Perkiraan bayar</th>}<th>Sumber</th></tr></thead><tbody>
    {otomatis.map((r:any)=><tr key={r.key}><td><b>{r.e.name}</b><small className="cellSub">{r.e.nik} · {r.e.dept}</small></td><td>{r.date}</td>
      <td>{r.shiftNama}<small className="cellSub">pulang {r.sh?.end}</small></td><td><b>{r.pulang}</b></td>
      <td><b>{formatDurasiMenit(r.menit)}</b></td>{!isAdmin&&<td>Rp{Math.round(r.menit/60*tarif).toLocaleString('id-ID')}</td>}
      <td><span className="tag ok">Otomatis clock out</span></td></tr>)}
    </tbody></table></div>{otomatis.length===0&&<p className="emptyNote">Belum ada lembur otomatis. Lembur muncul setelah user clock out melewati jam pulang shift-nya.</p>}
    <h3 className="appsTitle">Pengajuan izin lembur</h3>
    <div className="tableWrap"><table className="cutiTable"><thead><tr><th>Nama karyawan</th><th>Tanggal lembur</th><th>Alasan</th><th>Diteruskan ke</th><th>Status</th><th>Aksi</th></tr></thead><tbody>
    {rows.map(r=><tr key={r.id}><td><b>{empName(r.empId)}</b></td><td>{r.date}</td><td>{r.reason}</td><td>{labelApprover(r)}</td>
      <td><span className={'tag '+(r.status==='Disetujui'?'ok':r.status==='Ditolak'?'bad':'warnTag')}>{r.status}</span></td>
      <td>{r.status==='Menunggu'&&bisaMemutuskan(r)?<span className="row"><button className="primary small" onClick={()=>putuskan(r,'Disetujui')}>Setujui</button><button className="small" onClick={()=>putuskan(r,'Ditolak')}>Tolak</button></span>:'-'}</td></tr>)}
    </tbody></table></div>{rows.length===0&&<p className="emptyNote">Belum ada pengajuan izin lembur.</p>}</section>})()}

  {view==='calendar'&&(()=>{const y=Math.floor(calMonth/12),m=calMonth%12;const first=new Date(y,m,1);const startDay=(first.getDay()+6)%7;const days=new Date(y,m+1,0).getDate();
    const namaBulan=first.toLocaleDateString('id-ID',{month:'long',year:'numeric'});
    const evOn=(d:number)=>{const iso=`${y}-${String(m+1).padStart(2,'0')}-${String(d).padStart(2,'0')}`;
      return [...Object.entries(rosterShifts).filter(([k,v])=>v==='OFF'&&k.split('|')[1]===iso&&( !isKaryawan||Number(k.split('|')[0])===user.employeeId)).map(([k])=>({label:'OFF '+empName(Number(k.split('|')[0])).split(' ')[0],cls:'evOff'})),...reqs.filter(r=>['Cuti','Sakit'].includes(r.kind)&&r.status==='Disetujui'&&r.date<=iso&&(r.endDate||r.date)>=iso).map(r=>({label:empName(r.empId).split(' ')[0],cls:'evCuti'})),
        ...leaveBlocks.filter(b=>b.active&&b.start<=iso&&b.end>=iso).map(()=>({label:'Blokir',cls:'evBlock'})),...holidays.filter((h:any)=>h.date===iso).map((h:any)=>({label:h.name,cls:'evLibur'}))];};
    return <section className="card reveal"><div className="headRow"><div><h1 className="pageTitle">Kalender</h1><p className="muted">Cuti disetujui, blokir cuti & hari libur perusahaan. Hari libur dipakai laporan absensi/alpha.</p></div>
    <div className="row"><button onClick={()=>setCalMonth(calMonth-1)}><Icon n="chevL" size={16}/>Sebelumnya</button><b className="calTitle">{namaBulan}</b><button onClick={()=>setCalMonth(calMonth+1)}>Berikutnya<Icon n="chevR" size={16}/></button></div></div>
    <div className="calGrid">{['Sen','Sel','Rab','Kam','Jum','Sab','Min'].map(d=><div key={d} className="calHead">{d}</div>)}
      {Array.from({length:startDay}).map((_,i)=><div key={'e'+i} className="calCell empty"/>)}
      {Array.from({length:days}).map((_,i)=>{const d=i+1;const ev=evOn(d);const isToday=new Date().getDate()===d&&new Date().getMonth()===m&&new Date().getFullYear()===y;
        return <div key={d} className={'calCell'+(isToday?' today':'')}><b>{d}</b>{ev.slice(0,2).map((e,j)=><span key={j} className={'calEv '+e.cls}>{e.label}</span>)}{ev.length>2&&<span className="calEv">+{ev.length-2} lagi</span>}</div>})}
    </div>
    <h3>Hari libur perusahaan</h3>
    {!isKaryawan&&<form className="row wrap" onSubmit={async e=>{e.preventDefault();const f=new FormData(e.currentTarget);
      const h={id:String(f.get('date')),date:String(f.get('date')),name:String(f.get('name')),type:String(f.get('type'))};
      if(!h.date||!h.name)return say('Tanggal dan nama libur wajib diisi.');
      if(!await simpanRecordServer('holidays',h.date,null,h))return;
      setHolidays([...holidays.filter((x:any)=>x.date!==h.date),h].sort((a:any,b:any)=>a.date.localeCompare(b.date)));
      (e.target as HTMLFormElement).reset();say('Hari libur '+h.name+' ditambahkan.');}}>
      <TanggalCustom name="date" defaultValue={today()} required/>
      <input name="name" required placeholder="Nama hari libur"/>
      <PilihCustom name="type"><option value="national">Libur nasional</option><option value="company">Libur perusahaan</option><option value="collective">Cuti bersama</option></PilihCustom>
      <button className="primary">Tambah libur</button></form>}
    {holidays.length===0?<p className="emptyNote">Belum ada hari libur terdaftar. Admin/Super Admin isi kalender libur sebelum laporan resmi.</p>:
    <div className="tableWrap"><table><thead><tr><th>Tanggal</th><th>Nama</th><th>Jenis</th>{!isKaryawan&&<th>Aksi</th>}</tr></thead><tbody>
      {[...holidays].sort((a:any,b:any)=>a.date.localeCompare(b.date)).map((h:any)=><tr key={h.date}><td>{h.date}</td><td>{h.name}</td><td>{h.type==='company'?'Perusahaan':h.type==='collective'?'Cuti bersama':'Nasional'}</td>
      {!isKaryawan&&<td><button className="small danger" onClick={async()=>{if(!confirm('Hapus hari libur ini?'))return;if(!await hapusRecordServer('holidays',h.date))return;setHolidays(holidays.filter((x:any)=>x.date!==h.date))}}>Hapus</button></td>}</tr>)}
    </tbody></table></div>}
    </section>})()}

  {view==='liveness'&&<section className="card reveal"><h1 className="pageTitle">Liveness</h1>
    <p className="muted">Tambahan verifikasi kehadiran: memastikan selfie absensi dari orang sungguhan, bukan foto. <b>Demo</b> — belum ada pengenalan wajah sungguhan dan tidak ada data wajah yang disimpan.</p>
    <div className="grid3">
      <div className="stat"><span>Langkah 1</span><b>Hadapkan wajah</b><span>Posisikan wajah di tengah kamera saat absen.</span></div>
      <div className="stat"><span>Langkah 2</span><b>Kedip / gerak kepala</b><span>Ikuti instruksi acak agar foto tidak bisa dipakai.</span></div>
      <div className="stat"><span>Langkah 3</span><b>Tercatat</b><span>Hasil lolos/gagal masuk log absensi untuk diaudit.</span></div>
    </div>
    <div className="liveDemo">
      {liveStep===0&&<><div className="liveFace"><Icon n="eye" size={54}/></div><p>Uji alur liveness (simulasi demo).</p><button className="primary big" onClick={()=>setLiveStep(1)}>Mulai cek liveness</button></>}
      {liveStep===1&&<><div className="liveFace pulse"><Icon n="eye" size={54}/></div><p><b>Instruksi: kedipkan mata</b></p><button className="primary big" onClick={()=>setLiveStep(2)}>Sudah kedip</button></>}
      {liveStep===2&&<><div className="liveFace pulse"><Icon n="swap" size={54}/></div><p><b>Instruksi: gerakkan kepala ke kiri</b></p><button className="primary big" onClick={()=>{setLiveStep(3);say('Liveness lolos (simulasi demo).')}}>Sudah bergerak</button></>}
      {liveStep===3&&<><div className="liveFace ok"><Icon n="check" size={54}/></div><p><b>Liveness lolos</b> — simulasi demo, belum verifikasi wajah sungguhan.</p><div className="row wrap centerRow"><button onClick={()=>setLiveStep(0)}>Ulangi</button><button className="primary" onClick={()=>go('attendance')}>Ke Absensi</button></div></>}
    </div></section>}

  {view==='profile'&&(()=>{const orang=isKaryawan?saya:emps.find(e=>e.id===profilEmpId)||emps[0];
    const reqOrang=orang?reqs.filter(r=>r.empId===orang.id):[];
    const cutiReq=reqOrang.filter(r=>['Cuti','Sakit','Izin'].includes(r.kind));
    const lemburReq=reqOrang.filter(r=>r.kind==='Lembur');
    const attOrang=orang?atts.filter(a=>a.empId===orang.id):[];
    const shiftOrang=orang?shiftEfektif(orang,today()):undefined;
    const resignOrang=!!orang?.resignDate||orang?.status==='Resign';
    const keUmum=(sub:string,label='Profil Karyawan')=>{if(profileTab==='umum'&&umumTab===sub){setProfileOpenGroup('umum');return}gantiSubmenu(label,()=>{setProfileTab('umum');setUmumTab(sub);setProfileOpenGroup('umum')})};
    const toggleProfileGroup=(group:string)=>setProfileOpenGroup(g=>g===group?'':group);
    const profileGroupClass=(group:string)=>'profileNavMain '+(profileTab===group?'on ':'')+(profileOpenGroup===group?'open':'');
    const profileSubClass=(group:string)=>'profileSub '+(profileOpenGroup===group?'open':'closed');
    const fmtTgl=(iso:string)=>iso?new Date(iso+'T00:00:00').toLocaleDateString('id-ID',{day:'2-digit',month:'short',year:'numeric'}):'-';
    const shiftProfil:any={'Pagi':['PRODUKSI SHIFT 1','07:00 - 16:00'],'Siang':['PRODUKSI SHIFT 2','15:00 - 23:00'],'Malam':['PRODUKSI SHIFT 3','23:00 - 07:00'],'Kantor':['KANTOR','08:00 - 17:00'],'OFF':['OFF','Libur / ganti hari']};
    const labelShiftProfil=(nama:any)=>shiftProfil[nama]||[String(nama||'-').toUpperCase(),jamShift(shiftDariNama(nama))];
    const [shiftNama,shiftJam]=labelShiftProfil(shiftOrang?.name||orang?.shift);
    const tanggalBulan=(bulan:string,hari:number)=>{const [y,m]=bulan.split('-').map(Number);const maks=new Date(y,m,0).getDate();return `${bulan}-${String(Math.min(hari,maks)).padStart(2,'0')}`};
    const tanggalOffProfil=orang?[...new Set([
      ...Object.entries(rosterShifts).filter(([k,v])=>k.startsWith(orang.id+'|')&&v==='OFF').map(([k])=>k.split('|')[1]),
      ...Object.entries(attEdits).filter(([k,v]:any)=>k.startsWith(orang.id+'|')&&v?.shift==='OFF').map(([k])=>k.split('|')[1]),
    ])]:[];
    const attRowsAll=[
      ...attOrang.filter(a=>!orang||namaShiftEfektif(orang,a.date)!=='OFF').map(a=>{const rq=reqOrang.find(r=>r.date===a.date&&r.detail?.earlyClockOut);return {id:'att-'+a.id,requestDate:a.date,attDate:a.date,clock:(a.detail?.earlyClockOut?'Pulang lebih awal · clock pulang':a.type==='Masuk'?'Clock masuk':'Clock pulang')+': '+a.time,status:rq?rq.status:(a.status==='Di luar radius'||a.status==='Pulang lebih awal')?'Menunggu':'Disetujui',attachment:true,reason:a.detail?.earlyClockOut?labelPulangAwal(a.detail):a.note||'GPS + swafoto',approver:rq?labelApprover(rq):'Super Admin / jalur approval',approvedAt:a.date+' '+a.time,selfie:a.selfie,shiftNama:orang?namaShiftEfektif(orang,a.date):'',detail:a.detail}}),
      ...tanggalOffProfil.map(date=>({id:'off-'+date,requestDate:date,attDate:date,clock:'OFF — Libur / ganti hari',status:'OFF',attachment:false,reason:'Tidak dihitung telat, alpha, atau lembur',approver:'Roster / Edit Absensi',approvedAt:date,shiftNama:'OFF'})),
      ...reqOrang.filter(r=>r.kind==='Koreksi Absensi').map(r=>({id:'req-'+r.id,requestDate:r.date,attDate:r.date,clock:r.detail?.earlyClockOut?'Pulang lebih awal · clock pulang: '+r.detail.clockOut:'Koreksi absensi',status:r.status,attachment:!!r.attachment,reason:r.detail?.earlyClockOut?labelPulangAwal(r.detail):r.reason,approver:labelApprover(r),approvedAt:r.date,shiftNama:orang?namaShiftEfektif(orang,r.date):'',detail:r.detail}))]
      .filter((r,i,arr)=>arr.findIndex(x=>x.attDate===r.attDate&&x.clock===r.clock)===i)
      .sort((a,b)=>b.attDate.localeCompare(a.attDate));
    const attRows=attRowsAll.filter(r=>r.requestDate.startsWith(profAttMonth)&&(!profAttStatus.length||profAttStatus.includes(r.status)));
    const attTotalPages=Math.max(1,Math.ceil(attRows.length/profAttRows));
    const attPageRows=attRows.slice((Math.min(profAttPage,attTotalPages)-1)*profAttRows,Math.min(profAttPage,attTotalPages)*profAttRows);
    const lemburRows=lemburReq.filter(r=>r.date.startsWith(profOtMonth)&&(profOtStatus==='Semua status'||r.status===profOtStatus));
    const lemburOtomatis=attOrang.filter(a=>a.type==='Pulang'&&a.date.startsWith(profOtMonth))
      .map(a=>({a,sh:orang?shiftEfektif(orang,a.date):undefined,menit:lemburDariClockOut(orang?shiftEfektif(orang,a.date):undefined,a.time)})).filter(x=>x.menit>0)
      .sort((x,y)=>y.a.date.localeCompare(x.a.date));
    const shiftRows=reqOrang.filter(r=>r.kind==='Ganti Shift'&&r.date.startsWith(profShiftMonth)&&(profShiftStatus==='Semua status'||r.status===profShiftStatus));
    const berkasPerusahaan:any[]=[];
    const berkasRows=(profFileTab==='perusahaan'?berkasPerusahaan:profFiles.filter((f:any)=>f.empId===orang?.id))
      .filter((f:any)=>(profFileCat==='Semua kategori'||f.cat===profFileCat)&&(f.name+f.cat+f.by).toLowerCase().includes(profFileQ.toLowerCase()));
    const asetRows=profAssets.filter((a:any)=>a.empId===orang?.id&&(profAssetCat==='Semua kategori aset'||a.cat===profAssetCat)&&(a.name+a.cat+a.number).toLowerCase().includes(profAssetQ.toLowerCase()));
    const penyesuaianRows:any[]=[];
    const pindahRows=transfers.filter((t:any)=>t.empId===orang?.id)
      .filter((t:any)=>(t.tanggal+t.keDept+t.keLevel+t.keShift+(t.alasan||'')).toLowerCase().includes(profHistQ.toLowerCase()));
    const folderKosong=(judul:string,teks:string)=><div className="emptyFolder profEmpty"><svg viewBox="0 0 200 150" aria-hidden="true"><defs><linearGradient id="folderGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#35a7e8"/><stop offset="1" stopColor="#087fc4"/></linearGradient></defs><path d="M22 34a10 10 0 0 1 10-10h48l14 16h74a10 10 0 0 1 10 10v12H22z" fill="#1593d1"/><rect x="38" y="42" width="124" height="54" rx="7" fill="#eef6fb"/><path d="M12 62h176l-11 68a12 12 0 0 1-12 10H35a12 12 0 0 1-12-10z" fill="url(#folderGrad)"/></svg><b>{judul}</b><p className="muted">{teks}</p></div>;

    return <section className="card reveal profileCard"><div className="profileLayout">
    <aside className="profileSide">
      <div className="profileWho">
        <span className="profileAvatarWrap"><span className="avatar profileAvatar" aria-hidden="true"><svg viewBox="0 0 100 100"><circle cx="50" cy="34" r="19" fill="#fff"/><path d="M14 96c4-24 18-36 36-36s32 12 36 36z" fill="#fff"/></svg></span>
        <button type="button" className="profileCam" aria-label="Ubah foto profil" title="Ubah foto profil" onClick={()=>isKaryawan?go('account'):say('Foto profil karyawan diubah lewat Pengaturan akun karyawan itu sendiri (demo).')}><Icon n="camera" size={15}/></button></span>
        <h1 className="profileSideName">{orang?.name||user.name}</h1>
        <p className="muted">{orang?.position||orang?.dept||'HR & GA'}</p>
        <span className={'tag '+(resignOrang?'badTag':'ok')}>{resignOrang?'Karyawan resign':'Karyawan aktif'}</span>
        <small className="muted profileDummy">{orang?.nik||''}</small>
      </div>
      <nav className="profileNav" aria-label="Menu profil karyawan">
        <button type="button" className={profileGroupClass('umum')} aria-expanded={profileOpenGroup==='umum'} aria-controls="profile-sub-umum" onClick={()=>toggleProfileGroup('umum')}>Umum <i><Icon n="chevD" size={15}/></i></button>
        <div id="profile-sub-umum" className={profileSubClass('umum')} hidden={profileOpenGroup!=='umum'}>
          {[['pribadi','Pribadi'],['kepegawaian','Kepegawaian'],['pendidikan','Pendidikan & pengalaman'],['tambahan','Info tambahan']].map(([k,l])=>
            <button type="button" key={k} className={profileTab==='umum'&&umumTab===k?'on':''} aria-current={profileTab==='umum'&&umumTab===k?'page':undefined} onClick={()=>keUmum(k,l)}>{l}</button>)}
        </div>
        <button type="button" className={profileGroupClass('waktu')} aria-expanded={profileOpenGroup==='waktu'} aria-controls="profile-sub-waktu" onClick={()=>toggleProfileGroup('waktu')}>Manajemen waktu <i><Icon n="chevD" size={15}/></i></button>
        <div id="profile-sub-waktu" className={profileSubClass('waktu')} hidden={profileOpenGroup!=='waktu'}>
          {[['absensi','Absensi'],['cuti','Cuti'],['lembur','Lembur'],['shift','Shift']].map(([k,l])=>
            <button type="button" key={k} className={profileTab==='waktu'&&waktuTab===k?'on':''} aria-current={profileTab==='waktu'&&waktuTab===k?'page':undefined} onClick={()=>{if(profileTab!=='waktu'||waktuTab!==k)gantiSubmenu(l,()=>{setProfileTab('waktu');setWaktuTab(k);setProfileOpenGroup('waktu')})}}>{l}</button>)}
        </div>
        <button type="button" className={profileGroupClass('penggajian')} aria-expanded={profileOpenGroup==='penggajian'} aria-controls="profile-sub-penggajian" onClick={()=>toggleProfileGroup('penggajian')}>Penggajian <i><Icon n="chevD" size={15}/></i></button>
        <div id="profile-sub-penggajian" className={profileSubClass('penggajian')} hidden={profileOpenGroup!=='penggajian'}><button type="button" className={profileTab==='penggajian'?'on':''} aria-current={profileTab==='penggajian'?'page':undefined} onClick={()=>{if(profileTab!=='penggajian')gantiSubmenu('Info Penggajian',()=>{setProfileTab('penggajian');setProfileOpenGroup('penggajian')})}}>Info penggajian{isAdmin?' (terkunci)':''}</button></div>
        <button type="button" className={profileGroupClass('keuangan')} aria-expanded={profileOpenGroup==='keuangan'} aria-controls="profile-sub-keuangan" onClick={()=>toggleProfileGroup('keuangan')}>Keuangan <i><Icon n="chevD" size={15}/></i></button>
        <div id="profile-sub-keuangan" className={profileSubClass('keuangan')} hidden={profileOpenGroup!=='keuangan'}>
          {[['penggantian','Penggantian biaya'],['pinjaman','Pinjaman']].map(([k,l])=>
            <button type="button" key={k} className={profileTab==='keuangan'&&umumTab===k?'on':''} aria-current={profileTab==='keuangan'&&umumTab===k?'page':undefined} onClick={()=>{if(profileTab!=='keuangan'||umumTab!==k)gantiSubmenu(l,()=>{setProfileTab('keuangan');setUmumTab(k);setProfileOpenGroup('keuangan')})}}>{l}</button>)}
        </div>
        <button type="button" className={'profileNavMain profileNavSingle '+(profileTab==='lainnya'&&umumTab==='berkas'?'on':'')} aria-current={profileTab==='lainnya'&&umumTab==='berkas'?'page':undefined} onClick={()=>{if(profileTab!=='lainnya'||umumTab!=='berkas')gantiSubmenu('Berkas',()=>{setProfileTab('lainnya');setUmumTab('berkas');setProfileOpenGroup('')})}}>Berkas</button>
        <button type="button" className={'profileNavMain profileNavSingle '+(profileTab==='lainnya'&&umumTab==='aset'?'on':'')} aria-current={profileTab==='lainnya'&&umumTab==='aset'?'page':undefined} onClick={()=>{if(profileTab!=='lainnya'||umumTab!=='aset')gantiSubmenu('Aset',()=>{setProfileTab('lainnya');setUmumTab('aset');setProfileOpenGroup('')})}}>Aset</button>
        <button type="button" className={profileGroupClass('riwayat')} aria-expanded={profileOpenGroup==='riwayat'} aria-controls="profile-sub-riwayat" onClick={()=>toggleProfileGroup('riwayat')}>Riwayat <i><Icon n="chevD" size={15}/></i></button>
        <div id="profile-sub-riwayat" className={profileSubClass('riwayat')} hidden={profileOpenGroup!=='riwayat'}>
          {[['penyesuaian','Penyesuaian'],['pindah','Pindah'],['npp','NPP'],['teguran','Teguran']].map(([k,l])=>
            <button type="button" key={k} className={profileTab==='riwayat'&&umumTab===k?'on':''} aria-current={profileTab==='riwayat'&&umumTab===k?'page':undefined} onClick={()=>{if(profileTab!=='riwayat'||umumTab!==k)gantiSubmenu(l,()=>{setProfileTab('riwayat');setUmumTab(k);setProfileOpenGroup('riwayat')})}}>{l}</button>)}
        </div>
      </nav>
      {!isKaryawan&&<label className="profilePick">Lihat profil karyawan
        <PilihCustom value={orang?.id||''} onChange={e=>{setProfilEmpId(Number(e.target.value));setProfileTab('umum');setUmumTab('pribadi');setProfileOpenGroup('umum')}}>{emps.map(e=><option key={e.id} value={e.id}>{e.name} — {e.dept}</option>)}</PilihCustom></label>}
    </aside>
    <div className="profileMain">
    {profileTab==='umum'&&<div className="profileBody">
      {umumTab==='pribadi'&&<InfoPribadi key={profilVersi} orang={orang} user={user} isKaryawan={isKaryawan} say={say} simpanServer={server?simpanProfilServer:undefined}/>}
      {umumTab==='kepegawaian'&&<Kepegawaian key={profilVersi} orang={orang} rute={rute} say={say} bisaUbah={!isKaryawan} simpanServer={server?simpanProfilServer:undefined}/>}
      {(umumTab==='pendidikan'||umumTab==='tambahan')&&<InfoTambahanProfil key={profilVersi+umumTab} orang={orang} mode={umumTab} say={say} simpanServer={server?simpanProfilServer:undefined}/>}

    </div>}
    {profileTab==='penggajian'&&<div className="profileBody payrollProfile">
      {isAdmin?<div className="banner warn lockBanner"><b>Info penggajian terkunci untuk Admin.</b><br/>Gaji, rekening, pajak, dan BPJS hanya untuk Super Admin (dan karyawan itu sendiri lewat ESS). Admin tetap bisa input data karyawan, saldo cuti, absensi, dan jadwal.</div>
      :<InfoPenggajian key={profilVersi} orang={orang} isKaryawan={isKaryawan} say={say} go={go} simpanServer={server?simpanProfilServer:undefined}/>}
    </div>}
    {profileTab==='riwayat'&&<div className="profileBody profPage">
      <div className="profHead"><h2 className="waktuTitle">{umumTab==='pindah'?'Riwayat pindah':umumTab==='npp'?'NPP':umumTab==='teguran'?'Teguran':'Riwayat penyesuaian'}</h2>
      <button className="profGuide" onClick={()=>say('Panduan riwayat profil.')}><Icon n="help" size={17}/>Panduan</button></div>
      <div className="profCard">
      <div className="profToolbar end"><label className="profSearch"><Icon n="search" size={17}/><input value={profHistQ} onChange={e=>setProfHistQ(e.target.value)} placeholder={umumTab==='pindah'?'Cari riwayat pindah':'Cari…'}/></label></div>
      {umumTab==='penyesuaian'&&<>
        <div className="tableWrap profTableWrap"><table className="profTable"><thead><tr><th>ID transaksi <span>↕</span></th><th>Jenis <span>↕</span></th><th>Tanggal efektif <span>↕</span></th><th>Tanggal akhir <span>↕</span></th><th>Jumlah <span>↕</span></th></tr></thead><tbody>
        {penyesuaianRows.map(r=><tr key={r.id}><td>{r.id}</td><td>{r.type}</td><td>{fmtTgl(r.effective)}</td><td>{r.end}</td><td>Rp{r.amount.toLocaleString('id-ID')}</td></tr>)}
        </tbody></table></div>
        {penyesuaianRows.length===0?folderKosong('Belum ada data','Riwayat penyesuaian akan tampil di sini.')
        :<div className="pagerRow profPager"><span>Baris per halaman <PilihCustom><option>10</option><option>25</option></PilihCustom></span><span>Menampilkan 1 - {penyesuaianRows.length} dari {penyesuaianRows.length}</span><span className="profPageNav"><input className="pageInput" defaultValue="1"/> dari 1 halaman <button disabled aria-label="Halaman sebelumnya">‹</button><button disabled aria-label="Halaman berikutnya">›</button></span></div>}
      </>}
      {umumTab==='pindah'&&<>
        <div className="tableWrap profTableWrap"><table className="profTable"><thead><tr><th>Tanggal efektif <span>↕</span></th><th>Jenis pindah <span>↕</span></th><th>Item pindah</th><th>Dari</th><th>Ke</th><th>Catatan <span>↕</span></th></tr></thead><tbody>
        {pindahRows.map((t:any,i:number)=><tr key={t.id||i}><td>{fmtTgl(t.tanggal)}</td><td>Organisasi / jabatan / shift</td><td>{orang?.name}</td><td>{t.dariDept} · {t.dariLevel} · <span className={t.dariShift==='OFF'?'offText':''}>{namaShiftTampil(t.dariShift)}</span></td><td>{t.keDept} · {t.keLevel} · <span className={t.keShift==='OFF'?'offText':''}>{namaShiftTampil(t.keShift)}</span></td><td>{t.alasan||'-'}</td></tr>)}
        </tbody></table></div>
        {pindahRows.length===0&&folderKosong('Belum ada data','Data riwayat pindah akan tampil di sini.')}
      </>}
      {(umumTab==='npp'||umumTab==='teguran')&&folderKosong(umumTab==='npp'?'Belum ada NPP':'Belum ada teguran',(umumTab==='npp'?'Data NPP':'Data teguran')+' karyawan ini akan tampil di sini.')}
      </div></div>}
    {profileTab==='keuangan'&&<div className="profileBody">
      <h2 className="waktuTitle">{umumTab==='pinjaman'?'Pinjaman':'Penggantian biaya'}</h2>
      <p className="muted">{umumTab==='pinjaman'?'Pinjaman karyawan ini.':'Klaim penggantian biaya karyawan ini.'}</p>
      <div className="detailSection"><div className="detailSide"><h3>{umumTab==='pinjaman'?'Ringkasan pinjaman':'Ringkasan klaim'}</h3></div>
      <div className="detailList">{(umumTab==='pinjaman'
        ?[['Plafon pinjaman','Rp0'],['Sisa pinjaman','Rp0'],['Cicilan per bulan','Rp0'],['Status','Tidak ada pinjaman aktif']]
        :[['Klaim diajukan','0'],['Klaim disetujui','0'],['Total diganti','Rp0'],['Status','Tidak ada klaim berjalan']])
        .map(([k,v])=><div className="detailRow" key={k}><span>{k}</span><b>{v}</b></div>)}</div></div>
      <div className="row wrap"><button className="primary" onClick={()=>umumTab==='pinjaman'?request('Pinjaman'):setReqForm('Reimbursement')}>{umumTab==='pinjaman'?'Ajukan pinjaman':'Ajukan penggantian biaya'}</button></div></div>}
    {profileTab==='lainnya'&&<div className="profileBody profPage">
      {umumTab==='berkas'&&<>
        <div className="profHead"><h2 className="waktuTitle">Berkas</h2>
        <label className="primary fileBtn profAdd"><Icon n="plus" size={17}/>Tambah berkas<input type="file" hidden accept=".pdf,.jpg,.jpeg,.png,.xlsx,.xls,.docx,.doc,.csv,.txt,.ppt,.pptx" onChange={e=>{const f=e.target.files?.[0];if(f&&orang)unggahBerkasProfil(f,orang);e.target.value=''}}/></label></div>
        <div className="profTabs"><button className={profFileTab==='karyawan'?'on':''} onClick={()=>setProfFileTab('karyawan')}>Berkas karyawan</button><button className={profFileTab==='perusahaan'?'on':''} onClick={()=>setProfFileTab('perusahaan')}>Berkas perusahaan</button></div>
        <div className="profCard">
          <div className="profToolbar"><PilihCustom className="profSelect" value={profFileCat} onChange={e=>setProfFileCat(e.target.value)} aria-label="Kategori berkas"><option>Semua kategori</option><option>Dokumen karyawan</option><option>Kebijakan</option><option>Kontrak</option><option>Lainnya</option></PilihCustom>
          <label className="profSearch"><Icon n="search" size={17}/><input value={profFileQ} onChange={e=>setProfFileQ(e.target.value)} placeholder="Cari…"/></label></div>
          <div className="tableWrap profTableWrap"><table className="profTable"><thead><tr><th>Nama berkas <span>↕</span></th><th>Kategori <span>↕</span></th><th>Ditambahkan oleh</th><th></th></tr></thead><tbody>
          {berkasRows.map((f:any)=><tr key={f.id}><td>{f.name}</td><td>{f.cat}</td><td>{f.by}</td><td>{profFileTab==='karyawan'&&<span className="row"><button className="small" onClick={()=>unduhBerkasProfil(f)}>Unduh</button><button className="small danger" onClick={()=>hapusBerkasProfil(f)}>Hapus</button></span>}</td></tr>)}
          </tbody></table></div>
          {berkasRows.length===0&&folderKosong(profFileTab==='perusahaan'?'Belum ada berkas perusahaan':'Belum ada berkas karyawan',profFileTab==='perusahaan'?'Berkas perusahaan akan tampil di sini.':'Berkas yang ditambahkan ke profil ini akan tampil di sini.')}
        </div>
      </>}
      {umumTab==='aset'&&<>
        <div className="profHead"><h2 className="waktuTitle">Aset</h2><div className="row wrap">
          <button onClick={()=>say('Bantuan aset: tetapkan aset perusahaan ke karyawan, lalu catat tanggal kembali saat aset dikembalikan.')}>Bantuan <Icon n="chevD" size={15}/></button>
          <button className="primary" onClick={()=>setProfAssetForm(!profAssetForm)}>Tetapkan aset</button></div></div>
        {profAssetForm&&<form className="profCard profAssetForm" onSubmit={async e=>{e.preventDefault();const f=new FormData(e.currentTarget);const item={id:Date.now(),empId:orang?.id||0,name:String(f.get('name')),cat:String(f.get('cat')),number:String(f.get('number')),assigned:String(f.get('assigned')),returned:String(f.get('returned')||'-')};if(!await simpanRecordServer('employee_assets',String(item.id),item.empId,item))return;const next=[item,...profAssets];setProfAssets(next);if(!server)localStorage.setItem('lockin-profileAssets',JSON.stringify(next));setProfAssetForm(false);say('Aset ditetapkan ke '+(orang?.name||'karyawan')+'.')}}>
          <label>Nama aset<input name="name" required placeholder="Laptop contoh"/></label>
          <label>Kategori<PilihCustom name="cat"><option>Perangkat</option><option>Seragam</option><option>Kartu akses</option><option>Lainnya</option></PilihCustom></label>
          <label>Nomor aset<input name="number" required placeholder="AST-0001"/></label>
          <label>Tanggal ditetapkan<TanggalCustom name="assigned" defaultValue={today()} required/></label>
          <label>Tanggal kembali<TanggalCustom name="returned"/></label>
          <div className="row wrap"><button className="primary">Simpan aset</button><button type="button" onClick={()=>setProfAssetForm(false)}>Batal</button></div>
        </form>}
        <div className="profCard">
          <div className="profToolbar"><PilihCustom className="profSelect" value={profAssetCat} onChange={e=>setProfAssetCat(e.target.value)} aria-label="Kategori aset"><option>Semua kategori aset</option><option>Perangkat</option><option>Seragam</option><option>Kartu akses</option><option>Lainnya</option></PilihCustom>
          <label className="profSearch"><Icon n="search" size={17}/><input value={profAssetQ} onChange={e=>setProfAssetQ(e.target.value)} placeholder="Cari…"/></label></div>
          <div className="tableWrap profTableWrap"><table className="profTable"><thead><tr><th>Nama aset <span>↕</span></th><th>Kategori <span>↕</span></th><th>Nomor aset <span>↕</span></th><th>Tanggal ditetapkan <span>↕</span></th><th>Tanggal kembali <span>↕</span></th><th></th></tr></thead><tbody>
          {asetRows.map((a:any)=><tr key={a.id}><td>{a.name}</td><td>{a.cat}</td><td>{a.number}</td><td>{fmtTgl(a.assigned)}</td><td>{a.returned&&a.returned!=='-'?fmtTgl(a.returned):'-'}</td><td><button className="small danger" onClick={async()=>{if(!confirm('Hapus aset ini?'))return;if(!await hapusRecordServer('employee_assets',String(a.id)))return;const next=profAssets.filter((x:any)=>x.id!==a.id);setProfAssets(next);if(!server)localStorage.setItem('lockin-profileAssets',JSON.stringify(next))}}>Hapus</button></td></tr>)}
          </tbody></table></div>
          {asetRows.length===0&&folderKosong('Belum ada aset','Aset karyawan ini akan tampil di sini.')}
        </div>
      </>}
    </div>}
    {profileTab==='waktu'&&<div className="profileBody profileWaktu">
      <div className="waktuMain">
      {waktuTab==='cuti'&&<>
        <h2 className="waktuTitle">Info cuti kamu</h2>
        <p className="muted"><em>Ringkasan saldo cuti kamu</em></p>
        <div className="row wrap"><button className="outlineBtn" onClick={()=>request('Cuti')}>AJUKAN CUTI</button>
        <button className="outlineBtn" onClick={()=>request('Izin')}>AJUKAN DELEGASI</button></div>
        <div className="cutiBalance"><small>SAKIT DENGAN SURAT DOKTER</small><b>{orang?saldoCuti(orang).sisa:0}<span> hari</span></b>
        <small className="muted">Sisa saldo cuti</small><div className="cutiDots"><i className="on"/><i/><i/></div></div>
        <div className="cutiTabs"><button className="on">PENGAJUAN CUTI</button><button onClick={()=>request('Izin')}>DELEGASI</button><button onClick={()=>{setCutiTab('riwayat');go('timeoff',true)}}>CUTI TERPAKAI</button></div>
        <div className="filterRow">
          <label>Status<PilihCustom onChange={e=>say('Saringan status: '+e.target.value)}><option>-- Semua Status --</option><option>Menunggu</option><option>Disetujui</option><option>Ditolak</option></PilihCustom></label>
          <label>Bulan<PilihCustom onChange={e=>say('Saringan bulan: '+e.target.value)}><option>-- Semua --</option>{['Januari','Februari','Maret','April','Mei','Juni','Juli','Agustus','September','Oktober','November','Desember'].map(m=><option key={m}>{m}</option>)}</PilihCustom></label>
          <label>Tahun<PilihCustom onChange={e=>say('Saringan tahun: '+e.target.value)}><option>-- Semua --</option><option>2026</option><option>2027</option></PilihCustom></label>
          <label>Tampil<PilihCustom><option>10</option><option>25</option><option>50</option></PilihCustom></label>
          <label>Cari<input placeholder="Cari…" onKeyDown={e=>{if(e.key==='Enter')say('Pencarian cuti: '+(e.target as HTMLInputElement).value)}}/></label>
        </div>
        <div className="tableWrap"><table><thead><tr><th>Tanggal dibuat</th><th>Kode kebijakan</th><th>Tanggal mulai</th><th>Tanggal selesai</th><th>Kebijakan tambahan</th><th>Catatan</th><th>Status</th><th>Terpakai</th><th>Dibatalkan</th><th>Detail</th></tr></thead><tbody>
        {cutiReq.map(r=><tr key={r.id}><td>{r.date}</td><td>{r.kind.toUpperCase()}</td><td>{r.date}</td><td>{r.date}</td><td>-</td><td>{r.reason}</td><td><span className={'tag '+(r.status==='Disetujui'?'ok':r.status==='Ditolak'?'bad':'warnTag')}>{r.status}</span></td><td>{r.status==='Disetujui'?'1 hari':'-'}</td><td>-</td><td><button className="small" onClick={()=>say('Detail '+r.kind+' '+r.date+': '+r.reason+' · diteruskan ke '+labelApprover(r))}>Detail</button></td></tr>)}
        </tbody></table>{cutiReq.length===0&&<p className="emptyNote">Tidak ada data pada tabel</p>}</div>
      </>}
      {waktuTab==='absensi'&&<div className="profPage">
        <div className="profHead"><h2 className="waktuTitle">Absensi</h2><div className="row wrap">
          <button onClick={()=>say('Bantuan absensi: clock masuk/pulang wajib GPS + selfie; di luar radius masuk persetujuan.')}>Bantuan</button>
          <button onClick={()=>go('recap')}>Ke log absensi</button>
          <button className="primary" onClick={()=>request('Koreksi Absensi')}>Ajukan absensi</button></div></div>
        <div className="profCard">
        <div className="profToolbar">
          <label className="profMonth"><BulanCustom value={profAttMonth} onChange={e=>{setProfAttMonth(e.target.value);setProfAttPage(1)}} aria-label="Bulan absensi"/><Icon n="calendar" size={17}/></label>
          <div className="profStatusWrap">
            <button type="button" className={'profStatusBtn'+(profAttStatusOpen?' open':'')} onClick={()=>setProfAttStatusOpen(!profAttStatusOpen)}>{profAttStatus.length?profAttStatus.join(', '):'Semua status'}<Icon n="chevD" size={16}/></button>
            {profAttStatusOpen&&<div className="profStatusMenu">
              {[['Menunggu','Menunggu persetujuan'],['Disetujui','Disetujui'],['Ditolak','Ditolak'],['Dibatalkan','Dibatalkan'],['OFF','OFF · Libur']].map(([v,l])=>
              <label key={v}><input type="checkbox" checked={profAttStatus.includes(v)} onChange={e=>{setProfAttStatus(e.target.checked?[...profAttStatus,v]:profAttStatus.filter(x=>x!==v));setProfAttPage(1)}}/>{l}</label>)}
              {profAttStatus.length>0&&<button type="button" className="small" onClick={()=>setProfAttStatus([])}>Bersihkan</button>}
            </div>}
          </div>
        </div>
        <div className="tableWrap profTableWrap"><table className="profTable"><thead><tr>
          <th><input type="checkbox" aria-label="Pilih semua absensi" checked={attPageRows.length>0&&attPageRows.every((r:any)=>profAttSel.includes(r.id))} onChange={e=>setProfAttSel(e.target.checked?attPageRows.map((r:any)=>r.id):[])}/></th>
          <th>Tanggal pengajuan <span>↕</span></th><th>Tanggal absensi <span>↕</span></th><th>Data absensi</th><th>Shift</th><th>Status <span>↕</span></th><th></th></tr></thead><tbody>
        {attPageRows.map((r:any)=><tr key={r.id}>
          <td><input type="checkbox" aria-label="Pilih baris absensi" checked={profAttSel.includes(r.id)} onChange={e=>setProfAttSel(e.target.checked?[...profAttSel,r.id]:profAttSel.filter(x=>x!==r.id))}/></td>
          <td>{fmtTgl(r.requestDate)}</td>
          <td>{fmtTgl(r.attDate)}{r.attachment&&<><br/><button type="button" className="profLink" onClick={()=>{setProfAttDetail(r);setProfAttShowMore(false)}}>Lihat lampiran</button></>}</td>
          <td className={r.status==='OFF'?'offText':''}>{r.clock}</td>
          <td>{(()=>{const [n,j]=labelShiftProfil(r.shiftNama||shiftOrang?.name);return <><span className={r.shiftNama==='OFF'?'offText':''}>{n}</span><br/><small className="muted">{j}</small></>})()}</td>
          <td><span className={'tag '+(r.status==='OFF'?'offTag':r.status==='Disetujui'?'ok':r.status==='Ditolak'?'bad':'warnTag')}>{r.status==='Menunggu'?'Menunggu persetujuan':r.status==='OFF'?'OFF · Libur':r.status}</span></td>
          <td className="profActionCell"><button type="button" className="profActionBtn" onClick={()=>setProfAttAction(profAttAction===r.id?'':r.id)}>Aksi<Icon n="chevD" size={15}/></button>
            {profAttAction===r.id&&<div className="profActionMenu">
              <button type="button" onClick={()=>{setProfAttDetail(r);setProfAttAction('');setProfAttShowMore(false)}}>Lihat detail</button>
              {r.attachment&&<button type="button" onClick={()=>{setProfAttDetail(r);setProfAttAction('')}}>Lihat lampiran</button>}
              <button type="button" onClick={()=>{setProfAttAction('');say('Detail absensi '+fmtTgl(r.attDate)+': '+r.clock+' · '+r.status+'.')}}>Ringkasan</button>
            </div>}</td></tr>)}
        </tbody></table></div>
        {attRows.length===0&&folderKosong('Belum ada absensi','Pengajuan absensi pada periode ini akan tampil di sini.')}
        <div className="pagerRow profPager"><span>Baris per halaman <PilihCustom value={profAttRows} onChange={e=>{setProfAttRows(Number(e.target.value));setProfAttPage(1)}}><option>10</option><option>25</option><option>50</option></PilihCustom></span>
        <span>Menampilkan {attRows.length?(Math.min(profAttPage,attTotalPages)-1)*profAttRows+1:0} - {Math.min(attRows.length,Math.min(profAttPage,attTotalPages)*profAttRows)} dari {attRows.length}</span>
        <span className="profPageNav"><input className="pageInput" value={Math.min(profAttPage,attTotalPages)} onChange={e=>setProfAttPage(Math.max(1,Math.min(attTotalPages,Number(e.target.value)||1)))}/> dari {attTotalPages} halaman
        <button disabled={profAttPage<=1} onClick={()=>setProfAttPage(profAttPage-1)} aria-label="Halaman sebelumnya">‹</button>
        <button disabled={profAttPage>=attTotalPages} onClick={()=>setProfAttPage(profAttPage+1)} aria-label="Halaman berikutnya">›</button></span></div>
        </div>
        <button className="primary profClockBtn" onClick={()=>go('attendance')}>Clock masuk / pulang (GPS + selfie)</button>
      </div>}
      {waktuTab==='lembur'&&<div className="profPage">
        <div className="profHead"><h2 className="waktuTitle">Pengajuan lembur</h2><div className="row wrap">
          <button onClick={()=>say('Bantuan lembur: ajukan sebelum lembur, diteruskan sesuai jalur approval jabatan.')}>Bantuan</button>
          <button className="primary" onClick={()=>request('Lembur')}>Ajukan izin lembur</button></div></div>
        <p className="muted">Durasi lembur otomatis dari clock out yang kamu input sendiri setelah jam pulang shift efektif tanggal itu. Tanggal <b className="offText">OFF</b> tidak menghasilkan lembur. Admin tidak menginput durasi lembur.</p>
        <div className="profCard">
        <div className="profToolbar">
          <label className="profMonth"><BulanCustom value={profOtMonth} onChange={e=>setProfOtMonth(e.target.value)} aria-label="Bulan lembur"/><Icon n="calendar" size={17}/></label>
          <PilihCustom className="profSelect" value={profOtStatus} onChange={e=>setProfOtStatus(e.target.value)} aria-label="Status lembur"><option>Semua status</option><option>Menunggu</option><option>Disetujui</option><option>Ditolak</option><option>Dibatalkan</option></PilihCustom>
          <button className="iconBtn profExport" aria-label="Ekspor lembur" onClick={()=>exportExcel('lembur-profil.xlsx',[['Tanggal','Clock out','Durasi lembur','Sumber'],...lemburOtomatis.map(x=>[x.a.date,x.a.time,formatDurasiMenit(x.menit),'Otomatis clock out'])])}><Icon n="external" size={18}/></button>
        </div>
        <div className="tableWrap profTableWrap"><table className="profTable"><thead><tr><th>Tanggal lembur</th><th>Jam pulang shift</th><th>Clock out kamu</th><th>Durasi lembur</th><th>Sumber</th></tr></thead><tbody>
        {lemburOtomatis.map(x=><tr key={x.a.id}><td>{fmtTgl(x.a.date)}</td><td>{x.sh?.end||'-'}</td><td><b>{x.a.time}</b></td><td><b>{formatDurasiMenit(x.menit)}</b></td><td><span className="tag ok">Otomatis clock out</span></td></tr>)}
        </tbody></table></div>
        {lemburOtomatis.length===0&&folderKosong('Belum ada lembur','Lembur muncul otomatis setelah kamu clock out melewati jam pulang shift.')}
        {lemburRows.length>0&&<><h3>Pengajuan izin lembur</h3><div className="tableWrap profTableWrap"><table className="profTable"><thead><tr><th>Tanggal</th><th>Alasan</th><th>Status</th></tr></thead><tbody>
        {lemburRows.map(r=><tr key={r.id}><td>{fmtTgl(r.date)}</td><td>{r.reason}</td><td><span className={'tag '+(r.status==='Disetujui'?'ok':r.status==='Ditolak'?'bad':'warnTag')}>{r.status==='Menunggu'?'Menunggu persetujuan':r.status}</span></td></tr>)}
        </tbody></table></div></>}
        </div>
      </div>}
      {waktuTab==='shift'&&<div className="profPage">
        <div className="profHead"><h2 className="waktuTitle">Shift</h2><div className="row wrap">
          <button onClick={()=>say('Bantuan shift: pengajuan ganti shift diteruskan sesuai jalur approval jabatan.')}>Bantuan</button>
          <button className="primary" onClick={()=>request('Ganti Shift')}>Ajukan ganti shift</button></div></div>
        <div className="profCard">
        <div className="profToolbar">
          <label className="profMonth"><BulanCustom value={profShiftMonth} onChange={e=>setProfShiftMonth(e.target.value)} aria-label="Bulan shift"/><Icon n="calendar" size={17}/></label>
          <PilihCustom className="profSelect" value={profShiftStatus} onChange={e=>setProfShiftStatus(e.target.value)} aria-label="Status shift"><option>Semua status</option><option>Menunggu</option><option>Disetujui</option><option>Ditolak</option><option>Dibatalkan</option></PilihCustom>
        </div>
        <div className="tableWrap profTableWrap"><table className="profTable"><thead><tr><th><input type="checkbox" aria-label="Pilih semua shift"/></th><th>Tanggal pengajuan <span>↕</span></th><th>Tanggal ganti shift <span>↕</span></th><th>Shift saat ini</th><th>Shift baru</th><th>Status <span>↕</span></th></tr></thead><tbody>
        {shiftRows.map(r=>{const lama=labelShiftProfil(r.detail?.shiftLama||orang?.shift);const baru=labelShiftProfil(r.detail?.shiftBaru);return <tr key={r.id}><td><input type="checkbox" aria-label="Pilih baris shift"/></td><td>{fmtTgl(r.date)}</td><td>{fmtTgl(r.date)}<br/><small className="muted">{r.reason}</small></td><td><span className={r.detail?.shiftLama==='OFF'?'offText':''}>{lama[0]}</span><br/><small className="muted">{lama[1]}</small></td><td><span className={r.detail?.shiftBaru==='OFF'?'offText':''}>{baru[0]}</span><br/><small className="muted">{baru[1]}</small></td><td><span className={'tag '+(r.status==='Disetujui'?'ok':r.status==='Ditolak'?'bad':'warnTag')}>{r.status==='Menunggu'?'Menunggu persetujuan':r.status}</span></td></tr>})}
        </tbody></table></div>
        {shiftRows.length===0&&folderKosong('Pengajuan shift','Pengajuan ganti shift kamu akan tampil di sini.')}
        </div>
        {!isKaryawan&&<button className="primary profClockBtn" onClick={()=>go('shift')}>Atur shift & jadwal</button>}
      </div>}
      </div>
    </div>}
    </div></div>
    {profAttDetail&&(()=>{const idx=attRows.findIndex((r:any)=>r.id===profAttDetail.id);const prev=idx>0?attRows[idx-1]:null;const next=idx>=0&&idx<attRows.length-1?attRows[idx+1]:null;
      const unduh=()=>{const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="720" height="960"><rect width="720" height="960" fill="#e8f2fb"/><circle cx="360" cy="330" r="130" fill="#f2c9a4"/><path d="M150 960c20-230 105-340 210-340s190 110 210 340z" fill="#12365d"/><text x="360" y="900" text-anchor="middle" font-family="Arial" font-size="34" fill="white">SELFIE DUMMY LOCKIN</text></svg>`;
        const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([svg],{type:'image/svg+xml'}));a.download='lampiran-absensi.svg';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)};
      return <div className="attDetailOverlay" role="dialog" aria-modal="true" aria-label="Detail pengajuan absensi">
      <div className="attDetailTop"><div><b>Pengajuan absensi - {fmtTgl(profAttDetail.attDate)}</b><span className={'tag '+(profAttDetail.status==='Disetujui'?'ok':profAttDetail.status==='Ditolak'?'bad':'warnTag')}>{profAttDetail.status}</span></div>
      <div className="row"><button className="iconBtn" disabled={!prev} onClick={()=>prev&&setProfAttDetail(prev)} aria-label="Pengajuan sebelumnya"><Icon n="chevL" size={19}/></button>
      <button className="iconBtn" disabled={!next} onClick={()=>next&&setProfAttDetail(next)} aria-label="Pengajuan berikutnya"><Icon n="chevR" size={19}/></button>
      <button className="iconBtn" onClick={()=>setProfAttDetail(null)} aria-label="Tutup detail"><Icon n="x" size={19}/></button></div></div>
      <div className="attDetailBody">
        <div className="attFileCard">
          <div className="attFileHead"><span>1 dari 1 berkas</span><button className="iconBtn" onClick={unduh} aria-label="Unduh lampiran"><Icon n="external" size={18}/></button></div>
          <div className="attSelfieDummy" aria-label="Lampiran swafoto absensi">
            {profAttDetail.selfie?<img src={profAttDetail.selfie} alt="Swafoto absensi"/>
            :<svg viewBox="0 0 520 700" role="img" aria-label="Ilustrasi swafoto"><rect width="520" height="700" fill="#eef5f8"/><rect x="0" y="0" width="520" height="150" fill="#d8e6ee"/><path d="M0 150h520M70 0l70 150M210 0l45 150M350 0l-35 150M470 0l-80 150" stroke="#b9cbd8" strokeWidth="8"/><rect x="38" y="300" width="120" height="190" rx="8" fill="#cfe3d6"/><rect x="370" y="285" width="112" height="205" rx="8" fill="#e7ddc8"/><circle cx="260" cy="285" r="92" fill="#f0c39b"/><path d="M168 270c0-82 42-128 92-128s92 46 92 128c-24-58-52-82-92-82s-68 24-92 82z" fill="#263746"/><path d="M105 700c12-150 72-225 155-225s143 75 155 225z" fill="#12365d"/><path d="M215 475l45 58 45-58-45-24z" fill="#fff"/><circle cx="260" cy="565" r="17" fill="#2196f3"/><text x="260" y="625" textAnchor="middle" fill="#fff" fontFamily="Arial" fontWeight="700" fontSize="25">Lockin</text></svg>}
          </div>
        </div>
        <aside className="attDetailSide">
          {[['Tanggal pengajuan',fmtTgl(profAttDetail.requestDate)],['Tanggal absensi',fmtTgl(profAttDetail.attDate)],['Shift',<>{shiftNama}<br/><small className="muted">{shiftJam}</small></>],['Data absensi',profAttDetail.clock],['Alasan',profAttDetail.reason]].map(([k,v]:any)=>
          <div className="attDetailRow" key={k}><span>{k}</span><b>{v}</b></div>)}
          <div className="attDetailRow"><span>Status pengajuan</span><div>
            <b className="attApprovedBy"><span className="attCheck"><Icon n="check" size={14}/></span>{profAttDetail.status==='Disetujui'?'Disetujui oleh':'Diteruskan ke'} {profAttDetail.approver}</b>
            <small className="muted">{fmtTgl(String(profAttDetail.approvedAt).slice(0,10))} pukul {String(profAttDetail.approvedAt).slice(11,16)}</small>
            {profAttShowMore&&<p className="muted">GPS dan swafoto tercatat untuk audit.</p>}
            <button type="button" className="profLink" onClick={()=>setProfAttShowMore(!profAttShowMore)}>{profAttShowMore?'Tampilkan lebih sedikit':'Tampilkan lebih banyak'}</button>
          </div></div>
        </aside>
      </div>
      <div className="attDetailFoot"><span className="muted">Lampiran absensi</span><div className="row">
        <button disabled><Icon n="check" size={16}/>{profAttDetail.status}</button>
        <button disabled={!next} onClick={()=>next&&setProfAttDetail(next)}>Pengajuan berikutnya</button></div></div>
    </div>})()}
    </section>})()}

  {view==='payroll'&&<div className="payrollWrap">
    <section className="card reveal payrollHead">
      <div className="breadcrumb" aria-label="Lokasi menu"><span>Penggajian</span><Icon n="chevR" size={14}/><b>Proses Penggajian</b>{payrollTab==='laporan'&&<><Icon n="chevR" size={14}/><span>Laporan</span><Icon n="chevR" size={14}/><b>{payrollReport==='lembur'?'Lembur':payrollReport==='gaji'?'Rincian Gaji':'Absensi'}</b></>}</div>
      <div className="headRow"><div><h1 className="pageTitle">{isKaryawan?'Penggajian Saya':'Proses Penggajian'}</h1>
      <p className="muted">{isAdmin?'Admin dapat membuka Laporan Absensi dan Lembur untuk input dan pengecekan jam. Rincian Gaji, nominal gaji, pembayaran lembur, rekening, pajak, dan BPJS tetap terkunci.':isKaryawan?'Slip gaji, laporan absensi, lembur, dan rincian gaji dirimu sendiri (ESS).':'Proses penggajian, lalu Laporan → Absensi (60 kolom), Lembur (41 kolom), atau Rincian Gaji (21 kolom).'}</p></div></div>
      <div className="payrollTabs" role="tablist" aria-label="Menu proses penggajian">
        <button role="tab" aria-selected={payrollTab==='proses'} className={payrollTab==='proses'?'on':''} onClick={()=>{if(payrollTab!=='proses')gantiSubmenu(isKaryawan?'Slip Gaji':'Proses Penggajian',()=>setPayrollTab('proses'))}}><Icon n="pay" size={17}/>{isKaryawan?'Slip Gaji':'Proses Penggajian'}</button>
        <button role="tab" aria-selected={payrollTab==='laporan'} className={payrollTab==='laporan'?'on':''} onClick={()=>{if(payrollTab!=='laporan')gantiSubmenu('Laporan Penggajian',()=>setPayrollTab('laporan'))}}><Icon n="report" size={17}/>Laporan</button>
      </div>
      {payrollTab==='laporan'&&<div className="reportMenu" aria-label="Pilihan laporan">
        <button className={payrollReport==='absensi'?'on':''} onClick={()=>{if(payrollReport!=='absensi')gantiSubmenu('Laporan Absensi',()=>setPayrollReport('absensi'))}}><Icon n="clock" size={18}/><span><b>Absensi</b><small>Attendance Simplify · 60 kolom · ekspor ke Inbox</small></span></button>
        <button className={payrollReport==='lembur'?'on':''} onClick={()=>{if(payrollReport!=='lembur')gantiSubmenu('Laporan Lembur',()=>setPayrollReport('lembur'))}}><Icon n="chart" size={18}/><span><b>Lembur</b><small>Overtime Report · 41 kolom · ekspor ke Inbox</small></span></button>
        <button className={payrollReport==='gaji'?'on':''} onClick={()=>{if(payrollReport!=='gaji')gantiSubmenu('Rincian Gaji',()=>setPayrollReport('gaji'))}}><Icon n="pay" size={18}/><span><b>Rincian Gaji</b><small>{isAdmin?'Salary Detail · 21 kolom · terkunci untuk Admin':isKaryawan?'Salary Detail · 21 kolom · baris sendiri':'Salary Detail · 21 kolom · ekspor ke Inbox'}</small></span><em className="newTag">{isAdmin?'Terkunci':'Baru'}</em></button>
        <button onClick={()=>go('timeoff')}><Icon n="calendar" size={18}/><span><b>Cuti</b><small>Pengajuan, transaksi, dan saldo cuti</small></span></button>
      </div>}
    </section>
    {payrollTab==='laporan'&&(payrollReport==='lembur'?laporanLembur:payrollReport==='gaji'?laporanGaji:laporanAbsensi)}
    {payrollTab==='proses'&&isAdmin&&<section className="card reveal lockCard"><div className="lockIcon"><Icon n="eye" size={30}/></div>
      <h1 className="pageTitle">Gaji & Pajak Khusus Super Admin</h1>
      <p className="muted">Akses Admin sama seperti Super Admin untuk input data — karyawan baru, saldo cuti, absensi, jadwal — <b>kecuali informasi gaji dan pajak</b>. Nominal, potongan, dan PPh tidak ditampilkan untuk akun Admin.</p>
      <div className="row wrap"><button className="primary" onClick={()=>gantiSubmenu('Laporan Absensi',()=>{setPayrollReport('absensi');setPayrollTab('laporan')})}>Buka Laporan Absensi</button><button onClick={()=>gantiSubmenu('Laporan Lembur',()=>{setPayrollReport('lembur');setPayrollTab('laporan')})}>Buka Laporan Lembur</button><button onClick={()=>gantiSubmenu('Rincian Gaji',()=>{setPayrollReport('gaji');setPayrollTab('laporan')})}>Rincian Gaji (terkunci)</button><button onClick={()=>go('employees')}>Input data karyawan</button></div></section>}
    {payrollTab==='proses'&&!isAdmin&&(()=>{const rows=barisGaji.map(r=>({id:r.employeeId,name:r.name,pokok:r.basicSalary,
        tunjanganProfesi:r.allowances[0]||0,tunjanganPosisi:r.allowances[1]||0,
        tunjangan:r.totalAllowance,lembur:r.allowances[2]||0,potonganTelat:r.deductions[0]||0,
        bpjsJp:r.deductions[2]||0,bpjsKes:r.deductions[3]||0,bpjsJht:r.deductions[4]||0,
        // Snapshot impor lama tidak menyimpan iuran perusahaan: hitung 4%
        // dari gaji pokok (plafon Rp12 jt) untuk informasi slip.
        bpjsKesPerusahaan:r.bpjsKesPerusahaan??Math.round(Math.min(Math.max(0,r.basicSalary||0),12000000)*0.04),
        bpjs:(r.deductions[2]||0)+(r.deductions[3]||0)+(r.deductions[4]||0),pajak:r.deductions[5]||0,
        potongan:r.totalDeduction,bersih:r.takeHomePay}));
      const barisSlip=(label:string,nilai:number,kelas='')=><div className={'slipRow '+kelas}><span>{label}</span><b>{rp(nilai)}</b></div>;
      return <section className="card reveal"><div className="headRow"><div><h1 className="pageTitle">{isKaryawan?'Slip Gaji Saya':'Penggajian & Pajak'}</h1><p className="muted">{isKaryawan?'ESS: hanya slip gaji dirimu sendiri. ':'Super Admin: semua karyawan. '}Potongan telat dihitung dari awal shift, lembur dari clock out user, dan <b>BPJS terhitung otomatis hanya dari gaji pokok</b> (tunjangan tidak masuk dasar). BPJS Kesehatan karyawan 1% memotong gaji; perusahaan 4% tampil sebagai informasi dan tidak memotong gaji. Simulasi — bukan hitungan resmi.</p></div>
      <button className="primary" onClick={()=>exportExcel('penggajian-lockin.xlsx',[['Nama','Gaji pokok','Tunjangan+lembur','Potongan telat','BPJS Kesehatan karyawan 1% gaji pokok','BPJS Kesehatan perusahaan 4% gaji pokok (informasi, tidak memotong gaji)','JHT karyawan 2% gaji pokok','Jaminan Pensiun karyawan 1% gaji pokok','Total BPJS karyawan','PPh 21','Total potongan','Gaji bersih'],...rows.map((r:any)=>[r.name,String(r.pokok),String(r.tunjangan),String(r.potonganTelat),String(r.bpjsKes),String(r.bpjsKesPerusahaan),String(r.bpjsJht),String(r.bpjsJp),String(r.bpjs),String(r.pajak),String(r.potongan),String(r.bersih)])])}>Ekspor Excel</button></div>
      {isKaryawan?<div className="slipList">{rows.map((r:any)=><article className="slipCard" key={r.id}>
        <div className="slipHead"><div><b>{r.name}</b><small>{r.id} · Periode {gajiPeriod}</small></div>
          <div className="slipNet"><small>Gaji bersih</small><b>{rp(r.bersih)}</b></div></div>
        <h3>Pendapatan</h3>
        {barisSlip('Gaji pokok',r.pokok)}
        {barisSlip('Tunjangan Profesi',r.tunjanganProfesi)}
        {barisSlip('Tunjangan Posisi',r.tunjanganPosisi)}
        {barisSlip('Lembur',r.lembur)}
        {barisSlip('Total pendapatan',r.pokok+r.tunjangan,'total')}
        <h3>Potongan karyawan</h3>
        {barisSlip('Potongan keterlambatan',r.potonganTelat)}
        {barisSlip('BPJS Kesehatan karyawan (1% gaji pokok)',r.bpjsKes)}
        {barisSlip('JHT karyawan (2% gaji pokok)',r.bpjsJht)}
        {barisSlip('Jaminan Pensiun karyawan (1% gaji pokok)',r.bpjsJp)}
        {barisSlip('PPh 21',r.pajak)}
        {barisSlip('Total potongan',r.potongan,'total')}
        <h3>Iuran perusahaan</h3>
        {barisSlip('BPJS Kesehatan perusahaan (4% gaji pokok)',r.bpjsKesPerusahaan,'info')}
        <p className="muted slipNote">Iuran perusahaan hanya informasi dan <b>tidak memotong gaji bersih</b>. Dasar BPJS hanya gaji pokok; tunjangan tidak dihitung. Dasar BPJS Kesehatan dibatasi plafon Rp12.000.000.</p>
      </article>)}
      {rows.length===0&&<p className="emptyNote">Belum ada data penggajian periode ini.</p>}</div>
      :<div className="tableWrap"><table><thead><tr><th>Nama</th><th>Gaji pokok</th><th>Tunjangan + lembur</th><th>Potongan telat</th><th>BPJS dari gaji pokok</th><th>PPh 21</th><th>Total potongan</th><th>Gaji bersih</th></tr></thead><tbody>
      {rows.map((r:any)=><tr key={r.id}><td><b>{r.name}</b><small className="cellSub">{r.id}</small></td><td>{rp(r.pokok)}</td><td>{rp(r.tunjangan)}<small className="cellSub">lembur {rp(r.lembur)}</small></td><td>{rp(r.potonganTelat)}</td><td><b>{rp(r.bpjs)}</b><small className="cellSub">Kesehatan karyawan 1%: {rp(r.bpjsKes)}</small><small className="cellSub">Kesehatan perusahaan 4%: {rp(r.bpjsKesPerusahaan)} (info)</small><small className="cellSub">JHT 2%: {rp(r.bpjsJht)} · Pensiun 1%: {rp(r.bpjsJp)}</small></td><td>{rp(r.pajak)}</td><td>{rp(r.potongan)}</td><td><b>{rp(r.bersih)}</b></td></tr>)}
      {rows.length===0&&<tr><td colSpan={8}><p className="emptyNote">Belum ada data penggajian periode ini.</p></td></tr>}
      </tbody></table></div>}</section>})()}
  </div>}


  {view==='account'&&<section className="card reveal"><h1 className="pageTitle">Pengaturan Akun</h1>
    <div className="accountGrid">
      <div className="accountCol">
        <h3>Foto profil</h3>
        <div className="profileHead"><Avatar user={user} cls="xl"/><div><b>{user.name}</b><p className="muted">{user.role}<br/>{user.email||'—'}</p></div></div>
        <div className="row wrap">
          <label className="fileBtn primaryFile">Unggah foto profil<input type="file" accept="image/*" hidden onChange={e=>{const f=e.target.files?.[0];if(f)kompresFoto(f,256,d=>simpanFotoProfil(d))}}/></label>
          {user.photo&&<button className="danger" onClick={()=>simpanFotoProfil('')}>Hapus foto</button>}
        </div>
        <p className="muted">Foto dipotong persegi & dikompres otomatis. Tampil di bilah atas, panel akun, dan profil.</p>
        <h3 className="appsTitle">Data akun</h3>
        <form className="formGrid" onSubmit={async e=>{e.preventDefault();const f=new FormData(e.currentTarget);const name=String(f.get('name')).trim();if(!name)return say('Nama wajib diisi.');
          if(server){try{await api('/api/auth/profile',token,{method:'PUT',body:JSON.stringify({name})})}catch(err){return gagal(err)}}
          setUser({...user,name});say('Nama akun tersimpan.');}}>
          <label>Nama<input name="name" defaultValue={user.name} required/></label>
          <label>Email<input value={user.email||''} disabled/></label>
          <label>Akses<input value={user.role} disabled/></label>
          {saya&&<label>Jabatan · Departemen<input value={`${saya.level} · ${saya.dept}`} disabled/></label>}
          <button className="primary">Simpan data akun</button>
        </form>
      </div>
      <div className="accountCol">
        <h3>Kata sandi</h3>
        <div className="kv"><span>Kata sandi saat ini</span><b>••••••••</b></div>
        <div className="kv"><span>Terakhir diubah</span><b>{user.passwordChangedAt?new Date(user.passwordChangedAt).toLocaleDateString('id-ID',{day:'numeric',month:'long',year:'numeric'}):'Belum pernah diubah'}</b></div>
        <form className="formGrid" onSubmit={async e=>{e.preventDefault();const f=new FormData(e.currentTarget);
          const saatIni=String(f.get('saatIni')),baru=String(f.get('baru')),konfirmasi=String(f.get('konfirmasi'));
          if(baru.length<8){tandaiSalahForm(e.currentTarget,'baru','Kata sandi baru minimal 8 karakter.');return say('Kata sandi baru minimal 8 karakter.');}
          if(baru!==konfirmasi){tandaiSalahForm(e.currentTarget,'konfirmasi','Konfirmasi kata sandi baru tidak sama.');return say('Konfirmasi kata sandi baru tidak sama.');}
          if(server){try{const j=await api('/api/auth/change-password',token,{method:'POST',body:JSON.stringify({current_password:saatIni,new_password:baru})});
            if(j.token){setToken(j.token);localStorage.setItem('lockin-token',j.token)}setUser({...user,passwordChangedAt:j.password_changed_at});}catch(err){return gagal(err)}}
          else{const akunSaya=akunLogin.find((a:any)=>a.email===user.email||a.employee_id===user.employeeId);
            if(!akunSaya||akunSaya.passwordHash!==await hashDemo(saatIni)){tandaiSalahForm(e.currentTarget,'saatIni','Kata sandi saat ini salah.');return say('Kata sandi saat ini salah.');}
            const hashBaru=await hashDemo(baru);cabutBrowserDipercayaLokal();setAkunLogin(akunLogin.map((a:any)=>a.id===akunSaya.id?{...a,passwordHash:hashBaru,password_changed_at:new Date().toISOString()}:a));
            setUser({...user,passwordChangedAt:new Date().toISOString()});}
          (e.target as HTMLFormElement).reset();say('Kata sandi berhasil diganti.');}}>
          <label>Kata sandi saat ini<input name="saatIni" type="password" autoComplete="current-password" required/></label>
          <label>Kata sandi baru<input name="baru" type="password" autoComplete="new-password" minLength={8} required placeholder="Minimal 8 karakter"/></label>
          <label>Konfirmasi kata sandi baru<input name="konfirmasi" type="password" autoComplete="new-password" minLength={8} required/></label>
          <button className="primary">Ganti kata sandi</button>
        </form>
        <h3 className="appsTitle">Slip gaji</h3>
        {isAdmin?<div className="banner warn">Informasi gaji & pajak khusus Super Admin — slip gaji tidak ditampilkan untuk Admin.</div>
        :<><p className="muted">{isKaryawan?'Slip gaji dirimu sendiri (ESS), simulasi.':'Penggajian & pajak semua karyawan, simulasi.'}</p>
          <button className="primary" onClick={()=>go('payroll')}>{isKaryawan?'Lihat slip gaji saya':'Lihat penggajian & pajak'}</button></>}
        <h3 className="appsTitle">Sesi</h3>
        <p className="muted">Mode: {modeLabel} · {settings.company}</p>
        <p className="muted">OTP email browser baru: <b>{settings.otpEmailEnabled!==false?'Aktif':'Nonaktif'}</b>. Browser yang dipercaya berlaku 30 hari.</p>
        <div className="row wrap"><button type="button" className="danger" onClick={async()=>{
          if(!confirm('Cabut browser dipercaya akun Anda? Login berikutnya wajib OTP email.'))return;
          try{if(server){const j=await api('/api/auth/trusted-browsers/revoke',token,{method:'POST',body:'{}'});say(j.message)}
            else{cabutBrowserDipercayaLokal();say('Browser dipercaya demo lokal sudah dicabut. Login berikutnya wajib OTP demo.')}}
          catch(err){gagal(err)}}}>Cabut browser dipercaya</button></div>
        <button onClick={keluar}><Icon n="logout" size={17}/> Keluar</button>
      </div>
    </div>
  </section>}

  {view==='company'&&<section className="card reveal">
    <div className="companyHead"><img className="companyLogo" src="logo.svg" alt="Logo Jumpwin"/>
      <div><h1 className="pageTitle">Info Perusahaan</h1><p className="muted">{settings.company} · {settings.industry}</p>
      <span className="tag ok">Kuota karyawan: Unlimited ∞</span></div></div>
    <div className="grid3">
      <div className="stat"><span>Kuota karyawan</span><b>Unlimited ∞</b></div>
      <div className="stat"><span>Karyawan terdaftar</span><b>{totalEmp}</b></div>
      <div className="stat"><span>Sisa kuota</span><b>Tanpa batas</b></div>
    </div>
    <div className="quotaBar" aria-label="Kuota unlimited"><i/></div>
    <p className="muted">Kosong berarti belum diisi. Super Admin mengisi NPWP, alamat, dan tanda tangan perusahaan di sini.</p>
    <div className="accountGrid">
      <form className="formGrid" onSubmit={e=>{e.preventDefault();if(!isSuper)return say('Hanya Super Admin yang bisa mengubah info perusahaan.');
        const f=new FormData(e.currentTarget);
        simpanInfoPerusahaan({...settings,company:String(f.get('company')),industry:String(f.get('industry')),company_email:String(f.get('company_email')),company_phone:String(f.get('company_phone')),address:String(f.get('address')),npwp:String(f.get('npwp'))});}}>
        <fieldset disabled={!isSuper} className="settingsFields">
        <label>Nama perusahaan<input name="company" defaultValue={settings.company} required/></label>
        <label>Industri<input name="industry" defaultValue={settings.industry}/></label>
        <label>Email perusahaan<input name="company_email" type="email" defaultValue={settings.company_email} required/></label>
        <label>Telepon<input name="company_phone" defaultValue={settings.company_phone}/></label>
        <label>Alamat<textarea name="address" defaultValue={settings.address}/></label>
        <label>NPWP<input name="npwp" defaultValue={settings.npwp}/></label>
        </fieldset>
        {isSuper?<button className="primary">Simpan info perusahaan</button>:<p className="muted">Hanya Super Admin yang bisa mengubah info perusahaan.</p>}
      </form>
      <div>
        <h3>Tanda tangan perusahaan</h3>
        <div className="signatureBox">{settings.signature?<img src={settings.signature} alt="Tanda tangan perusahaan"/>:<span>Tanda tangan belum diunggah<br/><small>unggah tanda tangan perusahaan</small></span>}</div>
        {isSuper&&<div className="row wrap">
          <label className="fileBtn">Unggah tanda tangan<input type="file" accept="image/*" hidden onChange={e=>{const f=e.target.files?.[0];if(!f)return;const img=new Image();img.onload=()=>{const c=document.createElement('canvas');const w=Math.min(640,img.width);c.width=w;c.height=Math.round(w*img.height/img.width);const ctx=c.getContext('2d');if(ctx){ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(img,0,0,c.width,c.height)}simpanInfoPerusahaan({...settings,signature:c.toDataURL('image/jpeg',0.85)})};img.src=URL.createObjectURL(f)}}/></label>
          {settings.signature&&<button className="danger" onClick={()=>simpanInfoPerusahaan({...settings,signature:''})}>Hapus tanda tangan</button>}
        </div>}
        <h3 className="appsTitle">Lokasi & radius GPS kantor</h3>
        <PetaRadius lat={settings.lat} lng={settings.lng} radius={settings.radius} gps={gpsTerkini} height={300}
          editable={isSuper} onPick={(la,ln)=>simpanInfoPerusahaan({...settings,lat:la,lng:ln})}/>
        <p className="muted">Koordinat {settings.lat.toFixed(5)}, {settings.lng.toFixed(5)} · radius absensi {settings.radius} m{isSuper?' · klik peta untuk memindah titik kantor':''}</p>
      </div>
    </div>
    <h3>Master organisasi, jabatan & level</h3>
    <p className="muted">Master ini dipakai pilihan departemen dan referensi jabatan/level. Jalur approval tetap memakai 4 level terkunci Operator/Staf/Pemimpin/Manajer sampai HR memutuskan pemetaan level lain.</p>
    {!isKaryawan&&<form className="row wrap" onSubmit={async e=>{e.preventDefault();const f=new FormData(e.currentTarget);
      const item={id:Date.now(),kind:String(f.get('kind')),name:String(f.get('name')).trim()};
      if(!item.name)return say('Nama master wajib diisi.');
      if(masterItems.some((x:any)=>x.kind===item.kind&&x.name.toLowerCase()===item.name.toLowerCase()))return say('Master itu sudah ada.');
      if(!await simpanRecordServer('master_items',String(item.id),null,item))return;
      setMasterItems([...masterItems,item]);(e.target as HTMLFormElement).reset();say('Master '+item.name+' ditambahkan.');}}>
      <PilihCustom name="kind"><option value="organisasi">Organisasi / departemen</option><option value="jabatan">Jabatan (job position)</option><option value="level">Level jabatan</option></PilihCustom>
      <input name="name" required placeholder="Nama master"/>
      <button className="primary">Tambah master</button></form>}
    <div className="grid3">
      {[['organisasi','Organisasi / departemen',deptOptions],['jabatan','Jabatan',[...new Set([...masterItems.filter((x:any)=>x.kind==='jabatan').map((x:any)=>x.name),...emps.map(e=>e.position).filter(Boolean)])]],['level','Level jabatan',[...new Set(['Operator','Staf','Pemimpin','Manajer',...masterItems.filter((x:any)=>x.kind==='level').map((x:any)=>x.name)])]]].map(([kind,label,items]:any)=>
      <div key={kind} className="stat masterBox"><span>{label}</span>
        {(items as string[]).map((name:string)=>{const rec=masterItems.find((x:any)=>x.kind===kind&&x.name===name);
          return <p key={name} className="row masterRow"><span>{name}</span>{rec&&!isKaryawan&&<button className="small danger" onClick={async()=>{if(!confirm('Hapus master '+name+'? Data karyawan lama tidak berubah.'))return;if(!await hapusRecordServer('master_items',String(rec.id)))return;setMasterItems(masterItems.filter((x:any)=>x.id!==rec.id))}}>Hapus</button>}</p>})}
      </div>)}
    </div>
  </section>}

  {view==='settings'&&<section className="card reveal"><h1 className="pageTitle">Pengaturan{settingsTab==='akun'?' · Akun Login & Aktivasi':settingsTab==='approval'?' · Jalur Approval':settingsTab==='akses'?' · 3 Akses Lockin':' · Umum & GPS'}</h1>
    {!isSuper&&<div className="banner warn">Pengaturan perusahaan & jalur approval hanya diubah Super Admin. {isAdmin?'Admin tetap bisa input karyawan, saldo cuti, absensi, dan jadwal.':''}</div>}
    {settingsTab==='umum'&&<><form className="formGrid" onSubmit={async e=>{e.preventDefault();if(!isSuper)return say('Hanya Super Admin yang bisa mengubah pengaturan.');const f=new FormData(e.currentTarget);const baru={...settings,company:String(f.get('company')),lat:Number(f.get('lat')),lng:Number(f.get('lng')),radius:Number(f.get('radius')),gpsAccuracyMax:Number(f.get('gpsAccuracyMax')),radiusStrict:f.get('radiusStrict')==='on',selfie:f.get('selfie')==='on',gps:f.get('gps')==='on',toleransiTelatMenit:Math.min(240,Math.max(0,Math.round(Number(f.get('toleransiTelatMenit'))||0))),potonganTelatPerMenit:Math.max(0,Number(f.get('potonganTelatPerMenit'))||0),tarifLemburPerJam:Math.max(0,Number(f.get('tarifLemburPerJam'))||0),cutiTahunanPerTahun:Math.max(0,Number(f.get('cutiTahunanPerTahun'))||0),otpEmailEnabled:f.get('otpEmailEnabled')==='on'};
      if(server){try{const tersimpan=await api('/api/settings',token,{method:'PUT',body:JSON.stringify(baru)});
        setSettings((lama:any)=>({...lama,...tersimpan,quota:'unlimited'}));await muatServer(token)}catch(err){return gagal(err)}}
      else{simpanSettingsLokal(baru);setSettings(baru)}
      say('Pengaturan tersimpan.')}}>
      <fieldset disabled={!isSuper} className="settingsFields">
      <label>Nama perusahaan<input name="company" defaultValue={settings.company} required/></label>
      <label>Garis lintang kantor<input key={"lat-"+settings.lat} name="lat" type="number" step="any" min="-90" max="90" defaultValue={settings.lat} required/></label>
      <label>Garis bujur kantor<input key={"lng-"+settings.lng} name="lng" type="number" step="any" min="-180" max="180" defaultValue={settings.lng} required/></label>
      <label>Radius GPS (meter)<input name="radius" type="number" min="10" max="5000" defaultValue={settings.radius} required/></label>
      <label>Batas akurasi GPS (meter)<input name="gpsAccuracyMax" type="number" min="10" max="200" defaultValue={settings.gpsAccuracyMax??50} required/><small className="muted">Absensi ditolak bila akurasi GPS lebih buruk dari batas ini. Default ketat: 50 m.</small></label>
      <label className="check"><input name="radiusStrict" type="checkbox" defaultChecked={settings.radiusStrict!==false}/> Radius ketat: jarak + akurasi GPS harus ≤ radius</label>
      <label className="check"><input name="selfie" type="checkbox" defaultChecked={settings.selfie}/> Tampilkan swafoto opsional</label>
      <label className="check"><input name="gps" type="checkbox" defaultChecked={settings.gps}/> Wajib GPS</label>
      <label className="check"><input name="otpEmailEnabled" type="checkbox" defaultChecked={settings.otpEmailEnabled!==false}/> OTP email untuk login browser baru<small className="muted">Setelah kata sandi benar, browser yang belum dipercaya wajib memasukkan OTP 6 digit dari email. Browser yang dicentang dipercaya 30 hari. Di Pages/demo email tidak dikirim dan kode demo diberi label jelas.</small></label>
      <label>Toleransi keterlambatan (menit)<input name="toleransiTelatMenit" type="number" min="0" max="240" step="1" defaultValue={settings.toleransiTelatMenit??5} required/><small className="muted">Default 5 menit, berlaku semua shift. Masuk dalam toleransi = Tepat waktu tanpa potongan. Lewat toleransi = Telat, potongan dihitung dari awal jam masuk shift.</small></label>
      <label>Potongan telat (Rp/menit, dari awal shift)<input name="potonganTelatPerMenit" type="number" min="0" defaultValue={settings.potonganTelatPerMenit??1000}/></label>
      <label>Tarif lembur (Rp/jam, dari clock out user)<input name="tarifLemburPerJam" type="number" min="0" defaultValue={settings.tarifLemburPerJam??25000}/></label>
      <label>Kuota cuti tahunan (hari/tahun)<input name="cutiTahunanPerTahun" type="number" min="0" max="365" defaultValue={settings.cutiTahunanPerTahun??12}/></label>
      </fieldset>
      <div className="row wrap">{isSuper&&<button className="primary">Simpan</button>}
      <button type="button" onClick={async()=>{try{const r=await fetch('/api/health');const j=await r.json();say('Backend: '+j.status+' · DB: '+j.database+' · mode: '+modeLabel)}catch{say('Backend belum terhubung — mode lokal. Deploy VPS untuk API + PostgreSQL.')}}}>Cek backend</button>
      {!server&&<button type="button" onClick={()=>{if(confirm('Kosongkan semua data Lockin di browser ini? Akun, karyawan, absensi, dan pengajuan lokal akan terhapus.')){Object.keys(localStorage).filter(k=>k.startsWith('lockin-')).forEach(k=>localStorage.removeItem(k));localStorage.setItem('lockin-versi-data',VERSI_DATA_LOCKIN);location.reload()}}}>Kosongkan data lokal</button>}</div>
    </form>
    {isSuper&&<section id="kalibrasi-gps" className="calibrationCard" aria-label="Kalibrasi titik kantor dari GPS">
      <div className="headRow"><div><h3>Kalibrasi titik kantor dari GPS</h3>
      <p className="muted">Berdiri di titik kantor yang ingin dijadikan pusat radius, preferably di area terbuka. Lockin mengambil beberapa sampel GPS presisi selama beberapa detik, memilih sampel akurat, membuang outlier, lalu menghitung rata-rata tertimbang akurasi. Titik lama tidak berubah sampai kamu menekan konfirmasi simpan.</p></div>
      <button type="button" className="primary" disabled={kalibrasiBusy} onClick={ambilKalibrasiGps}><Icon n="target" size={17}/>{kalibrasiBusy?'Mengambil sampel GPS…':'Ambil titik kantor dari GPS saat ini'}</button></div>
      <div className={server?'banner info':'banner warn'}><Icon n="info" size={17}/><span>{server?'Mode server: setelah konfirmasi, titik tersimpan terpusat di server/PostgreSQL dan semua HP memakai titik yang sama.':'Mode Pages/local: hasil kalibrasi hanya tersimpan di browser ini. HP/browser lain tidak ikut berubah; titik terpusat untuk semua HP tersedia setelah deploy VPS.'} Radius tetap read-only di menu Absensi dan mode radius ketat tidak berubah.</span></div>
      <p className="muted">Titik kantor aktif saat ini: <b>{settings.lat.toFixed(7)}, {settings.lng.toFixed(7)}</b> · radius {settings.radius} m. Setelah refresh, angka ini harus tetap sama di browser yang sama{server?' dan di semua HP yang terhubung server':''}.</p>
      {kalibrasiProgres&&<p className="calibrationProgress" role="status"><span className="calibrationPulse"/> {kalibrasiProgres}</p>}
      {kalibrasiGps&&<div className="calibrationResult">
        <div className="grid4 statGrid">
          <div className="stat"><span>Koordinat hasil</span><b>{kalibrasiGps.lat.toFixed(7)}, {kalibrasiGps.lng.toFixed(7)}</b></div>
          <div className="stat"><span>Akurasi sampel</span><b>terbaik ±{kalibrasiGps.akurasiTerbaik} m</b><small>rata-rata ±{kalibrasiGps.akurasiRataRata} m · estimasi hasil ±{kalibrasiGps.akurasiEstimasi} m</small></div>
          <div className="stat"><span>Sampel dipakai</span><b>{kalibrasiGps.jumlahDipakai} dari {kalibrasiGps.jumlahSampel}</b><small>sebaran maksimum {kalibrasiGps.sebaranMeter} m</small></div>
          <div className="stat"><span>Jarak dari titik lama</span><b>{kalibrasiGps.jarakDariTitikLama} m</b><small>lama {settings.lat.toFixed(7)}, {settings.lng.toFixed(7)}</small></div>
        </div>
        <PetaRadius lat={kalibrasiGps.lat} lng={kalibrasiGps.lng} radius={settings.radius} height={300}
          gps={{lat:settings.lat,lng:settings.lng,acc:0,dist:kalibrasiGps.jarakDariTitikLama}} gpsLabel="Titik lama"/>
        <p className="muted">Pin “Kantor” pada pratinjau adalah titik hasil kalibrasi; titik biru adalah titik lama. Periksa jaraknya masuk akal sebelum menyimpan. Bila hasil melompat jauh dari kantor, batalkan dan ulangi di area terbuka.</p>
        <div className="row wrap"><button type="button" className="primary" onClick={simpanKalibrasiGps}>Konfirmasi & simpan titik kantor</button>
        <button type="button" onClick={()=>{setKalibrasiGps(null);say('Kalibrasi dibatalkan. Titik kantor lama tidak berubah.')}}>Batalkan hasil</button>
        <button type="button" disabled={kalibrasiBusy} onClick={ambilKalibrasiGps}>Ambil ulang</button></div>
      </div>}
    </section>}
    <h3 className="appsTitle">Peta Radius GPS Kantor</h3>
    <PetaRadius lat={settings.lat} lng={settings.lng} radius={settings.radius} gps={gpsTerkini} height={320}
      editable={isSuper} onPick={(la,ln)=>simpanInfoPerusahaan({...settings,lat:la,lng:ln})}/>
    <p className="muted">Lingkaran hijau = radius {settings.radius} m. Mode ketat: jarak + akurasi GPS harus ≤ radius; akurasi wajib ≤ ±{settings.gpsAccuracyMax??50} m dan lokasi tidak boleh basi. Di luar radius tetap tercatat dan masuk persetujuan.</p>
    {isSuper&&<><h3 className="appsTitle">Status konfigurasi VPS</h3>
    <p className="muted">Tanpa menampilkan nilai rahasia. SAML belum diimplementasikan; captcha/SMTP/peta aktif hanya bila kunci VPS diisi.</p>
    <div className="row wrap"><button type="button" onClick={async()=>{
      if(!server)return say('Mode lokal: belum ada VPS/PostgreSQL/SMTP. Status konfigurasi tersedia setelah deploy VPS.');
      try{setConfigStatus(await api('/api/settings/config-status',token))}catch(err){gagal(err)}}}>Cek konfigurasi</button></div>
    {configStatus&&<div className="grid3">
      <div className="stat"><span>Database</span><b>{configStatus.database}</b></div>
      <div className="stat"><span>SMTP email</span><b>{configStatus.smtpConfigured?'Terkonfigurasi':'Belum'}</b></div>
      <div className="stat"><span>OTP email browser baru</span><b>{configStatus.otpEmailEnabled?'Aktif':'Nonaktif'}{configStatus.otpEnvDisabled?' (saklar .env)':''}</b><small>{configStatus.smtpConfigured?'OTP dikirim via SMTP.':'SMTP belum siap: login browser baru gagal tertutup, kode tidak ditampilkan.'}</small></div>
      <div className="stat"><span>Captcha</span><b>{configStatus.captchaConfigured?configStatus.captchaProvider:'Belum'} {configStatus.captchaRequired?'(wajib)':''}</b></div>
      <div className="stat"><span>SAML SSO</span><b>Belum diimplementasikan{configStatus.ssoConfigPresent?' (env ada)':''}</b></div>
      <div className="stat"><span>APP_URL</span><b>{configStatus.appUrlConfigured?'Terkonfigurasi':'Belum'}</b></div>
      <div className="stat"><span>Peta produksi</span><b>{configStatus.mapTileConfigured?'Kunci peta terkonfigurasi':'Tile demo/OpenStreetMap'}</b></div>
    </div>}
    <div className="row wrap"><button type="button" className="danger" onClick={async()=>{
      if(!confirm('Cabut semua browser dipercaya? Semua user wajib OTP email pada login berikutnya.'))return;
      try{if(server){const j=await api('/api/settings/otp/revoke-all',token,{method:'POST',body:'{}'});say(j.message)}
        else{cabutBrowserDipercayaLokal();say('Browser dipercaya demo lokal sudah dicabut. Login berikutnya wajib OTP demo.')}}
      catch(err){gagal(err)}}}>Cabut semua browser dipercaya</button></div>
    {server&&<form className="row wrap" onSubmit={async e=>{e.preventDefault();const f=new FormData(e.currentTarget);
      try{await api('/api/settings/email-test',token,{method:'POST',body:JSON.stringify({to:String(f.get('to'))})});say('Email tes terkirim. Cek inbox/spam.')}catch(err){gagal(err)}}}>
      <input name="to" type="email" required placeholder="Email tujuan tes SMTP"/>
      <button className="primary">Kirim email tes</button></form>}
    </>}
    </>}
    {settingsTab==='akun'&&bisaInput&&<><h3 className="appsTitle">Akun Login & Undangan Aktivasi</h3>
    <p className="muted">Hanya <b>Super Admin</b> dan <b>Admin</b> yang bisa membuat akun. Admin hanya membuat akun Karyawan; akun Admin/Super Admin hanya oleh Super Admin. User menerima tautan email sekali pakai, membuat kata sandi sendiri di HP, lalu langsung masuk.</p>
    {(!server||akunEmailSiap===false)&&<div className="banner warn"><Icon n="warn" size={17}/><span>{server?'SMTP belum dikonfigurasi di VPS, jadi email aktivasi belum benar-benar terkirim. Akun tetap pending; atur SMTP lalu kirim ulang undangan.':'Mode lokal belum punya VPS/SMTP, jadi email tidak dikirim. Buka tautan aktivasi di browser yang sama; di VPS tautan dikirim ke email user.'}</span></div>}
    {akunEmailSiap===true&&<div className="banner info"><Icon n="check" size={17}/><span>SMTP server terkonfigurasi. Undangan aktivasi dikirim ke email user dan berlaku 72 jam.</span></div>}
    {akunPesan&&<div className="banner info" role="status">{akunPesan}</div>}
    {akunTautanDemo&&<div className="accountInviteLink"><label>Tautan aktivasi (jangan bagikan)<input readOnly value={akunTautanDemo} onFocus={e=>e.currentTarget.select()}/></label>
      <div className="row wrap"><button type="button" onClick={async()=>{try{await navigator.clipboard.writeText(akunTautanDemo);say('Tautan aktivasi disalin.')}catch{say('Salin tautan secara manual.')}}}>Salin tautan</button>
      <a className="fileBtn" href={akunTautanDemo}>Buka aktivasi</a></div></div>}
    <form className="formGrid accountInviteForm" onSubmit={async e=>{e.preventDefault();
      const emp=emps.find(x=>x.id===Number(akunForm.empId))||emps[0];
      if(!emp)return say('Pilih karyawan dulu.');
      try{const j=await undangAkun(emp,(akunForm.emailDiubah?akunForm.email:emp.email||'').trim(),akunForm.role);say(j.message)}catch(err){gagal(err)}}}>
      <label>Karyawan<PilihCustom value={akunForm.empId||emps[0]?.id||''} onChange={e=>{const emp=emps.find(x=>x.id===Number(e.target.value));setAkunForm({empId:Number(e.target.value),email:emp?.email||'',emailDiubah:false,role:akunForm.role})}}>
        {emps.map(e=><option key={e.id} value={e.id}>{e.name} — {e.nik} · {e.dept}</option>)}</PilihCustom></label>
      <label>Email undangan<input type="email" required value={akunForm.emailDiubah?akunForm.email:(emps.find(x=>x.id===Number(akunForm.empId||emps[0]?.id))?.email||'')} onChange={e=>setAkunForm({...akunForm,email:e.target.value,emailDiubah:true})} placeholder="nama@perusahaan.id"/><small className="muted">Otomatis dari email karyawan yang didaftarkan; bisa diubah sebelum undangan dikirim.</small></label>
      <label>Akses akun<PilihCustom value={akunForm.role} onChange={e=>setAkunForm({...akunForm,role:e.target.value})}>
        <option value="karyawan">User (Employee) · ESS</option>
        {isSuper&&<option value="admin">Admin</option>}
        {isSuper&&<option value="super_admin">Super Admin</option>}
      </PilihCustom></label>
      <button className="primary">Buat akun & kirim undangan</button>
    </form>
    <div className="tableWrap"><table><thead><tr><th>Nama</th><th>Email</th><th>Akses</th><th>Status</th><th>Aksi</th></tr></thead><tbody>
      {akunLogin.map((a:any)=><tr key={a.id}><td><b>{a.name}</b><small className="cellSub">{a.employee_code||''} {a.employee_name&&a.employee_name!==a.name?'· '+a.employee_name:''}</small></td>
        <td>{a.email}</td><td>{ROLE_LABEL[a.role]||a.role}</td>
        <td><span className={'tag '+(a.status==='Aktif'?'ok':'warnTag')}>{a.status||'Menunggu aktivasi'}</span></td>
        <td>{a.status!=='Aktif'&&(isSuper||a.role==='karyawan')?<button className="small" onClick={()=>kirimUlangUndangan(a)}>Kirim ulang</button>:'-'}</td></tr>)}
    </tbody></table>{akunLogin.length===0&&<p className="emptyNote">Belum ada akun login yang ditampilkan.</p>}</div>
    </>}
    {settingsTab==='approval'&&<><h3 className="appsTitle">Jalur Approval Berdasarkan Job Position</h3>
    <p className="muted">Secara default semua request karyawan diteruskan ke <b>Super Admin</b>. Bila jabatan pemohon punya jalur di bawah, request diteruskan ke jabatan tersebut (Super Admin tetap bisa memutuskan).</p>
    <form className="formGrid" onSubmit={async e=>{e.preventDefault();if(!isSuper)return say('Hanya Super Admin yang bisa mengubah jalur approval.');const f=new FormData(e.currentTarget);const baru:any={};
      JABATAN.forEach(j=>{const v=String(f.get('rute-'+j)||'');if(v)baru[j]=v});
      if(server){try{const j=await api('/api/approval-routes',token,{method:'PUT',body:JSON.stringify({routes:baru})});setRute(j.routes)}catch(err){return gagal(err)}}
      else setRute(baru);
      say('Jalur approval tersimpan. Pengajuan baru mengikuti jalur ini.')}}>
      <fieldset disabled={!isSuper} className="settingsFields">
      {JABATAN.map(j=><label key={j}>Pemohon jabatan {j} diteruskan ke
        <PilihCustom name={'rute-'+j} defaultValue={rute[j]||''} key={j+(rute[j]||'')}>
          <option value="">Super Admin (default)</option>
          {JABATAN.filter(t=>t!==j).map(t=><option key={t} value={t}>Jabatan {t}</option>)}
        </PilihCustom></label>)}
      </fieldset>
      {isSuper&&<button className="primary">Simpan jalur approval</button>}
    </form>
    </>}
    {settingsTab==='akses'&&<><h3 className="appsTitle">3 Akses Lockin</h3>
    <div className="grid3">
      <div className="stat roleCard"><b>Super Admin</b><span>Wewenang tertinggi. Approval default, gaji & pajak, pengaturan, jalur approval.</span></div>
      <div className="stat roleCard"><b>Admin</b><span>Input karyawan baru, saldo cuti, absensi, jadwal. Tanpa gaji & pajak.</span></div>
      <div className="stat roleCard"><b>User (Employee)</b><span>ESS: absensi, pengajuan, rekap, profil & slip gaji sendiri.</span></div>
    </div></>}
  </section>}
  </main>

  <nav className="bottomNav">
    <button className={view==='home'?'active':''} onClick={()=>go('home')}><span><Icon n="home" size={21}/></span>Beranda</button>
    <button className={['employees','profile'].includes(view)?'active':''} onClick={()=>go(isKaryawan?'profile':'employees')}><span><Icon n="users" size={21}/></span>Pegawai</button>
    <button className={(reqSheet||reqForm)?'active':''} onClick={()=>setReqSheet(true)}><span><Icon n="plus" size={23}/></span>Pengajuan</button>
    <button className={view==='inbox'?'active':''} onClick={()=>go('inbox')}><span><Icon n="bell" size={21}/></span>Inbox{(isKaryawan?pendingSaya:pending)>0&&<em>{isKaryawan?pendingSaya:pending}</em>}</button>
    <button className={view==='account'?'active':''} onClick={()=>go('account')}><span><Icon n="user" size={21}/></span>Akun</button>
  </nav>

  {clockOverlay}

  {reqSheet&&<div className="reqSheetScrim" onClick={()=>setReqSheet(false)}><section className="reqSheet" role="dialog" aria-modal="true" aria-label="Ajukan untuk" onClick={e=>e.stopPropagation()}>
    <span className="reqSheetHandle"/><header><h2>Ajukan untuk</h2><button aria-label="Tutup pengajuan" onClick={()=>setReqSheet(false)}><Icon n="x" size={27}/></button></header>
    {[['wallet','Reimbursement'],['clock','Cuti'],['pin','Absensi'],['building','Perubahan shift'],['clock','Lembur'],['user','Perubahan data']].map(([ic,label])=><button className="reqSheetItem" key={label} onClick={()=>{setReqSheet(false);setReqForm(label)}}><Icon n={ic} size={27}/><span>{label}</span><Icon n="chevR" size={22}/></button>)}
  </section></div>}
  {reqForm&&<PengajuanMobileForm kind={reqForm} emps={emps} shifts={shifts} ownEmp={ownEmp?{...ownEmp,leaveBalance:saldoCuti(ownEmp).sisa,cutiInfo:saldoCuti(ownEmp)}:ownEmp} dataChanges={dataChanges} say={say} onClose={()=>setReqForm(null)} onSubmit={async(payload:any)=>{const ok=await buatPengajuanMobile(payload);if(ok&&payload.kind==='Perubahan Data'){const dc={id:Date.now(),empId:payload.empId,date:payload.date,field:payload.detail.field,oldValue:payload.detail.oldValue,newValue:payload.detail.newValue,reason:payload.reason,status:'Menunggu'};await simpanRecordServer('data_changes',String(dc.id),dc.empId,dc);setDataChanges((prev:any[])=>[dc,...prev])}return ok}}/>}
  {modal&&<div className="modalScrim drawerScrim" onClick={()=>setModal(null)}><div role="dialog" aria-modal="true" className={'modal drawerPanel'+(['attEdit','attHistory'].includes(modal.type)?' modalWide':'')} onClick={e=>e.stopPropagation()}>
    <button className="modalX" aria-label="Tutup" onClick={()=>setModal(null)}><Icon n="x" size={19}/></button>
    {modal.type==='request'&&<form onSubmit={submitRequest}><h2>Pengajuan {modal.kind}</h2>
      {modal.kind==='Lembur'&&<div className="banner info"><Icon n="info" size={17}/><span>Ini pengajuan <b>izin lembur</b>. Durasi lembur final <b>otomatis dari clock out kamu</b> setelah jam pulang shift — Admin tidak menginput durasi lembur.</span></div>}
      {isKaryawan?<><input type="hidden" name="empId" value={user.employeeId}/><p className="muted">Pengajuan untuk dirimu sendiri ({user.name}). Diteruskan ke {labelApprover({approverType:ruteUntuk(saya?.level||'',rute).approverType,approverPosition:ruteUntuk(saya?.level||'',rute).approverPosition} as Req)}.</p></>
      :modal.kind==='Lembur'?<><input type="hidden" name="empId" value={user.employeeId}/><p className="muted">Pengajuan izin lembur hanya untuk dirimu sendiri ({user.name}); lembur karyawan lain terhitung dari clock out mereka sendiri.</p></>
      :<label>Karyawan<PilihCustom name="empId">{emps.filter(e=>!sudahResign(e)).map(e=><option key={e.id} value={e.id}>{e.name} — {e.dept} · {e.level} · saldo cuti {saldoCuti(e).sisa} hari</option>)}</PilihCustom></label>}
      <label>Jenis<PilihCustom name="kind" defaultValue={modal.kind}><option>Cuti</option><option>Lembur</option><option>Sakit</option><option>Koreksi Absensi</option><option>Izin</option><option>Ganti Shift</option><option>Reimbursement</option><option>Perubahan Data</option><option>Pinjaman</option></PilihCustom></label>
      <label>Kebijakan cuti / izin<PilihCustom name="policy" defaultValue={modal.kind==='Sakit'?'Sakit Dengan Surat Dokter':'Cuti Tahunan'}><option>Cuti Tahunan</option><option>Sakit Dengan Surat Dokter</option><option>Sakit Tanpa Surat Dokter</option><option>Cuti Melahirkan</option><option>Izin Khusus</option></PilihCustom>
      <small className="muted">Cuti Tahunan: kuota {settings.cutiTahunanPerTahun??12} hari/tahun, saldo berkurang otomatis saat disetujui.{isKaryawan?' Saldomu sekarang '+(saya?saldoCuti(saya).sisa:0)+' hari dari kuota '+(saya?saldoCuti(saya).kuota:0)+' hari'+(saya&&!saldoCuti(saya).aktif?', aktif '+saldoCuti(saya).genap:'')+'.':''}</small></label>
      <div className="grid2 mini"><label>Tanggal mulai<TanggalCustom name="date" defaultValue={today()} required/></label>
      <label>Tanggal selesai<TanggalCustom name="endDate" defaultValue={today()} required/></label></div>
      <label>Alasan<textarea name="reason" required placeholder="Tulis alasan…"/></label>
      <button className="primary big">Kirim pengajuan</button></form>}
    {modal.type==='emp'&&<form onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);const emp:Emp={...(modal.emp||{}),id:modal.emp?.id||Date.now(),nik:String(f.get('nik')||''),name:String(f.get('name')),dept:String(f.get('dept')),level:String(f.get('level')),status:String(f.get('status')),gender:String(f.get('gender')),shift:String(f.get('shift')),join:modal.emp?.join||today(),leaveBalance:Number(f.get('leaveBalance')||0)};simpanKaryawan(emp,modal.emp?.id)}}>
      <h2>{modal.emp?'Edit':'Tambah'} karyawan</h2>
      <label>Nama<input name="name" defaultValue={modal.emp?.name||''} required/></label>
      <label>ID karyawan<input data-employee-id-field="nik" name="nik" defaultValue={modal.emp?.nik||formatIdKaryawan(nomorIdBerikutnya(emps,bacaNomorIdBerikutnya()))} required autoCapitalize="characters" spellCheck={false}/><small className="muted">Terisi otomatis, boleh diedit Super Admin/Admin. Format JWN + angka. Nomor aktif/resign yang masih tersimpan ditolak; nomor kosong bekas data terhapus boleh dipakai.</small></label>
      <label>Departemen<PilihCustom name="dept" defaultValue={modal.emp?.dept}>{deptOptions.map(d=><option key={d}>{d}</option>)}</PilihCustom></label>
      <label>Jabatan (job position)<PilihCustom name="level" defaultValue={modal.emp?.level}><option>Operator</option><option>Staf</option><option>Pemimpin</option><option>Manajer</option></PilihCustom></label>
      <label>Status<PilihCustom name="status" defaultValue={modal.emp?.status}><option>Tetap</option><option>Percobaan</option><option>Kontrak</option><option>Pelatihan</option><option>Resign</option></PilihCustom></label>
      <label>Jenis kelamin<PilihCustom name="gender" defaultValue={modal.emp?.gender}><option>Perempuan</option><option>Laki-laki</option></PilihCustom></label>
      <label>Shift<PilihCustom name="shift" defaultValue={modal.emp?.shift}>{opsiShift(pastikanShiftOff(shifts))}</PilihCustom></label>
      <label>Sisa cuti tahunan (otomatis)<input name="leaveBalance" type="number" readOnly value={modal.emp?saldoCuti(modal.emp).sisa:0}/><small className="muted">0 sebelum genap 1 tahun; tahun genap prorata bulan genap–Desember; Januari berikutnya 12. Penyesuaian lewat Transaksi Cuti.</small></label>
      <button className="primary big">Simpan</button></form>}
    {modal.type==='resign'&&<form onSubmit={async e=>{e.preventDefault();const f=new FormData(e.currentTarget);
      const tanggal=String(f.get('tanggal'));const alasan=String(f.get('alasan'));
      if(!tanggal)return say('Tanggal efektif resign wajib diisi.');
      if(await prosesResign(modal.emp,tanggal,alasan))setModal(null);}}>
      <h2>Resign — {modal.emp.name}</h2>
      <p className="muted">Status berubah menjadi <b>Resign</b>. Data karyawan, absensi, dan riwayat <b>tetap tersimpan</b> dan bisa dilihat di <b>Karyawan → Data Resign</b>. Ini berbeda dari Hapus yang menghilangkan karyawan dari daftar.</p>
      <div className="kv"><span>ID karyawan</span><b>{modal.emp.nik}</b></div>
      <div className="kv"><span>Departemen · jabatan</span><b>{modal.emp.dept} · {modal.emp.level}</b></div>
      <label>Tanggal efektif resign<TanggalCustom name="tanggal" defaultValue={today()} required/></label>
      <label>Alasan resign<PilihCustom name="alasan" defaultValue="Pengunduran diri"><option>Pengunduran diri</option><option>Habis kontrak</option><option>Pensiun</option><option>Mutasi / pindah perusahaan</option><option>Lainnya</option></PilihCustom></label>
      <div className="row wrap modalActions"><button type="button" onClick={()=>setModal(null)}>Batal</button>
      <button className="primary">Proses resign</button></div></form>}
    {modal.type==='shift'&&<form onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);tambahShift({id:Date.now(),name:String(f.get('name')),start:String(f.get('start')),end:String(f.get('end')),grace:toleransiTelatMenit(settings)})}}>
      <h2>Tambah shift</h2><label>Nama shift<input name="name" required placeholder="cth. Shift 1"/></label>
      <label>Jam masuk<JamCustom name="start" defaultValue="07:00" required/></label>
      <label>Jam pulang<JamCustom name="end" defaultValue="15:00" required/></label>
      <p className="muted">Toleransi keterlambatan mengikuti Pengaturan → Umum & GPS: <b>{toleransiTelatMenit(settings)} menit</b> untuk semua shift.</p>
      <button className="primary big">Simpan shift</button></form>}

    {modal.type==='reqDetail'&&(()=>{const r=modal.req;return <div><h2>Detail Pengajuan {r.kind}</h2>
      <div className="kv"><span>Karyawan</span><b>{empName(r.empId)}</b></div>
      <div className="kv"><span>Tanggal</span><b>{labelTanggal(r.date)}{r.endDate&&r.endDate!==r.date?' – '+labelTanggal(r.endDate):''}</b></div>
      {r.policy&&<div className="kv"><span>Kebijakan / jenis</span><b>{r.policy}</b></div>}
      <div className="kv"><span>Alasan / deskripsi</span><b>{r.reason||'-'}</b></div>
      {r.detail?.earlyClockOut&&<><div className="kv"><span>Pulang lebih awal</span><b>{r.detail.earlyMinutes} menit</b></div>
      <div className="kv"><span>Shift</span><b>{r.detail.shiftName} ({r.detail.shiftStart}–{r.detail.shiftEnd})</b></div>
      <div className="kv"><span>Jam clock out</span><b>{r.detail.clockOut}</b></div>
      <div className="kv"><span>Alasan pulang awal</span><b>{r.detail.earlyReason}</b></div></>}
      {r.detail?.total!=null&&<div className="kv"><span>Total pengajuan</span><b>{rpMobile(r.detail.total)}</b></div>}
      {r.detail?.shiftBaru&&<div className="kv"><span>Perubahan shift</span><b>{namaShiftTampil(r.detail.shiftLama)} → <span className={r.detail.shiftBaru==='OFF'?'offText':''}>{namaShiftTampil(r.detail.shiftBaru)}</span></b></div>}
      {r.detail?.field&&<div className="kv"><span>Perubahan data</span><b>{r.detail.field}: {r.detail.oldValue||'-'} → {r.detail.newValue}</b></div>}
      <div className="kv"><span>Diteruskan ke</span><b>{labelApprover(r)}</b></div>
      <div className="kv"><span>Status</span><b>{r.status}</b></div>
      {r.status==='Menunggu'&&bisaMemutuskan(r)&&<div className="row wrap modalActions"><button className="primary" onClick={()=>{setModal(null);putuskan(r,'Disetujui')}}>Setujui</button><button onClick={()=>{setModal(null);putuskan(r,'Ditolak')}}>Tolak</button></div>}
      <button className="primary big" onClick={()=>setModal(null)}>Tutup</button></div>})()}
    {modal.type==='cutiDetail'&&(()=>{const r=modal.req;const e=emps.find(x=>x.id===r.empId);return <div><h2>Detail Pengajuan Cuti</h2>
      <div className="kv"><span>Nama karyawan</span><b>{empName(r.empId)}</b></div>
      <div className="kv"><span>ID karyawan</span><b>{e?.nik||'-'}</b></div>
      <div className="kv"><span>Departemen / jabatan</span><b>{e?.dept} · {e?.level}</b></div>
      <div className="kv"><span>ID Pengajuan</span><b>{r.date.replaceAll('-','')}{String(r.id).padStart(4,'0')}</b></div>
      <div className="kv"><span>Kebijakan</span><b>{r.policy||r.kind}{r.policyCode?' ('+r.policyCode+')':''}</b></div>
      <div className="kv"><span>Tanggal pengajuan</span><b>{r.date}</b></div>
      <div className="kv"><span>Tanggal cuti</span><b>{r.date} – {r.endDate||r.date} ({r.days||1} hari)</b></div>
      <div className="kv"><span>Alasan</span><b>{r.reason}</b></div>
      <div className="kv"><span>Diteruskan ke</span><b>{labelApprover(r)}</b></div>
      <div className="kv"><span>Lampiran</span><b>{r.attachment?'Ada':'Tidak ada'}</b></div>
      <div className="kv"><span>Status</span><b>{r.status}</b></div>
      {r.status==='Menunggu'&&bisaMemutuskan(r)&&<div className="row wrap modalActions"><button className="primary" onClick={()=>{setModal(null);putuskan(r,'Disetujui')}}>Setujui</button><button onClick={()=>{setModal(null);putuskan(r,'Ditolak')}}>Tolak</button></div>}
      <button className="primary big" onClick={()=>setModal(null)}>Tutup</button></div>})()}
    {modal.type==='txAssign'&&<form onSubmit={async e=>{e.preventDefault();const f=new FormData(e.currentTarget);
      const tx={id:Date.now(),empId:Number(f.get('empId')),policy:String(f.get('policy')),type:'Penetapan',amount:Number(f.get('amount')),start:String(f.get('start')),end:String(f.get('end')),note:String(f.get('note')||'Penetapan saldo cuti'),created:today()};
      if(tx.end<tx.start){tandaiSalahForm(e.currentTarget,'end','Tanggal akhir tidak boleh sebelum tanggal mulai.');return say('Tanggal akhir tidak boleh sebelum tanggal mulai.');}
      await catatTx(tx);setModal(null);say('Karyawan ditetapkan: '+empName(tx.empId)+' +'+tx.amount+' hari '+tx.policy+' s.d. '+tx.end+'.')}}>
      <h2>Tetapkan Karyawan</h2><p className="muted">Tetapkan kebijakan & saldo cuti untuk karyawan.</p>
      <label>Karyawan<PilihCustom name="empId" defaultValue={modal.empId||emps[0]?.id}>{emps.map(e=><option key={e.id} value={e.id}>{e.name} — {e.dept} · saldo {saldoCuti(e).sisa} hari</option>)}</PilihCustom></label>
      <label>Kebijakan cuti<PilihCustom name="policy" defaultValue={modal.policy||'Cuti Tahunan'}><option>Cuti Tahunan</option><option>Sakit Dengan Surat Dokter</option><option>Sakit Tanpa Surat Dokter</option><option>Cuti Melahirkan</option></PilihCustom></label>
      <label>Saldo ditetapkan (hari)<input name="amount" type="number" min="1" max="365" defaultValue="12" required/></label>
      <div className="grid2 mini"><label>Tanggal mulai<TanggalCustom name="start" defaultValue="2026-01-01" required/></label>
      <label>Tanggal akhir<TanggalCustom name="end" defaultValue="2026-12-31" required/></label></div>
      <label>Catatan<input name="note" placeholder="cth. Saldo awal tahun"/></label>
      <button className="primary big">Tetapkan & simpan</button></form>}
    {modal.type==='txAdjust'&&<form onSubmit={async e=>{e.preventDefault();const f=new FormData(e.currentTarget);
      const tx={id:Date.now(),empId:Number(f.get('empId')),policy:String(f.get('policy')),type:'Penyesuaian',amount:Number(f.get('amount')),start:String(f.get('start')),end:String(f.get('end')),note:String(f.get('note')||'Penyesuaian saldo'),created:today()};
      if(tx.amount===0){tandaiSalahForm(e.currentTarget,'amount','Jumlah penyesuaian tidak boleh 0.');return say('Jumlah penyesuaian tidak boleh 0.');}
      if(tx.end<tx.start){tandaiSalahForm(e.currentTarget,'end','Tanggal akhir tidak boleh sebelum tanggal mulai.');return say('Tanggal akhir tidak boleh sebelum tanggal mulai.');}
      await catatTx(tx);setModal(null);say('Saldo '+empName(tx.empId)+' disesuaikan '+(tx.amount>0?'+':'')+tx.amount+' hari.');}}>
      <h2>Sesuaikan Saldo Cuti</h2><p className="muted">Tambah (positif) atau kurangi (negatif) saldo karyawan.</p>
      <label>Karyawan<PilihCustom name="empId" defaultValue={modal.empId||emps[0]?.id}>{emps.map(e=><option key={e.id} value={e.id}>{e.name} — {e.dept} · saldo {saldoCuti(e).sisa} hari</option>)}</PilihCustom></label>
      <label>Kebijakan cuti<PilihCustom name="policy" defaultValue={modal.policy||'Cuti Tahunan'}><option>Cuti Tahunan</option><option>Sakit Dengan Surat Dokter</option><option>Sakit Tanpa Surat Dokter</option><option>Cuti Melahirkan</option></PilihCustom></label>
      <label>Penyesuaian (hari, boleh negatif)<input name="amount" type="number" min="-365" max="365" defaultValue="1" required/></label>
      <div className="grid2 mini"><label>Tanggal mulai<TanggalCustom name="start" defaultValue={today()} required/></label>
      <label>Tanggal akhir<TanggalCustom name="end" defaultValue="2026-12-31" required/></label></div>
      <label>Alasan penyesuaian<input name="note" required placeholder="cth. Kompensasi hari libur"/></label>
      <button className="primary big">Simpan penyesuaian</button></form>}
    {modal.type==='txDetail'&&(()=>{const t=modal.tx;return <div><h2>Detail Transaksi Cuti</h2>
      <div className="kv"><span>Nama karyawan</span><b>{empName(t.empId)}</b></div>
      <div className="kv"><span>Kebijakan</span><b>{t.policy}</b></div>
      <div className="kv"><span>Jenis transaksi</span><b>{t.type}</b></div>
      <div className="kv"><span>Jumlah</span><b>{t.amount>0?'+':''}{t.amount} hari</b></div>
      <div className="kv"><span>Tanggal mulai</span><b>{t.start}</b></div>
      <div className="kv"><span>Tanggal akhir</span><b>{t.end}</b></div>
      <div className="kv"><span>Dicatat</span><b>{t.created}</b></div>
      <div className="kv"><span>Catatan</span><b>{t.note}</b></div>
      <button className="primary big" onClick={()=>setModal(null)}>Tutup</button></div>})()}
    {modal.type==='blockAdd'&&<form onSubmit={async e=>{e.preventDefault();const f=new FormData(e.currentTarget);
      const b={id:Date.now(),start:String(f.get('start')),end:String(f.get('end')),scope:String(f.get('scope')),policy:String(f.get('policy')),reason:String(f.get('reason')),active:true};
      if(b.end<b.start){tandaiSalahForm(e.currentTarget,'end','Tanggal akhir tidak boleh sebelum tanggal mulai.');return say('Tanggal akhir tidak boleh sebelum tanggal mulai.');}
      if(await simpanRecordServer('leave_blocks',String(b.id),null,b)){setLeaveBlocks([b,...leaveBlocks]);setModal(null);say('Blokir cuti ditambahkan '+b.start+' – '+b.end+'.');}}}>
      <h2>Tambah Blokir Cuti</h2><p className="muted">Periode karyawan tidak dianjurkan cuti.</p>
      <div className="grid2 mini"><label>Tanggal mulai<TanggalCustom name="start" defaultValue={today()} required/></label>
      <label>Tanggal akhir<TanggalCustom name="end" defaultValue={today()} required/></label></div>
      <label>Cakupan<PilihCustom name="scope"><option>Semua departemen</option>{deptOptions.map(d=><option key={d}>{d}</option>)}</PilihCustom></label>
      <label>Kebijakan<PilihCustom name="policy"><option>Cuti Tahunan</option><option>Sakit Dengan Surat Dokter</option><option>Sakit Tanpa Surat Dokter</option></PilihCustom></label>
      <label>Alasan<input name="reason" required placeholder="cth. Order prioritas akhir tahun"/></label>
      <button className="primary big">Simpan blokir cuti</button></form>}
    {modal.type==='attDetail'&&(()=>{const e=modal.emp;return <div><h2>Detail Absensi</h2>
      
      <div className="kv"><span>Karyawan</span><b>{e.name}</b></div>
      <div className="kv"><span>ID karyawan</span><b>{e.nik}</b></div>
      <div className="kv"><span>Departemen</span><b>{e.dept}</b></div>
      <div className="kv"><span>Tanggal</span><b>{modal.tanggal}</b></div>
      <div className="kv"><span>Shift / jadwal</span><b className={shiftOff(modal.sh)?'offText':''}>{shiftOff(modal.sh)?'OFF — Libur / ganti hari':(modal.shiftNama||e.shift)+' · '+jamShift(modal.sh)}</b></div>
      <div className="kv"><span>Clock In</span><b>{modal.masuk?modal.masuk.time:'-'}</b></div>
      <div className="kv"><span>Clock Out</span><b>{modal.pulang?modal.pulang.time:'-'}</b></div>
      <div className="kv"><span>Kode</span><b>{modal.kode}</b></div>
      <div className="kv"><span>Jarak GPS</span><b>{modal.masuk?.dist!=null?modal.masuk.dist+' m dari kantor':'-'}</b></div>
      {modal.ed?.timeOff&&<div className="kv"><span>Cuti / izin</span><b>{modal.ed.timeOff}</b></div>}
      <button className="primary big" onClick={()=>setModal(null)}>Tutup</button></div>})()}

    {modal.type==='attEdit'&&<EditAbsensiForm modal={modal} shifts={shifts} say={say} onClose={()=>setModal(null)}
      onSave={async(baru:any,awal:any)=>{const e=modal.emp; if(server){try{await api('/api/attendance/edit',token,{method:'PUT',body:JSON.stringify({employee_id:e.id,date:modal.tanggal,edit:baru})})}catch(err){return gagal(err)}}
        const ringkas=(x:any)=>'Shift '+(x.shift||'-')+', Clock In '+(x.clockIn||'-')+', Clock Out '+(x.clockOut||'-')+(x.timeOff?', '+x.timeOff:'')+' (lembur otomatis dari Clock Out)';
        setAttEdits({...attEdits,[e.id+'|'+modal.tanggal]:baru});
        catatAttLog(e.id,modal.tanggal,'Edit','Dari ['+ringkas(awal)+'] menjadi ['+ringkas(baru)+'].');
        setModal(null);say('Absensi '+e.name+' diperbarui dan tercatat di riwayat.');}}/>}
    {modal.type==='attHistory'&&(()=>{const e=modal.emp;
      const logs=attLog.filter((l:any)=>l.empId===e.id&&l.date===modal.tanggal);
      const fmtWaktu=(iso:string)=>new Date(iso).toLocaleString('id-ID',{day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'});
      return <div className="attHistory"><h2>Riwayat Absensi</h2>
      <p className="muted">Audit log perubahan manual.</p>
      <h3>Detail shift</h3>
      <div className="kv"><span>Karyawan</span><b>{e.name}</b></div>
      <div className="kv"><span>ID karyawan · Departemen</span><b>{e.nik} · {e.dept}</b></div>
      <div className="kv"><span>Tanggal</span><b>{modal.tanggal}</b></div>
      <div className="kv"><span>Shift</span><b className={shiftOff(modal.sh)?'offText':''}>{shiftOff(modal.sh)?'OFF — Libur / ganti hari':modal.shiftNama+' ('+jamShift(modal.sh)+')'}</b></div>
      <h3>Detail log</h3>
      {modal.masuk&&<div className="attLogItem"><span className="avatar sm">{initials(e.name)}</span><div><b>{e.name}</b><small>{e.nik} · {e.dept} — {modal.tanggal}, {modal.masuk.time} WIB</small><p>Clock in dari absensi langsung pukul <b>{modal.masuk.time}</b> (Asia/Jakarta UTC+07:00){modal.masuk.dist!=null?` · ${modal.masuk.dist} m dari kantor`:''}.</p></div></div>}
      {modal.pulang&&<div className="attLogItem"><span className="avatar sm">{initials(e.name)}</span><div><b>{e.name}</b><small>{e.nik} · {e.dept} — {modal.tanggal}, {modal.pulang.time} WIB</small><p>Clock out pukul <b>{modal.pulang.time}</b> · status <b>{modal.pulang.status}</b>{modal.awalMenit>0?<> · pulang lebih awal <b>{modal.awalMenit} menit</b> dari jam selesai shift {modal.sh?.end} · alasan: <b>{modal.reqAwal?.detail?.earlyReason||modal.pulang.detail?.earlyReason||modal.pulang.note}</b> · persetujuan: <b>{modal.reqAwal?.status||'Menunggu'}</b></>:''}.</p></div></div>}
      {logs.map((l:any)=><div className="attLogItem" key={l.id}><span className="avatar sm">{initials(l.oleh)}</span><div><b>{l.oleh}</b><small>{l.role} — {fmtWaktu(l.waktu)} WIB</small><p><span className={'tag '+(l.aksi==='Hapus'?'badTag':'warnTag')}>{l.aksi}</span> {l.detail}</p></div></div>)}
      {!modal.masuk&&!modal.pulang&&logs.length===0&&<p className="emptyNote">Belum ada clock in dan belum ada perubahan manual pada tanggal ini.</p>}
      <button className="primary big" onClick={()=>setModal(null)}>Tutup</button></div>})()}
    {modal.type==='announce'&&<form onSubmit={async e=>{e.preventDefault();const f=new FormData(e.currentTarget);
      const a={id:Date.now(),title:String(f.get('title')),body:String(f.get('body')),by:user.name,date:today()};
      if(!await simpanRecordServer('announcements',String(a.id),null,a))return;
      setAnnouncements([a,...announcements]);setModal(null);say('Pengumuman diterbitkan ke semua karyawan.')}}>
      <h2>Buat pengumuman</h2><label>Judul<input name="title" required/></label><label>Isi<textarea name="body" required/></label><button className="primary big">Terbitkan</button></form>}
  </div></div>}
  {toast&&<div className="toast">{toast}</div>}
 </div>;
}

// Onboarding (karyawan aktif) & Offboarding (khusus resign): satu komponen,
// data langsung dari daftar karyawan yang sama. Checklist + catatan tersimpan
// per karyawan (mode lokal: browser ini; server/VPS: PostgreSQL via API).
function ChecklistKaryawan({kind,emps,checks,akunLogin,selectedId,setSelectedId,onSave,go,goAkun,server,bukaProfil}:any){
 const onboarding=kind==='onboarding';
 const [q,setQ]=useState(''); const [filter,setFilter]=useState('Semua');
 const sumber=emps.filter((e:Emp)=>onboarding?!sudahResign(e):sudahResign(e))
   .sort((a:Emp,b:Emp)=>String(onboarding?b.join:a.resignDate||'').localeCompare(String(onboarding?a.join:b.resignDate||''))||a.name.localeCompare(b.name));
 const statusDari=(e:Emp)=>progresChecklist(checks,e.id,kind).status;
 const rows=sumber.filter((e:Emp)=>(filter==='Semua'||statusDari(e)===filter)
   &&(e.name+e.nik+e.dept+(e.position||'')+(e.email||'')+(e.resignReason||'')).toLowerCase().includes(q.toLowerCase()));
 const terpilih=sumber.find((e:Emp)=>e.id===selectedId)||rows[0]||sumber[0]||null;
 const entri=terpilih?checks[kunciChecklist(terpilih.id,kind)]:null;
 const prog=terpilih?progresChecklist(checks,terpilih.id,kind):null;
 const akunDari=(e:Emp)=>akunLogin.find((a:any)=>Number(a.employee_id)===e.id);
 const labelAkun=(e:Emp)=>{const a=akunDari(e);return !a?'Belum ada akun':a.status==='Aktif'?'Akun aktif':'Menunggu aktivasi'};
 const jumlah=(st:string)=>sumber.filter((e:Emp)=>statusDari(e)===st).length;
 const fmt=(d?:string)=>d?new Date(d+'T00:00:00').toLocaleDateString('id-ID',{day:'numeric',month:'short',year:'numeric'}):'-';
 const ubahItem=(key:string,checked:boolean)=>{
   if(!terpilih)return;
   onSave(terpilih,kind,{...(entri?.items||{}),[key]:checked},entri?.note||'');};
 return <div className="lifecycleWrap">
  <section className="card reveal">
   <div className="headRow"><div>
    <h1 className="pageTitle">{onboarding?'Onboarding':'Offboarding'}</h1>
    <p className="muted">{onboarding
      ?'Checklist karyawan aktif / baru masuk. Karyawan yang baru ditambahkan otomatis muncul di sini.'
      :'Checklist khusus karyawan resign. Karyawan yang diproses Resign otomatis muncul di sini; data & riwayatnya tetap tersimpan.'}
      {server?' Tersimpan di server.':' Mode lokal: tersimpan di browser ini.'}</p>
   </div><div className="row wrap">
    {onboarding
      ?<button className="primary" onClick={()=>go('addEmployee')}><Icon n="plus" size={17}/>Tambah karyawan</button>
      :<><button onClick={()=>go('employees')}>Data Resign</button>
        <button className="primary" onClick={()=>go('resignation')}>Pengunduran diri massal</button></>}
   </div></div>
   <div className="row wrap empScopeChips" role="group" aria-label="Filter status checklist">
    {[['Semua',sumber.length],['Belum mulai',jumlah('Belum mulai')],['Berlangsung',jumlah('Berlangsung')],['Selesai',jumlah('Selesai')]].map(([st,n]:any)=>
     <button key={st} type="button" className={'chipBtn'+(filter===st?' on':'')} aria-pressed={filter===st} onClick={()=>setFilter(st)}>{st} ({n})</button>)}
    <input placeholder="Cari nama / ID / departemen…" value={q} onChange={e=>setQ(e.target.value)} aria-label="Cari karyawan"/>
   </div>
   {sumber.length===0
    ?<p className="emptyNote">{onboarding?'Belum ada karyawan aktif. Tambah karyawan dulu, lalu checklist Onboarding-nya muncul di sini.':'Belum ada karyawan resign. Proses lewat Karyawan → Aksi → Resign… atau Pengunduran diri massal, lalu checklist Offboarding-nya muncul di sini.'}</p>
    :<div className="tableWrap"><table><thead><tr><th>Karyawan</th><th>{onboarding?'Tanggal masuk':'Tanggal resign'}</th><th>Akun login</th><th>Progres checklist</th><th>Aksi</th></tr></thead><tbody>
     {rows.map((e:Emp)=>{const pr=progresChecklist(checks,e.id,kind);return <tr key={e.id} className={terpilih?.id===e.id?'lifecycleRowOn':''}>
      <td><button type="button" className="empNameBtn" onClick={()=>bukaProfil(e.id)} title={'Lihat profil '+e.name}><span className="avatar sm">{initials(e.name)}</span><span className="empNameText">{e.name}<small className="cellSub">{e.nik} · {e.dept}{e.position?' · '+e.position:''}</small></span></button></td>
      <td>{fmt(onboarding?e.join:e.resignDate)}{!onboarding&&e.resignReason&&<small className="cellSub">{e.resignReason}</small>}</td>
      <td><span className={'tag '+(akunDari(e)?.status==='Aktif'?(onboarding?'ok':'warnTag'):'')}>{labelAkun(e)}</span></td>
      <td><span className="lifecycleBar" aria-label={'Progres '+pr.done+' dari '+pr.total}><i style={{width:pr.pct+'%'}}/></span><small className="cellSub">{pr.done}/{pr.total} · {pr.pct}% · {pr.status}</small></td>
      <td><button className={terpilih?.id===e.id?'primary small':'small'} onClick={()=>setSelectedId(e.id)}>Checklist</button></td></tr>})}
     {rows.length===0&&<tr><td colSpan={5}><p className="emptyNote">Tidak ada karyawan pada filter/pencarian ini.</p></td></tr>}
    </tbody></table></div>}
  </section>
  {terpilih&&prog&&<aside className="card reveal lifecycleDetail" aria-label={'Checklist '+terpilih.name}>
   <div className="headRow"><div><h3>{onboarding?'Onboarding':'Offboarding'} — {terpilih.name}</h3>
    <p className="muted">{terpilih.nik} · {terpilih.dept} · {terpilih.level} · Shift {terpilih.shift}<br/>
    {onboarding?('Masuk '+fmt(terpilih.join)+' · Status '+terpilih.status):('Resign '+fmt(terpilih.resignDate)+(terpilih.resignReason?' · '+terpilih.resignReason:''))} · {labelAkun(terpilih)}</p></div>
    <span className={'tag '+(prog.status==='Selesai'?'ok':prog.status==='Berlangsung'?'warnTag':'')}>{prog.done}/{prog.total} selesai</span></div>
   <span className="lifecycleBar big" aria-hidden="true"><i style={{width:prog.pct+'%'}}/></span>
   <div className="lifecycleItems">
    {CHECKLIST_KARYAWAN[kind as JenisChecklist].map(item=>
     <label key={item.key} className={'check lifecycleItem'+(entri?.items?.[item.key]?' done':'')}>
      <input type="checkbox" checked={!!entri?.items?.[item.key]} onChange={e=>ubahItem(item.key,e.target.checked)}/>
      <span><b>{item.label}</b><small>{item.desc}</small></span></label>)}
   </div>
   <label>Catatan<textarea key={terpilih.id+kind} defaultValue={entri?.note||''} placeholder={onboarding?'Catatan onboarding…':'Catatan offboarding…'}
     onBlur={e=>{if(e.target.value!==(entri?.note||''))onSave(terpilih,kind,entri?.items||{},e.target.value)}}/></label>
   {entri?.updatedAt&&<p className="muted">Terakhir diubah {new Date(entri.updatedAt).toLocaleString('id-ID')}{entri.updatedBy?' oleh '+entri.updatedBy:''}.</p>}
   <div className="row wrap">
    <button onClick={()=>bukaProfil(terpilih.id)}>Lihat profil</button>
    {onboarding&&akunDari(terpilih)?.status!=='Aktif'&&<button onClick={goAkun}>Akun Login & Aktivasi</button>}
    {!onboarding&&<button onClick={()=>go('employees')}>Kelola Data Resign</button>}
   </div>
  </aside>}
 </div>;
}

function Employees({emps,onDelete,onResign,onReactivate,server,query,setQuery,say,setModal,go,isSuper,buatEkspor,imporKaryawan,hitungEkspor,bukaProfil,onLifecycle}:any){
 const [empAksi,setEmpAksi]=useState(0);
 const [dept,setDept]=useState('Semua');
 const [cakupan,setCakupan]=useState('aktif'); // aktif | semua | resign
 const [halaman,setHalaman]=useState(1);
 const [panel,setPanel]=useState(''); // '' | 'ekspor' | 'impor'
 const [filterEkspor,setFilterEkspor]=useState('aktif');
 const [hasilBaca,setHasilBaca]=useState<any>(null);
 const [modeImpor,setModeImpor]=useState('perbarui');
 const [sibuk,setSibuk]=useState(false);
 const resign=(e:Emp)=>!!e.resignDate||e.status==='Resign';
 const depts=[...new Set([...DEPTS,...emps.map((e:Emp)=>e.dept).filter(Boolean)])];
 const [jumlahServer,setJumlahServer]=useState<any>(null);
 useEffect(()=>{if(panel==='ekspor'&&server)hitungEkspor().then((j:any)=>j&&setJumlahServer(j))},[panel,server]);
 const jumlah=jumlahServer||{aktif:emps.filter((e:Emp)=>!resign(e)).length,resign:emps.filter(resign).length,semua:emps.length};
 const rows=emps.filter((e:Emp)=>(cakupan==='semua'||(cakupan==='resign'?resign(e):!resign(e)))
   &&(dept==='Semua'||e.dept===dept)
   &&(e.name+e.nik+e.dept+(e.position||'')+(e.email||'')).toLowerCase().includes(query.toLowerCase()))
   .sort((a:Emp,b:Emp)=>a.name.localeCompare(b.name));
 const perHalaman=25;const totalHalaman=Math.max(1,Math.ceil(rows.length/perHalaman));
 const hal=Math.min(halaman,totalHalaman);
 const tampil=rows.slice((hal-1)*perHalaman,hal*perHalaman);
 const analisis=hasilBaca?analisisImpor(hasilBaca.headers,hasilBaca.rows):null;
 const pilihFile=async(f:File)=>{
   setSibuk(true);
   try{const h=await bacaFileKaryawan(f);setHasilBaca(h);
     say(h.rows.length+' baris terbaca dari '+h.namaFile+'. Cek pratinjau kualitas sebelum impor.');}
   catch(e:any){setHasilBaca(null);say(e?.message||'File tidak bisa dibaca.');}
   setSibuk(false);};
 const unduhTemplate=async()=>{
   const contoh=EMPLOYEE_HEADERS.map(h=>({'Employee ID':'','Full Name':'Contoh Karyawan','Organization':'Produksi','Job Position':'Operator Sewing','Job Level':'Operator','Join Date':'2026-01-05','Status Employee':'Probation','Email':'contoh@contoh.id','Gender':'Female','Marital Status':'Single','Religion':'Islam','Branch Name':'PT Jumpwin Sports Indonesia'} as any)[h]||'');
   const blob=await buatXlsx(EMPLOYEE_HEADERS,[contoh]);
   const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='template-impor-karyawan-lockin.xlsx';a.click();
   say('Template impor .xlsx terunduh (54 kolom, 1 baris contoh). Employee ID boleh dikosongkan; Lockin memberi ID JWN urut otomatis.');};
 return <div className="wizardWrap"><section className="card reveal wizardMain">
  <div className="headRow"><div><h1 className="pageTitle">Karyawan</h1>
   <p className="muted">{rows.length} karyawan ditampilkan · {jumlah.aktif} aktif · {jumlah.resign} resign{server?' · dari server':' · mode lokal'}<br/>
   <b>Resign</b> = status berubah, data & riwayat tetap tersimpan. <b>Hapus</b> = karyawan hilang dari daftar. Keduanya dibedakan di menu Aksi.</p>
   <div className="row wrap empScopeChips" role="group" aria-label="Filter aktif resign">
     <button type="button" className={'chipBtn'+(cakupan==='aktif'?' on':'')} aria-pressed={cakupan==='aktif'} onClick={()=>{setCakupan('aktif');setHalaman(1)}}>Aktif ({jumlah.aktif})</button>
     <button type="button" className={'chipBtn'+(cakupan==='resign'?' on':'')} aria-pressed={cakupan==='resign'} onClick={()=>{setCakupan('resign');setHalaman(1)}}>Data Resign ({jumlah.resign})</button>
     <button type="button" className={'chipBtn'+(cakupan==='semua'?' on':'')} aria-pressed={cakupan==='semua'} onClick={()=>{setCakupan('semua');setHalaman(1)}}>Semua ({jumlah.semua})</button>
   </div></div>
  <div className="row wrap"><input placeholder="Cari nama / ID / posisi…" value={query} onChange={e=>{setQuery(e.target.value);setHalaman(1)}}/>
  <PilihCustom value={cakupan} onChange={e=>{setCakupan(e.target.value);setHalaman(1)}} aria-label="Filter status karyawan">
    <option value="aktif">Aktif saja ({jumlah.aktif})</option>
    <option value="semua">Aktif + resign ({jumlah.semua})</option>
    <option value="resign">Resign saja ({jumlah.resign})</option></PilihCustom>
  <PilihCustom value={dept} onChange={e=>{setDept(e.target.value);setHalaman(1)}} aria-label="Filter organisasi"><option>Semua</option>{depts.map(d=><option key={d}>{d}</option>)}</PilihCustom>
  <button onClick={()=>setPanel(panel==='ekspor'?'':'ekspor')}><Icon n="external" size={16}/> Ekspor</button>
  <button onClick={()=>setPanel(panel==='impor'?'':'impor')}><Icon n="report" size={16}/> Impor</button>
  <button onClick={()=>go('transfer')}>Pindah karyawan</button>
  <button className="primary" onClick={()=>go('addEmployee')}><Icon n="plus" size={17}/>Tambah karyawan</button></div></div>

  {panel==='ekspor'&&<div className="panelEkspor reveal">
    <h3>Ekspor karyawan (.xlsx, 54 kolom)</h3>
    <p className="muted">Pilih filter lalu klik <b>Oke</b> — file dibuat dan hasilnya muncul di <b>Inbox</b> (ikon lonceng, kategori Pembuat Laporan) untuk diunduh.
    {!isSuper&&' Sebagai Admin, kolom NPWP/NIK KTP/bank/BPJS/pajak dikosongkan.'}</p>
    <div className="row wrap">
      {[['aktif','Aktif saja'],['semua','Aktif + resign'],['resign','Resign saja']].map(([v,l])=>
        <label key={v} className="check"><input type="radio" name="filterEkspor" checked={filterEkspor===v}
          onChange={()=>setFilterEkspor(v)}/> {l} ({(jumlah as any)[v]})</label>)}
      <button className="primary" disabled={sibuk} onClick={async()=>{setSibuk(true);await buatEkspor(filterEkspor);setSibuk(false);setPanel('');}}>Oke, ekspor</button>
      <button onClick={()=>setPanel('')}>Batal</button>
    </div></div>}

  {panel==='impor'&&<div className="panelEkspor reveal">
    <h3>Impor karyawan (.xlsx / .csv, 54 kolom)</h3>
    <p className="muted">Format sama dengan file ekspor karyawan (Employee ID, Full Name, Organization, Job Position, …).
    Pratinjau kualitas tampil dulu sebelum data diterapkan.
    {!isSuper&&' Sebagai Admin, kolom NPWP/NIK KTP/bank/BPJS/pajak tidak disimpan.'}
    {!server&&' Mode lokal: data tersimpan di browser ini saja — jangan impor data asli perusahaan ke halaman publik.'}</p>
    <div className="row wrap">
      <label className="fileBtn">Pilih file .xlsx/.csv<input type="file" accept=".xlsx,.csv" hidden
        onChange={e=>{const f=e.target.files?.[0];if(f)pilihFile(f);e.target.value='';}}/></label>
      <button onClick={unduhTemplate}>Unduh template</button>
      <button onClick={()=>{setPanel('');setHasilBaca(null);}}>Tutup</button>
    </div>
    {sibuk&&<p className="muted">Membaca file…</p>}
    {hasilBaca&&analisis&&<div className="imporPreview">
      <div className="grid4">
        <div className="stat"><b>{analisis.total}</b><span>Baris terbaca</span></div>
        <div className="stat"><b>{analisis.aktif} aktif · {analisis.resign} resign</b><span>Berdasarkan Resign Date</span></div>
        <div className="stat"><b>{analisis.kolomDikenal}/{analisis.kolomTotal}</b><span>Kolom dikenal</span></div>
        <div className="stat"><b>{analisis.organisasi}</b><span>Organisasi</span></div>
      </div>
      <ul className="imporCatatan">
        <li>Status: {Object.entries(analisis.status).map(([k,v])=>k+' '+v).join(' · ')}</li>
        {analisis.duplikatId>0&&<li className="warnText">Duplikat Employee ID: {analisis.duplikatId} nilai — baris terakhir yang dipakai saat perbarui.</li>}
        {analisis.duplikatEmail>0&&<li className="warnText">Duplikat email: {analisis.duplikatEmail} nilai — akun login ESS perlu email unik, cek sebelum undang.</li>}
        {analisis.duplikatNikKtp>0&&<li className="warnText">Duplikat NIK KTP: {analisis.duplikatNikKtp} nilai — kemungkinan salah input, perlu dibersihkan di sumber.</li>}
        {analisis.intiKurang>0&&<li className="warnText">{analisis.intiKurang} baris data inti kurang (ID/nama/organisasi/posisi/tanggal masuk/email) — baris tanpa nama/organisasi dilewati; baris tanpa Employee ID diberi ID JWN baru.</li>}
        {analisis.tanggalRusak>0&&<li className="warnText">{analisis.tanggalRusak} tanggal tidak terbaca — dikosongkan saat impor.</li>}
        {analisis.kolomTakDikenal.length>0&&<li>Kolom tidak dikenal (diabaikan): {analisis.kolomTakDikenal.join(', ')}</li>}
        {analisis.kolomKosong.length>0&&<li>Kolom kosong semua: {analisis.kolomKosong.join(', ')}</li>}
      </ul>
      <div className="row wrap">
        <label className="check"><input type="radio" name="modeImpor" checked={modeImpor==='perbarui'} onChange={()=>setModeImpor('perbarui')}/> Tambah + perbarui berdasarkan Employee ID / ID sumber</label>
        <label className="check"><input type="radio" name="modeImpor" checked={modeImpor==='tambah'} onChange={()=>setModeImpor('tambah')}/> Tambah yang baru saja</label>
        <button className="primary" disabled={sibuk} onClick={async()=>{setSibuk(true);
          const ok=await imporKaryawan(hasilBaca.rows,modeImpor);setSibuk(false);
          if(ok){setHasilBaca(null);setPanel('');setCakupan('semua');setHalaman(1);}}}>Terapkan impor</button>
      </div>
    </div>}
  </div>}

  <div className="tableWrap"><table><thead><tr><th>Karyawan</th><th>Employee ID</th><th>Organisasi</th><th>Level</th><th>Status</th>{cakupan!=='aktif'&&<><th>Tanggal resign</th><th>Alasan resign</th></>}<th>Shift</th><th>Saldo cuti tahunan</th><th>Aksi</th></tr></thead><tbody>
  {tampil.map((e:Emp)=><tr key={e.id} className={empAksi===e.id?'attRowOpen':''}><td><button type="button" className="empNameBtn" onClick={()=>bukaProfil(e.id)} title={'Lihat profil '+e.name} aria-label={'Lihat profil '+e.name}><span className="avatar sm">{initials(e.name)}</span><span className="empNameText">{e.name}{e.position&&<small className="cellSub">{e.position}</small>}</span></button></td><td>{e.nik}</td><td>{e.dept}</td><td>{e.levelRaw||e.level}</td>
  <td><span className={'tag '+(resign(e)?'badTag':'ok')}>{resign(e)?'Resign':e.status}</span></td>
  {cakupan!=='aktif'&&<><td>{resign(e)?(e.resignDate||'-'):'-'}</td><td>{resign(e)?(e.resignReason||'-'):'-'}</td></>}
  <td>{e.shift==='OFF'?<span className="offBadge">OFF</span>:e.shift}</td><td>{e.leaveBalance} hari</td>
  <td className="aksiCell"><button className="aksiBtn" aria-haspopup="menu" aria-expanded={empAksi===e.id} onClick={()=>setEmpAksi(empAksi===e.id?0:e.id)}>Aksi <Icon n="chevD" size={14}/></button>
    {empAksi===e.id&&<div className="aksiMenu" role="menu">
      <button onClick={()=>{setEmpAksi(0);bukaProfil(e.id)}}>Lihat profil</button>
      <button onClick={()=>{setEmpAksi(0);setModal({type:'emp',emp:e})}}>Ubah data</button>
      {!resign(e)
        ?<button onClick={()=>{setEmpAksi(0);onLifecycle('onboarding',e.id)}}>Checklist Onboarding<small className="cellSub">Karyawan aktif / baru masuk</small></button>
        :<button onClick={()=>{setEmpAksi(0);onLifecycle('offboarding',e.id)}}>Checklist Offboarding<small className="cellSub">Khusus karyawan resign</small></button>}
      {!resign(e)
        ?<button onClick={()=>{setEmpAksi(0);onResign(e)}}>Resign…<small className="cellSub">Data & riwayat tetap tersimpan</small></button>
        :<button onClick={()=>{setEmpAksi(0);if(confirm('Aktifkan kembali '+e.name+'? Status kembali Tetap dan tanggal resign dikosongkan.'))onReactivate(e)}}>Aktifkan kembali</button>}
      <button className="dangerMenu" onClick={()=>{setEmpAksi(0);
        if(confirm('HAPUS '+e.name+' ('+e.nik+') dari daftar karyawan?\n\nIni BUKAN resign: karyawan hilang dari daftar dan tidak bisa dipulihkan dari menu ini.\nKalau karyawan berhenti bekerja, pakai menu Resign agar data & riwayatnya tetap tersimpan.'))onDelete(e)}}>Hapus karyawan…<small className="cellSub">Hilang dari daftar, bukan resign</small></button>
    </div>}</td></tr>)}
  {tampil.length===0&&<tr><td colSpan={cakupan==='aktif'?8:10}><p className="emptyNote">{cakupan==='resign'?'Belum ada data karyawan resign.':'Tidak ada karyawan pada filter ini.'}</p></td></tr>}
  </tbody></table></div>
  <div className="inboxPager">
    <button disabled={hal<=1} onClick={()=>setHalaman(hal-1)}>‹ Sebelumnya</button>
    <span className="muted">Halaman {hal} dari {totalHalaman} · {rows.length} karyawan</span>
    <button disabled={hal>=totalHalaman} onClick={()=>setHalaman(hal+1)}>Berikutnya ›</button>
  </div>
 </section></div>;
}

// Profil karyawan — Info pribadi: data dasar, keluarga, kontak darurat.
// Semua nilai awal dummy/contoh; tidak menyalin data asli dari referensi.
function InfoPribadi({orang,user,isKaryawan,say,simpanServer}:any){
 const key='personal-'+(orang?.id||'saya');
 const bawaan=()=>({
  nama:orang?.name||user.name,email:orang?.email||user.email||'',
  telepon:orang?.phone||'',teleponTambahan:orang?.phoneAlt||'',
  tempatLahir:orang?.birthPlace||'',tanggalLahir:orang?.birthDate||'',
  gender:orang?.gender||'',marital:orang?.marital||'',
  blood:orang?.blood||'',religion:orang?.religion||'',
  nikKtp:orang?.nikKtp||'',alamatKtp:orang?.addressKtp||orang?.address||'',kodePos:'',
  alamatDomisili:orang?.addressDomisili||'',paspor:orang?.passport||'',pasporExp:orang?.passportExp||'',
  keluarga:[],darurat:[]});
 const awal=()=>({...bawaan(),...load(key,{})});
 const [d,setD]=useState<any>(awal);
 const [bagian,setBagian]=useState('dasar');
 const [editDasar,setEditDasar]=useState(false);
 const [editIdentitas,setEditIdentitas]=useState(false);
 useEffect(()=>{setD(awal());setBagian('dasar');setEditDasar(false);setEditIdentitas(false)},[orang?.id]);
 const set=(k:string,v:any)=>setD({...d,[k]:v});
 const ubahBaris=(grup:string,i:number,k:string,v:string)=>setD({...d,[grup]:d[grup].map((r:any,j:number)=>j===i?{...r,[k]:v}:r)});
 const tambahBaris=(grup:string)=>setD({...d,[grup]:[...d[grup],grup==='keluarga'
   ?{nama:'',hubungan:'Saudara',tanggalLahir:'',pekerjaan:'',telepon:''}
   :{nama:'',hubungan:'Keluarga',telepon:'',alamat:''}]});
 const hapusBaris=(grup:string,i:number)=>setD({...d,[grup]:d[grup].filter((_:any,j:number)=>j!==i)});
 const simpan=async()=>{if(simpanServer&&orang?.id&&!await simpanServer('personal',orang.id,d))return;
   localStorage.setItem('lockin-'+key,JSON.stringify(d));setEditDasar(false);setEditIdentitas(false);
   say('Info pribadi '+(orang?.name||user.name)+' tersimpan.');};
 const batal=()=>{setD(awal());setEditDasar(false);setEditIdentitas(false)};
 const umur=(()=>{if(!d.tanggalLahir)return '';const a=new Date(d.tanggalLahir+'T00:00:00'),b=new Date();
   let y=b.getFullYear()-a.getFullYear();const m=b.getMonth()-a.getMonth();
   if(m<0||(m===0&&b.getDate()<a.getDate()))y--;return y>=0&&y<120?y+' tahun':''})();
 const tglLahir=d.tanggalLahir?new Date(d.tanggalLahir+'T00:00:00').toLocaleDateString('id-ID',{day:'2-digit',month:'short',year:'numeric'}):'-';
 const baris=(label:string,k:string,edit:boolean,tipe='text',opsi?:string[])=>(
   <div className="detailRow" key={k}><span>{label}</span>
   {edit?(opsi
     ?<PilihCustom value={d[k]} onChange={e=>set(k,e.target.value)}>{opsi.map(x=><option key={x}>{x}</option>)}</PilihCustom>
     :<input type={tipe} value={d[k]||''} required={['nama','email','tanggalLahir'].includes(k)} onChange={e=>set(k,e.target.value)}/>)
   :<b>{k==='tanggalLahir'?<>{tglLahir}{umur&&<em className="ageChip">{umur}</em>}</>:(d[k]||'-')}</b>}
   </div>);
 const tombolEdit=(edit:boolean,setEdit:any)=>edit
   ?<span className="row detailEditBtns"><button type="button" className="primary small" onClick={simpan}>Simpan</button><button type="button" className="small" onClick={batal}>Batal</button></span>
   :<button type="button" className="small detailEditBtns" onClick={()=>setEdit(true)}>Ubah</button>;
 return <div className="personalWrap">
  <h2 className="waktuTitle">Pribadi</h2>
  <div className="personalTabsBar" role="tablist" aria-label="Bagian info pribadi">
   {[['dasar','Data dasar'],['keluarga','Keluarga'],['darurat','Kontak darurat']].map(([k,l])=>
    <button type="button" role="tab" aria-selected={bagian===k} key={k} className={bagian===k?'on':''} onClick={()=>setBagian(k)}>{l}</button>)}
  </div>
  {bagian==='dasar'&&<>
   <div className="detailSection personalSection">
    <div className="detailSide"><h3>Data pribadi</h3>
     <p className="muted">Alamat email adalah identitasmu di Lockin dan dipakai untuk masuk.</p></div>
    <div className="detailList">
     <div className="detailEditRow">{tombolEdit(editDasar,setEditDasar)}</div>
     {baris('Nama lengkap','nama',editDasar)}
     {baris('Nomor telepon','telepon',editDasar,'tel')}
     {baris('Email','email',editDasar,'email')}
     {baris('Nomor telepon tambahan','teleponTambahan',editDasar,'tel')}
     {baris('Tempat lahir','tempatLahir',editDasar)}
     {baris('Tanggal lahir','tanggalLahir',editDasar,'date')}
     {baris('Jenis kelamin','gender',editDasar,'text',['Laki-laki','Perempuan'])}
     {baris('Status perkawinan','marital',editDasar,'text',['Belum menikah','Menikah','Cerai'])}
     {baris('Golongan darah','blood',editDasar,'text',['-','A','B','AB','O'])}
     {baris('Agama','religion',editDasar,'text',['Islam','Kristen','Katolik','Hindu','Buddha','Konghucu','Lainnya'])}
    </div>
   </div>
   <div className="detailSection personalSection">
    <div className="detailSide"><h3>Identitas &amp; Alamat</h3>
     </div>
    <div className="detailList">
     <div className="detailEditRow">{tombolEdit(editIdentitas,setEditIdentitas)}</div>
     {baris('NIK (NPWP 16 digit)','nikKtp',editIdentitas)}
     {baris('Alamat KTP','alamatKtp',editIdentitas)}
     {baris('Kode pos','kodePos',editIdentitas)}
     {baris('Alamat domisili','alamatDomisili',editIdentitas)}
     {baris('Nomor paspor','paspor',editIdentitas)}
     {baris('Tanggal kedaluwarsa paspor','pasporExp',editIdentitas,'date')}
    </div>
   </div>
  </>}
  {bagian==='keluarga'&&<div className="wizardForm personalForm">
   <div className="headRow"><h3>Informasi keluarga</h3><button className="primary" onClick={()=>tambahBaris('keluarga')}><Icon n="plus" size={17}/>Tambah anggota keluarga</button></div>
   {d.keluarga.length===0&&<p className="emptyNote">Belum ada data keluarga.</p>}
   {d.keluarga.map((r:any,i:number)=><div className="personalRow" key={i}>
    <div className="form2">
     <label>Nama<input value={r.nama} required placeholder="Nama anggota keluarga (contoh)" onChange={e=>ubahBaris('keluarga',i,'nama',e.target.value)}/></label>
     <label>Hubungan<PilihCustom value={r.hubungan} onChange={e=>ubahBaris('keluarga',i,'hubungan',e.target.value)}>{['Ayah','Ibu','Pasangan','Anak','Saudara','Lainnya'].map(x=><option key={x}>{x}</option>)}</PilihCustom></label>
     <label>Tanggal lahir<TanggalCustom value={r.tanggalLahir} onChange={e=>ubahBaris('keluarga',i,'tanggalLahir',e.target.value)}/></label>
     <label>Pekerjaan<input value={r.pekerjaan} onChange={e=>ubahBaris('keluarga',i,'pekerjaan',e.target.value)}/></label>
     <label>Nomor telepon<input value={r.telepon} onChange={e=>ubahBaris('keluarga',i,'telepon',e.target.value)}/></label>
    </div>
    <button className="small danger" onClick={()=>{if(confirm('Hapus anggota keluarga ini?'))hapusBaris('keluarga',i)}}>Hapus</button>
   </div>)}
   <div className="row wrap"><button className="primary" onClick={simpan}>Simpan info pribadi</button>
   <small className="muted">Tersimpan di browser ini pada mode lokal. Versi VPS masuk database perusahaan.</small></div>
  </div>}
  {bagian==='darurat'&&<div className="wizardForm personalForm">
   <div className="headRow"><h3>Kontak darurat</h3><button className="primary" onClick={()=>tambahBaris('darurat')}><Icon n="plus" size={17}/>Tambah kontak darurat</button></div>
   {d.darurat.length===0&&<p className="emptyNote">Belum ada kontak darurat.</p>}
   {d.darurat.map((r:any,i:number)=><div className="personalRow" key={i}>
    <div className="form2">
     <label>Nama kontak<input value={r.nama} required placeholder="Nama kontak darurat (contoh)" onChange={e=>ubahBaris('darurat',i,'nama',e.target.value)}/></label>
     <label>Hubungan<PilihCustom value={r.hubungan} onChange={e=>ubahBaris('darurat',i,'hubungan',e.target.value)}>{['Keluarga','Pasangan','Orang tua','Saudara','Teman','Lainnya'].map(x=><option key={x}>{x}</option>)}</PilihCustom></label>
     <label>Nomor telepon darurat<input value={r.telepon} required onChange={e=>ubahBaris('darurat',i,'telepon',e.target.value)}/></label>
     <label>Alamat kontak<input value={r.alamat} onChange={e=>ubahBaris('darurat',i,'alamat',e.target.value)}/></label>
    </div>
    <button className="small danger" onClick={()=>{if(confirm('Hapus kontak darurat ini?'))hapusBaris('darurat',i)}}>Hapus</button>
   </div>)}
   <div className="row wrap"><button className="primary" onClick={simpan}>Simpan info pribadi</button>
   <small className="muted">Tersimpan di browser ini pada mode lokal. Versi VPS masuk database perusahaan.</small></div>
  </div>}
 </div>;
}

// Profil karyawan — Pendidikan & pengalaman / Info tambahan (dummy, lokal).
function InfoTambahanProfil({orang,mode,say,simpanServer}:any){
 const key='profil-'+mode+'-'+(orang?.id||'saya');
 const fields:[string,string][]=mode==='pendidikan'
  ?[['tingkat','Tingkat pendidikan terakhir'],['sekolah','Nama sekolah / kampus'],
    ['jurusan','Jurusan'],['tahunLulus','Tahun lulus'],
    ['pengalaman','Pengalaman kerja sebelumnya']]
  :[['bahasa','Bahasa'],['keahlian','Keahlian'],['catatan','Catatan tambahan']];
 const awal=()=>({...Object.fromEntries(fields.map(([k])=>[k,''])),...load(key,{})});
 const [d,setD]=useState<any>(awal); const [edit,setEdit]=useState(false);
 useEffect(()=>{setD(awal());setEdit(false)},[orang?.id,mode]);
 const simpan=async()=>{if(simpanServer&&orang?.id&&!await simpanServer(mode,orang.id,d))return;
   localStorage.setItem('lockin-'+key,JSON.stringify(d));setEdit(false);
   say((mode==='pendidikan'?'Pendidikan & pengalaman':'Info tambahan')+' tersimpan.');};
 return <div className="personalWrap">
  <h2 className="waktuTitle">{mode==='pendidikan'?'Pendidikan & pengalaman':'Info tambahan'}</h2>
  <p className="muted personalNote">Belum diisi berarti kosong — isi sesuai data karyawan.</p>
  <div className="detailSection personalSection">
   <div className="detailSide"><h3>{mode==='pendidikan'?'Riwayat pendidikan':'Keterangan lain'}</h3></div>
   <div className="detailList">
    <div className="detailEditRow">{edit
      ?<span className="row detailEditBtns"><button type="button" className="primary small" onClick={simpan}>Simpan</button>
       <button type="button" className="small" onClick={()=>{setD(awal());setEdit(false)}}>Batal</button></span>
      :<button type="button" className="small detailEditBtns" onClick={()=>setEdit(true)}>Ubah</button>}</div>
    {fields.map(([k,label])=><div className="detailRow" key={k}><span>{label}</span>
      {edit?<input value={d[k]||''} onChange={e=>setD({...d,[k]:e.target.value})}/>:<b>{d[k]||'-'}</b>}</div>)}
   </div>
  </div>
 </div>;
}

// Profil karyawan — Kepegawaian & Info penggajian (seperti referensi).
// SEMUA nilai dummy/contoh: nama perusahaan contoh, NIK/rekening/BPJS nol,
// nominal simulasi. Tidak menyalin nama/NIK/rekening/BPJS asli dari screenshot.
const rp=(n:number)=>'Rp'+Number(n||0).toLocaleString('id-ID');
function BarisDetail({label,value}:{label:string;value:any}){
 return <div className="detailRow"><span>{label}</span><b>{value??'-'}</b></div>;
}
function Kepegawaian({orang,rute,say,bisaUbah,simpanServer}:any){
 const key='employment-'+(orang?.id||'saya');
 const awal=()=>load(key,{
  perusahaan:'PT Jumpwin Sports Indonesia',barcode:orang?.barcode||'',organisasi:orang?.dept||'',
  posisi:orang?.position||'',level:orang?.level||'Operator',status:orang?.status||'Tetap',
  cabang:orang?.branch||'',bergabung:orang?.join||'',akhirStatus:orang?.endDate||'',grade:orang?.grade||'',kelas:orang?.kelas||''});
 const [d,setD]=useState<any>(awal); const [edit,setEdit]=useState(false); const [subTab,setSubTab]=useState('approval');
 useEffect(()=>{setD(awal());setEdit(false)},[orang?.id]);
 const set=(k:string,v:string)=>setD({...d,[k]:v});
 const simpan=async()=>{if(simpanServer&&orang?.id&&!await simpanServer('employment',orang.id,d))return;
  localStorage.setItem('lockin-'+key,JSON.stringify(d));setEdit(false);
  say('Data kepegawaian '+(orang?.name||'')+' tersimpan.');};
 const masa=(()=>{if(!d.bergabung)return '';const a=new Date(d.bergabung),b=new Date();
  let bln=(b.getFullYear()-a.getFullYear())*12+(b.getMonth()-a.getMonth());
  if(b.getDate()<a.getDate())bln--; if(bln<0)bln=0;
  return `${Math.floor(bln/12)} tahun ${bln%12} bulan`;})();
 const atasan=(rute||RUTE_AWAL)[orang?.level];
 const jalur=atasan?('Jabatan '+atasan):'Super Admin (default)';
 const field=(label:string,k:string,type='text')=>edit
  ?<div className="detailRow"><span>{label}</span><input type={type} value={d[k]} onChange={e=>set(k,e.target.value)}/></div>
  :<BarisDetail label={label} value={k==='bergabung'?(d.bergabung?d.bergabung+' · '+masa:'-'):(d[k]||'-')}/>;
 return <div>
  <div className="headRow"><div><h2 className="waktuTitle">Kepegawaian</h2>
   <p className="muted">Data kepegawaian terkait perusahaan.</p></div>
   {bisaUbah&&(edit
     ?<span className="row"><button className="primary" onClick={simpan}>Simpan</button><button onClick={()=>{setD(awal());setEdit(false)}}>Batal</button></span>
     :<button onClick={()=>setEdit(true)}>Ubah</button>)}</div>
  <div className="detailSection">
   <div className="detailSide"><h3>Data kepegawaian</h3><p className="muted">Informasi data terkait perusahaan.</p></div>
   <div className="detailList">
    {field('Nama perusahaan','perusahaan')}
    <BarisDetail label="ID karyawan" value={orang?.nik||'-'}/>
    {field('Barcode','barcode')}
    {field('Nama organisasi / departemen','organisasi')}
    {field('Posisi jabatan (job position)','posisi')}
    {edit?<div className="detailRow"><span>Level jabatan</span><PilihCustom value={d.level} onChange={e=>set('level',e.target.value)}>{JABATAN.map(x=><option key={x}>{x}</option>)}</PilihCustom></div>
         :<BarisDetail label="Level jabatan" value={d.level}/>}
    {edit?<div className="detailRow"><span>Status kepegawaian</span><PilihCustom value={d.status} onChange={e=>set('status',e.target.value)}>{['Tetap','Kontrak','Percobaan','Pelatihan','Resign'].map(x=><option key={x}>{x}</option>)}</PilihCustom></div>
         :<BarisDetail label="Status kepegawaian" value={d.status}/>}
    {field('Cabang','cabang')}
    {field('Tanggal bergabung','bergabung','date')}
    {field('Tanggal akhir status kepegawaian','akhirStatus','date')}
    {field('Grade','grade')}
    {field('Kelas','kelas')}
    <BarisDetail label="Jalur persetujuan (approval line)" value={jalur}/>
    <BarisDetail label="Manajer" value={orang?.manager||'-'}/>
   </div>
  </div>
  <div className="detailSection">
   <div className="detailSide"><h3>Bawahan langsung</h3></div>
   <div className="detailList">
    <div className="cutiTabs personalTabs">
     {[['approval','JALUR PERSETUJUAN'],['manajer','MANAJER']].map(([k,l])=>
      <button key={k} className={subTab===k?'on':''} onClick={()=>setSubTab(k)}>{l}</button>)}
    </div>
    <p className="emptyNote">{subTab==='approval'
      ?'Belum ada bawahan langsung lewat jalur persetujuan.'
      :'Belum ada bawahan langsung sebagai manajer.'}</p>
   </div>
  </div>
 </div>;
}
function InfoPenggajian({orang,isKaryawan,say,go,simpanServer}:any){
 const key='payrollinfo-'+(orang?.id||'saya');
 const ptkpAwal=()=>{try{return (JSON.parse(localStorage.getItem('lockin-ptkp')||'{}'))[orang?.id]||'TK/0'}catch{return 'TK/0'}};
 const awal=()=>load(key,{
  mataUang:'IDR (bawaan)',gajiPokok:0,tipeGaji:'Bulanan',jadwal:'Bawaan perusahaan',
  prorata:'Berdasarkan hari kerja',lembur:'Berhak lembur',jadwalLembur:'-',costCenter:'Belum diatur',kategoriCost:'Belum diatur',
  bank:orang?.bankName||'',rekening:orang?.bankAccount||'',pemilik:orang?.bankHolder||'',
  npwp15:'',nikNpwp:orang?.nikKtp||'',ptkp:ptkpAwal(),metodePajak:'Gross',
  pajakGaji:'Kena pajak',tanggalPajak:'-',statusPajak:'Pegawai Tetap',nettoAwal:0,pphDibayar:0,
  jenisDok:'-',nomorDok:'-',tanggalDok:'-',
  bpjsTk:orang?.bpjsTk||'',nppBpjs:'Bawaan perusahaan',tanggalBpjsTk:orang?.join||'',
  bpjsKes:orang?.bpjsKes||'',keluargaBpjs:'',tanggalBpjsKes:orang?.join||'',
  biayaBpjsKes:'Ditanggung karyawan',biayaJht:'Ditanggung karyawan',biayaPensiun:'Ditanggung karyawan',
  tanggalPensiun:orang?.join||'',
  tunjanganProfesi:0,tunjanganPosisi:0,potonganTelat:0,potonganPph:0});
 const [d,setD]=useState<any>(awal); const [edit,setEdit]=useState(''); const [lihatGaji,setLihatGaji]=useState(false);
 useEffect(()=>{setD(awal());setEdit('');setLihatGaji(false)},[orang?.id]);
 const set=(k:string,v:any)=>setD({...d,[k]:v});
 const simpan=async(bagian:string)=>{if(simpanServer&&orang?.id&&!await simpanServer('payrollinfo',orang.id,d))return;
  localStorage.setItem('lockin-'+key,JSON.stringify(d));setEdit('');
  say(bagian+' '+(orang?.name||'')+' tersimpan.');};
 const bisaUbah=!isKaryawan; // Super Admin mengubah; ESS hanya melihat miliknya
 const kepala=(judul:string,id:string)=>bisaUbah?(edit===id
     ?<span className="row detailEditBtns"><button className="primary small" onClick={()=>simpan(judul)}>Simpan</button><button className="small" onClick={()=>{setD(awal());setEdit('')}}>Batal</button></span>
     :<button className="small detailEditBtns" onClick={()=>setEdit(id)}>Ubah</button>):null;
 const teks=(bagian:string,label:string,k:string,type='text')=>edit===bagian
  ?<div className="detailRow"><span>{label}</span>{type==='number'
      ?<NominalRupiah value={d[k]} onChangeValue={(v:number)=>set(k,v)}/>
      :<input type={type} value={d[k]} onChange={e=>set(k,e.target.value)}/>}</div>
  :<BarisDetail label={label} value={type==='number'?rp(d[k]):(d[k]||'-')}/>;
 const pilih=(bagian:string,label:string,k:string,opsi:string[])=>edit===bagian
  ?<div className="detailRow"><span>{label}</span><PilihCustom value={d[k]} onChange={e=>set(k,e.target.value)}>{opsi.map(x=><option key={x}>{x}</option>)}</PilihCustom></div>
  :<BarisDetail label={label} value={d[k]}/>;
 return <div className="payrollInfoWrap">
  <h2 className="waktuTitle">Info penggajian</h2>
  <p className="muted payrollDummyNote">{isKaryawan?'Penggajian dirimu sendiri (ESS).':'Khusus Super Admin.'} Kosong berarti belum diisi Super Admin. Hitungan resmi mengikuti aturan payroll perusahaan.</p>

  <div className="detailSection payrollSection"><div className="detailSide"><h3>Gaji</h3></div>
   <div className="detailList"><div className="detailEditRow">{kepala('Gaji','gaji')}</div>
    {pilih('gaji','Mata uang','mataUang',['IDR (bawaan)','USD','SGD'])}
    {edit==='gaji'
      ?<div className="detailRow"><span>Gaji pokok (Rp)</span><NominalRupiah value={d.gajiPokok} onChangeValue={(v:number)=>set('gajiPokok',v)}/></div>
      :<div className="detailRow"><span>Gaji pokok</span><b>{lihatGaji?rp(d.gajiPokok):'••••••'}
        <button className="iconBtn" aria-label={lihatGaji?'Sembunyikan gaji pokok':'Tampilkan gaji pokok'} onClick={()=>setLihatGaji(!lihatGaji)}><Icon n="eye" size={17}/></button></b></div>}
    {pilih('gaji','Tipe gaji','tipeGaji',['Bulanan','Harian','Mingguan'])}
    {pilih('gaji','Jadwal pembayaran','jadwal',['Bawaan perusahaan','Akhir bulan','Tanggal 25','Tanggal 1'])}
    {pilih('gaji','Pengaturan prorata','prorata',['Berdasarkan hari kerja','Berdasarkan hari kalender','Tidak prorata'])}
    {pilih('gaji','Pengaturan lembur','lembur',['Berhak lembur','Tidak berhak lembur'])}
    {teks('gaji','Jadwal pembayaran lembur','jadwalLembur')}
    {teks('gaji','Pusat biaya (cost center)','costCenter')}
    {teks('gaji','Kategori pusat biaya','kategoriCost')}
   </div></div>

  <div className="detailSection payrollSection"><div className="detailSide"><h3>Informasi bank</h3></div>
   <div className="detailList"><div className="detailEditRow">{kepala('Informasi bank','bank')}</div>
    {pilih('bank','Nama bank','bank',['','BCA','BRI','Mandiri','BNI','Lainnya'])}
    {teks('bank','Nomor rekening','rekening')}
    {teks('bank','Pemilik rekening','pemilik')}
   </div></div>

  <div className="detailSection payrollSection"><div className="detailSide"><h3>Konfigurasi pajak</h3></div>
   <div className="detailList"><div className="detailEditRow">{kepala('Konfigurasi pajak','pajak')}</div>
    {teks('pajak','NPWP 15 digit (lama)','npwp15')}
    {teks('pajak','NIK (NPWP 16 digit)','nikNpwp')}
    {pilih('pajak','Status PTKP','ptkp',['TK/0','TK/1','TK/2','TK/3','K/0','K/1','K/2','K/3'])}
    {pilih('pajak','Metode pajak','metodePajak',['Gross','Gross up','Netto'])}
    {pilih('pajak','Pajak gaji','pajakGaji',['Kena pajak','Tidak kena pajak'])}
    {teks('pajak','Tanggal kena pajak','tanggalPajak','date')}
    {pilih('pajak','Status pajak karyawan','statusPajak',['Pegawai Tetap','Pegawai Tidak Tetap','Bukan Pegawai'])}
    {teks('pajak','Netto awal (beginning netto)','nettoAwal','number')}
    {teks('pajak','PPh 21 sudah dibayar','pphDibayar','number')}
    {teks('pajak','Jenis dokumen referensi bukti potong','jenisDok')}
    {teks('pajak','Nomor dokumen referensi bukti potong','nomorDok')}
    {teks('pajak','Tanggal dokumen referensi bukti potong','tanggalDok','date')}
   </div></div>

  <div className="detailSection payrollSection"><div className="detailSide"><h3>Konfigurasi BPJS</h3></div>
   <div className="detailList"><div className="detailEditRow">{kepala('Konfigurasi BPJS','bpjs')}</div>
    {teks('bpjs','BPJS Ketenagakerjaan','bpjsTk')}
    {pilih('bpjs','NPP BPJS Ketenagakerjaan','nppBpjs',['Bawaan perusahaan'])}
    {teks('bpjs','Tanggal BPJS Ketenagakerjaan','tanggalBpjsTk','date')}
    {teks('bpjs','BPJS Kesehatan','bpjsKes')}
    {teks('bpjs','Keluarga BPJS Kesehatan','keluargaBpjs')}
    {teks('bpjs','Tanggal BPJS Kesehatan','tanggalBpjsKes','date')}
    {pilih('bpjs','Biaya BPJS Kesehatan','biayaBpjsKes',['Ditanggung karyawan','Ditanggung perusahaan','Dibagi'])}
    {pilih('bpjs','Biaya JHT','biayaJht',['Ditanggung karyawan','Ditanggung perusahaan','Dibagi'])}
    {pilih('bpjs','Biaya Jaminan Pensiun','biayaPensiun',['Ditanggung karyawan','Ditanggung perusahaan','Dibagi'])}
    {teks('bpjs','Tanggal Jaminan Pensiun','tanggalPensiun','date')}
   </div></div>

  <div className="detailSection payrollSection"><div className="detailSide"><h3>Komponen penggajian</h3></div>
   <div className="detailList"><div className="detailEditRow">{kepala('Komponen penggajian','komponen')}</div>
    <div className="payrollDefault">KOMPONEN PENGGAJIAN</div>
    {teks('komponen','Tunjangan Profesi','tunjanganProfesi','number')}
    {teks('komponen','Tunjangan Posisi','tunjanganPosisi','number')}
    {edit==='komponen'
      ?<div className="detailRow"><span>Potongan Keterlambatan (Rp)</span><NominalRupiah value={d.potonganTelat} onChangeValue={(v:number)=>set('potonganTelat',v)}/></div>
      :<div className="detailRow"><span>Potongan Keterlambatan</span><b>{rp(d.potonganTelat)} <span className="tag">Formula</span></b></div>}
    {teks('komponen','Potongan PPh 21','potonganPph','number')}
    {(()=>{const gajiPokok=Number(d.gajiPokok)||0;
      const bpjs=hitungBpjsKaryawan(gajiPokok,d);
      const persenKesPerusahaan=d.biayaBpjsKes==='Ditanggung perusahaan'?'5%':'4%';
      return <>
        <div className="payrollDefault">BPJS OTOMATIS DARI GAJI POKOK {rp(gajiPokok)} (TUNJANGAN TIDAK DIHITUNG)</div>
        <BarisDetail label="BPJS Kesehatan karyawan (1% gaji pokok, plafon Rp12 jt)" value={rp(bpjs.kes)}/>
        <BarisDetail label={`BPJS Kesehatan perusahaan (${persenKesPerusahaan} gaji pokok, tidak memotong gaji)`} value={rp(bpjs.kesPerusahaan)}/>
        <BarisDetail label="JHT karyawan (2% gaji pokok)" value={rp(bpjs.jht)}/>
        <BarisDetail label="Jaminan Pensiun karyawan (1% gaji pokok, plafon Rp10.547.400)" value={rp(bpjs.jp)}/>
        <BarisDetail label="Total potongan BPJS karyawan" value={rp(bpjs.total)}/>
        <p className="muted">Terhitung otomatis dari gaji pokok saja. BPJS Kesehatan total 5%: karyawan 1% dan perusahaan 4%; iuran perusahaan tampil di slip HP user sebagai informasi, tidak mengurangi gaji bersih. Simulasi — hitungan resmi mengikuti aturan payroll perusahaan.</p>
      </>})()}
    <BarisDetail label="Total tunjangan komponen" value={rp(Number(d.tunjanganProfesi)+Number(d.tunjanganPosisi))}/>
   </div></div>
  <div className="row wrap payrollBottom"><button className="primary" onClick={()=>go('payroll')}>{isKaryawan?'Lihat slip gaji saya':'Lihat penggajian & pajak'}</button>
  <small className="muted">Tersimpan di browser ini pada mode lokal. Versi VPS masuk database perusahaan dengan akses Super Admin.</small></div>
 </div>;
}

function PengunduranMassal({emps,go,say,onProcess}:any){
 const [sel,setSel]=useState<number[]>([]); const [q,setQ]=useState(''); const [tanggal,setTanggal]=useState(today()); const [alasan,setAlasan]=useState('Pengunduran diri');
 const aktif=emps.filter((e:Emp)=>e.status!=='Resign'&&(e.name+e.nik+e.dept).toLowerCase().includes(q.toLowerCase()));
 const riwayat=emps.filter((e:Emp)=>e.status==='Resign'||!!e.resignDate);
 const toggle=(id:number)=>setSel(sel.includes(id)?sel.filter(x=>x!==id):[...sel,id]);
 return <div className="wizardWrap"><section className="card reveal wizardMain">
  <div className="headRow"><div><h1 className="pageTitle">Pengunduran diri massal</h1><p className="muted">Pilih beberapa karyawan, tentukan tanggal efektif, lalu proses sekaligus. Status berubah menjadi Resign.</p></div>
  <span className="tag warnTag">{sel.length} dipilih</span></div>
  <div className="form2">
   <label>Tanggal efektif<TanggalCustom data-validasi="tanggal-resign" required value={tanggal} onChange={e=>setTanggal(e.target.value)}/></label>
   <label>Alasan<PilihCustom value={alasan} onChange={e=>setAlasan(e.target.value)}><option>Pengunduran diri</option><option>Habis kontrak</option><option>Pensiun</option><option>Lainnya</option></PilihCustom></label>
   <label>Cari karyawan<input placeholder="Nama / NIK / departemen…" value={q} onChange={e=>setQ(e.target.value)}/></label>
   <div className="row wrap" style={{alignItems:'end'}}><button onClick={()=>setSel(aktif.map((e:Emp)=>e.id))}>Pilih semua tampil</button><button onClick={()=>setSel([])}>Bersihkan pilihan</button></div>
  </div>
  <div className="tableWrap" data-validasi="pilih-resign" tabIndex={-1}><table><thead><tr><th></th><th>Karyawan</th><th>NIK</th><th>Departemen</th><th>Jabatan</th><th>Status</th></tr></thead><tbody>
  {aktif.map((e:Emp)=><tr key={e.id}><td><input type="checkbox" checked={sel.includes(e.id)} onChange={()=>toggle(e.id)} aria-label={'Pilih '+e.name}/></td>
   <td><span className="avatar sm">{initials(e.name)}</span> {e.name}</td><td>{e.nik}</td><td>{e.dept}</td><td>{e.level}</td><td><span className="tag ok">{e.status}</span></td></tr>)}
  </tbody></table>{aktif.length===0&&<p className="emptyNote">Tidak ada karyawan aktif yang cocok.</p>}</div>
  <div className="row wrap"><button className="primary" onClick={async()=>{
   if(!tanggal){tandaiSalah('[data-validasi="tanggal-resign"]','Tanggal efektif wajib diisi.');return say('Tanggal efektif wajib diisi.');}
   if(!sel.length){tandaiSalah('[data-validasi="pilih-resign"]','Pilih minimal satu karyawan dulu.');return say('Pilih minimal satu karyawan dulu.');}
   if(confirm(`Proses pengunduran diri ${sel.length} karyawan efektif ${tanggal} (${alasan})? Data mereka tetap tersimpan sebagai Resign, bukan dihapus.`)){if(await onProcess(sel,tanggal,alasan))setSel([])}}}>Proses {sel.length||''} pengunduran diri</button>
  <button onClick={()=>go('employees')}>Kembali ke Daftar karyawan</button></div>
  <h3>Data karyawan resign ({riwayat.length})</h3>
  <p className="muted">Resign bukan hapus: data di bawah tetap tersimpan lengkap dengan tanggal dan alasannya.</p>
  {riwayat.length===0?<p className="emptyNote">Belum ada karyawan berstatus Resign.</p>
  :<div className="tableWrap"><table><thead><tr><th>Karyawan</th><th>Employee ID</th><th>Departemen</th><th>Jabatan</th><th>Tanggal resign</th><th>Alasan</th><th>Status</th></tr></thead><tbody>
   {riwayat.map((e:Emp)=><tr key={e.id}><td><b>{e.name}</b></td><td>{e.nik}</td><td>{e.dept}</td><td>{e.level}</td><td>{e.resignDate||'-'}</td><td>{e.resignReason||'-'}</td><td><span className="tag bad">Resign</span></td></tr>)}
   </tbody></table></div>}
 </section></div>;
}
function ProrataKaryawan({emps,go,say,exportCsv,exportExcel,rowsAwal,simpanServer,hapusServer}:any){
 const [empId,setEmpId]=useState(emps[0]?.id); const [gaji,setGaji]=useState(4500000); const [hariKerja,setHariKerja]=useState(26); const [hariMasuk,setHariMasuk]=useState(13);
 const [rows,setRowsState]=useState<any[]>(rowsAwal||[]);
 const setRows=(next:any[])=>{setRowsState(next);simpanServer?.(next)};
 const emp=emps.find((e:Emp)=>e.id===Number(empId));
 const hasil=hariKerja>0?Math.round(gaji*Math.min(hariMasuk,hariKerja)/hariKerja):0;
 const tambah=()=>{
   if(!emp){tandaiSalah('[data-validasi="prorata-karyawan"]','Pilih karyawan dulu.');return say('Pilih karyawan dulu.');}
   if(!(gaji>0)){tandaiSalah('[data-validasi="prorata-gaji"]','Gaji sebulan harus lebih dari Rp0.');return say('Gaji sebulan harus lebih dari Rp0.');}
   if(!(hariKerja>=1&&hariKerja<=31)){tandaiSalah('[data-validasi="prorata-hari-kerja"]','Hari kerja sebulan harus 1–31 hari.');return say('Hari kerja sebulan harus 1–31 hari.');}
   if(hariMasuk<0||hariMasuk>hariKerja){tandaiSalah('[data-validasi="prorata-hari-masuk"]','Hari masuk tidak boleh lebih dari hari kerja sebulan.');return say('Hari masuk tidak boleh lebih dari hari kerja sebulan.');}
   setRows([{id:Date.now(),empId:emp.id,nama:emp.name,nik:emp.nik,gaji,hariKerja,hariMasuk,prorata:hasil},...rows]);say('Baris prorata '+emp.name+' ditambahkan.');};
 const impor=(f:File)=>{f.text().then(txt=>{const lines=txt.trim().split(/\r?\n/).slice(1).filter(Boolean);
   const parsed=lines.map((ln,i)=>{const c=ln.split(',').map(x=>x.replaceAll('"','').trim());
     const g=Number(c[2]||0),hk=Number(c[3]||26),hm=Number(c[4]||0);
     return{id:Date.now()+i,nama:c[0]||'-',nik:c[1]||'-',gaji:g,hariKerja:hk,hariMasuk:hm,prorata:hk>0?Math.round(g*Math.min(hm,hk)/hk):0}});
   if(parsed.length){setRows([...parsed,...rows]);say(parsed.length+' baris prorata terimpor.')}else say('CSV kosong. Format: Nama,NIK,Gaji,HariKerja,HariMasuk');})};
 return <div className="wizardWrap"><section className="card reveal wizardMain prorataCard">
  <div className="headRow"><div><h1 className="pageTitle">Impor/ekspor prorata</h1><p className="muted">Hitung gaji prorata karyawan masuk/keluar di tengah periode. Khusus Super Admin; simulasi sampai aturan payroll HR final.</p></div>
  <div className="row wrap"><label className="fileBtn">Impor CSV<input type="file" accept=".csv" hidden onChange={e=>{const f=e.target.files?.[0];if(f)impor(f)}}/></label>
  <button className="primary" disabled={!rows.length} onClick={()=>exportExcel('prorata.xlsx',[['Nama','NIK','Gaji','HariKerja','HariMasuk','Prorata'],...rows.map(r=>[r.nama,r.nik,String(r.gaji),String(r.hariKerja),String(r.hariMasuk),String(r.prorata)])])}>Ekspor Excel</button></div></div>
  <div className="form2 prorataForm">
   <label>Karyawan<PilihCustom data-validasi="prorata-karyawan" value={empId} onChange={e=>setEmpId(Number(e.target.value))}>{emps.map((e:Emp)=><option key={e.id} value={e.id}>{e.name} — {e.dept}</option>)}</PilihCustom></label>
   <label>Gaji sebulan (Rp)<NominalRupiah data-validasi="prorata-gaji" required value={gaji} onChangeValue={(v:number)=>setGaji(v)}/></label>
   <label>Hari kerja sebulan<input data-validasi="prorata-hari-kerja" type="number" min="1" max="31" required value={hariKerja} onChange={e=>setHariKerja(Number(e.target.value))}/></label>
   <label>Hari masuk periode ini<input data-validasi="prorata-hari-masuk" type="number" min="0" max="31" required value={hariMasuk} onChange={e=>setHariMasuk(Number(e.target.value))}/></label>
  </div>
  <div className="grid3 prorataStats"><div className="stat"><span>Rumus</span><b>Gaji × hari masuk ÷ hari kerja</b></div>
  <div className="stat"><span>Prorata {emp?.name||''}</span><b>Rp{hasil.toLocaleString('id-ID')}</b></div>
  <div className="stat"><span>Total baris</span><b>{rows.length} · Rp{rows.reduce((a,r)=>a+r.prorata,0).toLocaleString('id-ID')}</b></div></div>
  <div className="row wrap prorataActions"><button className="primary" onClick={tambah}>Tambah ke daftar prorata</button>
  <button onClick={()=>exportCsv('template-prorata.csv',[['Nama','NIK','Gaji','HariKerja','HariMasuk'],['Contoh Karyawan','JWN0001','4500000','26','13']])}>Unduh template CSV</button></div>
  {rows.length===0?<div className="prorataEmpty"><b>Belum ada baris prorata</b><span>Tambah manual dari form di atas, atau impor CSV dengan template yang tersedia.</span></div>
  :<div className="tableWrap prorataTableWrap"><table className="prorataTable"><thead><tr><th>Nama</th><th>NIK</th><th>Gaji</th><th>Hari</th><th>Prorata</th><th>Aksi</th></tr></thead><tbody>
   {rows.map(r=><tr key={r.id}><td>{r.nama}</td><td>{r.nik}</td><td>Rp{r.gaji.toLocaleString('id-ID')}</td><td>{r.hariMasuk}/{r.hariKerja}</td><td><b>Rp{r.prorata.toLocaleString('id-ID')}</b></td>
   <td><button className="small danger" onClick={async()=>{if(hapusServer&&!await hapusServer(r.id))return;setRows(rows.filter(x=>x.id!==r.id))}}>Hapus</button></td></tr>)}
   </tbody><tfoot><tr><td colSpan={4}>Total {rows.length} baris</td><td>Rp{rows.reduce((a:number,r:any)=>a+r.prorata,0).toLocaleString('id-ID')}</td><td/></tr></tfoot></table></div>}
 </section></div>;
}
function PenyesuaianPtkp({emps,go,say,exportExcel,isSuper,simpanServer}:any){
 const [ptkp,setPtkp]=useState<any>(()=>load('ptkp',{})); const [q,setQ]=useState('');
 const rows=emps.filter((e:Emp)=>(e.name+e.nik+e.dept).toLowerCase().includes(q.toLowerCase()));
 const ubah=async(id:number,v:string)=>{if(simpanServer&&!await simpanServer(id,v))return false;const next={...ptkp,[id]:v};setPtkp(next);localStorage.setItem('lockin-ptkp',JSON.stringify(next));return true};
 if(!isSuper)return <div className="wizardWrap"><section className="card reveal wizardMain lockCard">
  <h1 className="pageTitle">Penyesuaian status PTKP</h1>
  <p className="muted">PTKP berhubungan dengan pajak penghasilan, jadi khusus <b>Super Admin</b>. Admin tetap bisa input data karyawan, saldo cuti, absensi, dan jadwal.</p>
  <button className="primary" onClick={()=>go('employees')}>Ke Daftar karyawan</button></section></div>;
 return <div className="wizardWrap"><section className="card reveal wizardMain">
  <div className="headRow"><div><h1 className="pageTitle">Penyesuaian status PTKP</h1><p className="muted">Super Admin: ubah status PTKP per karyawan untuk hitungan pajak. Tersimpan di server VPS; mode lokal tersimpan di browser ini.</p></div>
  <div className="row wrap"><input placeholder="Cari karyawan…" value={q} onChange={e=>setQ(e.target.value)}/>
  <button className="primary" onClick={()=>{exportExcel('ptkp.xlsx',[['NIK','Nama','Departemen','Status PTKP'],...rows.map((e:Emp)=>[e.nik,e.name,e.dept,ptkp[e.id]||'TK/0'])]);say('Status PTKP diekspor Excel.')}}>Ekspor Excel</button></div></div>
  <div className="tableWrap"><table><thead><tr><th>Karyawan</th><th>NIK</th><th>Departemen</th><th>Status PTKP</th></tr></thead><tbody>
  {rows.map((e:Emp)=><tr key={e.id}><td><span className="avatar sm">{initials(e.name)}</span> {e.name}</td><td>{e.nik}</td><td>{e.dept}</td>
   <td><PilihCustom value={ptkp[e.id]||'TK/0'} onChange={async ev=>{if(await ubah(e.id,ev.target.value))say('PTKP '+e.name+' diubah ke '+ev.target.value+'.')}}>
   {['TK/0','TK/1','TK/2','TK/3','K/0','K/1','K/2','K/3'].map(x=><option key={x}>{x}</option>)}</PilihCustom></td></tr>)}
  </tbody></table>{rows.length===0&&<p className="emptyNote">Tidak ada karyawan yang cocok.</p>}</div>
 </section></div>;
}

// ---- Tambah karyawan 4 langkah (dari ikon +): Data pribadi & alamat identitas ->
// Data kepegawaian -> Penggajian -> Undang karyawan.
function WizardTambah({shifts,emps,isSuper,initialRole,say,go,onCancel,onSave}:any){
 const [step,setStep]=useState(1); const [err,setErr]=useState('');
 const [d,setD]=useState<any>({first:'',last:'',email:'',phone:'',phone2:'',birthPlace:'',birthDate:'',gender:'Laki-laki',marital:'',blood:'',religion:'',
  ktp:'',passport:'',passportExpiry:'',postal:'',citizenAddress:'',sameAddress:false,residential:'',
  nik:formatIdKaryawan(nomorIdBerikutnya(emps,bacaNomorIdBerikutnya())),dept:initialRole==='admin'?'HR & GA':DEPTS[0],level:initialRole==='admin'?'Staf':'Operator',status:'Tetap',join:today(),shift:initialRole==='admin'?'Kantor':(shifts[0]?.name||'Pagi'),leaveBalance:12,location:'',
  gaji:'',tunjangan:'',bank:'',rekening:'',ptkp:'TK/0',npwp:'',role:initialRole||'karyawan',undang:true,inviteEmail:'',inviteEmailDiubah:false});
 const set=(k:string,v:any)=>setD({...d,[k]:v});
 const langkah=['Data pribadi','Data kepegawaian','Penggajian','Undang karyawan'];
 const validStep1=()=>{
   if(!d.first.trim())return{field:'first',msg:'Nama depan wajib diisi.'};
   if(!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(d.email))return{field:'email',msg:'Email wajib valid — email ini dipakai untuk login.'};
   if(!d.birthDate)return{field:'birthDate',msg:'Tanggal lahir wajib diisi.'};
   if(!d.marital)return{field:'marital',msg:'Status perkawinan wajib dipilih.'};
   if(!d.religion)return{field:'religion',msg:'Agama wajib dipilih.'};
   return null};
 const lanjut=()=>{
   const cekId=validasiIdKaryawan(d.nik,emps);
   const salah=step===1?validStep1()
     :step===2&&cekId.error?{field:'nik',msg:cekId.error}
     :step===2&&!d.join?{field:'join',msg:'Tanggal bergabung wajib diisi.'}
     :step===2&&(d.leaveBalance===''||Number(d.leaveBalance)<0||Number(d.leaveBalance)>365)?{field:'leaveBalance',msg:'Saldo cuti harus 0–365 hari.'}
     :null;
   setErr(salah?.msg||'');
   if(salah){window.setTimeout(()=>tandaiSalah(`[data-wizard-field="${salah.field}"]`,salah.msg),0);return}
   if(step===2&&cekId.nik)setD({...d,nik:cekId.nik});
   setStep(Math.min(4,step+1));};
 const simpan=async()=>{
   const cekId=validasiIdKaryawan(d.nik,emps);
   if(cekId.error){setErr(cekId.error);setStep(2);window.setTimeout(()=>tandaiSalah('[data-wizard-field="nik"]',cekId.error),0);return}
   const emp:Emp={id:Date.now(),nik:cekId.nik!,name:(d.first+' '+d.last).trim(),dept:d.dept,level:d.level,status:d.status,
     gender:d.gender,shift:d.shift,join:d.join,leaveBalance:infoCutiTahunan({join:d.join},[],[],today()).sisa,
     email:d.email,phone:d.phone,birthPlace:d.birthPlace,birthDate:d.birthDate,marital:d.marital,religion:d.religion,blood:d.blood,
     address:d.sameAddress?d.citizenAddress:d.residential};
   const emailUndangan=(d.inviteEmailDiubah?d.inviteEmail:d.email).trim();
   if(d.undang&&!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(emailUndangan)){setErr('Email undangan wajib valid.');window.setTimeout(()=>tandaiSalah('[data-wizard-field="inviteEmail"]','Email undangan wajib valid.'),0);return}
   await onSave(emp,!!d.undang,emailUndangan,d.role);};
 return <div className="wizardWrap">
  <section className="card reveal wizardMain">
    <button className="link" onClick={onCancel}>Daftar karyawan</button>
    <h1 className="pageTitle">Tambah karyawan</h1>
    <div className="stepper">{langkah.map((l,i)=><div key={l} className={'stepItem '+(step===i+1?'on':step>i+1?'done':'')}>
      <span className="stepDot">{step>i+1?<Icon n="check" size={16}/>:i+1}</span><small>{l}</small></div>)}</div>
    {err&&<div className="banner error"><Icon n="warn" size={17}/><span>{err}</span></div>}
    {step===1&&<div className="wizardForm">
      <h2>Data pribadi</h2><p className="muted">Isi semua informasi dasar pribadi karyawan. Di mode lokal data hanya tersimpan di browser ini.</p>
      <div className="form2">
        <label>Nama* <span className="form2 inner"><input data-wizard-field="first" required placeholder="Nama depan" value={d.first} onChange={e=>set('first',e.target.value)}/>
        <input placeholder="Nama belakang" value={d.last} onChange={e=>set('last',e.target.value)}/></span></label>
      </div>
      <label>Email*<input data-wizard-field="email" required type="email" value={d.email} onChange={e=>set('email',e.target.value)}/><small className="muted">Email ini dipakai untuk login</small></label>
      <div className="form2">
        <label>Nomor telepon<input value={d.phone} onChange={e=>set('phone',e.target.value)} placeholder="08xx (contoh)"/></label>
        <label>Nomor telepon tambahan<input value={d.phone2} onChange={e=>set('phone2',e.target.value)} placeholder="0"/></label>
        <label>Tempat lahir<input value={d.birthPlace} onChange={e=>set('birthPlace',e.target.value)}/></label>
        <label>Tanggal lahir*<TanggalCustom data-wizard-field="birthDate" required value={d.birthDate} onChange={e=>set('birthDate',e.target.value)}/></label>
        <div><small className="label">Jenis kelamin</small><div className="row">
          {['Laki-laki','Perempuan'].map(g=><label key={g} className="check"><input type="radio" name="gender" checked={d.gender===g} onChange={()=>set('gender',g)}/>{g}</label>)}</div></div>
        <label>Status perkawinan*<PilihCustom data-wizard-field="marital" required value={d.marital} onChange={e=>set('marital',e.target.value)}>
          <option value="">Pilih status</option><option>Belum menikah</option><option>Menikah</option><option>Cerai</option></PilihCustom></label>
        <label>Golongan darah<PilihCustom value={d.blood} onChange={e=>set('blood',e.target.value)}>
          <option value="">Pilih golongan darah</option>{['A','B','AB','O'].map(x=><option key={x}>{x}</option>)}</PilihCustom></label>
        <label>Agama*<PilihCustom data-wizard-field="religion" required value={d.religion} onChange={e=>set('religion',e.target.value)}>
          <option value="">Pilih agama</option>{['Islam','Kristen','Katolik','Hindu','Buddha','Konghucu','Lainnya'].map(x=><option key={x}>{x}</option>)}</PilihCustom></label>
      </div>
      <hr className="wizardSep"/>
      <h2>Alamat dan identitas</h2><p className="muted">Informasi alamat identitas karyawan</p>
      <div className="form2">
        <label>NIK KTP (NPWP 16 digit)<input value={d.ktp} onChange={e=>set('ktp',e.target.value)} placeholder="16 digit"/></label>
        <label>Nomor paspor<input value={d.passport} onChange={e=>set('passport',e.target.value)}/></label>
        <label>Tanggal kedaluwarsa paspor<TanggalCustom value={d.passportExpiry} onChange={e=>set('passportExpiry',e.target.value)} disabled={!d.passport}/></label>
        <label>Kode pos<input value={d.postal} onChange={e=>set('postal',e.target.value)} placeholder="0"/></label>
      </div>
      <label>Alamat KTP<textarea value={d.citizenAddress} onChange={e=>set('citizenAddress',e.target.value)}/></label>
      <label className="check"><input type="checkbox" checked={d.sameAddress} onChange={e=>set('sameAddress',e.target.checked)}/> Gunakan sebagai alamat domisili</label>
      <label>Alamat domisili<textarea value={d.sameAddress?d.citizenAddress:d.residential} disabled={d.sameAddress}
        onChange={e=>set('residential',e.target.value)}/></label>
    </div>}
    {step===2&&<div className="wizardForm">
      <h2>Data kepegawaian</h2><p className="muted">Departemen, jabatan (job position), status, shift, dan saldo cuti.</p>
      <div className="form2">
        <label>ID karyawan<input data-employee-id-field="nik" data-wizard-field="nik" required value={d.nik} onChange={e=>set('nik',e.target.value)} autoCapitalize="characters" spellCheck={false}/><small className="muted">Terisi otomatis, boleh diedit Super Admin/Admin. Format JWN + angka. Nomor aktif/resign yang masih tersimpan ditolak; nomor kosong bekas data terhapus boleh dipakai.</small></label>
        <label>Tanggal bergabung<TanggalCustom data-wizard-field="join" required value={d.join} onChange={e=>set('join',e.target.value)}/></label>
        <label>Departemen<PilihCustom value={d.dept} onChange={e=>set('dept',e.target.value)}>{DEPTS.map((x:string)=><option key={x}>{x}</option>)}</PilihCustom></label>
        <label>Jabatan (job position)<PilihCustom value={d.level} onChange={e=>set('level',e.target.value)}>{JABATAN.map((x:string)=><option key={x}>{x}</option>)}</PilihCustom>
          <small className="muted">Menentukan jalur approval pengajuannya.</small></label>
        <label>Status kepegawaian<PilihCustom value={d.status} onChange={e=>set('status',e.target.value)}>
          <option>Tetap</option><option>Percobaan</option><option>Kontrak</option></PilihCustom></label>
        <label>Shift<PilihCustom value={d.shift} onChange={e=>set('shift',e.target.value)}>{opsiShift(pastikanShiftOff(shifts))}</PilihCustom></label>
        <label>Sisa cuti tahunan (otomatis dari tanggal bergabung)<input data-wizard-field="leaveBalance" readOnly type="number" value={infoCutiTahunan({join:d.join},[],[],today()).sisa}/><small className="muted">Belum genap 1 tahun = 0. Tahun genap: prorata bulan genap–Desember, aktif tepat tanggal genap.</small></label>
        <label>Lokasi kerja<input value={d.location} onChange={e=>set('location',e.target.value)}/></label>
      </div>
    </div>}
    {step===3&&<div className="wizardForm">
      <h2>Penggajian</h2>
      {!isSuper?<div className="banner warn">Informasi gaji & pajak khusus <b>Super Admin</b>. Sebagai Admin kamu tetap bisa menyelesaikan tambah karyawan — langkah penggajian dilewati dan diisi Super Admin.</div>
      :<><p className="muted">Simulasi dummy — nominal bukan hitungan resmi. Jangan isi data asli di demo.</p>
      <div className="form2">
        <label>Gaji pokok (Rp)<NominalRupiah value={d.gaji} onChangeValue={(v:number)=>set('gaji',v)} placeholder="4.500.000 (contoh)"/></label>
        <label>Tunjangan (Rp)<NominalRupiah value={d.tunjangan} onChangeValue={(v:number)=>set('tunjangan',v)} placeholder="0"/></label>
        <label>Bank<PilihCustom value={d.bank} onChange={e=>set('bank',e.target.value)}>
          <option value="">Pilih bank</option>{['BCA','BRI','Mandiri','BNI','Lainnya'].map(x=><option key={x}>{x}</option>)}</PilihCustom></label>
        <label>Nomor rekening<input value={d.rekening} onChange={e=>set('rekening',e.target.value)} placeholder="0000000000 (dummy)"/></label>
        <label>Status PTKP<PilihCustom value={d.ptkp} onChange={e=>set('ptkp',e.target.value)}>
          {['TK/0','TK/1','TK/2','TK/3','K/0','K/1','K/2','K/3'].map(x=><option key={x}>{x}</option>)}</PilihCustom></label>
        <label>NPWP<input value={d.npwp} onChange={e=>set('npwp',e.target.value)} placeholder="00.000.000.0-000.000 (dummy)"/></label>
      </div></>}
    </div>}
    {step===4&&<div className="wizardForm">
      <h2>Undang karyawan</h2><p className="muted">{d.role==='admin'?'Admin menerima tautan aktivasi, membuat kata sandi sendiri, lalu masuk untuk input data (tanpa gaji/pajak).':'Karyawan menerima akses ESS (Employee Self Service) untuk absensi, pengajuan, dan slip gaji sendiri.'}</p>
      <div className="grid3">
        <div className="stat"><span>Nama</span><b>{(d.first+' '+d.last).trim()||'-'}</b></div>
        <div className="stat"><span>Email login</span><b>{d.email||'-'}</b></div>
        <div className="stat"><span>Departemen · Jabatan</span><b>{d.dept} · {d.level}</b></div>
        <div className="stat"><span>Status · Shift</span><b>{d.status} · {d.shift}</b></div>
        <div className="stat"><span>ID karyawan</span><b>{normalisasiIdKaryawan(d.nik)||d.nik}</b></div>
        <div className="stat"><span>Saldo cuti</span><b>{d.leaveBalance} hari</b></div>
      </div>
      <label>Akses yang diberikan<PilihCustom value={d.role} onChange={e=>set('role',e.target.value)}>
        <option value="karyawan">User (Employee) · ESS</option>
        {isSuper&&<option value="admin">Admin (input data, tanpa gaji/pajak)</option>}
      </PilihCustom></label>
      <label>Email undangan<input data-wizard-field="inviteEmail" type="email" required={!!d.undang} value={d.inviteEmailDiubah?d.inviteEmail:d.email} onChange={e=>setD({...d,inviteEmail:e.target.value,inviteEmailDiubah:true})} placeholder="nama@perusahaan.id"/><small className="muted">Otomatis dari email yang diisi saat mendaftarkan karyawan; bisa diubah sebelum undangan dikirim.</small></label>
      <label className="check"><input type="checkbox" checked={d.undang} onChange={e=>set('undang',e.target.checked)}/>
        Kirim undangan aktivasi ke {(d.inviteEmailDiubah?d.inviteEmail:d.email)||'email karyawan'} — user membuat kata sandi sendiri</label>
    </div>}
    <div className="wizardFoot">
      <button onClick={step===1?onCancel:()=>setStep(step-1)}>{step===1?'Batal':'Kembali'}</button>
      {step<4?<button className="primary" onClick={lanjut}>Berikutnya</button>
      :<button className="primary" onClick={simpan}>{d.undang?'Simpan & undang':'Simpan karyawan'}</button>}
    </div>
  </section>
 </div>;
}

// ---- Pindah karyawan: daftar riwayat + buat pindah (departemen/jabatan/shift).
function PindahKaryawan({emps,shifts,transfers,say,go,exportExcel,onCreate,onImport}:any){
 const [form,setForm]=useState(false); const [q,setQ]=useState(''); const [status,setStatus]=useState('Semua status');
 const [d,setD]=useState<any>({empId:emps[0]?.id,keDept:DEPTS[0],keLevel:'Operator',keShift:shifts[0]?.name||'Pagi',tanggal:today(),alasan:''});
 const emp=emps.find((e:any)=>e.id===Number(d.empId));
 const rows=transfers.filter((t:any)=>(status==='Semua status'||t.status===status)&&
   (t.name+t.dariDept+t.keDept).toLowerCase().includes(q.toLowerCase()));
 const buat=async()=>{
   if(!emp){tandaiSalah('[data-validasi="pindah-karyawan"]','Pilih karyawan dulu.');return say('Pilih karyawan dulu.');}
   if(!d.tanggal){tandaiSalah('[data-validasi="pindah-tanggal"]','Tanggal efektif wajib diisi.');return say('Tanggal efektif wajib diisi.');}
   const t={id:Date.now(),empId:emp.id,name:emp.name,dariDept:emp.dept,keDept:d.keDept,dariLevel:emp.level,keLevel:d.keLevel,
     dariShift:emp.shift,keShift:d.keShift,tanggal:d.tanggal,alasan:d.alasan,status:'Berlaku'};
   if(await onCreate(t))setForm(false);};
 const impor=(f:File)=>{f.text().then(txt=>{
   const lines=txt.trim().split(/\r?\n/).slice(1).filter(Boolean);
   const parsed=lines.map((ln,i)=>{const c=ln.split(',').map(x=>x.replaceAll('"','').trim());
     return{id:Date.now()+i,empId:0,name:c[0]||'-',dariDept:c[1]||'-',keDept:c[2]||'-',dariLevel:c[3]||'-',keLevel:c[4]||'-',
       dariShift:c[5]||'-',keShift:c[6]||'-',tanggal:c[7]||today(),alasan:'Impor CSV',status:'Berlaku'}});
   if(parsed.length)onImport(parsed);else say('File CSV kosong / format tidak dikenal.');})};
 return <div className="wizardWrap"><section className="card reveal wizardMain">
  <div className="headRow"><h1 className="pageTitle">Pindah karyawan</h1>
    <div className="row wrap">
      <button onClick={()=>exportExcel('pindah-karyawan.xlsx',[['Nama','Dari departemen','Ke departemen','Dari jabatan','Ke jabatan','Dari shift','Ke shift','Tanggal efektif','Status'],
        ...rows.map((t:any)=>[t.name,t.dariDept,t.keDept,t.dariLevel,t.keLevel,t.dariShift,t.keShift,t.tanggal,t.status])])}>Ekspor</button>
      <label className="fileBtn">Impor<input type="file" accept=".csv" hidden onChange={e=>{const f=e.target.files?.[0];if(f)impor(f)}}/></label>
      <button className="primary" onClick={()=>setForm(!form)}>Buat pindah</button>
    </div></div>
  <div className="banner warn"><Icon n="warn" size={17}/><span>Berdasarkan <b>UU Cipta Kerja / Putusan MK No.168/PUU-XXI/2024 Pasal 56</b>, sebagian karyawan kontrak mungkin mendekati batas maksimum kontrak 5 tahun.</span><button className="link" onClick={()=>say('Daftar karyawan kontrak mendekati 5 tahun (demo).')}>Lihat karyawan</button></div>
  {form&&<div className="wizardForm transferForm">
    <h2>Buat pindah karyawan</h2>
    <div className="form2">
      <label>Karyawan<PilihCustom data-validasi="pindah-karyawan" value={d.empId} onChange={e=>setD({...d,empId:Number(e.target.value)})}>
        {emps.map((e:any)=><option key={e.id} value={e.id}>{e.name} — {e.dept} · {e.level} · {namaShiftTampil(e.shift)}</option>)}</PilihCustom></label>
      <label>Tanggal efektif<TanggalCustom data-validasi="pindah-tanggal" required value={d.tanggal} onChange={e=>setD({...d,tanggal:e.target.value})}/></label>
      <label>Ke departemen<PilihCustom value={d.keDept} onChange={e=>setD({...d,keDept:e.target.value})}>{DEPTS.map((x:string)=><option key={x}>{x}</option>)}</PilihCustom></label>
      <label>Ke jabatan<PilihCustom value={d.keLevel} onChange={e=>setD({...d,keLevel:e.target.value})}>{JABATAN.map((x:string)=><option key={x}>{x}</option>)}</PilihCustom></label>
      <label>Ke shift<PilihCustom value={d.keShift} onChange={e=>setD({...d,keShift:e.target.value})}>{opsiShift(pastikanShiftOff(shifts))}</PilihCustom></label>
      <label>Alasan pindah<input value={d.alasan} onChange={e=>setD({...d,alasan:e.target.value})} placeholder="cth. kebutuhan produksi"/></label>
    </div>
    {emp&&<p className="muted">{emp.name}: {emp.dept} · {emp.level} · {namaShiftTampil(emp.shift)} → <b>{d.keDept} · {d.keLevel} · <span className={d.keShift==='OFF'?'offText':''}>{namaShiftTampil(d.keShift)}</span></b>, efektif {d.tanggal}.</p>}
    <div className="row wrap"><button className="primary" onClick={buat}>Simpan pindah</button>
    <button onClick={()=>setForm(false)}>Batal</button></div>
  </div>}
  <div className="filterRow">
    <label>Status<PilihCustom value={status} onChange={e=>setStatus(e.target.value)}>
      <option>Semua status</option><option>Berlaku</option><option>Terjadwal</option></PilihCustom></label>
    <label>Tanggal efektif<TanggalCustom onChange={e=>say('Saringan tanggal efektif: '+e.target.value)}/></label>
    <button className="link" onClick={()=>say('Semua saringan pindah karyawan (demo).')}>Lihat semua saringan</button>
    <label className="grow">Cari karyawan<input placeholder="Cari karyawan…" value={q} onChange={e=>setQ(e.target.value)}/></label>
  </div>
  {rows.length===0?<div className="emptyFolder">
    <svg viewBox="0 0 200 150" aria-hidden="true"><path d="M18 38a10 10 0 0 1 10-10h52l14 16h78a10 10 0 0 1 10 10v14H18z" fill="#7cc4f5"/><path d="M10 62h180l-12 72a10 10 0 0 1-10 8H32a10 10 0 0 1-10-8z" fill="#1593d1"/></svg>
    <b>Belum ada riwayat pindah karyawan</b><p className="muted">Riwayat pindah karyawan akan tampil di sini.</p></div>
  :<div className="tableWrap"><table><thead><tr><th>Karyawan</th><th>Dari</th><th>Ke</th><th>Jabatan</th><th>Shift</th><th>Tanggal efektif</th><th>Alasan</th><th>Status</th></tr></thead><tbody>
    {rows.map((t:any)=><tr key={t.id}><td>{t.name}</td><td>{t.dariDept}</td><td><b>{t.keDept}</b></td>
    <td>{t.dariLevel} → {t.keLevel}</td><td>{t.dariShift} → {t.keShift}</td><td>{t.tanggal}</td><td>{t.alasan||'-'}</td>
    <td><span className="tag ok">{t.status}</span></td></tr>)}
  </tbody></table></div>}
 </section></div>;
}
