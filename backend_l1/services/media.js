'use strict';
//процесс media (см. index.js): mediasoup - транспорты, продюсеры и консумеры видео/аудио комнат (звонки, видеочат,
//ip-камеры) и приём кадров камер ESP32 (ffmpeg -> RTP -> mediasoup). Один экземпляр процесса, внутри него
//configs.rtc.workers воркеров mediasoup, у каждого свой RTC-порт (WebRtcServer); комнаты распределяются по воркерам.
//Браузеры шлют сигналы в вебсокет процесса main, main передаёт их сюда по apiRelay (методы mediaApi ниже);
//уведомления браузерам уходят обратно через main (l1.frontSend/l1.frontAsk в webSocket.js) по номеру сокета sid.
//Логика звонков (приглашения, организатор, блокировки, чат) - в main, здесь только медиа комнат
const mediasoup=require('mediasoup'),
      configs=require('../configs/configs.js'),
      { spawn }=require('child_process'),
      { performance }=require('perf_hooks'),
      relay=require('./apiRelay.js');

const mainPeer=relay.connect('main');

// mediasoup параметры
const mediasoupOptions={
  worker: {
    rtcMinPort: 40000,
    rtcMaxPort: 49999,
    logLevel: 'debug', // Установите уровень логирования на 'debug'
    logTags: [
      'info',
      'ice',
      'dtls',
      'rtp',
      'srtp',
      'rtcp',
      'rtx',
      'bwe',
      'score',
      'simulcast',
      'svc',
      'sctp'
    ],
  },
  router: {
    //кодеки во всех местах: видео - VP9 (свободный, без лицензионных отчислений; камера, экран, камеры ESP32,
    //видеосообщения чата), запасной - VP8 для браузеров без VP9 (вся комната звонка тогда переходит на VP8,
    //см. updateRoomVideoCodec); звук - Opus. H264 не поддерживается
    mediaCodecs: [
      {
        kind: 'video',
        mimeType: 'video/VP9',
        clockRate: 90000,
        parameters: {
          'profile-id': 0//8 бит 4:2:0 - поддерживается всеми браузерами с VP9
        }
      },
      {
        kind: 'video',
        mimeType: 'video/VP8',
        clockRate: 90000
      },
      {
        kind: 'audio',
        mimeType: 'audio/opus',
        clockRate: 48000,
        channels: 2
      }
    ]
  }
};

//воркеры mediasoup (configs.rtc.workers): [{index,worker,router,webRtcServer,port}].
//У каждого свой router и свой порт configs.rtc.port+index; комната целиком на одном воркере (room.mw)
let workers=[];

//воркер index: процесс mediasoup-worker + router + WebRtcServer на своём порту (udp/tcp)
const createMediaWorker=async (index)=>{
  const worker=await mediasoup.createWorker({...mediasoupOptions.worker,appData:{index}}),
        port=(configs.rtc.port>0)?(configs.rtc.port+index):null;
  try {
    worker.on('died',()=>{
      //состояние его комнат потеряно - перезапускается весь процесс media (main завершит звонки, см. webSocket.js)
      console.error(`mediasoup worker ${index} died, exiting in 2 seconds... [pid:${worker.pid}]`);
      setTimeout(()=>process.exit(1),2000);
    });
    const router=await worker.createRouter({ mediaCodecs: mediasoupOptions.router.mediaCodecs });
    let webRtcServer=null;
    if (port) {
      //все медиапотоки воркера через один порт - его достаточно пробросить из docker-контейнера
      const listenInfo={
        ip:configs.rtc.listenIp,
        port
      };
      if (configs.rtc.announcedIp) {
        listenInfo.announcedAddress=configs.rtc.announcedIp;
      }
      webRtcServer=await worker.createWebRtcServer({
        listenInfos:[
          {...listenInfo,protocol:'udp'},
          {...listenInfo,protocol:'tcp'}
        ]
      });
    }
    console.log(`mediasoup worker ${index} [pid:${worker.pid}]: ${(port)?`${configs.rtc.listenIp}:${port} (udp/tcp)`:'порты из диапазона rtcMinPort-rtcMaxPort'}`);
    return {index,worker,router,webRtcServer,port};
  } catch (err) {
    //воркер уже занял ресурсы (например, UDP-порт, если TCP оказался занят) - освобождаем их перед перезапуском media
    try {
      if (!worker.closed) {
        worker.close();
      }
    } catch (closeErr) {
      console.log(`media: worker ${index} close после ошибки инициализации`,closeErr);
    }
    throw err;
  }
}

// Инициализация воркеров mediasoup (вызовы main до её окончания ждут ready).
// Порты WebRtcServer заняты до создания любых транспортов: случайные порты транспортов (камеры ESP32,
// старый режим RTC_PORT=0) из диапазона rtcMinPort-rtcMaxPort их уже не займут
const ready=(async ()=>{
  try {
    if (!configs.rtc.announcedIp) {
      console.warn('mediasoup: не задан ANNOUNCED_IP - видео/аудио будет работать только при открытии с самого сервера (клиенты получат адрес 0.0.0.0)');
    }
    //последовательно: при ошибке в workers уже есть все успешно созданные процессы и close() сможет их завершить
    for (let index=0; index<configs.rtc.workers; index++) {
      workers.push(await createMediaWorker(index));
    }
    console.log(`mediasoup: воркеров ${workers.length}, announced: ${configs.rtc.announcedIp}`);
  } catch (error) {
    console.error('Error init mediasoup:',error);
    close();
    process.exit(1);
  }
})();

//медиакомнаты: rid -> {rid,kind:'call'|'vc'|'cams',mw (воркер из workers),members:{uid:member},videoCodec}.
//rid звонка - room.mediaKey из main (своё значение у каждого звонка: ключ комнаты пользователя переиспользуется)
//member: {uid,sid,user,timeConnect,sendTransport,recvTransport,producer:{audio,video},consumers:{id:consumer},dropped}
//  + у камеры ESP32: {camSid,name,ffmpeg} (sid нет - браузерных уведомлений камера не получает)
const rooms={},
      //сокеты main, закрытые недавно (sid -> время): участник с таким сокетом - остаток прежнего соединения
      closedSids=new Map(),
      //комнаты звонков, закрытые main (rid -> время): запоздалый вход не создаёт такую комнату заново
      closedRooms=new Map(),
      //камеры ESP32: camId -> {room,member}
      cams=new Map();

const closedKeep=600000,//сколько помнить закрытые сокеты и комнаты, мс
      memberClearTimeout=20000,//после закрытия сокета (не звонок) участник ждёт переподключения, мс
      produceDelReplyTimeout=5000,//ожидание ответа участника на webRtcProduceDel (вкладка могла закрыться), мс
      joinWaitStep=1000,//шаг ожидания очистки прежнего соединения при входе, мс
      joinWaitMaxTries=25;//максимум шагов ожидания освобождения слота участника (больше memberClearTimeout)

setInterval(()=>{
  const old=Date.now()-closedKeep;
  for (const map of [closedSids,closedRooms]) {
    for (const [key,time] of map) {
      if (time<old) {
        map.delete(key);
      }
    }
  }
},60000).unref();

const sleep=(ms)=>new Promise((resolve)=>setTimeout(resolve,ms));

//видеокодек комнаты: основной VP9; если участник не умеет VP9 - вся комната переходит на запасной VP8
//(mediasoup не перекодирует: иначе этот участник не принял бы видео остальных)
const videoCodecMain='video/VP9',
      videoCodecFallback='video/VP8';

const supportsCodec=(rtpCapabilities,mimeType)=>(rtpCapabilities?.codecs || [])
  .some(c=>((c?.mimeType || '').toLowerCase()===mimeType.toLowerCase()));

//воркер для новой комнаты - наименее загруженный. Нагрузка: комнаты, участники и их консумеры
//(каждый консумер - пересылаемый воркером поток; в звонке на N участников их до 2*N*(N-1))
const pickWorker=()=>{
  const load=new Array(workers.length).fill(0);
  for (const rid in rooms) {
    const room=rooms[rid];
    let n=1;
    for (const uid in room.members) {
      n+=1+Object.keys(room.members[uid].consumers || {}).length;
    }
    load[room.mw.index]+=n;
  }
  let best=workers[0];
  for (const mw of workers) {
    if (load[mw.index]<load[best.index]) {
      best=mw;
    }
  }
  return best;
}

//вызывается после ready (workers уже созданы)
const getRoom=(rid,kind)=>{
  let room=rooms[rid];
  if (!room) {
    room={rid,kind,mw:pickWorker(),members:{},videoCodec:null,begDate:new Date()};
    rooms[rid]=room;
  }
  return room;
}

//sid участников комнаты, кроме uid (закрытым сокетам и камерам не отправляем)
const otherSids=(room,uid)=>{
  const res=[];
  for (const key in room.members) {
    const sid=room.members[key].sid;
    if ((+key!==+uid) && (sid!==undefined) && (!closedSids.has(sid))) {
      res.push(sid);
    }
  }
  return res;
}

//уведомление браузерам (через main), без ожидания ответа
const frontSend=(sids,name,params)=>{
  if (sids.length>0) {
    mainPeer.notify('l1.frontSend',[sids,name,params]);
  }
}

//учесть возможности участника uid (rtpCapabilities из consume) и вернуть видеокодек комнаты;
//при переходе на VP8 остальным участникам - webRtcVideoCodec (они пересоздают видеопродюсер на том же треке).
//Камеры ESP32 (ffmpeg, всегда VP9) не перенастраиваются - их комната не переключается.
//Обратно на VP9 комната не возвращается до своего завершения (новый звонок - новая комната)
const updateRoomVideoCodec=(room,uid,rtpCapabilities)=>{
  if (!room.videoCodec) {
    room.videoCodec=videoCodecMain;
  }
  if ((room.kind!=='cams') && (room.videoCodec===videoCodecMain)
      && (!supportsCodec(rtpCapabilities,videoCodecMain)) && (supportsCodec(rtpCapabilities,videoCodecFallback))) {
    room.videoCodec=videoCodecFallback;
    console.log(`Комната ${room.rid}: участник ${uid} не поддерживает VP9 - видео комнаты переводится на VP8`);
    frontSend(otherSids(room,uid),'webRtcVideoCodec',{mimeType:room.videoCodec});
  }
  return room.videoCodec;
}

//сообщить остальным участникам о закрытии потока; wait - дождаться ответов (ограниченно: вкладка могла закрыться)
const produceDel=async (room,uid,producer,wait)=>{
  const sids=otherSids(room,uid),
        params={producerId:producer.id,kind:producer.kind,userId:+uid};
  if (sids.length===0) {
    return;
  }
  if (wait) {
    await mainPeer.call('l1.frontAsk',[sids,'webRtcProduceDel',params,produceDelReplyTimeout]);
  }
  else {
    frontSend(sids,'webRtcProduceDel',params);
  }
}

//сообщить остальным участникам о закрытии нескольких потоков участника uid (вышел из комнаты).
//Каждому получателю - по одному: следующее уведомление после ответа на предыдущее. Клиент после первого
//пересобирает поток участника из оставшихся (с ожиданием ответов сервера), и второе, пришедшее раньше конца
//пересборки, возвращало плитку ушедшего участника. Получатели - параллельно; ожидание ответов одного получателя -
//не дольше produceDelReplyTimeout в сумме (вкладка могла закрыться или зависнуть), остальное - без ожидания
const produceDelAll=async (room,uid,producers)=>{
  const sids=otherSids(room,uid),
        list=producers.map((p)=>({producerId:p.id,kind:p.kind,userId:+uid}));
  if ((sids.length===0) || (list.length===0)) {
    return;
  }
  await Promise.all(sids.map(async (sid)=>{
    const deadline=Date.now()+produceDelReplyTimeout;
    for (const params of list) {
      const left=deadline-Date.now();
      if (left>0) {
        await mainPeer.call('l1.frontAsk',[[sid],'webRtcProduceDel',params,left]);
      }
      else {
        frontSend([sid],'webRtcProduceDel',params);
      }
    }
  }));
}

const closeTransports=(member)=>{
  for (const transport of [member.sendTransport,member.recvTransport]) {
    try {
      if ((transport) && (!transport.closed)) {
        transport.close();
      }
    } catch (err) {
      console.log('media: закрытие транспорта',err);
    }
  }
}

//убрать участника из комнаты: потоки закрываются, остальным участникам - удаление потоков
//mode: 'wait' - ждать ответов участников, 'nowait' - не ждать (уведомления уходят в фоне в том же порядке),
//'silent' - без уведомлений (комната закрыта / main перезапущен)
const dropMember=async (room,uid,member,mode)=>{
  if (member.dropped) {
    return false;
  }
  //сразу: повторная очистка (dtlsstatechange, таймер закрытия сокета) не выполняется, новые consume его не видят
  member.dropped=true;
  if (room.members[uid]===member) {
    delete room.members[uid];
  }
  if (cams.get(+uid)?.member===member) {
    cams.delete(+uid);
  }
  if (member.ffmpeg) {
    try {
      member.ffmpeg.stdin.end();
      member.ffmpeg.kill();
    } catch (err) {
      console.log('media: остановка ffmpeg',err);
    }
  }
  const producers=Object.values(member.producer || {}).filter((p)=>((p) && (!p.closed)));
  if (mode!=='silent') {
    const sent=produceDelAll(room,uid,producers);
    if (mode==='wait') {
      await sent;
    }
    else {
      sent.catch((err)=>console.log('media: produceDelAll',err));
    }
  }
  for (const p of producers) {
    try {
      if (!p.closed) {
        p.close();
      }
    } catch (err) {}
  }
  //консумеры закрываются вместе с транспортом
  closeTransports(member);
  return true;
}

//участник uid в комнате остался от уже закрытого соединения (сокет main закрыт) - удалить сразу
//(новый вход того же пользователя иначе ждал бы её очистки); возвращает true, если запись удалена
const dropStaleMember=(room,uid)=>{
  const member=room.members[uid];
  if ((!member) || (member.sid===undefined) || (!closedSids.has(member.sid))) {
    return false;
  }
  dropMember(room,uid,member,'nowait').catch((err)=>console.log('media: dropStaleMember',err));
  console.log(`Удалена запись закрытого соединения пользователя ${uid} в комнате ${room.rid}`);
  return true;
}

//транспорт участника закрыт/оборван со стороны браузера - участник выходит из комнаты
const watchTransport=(room,uid,member,transport)=>{
  transport.on('dtlsstatechange',(dtlsState)=>{
    if (((dtlsState==='closed') || (dtlsState==='failed')) && (room.members[uid]===member)
        && ((member.recvTransport===transport) || (member.sendTransport===transport))) {
      dropMember(room,uid,member,'wait').catch((err)=>console.log('media: dtlsstatechange',err));
    }
  });
}

//транспорт на воркере комнаты mw (через его WebRtcServer)
const createWebRtcTransport=async (mw)=>{
  const options={
    enableUdp: true,
    enableTcp: true,
    preferUdp: true,
  };
  if (mw.webRtcServer) {
    options.webRtcServer=mw.webRtcServer;
  }
  else {
    //старый режим: отдельный порт из диапазона rtcMinPort-rtcMaxPort на каждый транспорт
    options.listenInfos=['udp','tcp'].map((protocol)=>{
      const listenInfo={protocol, ip:configs.rtc.listenIp};
      if (configs.rtc.announcedIp) {
        listenInfo.announcedAddress=configs.rtc.announcedIp;
      }
      return listenInfo;
    });
  }
  return await mw.router.createWebRtcTransport(options);
}

//новый транспорт участника (прежний того же направления закрывается)
const setTransport=async (room,uid,member,field)=>{
  const transport=await createWebRtcTransport(room.mw);
  if ((member.dropped) || (room.members[uid]!==member)) {
    //участник вышел, пока создавался транспорт
    transport.close();
    return null;
  }
  const old=member[field];
  member[field]=transport;
  if ((old) && (!old.closed)) {
    old.close();
  }
  watchTransport(room,uid,member,transport);
  return {
    id: transport.id,
    iceParameters: transport.iceParameters,
    iceCandidates: transport.iceCandidates,
    dtlsParameters: transport.dtlsParameters
  };
}

const setOneConsume=async (member,producerId,rtpCapabilities)=>{
  const consumer=await member.recvTransport.consume({
    producerId,
    rtpCapabilities,
    paused: false
  });
  //в mediasoup v3 'close' генерирует только observer (consumer.on('close') не срабатывал - закрытые
  //потребители копились, и resume по ним падал с NotFoundError)
  consumer.observer.on('close',()=>{
    if (member.consumers[consumer.id]===consumer) {
      delete member.consumers[consumer.id];
    }
  });
  member.consumers[consumer.id]=consumer;
  return {
    id: consumer.id,
    producerId,
    kind: consumer.kind,
    rtpParameters: consumer.rtpParameters,
    type: consumer.type,
    //продюсер на паузе (например, участник выключил микрофон) - для значка у входящего в звонок
    producerPaused: consumer.producerPaused
  };
}

//ответ на запрос участника, которого нет в комнате (или запрос пришёл не из его сокета)
const noMemberRes=(type)=>{
  switch (type) {
    case 'connectWebRtcTransport':
      return { type: 'webRtcTransportConnectedErr', msg:'No valid room or member' };
    case 'producerClosed':
      return { type: 'producerClosed' };
    case 'producerState':
      return { type: 'producerState', ok: false };
    case 'resume':
      return {err:'no valid params'};
    default:
      return { type: 'error', data: 'No valid room or member' };
  }
}

//медиазапросы браузера (тип data.type), ctx {rid,uid,sid} - комната, пользователь и сокет в main
const webRtc=async (ctx,data)=>{
  await ready;
  const uid=+ctx?.uid,
        room=rooms[ctx?.rid],
        member=room?.members?.[uid];
  if ((typeof data!=='object') || (data===null)) {
    return { type: 'error', data: 'No valid params' };
  }
  if ((!member) || (member.sid!==ctx.sid)) {
    return noMemberRes(data.type);
  }
  try {
    switch (data.type) {
      case 'createWebRtcTransport': {
        const res=await setTransport(room,uid,member,'recvTransport');
        return (res)?{ type: 'webRtcTransportCreated', data: res }:noMemberRes(data.type);
      }
      case 'connectWebRtcTransport':
        if (!member.recvTransport) {
          return noMemberRes(data.type);
        }
        await member.recvTransport.connect({ dtlsParameters: data.dtlsParameters });
        return { type: 'webRtcTransportConnected' };
      case 'createSendTransport': {
        const res=await setTransport(room,uid,member,'sendTransport');
        return (res)?{ type: 'sendTransportCreated', data: res }:noMemberRes(data.type);
      }
      case 'connectSendTransport':
        await member.sendTransport.connect({ dtlsParameters: data.dtlsParameters });
        return { type: 'sendTransportConnected' };
      case 'produce': {
        const { kind, rtpParameters }=data;
        const producer=await member.sendTransport.produce({ kind, rtpParameters });
        if ((member.dropped) || (room.members[uid]!==member)) {
          producer.close();
          return noMemberRes(data.type);
        }
        console.log(`webRtc produce: пользователь ${uid}, комната ${room.rid}, ${kind}, кодек ${rtpParameters?.codecs?.[0]?.mimeType}`);
        //один продюсер на вид потока (клиент закрывает прежний сам - producerClosed; здесь страховка от утечки)
        const old=member.producer[kind];
        member.producer[kind]=producer;
        if ((old) && (!old.closed)) {
          old.close();
          produceDel(room,uid,old,false);
        }
        // Оповещение других клиентов о новом участнике конференции
        frontSend(otherSids(room,uid),'webRtcNewProduce',{ producerId: producer.id, kind, user:member.user });
        return { type: 'produced', id: producer.id };
      }
      case 'producerClosed': {
        //продюсер закрыт на клиенте (например, остановлена демонстрация экрана в аудиозвонке)
        const kind=data.kind,
              producer=member.producer[kind];
        if (producer) {
          if (!producer.closed) {
            producer.close();
          }
          await produceDel(room,uid,producer,true);
          //пока ждали ответов, клиент мог создать новый продюсер этого вида
          if (member.producer[kind]===producer) {
            delete member.producer[kind];
          }
        }
        return { type: 'producerClosed' };
      }
      case 'producerState': {
        //участник выключил/включил микрофон: продюсер ставится на паузу (звук не пересылается)
        //и остальным участникам комнаты уходит уведомление - у них появляется/пропадает значок выключенного микрофона
        const kind=data.kind,
              producer=member.producer[kind];
        if ((!producer) || (producer.closed)) {
          return { type: 'producerState', ok: false };
        }
        if (data.paused===true) {
          await producer.pause();
        }
        else {
          await producer.resume();
        }
        frontSend(otherSids(room,uid),'webRtcProducerState',{ producerId: producer.id, kind, userId: uid, paused: producer.paused });
        return { type: 'producerState', ok: true, paused: producer.paused };
      }
      case 'consume': {
        const rtpCapabilities=data.rtpCapabilities,
              camIds=(Array.isArray(data.camIds))?data.camIds:null,
              //видеокодек комнаты с учётом возможностей браузера участника (им он отправляет своё видео)
              videoCodec=updateRoomVideoCodec(room,uid,rtpCapabilities),
              producers={};
        for (const key in room.members) {
          if (+key===uid) {
            continue;
          }
          const other=room.members[key],
                producerR={};
          for (const kind in (other.producer || {})) {
            const producerOne=other.producer[kind];
            //закрытый продюсер (участник выключил поток или вышел) - принимать нечего;
            //router.canConsume для него тоже false, и раньше это ошибочно логировалось как "несовместимый кодек"
            if ((!producerOne) || (producerOne.closed)) {
              continue;
            }
            if (camIds) {
              if ((camIds.indexOf(kind)>-1) && (room.mw.router.canConsume({ producerId:producerOne.id, rtpCapabilities }))) {
                producerR[kind]=producerOne.id;
              }
            }
            else if (room.mw.router.canConsume({ producerId:producerOne.id, rtpCapabilities })) {
              producerR[kind]=producerOne.id;
            }
            else {
              console.warn(`webRtc consume: пользователь ${uid} не может принять ${kind} от ${other.user?.id} - браузер не поддерживает кодек ${producerOne.rtpParameters?.codecs?.[0]?.mimeType}`);
            }
          }
          producers[key]={
            producers:producerR,
            user:other.user
          };
        }
        if (Object.keys(producers).length===0) {
          return { type: 'error', data: 'No producer available', videoCodec };
        }
        const consumersRes={};
        for (const userId in producers) {
          const consumerForRes={};
          for (const kind in producers[userId].producers) {
            consumerForRes[kind]=await setOneConsume(member,producers[userId].producers[kind],rtpCapabilities);
          }
          consumersRes[userId]={
            kinds:consumerForRes,
            user:producers[userId].user
          };
        }
        return {
          type: 'consumerCreated',
          consumersRes,
          videoCodec
        };
      }
      case 'consumeNew': {
        const rtpCapabilities=data.rtpCapabilities;
        if ((typeof data.producerId!=='string') || (data.producerId.length===0)) {
          return { type: 'error', data: 'No producer available' };
        }
        //проверяем, что запрашиваемый producerId принадлежит другому активному участнику ИМЕННО ЭТОЙ комнаты
        //(несколько комнат на одном воркере делят общий router)
        let inRoom=false;
        for (const memberKey in room.members) {
          const m=room.members[memberKey];
          if ((!m) || (m===member)) {
            continue;
          }
          if ((m.producer?.audio?.id===data.producerId) || (m.producer?.video?.id===data.producerId)) {
            inRoom=true;
            break;
          }
        }
        if ((!inRoom) || (!room.mw.router.canConsume({ producerId:data.producerId, rtpCapabilities }))) {
          console.warn(`webRtc consumeNew: пользователь ${uid} не может принять поток ${data.producerId} - нет в комнате, несовместимый кодек или поток уже закрыт`);
          return { type: 'error', data: 'No producer available' };
        }
        return {
          type: 'consumerNewCreated',
          consumerRes:await setOneConsume(member,data.producerId,rtpCapabilities)
        };
      }
      case 'resume': {
        const consumer=member.consumers[data.consumerId];
        if (!consumer) {
          return {err:'no valid params'};
        }
        //поток мог закрыться между consume и resume (участник выключил камеру/вышел) - это не ошибка
        if (consumer.closed) {
          return {err:'consumer closed'};
        }
        try {
          await consumer.resume();
        } catch (err) {
          console.log(`webRtc resume: поток ${data.consumerId} уже закрыт (${err?.name})`);
          return {err:'consumer closed'};
        }
        return {resume:'ok'};
      }
      default:
        console.error('media: неизвестный тип запроса',data.type);
        return { type: 'error', data: 'No valid type message' };
    }
  } catch (err) {
    console.log(`media webRtc ${data.type}`,err);
    return { type: 'error', data: 'Media error' };
  }
}

//вход в медиакомнату (getRouterRtpCapabilities): p {rid,kind,roomId (отдаётся клиенту),uid,sid,user}
const join=async (p)=>{
  await ready;
  const uid=+p.uid,
        sid=p.sid;
  if (closedSids.has(sid)) {
    return { type: 'error', data: 'Socket closed' };
  }
  if ((p.kind==='call') && (closedRooms.has(p.rid))) {
    return { type: 'error', data: 'No valid call' };
  }
  const room=getRoom(p.rid,p.kind);
  //запись от прежнего, уже закрытого соединения пользователя - удаляем сразу
  dropStaleMember(room,uid);
  //прежнее соединение ещё открыто - ждём его очистки (переподключение), но не дольше joinWaitMaxTries шагов
  let waitTries=0;
  while (room.members[uid]) {
    if (++waitTries>joinWaitMaxTries) {
      return { type: 'error', data: 'Already in room' };
    }
    await sleep(joinWaitStep);
    if (rooms[p.rid]!==room) {
      //комната звонка уже закрыта
      return { type: 'error', data: 'No valid room' };
    }
    if (closedSids.has(sid)) {
      //сокет закрылся во время ожидания
      return { type: 'error', data: 'Socket closed' };
    }
    dropStaleMember(room,uid);
  }
  room.members[uid]={
    uid,
    sid,
    user:p.user,
    timeConnect:performance.now(),
    producer:{},
    consumers:{}
  };
  return {
    type: 'routerRtpCapabilities',
    data: {
      rtpCapabilities:room.mw.router.rtpCapabilities,
      roomId:p.roomId
    }
  };
}

//немедленный выход из комнаты (только из того же сокета, что входил)
const leave=async (rid,uid,sid)=>{
  const room=rooms[rid],
        member=room?.members?.[+uid];
  if ((!member) || (member.sid!==sid)) {
    return false;
  }
  return await dropMember(room,+uid,member,'wait');
}

//сокет main закрыт: его участники ждут переподключения memberClearTimeout, затем выходят
//(из звонка main выводит сразу - leave)
const socketClosed=(sid)=>{
  closedSids.set(sid,Date.now());
  for (const rid in rooms) {
    const room=rooms[rid];
    for (const uid in room.members) {
      const member=room.members[uid];
      if (member.sid===sid) {
        setTimeout(()=>{
          if (room.members[uid]===member) {
            dropMember(room,uid,member,'wait').catch((err)=>console.log('media: socketClosed',err));
          }
        },memberClearTimeout);
      }
    }
  }
  return true;
}

//принудительно убрать участника (исключение организатором): его потоки закрываются, остальным - удаление потоков
const removeMember=(rid,uid)=>{
  const room=rooms[rid],
        member=room?.members?.[+uid];
  if (!member) {
    return false;
  }
  dropMember(room,+uid,member,'nowait').catch((err)=>console.log('media: removeMember',err));
  return true;
}

//поставить на паузу поток участника (организатор выключил микрофон/видео) и сообщить остальным
const pauseProducer=async (rid,uid,kind)=>{
  const room=rooms[rid],
        producer=room?.members?.[+uid]?.producer?.[kind];
  if ((!producer) || (producer.closed)) {
    return false;
  }
  if (!producer.paused) {
    await producer.pause();
  }
  frontSend(otherSids(room,uid),'webRtcProducerState',{producerId:producer.id,kind,userId:+uid,paused:true});
  return true;
}

//звонок завершён (main удалил комнату): медиа участников закрывается без уведомлений
const roomClose=(rid)=>{
  closedRooms.set(rid,Date.now());
  const room=rooms[rid];
  if (!room) {
    return false;
  }
  delete rooms[rid];
  for (const uid in room.members) {
    dropMember(room,uid,room.members[uid],'silent').catch((err)=>console.log('media: roomClose',err));
  }
  return true;
}

//---------- камеры ESP32: кадры MJPEG из вебсокета main -> ffmpeg (VP9) -> RTP -> PlainTransport ----------
//camSid - сокет камеры в main: кадры и остановка от прежнего соединения камеры не трогают новое
const camStart=async (rid,camId,camSid,name)=>{
  await ready;
  camId=+camId;
  const old=cams.get(camId);
  if (old) {
    await dropMember(old.room,camId,old.member,'nowait');
  }
  const room=getRoom(rid,'cams'),
        transport=await room.mw.router.createPlainTransport({
          listenIp: { ip: '127.0.0.1', announcedIp: null },
          rtcpMux: true,
          comedia: true
        });
  console.log(`Esp32 - Plain RTP Transport created: ${transport.id}`);
  const frameRate=30;
  let producer;
  try {
    producer=await transport.produce({
      kind: 'video', // Указывает тип медиа-потока. В данном случае это видео.
      rtpParameters: {
        codecs: [
          {
            mimeType: 'video/VP9',  // единый видеокодек (см. mediasoupOptions.router.mediaCodecs)
            payloadType: 96,        // Номер полезной нагрузки (Payload Type). Для динамических кодеков обычно используются значения от 96 до 127.
            clockRate: 90000,       // Частота тактирования (Clock Rate) в Герцах. Для видео обычно используется 90000 Hz.
            channels: undefined,    // Количество каналов. Для видео этот параметр не применяется и может быть undefined.
            parameters: {
              'profile-id': 0                     // VP9 profile 0 (8 бит 4:2:0) - как у роутера
            },
            rtcpFeedback: [
              { type: 'nack' },                    // Negative Acknowledgment (NACK). Позволяет получателю запрашивать повторную отправку потерянных пакетов.
              { type: 'nack', parameter: 'pli' },  // Picture Loss Indication (PLI). Сигнализирует о необходимости полного ключевого кадра для восстановления видео.
              { type: 'ccm', parameter: 'fir' }    // Full Intra Request (FIR). Запрашивает полный ключевой кадр для восстановления потока после потери значимых данных.
            ]
          }
        ],
        encodings: [
          {
            ssrc: camId, // Synchronization Source identifier (SSRC). Уникальный идентификатор источника синхронизации в RTP-сессии.
                        // Важно, чтобы каждый поток имел уникальный SSRC для корректной обработки и синхронизации.
            maxFramerate: frameRate
          }
        ]
      }
    });
  } catch (err) {
    transport.close();
    throw err;
  }
  console.log(`Esp32 - Producer для ESP32 created: ${producer.id}, port: ${transport.tuple.localPort}`);
  const ffmpegProcess=spawn('ffmpeg', [
    '-f', 'image2pipe',           // Устанавливает формат входного файла как конвейер изображений
    '-vcodec', 'mjpeg',           // Указывает, что входные данные закодированы в формате MJPEG
    '-i', '-',                     // Чтение входных данных из стандартного ввода (stdin)
    '-c:v', 'libvpx-vp9',         // Кодирование в VP9 (единый видеокодек, ffmpeg должен быть собран с libvpx)
    '-pix_fmt', 'yuv420p',        // 8 бит 4:2:0 = VP9 profile 0
    '-deadline', 'realtime',      // Режим реального времени (минимальная задержка)
    '-cpu-used', '8',             // Самый быстрый пресет realtime
    '-row-mt', '1',               // Многопоточное кодирование строк
    '-lag-in-frames', '0',        // Без буферизации кадров
    '-error-resilient', '1',      // Устойчивость к потерям пакетов
    '-b:v', '1M',                 // Целевой битрейт
    '-g', String(frameRate*2),    // Ключевой кадр раз в 2 с: ffmpeg не отвечает на запросы ключевого кадра (PLI/FIR),
                                  // новый зритель увидит изображение не позже чем через 2 с
    '-r', String(frameRate),                    // Установка частоты кадров на 30 fps
    '-an',                         // Отключение аудио (No Audio)
    '-strict', 'experimental',     // RTP-пакетизация VP9 в ffmpeg помечена как экспериментальная
    '-f', 'rtp',                   // Установка формата выходного файла как RTP
    '-payload_type', '96',         // Установка типа полезной нагрузки RTP (должен совпадать с payloadType в rtpParameters)
    '-ssrc', String(camId),              // Установка уникального SSRC для RTP-потока
    `rtp://127.0.0.1:${transport.tuple.localPort}?pkt_size=1200` // Целевой адрес и порт для RTP-потока с указанием размера пакета
  ]);
  const member={
    uid:camId,
    camSid,
    user:{id:camId,name},
    name,
    timeConnect:performance.now(),
    ffmpeg:ffmpegProcess,
    sendTransport:transport,
    producer:{[producer.kind]:producer},
    consumers:{}
  };
  ffmpegProcess.stderr.on('data',(data)=>{
    console.error(`ffmpeg stderr: ${data}`);
  });
  //запись в stdin завершившегося ffmpeg (EPIPE) без обработчика уронила бы процесс
  ffmpegProcess.stdin.on('error',(err)=>{
    console.log(`ffmpeg stdin камеры ${camId}: ${err.code || err.message}`);
  });
  ffmpegProcess.on('error',(err)=>{
    console.error(`ffmpeg камеры ${camId} не запущен`,err);
  });
  ffmpegProcess.on('close',(code)=>{
    console.log(`ffmpeg завершился с кодом ${code}`);
    dropMember(room,camId,member,'nowait').catch((err)=>console.log('media: ffmpeg close',err));
  });
  room.members[camId]=member;
  cams.set(camId,{room,member});
  return true;
}

//кадр MJPEG камеры (уведомление без ответа)
const camFrame=(camId,camSid,data)=>{
  const member=cams.get(+camId)?.member,
        stdin=member?.ffmpeg?.stdin;
  if ((member) && (member.camSid===camSid) && (stdin) && (stdin.writable)) {
    stdin.write(data);
  }
}

//камера отключилась
const camStop=(camId,camSid)=>{
  const cam=cams.get(+camId);
  if ((!cam) || (cam.member.camSid!==camSid)) {
    return false;
  }
  dropMember(cam.room,+camId,cam.member,'nowait').catch((err)=>console.log('media: camStop',err));
  return true;
}

//подключённые камеры комнаты: [{value:id,label:место}]
const camList=(rid)=>{
  const res=[],
        room=rooms[rid];
  for (const key in (room?.members || {})) {
    const cam=room.members[key];
    if (cam.ffmpeg) {
      res.push({value:+key,label:cam.name});
    }
  }
  return {res};
}

//main перезапущен: его сокетов больше нет, всё медиа - без уведомлений (sid нового main уже другие соединения)
const resetAll=()=>{
  for (const rid in rooms) {
    const room=rooms[rid];
    delete rooms[rid];
    for (const uid in room.members) {
      dropMember(room,uid,room.members[uid],'silent').catch((err)=>console.log('media: reset',err));
    }
  }
  closedSids.clear();
  closedRooms.clear();
  cams.clear();
}

const mediaApi={
  join,
  webRtc,
  leave,
  socketClosed,
  removeMember,
  pauseProducer,
  roomClose,
  camStart,
  camFrame,
  camStop,
  camList
};

relay.serve('media',mediaApi,{
  onPeerClose:(peer)=>{
    if (peer.role==='main') {
      console.error('media: соединение с main закрыто - медиа всех комнат закрывается');
      resetAll();
    }
  }
});

//остановка процесса: ffmpeg камер и процессы mediasoup-worker завершаются
const close=()=>{
  resetAll();
  for (const mw of workers) {
    try {
      if (!mw.worker.closed) {
        mw.worker.close();
      }
    } catch (err) {
      console.log(`media: worker ${mw.index} close`,err);
    }
  }
}

module.exports={
  close
};
