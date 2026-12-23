import { useEffect, useMemo, useRef, useState } from 'react';

type View = 'home'|'profile'|'employees'|'recruitment'|'attendance'|'shift'|'approval'|'recap'|'finance'|'payroll'|'productivity'|'company'|'apps'|'integrations'|'settings';
type Emp = { id:number; nik:string; name:string; dept:string; level:string; status:string; gender:string; shift:string; join:string };
type Shift = { id:number; name:string; start:string; end:string; grace:number };
type Att = { id:number; empId:number; date:string; type:'Masuk'|'Pulang'; time:string; lat?:number; lng?:number; dist?:number; status:string; selfie?:string; note:string };
type Req = { id:number; empId:number; kind:string; date:string; reason:string; status:'Menunggu'|'Disetujui'|'Ditolak' };
type Mode = 'memeriksa'|'lokal'|'server';
const ROLE_LABEL:any={admin:'Admin HR',supervisor:'Supervisor',karyawan:'Karyawan'};
async function api(path:string,token:string,opts:any={}){
  let r:Response;
  try{ r=await fetch(path,{...opts,headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{}),...(opts.headers||{})}}); }
  catch{ throw new Error('Tidak bisa menghubungi server. Periksa koneksi lalu coba lagi.'); }
  const j=await r.json().catch(()=>null);
  if(!r.ok) throw new Error(j?.error||('Server menjawab '+r.status+'. Coba lagi.'));
  return j;
}
const mapEmp=(e:any):Emp=>({id:e.id,nik:e.nik,name:e.name,dept:e.department,level:e.level,status:e.status,gender:e.gender||'',shift:e.shift_name||'Pagi',join:String(e.join_date||'').slice(0,10)});
const mapShift=(x:any):Shift=>({id:x.id,name:x.name,start:String(x.start_time).slice(0,5),end:String(x.end_time).slice(0,5),grace:x.grace_minutes});
const mapAtt=(a:any):Att=>({id:a.id,empId:a.employee_id,date:String(a.work_date).slice(0,10),type:a.type,time:new Date(a.clock_time).toTimeString().slice(0,5),lat:a.latitude??undefined,lng:a.longitude??undefined,dist:a.distance_m??undefined,status:a.status,selfie:a.selfie_url||undefined,note:a.note||''});
const mapReq=(r:any):Req=>({id:r.id,empId:r.employee_id,kind:r.kind,date:String(r.request_date).slice(0,10),reason:r.reason||'',status:r.status});

const DEPTS=['Produksi','Cutting','QC','Gudang','PPIC','HR & GA','Keuangan','Ekspor-Impor'];
const NAMES=['Andi Pratama','Budi Santoso','Citra Lestari','Dewi Anggraini','Eko Wijaya','Fitri Rahmawati','Galih Permana','Hana Kusuma','Irfan Hakim','Joko Susilo','Kartika Sari','Lukman Nulhakim','Maya Putri','Nanda Rizki','Oktavia Rini','Putra Mahesa','Rina Amelia','Sigit Purnomo','Tania Dewi','Umar Faruq','Vina Melati','Wahyu Hidayat','Yuni Astuti','Zaki Ramadhan'];
const seedEmp:Emp[]=NAMES.map((name,i)=>({id:i+1,nik:'EMP-'+String(1001+i),name,dept:DEPTS[i%DEPTS.length],level:i%9===0?'Pemimpin':i%5===0?'Staf':'Operator',status:i%7===0?'Kontrak':i%4===0?'Percobaan':'Tetap',gender:i%3===0?'Laki-laki':'Perempuan',shift:['Pagi','Siang','Malam'][i%3],join:`202${2+(i%3)}-0${1+(i%9)}-15`}));
const seedShift:Shift[]=[{id:1,name:'Pagi',start:'07:00',end:'15:00',grace:10},{id:2,name:'Siang',start:'15:00',end:'23:00',grace:10},{id:3,name:'Malam',start:'23:00',end:'07:00',grace:10},{id:4,name:'Kantor',start:'08:00',end:'17:00',grace:15}];
const today=()=>new Date().toISOString().slice(0,10);
const seedAtt:Att[]=seedEmp.slice(0,18).map((e,i)=>({id:i+1,empId:e.id,date:today(),type:'Masuk',time:`0${6+(i%2)}:${String(42+i).padStart(2,'0')}`,lat:-6.9667,lng:110.4167,dist:40+i*7,status:i>14?'Telat':'Tepat waktu',note:'GPS + selfie'}));
const seedReq:Req[]=[{id:1,empId:3,kind:'Cuti',date:today(),reason:'Keperluan keluarga',status:'Menunggu'},{id:2,empId:5,kind:'Lembur',date:today(),reason:'Selesaikan order prioritas',status:'Menunggu'},{id:3,empId:8,kind:'Koreksi Absensi',date:today(),reason:'HP mati saat absen masuk',status:'Menunggu'},{id:4,empId:2,kind:'Sakit',date:today(),reason:'Surat dokter terlampir',status:'Disetujui'}];
function load<T>(k:string,fallback:T):T{try{const v=localStorage.getItem('lockin-'+k);return v?JSON.parse(v):fallback}catch{return fallback}}
function distM(a:number,b:number,c:number,d:number){const R=6371000,t=(x:number)=>x*Math.PI/180;const h=Math.sin(t(c-a)/2)**2+Math.cos(t(a))*Math.cos(t(c))*Math.sin(t(d-b)/2)**2;return Math.round(2*R*Math.asin(Math.sqrt(h)))}
const initials=(n:string)=>n.split(' ').map(x=>x[0]).slice(0,2).join('').toUpperCase();

export default function App(){
 const [user,setUser]=useState(()=>{const q=new URLSearchParams(location.search);return q.has('demo')?{name:'Admin HR',role:'Admin HR'}:load<any>('user',null)});
 const [view,setView]=useState<View>(()=>(new URLSearchParams(location.search).get('view') as View)||'home');
 const [emps,setEmps]=useState<Emp[]>(()=>load('emps',seedEmp));
 const [shifts,setShifts]=useState<Shift[]>(()=>load('shifts',seedShift));
 const [atts,setAtts]=useState<Att[]>(()=>load('atts',seedAtt));
 const [reqs,setReqs]=useState<Req[]>(()=>load('reqs',seedReq));
 const [toast,setToast]=useState(''); const [modal,setModal]=useState<any>(null);
 const [query,setQuery]=useState(''); const [drawer,setDrawer]=useState(false); const [pop,setPop]=useState('');
 const [timeOpen,setTimeOpen]=useState(true); const [slide,setSlide]=useState(0); const [announceTab,setAnnounceTab]=useState('Pengumuman');
 const [settings,setSettings]=useState(()=>load('settings',{company:'PT Contoh Manufaktur',lat:-6.9667,lng:110.4167,radius:200,selfie:true,gps:true}));
 const [gps,setGps]=useState<any>(null); const [selfie,setSelfie]=useState(''); const [camOn,setCamOn]=useState(false);
 const forceLocal=new URLSearchParams(location.search).has('demo');
 const [mode,setMode]=useState<Mode>(forceLocal?'lokal':'memeriksa');
 const [dbMode,setDbMode]=useState('');
 const [token,setToken]=useState(()=>localStorage.getItem('lockin-token')||'');
 const [apiError,setApiError]=useState('');
 const [recapApi,setRecapApi]=useState<any[]|null>(null);
 const [loginEmail,setLoginEmail]=useState('admin@contoh.id');
 const [loginPw,setLoginPw]=useState('demo123');
 const server=mode==='server';
 const modeLabel=server?(dbMode==='postgresql-ok'?'Terhubung VPS':'Terhubung server demo'):'Demo lokal';
 const videoRef=useRef<HTMLVideoElement>(null); const streamRef=useRef<MediaStream|null>(null);
 useEffect(()=>{if(mode==='lokal')localStorage.setItem('lockin-emps',JSON.stringify(emps))},[emps,mode]);
 useEffect(()=>{if(mode==='lokal')localStorage.setItem('lockin-shifts',JSON.stringify(shifts))},[shifts,mode]);
 useEffect(()=>{if(mode==='lokal')localStorage.setItem('lockin-atts',JSON.stringify(atts))},[atts,mode]);
 useEffect(()=>{if(mode==='lokal')localStorage.setItem('lockin-reqs',JSON.stringify(reqs))},[reqs,mode]);
 useEffect(()=>{if(mode==='lokal')localStorage.setItem('lockin-settings',JSON.stringify(settings))},[settings,mode]);
 useEffect(()=>{localStorage.setItem('lockin-user',JSON.stringify(user))},[user]);
 useEffect(()=>{if(token)localStorage.setItem('lockin-token',token);else localStorage.removeItem('lockin-token')},[token]);
 useEffect(()=>{if(window.matchMedia('(prefers-reduced-motion: reduce)').matches)return;const t=setInterval(()=>setSlide(s=>(s+1)%2),5000);return ()=>clearInterval(t)},[]);
 const say=(m:string)=>{setToast(m);setTimeout(()=>setToast(''),3200)};
 const go=(v:View)=>{setView(v);setDrawer(false);setPop('');window.scrollTo({top:0,behavior:'smooth'})};
 const gagal=(e:any)=>{const m=e?.message||'Terjadi kesalahan. Coba lagi.';setApiError(m);say(m)};
 const muatServer=async(tk:string)=>{
   const [e,sh,at,rq,st,rc]=await Promise.all([
     api('/api/employees',tk),api('/api/shifts',tk),api('/api/attendance?limit=300',tk),
     api('/api/requests',tk),api('/api/settings',tk),api('/api/recap',tk)]);
   const attList:Att[]=at.map(mapAtt);
   // Thumbnail selfie butuh token: ambil sebagai blob (hanya admin/supervisor yang diberi URL).
   await Promise.all(attList.slice(0,30).map(async(a)=>{
     if(a.selfie&&a.selfie.startsWith('/api/')){
       try{const r=await fetch(a.selfie,{headers:{Authorization:'Bearer '+tk}});if(r.ok)a.selfie=URL.createObjectURL(await r.blob());else a.selfie=undefined}catch{a.selfie=undefined}
     }}));
   setEmps(e.map(mapEmp));setShifts(sh.map(mapShift));setAtts(attList);setReqs(rq.map(mapReq));
   setSettings({company:st.company||'PT Contoh Manufaktur',lat:st.lat,lng:st.lng,radius:st.radius,selfie:st.selfie!==false,gps:st.gps!==false});
   setRecapApi(rc);setApiError('');
 };
 useEffect(()=>{ if(forceLocal)return; let hidup=true;
   (async()=>{ try{
     const ctl=new AbortController();const t=setTimeout(()=>ctl.abort(),3000);
     const r=await fetch('/api/health',{signal:ctl.signal});clearTimeout(t);
     const j=await r.json().catch(()=>null);
     if(!r.ok||j?.status!=='ok')throw new Error('bukan backend');
     if(!hidup)return; setDbMode(j.database||''); setMode('server');
     const tk=localStorage.getItem('lockin-token')||'';
     if(tk){ try{await muatServer(tk)}catch(e:any){ if(hidup){setToken('');setUser(null);setApiError('Sesi berakhir atau server bermasalah: '+(e?.message||''))} } }
     else if(hidup) setUser(null);
   }catch{ if(hidup)setMode('lokal') } })();
   return ()=>{hidup=false};
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[]);
 const masuk=async()=>{
   if(!server){setUser({name:'Admin HR',role:'Admin HR',roleKey:'admin',email:loginEmail});return}
   try{
     const j=await api('/api/auth/login','',{method:'POST',body:JSON.stringify({email:loginEmail,password:loginPw})});
     setToken(j.token);
     setUser({name:j.user.name,role:ROLE_LABEL[j.user.role]||j.user.role,roleKey:j.user.role,email:j.user.email,employeeId:j.user.employee_id});
     await muatServer(j.token); say('Berhasil masuk. Data dimuat dari server.');
   }catch(e){gagal(e)}
 };
 const keluar=()=>{setToken('');setUser(null);setRecapApi(null)};
 const empName=(id:number)=>emps.find(e=>e.id===id)?.name||'-';
 const pending=reqs.filter(r=>r.status==='Menunggu').length;
 const present=new Set(atts.filter(a=>a.date===today()&&a.type==='Masuk').map(a=>a.empId)).size;
 const late=atts.filter(a=>a.date===today()&&a.status==='Telat').length;

 if(!user) return <div className="login"><div className="loginCard reveal">
   <div className="brand"><img className="logo" src="logo.svg" alt="Logo Lockin"/><div><b>Lockin</b><small>HRIS & Absensi</small></div></div>
   <h1>Selamat datang</h1><p>Masuk untuk mengelola karyawan, absensi GPS + selfie, shift, persetujuan, dan rekap.</p>
   <p><span className={'modeTag '+(server?'server':'local')}>{mode==='memeriksa'?'Memeriksa server…':modeLabel}</span></p>
   {apiError&&<div className="banner error">{apiError}</div>}
   <label>Email<input value={loginEmail} onChange={e=>setLoginEmail(e.target.value)}/></label>
   <label>Kata sandi<input type="password" value={loginPw} onChange={e=>setLoginPw(e.target.value)} onKeyDown={e=>e.key==='Enter'&&masuk()}/></label>
   <button className="primary big" onClick={masuk}>Masuk</button>
   {!server&&<div className="demoRow">
     <button onClick={()=>setUser({name:'Admin HR',role:'Admin HR',roleKey:'admin'})}>Demo HR</button>
     <button onClick={()=>setUser({name:'Supervisor Produksi',role:'Supervisor',roleKey:'supervisor'})}>Demo Supervisor</button>
     <button onClick={()=>setUser({name:'Andi Pratama',role:'Karyawan',roleKey:'karyawan',employeeId:1})}>Demo Karyawan</button>
   </div>}
   <small className="muted">{server?'Data bersama dari server — semua HP melihat data yang sama.':'DEMO LOKAL · DATA DUMMY di browser ini saja — deploy VPS untuk data bersama.'}</small>
 </div></div>;

 const nav:[View,string,string][]=[['home','⌂','Beranda'],['profile','◎','Profil Karyawan'],['employees','♟','Karyawan'],['recruitment','⚑','Rekrutmen']];
 const nav2:[View,string,string][]=[['finance','▣','Keuangan'],['payroll','▤','Penggajian'],['productivity','☑','Produktivitas'],['company','⌂','Perusahaan']];

 const request=(kind:string)=>setModal({type:'request',kind});
 const submitRequest=async(e:any)=>{e.preventDefault();const f=new FormData(e.currentTarget);
   const payload={empId:Number(f.get('empId')),kind:String(f.get('kind')),date:String(f.get('date')),reason:String(f.get('reason'))};
   if(server){ try{await api('/api/requests',token,{method:'POST',body:JSON.stringify({employee_id:payload.empId,kind:payload.kind,request_date:payload.date,reason:payload.reason})});await muatServer(token)}catch(err){return gagal(err)} }
   else setReqs([{id:Date.now(),...payload,status:'Menunggu'},...reqs]);
   setModal(null);say('Pengajuan terkirim, menunggu persetujuan.')};
 const putuskan=async(r:Req,keputusan:'Disetujui'|'Ditolak')=>{
   if(server){ try{await api(`/api/requests/${r.id}/decide`,token,{method:'POST',body:JSON.stringify({decision:keputusan})});await muatServer(token)}catch(err){return gagal(err)} }
   else setReqs(reqs.map(x=>x.id===r.id?{...x,status:keputusan}:x));
   say(keputusan==='Disetujui'?'Pengajuan disetujui.':'Pengajuan ditolak.')};
 const simpanKaryawan=async(emp:Emp,editId?:number)=>{
   if(server){ try{
     const body={nik:emp.nik,name:emp.name,department:emp.dept,level:emp.level,status:emp.status,gender:emp.gender,shift_name:emp.shift,join_date:emp.join||null};
     if(editId)await api(`/api/employees/${editId}`,token,{method:'PUT',body:JSON.stringify(body)});
     else await api('/api/employees',token,{method:'POST',body:JSON.stringify(body)});
     await muatServer(token);
   }catch(err){return gagal(err)} }
   else setEmps(editId?emps.map(x=>x.id===editId?{...emp,id:editId}:x):[emp,...emps]);
   setModal(null);say('Data karyawan tersimpan.')};
 const hapusKaryawan=async(emp:Emp)=>{
   if(server){ try{await api(`/api/employees/${emp.id}`,token,{method:'DELETE'});await muatServer(token)}catch(err){return gagal(err)} }
   else setEmps(emps.filter(x=>x.id!==emp.id));
   say('Karyawan dihapus.')};
 const ubahShiftKaryawan=async(emp:Emp,shiftBaru:string)=>{
   if(server){ try{
     await api(`/api/employees/${emp.id}`,token,{method:'PUT',body:JSON.stringify({nik:emp.nik,name:emp.name,department:emp.dept,level:emp.level,status:emp.status,gender:emp.gender,shift_name:shiftBaru,join_date:emp.join||null})});
     await muatServer(token);
   }catch(err){return gagal(err)} }
   else setEmps(emps.map(x=>x.id===emp.id?{...x,shift:shiftBaru}:x));
   say('Jadwal '+emp.name+' diubah ke '+shiftBaru)};
 const tambahShift=async(s:Shift)=>{
   if(server){ try{await api('/api/shifts',token,{method:'POST',body:JSON.stringify({name:s.name,start_time:s.start,end_time:s.end,grace_minutes:s.grace})});await muatServer(token)}catch(err){return gagal(err)} }
   else setShifts([...shifts,s]);
   setModal(null);say('Shift ditambahkan.')};
 const hapusShift=async(s:Shift)=>{
   if(server){ try{await api(`/api/shifts/${s.id}`,token,{method:'DELETE'});await muatServer(token)}catch(err){return gagal(err)} }
   else setShifts(shifts.filter(x=>x.id!==s.id));
   say('Shift '+s.name+' dihapus.')};;

 const getGps=()=>{if(!navigator.geolocation)return say('GPS tidak didukung browser ini.');navigator.geolocation.getCurrentPosition(p=>{const d=distM(settings.lat,settings.lng,p.coords.latitude,p.coords.longitude);setGps({lat:p.coords.latitude,lng:p.coords.longitude,acc:Math.round(p.coords.accuracy),dist:d});say(d<=settings.radius?'Lokasi di dalam radius kantor.':'Di luar radius — clock tetap bisa, masuk persetujuan supervisor.')},()=>say('Izin lokasi ditolak. Aktifkan GPS lalu coba lagi.'),{enableHighAccuracy:true,timeout:10000})};
 const startCam=async()=>{try{const s=await navigator.mediaDevices.getUserMedia({video:{facingMode:'user'},audio:false});streamRef.current=s;setCamOn(true);setTimeout(()=>{if(videoRef.current)videoRef.current.srcObject=s},50)}catch{say('Kamera tidak bisa dibuka. Pakai tombol upload foto.')}};
 const stopCam=()=>{streamRef.current?.getTracks().forEach(t=>t.stop());setCamOn(false)};
 const capture=()=>{const v=videoRef.current;if(!v)return;const c=document.createElement('canvas');const w=640;c.width=w;c.height=Math.round(w*v.videoHeight/Math.max(1,v.videoWidth));c.getContext('2d')?.drawImage(v,0,0,c.width,c.height);setSelfie(c.toDataURL('image/jpeg',0.72));stopCam();say('Selfie terambil & terkompres (±80–120 KB).')};
 const uploadSelfie=(f:File)=>{const img=new Image();img.onload=()=>{const c=document.createElement('canvas');const w=Math.min(640,img.width);c.width=w;c.height=Math.round(w*img.height/img.width);c.getContext('2d')?.drawImage(img,0,0,c.width,c.height);setSelfie(c.toDataURL('image/jpeg',0.72));say('Foto terunggah & terkompres.')};img.src=URL.createObjectURL(f)};
 const clock=async(type:'Masuk'|'Pulang')=>{
   if(settings.gps&&!gps)return say('Ambil lokasi GPS dulu.');
   if(settings.selfie&&!selfie)return say('Ambil selfie dulu.');
   const now=new Date();const time=now.toTimeString().slice(0,5);
   const outside=gps&&gps.dist>settings.radius;
   const empId=user.employeeId??emps[0]?.id;
   if(server){
     try{
       const j=await api('/api/attendance/clock',token,{method:'POST',body:JSON.stringify({employee_id:empId,type,lat:gps?.lat,lng:gps?.lng,selfie})});
       await muatServer(token); setSelfie('');
       say(`Absen ${type} tercatat pukul ${time} · ${j.status}${j.status==='Di luar radius'?' — menunggu persetujuan supervisor':''}.`);
     }catch(err){gagal(err)}
     return;
   }
   const rec:Att={id:Date.now(),empId:empId||1,date:today(),type,time,lat:gps?.lat,lng:gps?.lng,dist:gps?.dist,status:outside?'Di luar radius':(type==='Masuk'&&time>'07:10'?'Telat':'Tepat waktu'),selfie,note:outside?'Menunggu persetujuan supervisor':'GPS + selfie'};
   setAtts([rec,...atts]);
   if(outside)setReqs([{id:Date.now()+1,empId:rec.empId,kind:'Koreksi Absensi',date:today(),reason:`Absen ${type} di luar radius (${gps.dist} m)`,status:'Menunggu'},...reqs]);
   setSelfie('');say(`Absen ${type} tercatat pukul ${time}.`);
 };

 const exportCsv=(name:string,rows:string[][])=>{const csv=rows.map(r=>r.map(x=>`"${String(x).replaceAll('"','""')}"`).join(',')).join('\n');const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([csv],{type:'text/csv'}));a.download=name;a.click();say('File CSV terunduh, bisa dibuka di Excel.')};
 const recapRows=server&&recapApi?recapApi.map((r:any)=>({e:{id:r.employee_id,nik:r.nik,name:r.name,dept:r.department} as Emp,hadir:r.hadir,telat:r.telat,izin:r.izin,sakit:r.sakit,alpha:r.alpha,lembur:r.lembur}))
   :emps.map((e,i)=>{const mine=atts.filter(a=>a.empId===e.id);return{e,hadir:20+(i%5),telat:mine.filter(a=>a.status==='Telat').length+(i%3),izin:i%6===0?1:0,sakit:i%8===0?1:0,alpha:i%11===0?1:0,lembur:(i%4)*2}});
 const hitungStatus=(st:string)=>server?emps.filter(e=>e.status===st).length:({Kontrak:18,Percobaan:286,Pelatihan:108,Tetap:286} as any)[st]||0;
 const totalEmp=server?emps.length:412;
 const perempuan=server?emps.filter(e=>e.gender==='Perempuan').length:281;
 const laki=server?emps.filter(e=>e.gender==='Laki-laki').length:131;

 return <div className="shell">
  <header className="topbar">
    <button className="iconBtn burger" onClick={()=>setDrawer(!drawer)}>☰</button>
    <div className="brand"><img className="logo" src="logo.svg" alt="Logo Lockin"/><b>Lockin</b><span className="hris">HRIS ▾</span><span className={'modeTag '+(server?'server':'local')}>{modeLabel}</span></div>
    <div className="topRight">
      <button className="summarize" onClick={()=>go('recap')}>✦ Ringkas data</button>
      <div className="popWrap"><button className="iconBtn" onClick={()=>setPop(pop==='plus'?'':'plus')}>＋</button>
        {pop==='plus'&&<div className="popover"><button onClick={()=>request('Cuti')}>Ajukan cuti</button><button onClick={()=>request('Lembur')}>Ajukan lembur</button><button onClick={()=>request('Koreksi Absensi')}>Ajukan koreksi absensi</button><button onClick={()=>{setModal({type:'emp'});setPop('')}}>Tambah karyawan</button></div>}</div>
      <div className="popWrap"><button className="iconBtn" aria-label="Cari" onClick={()=>setPop(pop==='search'?'':'search')}>⌕</button>
        {pop==='search'&&<div className="popover wide"><input autoFocus placeholder="Cari karyawan…" value={query} onChange={e=>setQuery(e.target.value)} onKeyDown={e=>{if(e.key==='Enter')go('employees')}}/><button onClick={()=>go('employees')}>Cari karyawan</button></div>}</div>
      <div className="popWrap"><button className="iconBtn" onClick={()=>setPop(pop==='bell'?'':'bell')}>🔔{pending>0&&<em>{pending}</em>}</button>
        {pop==='bell'&&<div className="popover wide"><b>Notifikasi</b><p>{pending} pengajuan menunggu persetujuan.</p><button onClick={()=>go('approval')}>Buka persetujuan</button></div>}</div>
      <div className="popWrap"><button className="iconBtn gridBtn" aria-label="Ganti aplikasi" onClick={()=>setPop(pop==='apps'?'':'apps')}>⠿</button>
        {pop==='apps'&&<div className="popover"><button onClick={()=>go('home')}>HRIS</button><button onClick={()=>go('attendance')}>Absensi</button><button onClick={()=>go('payroll')}>Penggajian</button><button onClick={()=>go('apps')}>Semua aplikasi</button></div>}</div>
      <div className="popWrap"><button className="userChip" onClick={()=>setPop(pop==='user'?'':'user')}><span className="avatar">{initials(user.name)}</span><span className="userText"><b>{user.name}</b><small>{settings.company}</small></span></button>
        {pop==='user'&&<div className="popover"><button onClick={()=>go('profile')}>Profil karyawan</button><button onClick={()=>go('settings')}>Pengaturan</button><button onClick={keluar}>Keluar</button></div>}</div>
    </div>
  </header>

  <aside className={'sidebar '+(drawer?'open':'')}>
    {nav.map(([v,ic,label])=><button key={v} className={view===v?'active':''} onClick={()=>go(v)}><span>{ic}</span>{label}{(v==='employees'||v==='recruitment')&&<i>›</i>}</button>)}
    <button className={['attendance','shift','approval','recap'].includes(view)?'active':''} onClick={()=>setTimeOpen(!timeOpen)}><span>◷</span>Waktu<i>{timeOpen?'⌄':'›'}</i></button>
    {timeOpen&&<div className="subNav">
    {([['attendance','◷','Absensi'],['shift','▦','Shift & Jadwal'],['approval','✓','Persetujuan'],['recap','▤','Rekap']] as [View,string,string][]).map(([v,ic,label])=><button key={v} className={view===v?'active':''} onClick={()=>go(v)}><span>{ic}</span>{label}{v==='approval'&&pending>0&&<em className="badge">{pending}</em>}</button>)}
    </div>}
    {nav2.map(([v,ic,label])=><button key={v} className={view===v?'active':''} onClick={()=>go(v)}><span>{ic}</span>{label}<i>›</i></button>)}
    <div className="sideSep"/>
    <button className={view==='apps'?'active':''} onClick={()=>go('apps')}><span>▦</span>Aplikasi<i>›</i></button>
    <button className={view==='integrations'?'active':''} onClick={()=>go('integrations')}><span>⌘</span>Integrasi</button>
    <div className="sideSep"/>
    <button className={view==='settings'?'active':''} onClick={()=>go('settings')}><span>⚙</span>Pengaturan</button>
    <div className="sideFoot">{server?modeLabel+' · data bersama':<>DEMO LOKAL · DATA DUMMY<br/>Produksi: VPS + PostgreSQL</>}</div>
  </aside>
  {drawer&&<div className="scrim" onClick={()=>setDrawer(false)}/>}

  <main className="main" key={view}>
  {apiError&&<div className="banner error">⚠ {apiError}<button onClick={()=>setApiError('')}>Tutup</button></div>}
  {view==='home'&&<>
    <div className="banner info reveal">ⓘ Kuota karyawan demo hampir penuh. <button onClick={()=>go('settings')}>Tambah kuota</button><span>×</span></div>
    <div className="banner warn reveal">⚠ Ada {pending} pengajuan yang perlu diproses. <button onClick={()=>go('approval')}>Lihat</button></div>
    <section className="card heroCard reveal">
      <div><h1>Selamat siang, {user.name.split(' ')[0]}!</h1><p className="muted">{new Date().toLocaleDateString('id-ID',{weekday:'long',day:'numeric',month:'long',year:'numeric'})} · {present} hadir hari ini · {late} telat</p>
      <small className="label">Pintasan</small><div className="row">
        <button className="pill" onClick={()=>request('Cuti')}>Ajukan cuti</button>
        <button className="pill" onClick={()=>request('Lembur')}>Ajukan lembur</button>
        <button className="pill" onClick={()=>go('attendance')}>Ajukan koreksi absensi</button>
        <button className="pill" onClick={()=>request('Sakit')}>Pengajuan lain ▾</button>
      </div></div>
      <svg className="heroArt" viewBox="0 0 300 190" aria-hidden="true"><rect x="178" y="18" width="72" height="52" rx="14" fill="#12a150"/><path d="M196 70l-4 22 28-22" fill="#12a150"/><path d="M196 44l13 13 24-27" fill="none" stroke="#fff" strokeWidth="8" strokeLinecap="round" strokeLinejoin="round"/><circle cx="218" cy="72" r="27" fill="#f2b28a"/><path d="M190 72c0-30 14-44 30-44s28 16 27 44l-4 34h-50z" fill="#5b3428"/><path d="M178 176c2-42 18-64 42-64s38 22 40 64z" fill="#b4233a"/><rect x="112" y="118" width="112" height="62" rx="5" fill="#344054"/><rect x="120" y="126" width="96" height="46" rx="3" fill="#dbeafe"/><path d="M96 182h150l14 8H82z" fill="#98a2b3"/><rect x="70" y="184" width="210" height="6" rx="3" fill="#d0d5dd"/></svg>
    </section>
    <div className="grid4 statGrid">
      <section className="card reveal statCard"><div className="cardHead"><h3>Status Kepegawaian <span className="info">ⓘ</span></h3><button className="dots" onClick={()=>go('employees')}>⋮</button></div><div className="stackBar"><i style={{width:'4.4%',background:'#1593d1'}}/><i style={{width:'69.4%',background:'#f26d21'}}/><i style={{width:'26.2%',background:'#5b3df5'}}/></div><div className="barScale"><span>0%</span><span>100%</span></div>
        <div className="kv total"><span>Total</span><b>{totalEmp}</b></div>
        {[['Kontrak','#1593d1'],['Percobaan','#f26d21'],['Pelatihan','#5b3df5']].map(([k,c]:any)=>{const v=hitungStatus(k);return (<div className="kv" key={k}><span><em className="dot" style={{background:c}}/>{k}</span><span className="kvNum"><b>{v}</b><small>{totalEmp?(v/totalEmp*100).toFixed(1).replace('.',',')+'%':'-'}</small></span></div>)})}<div className="cardFoot"><button className="link" onClick={()=>go('employees')}>Saring ⌄</button></div></section>
      <section className="card reveal statCard"><div className="cardHead"><h3>Masa Kerja <span className="info">ⓘ</span></h3><button className="dots" onClick={()=>go('employees')}>⋮</button></div><div className="bars"><div className="yAxis"><span>300</span><span>200</span><span>100</span><span>0</span></div><div><i style={{height:'82%'}}/><small>&lt; 1 thn</small></div><div><i style={{height:'42%'}}/><small>1–3 thn</small></div></div><div className="cardFoot"><button className="link" onClick={()=>go('employees')}>Saring ⌄</button></div></section>
      <section className="card reveal statCard"><div className="cardHead"><h3>Level Jabatan <span className="info">ⓘ</span></h3><button className="dots" onClick={()=>go('employees')}>⋮</button></div><div className="stackBar"><i style={{width:'1.5%',background:'#5b3df5'}}/><i style={{width:'3.9%',background:'#f26d21'}}/><i style={{width:'12.6%',background:'#1593d1'}}/><i style={{width:'82%',background:'#c81e2b'}}/></div><div className="barScale"><span>0%</span><span>100%</span></div>
        <div className="kv total"><span>Total</span><b>{totalEmp}</b></div>
        {[['Manajer',6,'#5b3df5'],['Pemimpin',16,'#f26d21'],['Staf',52,'#1593d1'],['Operator',338,'#c81e2b']].map(([k,v0,c]:any)=>{const v=server?emps.filter(e=>e.level===k).length:v0;return (<div className="kv" key={k}><span><em className="dot" style={{background:c}}/>{k}</span><span className="kvNum"><b>{v}</b><small>{totalEmp?(v/totalEmp*100).toFixed(1).replace('.',',')+'%':'-'}</small></span></div>)})}<div className="cardFoot"><button className="link" onClick={()=>go('employees')}>Saring ⌄</button></div></section>
      <section className="card reveal statCard"><div className="cardHead"><h3>Keragaman Gender <span className="info">ⓘ</span></h3><button className="dots" onClick={()=>go('employees')}>⋮</button></div><div className="donut"><b>{totalEmp}</b></div><div className="kv"><span><em className="dot" style={{background:'#1593d1'}}/>Perempuan</span><span className="kvNum"><b>{perempuan}</b><small>{totalEmp?Math.round(perempuan/totalEmp*100)+'%':'-'}</small></span></div><div className="kv"><span><em className="dot" style={{background:'#0b4f9e'}}/>Laki-laki</span><span className="kvNum"><b>{laki}</b><small>{totalEmp?Math.round(laki/totalEmp*100)+'%':'-'}</small></span></div><div className="cardFoot"><button className="link" onClick={()=>go('employees')}>Saring ⌄</button></div></section>
    </div>
    <div className="homeLower">
      <section className="card reveal sideCard"><h3>Tautan Cepat</h3>
        {([['profile','◎','Profil Karyawan'],['employees','♟','Tambah Karyawan'],['shift','⇄','Pindah Karyawan'],['settings','⌂','Pengaturan Perusahaan'],['integrations','⌘','Integrasi']] as [View,string,string][]).map(([v,ic,l])=><button className="quick" key={l} onClick={()=>go(v)}><span>{ic}</span>{l}</button>)}
        <h3 className="appsTitle">Aplikasi</h3>
        {([['productivity','▤','Formulir'],['productivity','▥','Penilaian Kinerja'],['recruitment','◎','Pengembangan Karyawan'],['recap','◈','Wawasan'],['attendance','◷','Lembar Waktu'],['company','▦','Templat Dokumen'],['recruitment','♟','Rekrutmen'],['apps','▣','Pembelajaran'],['recap','▥','Analitik'],['apps','▦','Pasar Aplikasi']] as [View,string,string][]).map(([v,ic,l])=><button className="quick" key={l} onClick={()=>go(v)}><span>{ic}</span>{l}{(l==='Pengembangan Karyawan'||l==='Rekrutmen'||l==='Pembelajaran')&&<em className="newTag">Baru</em>}</button>)}
        <h3 className="appsTitle">Unduh Lockin Mobile</h3>
        <button className="quick" onClick={()=>say('Aplikasi mobile Lockin: gunakan browser HP, lalu Tambahkan ke Layar Utama.')}><span></span>App Store</button>
        <button className="quick" onClick={()=>say('Aplikasi mobile Lockin: gunakan browser HP, lalu Tambahkan ke Layar Utama.')}><span>▶</span>Google Play</button>
      </section>
      <div className="homeCenter">
        <section key={slide} className={'promo reveal promoIn '+(slide===0?'promoRed':'promoBlue')}>
          {slide===0?<><div className="promoArt" aria-hidden>↗<span>✓</span></div><div><h2>Kelola absensi dan kinerja karyawan lebih transparan</h2><button className="promoLink" onClick={()=>go('recap')}>Pelajari selengkapnya →</button></div></>
          :<><div className="promoTiles" aria-hidden><i>L</i><i>◷</i><i>✓</i><i>▦</i></div><div><small>Memperkenalkan fitur Lockin</small><h2>Absensi, shift, persetujuan, dan rekap dalam satu tempat</h2><button className="promoBtn" onClick={()=>go('apps')}>Lihat aplikasi →</button></div></>}
          <div className="promoDots">{[0,1].map(i=><button key={i} aria-label={'Banner '+(i+1)} className={slide===i?'on':''} onClick={()=>setSlide(i)}/>)}</div>
        </section>
        <section className="card reveal announceCard">
          <div className="tabs">{['Pengumuman','Kontrak & Percobaan','Tugas'].map(t=><button key={t} className={announceTab===t?'on':''} onClick={()=>setAnnounceTab(t)}>{t}</button>)}</div>
          <div className="announceTools"><select aria-label="Saring pengumuman" onChange={e=>say('Saringan: '+e.target.value)}><option>Saring</option><option>Semua</option><option>HR</option><option>Operasional</option></select><input placeholder="Cari" onKeyDown={e=>{if(e.key==='Enter')say('Pencarian pengumuman: '+(e.target as HTMLInputElement).value)}}/></div>
          {announceTab==='Pengumuman'?<><button className="announceInput" onClick={()=>setModal({type:'announce'})}><span className="avatar sm">{initials(user.name)}</span>Apa yang ingin kamu umumkan?</button><p className="emptyNote">Belum ada pengumuman untuk ditampilkan</p></>
          :announceTab==='Kontrak & Percobaan'?<p className="emptyNote">{hitungStatus('Percobaan')} karyawan masa percobaan · {hitungStatus('Kontrak')} karyawan kontrak (data dummy).</p>
          :<p className="emptyNote">{pending} tugas persetujuan menunggu. <button className="link" onClick={()=>go('approval')}>Buka persetujuan</button></p>}
        </section>
      </div>
      <div className="homeRight">
        <section className="card reveal"><h3>Sakit Dengan Surat Dokter <span className="info">ⓘ</span><br/>Saldo</h3><p className="bigNum">3 Hari</p><button className="link" onClick={()=>request('Sakit')}>Ajukan sakit dengan surat dokter →</button>
          <h3 className="appsTitle">Sakit Rawat Inap Terpakai</h3><p className="bigNum">2 Hari</p><button className="link" onClick={()=>request('Sakit')}>Ajukan sakit rawat inap →</button>
          <div className="cardFoot"><button className="link" onClick={()=>go('profile')}>Lihat semua</button></div></section>
        <section className="card reveal"><div className="cardHead"><h3>Yang Sedang Izin</h3><select className="miniSelect" onChange={e=>say('Menampilkan izin: '+e.target.value)}><option>Hari ini</option><option>Besok</option><option>Minggu ini</option></select></div>
          <p className="emptyNote">{reqs.filter(r=>r.status==='Disetujui').length?reqs.filter(r=>r.status==='Disetujui').length+' karyawan izin hari ini.':'Tidak ada karyawan izin hari ini'}</p></section>
      </div>
    </div>
  </>}

  {view==='attendance'&&<>
    <h1 className="pageTitle">Absensi</h1><p className="muted">Absen masuk/pulang dengan GPS + selfie. Di luar radius tetap tercatat, lalu masuk persetujuan supervisor (bukan penolakan otomatis).</p>
    <div className="grid2">
      <section className="card reveal"><h3>Absen Masuk / Pulang — {user.name}</h3>
        <div className="camBox">{camOn?<video ref={videoRef} autoPlay playsInline muted/>:selfie?<img src={selfie} alt="Selfie"/>:<div className="camEmpty">📷<span>Selfie belum diambil</span></div>}</div>
        <div className="row wrap">
          {!camOn?<button className="primary" onClick={startCam}>Buka kamera</button>:<><button className="primary" onClick={capture}>Ambil selfie</button><button onClick={stopCam}>Tutup kamera</button></>}
          <label className="fileBtn">Unggah foto<input type="file" accept="image/*" capture="user" hidden onChange={e=>e.target.files?.[0]&&uploadSelfie(e.target.files[0])}/></label>
          <button onClick={getGps}>📍 Ambil GPS</button>
        </div>
        <p className="muted">{gps?`Lokasi ${gps.lat.toFixed(5)}, ${gps.lng.toFixed(5)} · akurasi ±${gps.acc} m · jarak kantor ${gps.dist} m (radius ${settings.radius} m)`:'Lokasi belum diambil.'}</p>
        <div className="row"><button className="primary big" onClick={()=>clock('Masuk')}>Absen Masuk</button><button className="big" onClick={()=>clock('Pulang')}>Absen Pulang</button></div>
      </section>
      <section className="card reveal"><h3>Ringkasan hari ini</h3>
        <div className="grid2 mini"><div className="stat"><b>{present}</b><span>Hadir</span></div><div className="stat"><b>{late}</b><span>Telat</span></div><div className="stat"><b>{pending}</b><span>Menunggu persetujuan</span></div><div className="stat"><b>{emps.length-present}</b><span>Belum absen masuk</span></div></div>
        <button className="primary" onClick={()=>go('recap')}>Lihat rekap</button>
      </section>
    </div>
    <section className="card reveal"><h3>Riwayat absensi</h3><div className="tableWrap"><table><thead><tr><th>Karyawan</th><th>Tanggal</th><th>Tipe</th><th>Jam</th><th>Jarak</th><th>Status</th><th>Selfie</th></tr></thead>
      <tbody>{atts.slice(0,30).map(a=><tr key={a.id}><td>{empName(a.empId)}</td><td>{a.date}</td><td>{a.type}</td><td>{a.time}</td><td>{a.dist??'-'} m</td><td><span className={'tag '+(a.status==='Tepat waktu'?'ok':'warnTag')}>{a.status}</span></td><td>{a.selfie?<img className="thumb" src={a.selfie}/>:<span className="muted">✓</span>}</td></tr>)}</tbody></table></div></section>
  </>}

  {view==='employees'&&<Employees emps={emps} onDelete={hapusKaryawan} server={server} query={query} setQuery={setQuery} say={say} setModal={setModal} exportCsv={exportCsv}/>}
  {view==='shift'&&<section className="card reveal"><div className="headRow"><div><h1 className="pageTitle">Shift & Jadwal</h1><p className="muted">Shift fleksibel banyak pola, jadwal bisa diubah di hari yang sama.</p></div><button className="primary" onClick={()=>setModal({type:'shift'})}>＋ Tambah shift</button></div>
    <div className="grid4">{shifts.map(s=><div className="shiftCard" key={s.id}><b>{s.name}</b><span>{s.start} – {s.end}</span><small>Toleransi telat {s.grace} menit</small><button className="dangerLink" onClick={()=>{if(confirm('Hapus shift '+s.name+'?'))hapusShift(s)}}>Hapus</button></div>)}</div>
    <h3>Jadwal hari ini</h3><div className="tableWrap"><table><thead><tr><th>Karyawan</th><th>Departemen</th><th>Shift</th></tr></thead><tbody>
    {emps.slice(0,24).map(e=><tr key={e.id}><td>{e.name}</td><td>{e.dept}</td><td><select value={e.shift} onChange={ev=>ubahShiftKaryawan(e,ev.target.value)}>{shifts.map(s=><option key={s.id}>{s.name}</option>)}</select></td></tr>)}
    </tbody></table></div></section>}

  {view==='approval'&&<section className="card reveal"><h1 className="pageTitle">Persetujuan</h1><p className="muted">Cuti, lembur, sakit, koreksi absensi & absensi luar radius.</p>
    <div className="tableWrap"><table><thead><tr><th>Karyawan</th><th>Jenis</th><th>Tanggal</th><th>Alasan</th><th>Status</th><th>Aksi</th></tr></thead><tbody>
    {reqs.map(r=><tr key={r.id}><td>{empName(r.empId)}</td><td>{r.kind}</td><td>{r.date}</td><td>{r.reason}</td><td><span className={'tag '+(r.status==='Disetujui'?'ok':r.status==='Ditolak'?'bad':'warnTag')}>{r.status}</span></td>
    <td>{r.status==='Menunggu'?<span className="row"><button className="primary small" onClick={()=>putuskan(r,'Disetujui')}>Setujui</button><button className="small" onClick={()=>putuskan(r,'Ditolak')}>Tolak</button></span>:'-'}</td></tr>)}
    </tbody></table></div></section>}

  {view==='recap'&&<section className="card reveal"><div className="headRow"><div><h1 className="pageTitle">Rekap Kehadiran</h1><p className="muted">Periode bulan berjalan{server?' · dari server':' · data dummy'}</p></div>
    <div className="row"><button onClick={()=>window.print()}>Cetak</button><button className="primary" onClick={()=>exportCsv('rekap-lockin.csv',[['NIK','Nama','Departemen','Hadir','Telat','Izin','Sakit','Alpha','Lembur (jam)'],...recapRows.map(r=>[r.e.nik,r.e.name,r.e.dept,String(r.hadir),String(r.telat),String(r.izin),String(r.sakit),String(r.alpha),String(r.lembur)])])}>Ekspor Excel (CSV)</button></div></div>
    <div className="tableWrap"><table><thead><tr><th>NIK</th><th>Nama</th><th>Departemen</th><th>Hadir</th><th>Telat</th><th>Izin</th><th>Sakit</th><th>Alpha</th><th>Lembur</th></tr></thead><tbody>
    {recapRows.map(r=><tr key={r.e.id}><td>{r.e.nik}</td><td>{r.e.name}</td><td>{r.e.dept}</td><td>{r.hadir}</td><td>{r.telat}</td><td>{r.izin}</td><td>{r.sakit}</td><td>{r.alpha}</td><td>{r.lembur} jam</td></tr>)}
    </tbody></table></div></section>}

  {view==='profile'&&<section className="card reveal"><h1 className="pageTitle">Profil Karyawan</h1><div className="profileHead"><span className="avatar xl">{initials(user.name)}</span><div><h2>{user.name}</h2><p className="muted">{user.role} · {settings.company}</p></div></div>
    <div className="grid3">{[['NIK','EMP-1001'],['Departemen','HR & GA'],['Shift','Kantor 08:00–17:00'],['Sisa cuti','9 hari'],['Sakit surat dokter','3 hari'],['Status','Tetap']].map(([k,v])=><div className="stat" key={k}><span>{k}</span><b>{v}</b></div>)}</div>
    <div className="row"><button className="primary" onClick={()=>go('attendance')}>Absensi saya</button><button onClick={()=>request('Cuti')}>Ajukan cuti</button></div></section>}

  {view==='payroll'&&<section className="card reveal"><div className="headRow"><div><h1 className="pageTitle">Penggajian</h1><p className="muted">Simulasi dari rekap — nominal dummy, bukan gaji asli.</p></div>
    <button className="primary" onClick={()=>exportCsv('penggajian-dummy.csv',[['Nama','Hadir','Lembur','Estimasi'],...recapRows.map(r=>[r.e.name,String(r.hadir),String(r.lembur),String(4500000+r.lembur*25000-r.alpha*150000)])])}>Ekspor CSV</button></div>
    <div className="tableWrap"><table><thead><tr><th>Nama</th><th>Hadir</th><th>Lembur</th><th>Potongan alpha</th><th>Estimasi gaji bersih</th></tr></thead><tbody>
    {recapRows.slice(0,15).map(r=><tr key={r.e.id}><td>{r.e.name}</td><td>{r.hadir}</td><td>{r.lembur} jam</td><td>Rp{(r.alpha*150000).toLocaleString('id-ID')}</td><td>Rp{(4500000+r.lembur*25000-r.alpha*150000).toLocaleString('id-ID')}</td></tr>)}
    </tbody></table></div></section>}

  {(['recruitment','finance','productivity','company','apps','integrations'] as View[]).includes(view)&&<section className="card reveal">
    <h1 className="pageTitle">{{recruitment:'Rekrutmen',finance:'Keuangan',productivity:'Produktivitas',company:'Perusahaan',apps:'Aplikasi',integrations:'Integrasi'}[view as string]}</h1>
    <p className="muted">{view==='recruitment'?'Lowongan & pipeline kandidat.':view==='finance'?'Klaim, reimbursement, dan kasbon karyawan.':view==='productivity'?'Tugas, formulir, dan penilaian kinerja.':view==='apps'?'Formulir, pembelajaran, analitik, dan pasar aplikasi.':view==='integrations'?'Hubungkan Lockin dengan sistem perusahaan lain.':'Struktur perusahaan dan unit kerja.'}</p>
    <div className="grid3">{[['Total karyawan',String(totalEmp)],['Departemen',String(server?new Set(emps.map(e=>e.dept)).size:8)],['Menunggu persetujuan',String(pending)]].map(([k,v])=><div className="stat" key={k}><span>{k}</span><b>{v}</b></div>)}</div>
    <div className="row wrap"><button className="primary" onClick={()=>say('Formulir dibuka (demo).')}>Buat baru</button><button onClick={()=>go('employees')}>Lihat karyawan</button><button onClick={()=>go('recap')}>Lihat rekap</button></div>
  </section>}

  {view==='settings'&&<section className="card reveal"><h1 className="pageTitle">Pengaturan</h1>
    <form className="formGrid" onSubmit={async e=>{e.preventDefault();const f=new FormData(e.currentTarget);const baru={company:String(f.get('company')),lat:Number(f.get('lat')),lng:Number(f.get('lng')),radius:Number(f.get('radius')),selfie:f.get('selfie')==='on',gps:f.get('gps')==='on'};
      if(server){try{await api('/api/settings',token,{method:'PUT',body:JSON.stringify(baru)});await muatServer(token)}catch(err){return gagal(err)}}
      else setSettings(baru);
      say('Pengaturan tersimpan.')}}>
      <label>Nama perusahaan<input name="company" defaultValue={settings.company}/></label>
      <label>Garis lintang kantor<input name="lat" type="number" step="any" defaultValue={settings.lat}/></label>
      <label>Garis bujur kantor<input name="lng" type="number" step="any" defaultValue={settings.lng}/></label>
      <label>Radius GPS (meter)<input name="radius" type="number" defaultValue={settings.radius}/></label>
      <label className="check"><input name="selfie" type="checkbox" defaultChecked={settings.selfie}/> Wajib selfie</label>
      <label className="check"><input name="gps" type="checkbox" defaultChecked={settings.gps}/> Wajib GPS</label>
      <div className="row"><button className="primary">Simpan</button>
      <button type="button" onClick={async()=>{try{const r=await fetch('/api/health');const j=await r.json();say('Backend: '+j.status+' · DB: '+j.database+' · mode: '+modeLabel)}catch{say('Backend belum terhubung — mode demo lokal. Deploy VPS untuk API + PostgreSQL.')}}}>Cek backend</button>
      {!server&&<button type="button" onClick={()=>{if(confirm('Reset semua data dummy?')){localStorage.clear();location.reload()}}}>Reset data dummy</button>}</div>
    </form></section>}
  </main>

  <nav className="bottomNav">
    {([['home','⌂','Beranda'],['attendance','◷','Absensi'],['approval','✓','Persetujuan'],['recap','▤','Rekap'],['profile','◎','Profil']] as [View,string,string][]).map(([v,ic,l])=><button key={v} className={view===v?'active':''} onClick={()=>go(v)}><span>{ic}</span>{l}</button>)}
  </nav>

  {modal&&<div className="modalScrim" onClick={()=>setModal(null)}><div className="modal" onClick={e=>e.stopPropagation()}>
    <button className="modalX" onClick={()=>setModal(null)}>×</button>
    {modal.type==='request'&&<form onSubmit={submitRequest}><h2>Pengajuan {modal.kind}</h2>
      <label>Karyawan<select name="empId">{emps.map(e=><option key={e.id} value={e.id}>{e.name} — {e.dept}</option>)}</select></label>
      <label>Jenis<select name="kind" defaultValue={modal.kind}><option>Cuti</option><option>Lembur</option><option>Sakit</option><option>Koreksi Absensi</option><option>Izin</option></select></label>
      <label>Tanggal<input name="date" type="date" defaultValue={today()} required/></label>
      <label>Alasan<textarea name="reason" required placeholder="Tulis alasan…"/></label>
      <button className="primary big">Kirim pengajuan</button></form>}
    {modal.type==='emp'&&<form onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);const emp:Emp={id:Date.now(),nik:String(f.get('nik')),name:String(f.get('name')),dept:String(f.get('dept')),level:String(f.get('level')),status:String(f.get('status')),gender:String(f.get('gender')),shift:String(f.get('shift')),join:modal.emp?.join||today()};simpanKaryawan(emp,modal.emp?.id)}}>
      <h2>{modal.emp?'Edit':'Tambah'} karyawan</h2>
      <label>Nama<input name="name" defaultValue={modal.emp?.name||''} required/></label>
      <label>NIK<input name="nik" defaultValue={modal.emp?.nik||'EMP-'+(1000+emps.length+1)} required/></label>
      <label>Departemen<select name="dept" defaultValue={modal.emp?.dept}>{DEPTS.map(d=><option key={d}>{d}</option>)}</select></label>
      <label>Tingkatan<select name="level" defaultValue={modal.emp?.level}><option>Operator</option><option>Staf</option><option>Pemimpin</option><option>Manajer</option></select></label>
      <label>Status<select name="status" defaultValue={modal.emp?.status}><option>Tetap</option><option>Percobaan</option><option>Kontrak</option></select></label>
      <label>Jenis kelamin<select name="gender" defaultValue={modal.emp?.gender}><option>Perempuan</option><option>Laki-laki</option></select></label>
      <label>Shift<select name="shift" defaultValue={modal.emp?.shift}>{shifts.map(s=><option key={s.id}>{s.name}</option>)}</select></label>
      <button className="primary big">Simpan</button></form>}
    {modal.type==='shift'&&<form onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);tambahShift({id:Date.now(),name:String(f.get('name')),start:String(f.get('start')),end:String(f.get('end')),grace:Number(f.get('grace'))})}}>
      <h2>Tambah shift</h2><label>Nama shift<input name="name" required placeholder="cth. Shift 1"/></label>
      <label>Jam masuk<input name="start" type="time" defaultValue="07:00" required/></label>
      <label>Jam pulang<input name="end" type="time" defaultValue="15:00" required/></label>
      <label>Toleransi telat (menit)<input name="grace" type="number" defaultValue="10"/></label>
      <button className="primary big">Simpan shift</button></form>}
    {modal.type==='announce'&&<form onSubmit={e=>{e.preventDefault();setModal(null);say('Pengumuman diterbitkan ke semua karyawan (demo).')}}>
      <h2>Buat pengumuman</h2><label>Judul<input required/></label><label>Isi<textarea required/></label><button className="primary big">Terbitkan</button></form>}
  </div></div>}
  {toast&&<div className="toast">{toast}</div>}
 </div>;
}

function Employees({emps,onDelete,server,query,setQuery,say,setModal,exportCsv}:any){
 const [dept,setDept]=useState('Semua');
 const rows=emps.filter((e:Emp)=>(dept==='Semua'||e.dept===dept)&&(e.name+e.nik+e.dept).toLowerCase().includes(query.toLowerCase()));
 return <section className="card reveal"><div className="headRow"><div><h1 className="pageTitle">Karyawan</h1><p className="muted">{rows.length} karyawan ditampilkan{server?' · dari server':' · data dummy'}</p></div>
  <div className="row wrap"><input placeholder="Cari nama / NIK…" value={query} onChange={e=>setQuery(e.target.value)}/>
  <select value={dept} onChange={e=>setDept(e.target.value)}><option>Semua</option>{DEPTS.map(d=><option key={d}>{d}</option>)}</select>
  <button onClick={()=>exportCsv('karyawan.csv',[['NIK','Nama','Departemen','Tingkatan','Status','Shift'],...rows.map((e:Emp)=>[e.nik,e.name,e.dept,e.level,e.status,e.shift])])}>Ekspor CSV</button>
  <button className="primary" onClick={()=>setModal({type:'emp'})}>＋ Tambah karyawan</button></div></div>
  <div className="tableWrap"><table><thead><tr><th>Karyawan</th><th>NIK</th><th>Departemen</th><th>Tingkatan</th><th>Status</th><th>Shift</th><th>Aksi</th></tr></thead><tbody>
  {rows.map((e:Emp)=><tr key={e.id}><td><span className="avatar sm">{initials(e.name)}</span> {e.name}</td><td>{e.nik}</td><td>{e.dept}</td><td>{e.level}</td><td><span className="tag ok">{e.status}</span></td><td>{e.shift}</td>
  <td><span className="row"><button className="small" onClick={()=>setModal({type:'emp',emp:e})}>Ubah</button>
  <button className="small danger" onClick={()=>{if(confirm('Hapus '+e.name+'?'))onDelete(e)}}>Hapus</button></span></td></tr>)}
  </tbody></table></div></section>;
}
