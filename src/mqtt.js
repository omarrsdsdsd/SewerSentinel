// Small MQTT 3.1.1 client for this lab only. Clean session, one QoS 0 subscription,
// no retained writes. The browser handles the WebSocket and TLS layers.
function mqtt(url,topic,onData,onState){
  const enc=new TextEncoder(), dec=new TextDecoder();
  const word=n=>[n>>8,n&255], str=s=>{let b=enc.encode(s);return [...word(b.length),...b]};
  let sock,ready=false,stopped=false,retry,ping,deadline;
  function send(code,body=[]){
    let n=body.length, header=[code];
    do{let b=n%128;n=Math.floor(n/128);header.push(b+(n?128:0))}while(n);
    sock.send(Uint8Array.from([...header,...body]));
  }
  function connect(){
    if(stopped)return;
    onState(false,"Connecting");
    sock=new WebSocket(url,"mqtt");sock.binaryType="arraybuffer";
    let buf=[], last=Date.now();
    deadline=setTimeout(()=>sock.close(),12000);
    sock.onopen=()=>send(16,[...str("MQTT"),4,2,0,30,...str("ss-"+crypto.randomUUID().slice(0,16))]);
    sock.onmessage=e=>{
      last=Date.now();
      if(e.data.byteLength>16384)return sock.close();
      buf.push(...new Uint8Array(e.data));
      while(buf.length>=2){
        let n=0,i=1,m=1,b;
        do{
          if(i>=buf.length)return;
          b=buf[i++];n+=(b&127)*m;m*=128;
          if(n>8192||i>5)return sock.close();
        }while(b&128);
        if(buf.length<i+n)return;
        const code=buf[0], a=new Uint8Array(buf.splice(0,i+n).slice(i));
        if(code===32){
          if(a[1]!==0)return sock.close();
          send(130,[0,1,...str(topic),0]);
        }else if(code===144){
          if(a[2]!==0)return sock.close();
          clearTimeout(deadline); ready=true;onState(true,"Subscribed");
          ping=setInterval(()=>Date.now()-last>40000?sock.close():send(192),12000);
        }else if(code===48 && ready){ // ignore retained or unexpected packets
          let end=2+(a[0]<<8)+a[1];
          if(dec.decode(a.slice(2,end))===topic) onData(dec.decode(a.slice(end)));
        }
      }
    };
    sock.onerror=()=>sock.close();
    sock.onclose=()=>{
      clearInterval(ping);clearTimeout(deadline);ready=false;
      if(!stopped){onState(false,"Retrying in 4 s");retry=setTimeout(connect,4000)}
    };
  }
  connect();
  return {publish(path,s){
    if(!ready||sock.readyState!==1)return false;
    send(48,[...str(path),...enc.encode(s)]);return true;
  },stop(){
    stopped=true;clearTimeout(retry);clearTimeout(deadline);clearInterval(ping);
    sock.onmessage=sock.onopen=null;
    if(sock.readyState===1)send(224);
    sock.close();ready=false;
  }};
}
