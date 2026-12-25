const $=id=>document.getElementById(id),buttons=[...document.querySelectorAll('[data-mode]')];
const scenes=["Normal","Heavy rain","Blockage","Rain + block","Echo fault","Custom"];
const desc={NORMAL:"Balanced readings. No sustained restriction detected.",RAIN:"Elevated flow during rain. Both chambers can rise together without a local obstruction.",BLOCKAGE:"Likely restriction between A and B. Level separation and low flow persisted for three samples.",CHECK:"Possible restriction. Waiting for three consecutive matching samples.",WATCH:"Elevated upstream water. Check the trend and downstream flow.",FAULT:"Missing level signal. Check the sensor. The demo gate is parked closed."};
let role="local",scene=0,ctl,model,t,rows,last,cut=false,paused=false,client=null,linked=false,base="",received=0,waiting="",wantedAt=0;
const names=["A level","B level","Flow","Rain","Humidity"];
const keys=["u","d","q","r","h"];
const pct=n=>n==null||n<0?"—":n+"%";
const now=()=>role==="remote"?Date.now():1000*t;
const stamp=()=>role==="remote"?new Date().toTimeString().slice(0,8):"T+"+t+" s";
const online=()=>role==="local"?!cut:linked;
const fresh=()=>role!=="remote"||linked&&received>0&&Date.now()-received<7500;
function log(msg){
  let line=document.createElement("div"),time=document.createElement("time");
  time.textContent=stamp();line.append(time,msg);$("events").prepend(line);
  if($("events").children.length>50)$("events").lastChild.remove();
}
function plot(){
  const points=rows.slice(-60),y=v=>132-1.2*v;
  let html=[100,85,50,0].map(n=>'<text x="0" y="'+(y(n)+4)+'" style="font-size:12px">'+n+'</text><path d="M35 '+y(n)+'H752" stroke="'+(n===85?'#c87353':'#d2e2e8')+'" stroke-dasharray="'+(n===85?'6 4':'0')+'"/>').join("");
  ["u","d","q"].forEach((k,j)=>{
    let path="",move=true;
    for(let i=0;i<points.length;i++){
      const v=points[i][k];if(v<0){move=true;continue}
      const x=35+i*12.1;
      if(points[i].gap)move=true;
      path+=(move?"M":"L")+x+" "+y(v)+" ";move=false;
      if(i===points.length-1)path+="l0.1 0";
    }
    html+='<path d="'+path+'" fill="none" stroke="'+["#086ba2","#008474","#bf6527"][j]+'" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>';
  });$("plot").innerHTML=html;
}
function decorate(){
  let ok=online(),live=fresh(),tag=$("network");
  tag.textContent=role==="local"?(cut?"Link down · edge active":"Simulated link OK"):!linked?"MQTT offline":role==="node"?"MQTT publishing":live?"Live MQTT":"No fresh samples";
  tag.className="pill"+(!ok||!live?" warning":"");
  $("clock").textContent=role==="remote"?(received?Math.floor((Date.now()-received)/1000)+" s since receipt":"Waiting for device"):stamp()+(paused?" · Paused":"");
  $("readings").className=live?"":"off";
  $("sceneTitle").textContent=role==="remote"?"Received telemetry":" / "+scenes[scene];
  $("source").textContent=role==="local"?"Browser model · 1 sample/s":role==="node"?"Virtual device · MQTT":"MQTT subscriber · QoS 0";
  buttons.forEach(b=>{b.disabled=!ok||!live||!last||paused||last.status==="FAULT"||role==="node";b.classList.toggle("selected",!!last&&live&&last.mode===b.dataset.mode)});
  $("drop").textContent=cut?"Restore link":"Simulate link loss";$("drop").hidden=role!=="local";
  $("pause").textContent=paused?"Resume":"Pause";$("pause").hidden=role!=="local";
  if(!live){
    $("status").textContent="NO LIVE DATA";$("status").className="pill notice";$("gate").textContent="Unknown";$("ledtext").textContent="Unknown";$("led").style.background="";
    $("explain").textContent=last?"Last known readings shown. Remote control is disabled until new telemetry arrives.":"Connect both endpoints on the same lab channel to receive data.";
  }
  if(waiting&&Date.now()-wantedAt>6000){log("Command unconfirmed");waiting=""}
  $("response").textContent=role==="node"?"Send commands from the live dashboard.":!ok||!live?"Remote control unavailable.":waiting?"Waiting for device state…":last?.high?"High-level override active.":last?.status==="FAULT"?"Sensor fault lockout.":role==="local"?"Local model • command on next sample.":"Mode confirmed by device telemetry.";
}
function render(s){
  const alarm=s.led||s.overflow;
  $("status").textContent=(s.overflow?"OVERFLOW · ":s.high?"HIGH · ":"")+s.status;
  $("status").className="pill status"+(alarm?" warning":s.status==="CHECK"||s.status==="WATCH"?" notice":"");
  $("metrics").innerHTML=keys.map((k,i)=>'<div><span>'+names[i]+'</span><b>'+pct(s[k])+'</b></div>').join("");
  for(const [id,v] of [["wa",s.u],["wb",s.d]]){const height=Math.max(0,v)*1.49;$(id).setAttribute("y",208-height);$(id).setAttribute("height",height)}
  $("aVal").textContent=pct(s.u);$("bVal").textContent=pct(s.d);
  $("delta").textContent=s.status==="FAULT"?"No echo":"Δ level  "+(s.u-s.d)+" pp";
  $("vote").textContent="Restriction evidence  "+s.hits+" / 3";
  $("flow").textContent="Flow  "+pct(s.q)+"  →";
  $("arrows").style.opacity=s.q/100;$("obstruction").style.display=s.status==="BLOCKAGE"?"":"none";
  $("explain").textContent=(s.overflow?"Overflow marker reached. ":"")+desc[s.status];
  $("gate").textContent=s.gate?"Open · 90°":"Closed · 0°";$("gate").className="pill"+(s.gate?" notice":"");
  $("led").style.background=s.led?"#df4a2f":"#bed0d5";$("ledtext").textContent=s.led?"ON":"OFF";
  plot();decorate();
}
function record(s,gap=false){
  if(!last||last.status!==s.status)log(s.status);
  if(!last||last.gate!==s.gate)log(s.gate?"Gate opened":"Gate closed");
  if(last&&last.high!==s.high)log(s.high?"High override":"Override cleared");
  if(s.overflow&&!last?.overflow)log("Overflow marker");
  if(last&&last.mode!==s.mode)log("Mode "+s.mode);
  if(waiting===s.mode){log("Confirmed "+waiting);waiting=""}
  last=s;rows.push({time:role==="remote"?new Date().toISOString():t,...s,link:online(),gap});
  if(rows.length>3600)rows.shift();
  render(s);
}
function tick(){
  if(role==="remote"||paused){decorate();return}
  t++;
  let x=scene===5?Object.fromEntries(keys.map(k=>[k,+$("range"+k).value])):model(scene===1||scene===3?86:0,scene===2||scene===3,last?.gate);
  if(scene===4)x.u=-1;
  const s=ctl.step(x,now(),online());record(s);
  if(role==="node"&&linked)client.publish(base+"/state",JSON.stringify(s));
}
function choose(index){
  scene=index;$("sliders").hidden=scene!==5;
  [...$("scenarios").children].forEach((b,i)=>b.classList.toggle("selected",i===scene));
  log(scenes[scene]+" selected");decorate();
}
function reset(){
  ctl=controller();model=plant();rows=[];t=-1;last=null;paused=false;cut=false;received=0;waiting="";
  $("events").replaceChildren();$("metrics").replaceChildren();$("plot").replaceChildren();
  for(const id of ["aVal","bVal","delta","vote","flow"])$(id).textContent="";
  for(const id of ["wa","wb"])$(id).setAttribute("height",0);
  $("obstruction").style.display="none";
  scene=0;$("sliders").hidden=true;[...$("scenarios").children].forEach((b,i)=>b.classList.toggle("selected",i===0));
  tick();
}
scenes.forEach((s,i)=>{let b=document.createElement("button");b.textContent=s;b.onclick=()=>choose(i);$("scenarios").append(b)});
keys.forEach((k,i)=>{
  const v=[68,31,18,4,56][i];
  let label=document.createElement("label");label.className="inputrow";
  label.innerHTML=names[i]+'<input id="range'+k+'" type="range" min="0" max="'+(i<2?98:100)+'" value="'+v+'"><b>'+v+'</b>';
  label.querySelector("input").oninput=e=>label.lastChild.textContent=e.target.value;
  $("sliders").append(label);
});
$("reset").onclick=reset;$("pause").onclick=()=>{paused=!paused;decorate()};
$("drop").onclick=()=>{cut=!cut;ctl.command("AUTO",now());log(cut?"Link lost · auto":"Link restored");decorate()};
buttons.forEach(b=>b.onclick=()=>{
  const action=b.dataset.mode;
  if(role==="local")ctl.command(action,now());
  else if(!client?.publish(base+"/cmd",action))return;
  log("Requested "+action);waiting=action;wantedAt=Date.now();decorate();
});
function stop(){
  client?.stop();client=null;linked=false;received=0;waiting="";ctl?.command("AUTO",now());
  $("link").textContent="";$("connect").textContent="Connect";$("channel").disabled=false;
}
$("role").onchange=()=>{stop();role=$("role").value;$("net").hidden=role==="local";$("controls").hidden=role==="remote"; reset()};
function onMessage(data){
  if(role==="node"){
    if(["AUTO","OPEN","CLOSE"].includes(data)){ctl.command(data,now());log("Received "+data)}
    return;
  }
  let s;try{s=JSON.parse(data)}catch{return}
  if(!s||!keys.every(k=>Number.isInteger(s[k])&&s[k]>=-1&&s[k]<=100)||!Object.hasOwn(desc,s.status)||!["AUTO","OPEN","CLOSE"].includes(s.mode)||!Number.isInteger(s.hits)||s.hits<0||s.hits>3||!["high","led","gate","overflow"].every(k=>typeof s[k]==="boolean"))return;
  const gap=!fresh();received=Date.now();record(s,gap);
}
$("connect").onclick=()=>{
  if(client){stop();log("Disconnected");decorate();return}
  const channel=$("channel").value.trim();
  if(!/^[a-z0-9-]{8,40}$/.test(channel)){$("link").textContent="Use 8–40 lowercase letters, numbers or hyphens.";return}
  base="iot902453/"+channel;
  if(role==="remote")reset();
  $("channel").disabled=true;$("connect").textContent="Disconnect";
  client=mqtt("wss://test.mosquitto.org:8081/mqtt",base+(role==="node"?"/cmd":"/state"),onMessage,(ok,msg)=>{
    linked=ok;if(!ok){received=0;ctl.command("AUTO",now())}
    $("link").textContent=msg;log(msg);decorate();
  });
};
$("csv").onclick=()=>{
  const cols=["time","u","d","q","r","h","status","hits","mode","gate","high","led","overflow","link","gap"];
  let a=document.createElement("a");a.href=URL.createObjectURL(new Blob([[cols.join(","),...rows.map(r=>cols.map(k=>r[k]).join(","))].join("\r\n")],{type:"text/csv"}));
  a.download="sewer-"+role+".csv";a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
};
reset();
const initialRole=new URLSearchParams(location.search).get("mode");
if(["node","remote"].includes(initialRole)){
  $("role").value=initialRole;
  $("role").onchange();
}
setInterval(tick,1000);
