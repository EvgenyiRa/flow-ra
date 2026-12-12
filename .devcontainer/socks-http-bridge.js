'use strict';

// Локальный HTTP CONNECT -> SOCKS5 мост для CLI-инструментов (например, codex),
// чей HTTP-клиент не умеет работать напрямую с socks5:// / socks5h:// прокси.
const http=require('http');
const net=require('net');
const fs=require('fs');
const crypto=require('crypto');
const {spawn}=require('child_process');

function parseSocksUrl(rawUrl){
  const u=new URL(rawUrl);
  if((u.protocol!=='socks5:')&&(u.protocol!=='socks5h:')){
    throw new Error(`Unsupported upstream protocol: ${u.protocol}`);
  }
  const port=(u.port)?parseInt(u.port,10):1080;
  return {
    host:u.hostname,
    port,
    user:(u.username)?decodeURIComponent(u.username):'',
    pass:(u.password)?decodeURIComponent(u.password):'',
  };
}

function encodeTargetAddr(targetHost){
  if(net.isIPv4(targetHost)){
    const parts=targetHost.split('.').map((x)=>parseInt(x,10));
    return Buffer.from([0x01,...parts]);
  }
  const hostBuf=Buffer.from(targetHost,'utf8');
  if(hostBuf.length>255){
    throw new Error('Target hostname too long for SOCKS5');
  }
  return Buffer.concat([Buffer.from([0x03,hostBuf.length]),hostBuf]);
}

function connectSocks5(upstream,targetHost,targetPort,cb){
  const sock=net.connect(upstream.port,upstream.host);
  let stage=0;
  let buf=Buffer.alloc(0);
  let settled=false;

  const fail=(err)=>{
    if(settled){ return; }
    settled=true;
    sock.destroy();
    cb(err);
  };

  sock.setTimeout(15000,()=>{ fail(new Error('SOCKS5 handshake timeout')); });
  sock.on('error',fail);
  sock.on('close',()=>{
    if(!settled){ fail(new Error('SOCKS5 closed during handshake')); }
  });

  const hasAuth=((upstream.user.length>0)||(upstream.pass.length>0));
  sock.on('connect',()=>{
    const methods=(hasAuth)?Buffer.from([0x05,0x02,0x00,0x02]):Buffer.from([0x05,0x01,0x00]);
    sock.write(methods);
  });

  const sendConnect=()=>{
    stage=2;
    const addrBuf=encodeTargetAddr(targetHost);
    const portBuf=Buffer.alloc(2);
    portBuf.writeUInt16BE(targetPort,0);
    sock.write(Buffer.concat([Buffer.from([0x05,0x01,0x00]),addrBuf,portBuf]));
  };

  sock.on('data',(chunk)=>{
    buf=Buffer.concat([buf,chunk]);
    if((stage===0)&&(buf.length>=2)){
      if(buf[0]!==0x05){ return fail(new Error('Invalid SOCKS5 version')); }
      const method=buf[1];
      buf=buf.subarray(2);
      if(method===0x00){
        sendConnect();
      }else if((method===0x02)&&hasAuth){
        stage=1;
        const u=Buffer.from(upstream.user,'utf8');
        const p=Buffer.from(upstream.pass,'utf8');
        if((u.length>255)||(p.length>255)){
          return fail(new Error('SOCKS5 credentials exceed 255 bytes'));
        }
        sock.write(Buffer.concat([Buffer.from([0x01,u.length]),u,Buffer.from([p.length]),p]));
      }else{
        return fail(new Error(`SOCKS5 auth method rejected: ${method}`));
      }
    }

    if((stage===1)&&(buf.length>=2)){
      if(buf[1]!==0x00){ return fail(new Error(`SOCKS5 auth failed: ${buf[1]}`)); }
      buf=buf.subarray(2);
      sendConnect();
    }

    if((stage===2)&&(buf.length>=4)){
      if(buf[1]!==0x00){ return fail(new Error(`SOCKS5 connect failed: ${buf[1]}`)); }
      const atyp=buf[3];
      let need=0;
      if(atyp===0x01){
        need=10;
      }else if(atyp===0x04){
        need=22;
      }else if(atyp===0x03){
        if(buf.length<5){ return; }
        need=5+buf[4]+2;
      }else{
        return fail(new Error(`Unsupported SOCKS5 atyp: ${atyp}`));
      }
      if(buf.length<need){ return; }
      const rest=buf.subarray(need);
      settled=true;
      sock.setTimeout(0);
      sock.removeAllListeners('data');
      sock.removeAllListeners('error');
      sock.removeAllListeners('close');
      sock.removeAllListeners('timeout');
      cb(null,sock,rest);
    }
  });
}

function pipePair(a,b){
  const cleanup=()=>{
    if(!a.destroyed){ a.destroy(); }
    if(!b.destroyed){ b.destroy(); }
  };
  a.on('error',cleanup);
  b.on('error',cleanup);
  a.pipe(b);
  b.pipe(a);
}

// Файл принадлежит конкретному запуску. При замене моста старый процесс
// завершается сам, поэтому даже повторное использование PID безопасно.
function publishBridge(port){
  const file=process.env.BRIDGE_STATE_FILE;
  if(!file){ return; }
  const stat=fs.readFileSync('/proc/self/stat','utf8');
  const start=stat.slice(stat.lastIndexOf(') ')+2).split(' ')[19];
  const hash=crypto.createHash('sha256').update(process.env.UPSTREAM_SOCKS_URL).digest('hex');
  const record=`${process.pid}\t${port}\t${hash}\t${start}\n`;
  const tmp=`${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp,record,{mode:0o600,flag:'wx'});
  fs.renameSync(tmp,file);
  fs.watchFile(file,{interval:1000,persistent:false},()=>{
    try{
      if(fs.readFileSync(file,'utf8')===record){ return; }
    }catch(err){
      if(err.code!=='ENOENT'){ throw err; }
    }
    process.exit(0);
  });
}

function serveBridge(upstream){
  const srv=http.createServer((req,res)=>{
    let target;
    try{
      target=new URL(req.url);
    }catch(_err){
      res.writeHead(400);
      res.end('Bad proxy request');
      return;
    }
    const port=(target.port)?parseInt(target.port,10):((target.protocol==='https:')?443:80);
    connectSocks5(upstream,target.hostname,port,(err,up)=>{
      if(err){
        res.writeHead(502);
        res.end('Bad Gateway');
        return;
      }
      const fwdReq=http.request({
        createConnection:()=>up,
        hostname:target.hostname,
        port,
        path:`${target.pathname}${target.search}`,
        method:req.method,
        headers:req.headers,
      },(fwdRes)=>{
        res.writeHead(fwdRes.statusCode||502,fwdRes.headers);
        fwdRes.pipe(res);
      });
      fwdReq.on('error',()=>{
        if(!res.headersSent){ res.writeHead(502); }
        res.end('Bad Gateway');
      });
      req.pipe(fwdReq);
    });
  });

  srv.on('connect',(req,clientSock,head)=>{
    const idx=req.url.lastIndexOf(':');
    const host=(idx>0)?req.url.slice(0,idx):req.url;
    const port=(idx>0)?parseInt(req.url.slice(idx+1),10):443;
    const cleanHost=((host.startsWith('['))&&(host.endsWith(']')))?host.slice(1,-1):host;
    connectSocks5(upstream,cleanHost,port,(err,up,rest)=>{
      if(err){
        if(!clientSock.destroyed){
          clientSock.end('HTTP/1.1 502 Bad Gateway\r\n\r\n');
        }
        return;
      }
      clientSock.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      if(head&&head.length){ up.write(head); }
      if(rest&&rest.length){ clientSock.write(rest); }
      pipePair(up,clientSock);
    });
  });

  srv.listen(0,'127.0.0.1',()=>{
    const addr=srv.address();
    if(typeof process.send==='function'){
      publishBridge(addr.port);
      process.send({pid:process.pid,port:addr.port});
    }
  });
}

function startDaemon(){
  const rawUrl=process.env.UPSTREAM_SOCKS_URL||'';
  if(!rawUrl){
    process.stderr.write('UPSTREAM_SOCKS_URL is required\n');
    process.exit(1);
  }
  parseSocksUrl(rawUrl);

  const child=spawn(process.execPath,[__filename,'--serve'],{
    detached:true,
    stdio:['ignore','ignore','ignore','ipc'],
    env:{...process.env,UPSTREAM_SOCKS_URL:rawUrl},
  });

  const timer=setTimeout(()=>{
    child.kill();
    process.stderr.write('Bridge startup timeout\n');
    process.exit(1);
  },5000);

  child.once('message',(msg)=>{
    clearTimeout(timer);
    child.disconnect();
    child.unref();
    process.stdout.write(`http://127.0.0.1:${msg.port}\n`);
    process.exit(0);
  });

  child.once('exit',(code)=>{
    clearTimeout(timer);
    process.stderr.write(`Bridge exited prematurely with code ${code}\n`);
    process.exit(1);
  });
}

if(process.argv.includes('--serve')){
  serveBridge(parseSocksUrl(process.env.UPSTREAM_SOCKS_URL||''));
}else if(process.argv.includes('--daemon')){
  startDaemon();
}else{
  process.stderr.write('Usage: socks-http-bridge.js --daemon | --serve\n');
  process.exit(1);
}
