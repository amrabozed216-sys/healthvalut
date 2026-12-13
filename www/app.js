'use strict';
/* HealthVault prototype. All data is stored on the device (localStorage). */
const $=s=>document.querySelector(s);
const esc=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const uid=p=>p+Math.random().toString(36).slice(2,9);
const today=()=>new Date().toISOString().slice(0,10);
const fmtD=t=>t?new Date(t).toLocaleString([], {day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit'}):'';
function sha(str){ // small SHA-256 (works on file:// where crypto.subtle may be missing)
 const r=(n,x)=>(x>>>n)|(x<<(32-n));const K=[],H=[];let p=0,c=0;const ip=n=>(n-Math.floor(n))*4294967296|0;
 for(let n=2;p<64;n++){let ok=1;for(let i=2;i*i<=n;i++)if(n%i==0){ok=0;break}if(ok){K[p]=ip(Math.pow(n,1/3));if(c<8)H[c++]=ip(Math.sqrt(n));p++}}
 const b=unescape(encodeURIComponent(str));const w=[];let l=b.length;for(let i=0;i<l;i++)w[i>>2]|=b.charCodeAt(i)<<(24-(i%4)*8);
 w[l>>2]|=0x80<<(24-(l%4)*8);w[(((l+8)>>6)<<4)+15]=l*8;
 for(let j=0;j<w.length;j+=16){const a=H.slice(0),x=[];for(let i=0;i<64;i++){if(i<16)x[i]=w[j+i]|0;else{const g=x[i-15],d=x[i-2];x[i]=(x[i-16]+(r(7,g)^r(18,g)^(g>>>3))+x[i-7]+(r(17,d)^r(19,d)^(d>>>10)))|0}
  const t1=(a[7]+(r(6,a[4])^r(11,a[4])^r(25,a[4]))+((a[4]&a[5])^(~a[4]&a[6]))+K[i]+x[i])|0;const t2=((r(2,a[0])^r(13,a[0])^r(22,a[0]))+((a[0]&a[1])^(a[0]&a[2])^(a[1]&a[2])))|0;
  a.pop();a.unshift((t1+t2)|0);a[4]=(a[4]+t1)|0}
  for(let i=0;i<8;i++)H[i]=(H[i]+a[i])|0}
 return H.map(v=>('0000000'+(v>>>0).toString(16)).slice(-8)).join('');
}
const hashPw=(email,pw)=>sha('hv1|'+email.toLowerCase()+'|'+pw);
/* ---------- storage ---------- */
const CITIES={Cairo:[30.04,31.24],Giza:[30.01,31.21],Alexandria:[31.2,29.92],Suez:[29.97,32.55],Ismailia:[30.6,32.27],'Port Said':[31.26,32.3],Mansoura:[31.04,31.38],Tanta:[30.79,31.0],Luxor:[25.69,32.64],Aswan:[24.09,32.9],Hurghada:[27.26,33.81],Dubai:[25.2,55.27]};
const DAYS=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
let DB=null,SES=null,TAB=null;
function save(){localStorage.setItem('hv_db',JSON.stringify(DB))}
function seed(){
 DB={v:1,users:[],appts:[],settings:{commission:10,adminPwChanged:false}};
 DB.users.push({id:'ADMIN',role:'admin',name:'Manager',email:'admin@healthvault.app',pw:hashPw('admin@healthvault.app','Admin@2026!'),created:Date.now(),status:'active'});
 [['Dr. Hala Mostafa','Internal Medicine','Cairo','Sun,Mon,Tue,Wed',9,15,300,[5,5,4,5]],['Dr. Karim Adel','Family Medicine','Suez','Sun,Mon,Tue,Wed,Thu',10,18,150,[4,4,5]],['Dr. Mona Fathy','Endocrinology','Alexandria','Mon,Wed,Thu',12,18,400,[5,5,5,4,5]],['Dr. Omar Salem','Cardiology','Giza','Sat,Sun,Tue',11,17,500,[4,5]],['Dr. Nour Hassan','Pediatrics','Ismailia','Sun,Mon,Tue,Wed,Thu',9,14,200,[5,4,4]]].forEach((d,i)=>{
  DB.users.push({id:'DR'+(i+1),role:'doctor',name:d[0],email:'dr'+(i+1)+'@demo.healthvault.app',pw:hashPw('dr'+(i+1)+'@demo.healthvault.app','Demo@1234'),created:Date.now(),status:'active',approved:true,demo:true,specialty:d[1],city:d[2],days:d[3].split(','),from:d[4],to:d[5],fee:d[6],ratings:d[7]});});
 save();
}
function load(){try{DB=JSON.parse(localStorage.getItem('hv_db'))}catch(e){DB=null}if(!DB||!DB.users)seed();SES=localStorage.getItem('hv_ses')}
const me=()=>DB.users.find(u=>u.id===SES&&u.status!=='suspended');
const byId=id=>DB.users.find(u=>u.id===id);
function newPatientId(){let id;do{id='HV-'+String(Math.floor(100000+Math.random()*900000))}while(byId(id));return id}
function toast(t){const e=$('#toast');e.textContent=t;e.classList.remove('hidden');clearTimeout(toast.t);toast.t=setTimeout(()=>e.classList.add('hidden'),2600)}
function modal(html){const m=$('#modal');m.innerHTML='<div>'+html+'</div>';m.classList.remove('hidden')}
function closeModal(){$('#modal').classList.add('hidden');$('#modal').innerHTML=''}
const avg=a=>a&&a.length?(a.reduce((x,y)=>x+y,0)/a.length):0;
/* ---------- medicine engine (rule based tools the agent calls) ---------- */
const D=KB.drugs;
function findDrugs(text){const t=' '+text.toLowerCase().replace(/[^a-z0-9\- ]/g,' ')+' ';const out=[];
 for(const k in D){let best=0;for(const a of D[k].alias){if(t.includes(' '+a+' ')||(a.length>5&&t.includes(a)))best=Math.max(best,a.length)}if(best)out.push([k,best])}
 // prefer amoxicillin-clavulanate over amoxicillin when both match
 let keys=out.sort((a,b)=>b[1]-a[1]).map(x=>x[0]);if(keys.includes('amoxicillin-clavulanate'))keys=keys.filter(k=>k!=='amoxicillin');return keys}
const hasTag=(k,x)=>k===x||(D[k]&&D[k].tags.includes(x));
function pairCheck(a,b){const res=[];for(const r of KB.inter){if(a===b&&r.a==='nsaid'&&r.b==='nsaid')continue;
  if((hasTag(a,r.a)&&hasTag(b,r.b))||(hasTag(b,r.a)&&hasTag(a,r.b)))res.push({a,b,sev:r.sev,t:r.t})}return res}
const activeMeds=u=>(u.meds||[]).filter(m=>m.status==='active'&&m.key);
function profileTags(u){const t=new Set(u.profile.chronic||[]);activeMeds(u).forEach(m=>{t.add(m.key);D[m.key].tags.forEach(x=>t.add(x))});return t}
function checkNewMed(u,key){
 const rep={key,inter:[],allergy:[],disease:[],food:[],tips:[],diet:[]};const d=D[key];
 const seen=new Set();
 activeMeds(u).forEach(m=>{if(m.key===key){rep.inter.push({sev:'Moderate',t:'You already have '+D[key].label+' in your list. Check you are not doubling the dose.'});return}
  pairCheck(key,m.key).forEach(x=>{const id=x.t;if(!seen.has(id)){seen.add(id);rep.inter.push({sev:x.sev,t:D[m.key].label+' + '+d.label+': '+x.t})}})});
 (u.profile.allergies||[]).forEach(al=>{(KB.allergyMap[al]||[]).forEach(tag=>{if(hasTag(key,tag))rep.allergy.push('You listed an allergy to '+al+'. '+d.label+' belongs to that group. Do not take it. Ask the doctor for an alternative.')})});
 (u.profile.chronic||[]).forEach(c=>{if(d.disease[c])rep.disease.push(c+': '+d.disease[c]);if(['nsaid'].some(x=>hasTag(key,x))&&['hypertension','kidney','heart','ulcer','asthma'].includes(c)&&!d.disease[c])rep.disease.push(c+': NSAIDs are best avoided.')});
 rep.food=d.food.slice();rep.tips=d.tips.slice();
 (u.profile.chronic||[]).forEach(c=>{if(KB.diseaseDiet[c])rep.diet.push(KB.diseaseDiet[c])});
 rep.inter.sort((a,b)=>['Major','Moderate','Minor'].indexOf(a.sev)-['Major','Moderate','Minor'].indexOf(b.sev));
 return rep}
function allMedsCheck(u){const ms=activeMeds(u);const out=[];for(let i=0;i<ms.length;i++)for(let j=i+1;j<ms.length;j++)pairCheck(ms[i].key,ms[j].key).forEach(x=>out.push({sev:x.sev,t:D[ms[i].key].label+' + '+D[ms[j].key].label+': '+x.t}));return out}
function reportHtml(rep){const d=D[rep.key];let h='<h3>Medicine check: '+esc(d.label)+'</h3>';
 if(rep.allergy.length)h+=rep.allergy.map(a=>'<div class="box sev-Major"><b>ALLERGY WARNING.</b> '+esc(a)+'</div>').join('');
 h+=rep.inter.length?'<b>Drug-drug interactions</b>'+rep.inter.map(i=>'<div class="box sev-'+i.sev+'"><b>'+i.sev+'.</b> '+esc(i.t)+'</div>').join(''):'<div class="box sev-Minor">No interaction found with your current medicines in this dataset.</div>';
 if(rep.disease.length)h+='<b>Your conditions</b>'+rep.disease.map(i=>'<div class="box sev-Moderate">'+esc(i)+'</div>').join('');
 if(rep.food.length)h+='<b>Food and drink</b>'+rep.food.map(i=>'<div class="box">'+esc(i)+'</div>').join('');
 if(rep.tips.length)h+='<b>Tips for this medicine</b>'+rep.tips.map(i=>'<div class="box">'+esc(i)+'</div>').join('');
 if(rep.diet.length)h+='<b>Personal diet notes</b>'+rep.diet.map(i=>'<div class="box">'+esc(i)+'</div>').join('');
 return h+'<p class="muted">Decision support from a small demo dataset. Not a substitute for a doctor or pharmacist.</p>'}
/* ---------- dose schedule & reminders ---------- */
const doseCount=m=>Math.max(1,Math.round(m.durationDays*24/m.intervalH));
const doseTime=(m,k)=>m.startAt+k*m.intervalH*3600000;
function nextDose(u,m){for(let k=0;k<doseCount(m);k++){if(!(u.taken||{})[m.id+':'+k])return{k,t:doseTime(m,k)}}return null}
function refreshStatus(u){let ch=false;(u.meds||[]).forEach(m=>{if(m.status==='active'&&!nextDose(u,m)&&Date.now()>doseTime(m,doseCount(m)-1)){m.status='done';ch=true}});if(ch)save()}
function scheduleAll(u){if(!window.Android||!u||u.role!=='patient')return;try{(u.meds||[]).forEach(m=>{
  if(m.status==='active'){const nd=nextDose(u,m);if(nd){const trig=Math.max(nd.t,Date.now()+5000);Android.schedule(m.id,'Time for your medicine','Take '+m.name+' ('+m.dose+')',String(trig),String(m.intervalH*3600000),String(doseTime(m,doseCount(m)-1)+3600000))}else Android.cancel(m.id)}else Android.cancel(m.id)})}catch(e){}}
setInterval(()=>{const u=me();if(!u||u.role!=='patient')return;refreshStatus(u);const due=activeMeds(u).concat((u.meds||[]).filter(m=>m.status==='active'&&!m.key)).map(m=>({m,n:nextDose(u,m)})).filter(x=>x.n&&x.n.t<=Date.now()&&!x.m.alerted);
 due.forEach(x=>{x.m.alerted=x.n.k+1;toast('Time to take '+x.m.name)});},30000);
/* ---------- auth ---------- */
const A={};window.A=A;
A.login=()=>{const e=$('#le').value.trim().toLowerCase(),p=$('#lp').value;const u=DB.users.find(x=>x.email===e&&x.pw===hashPw(e,p));
 if(!u)return toast('Wrong email or password');if(u.status==='suspended')return toast('This account is suspended');SES=u.id;localStorage.setItem('hv_ses',SES);TAB=null;render()};
A.logout=()=>{SES=null;localStorage.removeItem('hv_ses');TAB=null;render()};
A.showReg=role=>modal('<h3>Create '+role+' account</h3><label>Full name</label><input id="rn"><label>Email</label><input id="re" type="email"><label>Password (min 6)</label><input id="rp" type="password">'+
 (role==='doctor'?'<div class="row"><div><label>Specialty</label><input id="rs" placeholder="e.g. Cardiology"></div><div><label>City</label><select id="rc">'+Object.keys(CITIES).map(c=>'<option>'+c+'</option>').join('')+'</select></div></div><label>Working days</label><div>'+DAYS.map(d=>'<label style="font-weight:400"><input type="checkbox" class="rd" value="'+d+'" style="width:auto;margin:0 2px">'+d+'</label> ').join('')+'</div><div class="row"><div><label>From (hour)</label><input id="rf" type="number" min="0" max="23" value="9"></div><div><label>To (hour)</label><input id="rt" type="number" min="1" max="24" value="17"></div><div><label>Fee (EGP)</label><input id="rfee" type="number" value="200"></div></div><p class="muted">A manager must approve doctor accounts before they can see patient records.</p>':'<label>Phone</label><input id="rph" type="tel">')+
 '<button class="btn full" onclick="A.reg(\''+role+'\')">Create account</button> <button class="btn alt full" style="margin-top:8px" onclick="closeModal()">Cancel</button>');
window.closeModal=closeModal;
A.reg=role=>{const name=$('#rn').value.trim(),email=$('#re').value.trim().toLowerCase(),pw=$('#rp').value;if(!name||!/.+@.+\..+/.test(email)||pw.length<6)return toast('Fill name, a valid email and a 6+ character password');
 if(DB.users.some(x=>x.email===email))return toast('Email already used');
 const u={id:role==='patient'?newPatientId():uid('DR'),role,name,email,pw:hashPw(email,pw),created:Date.now(),status:'active'};
 if(role==='patient'){u.phone=$('#rph').value;u.profile={blood:'',chronic:[],allergies:[],ecName:'',ecPhone:'',city:'Cairo',crash:true};u.meds=[];u.labs=[];u.taken={};u.chat=[];u.access=[]}
 else{u.approved=false;u.specialty=$('#rs').value.trim()||'General';u.city=$('#rc').value;u.days=[...document.querySelectorAll('.rd:checked')].map(x=>x.value);if(!u.days.length)u.days=['Sun','Mon','Tue','Wed','Thu'];u.from=+$('#rf').value;u.to=+$('#rt').value;u.fee=+$('#rfee').value||0;u.ratings=[]}
 DB.users.push(u);save();SES=u.id;localStorage.setItem('hv_ses',SES);closeModal();TAB=null;render();toast(role==='patient'?'Your ID is '+u.id:'Waiting for manager approval')};
A.demo=()=>{let u=DB.users.find(x=>x.email==='sara.demo@healthvault.app');
 if(!u){const now=Date.now();u={id:newPatientId(),role:'patient',name:'Sara Demo (made-up data)',email:'sara.demo@healthvault.app',pw:hashPw('sara.demo@healthvault.app','Demo@1234'),created:now,status:'active',phone:'01000000000',
  profile:{blood:'A+',chronic:['diabetes','hypertension'],allergies:[],ecName:'Ahmed (husband)',ecPhone:'01000000001',city:'Suez',crash:true},
  meds:[{id:uid('m'),key:'warfarin',name:'Warfarin',dose:'5 mg',intervalH:24,durationDays:365,startAt:now-30*864e5,status:'active',by:'Dr. Hala Mostafa'},{id:uid('m'),key:'metformin',name:'Metformin',dose:'500 mg',intervalH:12,durationDays:365,startAt:now-30*864e5,status:'active',by:'Dr. Mona Fathy'},{id:uid('m'),key:'amlodipine',name:'Amlodipine',dose:'5 mg',intervalH:24,durationDays:365,startAt:now-30*864e5,status:'active',by:'Dr. Hala Mostafa'},
   {id:uid('m'),key:'amoxicillin-clavulanate',name:'Augmentin',dose:'1 g, 1 tablet',intervalH:12,durationDays:7,startAt:null,status:'prescribed',by:'Dr. Karim Adel'}],
  labs:[{id:uid('l'),name:'HbA1c',date:'2026-11-10',result:'7.4 %',note:'',file:null},{id:uid('l'),name:'INR',date:'2026-11-28',result:'2.4',note:'Target 2 to 3',file:null}],taken:{},chat:[],access:[]};DB.users.push(u);save()}
 SES=u.id;localStorage.setItem('hv_ses',SES);TAB=null;render()};
/* ---------- render shell ---------- */
function render(){const u=me();$('#toast').classList.add('hidden');if(u&&u.role==='patient'){refreshStatus(u);scheduleAll(u)}
 if(!u){SES=null;return $('#app').innerHTML='<div class="wrap"><div class="hero"><div style="font-size:54px">&#129658;</div><h1>HealthVault</h1><p class="muted">Your whole health record, medicine reminders and a medicine-safety assistant. Made-up demo data only.</p></div><div class="card"><label>Email</label><input id="le" type="email" autocomplete="username"><label>Password</label><input id="lp" type="password" autocomplete="current-password"><button class="btn full" onclick="A.login()">Sign in</button><div class="row" style="margin-top:10px"><button class="btn alt" onclick="A.showReg(\'patient\')">New patient</button><button class="btn alt" onclick="A.showReg(\'doctor\')">New doctor</button></div></div><div class="card"><h3>Try it</h3><p class="muted">Loads a made-up patient: 52-year-old with diabetes and hypertension on warfarin, with Augmentin just prescribed.</p><button class="btn full" onclick="A.demo()">Open demo patient</button></div></div>'}
 const tabs=u.role==='patient'?[['home','&#127968;','Home'],['meds','&#128138;','Medicines'],['agent','&#129302;','Assistant'],['labs','&#129514;','Labs'],['docs','&#128104;&#8205;&#9877;&#65039;','Doctors'],['qr','&#9638;','My ID']]:u.role==='doctor'?[['pts','&#128193;','Patients'],['apps','&#128197;','Visits'],['prof','&#128100;','Profile']]:[['dash','&#128202;','Dashboard'],['users','&#128101;','Users'],['drs','&#9877;&#65039;','Doctors'],['aps','&#128197;','Visits'],['set','&#9881;&#65039;','Settings']];
 if(!TAB||!tabs.some(t=>t[0]===TAB))TAB=tabs[0][0];
 $('#app').innerHTML='<header class="top"><div><h1>HealthVault</h1><small>'+esc(u.name)+' &middot; '+(u.role==='patient'?esc(u.id):u.role==='admin'?'Manager':'Doctor')+'</small></div><button class="btn alt sm" onclick="A.logout()">Sign out</button><button class="btn alt sm" style="margin-left:6px;padding:6px 9px" onclick="A.settings()" aria-label="Settings" title="Settings">'+GEAR_SVG+'</button></header><div class="wrap" id="view"></div>'+(u.role==='patient'?'<button class="sos" onclick="A.sos()">SOS</button>':'')+(u.role==='patient'?orbButton():'')+'<nav class="tabs">'+tabs.map(t=>'<button class="'+(t[0]===TAB?'on':'')+'" onclick="A.tab(\''+t[0]+'\')"><b>'+t[1]+'</b>'+t[2]+'</button>').join('')+'</nav>';
 const v=VIEWS[TAB];$('#view').innerHTML=v(u);if(window.HVI18N)HVI18N.apply(document.body);if(typeof SHEET_OPEN!=='undefined'&&SHEET_OPEN)renderSheet();if(TAB==='qr')drawQR(u);if(TAB==='agent'){const c=$('#chatbox');if(c)c.scrollTop=c.scrollHeight;if(window.HV_SERVER&&!window.HV_CHAT_MODE&&window.HV&&HV.chatStatus)HV.chatStatus().then(m=>{window.HV_CHAT_MODE=m;render()}).catch(()=>{window.HV_CHAT_MODE={mode:'unknown'}});window.scrollTo(0,document.body.scrollHeight)}}
A.tab=t=>{if(t!=='agent')stopSpeaking();TAB=t;render();if(t!=='agent')window.scrollTo(0,0)};
const VIEWS={};
const chronicPills=u=>(u.profile.chronic||[]).map(c=>'<span class="pill amber">'+esc((KB.diseases.find(d=>d[0]===c)||[c,c])[1])+'</span>').join('')||'<span class="muted">None listed</span>';
/* ---------- patient: home ---------- */
VIEWS.home=u=>{const p=u.profile;const due=(u.meds||[]).filter(m=>m.status==='active').map(m=>({m,n:nextDose(u,m)})).filter(x=>x.n).sort((a,b)=>a.n.t-b.n.t);const pend=(u.meds||[]).filter(m=>m.status==='prescribed');
 return '<div class="card"><h3>Hello, '+esc(u.name.split(' ')[0])+'</h3><div class="muted">Patient number</div><div style="font-size:24px;font-weight:800;letter-spacing:1px">'+esc(u.id)+'</div></div>'+
 '<div class="card"><button class="btn full" onclick="A.addMed(\'self\')">+ Add a medicine I take</button><button class="btn alt full" style="margin-top:8px" onclick="A.addMed(\'presc\')">+ Add a medicine a doctor prescribed</button><p class="muted" style="margin:8px 0 0">Add it yourself, then we check it against your other medicines, allergies and conditions.</p></div>'+
 (pend.length?'<div class="card" style="border:2px solid #d97706"><h3>Prescribed by your doctor</h3>'+pend.map(m=>'<div class="list"><div><b>'+esc(m.name)+'</b> '+esc(m.dose)+', every '+m.intervalH+' h for '+m.durationDays+' days<br><span class="muted">From '+esc(m.by)+'</span><br><button class="btn sm" style="margin-top:6px" onclick="A.startMed(\''+m.id+'\')">Start now &amp; check safety</button></div></div>').join('')+'</div>':'')+
 '<div class="card"><h3>Next doses</h3>'+(due.length?'<div class="list">'+due.slice(0,6).map(x=>'<div><b>'+esc(x.m.name)+'</b> '+esc(x.m.dose)+'<br><span class="pill '+(x.n.t<=Date.now()?'red':'green')+'">'+(x.n.t<=Date.now()?'DUE ':'')+fmtD(x.n.t)+'</span> <button class="btn sm alt" onclick="A.take(\''+x.m.id+'\','+x.n.k+')">Taken</button></div>').join('')+'</div>':'<p class="muted">No active medicines. Add one in the Medicines tab.</p>')+'</div>'+
 '<div class="card"><h3>Health profile</h3><div class="row"><div><label>Blood type</label><select id="pb">'+['','A+','A-','B+','B-','AB+','AB-','O+','O-'].map(b=>'<option '+(p.blood===b?'selected':'')+'>'+b+'</option>').join('')+'</select></div><div><label>City</label><select id="pc">'+Object.keys(CITIES).map(c=>'<option '+(p.city===c?'selected':'')+'>'+c+'</option>').join('')+'</select></div></div>'+
 '<label>Chronic conditions</label><div>'+KB.diseases.map(d=>'<label style="font-weight:400;display:inline-block;margin-right:8px"><input type="checkbox" class="pd" value="'+d[0]+'" '+(p.chronic.includes(d[0])?'checked':'')+' style="width:auto;margin:0 3px 0 0">'+d[1]+'</label>').join('')+'</div>'+
 '<label style="margin-top:8px;display:block">Allergies</label><div>'+Object.keys(KB.allergyMap).map(a=>'<label style="font-weight:400;display:inline-block;margin-right:8px"><input type="checkbox" class="pa" value="'+a+'" '+((p.allergies||[]).includes(a)?'checked':'')+' style="width:auto;margin:0 3px 0 0">'+a+'</label>').join('')+'</div>'+
 '<div class="row" style="margin-top:8px"><div><label>Emergency contact</label><input id="pen" value="'+esc(p.ecName)+'"></div><div><label>Their phone</label><input id="pep" type="tel" value="'+esc(p.ecPhone)+'"></div></div>'+
 '<label style="font-weight:400"><input type="checkbox" id="pcr" '+(p.crash?'checked':'')+' style="width:auto;margin:0 6px 0 0">Show SOS when a strong impact is detected (app open)</label><br><br><button class="btn full" onclick="A.saveProfile()">Save profile</button></div>'+
 '<div class="card"><h3>Who looked at my record</h3>'+((u.access||[]).length?'<div class="list">'+u.access.slice(-5).reverse().map(a=>'<div>'+esc(a.doc)+' <span class="muted">'+fmtD(a.t)+'</span></div>').join('')+'</div>':'<p class="muted">Nobody yet.</p>')+'</div>'+
 '<div class="card"><button class="btn alt full" onclick="A.simCrash()">Test the accident SOS prompt</button></div>'};
A.saveProfile=()=>{const u=me(),p=u.profile;p.blood=$('#pb').value;p.city=$('#pc').value;p.chronic=[...document.querySelectorAll('.pd:checked')].map(x=>x.value);p.allergies=[...document.querySelectorAll('.pa:checked')].map(x=>x.value);p.ecName=$('#pen').value;p.ecPhone=$('#pep').value;p.crash=$('#pcr').checked;save();toast('Saved');render()};
A.take=(id,k)=>{const u=me();u.taken[id+':'+k]=Date.now();const m=u.meds.find(x=>x.id===id);if(m)m.alerted=0;save();render();toast('Logged')};
/* ---------- patient: medicines ---------- */
VIEWS.meds=u=>{const act=(u.meds||[]).filter(m=>m.status==='active'),pend=(u.meds||[]).filter(m=>m.status==='prescribed'),done=(u.meds||[]).filter(m=>m.status==='done'||m.status==='stopped');
 const row=m=>{const n=m.status==='active'?nextDose(u,m):null;return '<div><b>'+esc(m.name)+'</b> '+esc(m.dose)+(m.key?'':' <span class="pill">not in checker</span>')+'<br><span class="muted">Every '+m.intervalH+' h &middot; '+m.durationDays+' days'+(m.startAt?' &middot; started '+new Date(m.startAt).toLocaleDateString():'')+(m.addedBy==='patient'?' &middot; added by you'+(m.by&&m.by!=='You'?', prescribed by '+esc(m.by):''):(m.by?' &middot; '+esc(m.by):''))+'</span>'+(n?'<br><span class="pill green">Next: '+fmtD(n.t)+'</span>':'')+'<br>'+(m.status==='prescribed'?'<button class="btn sm" onclick="A.startMed(\''+m.id+'\')">Start</button> ':'')+(m.status==='active'?'<button class="btn sm alt" onclick="A.stopMed(\''+m.id+'\')">Stop</button> ':'')+'</div>'};
 const inter=allMedsCheck(u);
 return '<div class="card"><button class="btn full" onclick="A.addMed(\'self\')">+ Add a medicine I take</button><button class="btn alt full" style="margin-top:8px" onclick="A.addMed(\'presc\')">+ Add a medicine a doctor prescribed</button></div>'+(inter.length?'<div class="card"><h3>Interactions in my list</h3>'+inter.map(i=>'<div class="box sev-'+i.sev+'"><b>'+i.sev+'.</b> '+esc(i.t)+'</div>').join('')+'</div>':'')+
 '<div class="card"><h3>Active</h3><div class="list">'+(act.map(row).join('')||'<p class="muted">None.</p>')+'</div></div>'+(pend.length?'<div class="card"><h3>Waiting to start</h3><div class="list">'+pend.map(row).join('')+'</div></div>':'')+(done.length?'<div class="card"><h3>History</h3><div class="list">'+done.map(row).join('')+'</div></div>':'')};
A.addMed=mode=>{const m=mode==='presc'?'presc':'self';
 modal('<h3>Add a medicine</h3><div class="row"><button class="btn '+(m==='self'?'':'alt')+'" onclick="A.addMed(\'self\')">I take it myself</button><button class="btn '+(m==='presc'?'':'alt')+'" onclick="A.addMed(\'presc\')">A doctor prescribed it</button></div><p class="muted">'+(m==='presc'?'Something a doctor told you to take. It is saved with the prescriber name.':'Anything you already take, from the pharmacy or an old prescription.')+'</p><label>Medicine name (brand or generic)</label><input id="mn" list="mlist" placeholder="e.g. Augmentin"><datalist id="mlist">'+Object.keys(D).map(k=>'<option value="'+esc(D[k].label)+'">').join('')+'</datalist><div class="row"><div><label>Dose</label><input id="md" placeholder="1 g, 1 tablet"></div></div><div class="row"><div><label>Every (hours)</label><input id="mi" type="number" min="1" max="168" value="12"></div><div><label>For (days)</label><input id="mdu" type="number" min="1" value="7"></div></div>'+(m==='presc'?'<label>Prescribed by</label><input id="mby" placeholder="Doctor name (optional)"><label style="font-weight:400;display:block;margin:8px 0"><input type="checkbox" id="mstart" checked style="width:auto;margin:0 6px 0 0">Start it now and set reminders</label>':'')+'<p class="muted">We check it against your other medicines, allergies and conditions.</p><button class="btn full" onclick="A.saveMed(\''+m+'\')">Check safety &amp; add</button> <button class="btn alt full" style="margin-top:8px" onclick="closeModal()">Cancel</button>')};
A.saveMed=mode=>{const u=me();const name=$('#mn').value.trim();if(!name)return toast('Enter a name');const keys=findDrugs(name);const key=keys[0]||null;const presc=mode==='presc';const startNow=!presc||!!($('#mstart')&&$('#mstart').checked);const by=presc?(($('#mby')&&$('#mby').value.trim())||'Your doctor'):'You';
 const med={id:uid('m'),key,name:key?D[key].label.split(' (')[0]:name,dose:$('#md').value.trim()||'as directed',intervalH:Math.max(1,+$('#mi').value||12),durationDays:Math.max(1,+$('#mdu').value||7),startAt:startNow?Date.now():null,status:startNow?'active':'prescribed',by,addedBy:'patient'};
 const rep=key?checkNewMed(u,key):null;u.meds.push(med);save();if(startNow)scheduleAll(u);render();
 if(rep)modal(reportHtml(rep)+'<p><b>'+esc(med.name)+'</b> '+(startNow?'added. Reminder every '+med.intervalH+' h for '+med.durationDays+' days.':'saved as prescribed. Open Medicines and tap Start when you begin it.')+'</p>'+(rep.allergy.length||rep.inter.some(i=>i.sev==='Major')?'<p class="box sev-Major">Serious warning found. Talk to your doctor or pharmacist before the next dose.</p><button class="btn red full" onclick="A.stopMed(\''+med.id+'\');closeModal()">Remove this medicine</button><br><br>':'')+'<button class="btn full" onclick="closeModal();render()">OK</button>');
 else{closeModal();toast('Added. This medicine is not in the checker dataset yet.')}};
A.startMed=id=>{const u=me(),m=u.meds.find(x=>x.id===id);const rep=m.key?checkNewMed(u,m.key):null;m.startAt=Date.now();m.status='active';m.alerted=0;save();scheduleAll(u);render();
 modal((rep?reportHtml(rep):'')+'<p><b>'+esc(m.name)+'</b> started. Reminders every '+m.intervalH+' h for '+m.durationDays+' days.</p><button class="btn full" onclick="closeModal()">OK</button>')};
A.stopMed=id=>{const u=me(),m=u.meds.find(x=>x.id===id);m.status='stopped';save();if(window.Android)try{Android.cancel(id)}catch(e){}render()};
/* ---------- patient: labs ---------- */
VIEWS.labs=u=>'<div class="card"><button class="btn full" onclick="A.addLab()">+ Add lab test</button></div><div class="card"><h3>Lab results</h3><div class="list">'+((u.labs||[]).slice().sort((a,b)=>b.date.localeCompare(a.date)).map(l=>'<div><b>'+esc(l.name)+'</b> <span class="muted">'+esc(l.date)+'</span><br>'+esc(l.result)+(l.note?' <span class="muted">'+esc(l.note)+'</span>':'')+(l.file?'<br><a href="'+l.file+'" download="'+esc(l.fname||'lab')+'">Open attached file</a>':'')+'<br><button class="btn sm alt" onclick="A.delLab(\''+l.id+'\')">Delete</button></div>').join('')||'<p class="muted">No tests yet.</p>')+'</div></div>';
A.addLab=()=>modal('<h3>Add lab test</h3><label>Test name</label><input id="ln" placeholder="CBC, HbA1c, ..."><div class="row"><div><label>Date</label><input id="ld" type="date" value="'+today()+'"></div><div><label>Result</label><input id="lr"></div></div><label>Note</label><input id="lo"><label>Attach file or photo (optional, under 1.5 MB)</label><input id="lf" type="file" accept="image/*,application/pdf"><button class="btn full" onclick="A.saveLab()">Save</button> <button class="btn alt full" style="margin-top:8px" onclick="closeModal()">Cancel</button>');
A.saveLab=()=>{const u=me(),n=$('#ln').value.trim();if(!n)return toast('Enter a name');const f=$('#lf').files[0];const fin=file=>{u.labs.push({id:uid('l'),name:n,date:$('#ld').value||today(),result:$('#lr').value,note:$('#lo').value,file:file?file.data:null,fname:file?file.name:null});save();closeModal();render()};
 if(f){if(f.size>1.5e6)return toast('File too large (max 1.5 MB)');const r=new FileReader();r.onload=()=>fin({data:r.result,name:f.name});r.readAsDataURL(f)}else fin(null)};
A.delLab=id=>{const u=me();u.labs=u.labs.filter(l=>l.id!==id);save();render()};
/* ---------- patient: ID / QR ---------- */
function qrText(u){const p=u.profile;return 'HEALTHVAULT '+u.id+'\n'+u.name+'\nBlood: '+(p.blood||'?')+'\nConditions: '+((p.chronic||[]).join(', ')||'none')+'\nAllergies: '+((p.allergies||[]).join(', ')||'none')+'\nMeds: '+activeMeds(u).map(m=>m.name+' '+m.dose).join('; ').slice(0,300)+'\nEmergency: '+(p.ecName||'')+' '+(p.ecPhone||'')}
VIEWS.qr=u=>'<div class="card" style="text-align:center"><h3>My medical ID</h3><div style="font-size:26px;font-weight:800">'+esc(u.id)+'</div><div class="qr" id="qrbox"></div><p class="muted">Show this to your doctor. Any QR reader shows the summary. A HealthVault doctor account can open the full record with the ID.</p></div><div class="card"><h3>Summary in the QR</h3><pre style="white-space:pre-wrap;font:13px ui-monospace,monospace;margin:0">'+esc(qrText(u))+'</pre></div>';
function drawQR(u){try{qrcode.stringToBytes=qrcode.stringToBytesFuncs['UTF-8'];const q=qrcode(0,'L');q.addData(qrText(u));q.make();$('#qrbox').innerHTML=q.createSvgTag({cellSize:4,margin:2,scalable:true})}catch(e){$('#qrbox').textContent='QR error: '+e.message}}
/* ---------- SOS ---------- */
A.sos=()=>{const u=me();if(!u||u.role!=='patient')return;const p=u.profile;modal('<div style="background:#b91c1c;color:#fff;border-radius:12px;padding:12px;margin-bottom:10px"><h2 style="margin:0">EMERGENCY MEDICAL INFO</h2><div>'+esc(u.name)+' &middot; '+esc(u.id)+'</div></div><div class="stat"><div><span class="muted">Blood type</span><b>'+esc(p.blood||'Unknown')+'</b></div><div><span class="muted">Allergies</span><b style="font-size:16px">'+esc((p.allergies||[]).join(', ')||'None listed')+'</b></div></div><h3 style="margin-top:12px">Chronic conditions</h3><div>'+chronicPills(u)+'</div><h3 style="margin-top:12px">Current medicines</h3><div>'+(activeMeds(u).map(m=>'<span class="pill">'+esc(m.name+' '+m.dose)+'</span>').join('')||'None')+'</div>'+(activeMeds(u).some(m=>m.key==='warfarin')?'<div class="box sev-Major"><b>Takes warfarin (blood thinner).</b> Bleeding risk.</div>':'')+(activeMeds(u).some(m=>m.key==='insulin')?'<div class="box sev-Major"><b>Takes insulin.</b> Check glucose.</div>':'')+'<h3 style="margin-top:12px">Emergency contact</h3><p>'+esc(p.ecName||'Not set')+' '+esc(p.ecPhone||'')+'</p><div class="row"><a class="btn red" href="tel:123" style="text-align:center;text-decoration:none">Call ambulance 123</a>'+(p.ecPhone?'<a class="btn" href="tel:'+esc(p.ecPhone.replace(/[^0-9+]/g,''))+'" style="text-align:center;text-decoration:none">Call contact</a>':'')+'</div><br><button class="btn alt full" onclick="closeModal()">Close</button>')};
let crashT=null;
A.simCrash=()=>{let n=15;modal('<h2 style="color:#b91c1c;margin:0">Possible accident detected</h2><p>Are you OK? SOS opens automatically in <b id="cdn">15</b> s.</p><button class="btn full" onclick="clearInterval(crashT);closeModal()">I am OK</button><br><br><button class="btn red full" onclick="clearInterval(crashT);A.sos()">Show SOS now</button>');clearInterval(crashT);crashT=setInterval(()=>{n--;const e=$('#cdn');if(e)e.textContent=n;if(n<=0){clearInterval(crashT);A.sos()}},1000)};
let lastShake=0;window.addEventListener('devicemotion',e=>{const u=me();if(!u||u.role!=='patient'||!u.profile.crash)return;const a=e.accelerationIncludingGravity;if(!a)return;const g=Math.sqrt((a.x||0)**2+(a.y||0)**2+(a.z||0)**2);if(g>45&&Date.now()-lastShake>60000&&$('#modal').classList.contains('hidden')){lastShake=Date.now();A.simCrash()}});
/* ---------- patient: AI assistant ---------- */
const CHIPS=['I have diarrhea','Tell me about Augmentin','Check my medicines','I have a headache','I have heartburn'];
VIEWS.agent=u=>{const ch=u.chat||[];const md=window.HV_CHAT_MODE;let banner='';
 if(md&&md.mode==='simulated')banner='<div class="box">Simulated assistant: no model key is installed on this server, so the answers come from a scripted safety flow in the app. It still reads your record and books real appointments here.</div>';
 else if(md&&md.mode==='model')banner='<div class="box">Live model: '+esc(md.provider)+' / '+esc(md.model)+'. Answers are generated; the record and the booking come from this server.</div>';
 else if(!window.HV_SERVER)banner='<div class="box">Offline demo: the assistant runs inside this page from a scripted flow. No model is called.</div>';
 return '<div class="card">'+banner+voiceBar()+'<div class="chat" id="chatbox">'+(ch.length?ch.map(m=>'<div class="msg '+m.r+'">'+m.h+'</div>').join(''):'<div class="msg bot">'+esc(greetLine(u.name))+'<br><span class="muted">I have your record in front of me: conditions, allergies and the medicines you take. Ask about a medicine, or tell me a mild symptom.</span></div>')+'</div></div><div style="margin-bottom:8px">'+CHIPS.map(c=>'<button class="btn alt sm" style="margin:2px" onclick="A.ask(\''+c+'\')">'+c+'</button>').join('')+'</div><div class="row"><input id="ci" placeholder="Ask about a medicine or symptom" onkeydown="if(event.key===\'Enter\')A.ask()" style="margin:0">'+micBtn()+'<button class="btn" style="flex:0 0 70px" onclick="A.ask()">Send</button></div>'+micHint()+(ch.length?'<p><button class="btn alt sm" onclick="A.clearChat()">Clear chat</button></p>':'')+'<div class="orbsafe"></div>'};
let AGENT_STATE={step:'idle'};
/* ---------- floating assistant: an orb on every patient screen, opening a sheet ---------- */
let SHEET_OPEN=false;
const ORB_SVG='<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="1.6" opacity=".55"/><path d="M8.5 12.2c1.1 1.3 2.3 2 3.5 2s2.4-.7 3.5-2" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><circle cx="9.3" cy="9.7" r="1.15" fill="currentColor"/><circle cx="14.7" cy="9.7" r="1.15" fill="currentColor"/></svg>';
const GEAR_SVG='<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><circle cx="12" cy="12" r="3.2"/><path d="M12 3.5v2.2M12 18.3v2.2M3.5 12h2.2M18.3 12h2.2M6 6l1.6 1.6M16.4 16.4L18 18M18 6l-1.6 1.6M7.6 16.4L6 18"/></svg>';
/* Settings: voice, language and sign out, reachable from every patient screen. */
function ensureSettings(){
 if(document.getElementById('hvset'))return;
 const d=document.createElement('div');
 d.id='hvset';d.className='hidden';
 d.innerHTML='<div class="panel" role="dialog" aria-label="Settings">'+
  '<div class="head"><div style="flex:1"><div style="font-weight:800;font-size:15px">Settings</div><div class="muted" style="font-size:12px">Voice, language, account</div></div><button class="btn alt sm" onclick="A.closeSettings()" aria-label="Close">Close</button></div>'+
  '<div class="chat" id="hvsetbody"></div></div>';
 document.body.appendChild(d);
}
function renderSettings(){
 if(!document.getElementById('hvset'))return;
 const body=document.getElementById('hvsetbody');if(!body)return;
 const ar=(window.HVI18N&&HVI18N.lang()==='ar');
 const row=(label,inner)=>'<div class="setrow"><div class="setlabel">'+esc(label)+'</div><div class="setctl">'+inner+'</div></div>';
 body.innerHTML=
  row('Voice', '<button class="btn '+(voiceOn()?'':'alt')+' sm" onclick="A.voice('+(!voiceOn())+');renderSettings()">'+(voiceOn()?'Voice on':'Voice off')+'</button>')+
  row('Language', '<button class="btn '+(!ar?'':'alt')+' sm" onclick="A.lang(\'en\')">English</button> <button class="btn '+(ar?'':'alt')+' sm" onclick="A.lang(\'ar\')">العربية</button>')+
  row('Account', '<button class="btn alt sm" onclick="A.closeSettings();A.logout()">Sign out</button>');
 if(window.HVI18N)HVI18N.apply(body);
}
A.settings=()=>{ensureSettings();const d=document.getElementById('hvset');d.className='';renderSettings()};
A.closeSettings=()=>{const d=document.getElementById('hvset');if(d)d.className='hidden'};
A.lang=l=>{if(window.HVI18N)HVI18N.set(l);render();renderSettings()};
window.renderSettings=renderSettings;

/* A small human touch: the first line depends on the time of day. */
function dayPart(){const h=new Date().getHours();return h<5?'late':h<12?'morning':h<17?'afternoon':h<22?'evening':'late'}
function greetLine(name){
 const n=(name||'').split(' ')[0]||'there';
 const p=dayPart();
 const hello=p==='morning'?'Good morning':p==='afternoon'?'Good afternoon':p==='evening'?'Good evening':'Still up';
 const opener=p==='morning'?'Coffee first, or shall we get straight to it?':p==='afternoon'?'What can I do for you?':p==='evening'?'Long day? What do you need?':'Late one. What is going on?';
 return hello+', '+n+'. '+opener;
}
function orbButton(){
 const on=MIC&&MIC.on;
 return '<button class="orb'+(on?' listening':'')+'" id="hvorb" onclick="A.orb()" aria-label="Ask the assistant" title="Ask the assistant">'+ORB_SVG+'</button>';
}
function ensureSheet(){
 if(document.getElementById('hvsheet'))return;
 const d=document.createElement('div');
 d.id='hvsheet';d.className='hidden';
 d.innerHTML='<div class="panel" role="dialog" aria-label="HealthVault assistant">'+
  '<div class="head"><div class="av" id="hvsav">'+ORB_SVG+'</div><div style="flex:1"><div style="font-weight:800;font-size:15px">HealthVault assistant</div><div class="muted" style="font-size:12px" id="hvsstate">Ready</div></div><button class="btn alt sm" onclick="A.closeSheet()" aria-label="Close">Close</button></div>'+
  '<div class="chat" id="hvschat"></div>'+
  '<div class="foot" id="hvsfoot"></div></div>';
 document.body.appendChild(d);
}
function sheetChatHtml(u){
 const ch=(u.chat||[]);
 if(!ch.length)return '<div class="msg bot">'+esc(greetLine(u.name))+'</div>';
 return ch.map(m=>'<div class="msg '+m.r+'">'+m.h+'</div>').join('');
}
function renderSheet(){
 if(!SHEET_OPEN)return;
 ensureSheet();
 const u=me();if(!u)return;
 const sh=document.getElementById('hvsheet');
 sh.className='';
 document.getElementById('hvschat').innerHTML=sheetChatHtml(u);
 const st=document.getElementById('hvsstate');
 st.textContent=(MIC&&MIC.on)?'Listening...':(MIC&&MIC.err?MIC.err:(voiceOn()?'Voice on':'Voice off'));
 const av=document.getElementById('hvsav');if(av)av.className=(MIC&&MIC.on)?'av listening':'av';
 document.getElementById('hvsfoot').innerHTML=
  '<div class="row" style="margin-bottom:8px;align-items:center">'+
   '<button class="btn '+(voiceOn()?'':'alt')+' sm" style="flex:0 0 auto" onclick="A.voice('+(!voiceOn())+')">'+(voiceOn()?SVG_SPK_ON+'Voice on':SVG_SPK_OFF+'Voice off')+'</button>'+
   '<div style="flex:1;font-size:12.5px;color:#0f4f4a;font-weight:700">'+(voiceOn()?'I will read my answers out loud.':'Answers stay on screen.')+'</div></div>'+
  '<div class="row"><input id="ci2" placeholder="Ask me anything, or tap the mic" onkeydown="if(event.key===\'Enter\')A.askSheet()" style="margin:0">'+
   (SR_CTOR?'<button class="btn '+(MIC.on?'':'alt')+'" style="flex:0 0 58px" onclick="A.mic()" title="'+(MIC.on?'Stop listening':'Speak your question')+'">'+(MIC.on?SVG_STOP:SVG_MIC)+'</button>':'')+
   '<button class="btn" style="flex:0 0 70px" onclick="A.askSheet()">Send</button></div>'+
  (SR_CTOR?'':'<p class="muted" style="margin:6px 0 0">Voice input needs Chrome, Edge or Safari. Type instead.</p>');
 if(window.HVI18N)HVI18N.apply(sh);
 const box=document.getElementById('hvschat');
 box.scrollTop=box.scrollHeight;
}
A.orb=()=>{
 if(SHEET_OPEN){A.closeSheet();return}
 SHEET_OPEN=true;
 renderSheet();
 const box=document.getElementById('hvschat');if(box)box.scrollTop=box.scrollHeight;
 if(SR_CTOR&&!MIC.on){A.mic();setTimeout(renderSheet,60)}
 else{const i=document.getElementById('ci2');if(i)i.focus()}
};
A.closeSheet=()=>{
 SHEET_OPEN=false;
 stopSpeaking();
 if(MIC.on){try{MIC.rec&&MIC.rec.stop()}catch(e){} MIC.on=false;MIC.rec=null}
 const sh=document.getElementById('hvsheet');if(sh)sh.className='hidden';
 render();
};
A.askSheet=()=>{const i=document.getElementById('ci2');const t=(i&&i.value||'').trim();if(!t)return;i.value='';A.ask(t)};

/* ---------- speech: the assistant talks, and can listen ----------
   Everything is feature-detected. If the browser has no speech support the app
   behaves exactly as before: text in, text out, no errors. */
const VOICE_KEY='hv_voice_on';
const SR_CTOR = (typeof window!=='undefined') && (window.SpeechRecognition || window.webkitSpeechRecognition);
const TTS_OK = (typeof window!=='undefined') && ('speechSynthesis' in window) && (typeof window.SpeechSynthesisUtterance==='function');
let MIC={on:false, text:'', rec:null, err:''};
let LAST_SPOKEN='';
function voiceOn(){try{const v=localStorage.getItem(VOICE_KEY);return v===null?true:v==='1'}catch(e){return true}}
function setVoice(on){try{localStorage.setItem(VOICE_KEY,on?'1':'0')}catch(e){} if(!on)stopSpeaking()}
function pickVoice(){
 if(!TTS_OK)return null;
 let vs=[];try{vs=window.speechSynthesis.getVoices()||[]}catch(e){vs=[]}
 if(!vs.length)return null;
 const pref=['Google UK English Female','Google US English','Microsoft Aria Online (Natural) - English (United States)','Microsoft Libby Online (Natural) - English (United Kingdom)','Samantha','Karen','Daniel'];
 for(const p of pref){const f=vs.find(v=>v.name===p);if(f)return f}
 const en=vs.filter(v=>/^en(-|_)/i.test(v.lang||''));
 const natural=en.find(v=>/natural|neural|premium|enhanced|google/i.test(v.name||''));
 return natural||en[0]||vs[0]||null;
}
function stopSpeaking(){if(!TTS_OK)return;try{window.speechSynthesis.cancel()}catch(e){}}
/* What gets spoken: the words only. Tool chips, buttons and inputs are on the
   screen to show what the assistant did, but reading them aloud sounds wrong. */
function speakable(html){
 let t='';
 try{
  const d=document.createElement('div');
  d.innerHTML=String(html==null?'':html).replace(/<br\s*\/?>/gi,'. ').replace(/<\/(p|div|li|h3|b)>/gi,' ');
  d.querySelectorAll('.tool,button,input,svg,select,textarea').forEach(e=>e.remove());
  t=(d.textContent||'');
 }catch(e){t=String(html==null?'':html).replace(/<[^>]*>/g,' ')}
 t=t.replace(/&[a-z]+;/g,' ').replace(/[\u203a\u00bb]/g,' ').replace(/([?!.])\s*\./g,'$1').replace(/\.\s*\./g,'.').replace(/([:;,])\s*\./g,'$1').replace(/\s+/g,' ').trim();
 if(t.length>600){const cut=t.slice(0,600);const stop=Math.max(cut.lastIndexOf('. '),cut.lastIndexOf('? '),cut.lastIndexOf('! '));t=(stop>200?cut.slice(0,stop+1):cut)}
 return t;
}
function speakText(html){
 if(!TTS_OK||!voiceOn())return false;
 const t=speakable(html);
 if(!t)return false;
 try{
  const u=new window.SpeechSynthesisUtterance(t);
  const v=pickVoice();
  if(v){u.voice=v;u.lang=v.lang||'en-US'}else{u.lang='en-US'}
  u.rate=1;u.pitch=1;u.volume=1;
  window.speechSynthesis.cancel();
  window.speechSynthesis.speak(u);
  LAST_SPOKEN=t;
  return true;
 }catch(e){return false}
}
if(TTS_OK){try{window.speechSynthesis.onvoiceschanged=()=>{pickVoice()}}catch(e){}}
A.voice=on=>{setVoice(!!on);if(on)speakText('Voice on. I will read my answers aloud.');render()};
const SVG_SPK_ON='<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" style="vertical-align:-3px;margin-right:6px"><path d="M3 10v4h4l5 4V6L7 10H3zm12.5 2a4.5 4.5 0 0 0-2.5-4v8a4.5 4.5 0 0 0 2.5-4zM13 3.2v2.1a6.8 6.8 0 0 1 0 13.4v2.1A8.9 8.9 0 0 0 13 3.2z"/></svg>';
const SVG_SPK_OFF='<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" style="vertical-align:-3px;margin-right:6px"><path d="M3 10v4h4l5 4V6L7 10H3z"/><path d="M15.5 9.5l4 4m0-4l-4 4" stroke="currentColor" stroke-width="1.8" fill="none" stroke-linecap="round"/></svg>';
const SVG_MIC='<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" style="vertical-align:-4px"><path d="M12 15a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3z"/><path d="M18 12a6 6 0 0 1-12 0H4a8 8 0 0 0 7 7.9V22h2v-2.1A8 8 0 0 0 20 12h-2z"/></svg>';
const SVG_STOP='<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" style="vertical-align:-2px"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>';
function voiceBar(){
 if(!TTS_OK)return '<div class="box"><b>Spoken answers are not available in this browser.</b> Answers stay on screen as text.</div>';
 const on=voiceOn();
 return '<div class="row" style="align-items:center;margin-bottom:8px">'+
  '<button class="btn '+(on?'':'alt')+' sm" style="flex:0 0 auto" onclick="A.voice('+(!on)+')" aria-pressed="'+(on?'true':'false')+'">'+
   (on?SVG_SPK_ON+'Voice on':SVG_SPK_OFF+'Voice off')+'</button>'+
  '<div style="flex:1;font-size:12.5px;color:#0f4f4a;font-weight:700">'+(on?'I read every new answer out loud.':'Muted. Answers stay on screen.')+'</div></div>';
}
function micBtn(){
 if(!SR_CTOR)return '<button class="btn alt" style="flex:0 0 58px" disabled title="Speech input is not supported in this browser" aria-disabled="true">'+SVG_MIC+'</button>';
 return '<button class="btn '+(MIC.on?'':'alt')+'" style="flex:0 0 58px" onclick="A.mic()" title="'+(MIC.on?'Stop listening':'Speak your question')+'">'+(MIC.on?SVG_STOP:SVG_MIC)+'</button>';
}
function micHint(){
 if(SR_CTOR)return MIC.on?'<p class="muted" style="margin:6px 0 0">Listening... speak now.</p>':(MIC.err?'<p class="muted" style="margin:6px 0 0">'+esc(MIC.err)+'</p>':'');
 return '<p class="muted" style="margin:6px 0 0">Voice input needs Chrome, Edge or Safari. Type your question instead.</p>';
}
A.mic=()=>{
 if(typeof renderSheet==='function'&&SHEET_OPEN)setTimeout(renderSheet,0);
 if(!SR_CTOR){toast('Speech input is not supported in this browser');return}
 if(MIC.on){try{MIC.rec&&MIC.rec.stop()}catch(e){} return}
 let rec;
 try{rec=new SR_CTOR()}catch(e){MIC.err='Microphone could not start on this device.';render();return}
 MIC.rec=rec;MIC.on=true;MIC.err='';MIC.text='';render();
 rec.lang='en-US';rec.interimResults=true;rec.continuous=false;rec.maxAlternatives=1;
 rec.onresult=ev=>{
  let said='';
  for(let i=ev.resultIndex;i<ev.results.length;i++) said+=ev.results[i][0].transcript;
  MIC.text=said.trim();
  const box=document.getElementById('ci')||document.getElementById('ci2');
  if(box) box.value=MIC.text;
 };
 rec.onerror=ev=>{MIC.on=false;MIC.rec=null;MIC.err='Microphone: '+((ev&&ev.error)||'could not hear anything')+'.';render()};
 rec.onend=()=>{
  const said=MIC.text;MIC.on=false;MIC.rec=null;render();
  if(said){const box=document.getElementById('ci')||document.getElementById('ci2');if(box)box.value='';A.ask(said)}
 };
 try{rec.start()}catch(e){MIC.on=false;MIC.rec=null;MIC.err='Microphone could not start on this device.';render()}
};
A.clearChat=()=>{stopSpeaking();me().chat=[];AGENT_STATE={step:'idle'};save();render()};
const tool=(n,a)=>'<span class="tool">&#128295; '+esc(n)+(a?'('+esc(a)+')':'')+'</span><br>';
function agentReply(u,text){const t=text.toLowerCase();const tags=profileTags(u);let h='';
 if(KB.redFlagText.some(k=>t.includes(k)))return tool('triage','red-flag words')+'<b>This may be urgent.</b> Please do not wait for advice from an app. Call 123 or go to the nearest emergency department. <br><button class="btn red sm" onclick="A.sos()">Open SOS</button> <button class="btn sm" onclick="A.tab(\'docs\')">Find a doctor</button>';
 if(/check my med|my medicines|my medications|interaction.*my/.test(t)){const r=allMedsCheck(u);h+=tool('read_patient_record')+tool('check_drug_interactions','all active medicines');const n=activeMeds(u).length;h+=n<2?'You have '+n+' active medicine(s) in the checker, so there is nothing to compare yet.':(r.length?'Found '+r.length+' interaction(s):<br>'+r.map(i=>'<div class="box sev-'+i.sev+'"><b>'+i.sev+'.</b> '+esc(i.t)+'</div>').join(''):'No interactions found between your '+n+' active medicines in this dataset.');return h+'<div class="muted">Always confirm with your pharmacist.</div>'}
 const drugs=findDrugs(text);
 if(drugs.length){const k=drugs[0];const rep=checkNewMed(u,k);h+=tool('read_patient_record')+tool('lookup_medicine',k)+tool('check_drug_interactions',activeMeds(u).length+' active meds')+tool('check_food_interactions',k)+tool('personalise',(u.profile.chronic||[]).join(',')||'no chronic disease');return h+reportHtml(rep)}
 for(const s in KB.symptoms){const S=KB.symptoms[s];if(S.kw.some(k=>t.includes(k))){h+=tool('read_patient_record')+tool('symptom_guideline',s);h+='<b>'+S.name+'</b><br>'+S.self.map(x=>'&bull; '+esc(x)).join('<br>')+'<br><br><b>First, do any of these apply?</b><br>'+S.flags.map((f,i)=>'<label style="font-weight:400;display:block"><input type="checkbox" class="rf" style="width:auto;margin:0 6px 0 0">'+esc(f)+'</label>').join('')+'<button class="btn sm" style="margin-top:6px" onclick="A.symDecide(\''+s+'\')">Get advice</button>';return h}}
 return 'I can help with: (1) a medicine, e.g. "Augmentin" or "ibuprofen": side effects, food, interactions with your list; (2) "check my medicines"; (3) a mild symptom like diarrhea, headache, cold, sore throat, heartburn, constipation, nausea or muscle pain.'}
/* Every ask ends in a real bubble: an answer, or an error line with a retry
   button. A pending "thinking..." bubble can never survive a failed request,
   an unexpected response shape or a request that never comes back. */
let LAST_ASK='';
A.retry=()=>{if(LAST_ASK)A.ask(LAST_ASK)};
A.ask=async txt=>{
 const u=me();const inp=$('#ci');const text=(txt||(inp&&inp.value)||'').trim();if(!text)return;
 if(inp)inp.value='';
 LAST_ASK=text;
 u.chat=u.chat||[];
 const pend={r:'bot',h:'<span class="muted">thinking...</span>',pending:1};
 u.chat.push({r:'me',h:esc(text),t:text});
 u.chat.push(pend);
 /* The waiting bubble stays in this page only. Saving it would push a
    "thinking..." bubble to the server, and the next pull would put it back
    over the answer that replaced it. */
 render();
 let done=false;
 const errLine=msg=>'<span class="muted">'+esc(msg)+'</span><br><button class="btn alt sm" onclick="A.retry()">Try again</button>';
 const finish=h=>{
  if(done)return;done=true;
  try{clearTimeout(watch)}catch(e){}
  /* Always write into the live user object: a sync pull can replace the one
     this function started with, and then the answer would never show. */
  const u2=me()||u;
  const arr=(u2.chat||[]).slice();
  let at=-1;
  for(let i=arr.length-1;i>=0;i--){if(arr[i]&&arr[i].pending){at=i;break}}
  const bubble={r:'bot',h:h};
  if(pend.mode)bubble.mode=pend.mode;
  if(at>=0)arr[at]=bubble;else arr.push(bubble);
  u2.chat=arr.filter(m=>!m.pending);
  save();render();
 };
 const waitMs=(window.HV_ASK_TIMEOUT|0)||30000;
 const watch=setTimeout(()=>finish(errLine('I stopped waiting for an answer. Check your connection, then tap Try again.')),waitMs);
 let out=null,err='';
 try{
  if(window.HV_SERVER&&window.HV&&HV.chat){
   const msgs=u.chat.filter(m=>!m.pending).slice(-14).map(m=>({role:m.r==='me'?'user':'assistant',content:m.t||stripTags(m.h)}));
   out=await HV.chat(msgs,AGENT_STATE);
  }else{
   out=localAgent(u,text);
  }
 }catch(e){err=(e&&e.message)||'';out=null}
 if(!out||typeof out.reply!=='string'||!out.reply.trim()){
  finish(errLine(err||'I could not get an answer just now. Tap Try again in a moment.'));
  return;
 }
 const chips=(out.steps&&out.steps.length&&!/class="tool"/.test(out.reply))?stepChips(out.steps):'';
 if(out.mode)pend.mode=out.mode;
 finish(chips+out.reply);
 try{speakText(out.reply)}catch(e){}
 AGENT_STATE=out.state||{step:'idle'};
 save();
};
function stripTags(h){const d=document.createElement('div');d.innerHTML=h;return (d.textContent||'').replace(/\s+/g,' ').trim()}
function stepChips(steps){return (steps||[]).map(s=>'<span class="tool">&#8250; '+esc(s.tool)+(s.args?'('+esc(s.args)+')':'')+'</span>').join('')}
function nextSlotLocal(d){const now=new Date();for(let i=0;i<14;i++){const day=new Date(now.getTime()+i*86400e3);if(!(d.days||[]).includes(DAYS[day.getDay()]))continue;const w=new Date(day.getFullYear(),day.getMonth(),day.getDate(),d.from||9,0,0,0).getTime();if(w>Date.now()+60e3)return w}return Date.now()+86400e3}
function localAgent(u,text){
 const rec={name:u.name,patientId:u.id,conditions:(u.profile.chronic||[]),allergies:(u.profile.allergies||[]),meds:activeMeds(u).map(m=>({key:m.key,label:D[m.key].label,freq:m.freq||''})),labs:(u.labs||[]).map(l=>({name:l.name,value:l.value,date:l.date}))};
 const docs=DB.users.filter(x=>x.role==='doctor'&&x.approved&&x.status==='active').map(d=>({id:d.id,name:d.name,specialty:d.specialty,city:d.city,fee:d.fee}));
 if(window.HVAgent){
  const out=HVAgent.respond(text,AGENT_STATE,{kb:KB,record:rec,doctors:docs,actions:{
   book:id=>{const d=byId(id);if(!d)return{ok:false,why:'no such doctor'};DB.appts.push({id:uid('ap'),patientId:u.id,doctorId:id,when:nextSlotLocal(d),fee:d.fee,commission:Math.round(d.fee*DB.settings.commission)/100,status:'booked',created:Date.now(),paid:'demo'});save();return{ok:true}},
   addMedicine:o=>{u.meds=u.meds||[];u.meds.push({id:uid('m'),key:o.key,name:o.label,dose:'',freq:'every '+o.hours+' hours',hours:o.hours,status:'active',by:'added by patient',addedBy:'patient',started:Date.now()});save();return{ok:true}},
  }});
  return {mode:'simulated',reply:out.html,state:out.state,steps:out.steps};
 }
 return {mode:'simulated',reply:agentReply(u,text),state:{step:'idle'},steps:[]};
}
A.symDecide=s=>{const u=me();const S=KB.symptoms[s];const boxes=[...document.querySelectorAll('#chatbox .msg:last-child .rf')];const flagged=boxes.some(b=>b.checked);let h;
 if(flagged)h='<b>Please see a doctor.</b> One of the warning signs applies, so home remedies are not enough.<br><button class="btn sm" style="margin-top:6px" onclick="A.tab(\'docs\')">Find a nearby doctor</button>';
 else{const tg=profileTags(u);const ok=[],no=[];S.remedies.forEach(r=>{const bad=(r.avoidIf||[]).filter(x=>tg.has(x));if(bad.length)no.push(r.n+': not suitable for you ('+bad.map(x=>D[x]?D[x].label:x).join(', ')+')');else ok.push(r)});
  h=tool('filter_remedies','allergies, conditions, current meds')+'<b>Suggested (OTC, standard guidance)</b><br>'+(ok.map(r=>'<div class="box">'+esc(r.n)+'<br><span class="muted">'+esc(r.note)+'</span></div>').join('')||'<div class="box">Nothing safe to suggest for your profile. Please ask a pharmacist.</div>')+(no.length?'<b>Skipped for your safety</b>'+no.map(x=>'<div class="box sev-Moderate">'+esc(x)+'</div>').join(''):'')+((u.profile.chronic||[]).includes('diabetes')?'<div class="box">You have diabetes: avoid sugary syrups, sweeten with stevia, and check glucose more often while ill.</div>':'')+'<div class="muted">If it is not better in 2 to 3 days or gets worse, see a doctor.</div>'}
 u.chat.push({r:'bot',h});save();render()};
/* ---------- patient: doctors & booking ---------- */
const hav=(a,b)=>{const R=6371,t=x=>x*Math.PI/180,dl=t(b[0]-a[0]),dn=t(b[1]-a[1]);const x=Math.sin(dl/2)**2+Math.cos(t(a[0]))*Math.cos(t(b[0]))*Math.sin(dn/2)**2;return 2*R*Math.asin(Math.sqrt(x))};
let FILT={spec:'',gps:null};
VIEWS.docs=u=>{const docs=DB.users.filter(d=>d.role==='doctor'&&d.approved&&d.status==='active');const specs=[...new Set(docs.map(d=>d.specialty))];const from=FILT.gps||CITIES[u.profile.city]||CITIES.Cairo;
 const list=docs.filter(d=>!FILT.spec||d.specialty===FILT.spec).map(d=>({d,km:hav(from,CITIES[d.city]||from)})).sort((a,b)=>a.km-b.km);
 const mine=DB.appts.filter(a=>a.patientId===u.id).sort((a,b)=>b.when-a.when);
 return '<div class="card"><div class="row"><div><label>Specialty</label><select onchange="FILT.spec=this.value;render()"><option value="">All</option>'+specs.map(s=>'<option '+(FILT.spec===s?'selected':'')+'>'+esc(s)+'</option>').join('')+'</select></div><div><label>Sorted by distance from</label><div style="padding:10px 0">'+(FILT.gps?'My GPS':esc(u.profile.city))+'</div></div></div><button class="btn alt sm" onclick="A.gps()">Use my GPS</button></div>'+
 list.map(x=>{const d=x.d;const r=avg(d.ratings);return '<div class="card"><b>'+esc(d.name)+'</b> <span class="pill">'+esc(d.specialty)+'</span><br><span class="muted">'+esc(d.city)+' &middot; ~'+Math.round(x.km)+' km &middot; '+d.days.join(' ')+' '+d.from+':00-'+d.to+':00</span><br>'+(r?'<span class="pill amber">&#9733; '+r.toFixed(1)+' ('+d.ratings.length+')</span>':'<span class="pill">No ratings yet</span>')+' <span class="pill green">Reservation fee '+d.fee+' EGP</span><br><button class="btn sm" style="margin-top:6px" onclick="A.book(\''+d.id+'\')">Book</button></div>'}).join('')+
 '<div class="card"><h3>My appointments</h3><div class="list">'+(mine.map(a=>{const d=byId(a.doctorId)||{name:'?'};return '<div><b>'+esc(d.name)+'</b><br>'+new Date(a.when).toLocaleString()+' <span class="pill '+(a.status==='completed'?'green':a.status==='cancelled'?'red':'')+'">'+a.status+'</span> <span class="pill">'+a.fee+' EGP (demo payment)</span><br>'+(a.status==='booked'?'<button class="btn sm alt" onclick="A.cancelAp(\''+a.id+'\')">Cancel</button>':'')+(a.status==='completed'&&!a.rated?' Rate: '+[1,2,3,4,5].map(n=>'<button class="btn sm alt" onclick="A.rate(\''+a.id+'\','+n+')">'+n+'&#9733;</button>').join(' '):'')+'</div>'}).join('')||'<p class="muted">None yet.</p>')+'</div></div>'};
A.gps=()=>{if(!navigator.geolocation)return toast('GPS not available');navigator.geolocation.getCurrentPosition(p=>{FILT.gps=[p.coords.latitude,p.coords.longitude];render()},()=>toast('Location permission denied. Using your city.'),{timeout:8000})};
window.FILT=FILT;window.render=render;
A.book=id=>{const d=byId(id);modal('<h3>Book '+esc(d.name)+'</h3><p class="muted">'+esc(d.specialty)+' &middot; '+esc(d.city)+'<br>Works '+d.days.join(' ')+', '+d.from+':00 to '+d.to+':00</p><label>Date</label><input id="bd" type="date" min="'+today()+'" onchange="A.slots(\''+id+'\')"><label>Time</label><select id="bt"><option>Pick a date first</option></select><div class="box">Reservation fee: <b>'+d.fee+' EGP</b><br><span class="muted">Demo only: no real payment is taken in this prototype.</span></div><button class="btn full" onclick="A.confirmBook(\''+id+'\')">Confirm &amp; pay (demo)</button> <button class="btn alt full" style="margin-top:8px" onclick="closeModal()">Cancel</button>')};
A.slots=id=>{const d=byId(id),v=$('#bd').value;if(!v)return;const day=new Date(v+'T12:00:00').getDay();const sel=$('#bt');if(!d.days.includes(DAYS[day])){sel.innerHTML='<option value="">Doctor does not work on '+DAYS[day]+'</option>';return}
 const taken=DB.appts.filter(a=>a.doctorId===id&&a.status==='booked').map(a=>new Date(a.when).toISOString());let o='';for(let h=d.from;h<d.to;h++){const w=new Date(v+'T'+String(h).padStart(2,'0')+':00:00');if(w.getTime()<Date.now()||taken.includes(w.toISOString()))continue;o+='<option value="'+w.getTime()+'">'+h+':00</option>'}sel.innerHTML=o||'<option value="">No free slots</option>'};
A.confirmBook=id=>{const u=me(),d=byId(id),w=+$('#bt').value;if(!w)return toast('Pick a free time');DB.appts.push({id:uid('ap'),patientId:u.id,doctorId:id,when:w,fee:d.fee,commission:Math.round(d.fee*DB.settings.commission)/100,status:'booked',created:Date.now(),paid:'demo'});save();closeModal();render();toast('Booked')};
A.cancelAp=id=>{DB.appts.find(a=>a.id===id).status='cancelled';save();render()};
A.rate=(id,n)=>{const a=DB.appts.find(x=>x.id===id);a.rated=n;byId(a.doctorId).ratings.push(n);save();render();toast('Thanks')};
/* ---------- doctor ---------- */
let VIEWPT=null;
const pendingBanner=u=>u.approved?'':'<div class="card" style="border:2px solid #d97706"><b>Waiting for manager approval.</b><br><span class="muted">You cannot open patient records until a manager approves your account.</span></div>';
VIEWS.pts=u=>{if(!u.approved)return pendingBanner(u);let h='<div class="card"><h3>Open patient record</h3><label>Patient number (from the patient or their QR)</label><input id="pid" placeholder="HV-123456" value="'+esc(VIEWPT||'')+'"><button class="btn full" onclick="A.openPt()">Open record</button></div>';
 const p=VIEWPT&&byId(VIEWPT);if(p&&p.role==='patient'){const pr=p.profile;h+='<div class="card"><h3>'+esc(p.name)+'</h3><span class="pill">'+esc(p.id)+'</span> <span class="pill red">Blood '+esc(pr.blood||'?')+'</span><br>'+chronicPills(p)+'<br>'+((pr.allergies||[]).map(a=>'<span class="pill red">Allergy: '+esc(a)+'</span>').join(''))+'</div>'+
  '<div class="card"><h3>Medicines</h3><div class="list">'+((p.meds||[]).map(m=>'<div><b>'+esc(m.name)+'</b> '+esc(m.dose)+' every '+m.intervalH+' h x '+m.durationDays+' d <span class="pill">'+m.status+'</span><br><span class="muted">'+(m.startAt?'Started '+new Date(m.startAt).toLocaleDateString():'Not started')+' &middot; '+(m.addedBy==='patient'?(m.by&&m.by!=='You'?'added by patient, prescribed by '+esc(m.by):'added by patient'):esc(m.by||''))+'</span></div>').join('')||'<p class="muted">None.</p>')+'</div><button class="btn sm" onclick="A.presc()">+ Prescribe with interval</button></div>'+
  '<div class="card"><h3>Lab tests</h3><div class="list">'+((p.labs||[]).slice().sort((a,b)=>b.date.localeCompare(a.date)).map(l=>'<div><b>'+esc(l.name)+'</b> '+esc(l.date)+'<br>'+esc(l.result)+(l.file?' <a href="'+l.file+'" download>file</a>':'')+'</div>').join('')||'<p class="muted">None.</p>')+'</div></div>'}
 else if(VIEWPT)h+='<div class="card">No patient with that number on this device.</div>';return h};
A.openPt=()=>{const u=me();const m=($('#pid').value.toUpperCase().match(/HV-\d{6}/)||[])[0];if(!m)return toast('Enter a number like HV-123456');VIEWPT=m;const p=byId(m);if(p&&p.role==='patient')p.access.push({doc:u.name,t:Date.now()});save();render()};
A.presc=()=>modal('<h3>Prescribe</h3><label>Medicine</label><input id="rn1" list="mlist2" placeholder="Augmentin"><datalist id="mlist2">'+Object.keys(D).map(k=>'<option value="'+esc(D[k].label)+'">').join('')+'</datalist><label>Dose</label><input id="rd1" placeholder="1 g, 1 tablet"><div class="row"><div><label>Every (hours)</label><input id="ri1" type="number" value="12"></div><div><label>For (days)</label><input id="rdu1" type="number" value="7"></div></div><p class="muted">The patient taps Start and reminders begin at that interval.</p><button class="btn full" onclick="A.savePresc()">Send to patient</button> <button class="btn alt full" style="margin-top:8px" onclick="closeModal()">Cancel</button>');
A.savePresc=()=>{const u=me(),p=byId(VIEWPT),n=$('#rn1').value.trim();if(!n)return toast('Enter a medicine');const k=findDrugs(n)[0]||null;
 const rep=k?checkNewMed(p,k):null;p.meds.push({id:uid('m'),key:k,name:k?D[k].label.split(' (')[0]:n,dose:$('#rd1').value||'as directed',intervalH:Math.max(1,+$('#ri1').value||12),durationDays:Math.max(1,+$('#rdu1').value||7),startAt:null,status:'prescribed',by:u.name});save();
 modal('<p><b>Sent.</b> The patient will see it under Home and can start it.</p>'+(rep?reportHtml(rep):'')+'<button class="btn full" onclick="closeModal();render()">OK</button>');render()};
VIEWS.apps=u=>{if(!u.approved)return pendingBanner(u);const l=DB.appts.filter(a=>a.doctorId===u.id).sort((a,b)=>a.when-b.when);return '<div class="card"><h3>My visits</h3><div class="list">'+(l.map(a=>{const p=byId(a.patientId)||{name:'?'};return '<div><b>'+esc(p.name)+'</b> <span class="pill">'+esc(a.patientId)+'</span><br>'+new Date(a.when).toLocaleString()+' <span class="pill">'+a.status+'</span> '+a.fee+' EGP<br>'+(a.status==='booked'?'<button class="btn sm" onclick="A.doneAp(\''+a.id+'\')">Mark completed</button> <button class="btn sm alt" onclick="VIEWPT=\''+a.patientId+'\';A.tab(\'pts\')">Open record</button>':'')+'</div>'}).join('')||'<p class="muted">No bookings yet.</p>')+'</div></div>'};
A.doneAp=id=>{DB.appts.find(a=>a.id===id).status='completed';save();render()};
VIEWS.prof=u=>pendingBanner(u)+'<div class="card"><h3>My profile</h3><label>Specialty</label><input id="ds" value="'+esc(u.specialty)+'"><div class="row"><div><label>City</label><select id="dc">'+Object.keys(CITIES).map(c=>'<option '+(u.city===c?'selected':'')+'>'+c+'</option>').join('')+'</select></div><div><label>Fee (EGP)</label><input id="df" type="number" value="'+u.fee+'"></div></div><label>Working days</label><div>'+DAYS.map(d=>'<label style="font-weight:400"><input type="checkbox" class="dd" value="'+d+'" '+(u.days.includes(d)?'checked':'')+' style="width:auto;margin:0 2px">'+d+'</label> ').join('')+'</div><div class="row"><div><label>From</label><input id="dfr" type="number" value="'+u.from+'"></div><div><label>To</label><input id="dto" type="number" value="'+u.to+'"></div></div><button class="btn full" onclick="A.saveDoc()">Save</button></div><div class="card">Rating: '+(avg(u.ratings)?avg(u.ratings).toFixed(1)+' ('+u.ratings.length+')':'none yet')+'</div>';
A.saveDoc=()=>{const u=me();u.specialty=$('#ds').value;u.city=$('#dc').value;u.fee=+$('#df').value||0;u.days=[...document.querySelectorAll('.dd:checked')].map(x=>x.value);u.from=+$('#dfr').value;u.to=+$('#dto').value;save();toast('Saved')};
/* ---------- admin / manager ---------- */
VIEWS.dash=u=>{const pts=DB.users.filter(x=>x.role==='patient'),drs=DB.users.filter(x=>x.role==='doctor'),ap=DB.appts;const rev=ap.filter(a=>a.status!=='cancelled').reduce((s,a)=>s+(a.commission||0),0);
 return (DB.settings.adminPwChanged?'':'<div class="card" style="border:2px solid #b91c1c"><b>Change the default manager password now</b> (Settings tab).</div>')+'<div class="card"><h3>Overview</h3><div class="stat"><div><b>'+pts.length+'</b>Patients</div><div><b>'+drs.filter(d=>d.approved).length+'</b>Approved doctors</div><div><b>'+drs.filter(d=>!d.approved).length+'</b>Pending doctors</div><div><b>'+ap.length+'</b>Appointments</div><div><b>'+ap.filter(a=>a.status==='completed').length+'</b>Completed</div><div><b>'+rev.toFixed(0)+' EGP</b>Platform fees ('+DB.settings.commission+'%)</div></div></div><div class="card"><h3>Medicine records</h3>Total medicines logged: <b>'+pts.reduce((s,p)=>s+(p.meds||[]).length,0)+'</b><br>Lab tests logged: <b>'+pts.reduce((s,p)=>s+(p.labs||[]).length,0)+'</b></div>'};
VIEWS.users=u=>'<div class="card"><h3>Patients</h3><div class="list">'+(DB.users.filter(x=>x.role==='patient').map(p=>'<div><b>'+esc(p.name)+'</b> <span class="pill">'+esc(p.id)+'</span> <span class="pill '+(p.status==='suspended'?'red':'green')+'">'+p.status+'</span><br><span class="muted">'+esc(p.email)+' &middot; '+(p.meds||[]).length+' medicines, '+(p.labs||[]).length+' labs</span><br><button class="btn sm alt" onclick="A.susp(\''+p.id+'\')">'+(p.status==='suspended'?'Reactivate':'Suspend')+'</button> <button class="btn sm alt" onclick="A.resetPw(\''+p.id+'\')">Reset password</button> <button class="btn sm red" onclick="A.delUser(\''+p.id+'\')">Delete</button></div>').join('')||'<p class="muted">No patients yet.</p>')+'</div></div>';
VIEWS.drs=u=>'<div class="card"><h3>Doctors</h3><div class="list">'+(DB.users.filter(x=>x.role==='doctor').map(d=>'<div><b>'+esc(d.name)+'</b> <span class="pill">'+esc(d.specialty)+'</span> <span class="pill '+(d.approved?'green':'amber')+'">'+(d.approved?'approved':'pending')+'</span> <span class="pill '+(d.status==='suspended'?'red':'')+'">'+d.status+'</span><br><span class="muted">'+esc(d.email)+' &middot; '+esc(d.city)+' &middot; '+d.fee+' EGP</span><br>'+(d.approved?'<button class="btn sm alt" onclick="A.appr(\''+d.id+'\',false)">Revoke</button>':'<button class="btn sm" onclick="A.appr(\''+d.id+'\',true)">Approve</button>')+' <button class="btn sm alt" onclick="A.susp(\''+d.id+'\')">'+(d.status==='suspended'?'Reactivate':'Suspend')+'</button> <button class="btn sm red" onclick="A.delUser(\''+d.id+'\')">Delete</button></div>').join('')||'<p class="muted">None.</p>')+'</div></div>';
VIEWS.aps=u=>'<div class="card"><h3>All appointments</h3><table><tr><th>When</th><th>Patient</th><th>Doctor</th><th>Fee</th><th>Status</th></tr>'+(DB.appts.slice().sort((a,b)=>b.when-a.when).map(a=>'<tr><td>'+new Date(a.when).toLocaleString([], {day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit'})+'</td><td>'+esc(a.patientId)+'</td><td>'+esc((byId(a.doctorId)||{}).name)+'</td><td>'+a.fee+'</td><td>'+a.status+'</td></tr>').join('')||'<tr><td colspan=5>None</td></tr>')+'</table></div>';
VIEWS.set=u=>'<div class="card"><h3>Platform fee on reservations (%)</h3><input id="sc" type="number" min="0" max="100" value="'+DB.settings.commission+'"><button class="btn full" onclick="A.saveSet()">Save</button></div><div class="card"><h3>Change manager password</h3><label>New password (min 8)</label><input id="np" type="password"><button class="btn full" onclick="A.chPw()">Change</button></div><div class="card"><h3>Data</h3><button class="btn alt full" onclick="A.exp()">Export all data (JSON)</button><br><br><button class="btn red full" onclick="A.wipe()">Erase everything on this device</button></div>';
A.saveSet=()=>{DB.settings.commission=Math.max(0,Math.min(100,+$('#sc').value||0));save();toast('Saved')};
A.chPw=()=>{const p=$('#np').value;if(p.length<8)return toast('At least 8 characters');const u=me();u.pw=hashPw(u.email,p);DB.settings.adminPwChanged=true;save();toast('Password changed');render()};
A.susp=id=>{const x=byId(id);x.status=x.status==='suspended'?'active':'suspended';save();render()};
A.appr=(id,v)=>{byId(id).approved=v;save();render()};
A.delUser=id=>{if(!confirm('Delete this account and its data?'))return;DB.users=DB.users.filter(x=>x.id!==id);DB.appts=DB.appts.filter(a=>a.patientId!==id&&a.doctorId!==id);save();render()};
A.resetPw=id=>{const x=byId(id);const np='Temp'+Math.floor(100000+Math.random()*900000);x.pw=hashPw(x.email,np);save();modal('<h3>Temporary password</h3><p>Give this to '+esc(x.name)+':</p><div style="font-size:22px;font-weight:800">'+np+'</div><br><button class="btn full" onclick="closeModal()">Done</button>')};
A.exp=()=>{const blob=new Blob([JSON.stringify(DB.users.map(u=>({...u,pw:undefined})).concat(DB.appts),null,1)],{type:'application/json'});const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='healthvault-export.json';a.click()};
A.wipe=()=>{if(confirm('Erase ALL data on this device?')){localStorage.clear();load();render()}};
/* boot: the server build (index-server.html) sets HV_SERVER and boots from sync.js */
if(!window.HV_SERVER){load();render()}
