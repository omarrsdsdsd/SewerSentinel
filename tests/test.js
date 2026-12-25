// node tests/test.js | Node.js 18+ | no third-party modules
const {controller,plant}=require("../src/controller");
const assert=require("node:assert/strict"),fs=require("fs"),path=require("path");
let count=0;
function test(name,fn){fn();console.log("PASS",name);count++}
const x=(u=32,d=28,q=45,r=0)=>({u,d,q,r,h:54}), edge=x(60,40,30,0);
test("Nominal state",()=>{const s=controller().step(x(),0);assert.equal(s.status,"NORMAL");assert(!s.gate&&!s.led)});
test("Three qualifying samples including exact boundaries",()=>{
  let c=controller();assert.deepEqual([1,2,3].map(i=>c.step(edge,1000*i).status),["CHECK","CHECK","BLOCKAGE"])
});
test("Interrupted evidence resets",()=>{
  let c=controller();[edge,edge,x(60,41,30)].forEach((v,i)=>c.step(v,i*1000));assert.equal(c.step(edge,3000).hits,1)
});
test("Flow 31 excludes blockage",()=>assert.equal(controller().step(x(70,28,31),0).hits,0));
test("Rain with high flow",()=>assert.equal(controller().step(x(70,55,90,86),0).status,"RAIN"));
test("Manual open expires at 15 s",()=>{let c=controller();c.command("OPEN",0);assert(c.step(x(),14999).gate);assert(!c.step(x(),15000).gate)});
test("Link loss cancels override, recovery does not replay",()=>{
  let c=controller();c.command("OPEN",0);assert(c.step(x(),0).gate);assert(!c.step(x(),1000,false).gate);assert.equal(c.step(x(),2000,true).mode,"AUTO")
});
test("Auto acts offline",()=>{let c=controller(),s;for(let i=0;i<3;i++)s=c.step(edge,i*1000,false);assert(s.gate&&s.led)});
test("High override defeats Close at 85, clears at 65",()=>{
  let c=controller();c.command("CLOSE",0);assert.deepEqual([84,85,66,65].map((u,i)=>c.step(x(u),i*1000).gate),[false,true,true,false])
});
test("Lost echo parks servo and clears manual command",()=>{
  let c=controller();c.command("OPEN",0);let s=c.step(x(-1),0);assert(s.led&&!s.gate&&s.mode==="AUTO"&&s.status==="FAULT")
});
test("Missing humidity does not invalidate levels",()=>assert.equal(controller().step({...x(),h:-1},0).status,"NORMAL"));
test("Overflow marker starts at 95",()=>{let c=controller();assert(!c.step(x(94),0).overflow&&c.step(x(95),1000).overflow)});
const summary=["scenario,feedback,first_level60_s,first_block_alarm_s,first_overflow_s,peak_A_pct,overflow_samples"];
const raw=["scenario,feedback,t_s,u,d,q,r,h,status,gate_command,overflow"];
for(const [name,b,r] of [["normal",false,0],["rain",false,86],["block",true,0],["combined",true,86]]){
  for(const feedback of [false,true]){
    let model=plant(),c=controller(),s,level=0,block=0,spill=0,peak=0,over=0;
    for(let t=1;t<=60;t++){
      s=c.step(model(r,b,feedback&&s?.gate),1000*t);
      if(s.u>=60&&!level)level=t;
      if(s.status==="BLOCKAGE"&&!block)block=t;
      if(s.overflow&&!spill)spill=t;
      if(s.overflow)over++;peak=Math.max(peak,s.u);
      raw.push([name,feedback,t,s.u,s.d,s.q,s.r,s.h,s.status,s.gate,s.overflow].join(","));
    }
    test(name+" feedback="+feedback,()=>{
      assert.equal(block,b?(r?5:12):0);
      assert.equal(spill,b?(r?(feedback?8:7):(feedback?0:24)):(r&&!feedback?21:0));
    });
    summary.push([name,feedback,level||"",block||"",spill||"",peak,over].join(","));
  }
}
for(let [file,lines] of [["runs",summary],["samples",raw]])fs.writeFileSync(path.join(__dirname,file+".csv"),lines.join("\n")+"\n");
console.log(count,"checks passed. All times are model seconds.");
