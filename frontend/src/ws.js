'use strict';
import * as mediasoupClient from 'mediasoup-client';

import {getAuth,getDataServer,genRandomString,unpack,setFilesKeyCookie,delFilesKeyCookie} from './system.js';
import {getTableContactsRef} from './Aside';
import useStoreChat from './store/chat';
import usePwaInstallButton from './store/pwaInstallButton';
import useStoreMediaSettings,{getUserMediaSettings,applyTorch} from './store/mediaSettings';
import {getLang,tx,txs} from './i18n.js';

const api={},
      apiStr={};
let wsClient;

const camObj={
  canvas:false
}

let componentThis;
//компонент с медиапотоками (видеочат/звонок/ip-камеры), хранится отдельно от componentThis,
//чтобы во время звонка продолжали обновляться сообщения чата (там componentThis - TableAPI)
let vcThis;

const callbacksWs={};

//события чата от сервера, обработчики которых регистрирует Aside (setCallbackWs)
const chatBroadcastCallbackNames=new Set([
  'chatBroadcastContactAgreement',
  'chatBroadcastContactAgreementCallback',
  'chatBroadcastContactDel',
  'chatBroadcastContactPresence',
  'chatBroadcastGroupMemberAgreement',
  'chatBroadcastGroupMemberDel',
  'chatBroadcastGroupAdminAgreement',
  'chatBroadcastGroupRole',
  'chatBroadcastGroupMemberAdminAgreementCallback'
]);

const setComponentThis=(thisIn)=>{
  componentThis=thisIn;
}

//компонент размонтирован - ссылку убираем (если её ещё не занял другой компонент),
//иначе события чата уходили бы в размонтированную таблицу, а она держалась бы в памяти
const clearComponentThis=(thisIn)=>{
  if (componentThis===thisIn) {
    componentThis=undefined;
  }
}

// При переключении чата адрес и выбранный контакт обновляются не одновременно.
const isActiveChatTable=(table,gid)=>((table?.className==='TableAPI') && (table===componentThis) &&
  (table.props.obj.paramGroup.groupId===gid) && (table.props.obj.groupInfo?.chat_groups_id===gid));

//ожидание метода api (список методов приходит с ответом авторизации) для компонентов с загрузкой данных;
//false - компонент размонтирован (thisIn._unmounted) или метода нет дольше maxWait мс
const waitApiMethod=(method,thisIn,maxWait=30000)=>{
  return new Promise((resolve)=>{
    const beg=Date.now();
    const check=()=>{
      if ((thisIn) && (thisIn._unmounted===true)) {
        resolve(false);
      }
      else if (typeof apiStr[method]==='function') {
        resolve(true);
      }
      else if ((Date.now()-beg)>=maxWait) {
        console.error(`Метод api "${method}" не найден`);
        resolve(false);
      }
      else {
        setTimeout(check,100);
      }
    }
    check();
  });
}

const setCallbackWs=(keyIn,callbackIn)=>{
  callbacksWs[keyIn]=callbackIn;
}

const delCallbackWs=(keyIn)=>{
  delete callbacksWs[keyIn];
}

//значок выключенного микрофона на плитке участника (state.remoteMuted[userId]);
//muted не задан - участник больше не передаёт звук, сведения убираются
//producerId+producerPaused - состояние из ответа consume: если по этому потоку уже пришло уведомление webRtcProducerState,
//оно новее ответа (ответ мог прийти позже из-за асинхронного создания consumer) - используем его
const setRemoteMuted=(vc,userId,muted,producerId)=>{
  if ((typeof vc!=='object') || (vc===null) || (vc._closed)) {
    return;
  }
  if ((producerId) && (typeof vc._micNotified?.[producerId]==='boolean')) {
    muted=vc._micNotified[producerId];
  }
  vc.setState((prevState)=>{
    const remoteMuted={...(prevState.remoteMuted || {})};
    if (typeof muted==='boolean') {
      remoteMuted[userId]=muted;
    }
    else {
      delete remoteMuted[userId];
    }
    return {remoteMuted};
  });
}

//поток для плитки участника из его ещё открытых consumer; null - потоков не осталось.
//Собирается после ожиданий ответов сервера: за это время участник мог выйти - webRtcProduceDel закрыл его consumer
//и убрал плитку, и поток, собранный до ожидания, вернул бы плитку ушедшего участника
const liveConsumersStream=(vc,userId)=>{
  const consumers=Object.values(vc?.state?.consumers?.[userId] || {}).filter((c)=>((c) && (!c.closed)));
  if (consumers.length===0) {
    return null;
  }
  const stream=new MediaStream();
  for (const consumer of consumers) {
    stream.addTrack(consumer.track);
  }
  return stream;
}

//ответ сервера на resume с ошибкой: его consumer уже закрыт (поток участника закрылся, пока создавался consumer,
//и уведомление webRtcProduceDel пришло раньше, чем consumer появился у клиента) - закрываем и свой
const dropDeadConsumer=(vc,userId,kind,consumer)=>{
  try {
    consumer.close();
  } catch (err) {}
  if (vc?.state?.consumers?.[userId]?.[kind]===consumer) {
    delete vc.state.consumers[userId][kind];
    if (kind==='audio') {
      setRemoteMuted(vc,userId);
    }
  }
}

const reCreateStream=(user)=>{
  // Пересоздаем медиапоток и присваиваем его элементу video
  return new Promise(async (resolve)=>{
    //компонент фиксируем: за время ожиданий vcThis может смениться (следующий звонок)
    const vc=vcThis;
    if ((typeof vc==="object") && (vc!==null) && (typeof user==="object") && (user!==null) && (user.hasOwnProperty("id"))) {
      for (const kind in (vc.state.consumers[user.id] || {})) {
        const consumer=vc.state.consumers[user.id][kind];
        if ((!consumer) || (consumer.closed)) {
          continue;
        }
        const res51=await api.webRtc({
          type: 'resume',
          consumerId: consumer.id,
          //camIds:[],
        });
        console.log('res resume',res51);
        if (res51?.err) {
          dropDeadConsumer(vc,user.id,kind,consumer);
          continue;
        }
        // **Важно:** Возобновляем потребление медиапотока
        if (!consumer.closed) {
          consumer.resume();
        }
      }
      if (vc._closed) {
        resolve(false);
        return;
      }
      const stream=liveConsumersStream(vc,user.id);
      if (!stream) {
        //открытых потоков участника не осталось - не должно остаться и его плитки
        if (vc.state.remoteStreams?.[user.id]) {
          vc.setState(
            (prevState)=>{
              const newRemoteStreams={...prevState.remoteStreams};
              delete newRemoteStreams[user.id];
              return {remoteStreams:newRemoteStreams}
            },
            ()=>{
              resolve(false);
            }
          );
        }
        else {
          resolve(false);
        }
        return;
      }
      vc.setState(
        (prevState)=>{
          const newRemoteStreams={...prevState.remoteStreams};
          newRemoteStreams[user.id]={
            stream,
            user  
          }
          return {remoteStreams:newRemoteStreams}
        },
        ()=>{
          resolve(true);
        }
      );
    }
    else {
      resolve(false);
    }
  })
  
}

//компонент закрыт (размонтирован) во время асинхронной инициализации
const isClosed=(thisIn)=>(thisIn._closed===true);

//получение локального потока с камеры/микрофона (устройства и вспышка - из настроек store/mediaSettings)
const getLocalStream=async (video)=>{
  try {
    return await getUserMediaSettings({ video, audio: true });
  } catch (err) {
    if (video) {
      //камеры нет или доступ запрещен - пробуем только микрофон
      console.log('getUserMedia video err, try audio only',err);
      return await getUserMediaSettings({ video:false, audio: true });
    }
    throw err;
  }
}

//закрытие всех медиа-ресурсов компонента, sendLeave - сообщить серверу о выходе из комнаты
const closeMedia=async (thisIn,sendLeave)=>{
  thisIn._closed=true;
  for (const s of [thisIn.state.stream,thisIn.state.screenStream,thisIn.callParams?.screenStream,thisIn.callParams?.micStream]) {
    if (s) {
      s.getTracks().forEach((t)=>{
        t.onended=null;
        t.stop();
      });
    }
  }
  for (const key in (thisIn.state.producers || {})) {
    try { thisIn.state.producers[key].close(); } catch (err) {}
  }
  for (const userId in (thisIn.state.consumers || {})) {
    for (const kind in thisIn.state.consumers[userId]) {
      try { thisIn.state.consumers[userId][kind].close(); } catch (err) {}
    }
  }
  try { if (thisIn.state.sendTransport) thisIn.state.sendTransport.close(); } catch (err) {}
  try { if (thisIn.state.recvTransport) thisIn.state.recvTransport.close(); } catch (err) {}
  if (vcThis===thisIn) {
    vcThis=undefined;
  }
  if (sendLeave) {
    try {
      await api.webRtc({type:'leave'});
    } catch (err) {
      console.log('webRtc leave err',err);
    }
  }
  return true;
}

//диагностика медиасоединения: адреса сервера (ICE-кандидаты) и состояние транспорта
//name: 'recv' - входящие потоки, 'send' - исходящие
const watchTransport=(thisIn,transport,name,transportData)=>{
  const candidates=(transportData?.iceCandidates || []).map(c=>`${c.protocol}://${c.address || c.ip}:${c.port}`);
  console.log(`[webrtc ${name}] ICE-кандидаты сервера:`,candidates.join(', ') || 'нет');
  if (candidates.some(c=>c.includes('0.0.0.0') || c.includes('127.0.0.1'))) {
    console.warn(`[webrtc ${name}] сервер отдал локальный адрес - с другого устройства соединения не будет, проверьте ANNOUNCED_IP в backend_l1`);
  }
  transport.on('connectionstatechange',(state)=>{
    console.log(`[webrtc ${name}] состояние соединения:`,state);
    if (thisIn._closed) {
      return;
    }
    thisIn.setState((prevState)=>({netState:{...(prevState.netState || {}),[name]:state}}));
    if (state==='failed') {
      console.error(`[webrtc ${name}] не удалось соединиться с медиасервером (${candidates.join(', ')}). Проверьте ANNOUNCED_IP, проброс порта и фаервол`);
    }
  });
}

//выход из видеочата/звонка (вызывать при размонтировании компонента)
const leaveCam=async (thisIn)=>{
  return await closeMedia(thisIn,true);
}

const setCam=async (thisIn)=>{
  vcThis=thisIn;
  const isVC=thisIn.hasOwnProperty('refLocalVС'),
        //параметры звонка из чата {callId, video}, если нет - общая комната видеочата/ip-камер
        callParams=thisIn.callParams || null;
  const abort=async ()=>{
    await closeMedia(thisIn,true);
    return false;
  }
  try {
    if ((isVC) && (navigator.mediaDevices) && (navigator.mediaDevices.getUserMedia)) {
      if (callParams?.screenStream) {
        //звонок с демонстрацией экрана: камеру не запрашиваем, микрофон уже получен до выбора экрана.
        //повторно во время захвата экрана не запрашиваем (в Linux/PipeWire это роняло Chrome);
        //если микрофона не было - звонок без звука
        thisIn.state.stream = callParams.micStream || null;
        callParams.micStream = null;
      }
      else {
        thisIn.state.stream = await getLocalStream((callParams)?(callParams.video!==false):true);
      }
      if (isClosed(thisIn)) {
        return await closeMedia(thisIn,false);
      }
      if ((thisIn.refLocalVС.current) && (!callParams?.screenStream)) {
        thisIn.refLocalVС.current.srcObject = thisIn.state.stream;
      }
      thisIn.setState({
        hasVideo:(thisIn.state.stream)?thisIn.state.stream.getVideoTracks().length>0:false,
        hasAudio:(thisIn.state.stream)?thisIn.state.stream.getAudioTracks().length>0:false
      });
    }
    else if (isVC) {
      alert('No navigator.mediaDevices.getUserMedia');
    }

    const reqCaps={type:'getRouterRtpCapabilities',isVC};
    if (callParams) {
      reqCaps.callId=callParams.callId;
    }
    const res=await api.webRtc(reqCaps);
    if ((!res) || (res.type!=='routerRtpCapabilities')) {
      throw new Error((typeof res?.data==='string')?txs(res.data):tx('vc.roomConnectFailed'));
    }
    if (isClosed(thisIn)) {
      return await abort();
    }
    thisIn.state.roomId=res.data.roomId;
    thisIn.state.device = new mediasoupClient.Device();
    await thisIn.state.device.load({ routerRtpCapabilities:res.data.rtpCapabilities });
    const res2=await api.webRtc({type:'createWebRtcTransport'});
    if (isClosed(thisIn)) {
      return await abort();
    }
    thisIn.state.recvTransport = thisIn.state.device.createRecvTransport(res2.data);
    thisIn.state.recvTransport.on('connect',async ({ dtlsParameters }, callback, errback) => {
      const res4=await api.webRtc({type:'connectWebRtcTransport',dtlsParameters});
      if (res4?.type==='webRtcTransportConnected') {
        callback();
      }
      else {
        errback(new Error(res4?.msg || 'connectWebRtcTransport error'));
      }
    });
    watchTransport(thisIn,thisIn.state.recvTransport,'recv',res2.data);
    // Начинаем потребление медиапотока
    thisIn.state.consumers={};
    try {
      // Запрашиваем у сервера данные для потребления
      const res5 = await api.webRtc({
        type: 'consume',
        rtpCapabilities: thisIn.state.device.rtpCapabilities,
        //camIds:[],
      });
      //видеокодек комнаты (VP9 или запасной VP8, если кто-то из участников не умеет VP9) - им отправляем своё видео
      if (typeof res5?.videoCodec==='string') {
        thisIn._roomVideoCodec=res5.videoCodec;
      }

      if (res5?.type === 'consumerCreated') {
        for (const userId in res5.consumersRes) {
          const oneC=res5.consumersRes[userId];
          console.log('[webrtc] потоки участника',userId,oneC.user?.fio,Object.keys(oneC.kinds));
          if (Object.keys(oneC.kinds).length===0) {
            //участник в комнате, но ещё ничего не транслирует - его потоки придут через webRtcNewProduce
            continue;
          }
          thisIn.state.consumers[userId]={};
          for (const kind in oneC.kinds) {
            // Создаем Consumer на клиенте
            const consumer = await thisIn.state.recvTransport.consume({
              id: oneC.kinds[kind].id,
              producerId: oneC.kinds[kind].producerId,
              kind: kind,
              rtpParameters: oneC.kinds[kind].rtpParameters,
              type: oneC.kinds[kind].type,
            });
            consumer.on('producerclose',async () => {
              consumer.close();
              delete thisIn.state.consumers[userId][kind];
              if (kind==='audio') {
                setRemoteMuted(thisIn,userId);
              }
              if (Object.keys(thisIn.state.consumers[userId]).length>0) {
                await reCreateStream(oneC.user);
              }
              else {
                // Удаляем поток из отображения
                thisIn.setState((prevState)=>{
                  const newRemoteStreams={...prevState.remoteStreams};
                  delete newRemoteStreams[userId];
                  return {remoteStreams:newRemoteStreams}
                });
              }
            });
            thisIn.state.consumers[userId][kind]=consumer;
            if (kind==='audio') {
              //участник уже выключил микрофон до нашего входа в звонок
              setRemoteMuted(thisIn,userId,oneC.kinds[kind].producerPaused===true,consumer.producerId);
            }
            const res51=await api.webRtc({
              type: 'resume',
              consumerId: consumer.id,
              //camIds:[],
            });
            console.log('res resume',res51);
            if (res51?.err) {
              dropDeadConsumer(thisIn,userId,kind,consumer);
              continue;
            }
            // **Важно:** Возобновляем потребление медиапотока
            if (!consumer.closed) {
              consumer.resume();
            }
          }
          //медиапоток для элемента video - из consumer, оставшихся открытыми после ожиданий
          const stream=(isClosed(thisIn))?null:liveConsumersStream(thisIn,userId);
          if (!stream) {
            continue;
          }
          thisIn.setState((prevState)=>{
            const newRemoteStreams={...prevState.remoteStreams};
            newRemoteStreams[userId]={
              stream,
              user:oneC.user
            }
            return {remoteStreams:newRemoteStreams}
          });
        }
      } else {
        console.log('Нет потоков для потребления:', res5);
      }
    } catch (error) {
      console.error('Ошибка при потреблении медиа:', error);
    }
    if (isClosed(thisIn)) {
      return await abort();
    }
    if (isVC) {
      //только для видеочата есть исходящий поток, для компонента ip-камер исходящего потока нет, только входящие
      //создаем транспорт, продюсер для исходящего потока видео
      thisIn.state.producers={};
      const res6=await api.webRtc({type:'createSendTransport'});
      if (isClosed(thisIn)) {
        return await abort();
      }
      if (res6?.type==='sendTransportCreated') {
        thisIn.state.sendTransport = thisIn.state.device.createSendTransport(res6.data);
        watchTransport(thisIn,thisIn.state.sendTransport,'send',res6.data);
        thisIn.state.sendTransport.on('connect',async ({ dtlsParameters }, callback, errback) => {
          const res7=await api.webRtc({type:'connectSendTransport',dtlsParameters});
          if (res7?.type==='sendTransportConnected') {
            callback();
          }
          else {
            errback(new Error('connectSendTransport error'));
          }
        });
        thisIn.state.sendTransport.on('produce',async (parameters, callback, errback) => {
          const res8=await api.webRtc({
            type:'produce',
            kind: parameters.kind,
            rtpParameters: parameters.rtpParameters
          });
          console.log('produce',res8);
          if (res8?.type==='produced') {
            callback({id:res8.id});
          }
          else {
            errback(new Error('produce error'));
          }
        });
        if (thisIn.state.stream) {
          const videoTrack = thisIn.state.stream.getVideoTracks()[0];
          const audioTrack = thisIn.state.stream.getAudioTracks()[0];
          if (videoTrack) {
            if (getVideoCodec(thisIn)) {
              const producer = await thisIn.state.sendTransport.produce(videoProduceOptions(thisIn,videoTrack,'camera'));
              thisIn.state.producers.video=producer;
              //кодек комнаты мог смениться, пока создавался продюсер
              ensureVideoCodec(thisIn);
            }
            else {
              //браузер не умеет ни VP9, ни VP8 - звонок без исходящего видео, звук работает
              videoTrack.stop();
              thisIn.state.stream.removeTrack(videoTrack);
              if (typeof thisIn.notice==='function') {
                thisIn.notice(noVideoCodecText());
              }
            }
          }
          if (audioTrack) {
            const producer = await thisIn.state.sendTransport.produce({ track: audioTrack, codec: getAudioCodec(thisIn) });
            thisIn.state.producers.audio=producer;
            //микрофон выключили ещё до подключения - сообщаем участникам
            syncMicProducer(thisIn);
          }
        }
        //начальный источник видео: камера (видеозвонок) или нет видео (аудиозвонок / камера недоступна)
        setVideoSourceState(thisIn,(thisIn.state.producers.video)?'camera':'none');
        if (callParams?.screenStream) {
          //экран, выбранный до начала звонка, - единственный видеопоток
          const screenStream=callParams.screenStream;
          callParams.screenStream=null;
          if (screenStream.getVideoTracks().some(t=>t.readyState==='live')) {
            await applyScreenStream(thisIn,screenStream);
          }
          else {
            screenStream.getTracks().forEach(t=>t.stop());
          }
        }
      }
      else {
        throw new Error(tx('vc.sendTransportFailed'));
      }
    }
    if (isClosed(thisIn)) {
      return await abort();
    }
    thisIn.setState({mediaReady:true});
    return true;
  } catch (err) {
    console.error('setCam error',err);
    //компонент уже закрыт (звонок завершён, пока шло подключение) - сообщать об ошибке некому и незачем
    if ((typeof thisIn.onMediaError==='function') && (!isClosed(thisIn))) {
      thisIn.onMediaError(err);
    }
    return false;
  }
}

//демонстрация экрана поддерживается браузером (на мобильных обычно нет)
const isScreenShareSupported=()=>{
  return !!((navigator.mediaDevices) && (navigator.mediaDevices.getDisplayMedia));
}

//начать демонстрацию экрана
//displaySurface - предпочитаемый тип источника: 'monitor' (весь экран), 'window' (окно), 'browser' (вкладка);
//конкретный экран/окно/вкладку пользователь выбирает в системном диалоге браузера
//выбор экрана/окна/вкладки в системном диалоге браузера, возвращает MediaStream с видео экрана
//вызывать прямо из обработчика клика (браузер требует действие пользователя)
//отказ пользователя - исключение с name 'NotAllowedError' или 'AbortError'
const getScreenStream=async (displaySurface)=>{
  if (!isScreenShareSupported()) {
    throw new Error(tx('vc.noScreenShare'));
  }
  //не больше Full HD: экран 2K/4K кодировщик тянет с трудом (при сохранении резкости падает частота кадров), трафик тоже меньше
  const video={frameRate:{ideal:15,max:30},width:{max:1920},height:{max:1080}};
  if (displaySurface) {
    video.displaySurface=displaySurface;
  }
  return await navigator.mediaDevices.getDisplayMedia({
    video,
    audio:false,
    selfBrowserSurface:'exclude',//не предлагать текущую вкладку
    surfaceSwitching:'include',//разрешить переключать источник на лету (Chrome)
    monitorTypeSurfaces:'include'
  });
}

//---------- источник исходящего видео: камера или экран (одновременно только один) ----------
//thisIn.state.videoSource: 'camera' | 'screen' | 'none'
//у собеседника один видеопоток. Смена камеры в настройках - подмена трека (replaceTrack) без пересоздания потока;
//переключение камера<->экран - продюсер пересоздаётся (см. sendVideoTrack)

//переключения выполняются строго по очереди (защита от двойных кликов)
const runVideoSwitch=(thisIn,fn)=>{
  const run=(thisIn._videoSwitch || Promise.resolve()).catch(()=>{}).then(fn);
  thisIn._videoSwitch=run;
  return run;
}

//остановить и убрать видеотрек камеры из локального потока (камера физически выключается)
const stopCameraTrack=(thisIn)=>{
  const stream=thisIn.state.stream;
  if (!stream) {
    return;
  }
  stream.getVideoTracks().forEach((t)=>{
    t.onended=null;
    stream.removeTrack(t);
    t.stop();
  });
}

//остановить демонстрацию экрана (без изменения продюсера)
const stopScreenTracks=(thisIn)=>{
  const screenStream=thisIn.state.screenStream;
  thisIn.state.screenStream=null;
  if (screenStream) {
    screenStream.getTracks().forEach((t)=>{
      t.onended=null;
      t.stop();
    });
  }
}

//кодеки звонков (как у роутера backend_l1 и в записи видеосообщений): видео - VP9, запасной VP8; звук - Opus.
//Кодек видео выбирает сервер для всей комнаты (thisIn._roomVideoCodec): VP9, а если кто-то из участников не умеет VP9 -
//VP8 у всех (mediasoup не перекодирует - иначе такой участник не увидел бы остальных). Указывается явно при produce
const VIDEO_CODEC_MAIN='video/vp9',
      VIDEO_CODEC_FALLBACK='video/vp8',
      AUDIO_CODEC='audio/opus',
      noVideoCodecText=()=>tx('vc.noVideoCodec');

const findDeviceCodec=(thisIn,mimeType)=>{
  const codecs=thisIn.state.device?.rtpCapabilities?.codecs || [];
  return codecs.find(c=>(c.mimeType.toLowerCase()===mimeType));
}
//видеокодек для отправки: кодек комнаты (если браузер его умеет), иначе VP9, иначе запасной VP8
const getVideoCodec=(thisIn)=>{
  const roomCodec=(typeof thisIn._roomVideoCodec==='string')?thisIn._roomVideoCodec.toLowerCase():null;
  return ((roomCodec)?findDeviceCodec(thisIn,roomCodec):undefined)
    || findDeviceCodec(thisIn,VIDEO_CODEC_MAIN)
    || findDeviceCodec(thisIn,VIDEO_CODEC_FALLBACK);
}
const getAudioCodec=(thisIn)=>findDeviceCodec(thisIn,AUDIO_CODEC);

//сервер сменил видеокодек комнаты (вошёл участник без VP9) - пересоздать свой видеопродюсер этим кодеком
const setRoomVideoCodec=(thisIn,mimeType)=>{
  if ((typeof mimeType!=='string') || (isClosed(thisIn))) {
    return;
  }
  thisIn._roomVideoCodec=mimeType;
  ensureVideoCodec(thisIn);
}

//видеопродюсер идёт не тем кодеком, что нужен комнате, - пересоздаём его на том же треке (камера/экран не перезапускаются)
const ensureVideoCodec=(thisIn)=>runVideoSwitch(thisIn,async ()=>{
  const producer=thisIn.state.producers?.video;
  if ((!producer) || (producer.closed) || (isClosed(thisIn))) {
    return false;
  }
  const codec=getVideoCodec(thisIn),
        current=(producer.rtpParameters?.codecs?.[0]?.mimeType || '').toLowerCase(),
        track=producer.track;
  if ((!codec) || (current===codec.mimeType.toLowerCase()) || (!track) || (track.readyState!=='live')) {
    return false;
  }
  console.log(`[webrtc] видеокодек комнаты ${codec.mimeType}: пересоздаём видеопродюсер (был ${current})`);
  const opts=videoProduceOptions(thisIn,track,producer.appData?.source || 'camera');
  //трек при закрытии продюсера не останавливается (stopTracks:false)
  await closeVideoProducer(thisIn);
  if (isClosed(thisIn)) {
    return false;
  }
  thisIn.state.producers.video=await thisIn.state.sendTransport.produce(opts);
  return true;
}).catch((err)=>{
  console.error('[webrtc] не удалось сменить видеокодек',err);
  if (typeof thisIn.notice==='function') {
    thisIn.notice(tx('vc.codecSwitchFailed',{err:String(err?.message || err)}));
  }
  return false;
});

//параметры видеопродюсера (камера и экран - кодек комнаты); браузер без VP9 и VP8 - исключение с понятным текстом
//stopTracks:false - треки камеры/экрана останавливаются явно (stopCameraTrack/stopScreenTracks/closeMedia),
//а при смене кодека продюсер пересоздаётся на том же треке
const videoProduceOptions=(thisIn,track,source)=>{
  const codec=getVideoCodec(thisIn);
  if (!codec) {
    throw new Error(noVideoCodecText());
  }
  const opts={track,codec,stopTracks:false,appData:{source}};
  if (source==='screen') {
    //стартовый битрейт выше обычного - текст на экране читается сразу, а не после разгона
    opts.codecOptions={videoGoogleStartBitrate:1000};
  }
  return opts;
}

//отправить трек в единственный видеопродюсер; source - 'camera' | 'screen'
//тот же источник (другая камера) - подмена трека; другой источник - старый продюсер закрывается и создаётся новый:
//подмена камеры на экран в том же продюсере (replaceTrack) у собеседника не отображалась (было с H264) - кодировщик
//перестраивался на экран прямо в потоке камеры; новый продюсер - новый кодировщик, поток с ключевого кадра
const sendVideoTrack=async (thisIn,track,source)=>{
  if (typeof thisIn.state.producers!=='object') {
    thisIn.state.producers={};
  }
  const producers=thisIn.state.producers,
        current=producers.video;
  if ((current) && (!current.closed) && ((current.appData?.source || 'camera')===source)) {
    await current.replaceTrack({track});
    if (current.paused) {
      current.resume();
    }
    return;
  }
  //параметры (и проверка поддержки VP9) - до закрытия текущего продюсера, чтобы при ошибке видео не пропало
  const opts=videoProduceOptions(thisIn,track,source);
  //на сервере у участника один видеопродюсер - старый закрываем до создания нового
  //(у собеседника на мгновение вместо видео будет аватар)
  await closeVideoProducer(thisIn);
  producers.video=await thisIn.state.sendTransport.produce(opts);
}

//закрыть видеопродюсер - у собеседника вместо видео появится аватар
const closeVideoProducer=async (thisIn)=>{
  const producers=thisIn.state.producers || {};
  if (producers.video) {
    const producer=producers.video;
    delete producers.video;
    if (!producer.closed) {
      producer.close();
    }
    await api.webRtc({type:'producerClosed',kind:'video'});
  }
}

//запомнить текущий источник видео и обновить локальный просмотр
const setVideoSourceState=(thisIn,source)=>{
  thisIn.state.videoSource=source;
  if (thisIn.refLocalVС.current) {
    //для камеры - новый поток только с видео: при смене камеры трек в state.stream заменяется,
    //а повторное присваивание того же объекта потока браузер может не заметить (остался бы кадр старой камеры)
    thisIn.refLocalVС.current.srcObject=(source==='screen')?thisIn.state.screenStream
      :(source==='camera')?new MediaStream(thisIn.state.stream?.getVideoTracks() || [])
      :null;
  }
  thisIn.setState({
    videoSource:source,
    screenShare:(source==='screen'),
    camOn:(source==='camera'),
    hasVideo:(source==='camera')
  });
  //смена микрофона, отложенная на время демонстрации экрана (см. applyMediaSettings)
  if ((source!=='screen') && (thisIn._pendingMicSwitch) && (!isClosed(thisIn))) {
    switchMicrophone(thisIn).catch((err)=>{
      console.error('Не удалось переключить микрофон',err);
      if (typeof thisIn.notice==='function') {
        thisIn.notice(tx('vc.micSwitchFailed',{err:String(err?.message || err)}));
      }
    });
  }
}

//начать демонстрацию экрана (диалог выбора экрана); камера при этом выключается
//если пользователь отменил выбор - исключение, текущее видео (камера) продолжает транслироваться
const startScreenShare=async (thisIn,displaySurface)=>{
  if (!thisIn.state.sendTransport) {
    throw new Error(tx('vc.notConnected'));
  }
  const screenStream=await getScreenStream(displaySurface);
  return await runVideoSwitch(thisIn,()=>applyScreenStream(thisIn,screenStream));
}

//трансляция уже выбранного потока экрана вместо камеры
const applyScreenStream=async (thisIn,screenStream)=>{
  const screenTrack=screenStream.getVideoTracks()[0];
  if ((!screenTrack) || (screenTrack.readyState!=='live') || (isClosed(thisIn))) {
    screenStream.getTracks().forEach(t=>t.stop());
    return false;
  }
  try {
    screenTrack.contentHint='detail';
  } catch (err) {}
  const oldScreenStream=thisIn.state.screenStream;
  try {
    await sendVideoTrack(thisIn,screenTrack,'screen');
  } catch (err) {
    //экран отправить не удалось - останавливаем захват экрана (иначе браузер продолжит показывать, что экран снимается);
    //если продюсер камеры уже закрыт - видео не транслируется
    screenStream.getTracks().forEach((t)=>{
      t.onended=null;
      t.stop();
    });
    if ((!thisIn.state.producers?.video) && (!isClosed(thisIn))) {
      stopCameraTrack(thisIn);
      stopScreenTracks(thisIn);
      setVideoSourceState(thisIn,'none');
    }
    throw err;
  }
  if (isClosed(thisIn)) {
    //звонок завершился, пока экран отправлялся: closeMedia этот поток уже не увидит - останавливаем сами
    screenStream.getTracks().forEach((t)=>{
      t.onended=null;
      t.stop();
    });
    return false;
  }
  thisIn.state.screenStream=screenStream;
  if ((oldScreenStream) && (oldScreenStream!==screenStream)) {
    oldScreenStream.getTracks().forEach((t)=>{
      t.onended=null;
      t.stop();
    });
  }
  stopCameraTrack(thisIn);
  //остановка демонстрации кнопкой браузера "Закрыть доступ"
  screenTrack.onended=()=>{
    if (thisIn.state.screenStream===screenStream) {
      stopScreenShare(thisIn);
    }
  };
  setVideoSourceState(thisIn,'screen');
  return true;
}

//остановить демонстрацию экрана, видео не транслируется (камеру пользователь включает сам)
const stopScreenShare=async (thisIn)=>{
  return await runVideoSwitch(thisIn,async ()=>{
    if ((thisIn.state.videoSource!=='screen') && (!thisIn.state.screenStream)) {
      return false;
    }
    stopScreenTracks(thisIn);
    if (isClosed(thisIn)) {
      return true;
    }
    await closeVideoProducer(thisIn);
    setVideoSourceState(thisIn,'none');
    return true;
  });
}

//включить камеру (выбранную в настройках); демонстрация экрана при этом останавливается
//если камера недоступна - исключение, текущее видео (экран) продолжает транслироваться
//restart - камера сменилась в настройках: перезапустить, если она сейчас включена
const startCamera=async (thisIn,restart)=>{
  if (!thisIn.state.sendTransport) {
    throw new Error(tx('vc.notConnected'));
  }
  return await runVideoSwitch(thisIn,async ()=>{
    if (isClosed(thisIn)) {
      return false;
    }
    if (restart) {
      if (thisIn.state.videoSource!=='camera') {
        //камера выключена - новая будет использована при включении
        return false;
      }
    }
    else if ((thisIn.state.videoSource==='camera') && (thisIn.state.stream?.getVideoTracks().some(t=>t.readyState==='live'))) {
      return true;
    }
    //сначала останавливаем захват экрана, потом запрашиваем камеру:
    //запрос устройства во время идущего захвата экрана (Linux/PipeWire) может уронить Chrome
    const wasScreen=(thisIn.state.videoSource==='screen');
    if (wasScreen) {
      stopScreenTracks(thisIn);
    }
    //смена камеры: старую освобождаем до запроса новой (на телефонах две камеры сразу обычно не открыть)
    if (restart) {
      stopCameraTrack(thisIn);
    }
    let camStream;
    try {
      camStream=await getUserMediaSettings({video:true});
    } catch (err) {
      if (((wasScreen) || (restart)) && (!isClosed(thisIn))) {
        //экран/старая камера уже остановлены, камеры нет - видео не транслируется
        await closeVideoProducer(thisIn);
        setVideoSourceState(thisIn,'none');
      }
      throw err;
    }
    const camTrack=camStream.getVideoTracks()[0];
    if (isClosed(thisIn)) {
      camStream.getTracks().forEach(t=>t.stop());
      return false;
    }
    if (!thisIn.state.stream) {
      thisIn.state.stream=new MediaStream();
    }
    try {
      await sendVideoTrack(thisIn,camTrack,'camera');
    } catch (err) {
      //камеру отправить не удалось - освобождаем её; если продюсера не осталось - видео не транслируется
      camTrack.stop();
      if ((!thisIn.state.producers?.video) && (!isClosed(thisIn))) {
        stopCameraTrack(thisIn);
        stopScreenTracks(thisIn);
        setVideoSourceState(thisIn,'none');
      }
      throw err;
    }
    if (isClosed(thisIn)) {
      //звонок завершился, пока камера отправлялась: трек ещё не в потоке, closeMedia его не остановит
      camTrack.stop();
      return false;
    }
    stopCameraTrack(thisIn);
    thisIn.state.stream.addTrack(camTrack);
    stopScreenTracks(thisIn);
    //камера отключилась сама (например, отсоединили устройство)
    camTrack.onended=()=>{
      if (thisIn.state.stream?.getVideoTracks()[0]===camTrack) {
        stopCamera(thisIn);
      }
    };
    setVideoSourceState(thisIn,'camera');
    return true;
  });
}

//выключить камеру (физически), у собеседника вместо видео - аватар
const stopCamera=async (thisIn)=>{
  return await runVideoSwitch(thisIn,async ()=>{
    if (thisIn.state.videoSource!=='camera') {
      return false;
    }
    stopCameraTrack(thisIn);
    if (isClosed(thisIn)) {
      return true;
    }
    await closeVideoProducer(thisIn);
    setVideoSourceState(thisIn,'none');
    return true;
  });
}

//переключить микрофон на выбранный в настройках; у собеседника подменяется трек, вкл/выкл микрофона сохраняется
//переключения выполняются строго по очереди (повторная смена в настройках, отложенная смена после демонстрации экрана)
const switchMicrophone=(thisIn)=>{
  thisIn._pendingMicSwitch=false;
  const run=(thisIn._micSwitch || Promise.resolve()).catch(()=>{}).then(()=>switchMicrophoneRun(thisIn));
  thisIn._micSwitch=run;
  return run;
}

const switchMicrophoneRun=async (thisIn)=>{
  if ((isClosed(thisIn)) || (!thisIn.state.sendTransport)) {
    return false;
  }
  if (!thisIn.state.stream) {
    thisIn.state.stream=new MediaStream();
  }
  const stream=thisIn.state.stream,
        oldTrack=stream.getAudioTracks()[0],
        //микрофон выключен кнопкой - новый тоже будет выключен
        enabled=(thisIn._micEnabled!==false);
  //старый микрофон освобождаем до запроса нового (на телефонах два захвата звука сразу могут не работать)
  if (oldTrack) {
    stream.removeTrack(oldTrack);
    oldTrack.stop();
  }
  let micStream;
  try {
    micStream=await getUserMediaSettings({audio:true});
  } catch (err) {
    //микрофона нет - закрываем аудиопродюсер (как для видео), у собеседника аудиопоток удалится;
    //при выборе другого микрофона продюсер создастся заново и собеседник получит новый поток
    const producer=thisIn.state.producers?.audio;
    if (producer) {
      delete thisIn.state.producers.audio;
      if (!producer.closed) {
        producer.close();
      }
      if (!isClosed(thisIn)) {
        try {
          await api.webRtc({type:'producerClosed',kind:'audio'});
        } catch (err2) {
          console.log('webRtc producerClosed audio err',err2);
        }
      }
    }
    if (!isClosed(thisIn)) {
      thisIn.setState({hasAudio:false});
    }
    throw err;
  }
  const newTrack=micStream.getAudioTracks()[0];
  if ((!newTrack) || (isClosed(thisIn))) {
    micStream.getTracks().forEach(t=>t.stop());
    return false;
  }
  newTrack.enabled=enabled;
  stream.addTrack(newTrack);
  if (typeof thisIn.state.producers!=='object') {
    thisIn.state.producers={};
  }
  const producers=thisIn.state.producers;
  if ((producers.audio) && (!producers.audio.closed)) {
    await producers.audio.replaceTrack({track:newTrack});
  }
  else {
    producers.audio=await thisIn.state.sendTransport.produce({track:newTrack,codec:getAudioCodec(thisIn)});
    //новый продюсер не на паузе - если микрофон выключен, ставим на паузу и сообщаем участникам
    syncMicProducer(thisIn);
  }
  //mediasoup-client в replaceTrack включает новый трек (enabled=true), если продюсер не на паузе,
  //а микрофон у нас выключается через enabled - восстанавливаем, иначе выключенный микрофон снова стал бы слышен собеседнику
  newTrack.enabled=enabled;
  if (isClosed(thisIn)) {
    return false;
  }
  thisIn.setState({hasAudio:true,micOn:enabled});
  return true;
}

//применить настройки устройств, изменённые во время звонка (кнопка настроек в звонке)
//changed: {audio, video, flash} - что изменилось
const applyMediaSettings=async (thisIn,changed)=>{
  if ((isClosed(thisIn)) || (!thisIn.state.sendTransport) || (!changed)) {
    return false;
  }
  if (changed.audio) {
    if (thisIn.state.videoSource==='screen') {
      //запрос микрофона во время захвата экрана может уронить Chrome (Linux/PipeWire) - переключим после остановки демонстрации
      thisIn._pendingMicSwitch=true;
      if (typeof thisIn.notice==='function') {
        thisIn.notice(tx('vc.micAfterScreen'));
      }
    }
    else {
      await switchMicrophone(thisIn);
    }
  }
  if ((changed.video) && (thisIn.state.videoSource==='camera')) {
    //вспышка применяется к новой камере при её запуске
    await startCamera(thisIn,true);
  }
  else if ((changed.flash) && (thisIn.state.videoSource==='camera')) {
    await applyTorch(thisIn.state.stream?.getVideoTracks()[0],useStoreMediaSettings.getState().flash);
  }
  return true;
}

//включить/выключить микрофон в звонке, возвращает новое состояние (null - микрофона нет)
//аудиопродюсер ставится на паузу, сервер сообщает остальным участникам -
//у них на плитке пользователя появляется/пропадает значок выключенного микрофона
const setMicEnabled=(thisIn,enabled)=>{
  const tracks=thisIn.state.stream?.getAudioTracks() || [];
  if (tracks.length===0) {
    return null;
  }
  thisIn._micEnabled=enabled;
  tracks.forEach((t)=>{
    t.enabled=enabled;
  });
  syncMicProducer(thisIn);
  return enabled;
}

//привести паузу аудиопродюсера к состоянию микрофона (thisIn._micEnabled) и сообщить серверу;
//запросы строго по очереди - при быстрых переключениях у участников не останется устаревшего состояния
const syncMicProducer=(thisIn)=>{
  const run=(thisIn._micState || Promise.resolve()).catch(()=>{}).then(async ()=>{
    const producer=thisIn.state.producers?.audio;
    if ((!producer) || (producer.closed) || (isClosed(thisIn))) {
      return false;
    }
    const paused=(thisIn._micEnabled===false);
    if (producer.paused===paused) {
      return true;
    }
    if (paused) {
      producer.pause();
    }
    else {
      producer.resume();
    }
    const res=await api.webRtc({type:'producerState',kind:'audio',paused});
    if (res?.ok!==true) {
      console.warn('[webrtc] сервер не принял состояние микрофона',res);
    }
    return true;
  });
  thisIn._micState=run;
  return run;
}

//команда организатора звонка: выключить у себя микрофон (muteAudio) или видео (stopVideo),
//включить обратно выключенное организатором (unmuteAudio, resumeVideo); участник и сам может включить снова.
//Возвращает true - выполнено, false - не удалось, 'screen' - нужно самому выбрать экран (браузер не даёт без действия пользователя)
const applyCallControl=async (action)=>{
  const vc=vcThis;
  if ((typeof vc!=='object') || (vc===null) || (vc._closed) || (vc.className!=='VideoChat')) {
    return false;
  }
  if (action==='muteAudio') {
    if (setMicEnabled(vc,false)!==null) {
      vc.setState({micOn:false});
    }
    return true;
  }
  if (action==='unmuteAudio') {
    if (setMicEnabled(vc,true)===null) {
      return false;
    }
    vc.setState({micOn:true});
    return true;
  }
  if (action==='stopVideo') {
    //запоминаем, что было выключено - чтобы вернуть то же самое
    vc._stoppedVideoSource=vc.state.videoSource;
    if (vc.state.videoSource==='camera') {
      await stopCamera(vc);
    }
    else if (vc.state.videoSource==='screen') {
      await stopScreenShare(vc);
    }
    return true;
  }
  if (action==='resumeVideo') {
    if (vc.state.videoSource!=='none') {
      return true;
    }
    if (vc._stoppedVideoSource==='screen') {
      return 'screen';
    }
    try {
      await startCamera(vc);
      return true;
    } catch (err) {
      console.warn('[webrtc] не удалось включить камеру по команде организатора',err);
      return false;
    }
  }
  return false;
}

//включение/выключение микрофона (kind='audio') или камеры (kind='video'), возвращает новое состояние
const toggleLocalTrack=(thisIn,kind)=>{
  const stream=thisIn.state.stream;
  if (!stream) {
    return null;
  }
  const tracks=(kind==='audio')?stream.getAudioTracks():stream.getVideoTracks();
  if (tracks.length===0) {
    return null;
  }
  const enabled=!tracks[0].enabled;
  tracks.forEach((t)=>{
    t.enabled=enabled;
  });
  return enabled;
}

const delCam=async (camId)=>{
  camObj.canvas=false;
  delete camObj.ctx;
  await api.delCamClient(camId);
  delete camObj.camId;
  return true;
}

//ожидающие ответа вызовы api: id -> {resolve, ws - сокет, в который ушёл запрос}.
//Общие для всех подключений: вызов, запустивший переподключение, получает ответ уже через новое соединение
const resolveObj={};

//соединение закрыто или заменено - ответов на его вызовы не будет, ожидающие получают false
//(иначе промисы висели бы вечно вместе с замыканиями вызвавших их компонентов)
const resolvePendingFalse=(ws)=>{
  for (const id in resolveObj) {
    if (resolveObj[id].ws===ws) {
      const resolveOne=resolveObj[id].resolve;
      delete resolveObj[id];
      resolveOne(false);
    }
  }
}

//переподключение по сохранённому ключу; одновременные вызовы api ждут одного подключения
//(раньше каждый вызов открывал свой сокет, а предыдущие оставались открытыми)
let reconnectPromise=null;
const reconnect=()=>{
  if (manualWsClose) {
    return Promise.resolve({...wsStatDef});
  }
  if (reconnectPromise===null) {
    //wsStat сбрасывается в начале init - после неудачной попытки ключ берём из localStorage
    const keyAuth=localStorage.getItem('keyAuth');
    if (!keyAuth) {
      return Promise.resolve({...wsStatDef});
    }
    reconnectPromise=init(keyAuth,true).finally(()=>{
      reconnectPromise=null;
    });
  }
  return reconnectPromise;
}

const loadMethods=(dataP)=>{
  for (const method of dataP.data.methods) {
    const path=method.split('.');
    let i=0;
    const setApiTree=(apiIn,i)=>{
        if (i===(path.length-1)) {
            apiIn[path[i]] = (...args) => new Promise((resolve2) => {
              //отправка в текущее соединение; сокет не открыт - ответа не будет
              const getMethod=()=>{
                const ws=wsClient;
                if ((!ws) || (ws.readyState!==WebSocket.OPEN)) {
                  resolve2(false);
                  return;
                }
                const id=performance.now()+genRandomString(4);
                resolveObj[id]={resolve:resolve2,ws};
                ws.send(`method,${method},${id},${JSON.stringify(args)}`);
              }
              const callAfterReconnect=()=>{
                reconnect().then((resWsCon)=>{
                  if (resWsCon?.auth) {
                    getMethod();
                  }
                  else {
                    resolve2(false);
                  }
                });
              }
              if (reconnectPromise!==null) {
                //идёт переподключение - ждём его, а не открываем ещё один сокет
                callAfterReconnect();
              }
              else if ((wsStat.auth) && (wsStat.connect) && (wsClient?.readyState===WebSocket.OPEN)) {
                getMethod();
              }
              else if ((!wsStat.connect) || (wsStat.auth)) {
                //соединения нет или сокет уже закрывается (onclose ещё не пришёл)
                callAfterReconnect();
              }
              else {
                resolve2(false);
              }
            });
            apiStr[method]=apiIn[path[i]];
        }
        else {
            if (!!!apiIn[path[i]]) {
              apiIn[path[i]]={};
            }
            setApiTree(apiIn[path[i]],++i)
        }
    }
    setApiTree(api,i);
  };
}

const setNewMsgContacts=(params,refTableContacts)=>{
  const isMass=Array.isArray(params);
  var pGroupId,cntMsgs=1;
  if (isMass) {
    pGroupId=params[0].groupId;
    cntMsgs=params.length;
  }
  else {
    pGroupId=params.groupId;
  }
  refTableContacts?.current?.setState((prevState)=>{
    if (!Array.isArray(prevState.rowsTrue)) {
      return null;
    }
    var tabViewContactsType=+prevState?.tabViewContactsType || 0;              
    var newRowsTrue=[...prevState.rowsTrue];
    var newRowIndex=newRowsTrue.findIndex(el=>el.chat_groups_id===pGroupId);
    if (newRowIndex>-1) {
      var newRow={...newRowsTrue[newRowIndex]};
      newRow.msgs_count+=cntMsgs;
      newRowsTrue[newRowIndex]=newRow;
      var uSCS=useStoreChat.getState();
      if (uSCS?.currentChat?.chat_groups_id===pGroupId) {
        uSCS.setCurrentChat(newRow);
      }
      return {
        rowsTrue:newRowsTrue,
        rows:(tabViewContactsType===0)?[...newRowsTrue]:newRowsTrue.filter(el=>{return el.chat_groups_type===tabViewContactsType})
      };   
    }
    else {
      return null;
    }              
  });
}

const wsStatDef={
  connect:false,
  auth:false,
  message:undefined,
  invalidSession:false,
  keyAuth:undefined,
  user:undefined,
  //двухфакторная аутентификация: {token,email,ttl,codeLength,triesLeft} - код отправлен на email/неверный код
  twoFactor:undefined,
  //код недействителен (истёк/исчерпаны попытки) - нужен новый код
  twoFactorExpired:false
};
const wsStat={...wsStatDef};

//текст уведомления от сервера: строка или ключ {k,v} (push.* из messages.js), названия кнопок - ключи push.act*
const txPush=(txt)=>{
  if ((typeof txt==='object') && (txt!==null) && (typeof txt.k==='string')) {
    return tx(txt.k,txt.v);
  }
  return ((typeof txt==='string') && (txt.startsWith('push.')))?tx(txt):txt;
}

const sendPwaPush=async (title,body,actions=[],data={})=>{
  if ((!('serviceWorker' in navigator)) || (!navigator.serviceWorker)) {
    return;
  }
  try {
    const registration = await Promise.race([
      navigator.serviceWorker.ready,
      new Promise((resolve)=>setTimeout(()=>resolve(null),3000))
    ]);
    if (registration?.active) {
      registration.active.postMessage({
          title:txPush(title),
          body:txPush(body),
          icon: '/logo192.png',           // иконка уведомления
          badge: '/favicon.ico',          // значок в статус-баре
          actions:((Array.isArray(actions))?actions:[]).map((el)=>({...el,title:txPush(el.title)})),
          data
      });
    }
  } catch (err) {
    console.log('sendPwaPush err',err);
  }
}

//настройка "Получать уведомления" (pwa_push) контакта/группы/канала из бокового меню: выключена - уведомление
//не показываем (при закрытой вкладке web-push не отправляет сервер); строки нет или список не загружен - показываем
const isGroupPwaPushOn=(groupId)=>{
  const rows=getTableContactsRef()?.current?.state?.rowsTrue;
  const row=(Array.isArray(rows))?rows.find((el)=>(el.chat_groups_id===groupId)):undefined;
  return (row?.pwa_push!==false);
}

const broadcastRow=(msg)=>({
  id:msg.msgId,
  autor_id:msg.autorId,
  insdate:msg.msgDate,
  txt:msg.txt,
  type:msg.type,
  stage:1,
  state:2,
  parent_id:msg.parentId??null,
  parent_type:msg.parentTypeSend??null,
  stage_p:msg.parentStage??null,
  txt_p:msg.parentTxt??null,
  type_p:msg.parentType??null,
  autor_id_p:msg.parentAutorId??null,
  fio_p:msg.parentFio??null,
  contact:msg.contact
});

// Пока загружались имена, могли прийти более новые сообщения или история с теми же id.
const mergeChatRows=(rows,added)=>{
  const next=[...rows];
  for (const row of added) {
    let pos=next.length;
    while ((pos>0) && (next[pos-1].id>row.id)) {
      --pos;
    }
    if (next[pos-1]?.id!==row.id) {
      next.splice(pos,0,row);
    }
  }
  return next;
};

const mergeBroadcastRows=(rows,added,edits)=>{
  const next=mergeChatRows(rows,added);
  for (const msg of edits) {
    const index=next.findIndex(row=>row.id===msg.edit);
    if (index===-1) {
      continue;
    }
    const row={...next[index],insdate:msg.msgDate,state:2,txt:msg.txt};
    if (msg.isDel===1) {
      row.txt='';
      row.stage=2;
    }
    if (row.reacts?.[msg.react]?.length===0) {
      row.reacts={...row.reacts};
      delete row.reacts[msg.react];
    }
    if (Object.keys(row.reacts || {}).length===0) {
      row.reacts=null;
    }
    next[index]=row;
  }
  return next;
};

const setChatBroadcastMsg=async (params)=>{
  const isMass=Array.isArray(params),
        messages=(isMass)?params:[params],
        pGroupId=messages[0].groupId,
        table=componentThis;
  const active=isActiveChatTable(table,pGroupId);
  if (active) {
    setNewMsgContacts(params,getTableContactsRef());
  }
  else if (callbacksWs.chatBroadcastMsg) {
    try {
      callbacksWs.chatBroadcastMsg(params);
    } catch (err) {
      console.log(err);
    }
  }
  
  if (((!active) || (!usePwaInstallButton.getState().visContacts)) && (isGroupPwaPushOn(pGroupId)))
  {
    //массив (пересылка нескольких сообщений) - одно уведомление на всё: текст и id из последнего, "Прочитано" - для всех
    const pwaParams=(isMass)?params[params.length-1]:params;
    const pwaData={
      groupId: pGroupId,
      msgId: pwaParams.msgId,
      userHash: wsStat.user.hash
    };
    if (isMass) {
      pwaData.msgIds=params.map((el)=>el.msgId);
    }
    sendPwaPush(
      pwaParams.pwaTitle,
      pwaParams.pwaMsg,
      pwaParams?.pwaActions || [//для сообщений админам о подтверждении вступления в группу пользователя необходимо переопределять действия
        {action: 'mark-read',title: 'push.actRead'},
        {action: 'open-chat',title: 'push.actOpen'}
      ],
      pwaData
    );
  }
  if ((!active) || (!isActiveChatTable(table,pGroupId))) {
    return;
  }
  const added=messages.filter(msg=>msg.edit===0).map(broadcastRow);
  const edits=messages.filter(msg=>msg.edit!==0);
  const received=added.map(row=>row.id);
  for (const msg of edits) {
    if ((msg.isDel!==1) && (table.state.rows.some(row=>row.id===msg.edit))) {
      received.push(msg.edit);
    }
  }
  // Подтверждение доставки не должно задерживать отрисовку или менять таблицу после ответа.
  if (received.length>0) {
    api.chat.setMsgsStateUser(pGroupId,received).catch(err=>console.error('Ошибка подтверждения доставки:',err));
  }
  const members=table.props.obj.loadMessageMembers(added);
  if (members) {
    await members;
    if (!isActiveChatTable(table,pGroupId)) {
      return;
    }
  }
  table.setState(prev=>({rows:mergeBroadcastRows(prev.rows,added,edits)}),()=>{
    if (isActiveChatTable(table,pGroupId)) {
      table.props.obj.afterLoadRows();
    }
  });
}

//собеседник удалил сообщения (l1 chatDelMsgs, одно событие на все): в открытом чате - "Сообщение удалено",
//счётчик непрочитанных уменьшается на число удалённых, которые ещё не прочитаны (params.unread); уведомления нет
const setChatBroadcastMsgsDel=(params)=>{
  const ids=new Set((Array.isArray(params?.ids))?params.ids:[]),
        pGroupId=params?.groupId;
  if (ids.size===0) {
    return;
  }
  const thisT=componentThis;
  if ((thisT?.className==='TableAPI') && (thisT.props?.obj?.paramGroup?.groupId===pGroupId)) {
    let isChange=false;
    const rowsNew=thisT.state.rows.map((el)=>{
      if ((ids.has(el.id)) && (el.stage!==2)) {
        isChange=true;
        //state -1: непрочитанным больше не числится (на сервере состояние удалено)
        return {...el,txt:'',stage:2,state:-1};
      }
      return el;
    });
    if (isChange) {
      thisT.setState(
        {rows:rowsNew},
        ()=>{
          thisT.props?.obj?.afterLoadRows?.();
        }
      );
    }
  }
  const unread=+params.unread || 0;
  if (unread>0) {
    getTableContactsRef()?.current?.setState((prevState)=>{
      if (!Array.isArray(prevState?.rowsTrue)) {
        return null;
      }
      const newRowIndex=prevState.rowsTrue.findIndex(el=>el.chat_groups_id===pGroupId);
      if ((newRowIndex<0) || (!(prevState.rowsTrue[newRowIndex].msgs_count>0))) {
        return null;
      }
      const tabViewContactsType=+prevState?.tabViewContactsType || 0,
            newRowsTrue=[...prevState.rowsTrue],
            newRow={...newRowsTrue[newRowIndex]};
      newRow.msgs_count=Math.max(0,newRow.msgs_count-unread);
      newRowsTrue[newRowIndex]=newRow;
      const uSCS=useStoreChat.getState();
      if (uSCS?.currentChat?.chat_groups_id===pGroupId) {
        uSCS.setCurrentChat(newRow);
      }
      return {
        rowsTrue:newRowsTrue,
        rows:(tabViewContactsType===0)?[...newRowsTrue]:newRowsTrue.filter(el=>{return el.chat_groups_type===tabViewContactsType})
      };
    });
  }
}

const setСhatBroadcastGroupMemberAdminAgreement=(params,refTable)=>{
  if ((!refTable) || (refTable._unmounted) || (!Array.isArray(refTable.state?.rows))) {
    return;
  }
  const rowsNew=[...refTable.state.rows];
  for (let index=0; index<rowsNew.length; index++) {
    const el=rowsNew[index];
    if (el?.id===params.msgId) {
      const elNew={...el};
      elNew.newDate=new Date();
      elNew.stage=params.agree;
      rowsNew[index]=elNew;
      refTable.setState({rows:rowsNew});
      break;
    }
  }
}

//закрытие текущего соединения при новом init: обработчики снимаются, чтобы закрытие старого сокета
//не меняло состояние нового (общий wsStat), ожидающие вызовы получают false, незавершённый init - результат без авторизации
let wsCloseCurrent=null,
    manualWsClose=false,
    autoReconnectTimer=null,
    autoReconnectAttempt=0;

const clearAutoReconnect=()=>{
  if (autoReconnectTimer!==null) {
    clearTimeout(autoReconnectTimer);
    autoReconnectTimer=null;
  }
};

const revokeLocalSessionAndReload=()=>{
  clearAutoReconnect();
  localStorage.removeItem('keyAuth');
  delFilesKeyCookie();
  window.location.reload();
};

const scheduleAutoReconnect=()=>{
  if ((manualWsClose) || (autoReconnectTimer!==null) || (reconnectPromise!==null) || (!localStorage.getItem('keyAuth'))) {
    return;
  }
  const delay=Math.min(30000,1500*Math.pow(2,Math.min(autoReconnectAttempt,5)));
  ++autoReconnectAttempt;
  autoReconnectTimer=setTimeout(()=>{
    autoReconnectTimer=null;
    if ((manualWsClose) || (!localStorage.getItem('keyAuth')) || ((wsStat.connect) && (wsStat.auth) && (wsClient?.readyState===WebSocket.OPEN))) {
      return;
    }
    reconnect().then((resWsCon)=>{
      if (resWsCon?.auth) {
        autoReconnectAttempt=0;
        //Если первое восстановление при открытии страницы сорвалось, на экране ещё форма входа.
        if ((!getAuth()) && (!manualWsClose) && (localStorage.getItem('keyAuth')===resWsCon.keyAuth)) {
          window.location.reload();
        }
      }
      else if ((!manualWsClose) && (localStorage.getItem('keyAuth'))) {
        scheduleAutoReconnect();
      }
    }).catch(()=>{
      if ((!manualWsClose) && (localStorage.getItem('keyAuth'))) {
        scheduleAutoReconnect();
      }
    });
  },delay);
};

//extra - дополнительные поля сообщения auth (второй шаг входа: {token2fa,code2fa} вместо login/pwd)
const init=(login,pwd,extra)=> {
  return new Promise((resolve) => {
    manualWsClose=false;
    clearAutoReconnect();
    if (typeof wsCloseCurrent==='function') {
      wsCloseCurrent();
    }
    Object.assign(wsStat,wsStatDef);

    console.log("Подключение к серверу "+getDataServer()+" по WebSocket");
    const urlThis=new URL(getDataServer());
    if (urlThis.protocol==='http:') {
      urlThis.protocol='ws:';  
    }
    else {
      urlThis.protocol='wss:';  
    }
    const wsUrl=`${urlThis.toString()}api`;
    wsClient = new WebSocket(wsUrl);
    const wsThis=wsClient;
    let wasAuthed=false,
        gotAuthRes=false;
    //результат init выдаётся один раз (authRes, закрытие, ошибка или замена соединения)
    let resolved=false;
    const resolveInit=(res)=>{
      if (!resolved) {
        resolved=true;
        resolve({...res});
      }
    }
    wsCloseCurrent=()=>{
      wsCloseCurrent=null;
      wsThis.onopen=null;
      wsThis.onmessage=null;
      wsThis.onclose=null;
      wsThis.onerror=null;
      try {
        wsThis.close();
      } catch (err) {}
      resolvePendingFalse(wsThis);
      resolveInit({...wsStatDef,message:'ws.replaced'});
    }

    wsClient.onopen = function() {
        console.log("Соединение установлено");
        wsStat.connect=true;        
    };

    wsClient.onmessage =async (event) => {
      try {
        if ((camObj.canvas!==false) && (event.data instanceof Blob)) {
          // Это бинарные данные (Blob)
          const blob = new Blob([event.data], { type: 'image/jpeg' });
          const img = new Image(),
                imgUrl = URL.createObjectURL(blob);
          //ссылку на кадр освобождаем сразу после отрисовки (иначе каждый кадр оставался бы в памяти)
          img.onload = function() {
            URL.revokeObjectURL(imgUrl);
            if (camObj.canvas!==false) {
              camObj.canvas.width = img.width;
              camObj.canvas.height = img.height;
              camObj.ctx.drawImage(img, 0, 0);
            }
          };
          img.onerror = function() {
            URL.revokeObjectURL(imgUrl);
          };
          img.src = imgUrl;
        } 
        else {
          var eventData,resDecode;
          if (event.data instanceof Blob) {
            resDecode=await unpack(event.data);
            eventData=resDecode.header;
          }
          else {
            eventData=event.data;
          }
          var tekIndexZ=eventData.indexOf(',');
          let type;
          if (tekIndexZ>-1) {
            type=eventData.substring(0,tekIndexZ);            
            eventData=eventData.substring(tekIndexZ+1);
          }
          else {
            type=eventData;  
          }          
          if (type==='auth') {
            const sendAuth=(login,pwd)=>{
              // посылаем сообщение серверу
              const visContacts=window.location.hash.startsWith('#/chat/') || window.location.hash==='#/videochatgen';
              usePwaInstallButton.getState().setVisContacts(visContacts);
              const subscription = usePwaInstallButton.getState().subscription;                                        
              const request={
                message:"it's my, open!",
                login,
                pwd,
                visContacts,
                pwaEndpoint:subscription?.endpoint || null,
                //язык интерфейса - сохраняется в сессии (rep_users_auth.lang)
                lang:getLang()
              };
              if ((typeof extra==='object') && (extra!==null)) {
                Object.assign(request,extra);
              }
              wsSend(`auth,${JSON.stringify(request)}`);
            }
            if (!usePwaInstallButton.getState().isLoading) {
              sendAuth(login,pwd);
            }
            else {
              //ждем получения push-подписки, но не дольше authWaitPushMax мс:
              //сервер закрывает неавторизованный сокет через 90 с, а подписка может не появиться никогда
              //(нет Service Worker при доступе по ip/самоподписанном сертификате, открыт запрос разрешения на уведомления)
              const authWaitPushMax=5000,
                    authWaitBeg=Date.now();
              const sendAuthTimeout=(login,pwd)=>{
                setTimeout(()=>{
                  if (wsThis.readyState!==WebSocket.OPEN) {
                    //соединение закрыто или заменено новым - авторизоваться уже некуда
                    return;
                  }
                  if ((!usePwaInstallButton.getState().isLoading) || ((Date.now()-authWaitBeg)>=authWaitPushMax)) {
                    sendAuth(login,pwd);
                  }
                  else {
                    sendAuthTimeout(login,pwd);
                  }
                },250);
              }
              sendAuthTimeout(login,pwd);
            } 
          }
          else if (type==='authRes') {
            if ((wsClient!==wsThis) || (manualWsClose) || ((resDecode.data.data.auth) && (wsThis.readyState!==WebSocket.OPEN))
              || ((pwd===true) && (localStorage.getItem('keyAuth')!==login))) {
              resolveInit(wsStatDef);
              wsThis.close();
              return;
            }
            gotAuthRes=true;
            const dataP=resDecode.data;
            wsStat.auth=dataP.data.auth;
            if (wsStat.auth) { 
              wasAuthed=true;
              autoReconnectAttempt=0; 
              /*window.addEventListener('beforeunload', function(event) {
                // Отправляем уведомление на сервер
                event.preventDefault();
                wsSend(`clientBeforeUnload,1`);
              });*/             
              wsStat.keyAuth=dataP.data.key;
              //ключ для скачивания файлов (/files) - в cookie: ставится до resolveInit, то есть раньше,
              //чем после входа/восстановления сессии отрисуются картинки и видео
              setFilesKeyCookie(dataP.data.key);
              wsStat.user=dataP.data.user;
              loadMethods(dataP);
              //console.log('apiStr',apiStr);
              resolveInit(wsStat);
            }
            else {
              wsStat.message=dataP.data.message;
              wsStat.invalidSession=((pwd===true) && (wsStat.message==='srv.wrongLoginPwd'));
              if ((wsStat.invalidSession) && (wsThis.readyState===WebSocket.CLOSED)) {
                revokeLocalSessionAndReload();
              }
              if (dataP.data.twoFactorStep===true) {
                //двухфакторная аутентификация: сервер не закрывает сокет (закрытие могло бы опередить этот ответ) -
                //закрываем сами, сняв обработчики: wsStat общий и со следующим подключением (ввод кода)
                wsStat.twoFactor=(!!dataP.data.twoFactor)?dataP.data.twoFactor:undefined;
                wsStat.twoFactorExpired=(dataP.data.twoFactorExpired===true);
                wsStat.connect=false;
                wsThis.onclose=null;
                wsThis.onerror=null;
                wsThis.onmessage=null;
                wsThis.close();
              }
              resolveInit(wsStat);
            }
          }
          else if (type==='methodRes') {
            if (resDecode===undefined) {
              throw 'no valid protocol for methodRes';
            }
            const id=eventData;
            if (!!resolveObj[id]) {
              const resolveOne=resolveObj[id].resolve;
              delete resolveObj[id];
              resolveOne(resDecode.data.data);
            }
          }          
          else if (type==='methodFront') {
            tekIndexZ=eventData.indexOf(',');
            let id=eventData.substring(0,tekIndexZ);
            eventData=eventData.substring(tekIndexZ+1);
            tekIndexZ=eventData.indexOf(',');
            const methodName=eventData.substring(0,tekIndexZ);
            eventData=eventData.substring(tekIndexZ+1);
            const params=JSON.parse(eventData);
            let res={};            
            if (methodName==='sessionHash') {
              if ((wsClient===wsThis) && (wsStat.user) && (typeof params.hash==='string')) {
                wsStat.user.hash=params.hash;
              }
            }
            else if (methodName==='webRtcNewProduce') {
              const vc=vcThis;
              if ((typeof vc==='object') && (vc.hasOwnProperty('className')) && (vc.className==='VideoChat') && (!vc._closed) && (vc.state.device) && (vc.state.recvTransport)) {
                try {
                  // Запрашиваем у сервера данные для потребления
                  const newProducer=params;
                  console.log('[webrtc] новый поток участника',newProducer.user?.id,newProducer.user?.fio,newProducer.kind);
                  api.webRtc({
                    type: 'consumeNew',
                    rtpCapabilities: vc.state.device.rtpCapabilities,
                    producerId:newProducer.producerId
                    //camIds:[],
                  }).then(async (res5)=>{
                    if (vc._closed) {
                      return;
                    }
                    if (res5?.type === 'consumerNewCreated') {                                        
                      // Создаем Consumer на клиенте
                      const consumer = await vc.state.recvTransport.consume({
                        id: res5.consumerRes.id,
                        producerId: res5.consumerRes.producerId,
                        kind: res5.consumerRes.kind,
                        rtpParameters: res5.consumerRes.rtpParameters,
                        type: res5.consumerRes.type,
                      });
                      consumer.on('producerclose',async () => {
                        consumer.close();
                        delete vc.state.consumers[newProducer.user.id][res5.consumerRes.kind];
                        if (res5.consumerRes.kind==='audio') {
                          setRemoteMuted(vc,newProducer.user.id);
                        }
                        if (Object.keys(vc.state.consumers[newProducer.user.id]).length>0) {
                          await reCreateStream(newProducer.user);
                        }
                        else {
                          // Удаляем поток из отображения                  
                          vc.setState((prevState)=>{
                            const newRemoteStreams={...prevState.remoteStreams};
                            delete newRemoteStreams[newProducer.user.id];
                            return {remoteStreams:newRemoteStreams}
                          });
                        }
                      });
                      console.log('consumer',consumer);
                      if (!vc.state.consumers.hasOwnProperty(newProducer.user.id)) {
                        vc.state.consumers[newProducer.user.id]={};
                      }
                      vc.state.consumers[newProducer.user.id][newProducer.kind]=consumer;
                      if (newProducer.kind==='audio') {
                        //микрофон участника мог быть выключен сразу (например, при смене микрофона в выключенном состоянии)
                        setRemoteMuted(vc,newProducer.user.id,res5.consumerRes.producerPaused===true,newProducer.producerId);
                      }
                      await reCreateStream(newProducer.user);
                    } else {
                      console.error('Ошибка при создании Consumer:', res5);
                    }
                  }).catch((error)=>{
                    console.error('Ошибка при потреблении медиа:', error);
                  });                            
                } catch (error) {
                  console.error('Ошибка при потреблении медиа:', error);
                }  
              }
            }
            else if (methodName==='webRtcVideoCodec') {
              //в комнату вошёл участник без VP9 - вся комната переходит на запасной VP8
              const vc=vcThis;
              if ((typeof vc==='object') && (vc!==null) && (vc.className==='VideoChat') && (!vc._closed)) {
                setRoomVideoCodec(vc,params.mimeType);
              }
            }
            else if (methodName==='webRtcProducerState') {
              //участник выключил/включил микрофон - показать/убрать значок на его плитке
              const vc=vcThis;
              if ((typeof vc==='object') && (vc!==null) && (vc.className==='VideoChat') && (!vc._closed) && (params.kind==='audio')) {
                if (typeof vc._micNotified!=='object') {
                  vc._micNotified={};
                }
                vc._micNotified[params.producerId]=(params.paused===true);
                const consumer=vc.state.consumers?.[params.userId]?.audio;
                //уведомление по старому (уже закрытому) потоку участника не учитываем
                if ((!consumer) || (consumer.producerId===params.producerId)) {
                  setRemoteMuted(vc,params.userId,params.paused===true);
                }
              }
            }
            else if (methodName==='webRtcProduceDel') {
              if ((typeof vcThis==='object') && (vcThis!==null) && (!vcThis._closed) && (vcThis.hasOwnProperty('className')) && (vcThis.className==='VideoChat')) {
                const consumerToClose = vcThis.state.consumers[params.userId]?.[params.kind];
                if ((consumerToClose) && (consumerToClose.producerId===params.producerId)) {
                  // Закрываем Consumer
                  consumerToClose.close();
                  delete vcThis.state.consumers[params.userId][params.kind];
                  if (params.kind==='audio') {
                    //звука от участника больше нет - значок выключенного микрофона убираем
                    setRemoteMuted(vcThis,params.userId);
                  }
                  if (Object.keys(vcThis.state.consumers[params.userId]).length>0) {
                    console.log('reCreateStream');
                    await reCreateStream(vcThis.state.remoteStreams[params.userId]?.user);                                    
                  }
                  else {
                    // Удаляем поток из отображения  
                    console.log('delStream');
                    const idTrue=id;
                    id='1';                
                    vcThis.setState(
                      (prevState)=>{
                        const newRemoteStreams={...prevState.remoteStreams};
                        delete newRemoteStreams[params.userId];
                        return {remoteStreams:newRemoteStreams}
                      },
                      ()=>{
                        res={producerId:consumerToClose.producerId}
                        wsSend(`methodFrontRes,${idTrue},${JSON.stringify(res)}`)
                      }
                    );
                  }                
                }
              }   
            }
            else if (methodName.startsWith('videoCall')) {
              //сигналы звонков (videoCallIncoming, videoCallState, videoCallStop) - обработчики регистрируются через setCallbackWs
              if (!!callbacksWs[methodName]) {
                try {
                  callbacksWs[methodName](params);
                } catch (err) {
                  console.log(err);
                }
              }
            }
            else if (methodName==='chatBroadcastMsg') {
              setChatBroadcastMsg(params);
            }
            else if (methodName==='chatBroadcastMsgsDel') {
              setChatBroadcastMsgsDel(params);
            }
            else if (methodName==='chatBroadcastMsgReact') {
              if ((typeof componentThis==='object') && (componentThis!==null) && (!componentThis._unmounted)
                  && (componentThis.className==='TableAPI')
                  && ((!params?.groupId) || (isActiveChatTable(componentThis,params.groupId)))
                  && (Array.isArray(componentThis.state?.rows))) {
                const rowsNew=[...componentThis.state.rows];
                let updated=false;
                for (let index=0; index<rowsNew.length; index++) {
                  const el=rowsNew[index];
                  if (el?.id===params.id) {
                    const prevReacts=((typeof el.reacts==='object') && (el.reacts!==null))?el.reacts:{},
                          prevList=(Array.isArray(prevReacts[params.react]))?[...prevReacts[params.react]]:[],
                          indE=prevList.indexOf(params.autorId);
                    if (indE>-1) {
                      prevList.splice(indE,1);
                    }
                    else {
                      prevList.push(params.autorId);
                    }
                    const elNew={
                      ...el,
                      reacts:{...prevReacts,[params.react]:prevList},
                      _timestamp:Date.now()
                    };
                    rowsNew[index]=elNew;
                    updated=true;
                    break;
                  }
                }
                if (updated) {
                  componentThis.setState({rows:rowsNew});
                }
              }  
            }
            else if (methodName==='chatBroadcastGroupMemberAdminAgreement') {
              const pGroupId=params.groupId;
              if ((componentThis?.className==='TableAPI') && (componentThis.props?.obj?.paramGroup?.groupId===pGroupId)) {
                setСhatBroadcastGroupMemberAdminAgreement(params,componentThis);
              }      
            }
            else if (chatBroadcastCallbackNames.has(methodName)) {
              if (!!callbacksWs[methodName]) {
                try {
                  callbacksWs[methodName](params);
                } catch (err) {
                  console.log(err);
                }
              }
            }
            else {
              console.log('Неизвестное событие сервера',methodName);
            }
            if (id!=='1') {
              wsSend(`methodFrontRes,${id},${JSON.stringify(res)}`)
            }
          }          
        }
      } catch (err) {
        console.log('try wsServer err msg: ', err);
      }
    }

    wsClient.onclose = function(event) {
        if (event.wasClean) {
            console.log('Соединение закрыто чисто');
        } else {
            console.log('Обрыв соединения'); // например, "убит" процесс сервера
        }
        console.log('Код: ' + event.code + ' причина: ' + event.reason);
        resolvePendingFalse(wsThis);
        //состояние меняем, только если это всё ещё текущее соединение
        if (wsClient===wsThis) {
          wsCloseCurrent=null;
          wsStat.connect=false;
          if (!gotAuthRes) {
            wsStat.message=event.reason;
          }
          if (!manualWsClose) {
            if (typeof callbacksWs['videoCallWsClosed']==='function') {
              try {
                callbacksWs['videoCallWsClosed']();
              } catch (err) {
                console.log(err);
              }
            }
            if ((event.reason==='Auth revoked') && (wsStat.keyAuth) && (localStorage.getItem('keyAuth')===wsStat.keyAuth)) {
              revokeLocalSessionAndReload();
            }
            else if (((wasAuthed) || (pwd===true)) && (localStorage.getItem('keyAuth')!==null)) {
              if ((wsStat.invalidSession) && (localStorage.getItem('keyAuth')===login)) {
                revokeLocalSessionAndReload();
              }
              else {
                scheduleAutoReconnect();
              }
            }
          }
        }
        resolveInit(wsStat);
    };

    wsClient.onerror = function(error) {
        console.log("Ошибка " + error.message);
        if (wsClient===wsThis) {
          wsStat.connect=false;
        }
        resolveInit(wsStat);
    };

    //ответы и авторизация - в то соединение, через которое пришёл запрос
    const wsSend = (data)=> {
      wsThis.send(data);
    }
  });
}

//Выход не открывает соединение и отменяет уже начатое восстановление.
const beginLogout=()=>{
    manualWsClose=true;
    clearAutoReconnect();
    return ((wsStat.auth) && (wsStat.connect) && (wsClient?.readyState===WebSocket.OPEN) && (reconnectPromise===null));
}

const wsClose=()=>{
    manualWsClose=true;
    clearAutoReconnect();
    if (!!wsClient) {
      wsClient.close();
    }
}

function setWsStat(wsStatIn) {
  //wsStat=wsStatIn;
  //заглушка
  alert('Заглушка');
}

export {
  init,
  beginLogout,
  wsClose,
  api,
  apiStr,
  setCam,
  delCam,
  setComponentThis,
  clearComponentThis,
  isActiveChatTable,
  mergeChatRows,
  waitApiMethod,
  loadMethods,
  setWsStat,
  setCallbackWs,
  setChatBroadcastMsg,
  setChatBroadcastMsgsDel,
  setСhatBroadcastGroupMemberAdminAgreement,
  setNewMsgContacts,
  sendPwaPush,
  delCallbackWs,
  leaveCam,
  startScreenShare,
  getScreenStream,
  stopScreenShare,
  startCamera,
  stopCamera,
  toggleLocalTrack,
  isScreenShareSupported,
  applyMediaSettings,
  setMicEnabled,
  applyCallControl
};
