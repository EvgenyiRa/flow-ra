'use strict';
//процесс media (см. index.js): mediasoup - транспорты, продюсеры и консумеры видео/аудио комнат (звонки, видеочат).
//Один экземпляр процесса, внутри него configs.rtc.workers воркеров mediasoup, у каждого свой RTC-порт (WebRtcServer);
//комнаты распределяются по воркерам. Браузеры шлют сигналы в вебсокет процесса main, main передаёт их сюда по apiRelay
//(методы mediaApi ниже); уведомления браузерам уходят обратно через main (l1.frontSend/l1.frontAsk в webSocket.js) по номеру сокета sid.
//Логика звонков (приглашения, организатор, блокировки, чат) - в main, здесь только медиа комнат
const mediasoup=require('mediasoup'),
      configs=require('../configs/configs.js'),
      { performance }=require('perf_hooks'),
      relay=require('./apiRelay.js');

const mainPeer=relay.connect('main');

//Порядок кодеков роутера задаёт приоритет и для выбора кодека комнаты.
//RTC_H264_OFF=1 исключает H.264 на сервере, в том числе для ранее загруженных клиентов.
const h264Off=(configs.rtc?.h264Off===true),
      videoMediaCodecs=[
        ...((h264Off)?[]:[{
          kind: 'video',
          mimeType: 'video/H264',
          clockRate: 90000,
          parameters: {
            'packetization-mode': 1,
            'profile-level-id': '42e01f',//Constrained Baseline Profile (обязательный профиль H.264 для WebRTC, RFC 7742)
            'level-asymmetry-allowed': 1
          }
        }]),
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
        }
      ],
      videoCodecPriority=videoMediaCodecs.map((codec)=>codec.mimeType);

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
    mediaCodecs: [
      ...videoMediaCodecs,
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
// Порты WebRtcServer заняты до создания любых транспортов: случайные порты транспортов (старый режим RTC_PORT=0)
// из диапазона rtcMinPort-rtcMaxPort их уже не займут
const ready=(async ()=>{
  try {
    if (!configs.rtc.announcedIp) {
      console.warn('mediasoup: не задан ANNOUNCED_IP - видео/аудио будет работать только при открытии с самого сервера (клиенты получат адрес 0.0.0.0)');
    }
    //последовательно: при ошибке в workers уже есть все успешно созданные процессы и close() сможет их завершить
    for (let index=0; index<configs.rtc.workers; index++) {
      workers.push(await createMediaWorker(index));
    }
    console.log(`mediasoup: воркеров ${workers.length}, announced: ${configs.rtc.announcedIp}, видеокодеки: ${videoCodecPriority.join(' -> ')}`);
  } catch (error) {
    console.error('Error init mediasoup:',error);
    close();
    process.exit(1);
  }
})();

//медиакомнаты: rid -> {rid,kind:'call'|'vc',mw (воркер из workers),members:{uid:member},videoCodec}.
//rid звонка - room.mediaKey из main (своё значение у каждого звонка: ключ комнаты пользователя переиспользуется)
//member: {uid,sid,user,timeConnect,sendTransport,recvTransport,producer:{audio,video},consumers:{id:consumer},videoCodecs,dropped}
const rooms={},
      //сокеты main, закрытые недавно (sid -> время): участник с таким сокетом - остаток прежнего соединения
      closedSids=new Map(),
      //комнаты звонков, закрытые main (rid -> время): запоздалый вход не создаёт такую комнату заново
      closedRooms=new Map();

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

//mediasoup-client уже сопоставил профили и packetization-mode с роутером при device.load().
const supportsCodec=(caps,mimeType)=>Array.isArray(caps?.codecs) &&
  caps.codecs.some((c)=>((typeof c?.mimeType==='string') && (c.mimeType.toLowerCase()===mimeType.toLowerCase())));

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

//sid участников комнаты, кроме uid (закрытым сокетам не отправляем)
const otherSids=(room,uid,onlyReady=false)=>{
  const res=[];
  for (const key in room.members) {
    //До первого consume участник получит текущее состояние в его ответе.
    if ((onlyReady) && (!room.members[key].videoCodecs)) {
      continue;
    }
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

//Сохраняем текущий кодек, пока он подходит. Если нужен другой, выбираем
//его по возможностям всей комнаты. У старых клиентов есть только возможности приёма.
const updateRoomVideoCodec=(room,uid,rtpCapabilities,sendRtpCapabilities)=>{
  const member=room.members[uid];
  member.videoCodecs=new Set(videoCodecPriority.filter((mime)=>
    (supportsCodec(rtpCapabilities,mime)) && ((!sendRtpCapabilities) || (supportsCodec(sendRtpCapabilities,mime)))
  ));
  if (member.videoCodecs.has(room.videoCodec)) {
    return;
  }
  //Участник без совместимого видео не должен лишать остальных изображения.
  //Если ограничивавший выбор участник ушёл, при необходимости можно вернуться и на H.264.
  const others=Object.values(room.members).filter((m)=>((m!==member) && (!closedSids.has(m.sid)) &&
          (m.videoCodecs?.has(room.videoCodec)))),
        nextCodec=videoCodecPriority.find((mime)=>(member.videoCodecs.has(mime) && others.every((m)=>m.videoCodecs.has(mime))));
  if (!room.videoCodec) {
    room.videoCodec=nextCodec || videoCodecPriority[0];
  }
  else if (nextCodec) {
    console.log(`Комната ${room.rid}: переход с ${room.videoCodec} на ${nextCodec}`);
    room.videoCodec=nextCodec;
    frontSend(otherSids(room,uid,true),'webRtcVideoCodec',{mimeType:nextCodec});
  }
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
    if (Object.keys(room.members).length===0) {
      //комната опустела (например, общий видеочат) - следующая сессия снова начнёт с основного видеокодека
      room.videoCodec=null;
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
        frontSend(otherSids(room,uid,true),'webRtcNewProduce',{ producerId: producer.id, kind, user:member.user });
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
              sendRtpCapabilities=data.sendRtpCapabilities || null,
              producers={};
        updateRoomVideoCodec(room,uid,rtpCapabilities,sendRtpCapabilities);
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
            if (room.mw.router.canConsume({ producerId:producerOne.id, rtpCapabilities })) {
              producerR[kind]=producerOne;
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
          return { type: 'error', data: 'No producer available', videoCodec:room.videoCodec };
        }
        const consumersRes={};
        for (const userId in producers) {
          const consumerForRes={};
          for (const kind in producers[userId].producers) {
            const producer=producers[userId].producers[kind];
            if (!producer.closed) {
              try {
                consumerForRes[kind]=await setOneConsume(member,producer.id,rtpCapabilities);
              } catch (err) {
                //При смене кодека старый поток мог закрыться во время consume.
                //Новый придёт через webRtcNewProduce. Сохраняем звук и потоки остальных участников.
                if (!producer.closed) {
                  throw err;
                }
              }
            }
          }
          consumersRes[userId]={
            kinds:consumerForRes,
            user:producers[userId].user
          };
        }
        return {
          type: 'consumerCreated',
          consumersRes,
          videoCodec:room.videoCodec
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
}

const mediaApi={
  join,
  webRtc,
  leave,
  socketClosed,
  removeMember,
  pauseProducer,
  roomClose
};

relay.serve('media',mediaApi,{
  onPeerClose:(peer)=>{
    if (peer.role==='main') {
      console.error('media: соединение с main закрыто - медиа всех комнат закрывается');
      resetAll();
    }
  }
});

//остановка процесса: процессы mediasoup-worker завершаются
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
