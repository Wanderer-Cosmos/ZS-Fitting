const app = document.querySelector("#app"), notice = document.querySelector("#notice");
const OA = ["α₀ (cm⁻¹)","β (cm/W)","αₛ (cm⁻¹)","Iₛ (W/cm²)","γ (cm³/W²)","Rayleigh Range (m)","Peak Intensity (W/cm²)","Length (cm)"];
const CA = ["Rayleigh Range (m)","Wavelength (nm)","Peak Intensity (W/cm²)","Effective Length (cm)"];
let state, profile = localStorage.getItem("zscan-profile") || "", kind = "Open aperture";
let upload, session, openedPath, timer, lastResult;
const chart={zoom:1,panX:0,panY:0,grid:true,inspector:true,pan:false,residual:false,drag:null,data:null};
const esc = s => String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const el = id => document.getElementById(id);
function message(s) { notice.textContent=s; clearTimeout(timer); timer=setTimeout(()=>notice.textContent="",5000); }
async function api(path, body) {
  const r=await fetch("/api/"+path,body===undefined?{}:{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
  const data=await r.json(); if(!r.ok) throw Error(data.error||"Request failed"); return data;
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
  <label><span><input id="presetCW" type="checkbox"> Continuous Wave (CW)</span></label>
  ${["Average Power (mW)","Pulse Duration","Repetition Rate (Hz)","Beam Waist (µm)","Wavelength (nm)","Peak Intensity (W/cm²)","Rayleigh Range (m)","Effective Length (cm)"].map((n,i)=>`<label>${n}<input id="laser${i}" value="${["","","","25","532","1e8","0.001","0.01"][i]}"></label>`).join("")}
  <label>Pulse Unit<select id="presetUnit"><option>fs</option><option selected>ps</option><option>ns</option></select></label>
  ${btn("savePreset","Save Preset",true)}</section>`;
}
function bindPresets() {
  const togglePresetPulse=()=>["laser1","laser2"].forEach(id=>el(id).disabled=el("presetCW").checked);
  el("presetCW").onchange=togglePresetPulse;
  el("presetList").onchange=()=>{const n=el("presetList").value; el("presetName").value=n;
    if(n) {let v=presets()[n];if(v.length===4)v=[false,"","","","25",...v,"ps"];
      el("presetCW").checked=!!v[0];v.slice(1,9).forEach((x,i)=>el("laser"+i).value=x);el("presetUnit").value=v[9]||"ps";togglePresetPulse();}};
  bind("savePreset",async()=>{const n=el("presetName").value.trim(), cw=el("presetCW").checked,
    v=[0,1,2,3,4,5,6,7].map(i=>el("laser"+i).value), unit=el("presetUnit").value;
    const required=[v[0],v[3],v[4],v[5],v[6],v[7],...(cw?[]:[v[1],v[2]])];
    if(!n||required.some(x=>!x||!Number.isFinite(+x)||+x<=0)) throw Error("Enter Positive Laser Values. Pulse Duration And Repetition Rate Can Be Blank For CW.");
    if(presets()[n]&&!confirm("Replace this preset?")) return;
    state.profiles[profile] ||= {}; state.profiles[profile].presets ||= {};
    state.profiles[profile].presets[n]=[cw,...v,unit]; await api("profiles",state.profiles); choose("presets"); message("Preset Saved.");});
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
  <label>Position Unit<select id="unit"><option>mm</option><option>µm</option><option>cm</option><option>m</option></select></label>
  <label>Center Method<select id="center"><option value="mean">Mean Of Z</option><option value="custom">Custom Center</option><option value="none">None</option></select></label>
  <label>Custom Center<input id="custom" value="0"></label>
  <div class="fields">${["First Row","Last Row","Every Nth Row"].map((n,i)=>`<label>${n}<input id="row${i}" type="number" value="${[0,0,1][i]}"></label>`).join("")}</div>
  <label><span><input type="checkbox" id="norm" checked> Normalize Transmission</span></label>
  <h3>Laser Parameters</h3>
  <label><span><input type="checkbox" id="cw"> Continuous Wave (CW)</span></label>
  <div class="fields"><label>Average Power (mW)<input id="power"></label>
  <label>Pulse Duration<input id="duration"></label>
  <label>Pulse Unit<select id="pulseUnit"><option>fs</option><option selected>ps</option><option>ns</option></select></label>
  <label>Repetition Rate (Hz)<input id="repRate"></label>
  <label>Beam Waist (µm)<input id="waist" value="25"></label>
  <label>Wavelength (nm)<input id="laserWave" value="532"></label></div>
  <label>Laser Preset<select id="laser"><option value="">Select Preset</option>${Object.keys(presets()).map(n=>`<option>${esc(n)}</option>`).join("")}</select></label>
  ${btn("calculateLaser","Calculate Laser Parameters")}
  <h3>Model Parameters</h3>
  ${labels.map((n,i)=>`<div class="param"><label>${esc(n)}<input id="v${i}" value="${defaults[i]}"></label>
   ${k==="Open aperture"?`<label>Fit<input id="f${i}" type="checkbox" ${[1,5].includes(i)?"checked":""}></label>`:""}</div>`).join("")}
  ${k==="Open aperture"?'<label><span><input id="focus" type="checkbox" checked> Fit Focus Position</span></label>':'<label><span><input id="zrfit" type="checkbox"> Fit Rayleigh Range</span></label><label>Initial Phase (rad)<input id="phase" value="0.1"></label>'}
  ${btn("fit","Run Fit",true)}</section>
  <section class="panel stack"><h2>Fit Results</h2><div class="chartbar">
  <button id="zoomIn" title="Zoom In">+</button><button id="zoomOut" title="Zoom Out">−</button>
  <button id="pan" title="Pan Chart">Pan</button><button id="resetChart" title="Reset Zoom">Reset</button>
  <label class="checkline"><input id="gridChart" type="checkbox" checked> Grid</label>
  <label class="checkline"><input id="inspectChart" type="checkbox" checked> Inspect Points</label>
  <label class="checkline"><input id="residualChart" type="checkbox"> Residuals</label></div>
  <canvas id="plot" width="800" height="520"></canvas>
  <p id="metrics" class="muted">Load A Scan To Begin.</p>${btn("save","Save Fit Session",true)}</section></div>`);
  el("save").disabled=true; bind("back",()=>choose("analysis"));
  bind("zoomIn",()=>{chart.zoom=Math.min(12,chart.zoom*1.25);showPlot(session,lastResult);});
  bind("zoomOut",()=>{chart.zoom=Math.max(1,chart.zoom/1.25);showPlot(session,lastResult);});
  bind("resetChart",()=>{chart.zoom=1;chart.panX=0;chart.panY=0;showPlot(session,lastResult);});
  bind("pan",()=>{chart.pan=!chart.pan;el("pan").classList.toggle("active",chart.pan);});
  el("gridChart").onchange=()=>{chart.grid=el("gridChart").checked;if(session)showPlot(session,lastResult);};
  el("inspectChart").onchange=()=>chart.inspector=el("inspectChart").checked;
  el("residualChart").onchange=()=>{chart.residual=el("residualChart").checked;if(session)showPlot(session,lastResult);};
  chart.zoom=1;chart.panX=0;chart.panY=0;chart.residual=false;chart.pan=false;
  function setPulseEnabled() {const enabled=!el("cw").checked;
    ["duration","pulseUnit","repRate"].forEach(id=>el(id).disabled=!enabled);}
  el("cw").onchange=setPulseEnabled;
  el("upload").onchange=async()=>{try {const f=el("upload").files[0]; if(!f)return;
    const bytes=new Uint8Array(await f.arrayBuffer()); let s="";
    for(let i=0;i<bytes.length;i+=8192) s+=String.fromCharCode(...bytes.subarray(i,i+8192));
    const u={filename:f.name,data:btoa(s)}; const info=await api("scan",{...u,inspect:true}); upload=u;
    const options=info.columns.map((n,i)=>`<option value="${i}">${esc(n)}</option>`).join("");
    el("columns").innerHTML=`<label>Position Column<select id="zc">${options}</select></label><label>Transmission Column<select id="tc">${options}</select></label>`;
    el("tc").selectedIndex=Math.min(1,info.columns.length-1); el("row1").value=info.rows-1;
    session=null; el("save").disabled=true;
  }catch(e){message(e.message);}};
  el("laser").onchange=()=>{let p=presets()[el("laser").value];if(!p)return;
    if(p.length===4)p=[false,"","","","25",...p,"ps"];
    el("cw").checked=!!p[0];setPulseEnabled();
    ["power","duration","repRate","waist"].forEach((id,i)=>el(id).value=p[i+1]||"");
    el("laserWave").value=p[5]||"532";
    el("pulseUnit").value=p[9]||"ps";
    const map=k==="Open aperture"?[[6,6],[5,7],[7,8]]:[[0,7],[1,5],[2,6],[3,8]];
    map.forEach(([i,j])=>el("v"+i).value=p[j]);};
  bind("calculateLaser",()=>{
    const power=+el("power").value,waist=+el("waist").value;
    if(!(power>0&&waist>0))throw Error("Enter Positive Average Power And Beam Waist.");
    let peak=power*1e-3;
    if(!el("cw").checked) {
      const duration=+el("duration").value,rep=+el("repRate").value;
      const factor={fs:1e-15,ps:1e-12,ns:1e-9}[el("pulseUnit").value];
      if(!(duration>0&&rep>0))throw Error("Enter Positive Pulse Duration And Repetition Rate.");
      peak=.94*(power*1e-3/rep)/(duration*factor);
    }
    const intensity=2*peak/(Math.PI*(waist*1e-4)**2);
    const wave=+el("laserWave").value;
    if(!(wave>0))throw Error("Enter A Positive Wavelength.");
    const zr=Math.PI*(waist*1e-6)**2/(wave*1e-9);
    el("v"+(kind==="Open aperture"?6:2)).value=intensity.toPrecision(6);
    el("v"+(kind==="Open aperture"?5:0)).value=zr.toPrecision(6);
    if(kind==="Closed aperture")el("v1").value=wave;
    message("Peak Intensity And Rayleigh Range Updated.");
  });
  bind("fit",async()=>{
    if(!upload) throw Error("Open A Data File First.");
    const values=labels.map((_,i)=>+el("v"+i).value);
    const free=k==="Open aperture"?labels.map((_,i)=>el("f"+i).checked?i:-1).filter(i=>i>=0):[];
    el("fit").disabled=true; el("metrics").textContent="Fitting…";
    try {const r=await api("scan",{...upload,kind:k,values,free,unit:el("unit").value,center:el("center").value,
      custom:+el("custom").value,normalized:el("norm").checked,zcol:+el("zc").value,tcol:+el("tc").value,
      start:+el("row0").value,end:+el("row1").value,step:+el("row2").value,
      fit_focus:k==="Open aperture"?el("focus").checked:false,fit_zr:k==="Closed aperture"?el("zrfit").checked:false,
      phase:k==="Closed aperture"?+el("phase").value:0});
      session=r.session; lastResult=r; showPlot(session,r); el("save").disabled=false;
    } finally {el("fit").disabled=false;}
  });
  bind("save",saveCurrent);
}
function showPlot(s,r) {
  const c=el("plot"), ctx=c.getContext("2d"), w=c.width,h=c.height;
  lastResult=r; chart.data={session:s,result:r};
  ctx.clearRect(0,0,w,h); ctx.fillStyle="#171b31"; ctx.fillRect(0,0,w,h);
  const z=s.z,t=s.t,f=r.fit, xmin=Math.min(...z),xmax=Math.max(...z);
  const lo=Math.min(...t,...f), hi=Math.max(...t,...f), pad=58;
  const residual=t.map((v,i)=>v-f[i]);
  const plotBottom=chart.residual?h*.67:h-pad;
  const midY=chart.residual?h*.77:plotBottom;
  const xmid=(xmin+xmax)/2+chart.panX*(xmax-xmin);
  const half=(xmax-xmin)/(2*chart.zoom);
  const xlo=xmid-half,xhi=xmid+half;
  const range=(hi-lo)/chart.zoom;
  const ymid=(lo+hi)/2+chart.panY*(hi-lo);
  const ylo=ymid-range/2,yhi=ymid+range/2;
  const X=x=>pad+(x-xlo)/(xhi-xlo||1)*(w-2*pad);
  const Y=y=>plotBottom-(y-ylo)/(yhi-ylo||1)*(plotBottom-pad);
  ctx.strokeStyle="#424766"; ctx.strokeRect(pad,pad,w-2*pad,plotBottom-pad);
  if(chart.grid) {
    ctx.font="12px system-ui";ctx.fillStyle="#969bb8";ctx.lineWidth=1;
    for(let i=0;i<=5;i++) {
      const yy=pad+i*(plotBottom-pad)/5, value=yhi-i*(yhi-ylo)/5;
      ctx.strokeStyle="#343a58";ctx.beginPath();ctx.moveTo(pad,yy);ctx.lineTo(w-pad,yy);ctx.stroke();
      ctx.fillText(value.toPrecision(3),5,yy+4);
      const xx=pad+i*(w-2*pad)/5, xv=xlo+i*(xhi-xlo)/5;
      ctx.beginPath();ctx.moveTo(xx,pad);ctx.lineTo(xx,plotBottom);ctx.stroke();
      ctx.fillText(xv.toPrecision(3),xx-20,plotBottom+18);
    }
  }
  ctx.strokeStyle="#a18bcf"; ctx.lineWidth=3; ctx.beginPath();
  z.forEach((x,i)=>{if(x<xlo||x>xhi)return;i?ctx.lineTo(X(x),Y(f[i])):ctx.moveTo(X(x),Y(f[i]));});ctx.stroke();
  ctx.fillStyle="#829bc5";z.forEach((x,i)=>{if(x<xlo||x>xhi)return;ctx.beginPath();ctx.arc(X(x),Y(t[i]),4,0,Math.PI*2);ctx.fill();});
  ctx.fillStyle="#c3c4dc";ctx.font="16px system-ui";ctx.fillText("Transmission",pad,30);ctx.fillText("z (m)",w/2,plotBottom+34);
  if(chart.residual) {
    const extent=Math.max(...residual.map(Math.abs),1e-12)*1.15;
    const ry=y=>midY+(h-pad-midY)/2-y/extent*(h-pad-midY)/2;
    ctx.strokeStyle="#424766";ctx.strokeRect(pad,midY,w-2*pad,h-pad-midY);
    ctx.strokeStyle="#9380b5";ctx.beginPath();ctx.moveTo(pad,ry(0));ctx.lineTo(w-pad,ry(0));ctx.stroke();
    ctx.fillStyle="#829bc5";z.forEach((x,i)=>{if(x<xlo||x>xhi)return;ctx.beginPath();ctx.arc(X(x),ry(residual[i]),3,0,Math.PI*2);ctx.fill();});
    ctx.fillStyle="#c3c4dc";ctx.fillText("Residual",pad,midY+17);
  }
  if(!c.dataset.chartBound) {
    c.dataset.chartBound="1";
    c.onwheel=e=>{e.preventDefault();chart.zoom=Math.max(1,Math.min(12,chart.zoom*(e.deltaY<0?1.12:.89)));showPlot(chart.data.session,chart.data.result);};
    c.ondblclick=()=>{chart.zoom=1;chart.panX=0;chart.panY=0;showPlot(chart.data.session,chart.data.result);};
    c.onpointerdown=e=>{if(!chart.pan)return;chart.drag=[e.clientX,e.clientY,chart.panX,chart.panY];c.setPointerCapture(e.pointerId);};
    c.onpointerup=()=>chart.drag=null;
    c.onpointermove=e=>{
      if(chart.drag&&chart.pan) {
        const [sx,sy,px,py]=chart.drag, box=c.getBoundingClientRect();
        chart.panX=px-(e.clientX-sx)/box.width*2/chart.zoom;
        chart.panY=py+(e.clientY-sy)/box.height*2/chart.zoom;
        showPlot(chart.data.session,chart.data.result);return;
      }
      if(!chart.inspector||!chart.data)return;
      const box=c.getBoundingClientRect(), mx=(e.clientX-box.left)*w/box.width;
      const plotX=xlo+(mx-pad)/(w-2*pad)*(xhi-xlo);
      let i=0;for(let j=1;j<z.length;j++)if(Math.abs(z[j]-plotX)<Math.abs(z[i]-plotX))i=j;
      const pointTip=`Point ${i+1} · z ${z[i].toPrecision(5)} m · T ${t[i].toPrecision(5)} · Fit ${f[i].toPrecision(5)}`;
      c.title=pointTip;
    };
  }
  el("metrics").textContent=`R² ${r.r2==null?"—":r.r2.toFixed(5)} · RMSE ${r.rmse.toPrecision(4)}`;
}
async function showSession(result) {
  if(!result) result=await api("preview",{session,values:session.web_values});
  screen(`<div class="bar"><h1>Previous Fit</h1>${btn("back","Recent Fits")}</div>
  <div class="workspace"><section class="panel stack"><h2>Parameters</h2>
  ${session.web_labels.map((n,i)=>`<label>${esc(n)}<input id="edit${i}" value="${esc(session.web_values[i])}"></label>`).join("")}
  ${btn("preview","Update Preview",true)}${btn("save","Save As New Fit")}</section>
  <section class="panel stack"><div class="chartbar"><button id="zoomIn">+</button><button id="zoomOut">−</button>
  <button id="pan">Pan</button><button id="resetChart">Reset</button>
  <label class="checkline"><input id="gridChart" type="checkbox" checked> Grid</label>
  <label class="checkline"><input id="inspectChart" type="checkbox" checked> Inspect Points</label>
  <label class="checkline"><input id="residualChart" type="checkbox"> Residuals</label></div>
  <canvas id="plot" width="800" height="520"></canvas><p id="metrics"></p></section></div>`);
  bind("back",recent); showPlot(session,result);
  bind("zoomIn",()=>{chart.zoom=Math.min(12,chart.zoom*1.25);showPlot(session,lastResult);});
  bind("zoomOut",()=>{chart.zoom=Math.max(1,chart.zoom/1.25);showPlot(session,lastResult);});
  bind("resetChart",()=>{chart.zoom=1;chart.panX=0;chart.panY=0;showPlot(session,lastResult);});
  bind("pan",()=>{chart.pan=!chart.pan;el("pan").classList.toggle("active",chart.pan);});
  el("gridChart").onchange=()=>{chart.grid=el("gridChart").checked;showPlot(session,lastResult);};
  el("inspectChart").onchange=()=>chart.inspector=el("inspectChart").checked;
  el("residualChart").onchange=()=>{chart.residual=el("residualChart").checked;showPlot(session,lastResult);};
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

