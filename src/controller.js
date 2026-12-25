// One decision per sample. All percentages use the same 0..100 scale.
function controller(){
  let hits=0, high=false, mode="AUTO", until=0;
  function command(action,now){
    if(!["AUTO","OPEN","CLOSE"].includes(action))return;
    mode=action; until=now+15000;
  }
  function step(x,now,online=true){
    let {u,d,q,r,h}=x;
    const fault=![u,d,q,r].every(v=>Number.isFinite(v)&&v>=0&&v<=100);
    if(!online||now>=until||fault) mode="AUTO";
    const candidate=!fault&&u>=60&&u-d>=20&&q<=30;
    hits=candidate?Math.min(3,hits+1):0;
    if(!fault){
      if(u>=85)high=true;
      if(u<=65)high=false;
    }
    const block=hits===3;
    const status=fault?"FAULT":block?"BLOCKAGE":candidate?"CHECK":r>=40&&q>30&&u>=45?"RAIN":u>=60?"WATCH":"NORMAL";
    // Servo represents a bypass gate in a dry model. A missing echo parks it closed.
    const gate=!fault&&(high||mode==="OPEN"||(mode==="AUTO"&&block));
    return {u,d,q,r,h,status,hits,mode,high:high&&!fault,gate,led:fault||high||block,overflow:!fault&&u>=95};
  }
  return {step,command};
}
// Discrete two-storage teaching model. q is a normalized flow index.
// Step size and coefficients are illustrative, not calibrated hydraulics.
function plant(){
  let a=32,b=28;
  return (rain,restricted,open)=>{
    const q=Math.min(125,Math.max(0,45+1.7*(a-b-4)))*(restricted?0.16:1);
    const out=Math.max(0,45+2*(b-28));
    a=Math.max(0,Math.min(98,a+0.095*(45+rain*0.85-q-(open?38:0))));
    b=Math.max(0,Math.min(98,b+0.095*(q-out)));
    return {u:Math.round(a),d:Math.round(b),q:Math.round(Math.min(q,100)),r:rain,h:Math.round(51+rain*0.43)};
  };
}
if(typeof module!=="undefined")module.exports={controller,plant};
