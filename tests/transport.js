// Browser integration test. Requires Node and Playwright with Chrome installed.
// An in-memory MQTT fixture handles only the frames used by this project.
// The public URL is intercepted before any network request.
const {chromium}=require("playwright"),assert=require("node:assert/strict");
const url=require("url").pathToFileURL(require("path").resolve(__dirname,"../Dashboard.html")).href;
(async()=>{
 const browser=await chromium.launch({headless:true,channel:"chrome"});
 try{
 const ctx=await browser.newContext({viewport:{width:1280,height:1060}});
 const subs=new Map(),errors=[];let msg=0,cmd=0,device;
 await ctx.routeWebSocket(/test\.mosquitto\.org/,ws=>{
  ws.onMessage(data=>{
    let k=1,len=0,m=1,b;
    do{b=data[k++];len+=(b&127)*m;m*=128}while(b&128);
    assert.equal(len,data.length-k);
    const a=data.subarray(k);
    if(data[0]===16){
      assert.equal(a.toString("utf8",2,6),"MQTT");assert.equal(a[6],4);assert.equal(a[7],2);
      ws.send(Buffer.from([32,2,0,0]));
    }else if(data[0]===130){
      let topic=a.toString("utf8",4,4+a.readUInt16BE(2));subs.set(topic,ws);
      if(topic.endsWith("/cmd"))device=ws;
      ws.send(Buffer.from([144,3,a[0],a[1],0]));
    }else if(data[0]===48){
      let topic=a.toString("utf8",2,2+a.readUInt16BE(0));
      if(topic.endsWith("/cmd"))cmd++;else msg++;
      subs.get(topic)?.send(data);
    }else if(data[0]===192)ws.send(Buffer.from([208,0]));
    else assert.equal(data[0],224)
  });
 });
 const [dev,ui]=await Promise.all([ctx.newPage(),ctx.newPage()]);
 for(const p of [dev,ui]){
   p.on("pageerror",e=>errors.push(e.message));
   await p.goto(url);await p.selectOption("#role",p===dev?"node":"remote");await p.click("#connect");
   await p.waitForSelector("#link:text('Subscribed')",{timeout:5000});
 }
 const wait=(sel,txt,timeout=6000)=>ui.waitForFunction(([s,t])=>document.querySelector(s).textContent.includes(t),[sel,txt],{timeout});
 await wait("#network","Live MQTT");console.log("PASS subscribe and receive telemetry");
 await ui.click('[data-mode=OPEN]');await wait("#gate","Open");
 assert.equal(cmd,1);console.log("PASS reverse command and confirmed gate state");
 await ui.click('[data-mode=AUTO]');await wait("#gate","Closed");
 await dev.click("#scenarios button:nth-child(6)");await wait("#status","BLOCKAGE");
 console.log("PASS persistent blockage propagated");
 await ui.screenshot({path:require("path").resolve(__dirname,"../Evidence/08-Loopback.png"),fullPage:true});
 device.close({code:1000,reason:"test interruption"});await dev.waitForSelector("#link:text('Retrying')");
 await dev.waitForSelector("#link:text('Subscribed')",{timeout:8000});await wait("#network","Live MQTT");
 console.log("PASS automatic reconnect and resubscribe");
 await dev.click("#connect");await wait("#network","No fresh samples",10500);
 assert(await ui.isDisabled('[data-mode=OPEN]'));console.log("PASS stale data interlock");
 await dev.click("#connect");await wait("#network","Live MQTT");assert.deepEqual(errors,[]);
 assert(msg>=5&&cmd===2);console.log("PASS resumed telemetry. Local fixture only, no public Internet.");
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
