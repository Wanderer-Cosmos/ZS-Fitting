const app = document.querySelector("#app"), notice = document.querySelector("#notice");
const OA = ["α₀ (cm⁻¹)","β (cm/W)","αₛ (cm⁻¹)","Iₛ (W/cm²)","γ (cm³/W²)","Rayleigh Range (m)","Peak Intensity (W/cm²)","Length (cm)"];
const CA = ["Rayleigh Range (m)","Wavelength (nm)","Peak Intensity (W/cm²)","Effective Length (cm)"];
let state, profile = localStorage.getItem("zscan-profile") || "", kind = "Open aperture";
let upload, session, openedPath, timer;
const esc = s => String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const el = id => document.getElementById(id);
function message(s) { notice.textContent=s; clearTimeout(timer); timer=setTimeout(()=>notice.textContent="",5000); }
let worker, sequence=0;
const pending=new Map();
function runtimeWorker() {
  if (!worker) {
    worker=new Worker("./worker.js");
    worker.onmessage=({data})=>{
      if (data.status) {message(data.status); return;}
      const request=pending.get(data.id);
      if (!request) return;
      pending.delete(data.id);
      data.error?request.reject(Error(data.error)):request.resolve(data.result);
    };
    worker.onerror=event=>{
      for (const request of pending.values()) request.reject(Error(event.message||"Scientific Runtime Failed."));
      pending.clear(); worker.terminate(); worker=null;
    };
  }
  return worker;
}
function readLocal(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
}
function localWrite(key,value) { localStorage.setItem(key,JSON.stringify(value)); }
function pythonCall(path,body) {
  return new Promise((resolve,reject)=>{
    const id=++sequence;
    pending.set(id,{resolve,reject});
    runtimeWorker().postMessage({id,path,body});
  });
}
async function api(path,body) {
  if (path==="state") {
    const fits=readLocal("zscan-fits",[]);
    return {recent:fits.map(f=>f.path),profiles:readLocal("zscan-profiles",{})};
  }
  if (path==="profiles") {localWrite("zscan-profiles",body); return {ok:true};}
  if (path==="open") {
    const fit=readLocal("zscan-fits",[]).find(f=>f.path===body.path);
    if (!fit) throw Error("Saved Fit Not Found.");
    return pythonCall("preview",{session:fit.session,values:fit.session.web_values})
      .then(r=>({...r,session:fit.session}));
  }
  if (path==="save") return saveLocalFit(body.session,body.values);
  return pythonCall(path,body);
}
function downloadLinks(files) {
  let panel=document.getElementById("downloads");
  if (!panel) {panel=document.createElement("section"); panel.id="downloads"; document.body.append(panel);}
  panel.replaceChildren();
  const title=document.createElement("strong"); title.textContent="Download Fit Files"; panel.append(title);
  for (const [name,blob] of files) {
    const a=document.createElement("a"); a.href=URL.createObjectURL(blob); a.download=name;
    a.textContent=name.split(".").pop().toUpperCase(); panel.append(a);
  }
  const close=document.createElement("button"); close.textContent="Close";
  close.onclick=()=>{panel.querySelectorAll("a").forEach(a=>URL.revokeObjectURL(a.href));panel.remove();};
  panel.append(close);
}
async function saveLocalFit(original,values) {
  const s={...original,web_values:values};
  const r=await pythonCall("preview",{session:s,values});
  const stem=(s.filename||"scan").replace(/\.[^.]+$/,"");
  const stamp=new Date().toISOString().replace(/[:.]/g,"-");
  const name=stem+"_"+stamp, path=name+".zfit";
  const fits=readLocal("zscan-fits",[]).filter(f=>f.path!==path);
  localWrite("zscan-fits",[{path,session:s},...fits].slice(0,5));
  if (el("plot")) showPlot(s,r);
  const csv=["z_m,transmission,fit,residual",...s.z.map((z,i)=>[z,s.t[i],r.fit[i],s.t[i]-r.fit[i]].join(","))].join("\n");
  const files=[[path,new Blob([JSON.stringify(s,null,2)],{type:"application/json"})],
    [name+".csv",new Blob([csv],{type:"text/csv"})]];
  const canvas=el("plot");
  if (canvas) {
    const image=await new Promise(resolve=>canvas.toBlob(resolve,"image/png"));
    if(image) files.push([name+".png",image]);
  }
  downloadLinks(files);
  return {path};
}
async function refresh() { state=await api("state"); }
function bind(id,fn) { el(id).onclick=()=>Promise.resolve().then(fn).catch(e=>message(e.message)); }
function screen(html) { app.innerHTML=html; el("switch").hidden=!profile; }
const btn=(id,text,primary=false)=>`<button id="${id}" class="${primary?"primary":""}">${text}</button>`;
function login() {
  screen(`<div class="center"><section class="panel login stack"><span class="eyebrow">Z-Scan Workspace</span>
    <h1>Welcome To Z-Scan</h1><label>Local Profile Name<input id="name" placeholder="Profile Name"></label>
    ${btn("login","Open Workspace",true)}</section></div>`);
  bind("login",()=>{const n=el("name").value.trim(); if(!n) throw Error("Enter a profile name.");
    profile=n; localStorage.setItem("zscan-profile",n); home();});
}
function home() {
  screen(`<div class="center"><div style="width:100%;text-align:center"><span class="eyebrow">${esc(profile)}</span>
  <h1>Z-Scan Workspace</h1><div class="cards">
  <section class="card"><h2>Fit New</h2>${btn("new","Open",true)}</section>
  <section class="card"><h2>Open Previous Fit</h2>${btn("recent","Open",true)}</section></div></div></div>`);
  bind("new",()=>choose("analysis")); bind("recent",recent);
}
function choose(tab) {
  screen(`<div class="bar"><h1>Fit New</h1>${btn("back","Fit Menu")}</div>
  <nav class="tabs"><button id="analysis" class="${tab==="analysis"?"active":""}">Aperture Analysis</button>
  <button id="presets" class="${tab==="presets"?"active":""}">Parameter Presets</button></nav>
  ${tab==="analysis"?`<div class="center"><div style="text-align:center"><h2>Choose An Aperture</h2><div class="cards">
   <section class="card"><h2>Open Aperture</h2>${btn("oa","Open Analysis",true)}</section>
   <section class="card"><h2>Closed Aperture</h2>${btn("ca","Open Analysis",true)}</section></div></div></div>`:presetForm()}`);
  bind("back",home); bind("analysis",()=>choose("analysis")); bind("presets",()=>choose("presets"));
  if(tab==="analysis") {bind("oa",()=>start("Open aperture")); bind("ca",()=>start("Closed aperture"));}
  else bindPresets();
}
function presets() { return (state.profiles[profile]||{}).presets || {}; }
function presetForm() {
  return `<section class="panel stack" style="max-width:560px"><h2>Laser Presets</h2>
  <label>Saved Preset<select id="presetList"><option value="">New Preset</option>${Object.keys(presets()).map(n=>`<option>${esc(n)}</option>`).join("")}</select></label>
  <label>Preset Name<input id="presetName"></label>
  ${["Wavelength (nm)","Peak Intensity (W/cm²)","Rayleigh Range (m)","Effective Length (cm)"].map((n,i)=>`<label>${n}<input id="laser${i}" value="${["532","1e8","0.001","0.01"][i]}"></label>`).join("")}
  ${btn("savePreset","Save Preset",true)}</section>`;
}
function bindPresets() {
  el("presetList").onchange=()=>{const n=el("presetList").value; el("presetName").value=n;
    if(n) presets()[n].forEach((v,i)=>el("laser"+i).value=v);};
  bind("savePreset",async()=>{const n=el("presetName").value.trim(), v=[0,1,2,3].map(i=>el("laser"+i).value);
    if(!n||v.some(x=>!Number.isFinite(+x)||+x<=0)) throw Error("Enter a name and positive values.");
    if(presets()[n]&&!confirm("Replace this preset?")) return;
    state.profiles[profile] ||= {}; state.profiles[profile].presets ||= {};
    state.profiles[profile].presets[n]=v; await api("profiles",state.profiles); choose("presets"); message("Preset Saved.");});
}
async function recent() {
  await refresh();
  screen(`<div class="bar"><h1>Open Previous Fit</h1>${btn("back","Fit Menu")}</div>
   <section class="panel stack"><h3>Five Most Recent Fits</h3><div class="recent">
   ${state.recent.length?state.recent.map((p,i)=>`<button data-index="${i}">${esc(p.split(/[\\/]/).pop())}</button>`).join(""):'<p class="muted">No Saved Fits</p>'}
   </div></section><div style="height:24px"></div><label>Open Session File<input id="file" type="file" accept=".zfit"></label>`);
  bind("back",home);
  app.querySelectorAll("[data-index]").forEach(b=>b.onclick=()=>openSession(state.recent[+b.dataset.index]).catch(e=>message(e.message)));
  el("file").onchange=async()=>{try {const f=el("file").files[0]; if(!f)return;
    session=await api("import",{session:JSON.parse(await f.text())}); openedPath=null;
    session=session.session; await showSession();}catch(e){message(e.message);}};
}
async function openSession(path) {const r=await api("open",{path}); session=r.session; openedPath=path; await showSession(r);}
function start(k) {
  kind=k; upload=null; session=null; openedPath=null;
  const labels=k==="Open aperture"?OA:CA, defaults=k==="Open aperture"?[0,"1e-9",0,"1e8",0,"0.001","1e8","0.01"]:["0.001",532,"1e8","0.01"];
  screen(`<div class="bar"><h1>${k==="Open aperture"?"Open Aperture":"Closed Aperture"}</h1>${btn("back","Aperture Menu")}</div>
  <div class="workspace"><section class="panel stack"><h2>Scan Settings</h2>
  <label>Open CSV Or Excel<input type="file" id="upload" accept=".csv,.xlsx,.xls"></label>
  <div id="columns" class="stack"></div>
  <div id="yRows" class="yrows"></div><button id="addY" disabled>Add Y Column</button>
  <label>Position Unit<select id="unit"><option>mm</option><option>µm</option><option>cm</option><option>m</option></select></label>
  <label>Center Method<select id="center"><option value="mean">Mean Of Z</option><option value="custom">Custom Center</option><option value="none">None</option></select></label>
  <label>Custom Center<input id="custom" value="0"></label>
  <div class="fields">${["First Row","Last Row","Every Nth Row"].map((n,i)=>`<label>${n}<input id="row${i}" type="number" value="${[0,0,1][i]}"></label>`).join("")}</div>
  <label><span><input type="checkbox" id="norm" checked> Normalize Transmission</span></label>
  <label>Laser Preset<select id="laser"><option value="">Select Preset</option>${Object.keys(presets()).map(n=>`<option>${esc(n)}</option>`).join("")}</select></label>
  <h3>Model Parameters</h3>
  ${labels.map((n,i)=>`<div class="param"><label>${esc(n)}<input id="v${i}" value="${defaults[i]}"></label>
   ${k==="Open aperture"?`<label>Fit<input id="f${i}" type="checkbox" ${[1,5].includes(i)?"checked":""}></label>`:""}</div>`).join("")}
  ${k==="Open aperture"?'<label><span><input id="focus" type="checkbox" checked> Fit Focus Position</span></label>':'<label><span><input id="zrfit" type="checkbox"> Fit Rayleigh Range</span></label><label>Initial Phase (rad)<input id="phase" value="0.1"></label>'}
  ${btn("fit","Run Fit",true)}</section>
  <section class="panel stack"><h2>Fit Results</h2><canvas id="plot" width="800" height="520"></canvas>
  <p id="metrics" class="muted">Load A Scan To Begin.</p>${btn("save","Save Fit Session",true)}</section></div>`);
  el("save").disabled=true; bind("back",()=>choose("analysis"));
  let scanInfo;
  function suggestRange() {
    if (!scanInfo || !el("zc") || k!=="Open aperture") return;
    const range=scanInfo.ranges[+el("zc").value];
    const factor={mm:1e-3,"µm":1e-6,cm:1e-2,m:1}[el("unit").value];
    if (range>0) el("v5").value=(range*factor*.1).toPrecision(5);
  }
  el("unit").onchange=suggestRange;
  el("upload").onchange=async()=>{try {const f=el("upload").files[0]; if(!f)return;
    const bytes=new Uint8Array(await f.arrayBuffer()); let s="";
    for(let i=0;i<bytes.length;i+=8192) s+=String.fromCharCode(...bytes.subarray(i,i+8192));
    const u={filename:f.name,data:btoa(s)}; const info=await api("scan",{...u,inspect:true}); upload=u; scanInfo=info;
    const options=info.columns.map((n,i)=>`<option value="${i}">${esc(n)}</option>`).join("");
    el("columns").innerHTML=`<label>Position Column<select id="zc">${options}</select></label>`;
    el("row1").value=info.rows-1;
    const addYRow=(selected,fit=false)=>{const choices=info.columns.map((n,i)=>[n,i]).filter(([,i])=>i!==+el("zc").value);
      if(selected===undefined)selected=(choices.find(([,i])=>![...el("yRows").querySelectorAll(".ycol")].some(c=>+c.value===i))||choices[0])[1];
      const row=document.createElement("div");row.className="yrow";
      row.innerHTML=`<select class="ycol">${choices.map(([n,i])=>`<option value="${i}" ${i===selected?"selected":""}>${esc(n)}</option>`).join("")}</select><label class="checkline"><input class="showY" type="checkbox" checked> Plot</label><label class="checkline"><input class="fitY" type="radio" name="fitY" ${fit||!el("yRows").querySelector(".fitY")?"checked":""}> Fit</label><button type="button" class="removeY">×</button>`;
      row.querySelector(".removeY").onclick=()=>{const wasFit=row.querySelector(".fitY").checked;row.remove();if(wasFit){const next=el("yRows").querySelector(".fitY");if(next)next.checked=true;}};el("yRows").append(row);};
    el("yRows").replaceChildren();addYRow(info.columns.length>1?1:0,true);el("addY").disabled=false;el("addY").onclick=()=>addYRow();
    el("zc").onchange=suggestRange; suggestRange();
    session=null; el("save").disabled=true;
  }catch(e){message(e.message);}};
  el("laser").onchange=()=>{const p=presets()[el("laser").value]; if(!p)return;
    const map=k==="Open aperture"?[[6,1],[5,2],[7,3]]:[[1,0],[2,1],[0,2],[3,3]];
    map.forEach(([i,j])=>el("v"+i).value=p[j]);};
  bind("fit",async()=>{
    if(!upload) throw Error("Open A Data File First.");
    const values=labels.map((_,i)=>+el("v"+i).value);
    const free=k==="Open aperture"?labels.map((_,i)=>el("f"+i).checked?i:-1).filter(i=>i>=0):[];
    const rows=[...el("yRows").querySelectorAll(".yrow")],fitRow=rows.find(row=>row.querySelector(".fitY").checked);
    if(!fitRow)throw Error("Select One Y Column To Fit.");
    const tcol=+fitRow.querySelector(".ycol").value,ycols=rows.filter(row=>row!==fitRow&&row.querySelector(".showY").checked).map(row=>+row.querySelector(".ycol").value);
    el("fit").disabled=true; el("metrics").textContent="Fitting…";
    try {const r=await api("scan",{...upload,kind:k,values,free,unit:el("unit").value,center:el("center").value,
      custom:+el("custom").value,normalized:el("norm").checked,zcol:+el("zc").value,tcol,ycols,
      start:+el("row0").value,end:+el("row1").value,step:+el("row2").value,
      fit_focus:k==="Open aperture"?el("focus").checked:false,fit_zr:k==="Closed aperture"?el("zrfit").checked:false,
      phase:k==="Closed aperture"?+el("phase").value:0});
      session=r.session; showPlot(session,r); el("save").disabled=false;
    } finally {el("fit").disabled=false;}
  });
  bind("save",saveCurrent);
}
function showPlot(s,r) {
  const c=el("plot"), ctx=c.getContext("2d"), w=c.width,h=c.height;
  ctx.clearRect(0,0,w,h); ctx.fillStyle="#171b31"; ctx.fillRect(0,0,w,h);
  const z=s.z,t=s.t,f=r.fit,extras=s.extra_series||[],allZ=[...z,...extras.flatMap(e=>e.z)],allY=[...t,...f,...extras.flatMap(e=>e.t)],xmin=Math.min(...allZ),xmax=Math.max(...allZ);
  const lo=Math.min(...allY), hi=Math.max(...allY), pad=55;
  const X=x=>pad+(x-xmin)/(xmax-xmin||1)*(w-2*pad);
  const Y=y=>h-pad-(y-lo)/(hi-lo||1)*(h-2*pad);
  ctx.strokeStyle="#424766"; ctx.strokeRect(pad,pad,w-2*pad,h-2*pad);
  ctx.strokeStyle="#a18bcf"; ctx.lineWidth=3; ctx.beginPath();
  z.forEach((x,i)=>i?ctx.lineTo(X(x),Y(f[i])):ctx.moveTo(X(x),Y(f[i]))); ctx.stroke();
  ctx.fillStyle="#829bc5"; z.forEach((x,i)=>{ctx.beginPath();ctx.arc(X(x),Y(t[i]),4,0,Math.PI*2);ctx.fill();});
  const colors=["#75a8a0","#d0a66e","#b57d92","#82a7c7"];
  extras.forEach((series,k)=>{ctx.strokeStyle=colors[k%colors.length];ctx.lineWidth=2;ctx.beginPath();series.z.forEach((x,i)=>i?ctx.lineTo(X(x),Y(series.t[i])):ctx.moveTo(X(x),Y(series.t[i])));ctx.stroke();});
  ctx.fillStyle="#c3c4dc";ctx.font="16px system-ui";ctx.fillText("Transmission",pad,30);ctx.fillText("z (m)",w/2,h-12);
  el("metrics").textContent=`R² ${r.r2==null?"—":r.r2.toFixed(5)} · RMSE ${r.rmse.toPrecision(4)}`;
}
async function showSession(result) {
  if(!result) result=await api("preview",{session,values:session.web_values});
  screen(`<div class="bar"><h1>Previous Fit</h1>${btn("back","Recent Fits")}</div>
  <div class="workspace"><section class="panel stack"><h2>Parameters</h2>
  ${session.web_labels.map((n,i)=>`<label>${esc(n)}<input id="edit${i}" value="${esc(session.web_values[i])}"></label>`).join("")}
  ${btn("preview","Update Preview",true)}${btn("save","Save As New Fit")}</section>
  <section class="panel stack"><canvas id="plot" width="800" height="520"></canvas><p id="metrics"></p></section></div>`);
  bind("back",recent); showPlot(session,result);
  bind("preview",async()=>{const values=session.web_labels.map((_,i)=>+el("edit"+i).value);
    const r=await api("preview",{session,values}); session.web_values=values; showPlot(session,r);});
  bind("save",async()=>{const values=session.web_labels.map((_,i)=>+el("edit"+i).value);
    await api("preview",{session,values}); session.web_values=values; await saveCurrent();});
}
async function saveCurrent() {
  if(!session) return;
  const values=session.web_values || null;
  const r=await api("save",{session,values}); await refresh(); message("Fit Saved: "+r.path.split(/[\\/]/).pop());
}
el("switch").onclick=()=>{profile="";localStorage.removeItem("zscan-profile");login();};
refresh().then(()=>profile?home():login()).catch(e=>message(e.message));

