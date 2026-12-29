const WebSocket = require('ws'),
      //лимит размера кадра: 1 МиБ для браузеров/внешних клиентов (/api), 32 МиБ для внутреннего шлюза l2 (/gateway)
      wss= new WebSocket.Server({ noServer: true, maxPayload: 1024 * 1024 }),
      wssGateway= new WebSocket.Server({ noServer: true, maxPayload: 32 * 1024 * 1024 }),
      configs=require('../configs/configs.js'),
      common=require('./common.js'),
      //srvMsg - не msg: в файле есть локальные переменные msg (в т.ч. в switch без {}), перекрытие = ReferenceError
      {msg:srvMsg,pushTxt}=common,
      redis=require('./redis.js'),
      {sendPushNotification}=require('./pwaPush.js'),
      { performance } = require('perf_hooks'),
      randomBytes=require('crypto').randomBytes,
      relay=require('./apiRelay.js'),
      { encode, decode }=require('msgpackr'),
      lengthDopKey=8,
      timeForRecover=10800;//время на восстановление, секунд (3 часа)

//setPriority(process.pid, -20); // -20 это максимальный приоритет на Unix-системах      

const api={},
      apiStr={},
      apiStrServer={},
      apiStrClient={},
      apiStrKeys={},
      resolveObj={},
      resolveClientObj={},
      resolveBalanceObj={},
      socketsObj={},
      moduleByApiname={};
let prLoadApi=false;

//медиа (mediasoup: транспорты, продюсеры, консумеры) - в отдельном процессе media (services/media.js);
//здесь - вебсокеты и логика звонков, медиазапросы браузеров передаются в media по apiRelay,
//а media шлёт уведомления браузерам через relayApi (ниже) по номеру сокета wsf.sid
const mediaPeer=relay.connect('media'),
      media=mediaPeer.api;

//медиакомната общего видеочата (постоянная) - её ключ в media; комнаты звонков - rooms[callId].mediaKey
const lengthKeyForRoom=16,
      idForVCRoomTest=performance.now()+randomBytes(lengthKeyForRoom).toString('hex'),
      rooms={};//только звонки: callId -> комната (newCallRoom)
let mediaRoomSeq=0;

//все сокеты браузеров по номеру (адрес уведомлений от media)
const socketsBySid=new Map();
let socketSeq=0;

// У нескольких узлов одного модуля выбираем соединение с наименьшей очередью.
const getConBalance=async (moduleName,id,waitForConnection)=>{
  const connections=socketsObj[moduleName];
  if (!connections) {
    return false;
  }
  let keys=Object.keys(connections);
  if (waitForConnection) {
    for (let i=0;(keys.length===0) && (i<timeForRecover);i++) {
      await new Promise(resolve=>setTimeout(resolve,1000));
      keys=Object.keys(connections);
    }
  }
  if (keys.length===0) {
    return false;
  }
  if (keys.length===1) {
    return {connect:connections[keys[0]],id:keys[0]};
  }
  return new Promise((resolve)=>{
    resolveBalanceObj[id]={
      resolve,
      countAll:keys.length,
      tekCount:0,
      res:Infinity,
      time:performance.now()
    };
    for (const key of keys) {
      connections[key].send(`getQueueLength,${id}`);
    }
  });
};

// Отменяемые вызовы (формы входа) не ставим в очередь до переподключения l2.
// Сигнал прерывает как выбор узла, так и ожидание ответа уже выбранного узла.
const callL2=async (method,args,signal)=>{
  const target=moduleByApiname[method];
  if ((!target) || (signal?.aborted)) {
    return false;
  }
  const id=performance.now()+randomBytes(lengthDopKey).toString('hex');
  if ((resolveObj[id]) || (resolveBalanceObj[id])) {
    console.error('Error generate id for resolve method - double');
    return false;
  }
  const cancel=()=>{
    resolveBalanceObj[id]?.resolve(false);
    resolveObj[id]?.resolve(false);
  };
  signal?.addEventListener('abort',cancel,{once:true});
  try {
    const res=await getConBalance(target.moduleName,id,!signal);
    if ((signal?.aborted) || (res?.connect?.readyState!==WebSocket.OPEN)) {
      return false;
    }
    return await new Promise((resolve)=>{
      resolveObj[id]={resolve,time:performance.now()};
      res.connect.send(`method,${target.nameMethod},${id},${JSON.stringify(args)}`,(err)=>{
        if (err) {
          resolve(false);
        }
      });
    });
  } catch (err) {
    console.error(`Error run method ${method}`,err);
    return false;
  } finally {
    signal?.removeEventListener('abort',cancel);
    delete resolveBalanceObj[id];
    delete resolveObj[id];
  }
};

const isBinBuf=(v)=>((Buffer.isBuffer(v)) || (v instanceof Uint8Array));

function packMessageMP(header, binaryData) {
  // 1. Сериализуем заголовок
  var headerBuffer = Buffer.from(header);  
  // 2. Создаем общий буфер
  var totalLength = 4 + headerBuffer.length + binaryData.length;
  var buffer = Buffer.alloc(totalLength);
  // 3. Записываем длину заголовка (4 байта)
  buffer.writeUInt32BE(headerBuffer.length, 0);
  // 4. Копируем данные
  headerBuffer.copy(buffer, 4);
  buffer.set(binaryData,4+headerBuffer.length);
  return buffer;
}

function unpackMessageMP(buffer) {
  // 1. Читаем длину заголовка
  var headerLength = buffer.readUInt32BE(0);  
  // 2. Извлекаем заголовок
  var header = buffer.toString('utf8', 4, 4 + headerLength);  
  // 3. Извлекаем бинарные данные
  var dataMP = buffer.subarray(4 + headerLength);
  return {header,dataMP};
}

const keysSockets={},//соответствие сокета ключу (чтобы иметь возможность обратной связи)
      socketKeyByUserId={},//соответствие ключа сокета и идентификатора пользователя (раздаем сообщения чата)
                           //храним массив чтобы иметь возможность подключения с нескольких устройств
      keysSocketsEsp32={},//соответствие ключей для есп32 по его ID
      keysIdsForEsp32SensorWSout={},//объект для трансляции значений датчика на другие есп32
      esp32Obj={};//признаки Esp32

//несколько вкладок одного браузера входят с одним keyAuth (localStorage общий): keysSockets[ключ] - последний сокет,
//здесь - все сокеты ключа, чтобы закрытие одной вкладки не отрезало остальные от уведомлений
const socketsByKey={};

//сокет вошёл по ключу key - закрепить ключ за ним
const addKeySocket=(key,wsfIn)=>{
  if (!socketsByKey[key]) {
    socketsByKey[key]=new Set();
  }
  socketsByKey[key].add(wsfIn);
  keysSockets[key]=wsfIn;
}

//сокет ключа key закрыт: если ключ закреплён за ним - передать последнему открытому сокету с тем же ключом
const removeKeySocket=(key,wsfIn)=>{
  const set=socketsByKey[key];
  if (set) {
    set.delete(wsfIn);
    if (set.size===0) {
      delete socketsByKey[key];
    }
  }
  if (keysSockets[key]===wsfIn) {
    const next=(set)?[...set].reverse().find(s=>s.readyState===WebSocket.OPEN):undefined;
    if (next) {
      keysSockets[key]=next;
    }
    else {
      delete keysSockets[key];
    }
  }
}

//все сокеты ключа (несколько вкладок) или закреплённый за ключом
const socketsOfKey=(key)=>{
  const set=socketsByKey[key];
  if ((set) && (set.size>0)) {
    return [...set];
  }
  return (keysSockets[key])?[keysSockets[key]]:[];
}

//остался ли у ключа другой открытый сокет (другая вкладка с тем же keyAuth)
const keyHasOtherOpenSocket=(key,wsfIn)=>socketsOfKey(key).some(s=>((s!==wsfIn) && (s.readyState===WebSocket.OPEN)));

//служебные методы l2 - их вызывает только сам l1 (вход, рассылки чата, проверки доступа к файлам, регистрация через /auth/gen):
//их ответы содержат чужие ключи сессий (key_socket), push-подписки и хэши пользователей, часть из них не проверяет
//пользователя или капчу. Браузеру они не отдаются (authRes.methods) и не выполняются (method/methodUnidirectional).
//Новый служебный метод l2: имя с окончанием B1 (с проверкой b1Key) или добавить сюда
const browserDeniedMethods=new Set([
  'auth.set',
  'auth.setClient',
  'auth.offUsers',
  'auth.offAuthUsers',
  'auth.updRedisKeyTTL',
  'auth.getCaptcha',
  'auth.remPwd',
  'chat.setMsgTxt',
  'chat.setMsgReact',
  'chat.delMsgs',
  'chat.forwardMsgs',
  'chat.contactAdd',
  'chat.contactAgreement',
  'chat.contactDel',
  'chat.groupMemberAdd',
  'chat.groupMemberAgreement',
  'chat.groupMemberAdminAgreement',
  'chat.groupMemberDel',
  'chat.groupAdminAdd',
  'chat.groupAdminAgreement',
  'chat.groupAdminDel',
  'chat.getGroupMembersCall',
  'chat.getRoomByKey',
  'chat.checkAccessPhoto',
  'chat.checkMember',
  'chat.registerUpload',
  'chat.getGroupExists',
  'chat.getMsgForMedia',
  'chat.setPhotoUser',
  'chat.setPhotoGroup',
  'forms.admin.users.regenAuthCode',
  'forms.admin.users.activationCodeConfirm',
  //запреты аудио/видео чата - только через webRtc callBanSet/callBansClear: l1 сразу применяет их к идущим звонкам
  'forms.admin.users.callBanSet',
  'forms.admin.users.callBansClear'
]);
const isBrowserMethod=(method)=>((typeof method==='string') && (!method.endsWith('B1')) && (!browserDeniedMethods.has(method)));

//---------- аудио/видео звонки между пользователями чата ----------
//для каждого звонка создается своя комната в rooms (rooms[callId].isCall===true);
//идентификатор комнаты (callId) - ключ личной комнаты создателя (rep_users.room_key), по нему же работает ссылка #/room/<ключ>
//создатель - организатор: принимает/отклоняет вошедших по ссылке, передаёт роль, выключает потоки участников, исключает
const callNoAnswerTimeout=60000,//время ожидания ответа на звонок, мс
      callForceClearTimeout=15000,//время до принудительной очистки комнаты завершенного звонка, мс
      callJoinPendingTimeout=120000,//ожидание решения организатора по запросу на вход по ссылке, мс
      roomBanHourSec=3600,//временная блокировка "на 1 час", сек
      roomBanCallSec=43200;//страховочный срок блокировки "до конца звонка" (ключ удаляется при завершении звонка), сек

//временные блокировки входа в комнату (redis): на час - по владельцу комнаты, до конца звонка - по звонку
const roomBanKeyHour=(ownerId,userId)=>`roomBanH_${ownerId}_${userId}`,
      roomBanKeyCall=(callId,userId)=>`roomBanC_${callId}_${userId}`;

//отправка уведомления на фронт без ожидания ответа (аналог getMethodFront с noResolve=true)
const sendFrontNoResolve=(wsfIn,nameMethod,params)=>{
  try {
    wsfIn.send(`methodFront,1,${nameMethod},${JSON.stringify(params)}`);
    return true;
  } catch (err) {
    return false;
  }
}

//отправка уведомления во все сокеты пользователя (пользователь может быть подключен с нескольких устройств и вкладок);
//except - ключ (строка: все сокеты этого ключа) или сам сокет (только он) не получают уведомление;
//возвращает число открытых сокетов, которым отправлено
const sendFrontToUser=(userId,nameMethod,params,except)=>{
  let cnt=0;
  const sent=new Set();
  for (const key of (socketKeyByUserId[userId] || [])) {
    if ((typeof except==='string') && (key===except)) {
      continue;
    }
    for (const s of socketsOfKey(key)) {
      //в ключе могут повторяться вкладки; закрытым сокетам отправлять бессмысленно (send не бросает исключение)
      if ((s===except) || (sent.has(s)) || (s.readyState!==WebSocket.OPEN)) {
        continue;
      }
      sent.add(s);
      if (sendFrontNoResolve(s,nameMethod,params)) {
        ++cnt;
      }
    }
  }
  return cnt;
}

//---------- доступность пользователя (онлайн/офлайн) для его личных контактов ----------
//онлайн - есть хотя бы один открытый авторизованный сокет (socketKeyByUserId: все сессии и вкладки пользователя).
//Контактам уходит только смена общего состояния: первое подключение и закрытие последнего сокета;
//закрытие одной из нескольких сессий/вкладок (или вход ещё в одну) ничего не рассылает
const presenceSent=new Map(),//userId -> последнее разосланное контактам состояние (true - онлайн, false - офлайн)
      presenceQueue=new Map(),//userId -> цепочка рассылок: по пользователю строго по очереди (быстрое переподключение без гонок)
      presenceTimeout=10000,//ожидание l2 в рассылке, мс (сами вызовы l2 таймаута не имеют, а зависание остановило бы очередь)
      presenceOfflineDelay=3000;//сглаживание: "офлайн" рассылается, только если пользователь не вернулся за это время, мс
                                //(перезагрузка страницы, кратковременный обрыв - контакты не видят "офлайн -> онлайн")

const userIsOnline=(userId)=>socketKeyByUserId.hasOwnProperty(userId);

//promise с ограничением времени ожидания (по истечении - fallback)
const withTimeout=(promise,ms,fallback)=>{
  let timer;
  return Promise.race([
    Promise.resolve(promise).finally(()=>clearTimeout(timer)),
    new Promise((resolve)=>{
      timer=setTimeout(()=>resolve(fallback),ms);
    })
  ]);
}

//вход: ответ l2 (auth.set/set2faB1/restoreB1) ждём не дольше authTimeout мс - проверка пароля в домене (LDAP) занимает до ~35 с,
//а пока l2 нет, вызов ждёт его подключения часами (getConBalance)
const authTimeout=60000,
      authUnavailableTxt='srv.authUnavailable',
      //срок действия одноразового криптографического запроса восстановления сессии, мс
      authChallengeTtlMs=30000,
      authChallengeMaxPerSocket=5;

//каноническая строка подписи одноразового запроса (совпадает с backend_l2/forApi/sessionCrypto.js и frontend/src/sessionKey.js)
const buildRestoreChallengePayload=({keyAuth,connId,nonce,ts,exp})=>
  `flow-ra-session-restore:v1\n${keyAuth}\n${connId}\n${nonce}\n${ts}\n${exp}`;

const cleanUserAgent=(ua)=>((typeof ua==='string')?(ua.trim().replace(/[\r\n\t]+/g,' ').substring(0,300) || null):null);
//причина закрытия WebSocket - не больше 123 байт UTF-8 (по-русски ~60 символов), иначе ws.close бросает RangeError:
//в socDestroy (async, вызывается без await) это был необработанный отказ - он завершал весь процесс main.
//Обрезаем по границе символа; полный текст клиент получает в authRes
const wsCloseReasonMax=123;
const wsCloseReason=(reason)=>{
  const chars=Array.from(String(reason));
  while ((chars.length>0) && (Buffer.byteLength(chars.join(''))>wsCloseReasonMax)) {
    chars.pop();
  }
  return chars.join('');
}

//данные ответа l2 на вход или null: l2 не ответил (false), ответ с ошибкой ({error}) или не объект
const decodeAuthRes=(res)=>{
  try {
    const data=decode(res)?.data;
    return ((typeof data==='object') && (data!==null))?data:null;
  } catch (err) {
    return null;
  }
}

//разослать личным контактам текущее состояние пользователя, если они его ещё не знают;
//waitFor - запись состояния сессии в БД (дожидаемся: chat.getContacts у контакта после события вернёт то же)
const syncContactPresence=(userIdIn,waitFor)=>{
  const userId=+userIdIn;
  if ((!Number.isInteger(userId)) || (userId<=0)) {
    return Promise.resolve();
  }
  //контакты уже знают текущее состояние (неизвестно - рассылаем: в т.ч. офлайн тем, кто мог загрузить онлайн из устаревшей записи БД)
  const isKnown=()=>(presenceSent.get(userId)===userIsOnline(userId));
  const run=(presenceQueue.get(userId) || Promise.resolve()).then(async ()=>{
    if (waitFor) {
      await withTimeout(waitFor,presenceTimeout);
    }
    if ((!isKnown()) && (!userIsOnline(userId))) {
      //ушёл в офлайн - ждём возможного возвращения (переподключение поставит свою рассылку в очередь после этой,
      //и обе пропустятся: контакты уже знают "онлайн")
      await new Promise((resolve)=>setTimeout(resolve,presenceOfflineDelay));
    }
    if ((isKnown()) || (typeof api.chat?.getContactIdsB1!=='function')) {
      return;
    }
    const res=await withTimeout(api.chat.getContactIdsB1(userId,redis.getB1Key()),presenceTimeout,false);
    const resObj=(res)?decode(res).data:undefined;
    if (!Array.isArray(resObj?.userIds)) {
      console.log('syncContactPresence: нет списка контактов',userId,resObj);
      return;
    }
    //за время запроса состояние могло измениться - рассылаем актуальное (следующая рассылка в очереди его уже не повторит)
    if (isKnown()) {
      return;
    }
    const online=userIsOnline(userId);
    presenceSent.set(userId,online);
    for (const contactId of resObj.userIds) {
      sendFrontToUser(contactId,'chatBroadcastContactPresence',{userId,online});
    }
  }).catch((err)=>console.log('syncContactPresence err',err));
  presenceQueue.set(userId,run);
  run.then(()=>{
    if (presenceQueue.get(userId)===run) {
      presenceQueue.delete(userId);
    }
  });
  return run;
}

//уведомление на фронт с ожиданием ответа (methodFrontRes) не дольше timeout мс:
//ответ клиента (строка), 'timeout' или false (сокет закрыт)
const askFront=(wsfIn,nameMethod,params,timeout)=>new Promise((resolve)=>{
  if ((!wsfIn) || (wsfIn.readyState!==WebSocket.OPEN)) {
    resolve(false);
    return;
  }
  const id=performance.now()+randomBytes(lengthDopKey).toString('hex'),
        timer=setTimeout(()=>{
          delete resolveObj[id];
          resolve('timeout');
        },timeout);
  resolveObj[id]={
    time:performance.now(),
    resolve:(res)=>{
      clearTimeout(timer);
      resolve(res);
    }
  };
  try {
    wsfIn.send(`methodFront,${id},${nameMethod},${JSON.stringify(params)}`);
  } catch (err) {
    clearTimeout(timer);
    delete resolveObj[id];
    resolve(false);
  }
});

//методы main для процесса media (apiRelay, см. index.js): уведомления браузерам по номерам сокетов
const relayApi={
  l1:{
    //без ответа; сообщение сериализуется один раз на всех получателей
    frontSend:(sids,nameMethod,params)=>{
      const msg=`methodFront,1,${nameMethod},${JSON.stringify(params)}`;
      for (const sid of ((Array.isArray(sids))?sids:[])) {
        const s=socketsBySid.get(sid);
        if ((s) && (s.readyState===WebSocket.OPEN)) {
          try {
            s.send(msg);
          } catch (err) {}
        }
      }
      return true;
    },
    //с ожиданием ответов всех получателей (не дольше timeout мс), ответы - в порядке sids
    frontAsk:(sids,nameMethod,params,timeout)=>Promise.all(((Array.isArray(sids))?sids:[])
      .map((sid)=>askFront(socketsBySid.get(sid),nameMethod,params,Math.min(Math.max(+timeout || 0,0),60000))))
  }
};

//процесс media перезапущен (упал): медиа всех звонков потеряно - звонки завершаются
mediaPeer.onClose(()=>{
  for (const callId in rooms) {
    endCall(callId,'mediaError');
  }
});

//новая комната звонка; initiator - создатель {id,fio}: он же владелец ключа комнаты и организатор
const newCallRoom=(callId,initiator,params)=>({
  begDate:new Date(),
  isCall:true,
  ended:false,
  callId,
  //ключ медиакомнаты в media - свой у каждого звонка (callId переиспользуется: запоздалое закрытие прежнего звонка
  //не должно закрыть медиа нового)
  mediaKey:`${callId}#${++mediaRoomSeq}`,
  groupId:null,
  groupType:0,
  groupName:'',
  video:true,
  screen:false,
  initiator,
  ownerId:initiator.id,//владелец ключа комнаты (постоянные блокировки и блокировки "на час" - по нему)
  organizerId:initiator.id,//организатор звонка (может передать роль другому участнику)
  openRoom:false,//личная комната открыта владельцем по ссылке: живёт, пока в ней есть хоть один участник
  invited:{},//userId: ringing|accepted|rejected|noAnswer|offline|kicked
  accepted:{[initiator.id]:true},//userId: true - в звонке, false - вышел
  users:{[initiator.id]:initiator},//userId: {id,fio} - все, кого звали в звонок (для списка участников)
  inviteTimers:{},//userId: таймер ожидания ответа приглашённых во время звонка (callInvite)
  pending:{},//userId: {id,fio,time,timer} - вошедшие по ссылке, ждут решения организатора
  joinSeq:{[initiator.id]:1},//порядок входа - для передачи роли организатора при его выходе
  seq:1,
  permBans:new Set(),//постоянные блокировки (из БД) - userId строкой
  callBans:new Set(),//блокировки "до конца звонка" (ключи в redis удаляются при завершении)
  forcedOff:{},//userId: {audio,video} - потоки, выключенные организатором (только их организатор может включить обратно)
  chat:[],//текстовый чат звонка [{id,userId,fio,text,time,edited}] - только в памяти, удаляется вместе с комнатой
  chatSeq:0,
  ...params
});

const callChatMaxText=2000,//максимальная длина сообщения текстового чата звонка
      callChatMaxCount=500;//сколько последних сообщений хранить в комнате

//разослать участникам звонка событие текстового чата: {action:'add'|'edit',msg}
const sendCallChat=(room,payload)=>{
  for (const uid in room.accepted) {
    if (room.accepted[uid]===true) {
      sendFrontToUser(uid,'videoCallChat',{callId:room.callId,...payload});
    }
  }
}

//сведения о звонке для клиента (окно звонка)
const callInfoFor=(room)=>({
  callId:room.callId,
  groupId:room.groupId,
  groupType:room.groupType,
  groupName:room.groupName,
  video:room.video,
  screen:room.screen,
  from:room.initiator,
  ownerId:room.ownerId,
  organizerId:room.organizerId
});

//список участников для панели "Участники": в звонке и вызываемые; ожидающие одобрения - только организатору
const callRoomState=(room,forUserId)=>{
  const participants=[];
  for (const uid in room.users) {
    const state=(room.accepted[uid]===true)?'accepted':(room.invited[uid]==='ringing')?'ringing':null;
    if (state) {
      const fo=room.forcedOff?.[uid] || {};
      participants.push({
        ...room.users[uid],
        id:+uid,
        state,
        //выключено организатором - в меню организатора пункт "Включить"
        forcedOff:{audio:(fo.audio===true),video:(fo.video===true)},
        seq:room.joinSeq[uid] || Number.MAX_SAFE_INTEGER
      });
    }
  }
  participants.sort((a,b)=>(a.seq-b.seq));
  return {
    callId:room.callId,
    ownerId:room.ownerId,
    organizerId:room.organizerId,
    participants:participants.map(({seq,...p})=>p),
    pending:(+forUserId===room.organizerId)?Object.values(room.pending).map(p=>({id:p.id,fio:p.fio,time:p.time})):[]
  };
}

//разослать участникам звонка актуальный список (каждому - свой: ожидающих видит только организатор)
const sendCallRoomState=(room)=>{
  if ((!room) || (room.ended)) {
    return;
  }
  for (const uid in room.accepted) {
    if (room.accepted[uid]===true) {
      sendFrontToUser(uid,'videoCallRoom',callRoomState(room,uid));
    }
  }
}

//сообщить участникам звонка (кроме exceptUserId) о смене состояния пользователя
const sendCallState=(room,user,state,exceptUserId)=>{
  for (const uid in room.accepted) {
    if ((room.accepted[uid]===true) && (+uid!==+exceptUserId)) {
      sendFrontToUser(uid,'videoCallState',{callId:room.callId,userId:user.id,user,state});
    }
  }
}

//организатор вышел - роль переходит владельцу комнаты (если он в звонке), иначе тому, кто раньше вошёл
//возвращает true, если организатор сменился
const ensureOrganizer=(room)=>{
  if (room.accepted[room.organizerId]===true) {
    return false;
  }
  let next=null;
  if (room.accepted[room.ownerId]===true) {
    next=room.ownerId;
  }
  else {
    let best=Number.MAX_SAFE_INTEGER;
    for (const uid in room.accepted) {
      if ((room.accepted[uid]===true) && ((room.joinSeq[uid] || Number.MAX_SAFE_INTEGER)<=best)) {
        best=room.joinSeq[uid] || Number.MAX_SAFE_INTEGER;
        next=+uid;
      }
    }
  }
  if (next===null) {
    return false;
  }
  room.organizerId=next;
  return true;
}

//пользователь входит в звонок (принял вызов, одобрен организатором или имеет право войти по ссылке сразу)
const callMemberJoin=(room,user)=>{
  const uid=String(user.id);
  room.users[uid]={id:user.id,fio:user.fio};
  room.invited[uid]='accepted';
  room.accepted[uid]=true;
  room.joinSeq[uid]=++room.seq;
  //вошёл заново - потоки свежие, прежние отметки организатора не действуют
  if (room.forcedOff) {
    delete room.forcedOff[uid];
  }
  if (room.inviteTimers[uid]) {
    clearTimeout(room.inviteTimers[uid]);
    delete room.inviteTimers[uid];
  }
  if (room.pending[uid]) {
    clearTimeout(room.pending[uid].timer);
    delete room.pending[uid];
  }
  sendCallState(room,room.users[uid],'accepted',user.id);
  sendCallRoomState(room);
}

//одобрение организатором запроса на вход по ссылке
const approveCallJoin=(room,userId)=>{
  const p=room.pending[String(userId)];
  if (!p) {
    return false;
  }
  callMemberJoin(room,{id:p.id,fio:p.fio});
  sendFrontToUser(p.id,'videoCallJoinAnswer',{...callInfoFor(room),accepted:true,room:callRoomState(room,p.id)});
  return true;
}

//отказ во входе по ссылке (организатором или по истечении ожидания)
const rejectCallJoin=(room,userId,reason)=>{
  const p=room.pending[String(userId)];
  if (!p) {
    return false;
  }
  clearTimeout(p.timer);
  delete room.pending[String(userId)];
  sendFrontToUser(p.id,'videoCallStop',{callId:room.callId,reason});
  sendCallRoomState(room);
  return true;
}

//принудительно убрать участника из медиакомнаты (исключение организатором):
//его потоки закрываются, остальным участникам уходит удаление потоков (в media)
const removeCallMember=(room,userId)=>{
  mediaPeer.notify('removeMember',[room.mediaKey,+userId]);
}

//участник сам включил поток (снял паузу микрофона или заново запустил видео) - снимаем отметку "выключено организатором"
const clearForcedOff=(room,userId,kind)=>{
  const fo=room?.forcedOff?.[String(userId)];
  if ((!room?.isCall) || (room.ended) || (!fo) || (!fo[kind])) {
    return;
  }
  delete fo[kind];
  sendCallRoomState(room);
}

//поставить на паузу поток участника (организатор выключил микрофон/видео); media сообщает остальным
const pauseMemberProducer=async (room,userId,kind)=>(await media.pauseProducer(room.mediaKey,+userId,kind))===true;

//постоянные блокировки владельца комнаты (из БД)
const loadPermBans=async (ownerId)=>{
  const res=new Set();
  try {
    const resBans=decode(await api.chat.roomBansGetB1(+ownerId,redis.getB1Key())).data;
    if (resBans?.ok===true) {
      for (const id of resBans.userIds) {
        res.add(String(id));
      }
    }
    else {
      console.log('roomBansGetB1 err',resBans?.err);
    }
  } catch (err) {
    console.log('loadPermBans err',err);
  }
  return res;
}

//заблокирован ли вход пользователя в комнату: 'forever' | 'call' | 'hour' | null
const getRoomBan=async (room,userId)=>{
  const uid=String(userId);
  if (room.permBans.has(uid)) {
    return 'forever';
  }
  try {
    if (await redis.client.exists(roomBanKeyCall(room.callId,uid))) {
      return 'call';
    }
    if (await redis.client.exists(roomBanKeyHour(room.ownerId,uid))) {
      return 'hour';
    }
  } catch (err) {
    console.log('getRoomBan err',err);
  }
  return null;
}

const roomBanText={
  forever:'srv.roomBanForever',
  call:'srv.roomBanCall',
  hour:'srv.roomBanHour'
};

//исключить пользователя из звонка (организатором), ban: 'none' | 'hour' | 'call' | 'forever';
//reason - причина для исключённого (callsDisabled - администратор отключил ему аудио/видео чат)
const kickFromCall=async (room,userId,ban,byUser,reason='kicked')=>{
  const uid=String(userId),
        user=room.users[uid] || ((room.pending[uid])?{id:room.pending[uid].id,fio:room.pending[uid].fio}:{id:+uid});
  if (room.pending[uid]) {
    clearTimeout(room.pending[uid].timer);
    delete room.pending[uid];
  }
  if (room.inviteTimers[uid]) {
    clearTimeout(room.inviteTimers[uid]);
    delete room.inviteTimers[uid];
  }
  const wasActive=(room.accepted[uid]===true);
  if (room.accepted.hasOwnProperty(uid)) {
    room.accepted[uid]=false;
  }
  room.invited[uid]='kicked';
  removeCallMember(room,uid);
  if (ban==='hour') {
    await redis.client.set(roomBanKeyHour(room.ownerId,uid),'1',{EX:roomBanHourSec});
  }
  else if (ban==='call') {
    await redis.client.set(roomBanKeyCall(room.callId,uid),'1',{EX:roomBanCallSec});
    room.callBans.add(uid);
  }
  else if (ban==='forever') {
    room.permBans.add(uid);
    try {
      const resBan=decode(await api.chat.roomBanSetB1(+room.ownerId,+uid,+byUser.id,redis.getB1Key())).data;
      if (resBan?.ok!==true) {
        console.log('roomBanSetB1 err',resBan?.err);
      }
    } catch (err) {
      console.log('roomBanSetB1 err',err);
    }
  }
  sendFrontToUser(uid,'videoCallStop',{callId:room.callId,reason,ban:((ban==='hour') || (ban==='call') || (ban==='forever'))?ban:'none'});
  if (wasActive) {
    sendCallState(room,user,'kicked');
  }
  checkCallEnd(room.callId,'ended');
  sendCallRoomState(room);
}

//очистка медиа-ресурсов комнаты (в media, один раз); rooms[callId] удаляется, только если это та же комната
//(ключ комнаты постоянный - по нему мог уже начаться новый звонок; его медиа - под другим mediaKey)
const destroyCallRoom=(callId,room)=>{
  if (!room.mediaClosed) {
    room.mediaClosed=true;
    mediaPeer.notify('roomClose',[room.mediaKey]);
  }
  if (rooms[callId]===room) {
    delete rooms[callId];
  }
}

//завершение звонка для всех участников
const endCall=(callId,reason)=>{
  const room=rooms[callId];
  if ((!room) || (!room.isCall) || (room.ended)) {
    return false;
  }
  room.ended=true;
  clearTimeout(room.timer);
  for (const timer of Object.values(room.inviteTimers || {})) {
    clearTimeout(timer);
  }
  const usersIds=new Set([String(room.initiator.id),...Object.keys(room.invited),...Object.keys(room.accepted)]);
  for (const uid in (room.pending || {})) {
    clearTimeout(room.pending[uid].timer);
    usersIds.add(uid);
  }
  room.pending={};
  for (const userId of usersIds) {
    //исключённым уже отправлено videoCallStop при исключении
    if (room.invited[userId]!=='kicked') {
      sendFrontToUser(userId,'videoCallStop',{callId,reason});
    }
  }
  //блокировки "до конца звонка" больше не нужны
  for (const uid of (room.callBans || [])) {
    redis.client.del(roomBanKeyCall(callId,uid)).catch((err)=>console.log('del call ban err',err));
  }
  //участники сами выходят из комнаты по videoCallStop, здесь страховка
  setTimeout(()=>destroyCallRoom(callId,room),callForceClearTimeout);
  return true;
}

//проверка - нужно ли завершить звонок (остался один участник и никто больше не ждет ответа);
//личная комната, открытая владельцем по ссылке, живёт, пока в ней есть хоть один участник
const checkCallEnd=(callId,reason)=>{
  const room=rooms[callId];
  if ((!room) || (room.ended)) {
    return;
  }
  const active=Object.values(room.accepted).filter(v=>v===true).length,
        ringing=Object.values(room.invited).filter(v=>v==='ringing').length;
  if ((active===0) || ((active===1) && (ringing===0) && (!room.openRoom))) {
    endCall(callId,reason);
  }
}

//---------- запреты аудио/видео чата (администратор: форма администрирования, таблица chat_call_bans) ----------
const callBanTimeout=10000;//ожидание проверки в l2, мс

const callBanText={
  all:'srv.callBanAll',
  self:'srv.callBanSelf',
  group:'srv.callBanGroup',
  channel:'srv.callBanChannel',
  contact:'srv.callBanContact',
  members:'srv.callBanMembers'
};

//запреты для участников userIds в чате groupId (null - личная комната или общий видеочат): {all, group, users:Set(id)}.
//Проверить не удалось (l2 не ответил, метода ещё нет - l2 не перезапущен) - null, звонок не блокируется: запрет при выдаче
//сразу применяется к идущим звонкам (applyCallBan), а начать звонок без l2 всё равно нельзя
const getCallBans=async (userIds,groupId)=>{
  try {
    const fn=api.chat?.getCallBansB1;
    if (typeof fn!=='function') {
      console.log('getCallBansB1: метода нет в l2 - запреты аудио/видео чата не проверяются');
      return null;
    }
    const res=await withTimeout(fn({userIds:userIds.map(el=>+el),groupId:((groupId===null) || (groupId===undefined))?null:+groupId},redis.getB1Key()),callBanTimeout,null),
          data=(res)?decode(res).data:null;
    if ((data?.ok===true) && (Array.isArray(data.userIds))) {
      return {all:(data.all===true),group:(data.group===true),users:new Set(data.userIds.map(el=>+el))};
    }
    console.log('getCallBansB1 err',(res)?data?.err:'timeout');
  } catch (err) {
    console.log('getCallBans err',err);
  }
  return null;
}

//отказ в звонке по запретам: текст причины | null (можно)
const callBanReason=(bans,selfId,groupType)=>{
  if (!bans) {
    return null;
  }
  if (bans.all) {
    return callBanText.all;
  }
  if (bans.users.has(+selfId)) {
    return callBanText.self;
  }
  if (bans.group) {
    return (+groupType===3)?callBanText.channel:callBanText.group;
  }
  return null;
}

//новый запрет (webRtc callBanSet, ban {type,id}) - сразу для идущих звонков: запрет пользователя - исключение из его звонков
//(и снятие его вызовов и запросов на вход), запрет всех пользователей, группы/канала или всех групп/каналов - завершение звонков.
//Общий видеочат (/videochat) - только новые входы (getRouterRtpCapabilities). Ответ {ended, kicked}
const applyCallBan=async (ban)=>{
  const res={ended:0,kicked:0},
        type=+ban?.type,
        id=((ban?.id===null) || (ban?.id===undefined))?null:+ban.id;
  for (const [callId,room] of Object.entries(rooms)) {
    //комната могла смениться/завершиться, пока шли предыдущие исключения
    if ((!room?.isCall) || (room.ended) || (rooms[callId]!==room)) {
      continue;
    }
    if ((type===1) && (id!==null)) {
      const uid=String(id);
      if ((room.accepted[uid]===true) || (room.invited[uid]==='ringing') || (!!room.pending[uid])) {
        await kickFromCall(room,uid,'none',null,'callsDisabled');
        ++res.kicked;
      }
    }
    else if ((type===1) || ((id!==null) && (+room.groupId===id)) || ((id===null) && (+room.groupType===type))) {
      if (endCall(callId,'callsDisabled')) {
        ++res.ended;
      }
    }
  }
  return res;
}

const onWsConnection=async (wsf, request, socket)=> {

  //для корректного мониторинга обрыва соединений
  wsf.isAlive = true;  // Начальное состояние при подключении
  wsf.on('pong', function() {
    wsf.isAlive = true;  // Сброс при получении понга
  });
  //номер сокета - адрес уведомлений от процесса media
  wsf.sid=++socketSeq;
  socketsBySid.set(wsf.sid,wsf);

  const ip=common.getIP(request),
        //микросервис l2: /gateway напрямую из внутренней сети (настоящий адрес соединения, а не X-Forwarded-For)
        isGateway=((request.first==='gateway') && (common.isGatewayPeer(request))),
        //уникальный случайный идентификатор соединения для привязки одноразового запроса восстановления сессии
        connId=randomBytes(16).toString('hex'),
        userAgent=cleanUserAgent(request.headers?.['user-agent']);
  console.log(`New ${(isGateway)?'microclient':'user'}`,ip);

  //console.log('api',Array.from(api.keys()));
  let auth=false,
      authInProgress=false,
      socCleaned=false,
      pendingChallenge=null,
      challengeCount=0,
      wsfModuleName,
      keyFowGW,
      prNewModule,
      roomId,//комната сокета: callId звонка или idForVCRoomTest
      mediaRid,//её ключ в процессе media (у звонка - rooms[callId].mediaKey)
      mediaSocketClosed=false;//media уже знает о закрытии сокета
  //вход завершён успешно (во время проверки пароля/кода auth - ответ l2 с res=false, у шлюза - true)
  const isAuthed=()=>((typeof auth==='object') && (auth!==null) && (!!auth.res));
  const loadApi=(wsf,methods)=>{
    return new Promise((resolve) => {
      const runLoad=()=>{
        prLoadApi=true;
        //console.log('socketsObjKeys '+wsfModuleName,Object.keys(socketsObj));
        if (!socketsObj.hasOwnProperty(wsfModuleName)) {
          socketsObj[wsfModuleName]={};
          apiStrKeys[wsfModuleName]=[];
          prNewModule=true;
        }
        methods = methods.map(x => {
          const nameMethod=x;
          moduleByApiname[nameMethod]={
            moduleName:wsfModuleName,
            nameMethod:x
          };
          return nameMethod;
        });
        for (const method of methods) {
          const path=method.split('.');
          let i=0;
          const setApiTree=(apiIn,i)=>{
              if (i===(path.length-1)) {
                  apiIn[path[i]]=(...args)=>callL2(method,args);
                  apiStr[method]=apiIn[path[i]];
                  if (apiStrKeys[wsfModuleName].indexOf(method)<0)
                    apiStrKeys[wsfModuleName].push(method);
                  if (method.substring(0,7)==='client.') {
                    apiStrClient[method]=apiStr[method];
                  }
                  else {
                    apiStrServer[method]=apiStr[method];
                  }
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
        
        socketsObj[wsfModuleName][keyFowGW]=wsf;

        //раздаем всем наименования методов
        for (let key in socketsObj) {
          for (let key3 in socketsObj[key]) {
            socketsObj[key][key3].send(`apiUpdate,${JSON.stringify(Object.keys(apiStr))}`);
          }
        }

        prLoadApi=false;
      }
      if (!prLoadApi) {
          runLoad();
          resolve(true);
      }
      else {
        let tekCount=0;
        const timeout=1000,
              maxCount=100;
        let myIntLoad= setInterval(()=>{
          if (!prLoadApi) {
            clearInterval(myIntLoad);
            runLoad();
            resolve(true);
          }
          else {
            ++tekCount;
            if (tekCount>maxCount) {
              console.log('Limit off for loadApi '+wsfModuleName);
              process.exit(1);
            }
          }
        },timeout);
      }
    })
  }

  const messDefault=`auth,who is?`;
  //JSON.stringify({type:'auth',data:"who is?"});
  if (!isGateway) {
    wsf.send(messDefault);
    setTimeout(() => {
      if (auth===false) {
        socket.destroy();
      }
    }, 90000);
  }

  const socDestroy=async (flDestroy,flAuthDel, reason)=>{
    if (typeof flDestroy!=='boolean') {
      flDestroy=true;  
    }
    if (typeof flAuthDel!=='boolean') {
      flAuthDel=false;  
    }
    if (!!wsfModuleName) {
      if (socketsObj.hasOwnProperty(wsfModuleName)) {
        if (socketsObj[wsfModuleName].hasOwnProperty(keyFowGW)) {
          delete socketsObj[wsfModuleName][keyFowGW];
        }
      }      
      console.log(`Microserver disconnect ${wsfModuleName} (${keyFowGW})`);
      if (flDestroy) {
        try {
          socket.destroy();
        } catch (err) {
          //уже закрыт
        }
      }
    }
    else {
      if (!socCleaned) {
        socCleaned=true;
        if (wsf.hasOwnProperty('typeWs')) {
          if (wsf.typeWs==='esp32') {
            if ((isAuthed()) && (api.hasOwnProperty('esp32')) && (api.esp32.hasOwnProperty('sensorsValues')) && (api.esp32.sensorsValues.hasOwnProperty('sendEmailEsp32State'))) {        
              //ищем данные о есп32
              for (const key in esp32Obj) {
                if (esp32Obj[key].keySocket===request.keySocket) {
                  //отправляем сообщение об отключении
                  api.esp32.sensorsValues.sendEmailEsp32State(
                    {
                      subject:'обрыв соединения',
                      place:esp32Obj[key].place,
                      addr:esp32Obj[key].addr,
                      msg:'Произошел обрыв соеденинея с сервером'
                    },
                    request.keySocket
                  );
                  break;
                }
              }
            }  
            for (const key in keysSocketsEsp32) {
              if (keysSocketsEsp32[key]===request.keySocket) {
                delete esp32Obj[key];
                delete keysSocketsEsp32[key];
                break;
              }
            }
          }
          else {
            console.log('Пользователь отключился');
            if ((typeof roomId==='string') && (rooms[roomId]?.isCall)) {
              //в звонке ждать переподключения смысла нет - выходим сразу
              //(не ждём: ошибку только логируем - необработанный reject уронил бы процесс)
              callLeave(roomId,'ended').catch((err)=>console.log('callLeave on close err',err));
            }
            if ((typeof mediaRid==='string') && (!mediaSocketClosed)) {
              //media: участник этого сокета ждёт переподключения 20 с, затем выходит (из звонка - уже вышел выше)
              mediaSocketClosed=true;
              mediaPeer.notify('socketClosed',[wsf.sid]);
            }
            if ((isAuthed()) && (socketKeyByUserId.hasOwnProperty(auth.id))) {
              //ключом ещё пользуется другая открытая вкладка - сессия активна (иначе ей перестали бы приходить сообщения чата)
              let stateSaved;//запись состояния сессии в БД (дождётся рассылка контактам)
              if ((!keyHasOtherOpenSocket(request.keySocket,wsf)) && (typeof api.auth?.stateChangeB1==='function')) {
                //по id сессии, а не по данным в redis: при выходе (auth.del) они удалены ещё до закрытия сокета
                stateSaved=api.auth.stateChangeB1(false,+auth.user?.authId,redis.getB1Key());
              }
              const delInd=socketKeyByUserId[auth.id].indexOf(request.keySocket);
              if (delInd>-1) {
                socketKeyByUserId[auth.id].splice(delInd,1);
                if (socketKeyByUserId[auth.id].length===0) {
                  delete socketKeyByUserId[auth.id];
                  //закрыт последний сокет (других сессий и вкладок нет) - контакты видят пользователя офлайн
                  syncContactPresence(auth.id,stateSaved);
                  //пользователь ушёл совсем - снимаем его запросы на вход по ссылке
                  for (const key in rooms) {
                    if ((rooms[key].isCall) && (!rooms[key].ended) && (rooms[key].pending?.[auth.id])) {
                      rejectCallJoin(rooms[key],auth.id,'joinCanceled');
                    }
                  }
                }
              }
            }      
          }
          if ((isAuthed()) && (api.hasOwnProperty('auth')) && (flAuthDel) && (!keyHasOtherOpenSocket(request.keySocket,wsf))) {          
            //удаляем инфу о пользователе в микросервисе ответственном за пользователей
            await api.auth.del(request.keySocket);
          }
        }
        //ключ мог уже перейти к другому сокету (вкладка с тем же keyAuth или переподключение после перезагрузки):
        //удаляем только свою привязку, иначе запоздалое закрытие старого сокета отрезало бы живой от уведомлений
        if (typeof request.keySocket==='string') {
          removeKeySocket(request.keySocket,wsf);
        }
      }
      const tReason=typeof reason;
      if (flDestroy) {
        if (tReason==='string') {
          try {
            wsf.close(1000, wsCloseReason(reason));
          } catch (err) {
            //соединение уже закрывается
          }
        }
        try {
          socket.destroy();
        } catch (err) {
          //уже закрыт
        }
      }
    }
    pendingChallenge=null;
    auth=false;
  }

  const getMethodFront=(nameMethod,params,noResolve,wsfIn)=>{
    if (typeof noResolve!=='boolean') {
      noResolve=false;  
    }
    if (typeof wsfIn!=='object') {
      wsfIn=wsf;  
    }
    return new Promise((resolve) => {
      let idTrue=1; 
      if (!noResolve) {
        idTrue=performance.now()+randomBytes(lengthDopKey).toString('hex');
        resolveObj[idTrue]={
          time:performance.now(),
          resolve
        };
      }
      try {
        wsfIn.send(`methodFront,${idTrue},${nameMethod},${JSON.stringify(params)}`);
        if (noResolve) resolve(true);
      } catch (err) {
        // Если ошибка всё же возникла при отправке, подчищаем запись
        resolve(false);          
        if (!noResolve) {
          delete resolveObj[idTrue];
        }
      }      
    });  
  } 
  
  //немедленный выход текущего сокета из медиакомнаты (media закрывает его продюсеры и транспорты)
  const leaveRoom=async ()=>{
    if ((typeof mediaRid!=='string') || (typeof auth!=='object')) {
      return false;
    }
    return (await media.leave(mediaRid,auth.id,wsf.sid))===true;
  }

  //выход пользователя из звонка (положил трубку/отключился)
  const callLeave=async (callId,reason)=>{
    const room=rooms[callId];
    if ((!room) || (!room.isCall) || (typeof auth!=='object')) {
      return false;
    }
    //id фиксируем до ожиданий: при отключении сокета socDestroy сбрасывает auth в false,
    //и после await пользователь оставался бы в звонке (accepted), а звонок у собеседника - незавершённым
    const uid=auth.id;
    if (roomId===callId) {
      try {
        await leaveRoom();
      } catch (err) {
        console.log('callLeave leaveRoom err',err);
      }
    }
    //ожидал одобрения входа по ссылке и передумал
    if (room.pending?.[uid]) {
      clearTimeout(room.pending[uid].timer);
      delete room.pending[uid];
      sendCallRoomState(room);
    }
    const wasActive=(room.accepted[uid]===true);
    if (room.accepted.hasOwnProperty(uid)) {
      room.accepted[uid]=false;
    }
    if (room.invited[uid]==='ringing') {
      room.invited[uid]='rejected';
    }
    if (wasActive) {
      for (const userId in room.accepted) {
        if ((room.accepted[userId]===true) && (+userId!==uid)) {
          sendFrontToUser(userId,'videoCallState',{callId,userId:uid,state:'left'});
        }
      }
    }
    //ключ комнаты постоянный: пока ждали, по нему мог начаться новый звонок - его не трогаем
    if (rooms[callId]===room) {
      checkCallEnd(callId,reason || 'ended');
    }
    if ((wasActive) && (!room.ended)) {
      //вышел организатор - роль переходит другому участнику (новый организатор видит и ожидающих одобрения)
      ensureOrganizer(room);
      sendCallRoomState(room);
    }
    return true;
  }

  const camMethods={
    webRtc:async (argsIn)=>{
      try {
        const data=argsIn[0];
        const offUsers=(massUsers)=>{
          //синхронизируем в бд состояние вебсокета пользователей
          //когда получаем набор пользователей для отправки сообщений при отправке
          //проверяем наличие коннекта для этого пользователя
          if (Array.isArray(massUsers) && (massUsers.length>0)) {            
            var keyR='offUsers'+randomBytes(16).toString('hex');
            redis.client.set(keyR,JSON.stringify(massUsers),{EX : 30});
            api.auth.offUsers(keyR);
          }
        }
        const offAuthUsers=(massUsers)=>{
          //синхронизируем в бд состояние вебсокета пользователей
          //когда получаем набор пользователей для отправки сообщений при отправке
          //проверяем наличие коннекта для этого пользователя
          var authKeys=Object.keys(massUsers);
          if (Array.isArray(authKeys) && (authKeys.length>0)) {            
            var keyR='offUsers'+randomBytes(16).toString('hex');            
            redis.client.set(keyR,JSON.stringify(authKeys),{EX : 30});
            const offSaved=api.auth.offAuthUsers(keyR);
            //также надо удалить из socketKeyByUserId
            var idxDel;
            for (const key in massUsers) {
              if ((socketKeyByUserId.hasOwnProperty(massUsers[key])) && (!keysSockets.hasOwnProperty(key))) {
                while ((idxDel=socketKeyByUserId[massUsers[key]].indexOf(key))>-1) {
                  socketKeyByUserId[massUsers[key]].splice(idxDel,1);
                }
                if (socketKeyByUserId[massUsers[key]].length===0) {
                  delete socketKeyByUserId[massUsers[key]];
                }
              }
            }
            //пользователи без открытых сокетов: контакты могли загрузить их онлайн из этих устаревших записей - рассылаем офлайн
            //(есть другая открытая сессия - пользователь онлайн, ничего не рассылаем)
            for (const userIdOff of new Set(Object.values(massUsers))) {
              if (!userIsOnline(userIdOff)) {
                syncContactPresence(userIdOff,offSaved);
              }
            }
          }
        }
        //рассылка события чата получателям (users - из l2 getSqlUserBroadcast): открытый сокет - по вебсокету,
        //иначе push по подписке (pwa=null - без push). paramsWs(el) - параметры события для получателя el.
        //Записи "в сети" без сокета на этом сервере - устаревшие: offAuthUsers.
        //Push - только пользователям без открытых сокетов (с сокетом ws.js сам покажет уведомление) и один на подписку
        const sendChatBroadcast=(users,nameMethod,paramsWs,pwa)=>{
          const usersOff={},
                isOpen=(el)=>((el.rn===1) && (keysSockets.hasOwnProperty(el.key_socket))),
                usersWs=new Set(users.filter(isOpen).map((el)=>el.user_id)),
                pushed=new Set();
          for (const el of users) {
            if (isOpen(el)) {
              getMethodFront(nameMethod,paramsWs(el),true,keysSockets[el.key_socket]);
            }
            else if ((pwa!==null) && (el.subscription!==null) && (!usersWs.has(el.user_id)) && (!pushed.has(el.subscription.endpoint))) {
              pushed.add(el.subscription.endpoint);
              sendPushNotification(
                el.subscription,
                pwa.title,
                pwa.body,
                pwa.actions,
                {...pwa.data,userHash:el.user_hash}
              ).catch((err)=>console.log('err sendChatBroadcast push',err));
            }
            if ((el.rn===1) && (!keysSockets.hasOwnProperty(el.key_socket))) {
              usersOff[el.key_socket]=el.user_id;
            }
          }
          offAuthUsers(usersOff);
        }
        switch (data.type) {
          //---------- медиа: выполняется процессом media (services/media.js) ----------
          case 'getRouterRtpCapabilities': {
            //вход в медиакомнату: звонок - только для принявшего его участника, иначе общий видеочат
            let kind,
                user;
            if (data.callId) {
              const callRoom=rooms[data.callId];
              if ((!callRoom) || (!callRoom.isCall) || (callRoom.ended) || (callRoom.accepted[auth.id]!==true)) {
                return { type: 'error', data: 'No valid call' };
              }
              roomId=data.callId;
              mediaRid=callRoom.mediaKey;
              kind='call';
              user={id:auth.id,fio:auth.user.fio};
            }
            else {
              //общий видеочат - запреты аудио/видео чата (у всех или у пользователя)
              const uidVC=auth.id,
                    banText=callBanReason(await getCallBans([uidVC],null),uidVC,0);
              if (banText) {
                return { type: 'error', data: banText };
              }
              if (auth===false) {
                return { type: 'error', data: 'srv.connClosed' };
              }
              roomId=idForVCRoomTest;
              mediaRid=roomId;
              kind='vc';
              //user рассылается другим участникам комнаты (webRtcNewProduce, consume) - только id и имя:
              //в auth.user есть ключ сессии (keyu), хэш пользователя, IP, email и телефон
              user={id:auth.id,fio:auth.user?.fio};
            }
            //media при необходимости ждёт очистки прежнего соединения пользователя в этой комнате (переподключение)
            const res=await media.join({rid:mediaRid,kind,roomId,uid:auth.id,sid:wsf.sid,user});
            return (res)?res:{ type: 'error', data: 'srv.mediaUnavailable' };
          }
          case 'createWebRtcTransport':
          case 'connectWebRtcTransport':
          case 'createSendTransport':
          case 'connectSendTransport':
          case 'producerClosed':
          case 'consume':
          case 'consumeNew':
          case 'resume':
            return await media.webRtc({rid:mediaRid,uid:auth.id,sid:wsf.sid},data);
          case 'produce':
          case 'producerState': {
            //комната и пользователь фиксируются до ожидания (сокет может закрыться - auth станет false)
            const room=rooms[roomId],
                  uid=auth.id,
                  res=await media.webRtc({rid:mediaRid,uid,sid:wsf.sid},data);
            //поток снова пошёл (новый продюсер или снята пауза) - отметка "выключено организатором" больше не действует
            if ((res?.type==='produced') || ((res?.type==='producerState') && (res.ok===true) && (res.paused===false))) {
              clearForcedOff(room,uid,data.kind);
            }
            return res;
          }
          //---------- звонки ----------
          case 'callStart': {
            //начало звонка из чата: groupId - ид чата/группы, video - видеозвонок или аудио
            const groupId=+data.groupId;
            if (Number.isNaN(groupId)) {
              return { type: 'callErr', msg: 'srv.noChat' };
            }
            const resMembers=decode(await api.chat.getGroupMembersCall(groupId,request.keySocket)).data;
            if ((typeof resMembers!=='object') || (resMembers===null) || (!Array.isArray(resMembers.users)) || (resMembers.users.length===0)) {
              return { type: 'callErr', msg: 'srv.noCallMembers' };
            }
            if (resMembers.groupType===3) {
              return { type: 'callErr', msg: 'srv.noChannelCalls' };
            }
            //запреты аудио/видео чата: звонящий, чат и вызываемые (у кого отключён - не вызываются)
            const bansStart=await getCallBans([auth.id,...resMembers.users.map(el=>el.id)],groupId),
                  banTextStart=callBanReason(bansStart,auth.id,resMembers.groupType);
            if (banTextStart) {
              return { type: 'callErr', msg: banTextStart };
            }
            if (bansStart) {
              resMembers.users=resMembers.users.filter(el=>(!bansStart.users.has(+el.id)));
              if (resMembers.users.length===0) {
                return { type: 'callErr', msg: (resMembers.groupType===1)?callBanText.contact:callBanText.members };
              }
            }
            if (auth===false) {
              return { type: 'callErr', msg: 'srv.connClosed' };
            }
            //идентификатор комнаты - ключ личной комнаты звонящего (по нему же работает ссылка на комнату)
            let callId=null;
            try {
              callId=decode(await api.chat.getRoomKey(request.keySocket)).data?.roomKey || null;
            } catch (err) {
              console.log('getRoomKey err',err);
            }
            const permBans=(callId)?await loadPermBans(auth.id):new Set();
            if (callId) {
              const roomOld=rooms[callId];
              if ((roomOld) && (!roomOld.ended) && (roomOld.accepted[auth.id]===true)) {
                return { type: 'callErr', msg: 'srv.alreadyInOwnRoom' };
              }
              if ((roomOld) && (roomOld.ended)) {
                //прошлый звонок в этой комнате завершён, но ещё не очищен - очищаем сейчас
                destroyCallRoom(callId,roomOld);
              }
              else if (roomOld) {
                //в личной комнате ещё идёт звонок без её владельца - новый звонок в отдельной комнате
                console.log(`callStart: личная комната пользователя ${auth.id} занята, звонок в отдельной комнате`);
                callId=null;
              }
            }
            if (!callId) {
              callId='call'+performance.now()+randomBytes(lengthKeyForRoom).toString('hex');
            }
            const initiator={id:auth.id,fio:auth.user.fio},
                  room=newCallRoom(callId,initiator,{
                    groupId,
                    groupType:resMembers.groupType,
                    groupName:(resMembers.groupType===1)?resMembers.users[0].fio:resMembers.groupName,
                    video:(data.video===true),
                    screen:(data.screen===true),//звонок с демонстрацией экрана (без камеры у звонящего)
                    permBans
                  });
            for (const user of resMembers.users) {
              room.users[user.id]={id:user.id,fio:user.fio};
            }
            const callInfo={
              callId,
              groupId,
              groupType:room.groupType,
              groupName:room.groupName,
              video:room.video,
              screen:room.screen,
              from:initiator
            };
            let onlineCnt=0;
            for (const user of resMembers.users) {
              room.invited[user.id]='ringing';
              if (sendFrontToUser(user.id,'videoCallIncoming',callInfo)>0) {
                ++onlineCnt;
              }
              else {
                room.invited[user.id]='offline';
              }
            }
            if (onlineCnt===0) {
              return { type: 'callErr', msg: 'srv.usersOffline' };
            }
            rooms[callId]=room;
            room.timer=setTimeout(()=>{
              const r=rooms[callId];
              //комната с этим ключом могла уже смениться новым звонком
              if ((r!==room) || (r.ended)) return;
              //кто не ответил - прекращаем им вызов
              //(приглашённых позже через callInvite не трогаем - у них свой таймер)
              for (const userId in r.invited) {
                if ((r.invited[userId]==='ringing') && (!r.inviteTimers?.[userId])) {
                  r.invited[userId]='noAnswer';
                  sendFrontToUser(userId,'videoCallStop',{callId,reason:'noAnswer'});
                }
              }
              checkCallEnd(callId,'noAnswer');
            },callNoAnswerTimeout);
            return {
              type: 'callStarted',
              ...callInfo,
              ownerId:room.ownerId,
              organizerId:room.organizerId,
              users:resMembers.users,
              room:callRoomState(room,auth.id)
            };
          }
          case 'callAccept': {
            const room=rooms[data.callId];
            if ((!room) || (!room.isCall) || (room.ended) || (!room.invited.hasOwnProperty(auth.id))) {
              return { type: 'callErr', msg: 'srv.callEnded' };
            }
            if (room.invited[auth.id]==='kicked') {
              return { type: 'callErr', msg: 'srv.kickedFromCall' };
            }
            //запрет аудио/видео чата, выданный уже после начала вызова
            const meAccept={id:auth.id,fio:auth.user.fio},
                  banTextAccept=callBanReason(await getCallBans([meAccept.id],room.groupId),meAccept.id,room.groupType);
            if (banTextAccept) {
              return { type: 'callErr', msg: banTextAccept };
            }
            if ((auth===false) || (rooms[data.callId]!==room) || (room.ended) || (room.invited[meAccept.id]==='kicked')) {
              return { type: 'callErr', msg: 'srv.callEnded' };
            }
            callMemberJoin(room,meAccept);
            //на других устройствах пользователя прекращаем вызов
            //исключаем только этот сокет: другая вкладка с тем же ключом тоже должна перестать звонить
            sendFrontToUser(auth.id,'videoCallStop',{callId:data.callId,reason:'answeredElsewhere'},wsf);
            return {
              type: 'callAccepted',
              callId:data.callId,
              groupId:room.groupId,
              groupType:room.groupType,
              groupName:room.groupName,
              video:room.video,
              screen:room.screen,
              from:room.initiator,
              ownerId:room.ownerId,
              organizerId:room.organizerId,
              //кто сейчас в звонке (принявший приглашение во время разговора видит всех, а не только звонившего)
              participants:Object.keys(room.accepted)
                .filter(userId=>((room.accepted[userId]===true) && (+userId!==auth.id)))
                .map(userId=>(room.users?.[userId] || {id:+userId})),
              room:callRoomState(room,auth.id)
            };
          }
          case 'callReject': {
            const room=rooms[data.callId];
            if ((!room) || (!room.isCall) || (room.ended) || (room.invited[auth.id]!=='ringing')) {
              return { type: 'callRejected' };
            }
            room.invited[auth.id]='rejected';
            if (room.inviteTimers?.[auth.id]) {
              clearTimeout(room.inviteTimers[auth.id]);
              delete room.inviteTimers[auth.id];
            }
            //busy - пользователь уже разговаривает в другом звонке (звонящему - "занят", а не "отклонил")
            const rejectState=(data.busy===true)?'busy':'rejected';
            for (const userId in room.accepted) {
              if (room.accepted[userId]===true) {
                sendFrontToUser(userId,'videoCallState',{callId:data.callId,userId:auth.id,user:{id:auth.id,fio:auth.user.fio},state:rejectState});
              }
            }
            sendFrontToUser(auth.id,'videoCallStop',{callId:data.callId,reason:'rejectedElsewhere'},wsf);
            checkCallEnd(data.callId,rejectState);
            sendCallRoomState(room);
            return { type: 'callRejected' };
          }
          case 'callInvite': {
            //пригласить в идущий звонок участников чата/группы groupId (кнопка "+" у контакта):
            //новая комната не создаётся, приглашённым приходит обычный входящий вызов в текущий звонок
            const callId=data.callId,
                  room=rooms[callId];
            if ((!room) || (!room.isCall) || (room.ended) || (room.accepted[auth.id]!==true)) {
              return { type: 'callErr', msg: 'srv.notInCall' };
            }
            const groupId=+data.groupId;
            if (Number.isNaN(groupId)) {
              return { type: 'callErr', msg: 'srv.noChat' };
            }
            //проверяет и то, что приглашающий состоит в этом чате/группе
            const resMembers=decode(await api.chat.getGroupMembersCall(groupId,request.keySocket)).data;
            if ((typeof resMembers!=='object') || (resMembers===null) || (!Array.isArray(resMembers.users)) || (resMembers.users.length===0)) {
              return { type: 'callErr', msg: 'srv.noInviteMembers' };
            }
            if (resMembers.groupType===3) {
              return { type: 'callErr', msg: 'srv.noChannelInvite' };
            }
            //запреты аудио/видео чата: приглашающий, чат приглашаемых и они сами (у кого отключён - не приглашаются)
            const bansInvite=await getCallBans([auth.id,...resMembers.users.map(el=>el.id)],groupId),
                  banTextInvite=callBanReason(bansInvite,auth.id,resMembers.groupType);
            if (banTextInvite) {
              return { type: 'callErr', msg: banTextInvite };
            }
            if ((auth===false) || (rooms[callId]!==room) || (room.ended)) {
              return { type: 'callErr', msg: 'srv.callEnded' };
            }
            if (typeof room.users!=='object') room.users={};
            if (typeof room.inviteTimers!=='object') room.inviteTimers={};
            const inviter={id:auth.id,fio:auth.user.fio};
            //для приглашённого: от кого приглашение и из какого чата (этот чат станет у него активным при ответе)
            const callInfo={
              callId,
              groupId,
              groupType:resMembers.groupType,
              groupName:(resMembers.groupType===1)?resMembers.users[0].fio:resMembers.groupName,
              video:room.video,
              screen:room.screen,
              from:inviter,
              invite:true
            };
            //сообщить участникам звонка о состоянии приглашённого (ringing/noAnswer)
            const sendInviteState=(user,state)=>{
              for (const userId in room.accepted) {
                if (room.accepted[userId]===true) {
                  sendFrontToUser(userId,'videoCallState',{callId,userId:user.id,user,state});
                }
              }
            }
            const invitedUsers=[],
                  offlineUsers=[],
                  bannedUsers=[],
                  callsOffUsers=[],
                  isOrganizer=(room.organizerId===auth.id);
            for (const user of resMembers.users) {
              const uid=String(user.id);
              //уже в звонке или его уже вызывают
              if ((room.accepted[uid]===true) || (room.invited[uid]==='ringing')) {
                continue;
              }
              //администратор отключил ему аудио/видео чат
              if ((bansInvite) && (bansInvite.users.has(+user.id))) {
                callsOffUsers.push(user);
                continue;
              }
              //ждёт одобрения входа по ссылке: приглашение организатора = одобрение
              if (room.pending[uid]) {
                if (isOrganizer) {
                  approveCallJoin(room,uid);
                  invitedUsers.push(user);
                }
                continue;
              }
              //заблокированных организатором приглашает только сам организатор
              if ((!isOrganizer) && (await getRoomBan(room,uid))) {
                bannedUsers.push(user);
                continue;
              }
              if ((rooms[callId]!==room) || (room.ended)) {
                return { type: 'callErr', msg: 'srv.callEnded' };
              }
              room.users[uid]={id:user.id,fio:user.fio};
              if (sendFrontToUser(user.id,'videoCallIncoming',callInfo)===0) {
                offlineUsers.push(user);
                continue;
              }
              room.invited[uid]='ringing';
              invitedUsers.push(user);
              sendInviteState(room.users[uid],'ringing');
              clearTimeout(room.inviteTimers[uid]);
              room.inviteTimers[uid]=setTimeout(()=>{
                const r=rooms[callId];
                //комната с этим ключом могла уже смениться новым звонком
                if (r!==room) {
                  return;
                }
                delete r.inviteTimers[uid];
                if ((r.ended) || (r.invited[uid]!=='ringing')) {
                  return;
                }
                r.invited[uid]='noAnswer';
                sendFrontToUser(uid,'videoCallStop',{callId,reason:'noAnswer'});
                sendInviteState(r.users[uid],'noAnswer');
                checkCallEnd(callId,'noAnswer');
                sendCallRoomState(r);
              },callNoAnswerTimeout);
            }
            sendCallRoomState(room);
            if (invitedUsers.length===0) {
              return {
                type: 'callErr',
                msg: (bannedUsers.length>0)?'srv.usersBannedInCall'
                  :(callsOffUsers.length>0)?((resMembers.groupType===1)?callBanText.contact:callBanText.members)
                  :(offlineUsers.length>0)?'srv.invitedOffline'
                  :'srv.allAlreadyInCall'
              };
            }
            return { type: 'callInvited', callId, users: invitedUsers, offline: offlineUsers, banned: bannedUsers, callsOff: callsOffUsers };
          }
          case 'roomJoin': {
            //вход в личную комнату по ссылке #/room/<ключ> (только авторизованные):
            //владелец открывает свою комнату (или возвращается в неё), позванные ранее входят сразу,
            //остальные ждут решения организатора
            const roomKey=(typeof data.roomKey==='string')?data.roomKey.trim():'';
            let resRoom=null;
            try {
              resRoom=decode(await api.chat.getRoomByKey(roomKey,request.keySocket)).data;
            } catch (err) {
              console.log('getRoomByKey err',err);
            }
            if (!resRoom?.owner) {
              return { type: 'callErr', msg: 'srv.roomLinkInvalid' };
            }
            //запреты аудио/видео чата: личная комната - не чат, действуют запрет у всех и запрет пользователя
            const uidJoin=auth.id,
                  banTextJoin=callBanReason(await getCallBans([uidJoin],null),uidJoin,0);
            if (banTextJoin) {
              return { type: 'callErr', msg: banTextJoin };
            }
            if (auth===false) {
              return { type: 'callErr', msg: 'srv.connClosed' };
            }
            const owner=resRoom.owner,
                  isOwner=(+owner.id===auth.id),
                  me={id:auth.id,fio:auth.user.fio},
                  uid=String(auth.id);
            let room=rooms[roomKey];
            if ((!room) || (room.ended)) {
              if (!isOwner) {
                return { type: 'callErr', msg: 'srv.organizerAbsent' };
              }
              const permBans=await loadPermBans(auth.id);
              room=rooms[roomKey];
              if ((room) && (room.ended)) {
                destroyCallRoom(roomKey,room);
                room=undefined;
              }
              if (!room) {
                //владелец открывает свою комнату - ждёт участников
                room=newCallRoom(roomKey,me,{
                  groupName:srvMsg('srv.roomOf',{name:me.fio}),
                  video:(data.video!==false),
                  openRoom:true,
                  permBans
                });
                rooms[roomKey]=room;
                return { type: 'roomJoined', ...callInfoFor(room), room:callRoomState(room,auth.id) };
              }
            }
            //комната открыта
            if (room.accepted[uid]===true) {
              return { type: 'roomJoined', ...callInfoFor(room), room:callRoomState(room,auth.id) };
            }
            if (!isOwner) {
              const ban=await getRoomBan(room,uid);
              if (ban) {
                return { type: 'callErr', msg: roomBanText[ban] };
              }
              if ((rooms[roomKey]!==room) || (room.ended)) {
                return { type: 'callErr', msg: 'srv.callEnded' };
              }
            }
            //владелец комнаты, вызванный в этот звонок или уже бывший в нём (и не исключённый) - входит сразу
            const wasInCall=(room.invited[uid]==='ringing') || (room.invited[uid]==='accepted')
                            || ((room.accepted.hasOwnProperty(uid)) && (room.invited[uid]!=='kicked'));
            if ((isOwner) || (wasInCall)) {
              callMemberJoin(room,me);
              return { type: 'roomJoined', ...callInfoFor(room), room:callRoomState(room,auth.id) };
            }
            //самостоятельный вход - организатор принимает или отклоняет
            if (!room.pending[uid]) {
              room.pending[uid]={id:auth.id,fio:auth.user.fio,time:Date.now()};
              room.pending[uid].timer=setTimeout(()=>{
                if ((rooms[roomKey]!==room) || (room.ended)) {
                  return;
                }
                rejectCallJoin(room,uid,'joinTimeout');
              },callJoinPendingTimeout);
              sendCallRoomState(room);
            }
            return {
              type: 'roomJoinPending',
              callId:roomKey,
              groupName:room.groupName,
              video:room.video,
              owner,
              from:room.initiator
            };
          }
          case 'roomAction': {
            //действия организатора над участником (панель "Участники" в звонке):
            //accept/reject - вход по ссылке, organizer - передать роль, muteAudio/stopVideo - выключить потоки,
            //kick - исключить (ban: none | hour | call | forever)
            const room=rooms[data.callId];
            if ((!room) || (!room.isCall) || (room.ended)) {
              return { type: 'callErr', msg: 'srv.callEnded' };
            }
            if (room.organizerId!==auth.id) {
              return { type: 'callErr', msg: 'srv.organizerOnly' };
            }
            const targetId=+data.userId,
                  uid=String(targetId);
            if ((Number.isNaN(targetId)) || (targetId===auth.id)) {
              return { type: 'callErr', msg: 'srv.badMember' };
            }
            const byUser={id:auth.id,fio:auth.user.fio};
            switch (data.action) {
              case 'accept':
                if (!approveCallJoin(room,uid)) {
                  return { type: 'callErr', msg: 'srv.joinRequestStale' };
                }
                break;
              case 'reject':
                if (!rejectCallJoin(room,uid,'joinRejected')) {
                  return { type: 'callErr', msg: 'srv.joinRequestStale' };
                }
                break;
              case 'organizer':
                if (room.accepted[uid]!==true) {
                  return { type: 'callErr', msg: 'srv.memberNotInCall' };
                }
                room.organizerId=targetId;
                sendCallRoomState(room);
                break;
              case 'muteAudio':
              case 'stopVideo': {
                if (room.accepted[uid]!==true) {
                  return { type: 'callErr', msg: 'srv.memberNotInCall' };
                }
                const kind=(data.action==='muteAudio')?'audio':'video';
                //отметка: выключил организатор - он же сможет включить обратно
                room.forcedOff[uid]={...(room.forcedOff[uid] || {}),[kind]:true};
                //сразу на сервере (звук/видео перестают пересылаться), клиент участника выключает устройство сам
                await pauseMemberProducer(room,uid,kind);
                sendFrontToUser(uid,'videoCallControl',{callId:room.callId,action:data.action,by:byUser});
                sendCallRoomState(room);
                break;
              }
              case 'unmuteAudio':
              case 'resumeVideo': {
                if (room.accepted[uid]!==true) {
                  return { type: 'callErr', msg: 'srv.memberNotInCall' };
                }
                const kind=(data.action==='unmuteAudio')?'audio':'video';
                //включить можно только то, что выключил организатор; выключенное самим участником - его решение
                if (room.forcedOff[uid]?.[kind]!==true) {
                  return { type: 'callErr', msg: 'srv.memberSelfOff' };
                }
                //включает клиент участника; отметка снимется, когда поток действительно пойдёт (producerState/produce)
                sendFrontToUser(uid,'videoCallControl',{callId:room.callId,action:data.action,by:byUser});
                break;
              }
              case 'kick':
                if (targetId===room.ownerId) {
                  return { type: 'callErr', msg: 'srv.cantKickOwner' };
                }
                if ((room.accepted[uid]!==true) && (room.invited[uid]!=='ringing') && (!room.pending[uid])) {
                  return { type: 'callErr', msg: 'srv.memberLeftCall' };
                }
                await kickFromCall(room,uid,data.ban,byUser);
                break;
              default:
                return { type: 'callErr', msg: 'srv.unknownAction' };
            }
            return { type: 'roomActionDone', action:data.action, userId:targetId };
          }
          case 'callChatSend':
          case 'callChatEdit':
          case 'callChatHistory': {
            //текстовый чат звонка: сообщения только в памяти комнаты (в БД не сохраняются), доступны участникам звонка
            const room=rooms[data.callId];
            if ((!room) || (!room.isCall) || (room.ended)) {
              return { type: 'callErr', msg: 'srv.callEnded' };
            }
            if (room.accepted[auth.id]!==true) {
              return { type: 'callErr', msg: 'srv.callChatMembersOnly' };
            }
            if (data.type==='callChatHistory') {
              return { type: 'callChatHistory', callId:room.callId, messages:room.chat };
            }
            const text=(typeof data.text==='string')?data.text.trim():'';
            if (text==='') {
              return { type: 'callErr', msg: 'srv.emptyMsg' };
            }
            if (text.length>callChatMaxText) {
              return { type: 'callErr', msg: srvMsg('srv.msgTooLong',{n:callChatMaxText}) };
            }
            if (data.type==='callChatSend') {
              const msg={id:++room.chatSeq,userId:auth.id,fio:auth.user.fio,text,time:Date.now(),edited:false};
              room.chat.push(msg);
              if (room.chat.length>callChatMaxCount) {
                room.chat.splice(0,room.chat.length-callChatMaxCount);
              }
              sendCallChat(room,{action:'add',msg});
              return { type: 'callChatSent', msg };
            }
            //редактировать можно только свои сообщения
            const msg=room.chat.find(m=>m.id===+data.msgId);
            if (!msg) {
              return { type: 'callErr', msg: 'srv.msgNotFound' };
            }
            if (msg.userId!==auth.id) {
              return { type: 'callErr', msg: 'srv.editOwnOnly' };
            }
            msg.text=text;
            msg.edited=true;
            msg.editTime=Date.now();
            sendCallChat(room,{action:'edit',msg});
            return { type: 'callChatEdited', msg };
          }
          case 'callBanSet': {
            //администратор отключает аудио/видео чат (форма администрирования): запрет пишет l2 (там же проверка права Admin),
            //затем он сразу применяется к идущим звонкам (и повторный - тоже: идущие звонки приводятся к запретам)
            const fnBan=api.forms?.admin?.users?.callBanSet;
            if (typeof fnBan!=='function') {
              return { err: 'srv.restartL2' };
            }
            const resBan=decode(await fnBan({scope:data.scope,id:data.id},request.keySocket)).data;
            if ((resBan?.ok!==true) || (typeof resBan.ban!=='object') || (resBan.ban===null)) {
              return { err: (typeof resBan?.err==='string')?resBan.err:'srv.callBanSetFailed' };
            }
            const applied=await applyCallBan(resBan.ban);
            console.log(`Аудио/видео чат отключён (${JSON.stringify(resBan.ban)}) администратором ${auth.id}: завершено звонков ${applied.ended}, исключений ${applied.kicked}`);
            return { ok: true, ban: resBan.ban, exists: (resBan.exists===true), ...applied };
          }
          case 'callBansClear': {
            //администратор включает аудио/видео чат: снимаются все запреты
            const fnClear=api.forms?.admin?.users?.callBansClear;
            if (typeof fnClear!=='function') {
              return { err: 'srv.restartL2' };
            }
            const resClear=decode(await fnClear(request.keySocket)).data;
            if (resClear?.ok!==true) {
              return { err: (typeof resClear?.err==='string')?resClear.err:'srv.callBansClearFailed' };
            }
            return { ok: true, count: +resClear.count || 0 };
          }
          case 'callEnd': {
            //положили трубку (или отменили исходящий вызов)
            await callLeave(data.callId,'ended');
            return { type: 'callEnded' };
          }
          case 'leave': {
            //выход из текущей комнаты без завершения звонка (закрытие компонента)
            const res=await leaveRoom();
            return { type: 'left', res };
          }
          //чат
          case 'chatSendMsgTxt': {
            const resSend=await api.chat.setMsgTxt(data.params,request.keySocket),
                  resSendObj=decode(resSend).data;
            if (resSendObj.hasOwnProperty('msgId')) {      
              const msgDate=new Date(),
                    result={id:resSendObj.msgId,date:msgDate};
              if (resSendObj.users!==null) {      
                const currUser=JSON.parse(await redis.client.get('usr_'+request.keySocket));
                let pwaMsg=data.params.txt;
                const pwaTitle=pushTxt('push.newMsgFrom',{name:(resSendObj.groupType>1)?resSendObj.groupName:auth.user.fio})
                if (resSendObj.hasOwnProperty('txt')) {
                  data.params.txt=resSendObj.txt;
                  result.txt=resSendObj.txt;
                  pwaMsg=result.txt;  
                }

                const getPwaMsg=(pwaMsgIn)=>{
                  //console.log('cacheUsers',cacheUsers);
                  /*const mediaTypeMap={
                    t:1,
                    v:2,
                    a:3,
                    o:6,
                    m:7,
                    s:8,
                    sd:9,
                    sa:10,
                    sda:11,
                    s3:12
                  }*/                            
                  if (!data.params.hasOwnProperty('isDel')) {
                    if (data.params.type===2/*msgType==='v'*/) {
                      return pushTxt('push.videoMsg');
                    }
                    else if (data.params.type===3/*msgType==='a'*/) {
                      return pushTxt('push.audioMsg');
                    }
                    else if (data.params.type===6/*msgType==='o'*/) {
                      var msgObj=JSON.parse(pwaMsgIn);
                      return (msgObj.files.length>1)?pushTxt('push.files',{n:msgObj.files.length,text:msgObj.txt}):pushTxt('push.file',{name:msgObj.files[0].n,text:msgObj.txt});                      
                    }
                    else if (data.params.type===7/*msgType==='m'*/) {
                      var msgObj=JSON.parse(pwaMsgIn);
                      return pushTxt('push.mapPoint',{text:msgObj.t});                
                    }
                    else {
                      return pwaMsgIn;
                    }
                  }
                  else {
                    return pushTxt('push.msgDeleted');
                  }
                }
                pwaMsg=getPwaMsg(pwaMsg);

                let usersOff={};      
                for (const el of resSendObj.users) {
                  //всегда отправляем по вебсокету если есть соединение (на стороне фронта делаем имитацию пуш 
                  //если текущее меню это не контакты или группа текущая не та для которой отправляют сообщение)
                  //т.е. всегда отправка только по одному из каналов (вебсокет/пва пуш) 
                  //или совсем нет отправки никуда если нет вебсокета и пользователь не дал разрешение на отправку сообщений
                  const isWsSend=((el.rn===1) && (keysSockets.hasOwnProperty(el.key_socket))/*((el.last_menu==='chat') || el.last_menu==='videochatgen')*/);
                  const isPwaPush=((pwaMsg!==null) && (pwaMsg!=='') && (el.subscription!==null)/*((!el.vis_contacts) || (el.group_id!==data.params.groupId))*/);
                  if (isWsSend) {                    
                    var cbmObj={
                      ...data.params,
                      ...{
                        msgId:resSendObj.msgId,
                        autorId:auth.id,
                        msgDate,
                        pwaMsg,
                        pwaTitle                      
                      }
                    };
                    //данные автора - только с сервера (contact из параметров отправителя подменил бы автора у получателей)
                    delete cbmObj.contact;
                    if (resSendObj.groupType>1) {
                      //если группа или канал
                      //не подгружаем сразу инфу о всех участниках, делаем это только в пределах отображдаемых сообщений
                      cbmObj.contact={
                        id:currUser.id,
                        fio:currUser.fio,
                        login:currUser.login,
                        email:(resSendObj.groupType===2)?currUser.email:null,
                        phone:(resSendObj.groupType===2)?currUser.phone:null,
                        photo:currUser.photo
                      };
                    }
                    getMethodFront(
                      'chatBroadcastMsg',
                      cbmObj,
                      true,
                      keysSockets[el.key_socket]
                    );                     
                  }
                  else if (isPwaPush) {
                    sendPushNotification(
                      el.subscription,
                      pwaTitle,
                      pwaMsg,
                      [                      // 👈 Кнопки
                          {
                              action: 'mark-read',
                              title: 'push.actRead',
                              //icon: '/check-icon.png' // опционально
                          },
                          {
                              action: 'open-chat',
                              title: 'push.actOpen'
                          }
                      ],
                      {
                        type:'chatBroadcastMsg',
                        groupId:data.params.groupId,
                        msgId:resSendObj.msgId,
                        userHash:el.user_hash
                      }
                    );
                  }  
                  if (!keysSockets.hasOwnProperty(el.key_socket)) {
                    usersOff[el.key_socket]=el.user_id;
                  }  
                }                
                offAuthUsers(usersOff);
              }  
              return result;
            }
            else {
              return {err:'srv.dataError'};
            }
          }
          case 'chatDelMsgs': {
            //удаление одного или нескольких сообщений (Chat.jsx) одним запросом: каждому получателю - одно событие
            //chatBroadcastMsgsDel со всеми id и числом его непрочитанных среди них; push об удалении не отправляется
            const resDel=decode(await api.chat.delMsgs(data.params,request.keySocket)).data;
            if ((resDel?.ok!==true) || (!Array.isArray(resDel.ids))) {
              return {err:'srv.delMsgsError'};
            }
            if ((resDel.ids.length>0) && (Array.isArray(resDel.users))) {
              const groupId=data.params.groupId;
              sendChatBroadcast(
                resDel.users,
                'chatBroadcastMsgsDel',
                (el)=>({
                  groupId,
                  ids:resDel.ids,
                  autorId:auth.id,
                  unread:+(resDel.unread?.[el.user_id] || 0)
                }),
                null
              );
            }
            return {ids:resDel.ids};
          }
          case 'chatForwardMsgs': {
            //пересылка выделенных сообщений (с комментарием) в этот же чат одним запросом: каждому получателю -
            //одно событие chatBroadcastMsg с массивом сообщений, вне сети - один push на всю пересылку
            const resFwd=decode(await api.chat.forwardMsgs(data.params,request.keySocket)).data;
            if ((resFwd?.ok!==true) || (!Array.isArray(resFwd.msgs)) || (resFwd.msgs.length===0)) {
              return {err:'srv.fwdFailed'};
            }
            const groupId=data.params.groupId,
                  msgDate=new Date(),
                  msgIds=resFwd.msgs.map((el)=>el.id);
            if ((Array.isArray(resFwd.users)) && (resFwd.users.length>0)) {
              const comment=resFwd.msgs.find((el)=>(el.parentId===null)),
                    fwdCount=resFwd.msgs.length-((comment)?1:0),
                    pwaTitle=pushTxt('push.newMsgFrom',{name:(resFwd.groupType>1)?resFwd.groupName:auth.user.fio}),
                    pwaMsg=pushTxt('push.forwarded',{comment:(comment)?`${comment.txt}\n`:'',n:fwdCount});
              let contact;
              if (resFwd.groupType>1) {
                //автор в группе/канале - как в chatSendMsgTxt (у получателей его может не быть в кэше)
                const currUser=JSON.parse(await redis.client.get('usr_'+request.keySocket));
                contact={
                  id:currUser.id,
                  fio:currUser.fio,
                  login:currUser.login,
                  email:(resFwd.groupType===2)?currUser.email:null,
                  phone:(resFwd.groupType===2)?currUser.phone:null,
                  photo:currUser.photo
                };
              }
              const msgsWs=resFwd.msgs.map((el)=>{
                const msgParams={
                  groupId,
                  txt:el.txt,
                  edit:0,
                  type:el.type,
                  msgId:el.id,
                  autorId:auth.id,
                  msgDate,
                  pwaMsg,
                  pwaTitle,
                  msgIds
                };
                if (el.parentId!==null) {
                  Object.assign(msgParams,{
                    parentId:el.parentId,
                    parentTypeSend:2,
                    parentType:el.parentType,
                    parentAutorId:el.parentAutorId,
                    parentFio:el.parentFio,
                    parentStage:el.parentStage
                  });
                }
                if (contact) {
                  msgParams.contact=contact;
                }
                return msgParams;
              });
              sendChatBroadcast(
                resFwd.users,
                'chatBroadcastMsg',
                ()=>msgsWs,
                {
                  title:pwaTitle,
                  body:pwaMsg,
                  actions:[
                    {action:'mark-read',title:'push.actRead'},
                    {action:'open-chat',title:'push.actOpen'}
                  ],
                  //"Прочитано" отмечает все сообщения пересылки (SW → /auth/delmsgstateuser с msgIds)
                  data:{type:'chatBroadcastMsg',groupId,msgId:msgIds[msgIds.length-1],msgIds}
                }
              );
            }
            return {msgs:resFwd.msgs,date:msgDate};
          }
          case 'chatSendMsgReact': {
            const resSend=await api.chat.setMsgReact(data.params,request.keySocket),
                  resSendObj=decode(resSend).data;
            if (resSendObj.hasOwnProperty('users')) {
              const usersOff={};      
              for (const el of resSendObj.users) {
                if (keysSockets.hasOwnProperty(el.key_socket)) {
                  getMethodFront(
                    'chatBroadcastMsgReact',
                    {
                      react:data.params.react,
                      autorId:resSendObj.autorId,
                      id:data.params.edit
                    },
                    true,
                    keysSockets[el.key_socket]
                  );
                }
                else {
                  usersOff[el.key_socket]=el.user_id;
                } 
              }
              offAuthUsers(usersOff);
              return {res:1};
            }
            else {
              return {};
            }
          }
          case 'chatContactAdd': {
            const resSend=await api.chat.contactAdd(data.params,request.keySocket),
                  resSendObj=decode(resSend).data;
            if (resSendObj?.ok===true) {
              const currUser=JSON.parse(await redis.client.get('usr_'+request.keySocket));
              const usersOff={};
              const pwaTitle=pushTxt('push.contactRequest'),
                    pwaMsg=pushTxt('push.contactRequestFrom',{fio:currUser.fio,login:currUser.login,email:currUser.email}),
                    pwaActions=[{
                      action: 'open-chat',
                      title: 'push.actReact'
                    }];
              for (const item of resSendObj.users) {
                for (const el of item.broadcast) {
                  const isWsSend=((el.rn===1) && (keysSockets.hasOwnProperty(el.key_socket))/*((el.last_menu==='chat') || el.last_menu==='videochatgen')*/);
                  const isPwaPush=((el.subscription!==null)/*((!el.vis_contacts) || (el.group_id!==data.params.groupId))*/);
                  if (isWsSend) {                    
                    getMethodFront(
                      'chatBroadcastContactAgreement',
                      {
                        pwaTitle,
                        pwaMsg,
                        pwaActions,
                        contact:{...item.contact,...{                        
                          id:currUser.id,
                          fio:currUser.fio,
                          login:currUser.login,
                          email:currUser.email,
                          phone:currUser.phone,
                          photo:currUser.photo,
                          is_chat_groups_admin:true,
                          msgs_count:0,
                          pwa_push:true
                        }}
                      },
                      true,
                      keysSockets[el.key_socket]
                    );                     
                  }
                  else if (isPwaPush) {
                    sendPushNotification(
                      el.subscription,
                      pwaTitle,
                      pwaMsg,
                      pwaActions,
                      {
                        type:'chatBroadcastContactAgreement'
                      }
                    );
                  }
                  if (!keysSockets.hasOwnProperty(el.key_socket)) {
                    usersOff[el.key_socket]=el.user_id;
                  }  
                }
              }  
              offAuthUsers(usersOff);
            }            
            return resSendObj;
          }          
          case 'chatGroupMembersAdd': {
            const resSend=await api.chat.groupMemberAdd(data.params,request.keySocket),
                  resSendObj=decode(resSend).data;
            if (resSendObj?.ok===true) {
              const usersOff={};
              const currUser=JSON.parse(await redis.client.get('usr_'+request.keySocket));                  
              if ((resSendObj?.user1Msg?.hasOwnProperty('msgId')) && (Array.isArray(resSendObj.user1Msg.users)) && (resSendObj.user1Msg.users.length>0)) {      
                const msgDate=new Date();
                const pwaTitle=pushTxt((resSendObj.groupType===2)?'push.inGroup':'push.inChannel',{name:resSendObj.groupName});
                const pwaMsg=pushTxt('push.newUser',{fio:currUser.fio});                
                const pwaActions=[                      // 👈 Кнопки
                  {action: 'mark-read',title: 'push.actRead'},
                  {action: 'open-chat',title: 'push.actOpen'}
                ];
                for (const el of resSendObj.user1Msg.users) {
                  const isWsSend=((el.rn===1) && (keysSockets.hasOwnProperty(el.key_socket))/*((el.last_menu==='chat') || el.last_menu==='videochatgen')*/);
                  const isPwaPush=((pwaMsg!==null) && (pwaMsg!=='') && (el.subscription!==null)/*((!el.vis_contacts) || (el.group_id!==data.params.groupId))*/);
                  if (isWsSend) {
                    getMethodFront(
                      'chatBroadcastMsg',
                      { 
                        groupId:data.params.chatGroupsId, 
                        txt:auth.id,
                        edit:0,
                        type:8,                       
                        msgId:resSendObj.user1Msg.msgId,
                        autorId:auth.id,
                        msgDate,
                        contact:{                        
                          id:auth.id,
                          fio:currUser.fio,
                          login:currUser.login,
                          email:(resSendObj.groupType===2)?currUser.email:null,
                          phone:(resSendObj.groupType===2)?currUser.phone:null,
                          photo:currUser.photo
                        },
                        pwaTitle,
                        pwaMsg,
                        pwaActions                      
                      },
                      true,
                      keysSockets[el.key_socket]
                    );
                  }
                  else if (isPwaPush) {
                    sendPushNotification(
                      el.subscription,
                      pwaTitle,
                      pwaMsg,
                      pwaActions,
                      {
                        type:'chatBroadcastMsg',
                        groupId:data.params.chatGroupsId,
                        msgId:resSendObj.user1Msg.msgId,
                        userHash:el.user_hash
                      }
                    );
                  }                    
                  if (!keysSockets.hasOwnProperty(el.key_socket)) {
                    usersOff[el.key_socket]=el.user_id;
                  }  
                }
              }              
              if ((Array.isArray(resSendObj.users2)) && (resSendObj.users2.length>0)) {
                const groupInfo={...resSendObj.group};
                groupInfo.chat_groups_status=2;
                const pwaTitle=pushTxt((resSendObj.groupType===2)?'push.inviteGroup':'push.inviteChannel',{name:resSendObj.groupName});
                const pwaMsg=pushTxt('push.fromUser',{fio:currUser.fio});                
                const pwaActions=[{action: 'open-chat',title: 'push.actReact'}];
                for (const el of resSendObj.users2) {
                  const isWsSend=((el.rn===1) && (keysSockets.hasOwnProperty(el.key_socket))/*((el.last_menu==='chat') || el.last_menu==='videochatgen')*/);
                  const isPwaPush=((pwaMsg!==null) && (pwaMsg!=='') && (el.subscription!==null)/*((!el.vis_contacts) || (el.group_id!==data.params.groupId))*/);
                  if (isWsSend) {
                    getMethodFront(
                      'chatBroadcastGroupMemberAgreement',
                      {
                        contact:{                        
                          id:currUser.id,
                          fio:currUser.fio,
                          login:currUser.login,
                          email:(resSendObj.groupType===2)?currUser.email:null,
                          phone:(resSendObj.groupType===2)?currUser.phone:null,
                          photo:currUser.photo
                        },
                        group:groupInfo,
                        pwaTitle,
                        pwaMsg,
                        pwaActions
                      },
                      true,
                      keysSockets[el.key_socket]
                    ); 
                  }
                  else if (isPwaPush) {
                    sendPushNotification(
                      el.subscription,
                      pwaTitle,
                      pwaMsg,
                      pwaActions,
                      {
                        type:'chatBroadcastGroupMemberAgreement',
                        groupId:data.params.chatGroupsId,
                        userHash:el.user_hash
                      }
                    );
                  }
                  if (!keysSockets.hasOwnProperty(el.key_socket)) {
                    usersOff[el.key_socket]=el.user_id;
                  } 
                }                
              }
              if ((resSendObj?.user3Msg?.hasOwnProperty('msgId')) && (Array.isArray(resSendObj.admins3)) && (resSendObj.admins3.length>0)) {
                const msgDate=new Date();
                const pwaTitle=pushTxt((resSendObj.groupType===2)?'push.joinRequestGroup':'push.joinRequestChannel',{name:resSendObj.groupName});
                const pwaMsg=pushTxt('push.fromUser',{fio:currUser.fio});                
                const pwaActions=[{action: 'open-chat',title: 'push.actReact'}];      
                for (const el of resSendObj.admins3) {
                  const isWsSend=((el.rn===1) && (keysSockets.hasOwnProperty(el.key_socket))/*((el.last_menu==='chat') || el.last_menu==='videochatgen')*/);
                  const isPwaPush=((pwaMsg!==null) && (pwaMsg!=='') && (el.subscription!==null)/*((!el.vis_contacts) || (el.group_id!==data.params.groupId))*/);
                  if (isWsSend) {
                    getMethodFront(
                      'chatBroadcastMsg',
                      { 
                        groupId:data.params.chatGroupsId, 
                        txt:auth.id,
                        edit:0,
                        type:12,                       
                        msgId:resSendObj.user3Msg.msgId,
                        autorId:auth.id,
                        msgDate,
                        contact:{                        
                          id:auth.id,
                          fio:currUser.fio,
                          login:currUser.login,
                          email:currUser.email,
                          phone:currUser.phone,
                          photo:currUser.photo
                        },
                        pwaTitle,
                        pwaMsg,
                        pwaActions                      
                      },
                      true,
                      keysSockets[el.key_socket]
                    ); 
                  } else if (isPwaPush) {
                    sendPushNotification(
                      el.subscription,
                      pwaTitle,
                      pwaMsg,
                      pwaActions,
                      {
                        type:'chatBroadcastMsg',
                        groupId:data.params.chatGroupsId,
                        userHash:el.user_hash
                      }
                    );
                  }
                  if (!keysSockets.hasOwnProperty(el.key_socket)) {
                    usersOff[el.key_socket]=el.user_id;
                  }  
                }                
              }
              offAuthUsers(usersOff);  
              return {ok:true};
            }
            else {            
              return resSendObj;
            }  
          }
          case 'chatGroupAdminsAdd': {
            const resSend=await api.chat.groupAdminAdd(data.params,request.keySocket),
                  resSendObj=decode(resSend).data;
            if (resSendObj?.ok===true) {
              const usersOff={};
              if ((Array.isArray(resSendObj.users2)) && (resSendObj.users2.length>0)) {
                const currUser=JSON.parse(await redis.client.get('usr_'+request.keySocket));
                const pwaTitle=pushTxt('push.adminConfirm');
                const pwaMsg=pushTxt((resSendObj.group.chat_groups_type===2)?'push.adminConfirmGroup':'push.adminConfirmChannel',{name:resSendObj.group.fio,fio:currUser.fio});                
                const pwaActions=[{action: 'open-chat',title: 'push.actReact'}];                                
                for (const el of resSendObj.users2) {
                  const isWsSend=((el.rn===1) && (keysSockets.hasOwnProperty(el.key_socket))/*((el.last_menu==='chat') || el.last_menu==='videochatgen')*/);
                  const isPwaPush=((el.subscription!==null)/*((!el.vis_contacts) || (el.group_id!==data.params.groupId))*/);
                  if (isWsSend) {
                    getMethodFront(
                      'chatBroadcastGroupAdminAgreement',
                      {
                        contact:{                        
                          id:currUser.id,
                          fio:currUser.fio,
                          login:currUser.login,
                          email:(resSendObj.group.chat_groups_type===2)?currUser.email:null,
                          phone:(resSendObj.group.chat_groups_type===2)?currUser.phone:null,
                          photo:currUser.photo
                        },
                        group:resSendObj.group,
                        pwaTitle,
                        pwaMsg,
                        pwaActions
                      },
                      true,
                      keysSockets[el.key_socket]
                    ); 
                  }
                  else if (isPwaPush) {
                    sendPushNotification(
                      el.subscription,
                      pwaTitle,
                      pwaMsg,
                      pwaActions,
                      {
                        type:'chatBroadcastGroupAdminAgreement',
                        groupId:resSendObj.group.id,
                        userHash:el.user_hash
                      }
                    );
                  }
                  if (!keysSockets.hasOwnProperty(el.key_socket)) {
                    usersOff[el.key_socket]=el.user_id;
                  }                    
                }
                offAuthUsers(usersOff);                
              }
              return {ok:true};
            }
            else {            
              return resSendObj;
            }  
          }
          case 'chatContactAgreement': {
            const resSend=await api.chat.contactAgreement(data.params,request.keySocket),
                  resSendObj=decode(resSend).data;
            if ((resSendObj?.ok===true) && (Array.isArray(resSendObj.user))) {
              const currUser=JSON.parse(await redis.client.get('usr_'+request.keySocket));
              const pwaTitle=pushTxt('push.inviteAnswer');
              let pwaMsg=pushTxt('push.contactAccepted',{fio:data.params.fio});
              let pwaActions=[{action: 'open-chat',title: 'push.actOpen'}];
              if (data.params.agree!==1) {
                pwaMsg=pushTxt('push.contactRejected',{fio:data.params.fio});
                if (data.params.agree===3) {
                  pwaMsg=pushTxt('push.contactRejectedBlocked',{fio:data.params.fio});
                }
                pwaActions=[{action: 'close',title: 'push.actClose'}];;  
              }                              
              const usersOff={};                                
              for (const el of resSendObj.user) {
                const isWsSend=((el.rn===1) && (keysSockets.hasOwnProperty(el.key_socket))/*((el.last_menu==='chat') || el.last_menu==='videochatgen')*/);
                const isPwaPush=((el.subscription!==null)/*((!el.vis_contacts) || (el.group_id!==data.params.groupId))*/);
                if (isWsSend) {
                  getMethodFront(
                    'chatBroadcastContactAgreementCallback',
                    {
                      userId:currUser.id,
                      chatGroupsId:data.params.chatGroupsId,
                      agree:data.params.agree,
                      photo:(data.params.agree===1)?currUser.photo:[],
                      pwaTitle,
                      pwaMsg,
                      pwaActions
                    },
                    true,
                    keysSockets[el.key_socket]
                  ); 
                }
                else if (isPwaPush) {
                  sendPushNotification(
                    el.subscription,
                    pwaTitle,
                    pwaMsg,
                    pwaActions,
                    {
                      type:'chatBroadcastContactAgreementCallback',
                      groupId:data.params.chatGroupsId,
                      userHash:el.user_hash
                    }
                  );
                }
                if (!keysSockets.hasOwnProperty(el.key_socket)) {
                  usersOff[el.key_socket]=el.user_id;
                }
              }
              offAuthUsers(usersOff);
              if (data.params.agree===1) {
                //принявшему приглашение - доступность нового контакта (дальше её обновляет chatBroadcastContactPresence)
                resSendObj.isOnline=userIsOnline(data.params.userId);
              }
            }
            return resSendObj;
          }
          case 'chatGroupMemberAgreement': {
            const resSend=await api.chat.groupMemberAgreement(data.params,request.keySocket),
                  resSendObj=decode(resSend).data;
            if (resSendObj.hasOwnProperty('msgId')) {      
              const msgDate=new Date(),
                    result={ok:true};
              if (resSendObj.users!==null) {
                const usersOff={};     
                const currUser=JSON.parse(await redis.client.get('usr_'+request.keySocket));
                const pwaTitle=pushTxt((resSendObj.groupInfo.type===2)?'push.newUserInGroup':'push.newUserInChannel');
                const pwaMsg=pushTxt('push.userJoined',{fio:currUser.fio,name:resSendObj.groupInfo.name});
                let pwaActions=[{
                  action: 'mark-read',
                  title: 'push.actRead',
                    //icon: '/check-icon.png' // опционально
                },
                {
                    action: 'open-chat',
                    title: 'push.actOpen'
                }];                
                for (const el of resSendObj.users) {
                  const isWsSend=((el.rn===1) && (keysSockets.hasOwnProperty(el.key_socket))/*((el.last_menu==='chat') || el.last_menu==='videochatgen')*/);
                  const isPwaPush=((el.subscription!==null)/*((!el.vis_contacts) || (el.group_id!==data.params.groupId))*/);
                  if (isWsSend) {
                    getMethodFront(
                      'chatBroadcastMsg',
                      { 
                        groupId:data.params.chatGroupsId, 
                        txt:auth.id,
                        edit:0,
                        type:8,                       
                        msgId:resSendObj.msgId,
                        autorId:auth.id,
                        msgDate,
                        contact:{                        
                          id:auth.id,
                          fio:currUser.fio,
                          login:currUser.login,
                          email:(resSendObj.groupInfo.type===2)?currUser.email:null,
                          phone:(resSendObj.groupInfo.type===2)?currUser.phone:null,
                          photo:currUser.photo
                        },
                        pwaTitle,
                        pwaMsg,
                        pwaActions                      
                      },
                      true,
                      keysSockets[el.key_socket]
                    );
                  }  
                  else if (isPwaPush) {
                    sendPushNotification(
                      el.subscription,
                      pwaTitle,
                      pwaMsg,
                      pwaActions,
                      {
                        type:'chatBroadcastMsg',
                        groupId:data.params.chatGroupsId,
                        msgId:resSendObj.msgId,
                        userHash:el.user_hash
                      }
                    );
                  }  
                  if (!keysSockets.hasOwnProperty(el.key_socket)) {
                    usersOff[el.key_socket]=el.user_id;
                  }  
                }                
                offAuthUsers(usersOff);
              }  
              return result;
            }
            else if (resSendObj?.ok!==true) {
              return {err:'srv.addUserMsgFailed'}
            }
            else {
              //пользователь или просто отказал или заблокировал добавляющего/группу
              return resSendObj; 
            }  
          }          
          case 'chatGroupMemberAdminAgreement': {
            const resSend=await api.chat.groupMemberAdminAgreement(data.params,request.keySocket),
                  resSendObj=decode(resSend).data;
            if (resSendObj?.ok===true) {
              const usersOff={};      
              const result={
                ok:true,
                agree:resSendObj.agree
              };
              if ((Array.isArray(resSendObj?.user)) && (resSendObj.user.length>0)) {
                const pwaTitle=pushTxt((resSendObj.groupInfo.type===2)?'push.adminAnswerGroup':'push.adminAnswerChannel',{name:resSendObj.groupInfo.name});
                let pwaMsg=(resSendObj.agree===3)?
                  pushTxt('push.memberAccepted')
                  :pushTxt('push.memberRejected');
                if (resSendObj.agree===5) {
                  pwaMsg=pushTxt('push.memberRejectedBlocked');
                } 
                let pwaActions=[{
                  action: 'dismiss',
                  title: 'push.actClose',
                    //icon: '/check-icon.png' // опционально
                }];                
                for (const el of resSendObj.user) {
                  const isWsSend=((el.rn===1) && (keysSockets.hasOwnProperty(el.key_socket))/*((el.last_menu==='chat') || el.last_menu==='videochatgen')*/);
                  const isPwaPush=((el.subscription!==null)/*((!el.vis_contacts) || (el.group_id!==data.params.groupId))*/);
                  if (isWsSend) {
                    getMethodFront(
                      'chatBroadcastGroupMemberAdminAgreementCallback',
                      { 
                        groupId:data.params.chatGroupsId, 
                        agree:resSendObj.agree,
                        pwaTitle,
                        pwaMsg,
                        pwaActions                      
                      },
                      true,
                      keysSockets[el.key_socket]
                    );
                  }
                  else if (isPwaPush) {
                    sendPushNotification(
                      el.subscription,
                      pwaTitle,
                      pwaMsg,
                      pwaActions,
                      {
                        type:'chatBroadcastGroupMemberAdminAgreementCallback',
                        groupId:data.params.chatGroupsId,
                        //msgId:resSendObj.msgId,
                        userHash:el.user_hash
                      }
                    );
                  }
                  if (!keysSockets.hasOwnProperty(el.key_socket)) {
                    usersOff[el.key_socket]=el.user_id;
                  }
                }    
              }
              if ((Array.isArray(resSendObj?.admins)) && (resSendObj.admins.length>0)) {      
                for (const el of resSendObj.admins) {
                  //для админов только изменяем статус сообщений, без доп.информирования в виде пуш-уведомлений
                  //т.к. если админ принял пользователя, то всем отправится сообщение об этом включая админов
                  const isWsSend=((el.rn===1) && (keysSockets.hasOwnProperty(el.key_socket))/*((el.last_menu==='chat') || el.last_menu==='videochatgen')*/);
                  if (isWsSend) {
                    getMethodFront(
                      'chatBroadcastGroupMemberAdminAgreement',
                      { 
                        groupId:data.params.chatGroupsId, 
                        msgId:data.params.msgId,
                        agree:resSendObj.agree                      
                      },
                      true,
                      keysSockets[el.key_socket]
                    );
                  }
                  if (!keysSockets.hasOwnProperty(el.key_socket)) {
                    usersOff[el.key_socket]=el.user_id;
                  }  
                }
              }
              if ((resSendObj?.msgGM?.hasOwnProperty('msgId')) && (Array.isArray(resSendObj.msgGM.users)) && (resSendObj.msgGM.users.length>0)) {      
                const msgDate=new Date();
                const pwaTitle=pushTxt((resSendObj.groupInfo.type===2)?'push.inGroup':'push.inChannel',{name:resSendObj.groupInfo.name});
                const pwaMsg=pushTxt('push.newUser',{fio:resSendObj.usrNew.fio});                
                const pwaActions=[                      // 👈 Кнопки
                  {action: 'mark-read',title: 'push.actRead'},
                  {action: 'open-chat',title: 'push.actOpen'}
                ];
                for (const el of resSendObj.msgGM.users) {
                  const isWsSend=((el.rn===1) && (keysSockets.hasOwnProperty(el.key_socket))/*((el.last_menu==='chat') || el.last_menu==='videochatgen')*/);
                  const isPwaPush=((pwaMsg!==null) && (pwaMsg!=='') && (el.subscription!==null)/*((!el.vis_contacts) || (el.group_id!==data.params.groupId))*/);
                  if (isWsSend) {
                    getMethodFront(
                      'chatBroadcastMsg',
                      { 
                        groupId:data.params.chatGroupsId, 
                        txt:resSendObj.usrNew.id,
                        edit:0,
                        type:8,                       
                        msgId:resSendObj.msgGM.msgId,
                        autorId:auth.id,
                        msgDate,
                        contact:{                        
                          id:resSendObj.usrNew.id,
                          fio:resSendObj.usrNew.fio,
                          login:resSendObj.usrNew.login,
                          email:(resSendObj.groupInfo.type===2)?resSendObj.usrNew.email:null,
                          phone:(resSendObj.groupInfo.type===2)?resSendObj.usrNew.phone:null,
                          photo:resSendObj.usrNew.photo
                        },
                        pwaTitle,
                        pwaMsg,
                        pwaActions                      
                      },
                      true,
                      keysSockets[el.key_socket]
                    );
                  }
                  else if (isPwaPush) {
                    sendPushNotification(
                      el.subscription,
                      pwaTitle,
                      pwaMsg,
                      pwaActions,
                      {
                        type:'chatBroadcastMsg',
                        groupId:data.params.chatGroupsId,
                        msgId:resSendObj.msgGM.msgId,
                        userHash:el.user_hash
                      }
                    );
                  }                    
                  if (!keysSockets.hasOwnProperty(el.key_socket)) {
                    usersOff[el.key_socket]=el.user_id;
                  }  
                }
              }
              offAuthUsers(usersOff);  
              return result;
            }
            else {
              return {err:'srv.joinAnswerFailed'}
            } 
          }
          case 'chatGroupAdminAgreement': {
            const uid=auth.id;
            const resSend=await api.chat.groupAdminAgreement(data.params,request.keySocket),
                  resSendObj=decode(resSend).data;
            if (resSendObj.hasOwnProperty('msgGA')) {
              // Инициатор обновляет роль по ответу, остальные вкладки — по событию.
              sendFrontToUser(uid,'chatBroadcastGroupRole',{groupId:data.params.chatGroupsId,isAdmin:true},wsf);
              const usersOff={};           
              const msgDate=new Date();
              if (resSendObj.msgGA.users!==null) {
                const currUser=JSON.parse(await redis.client.get('usr_'+request.keySocket));
                const pwaTitle=pushTxt((resSendObj.groupInfo.type===2)?'push.newAdminInGroup':'push.newAdminInChannel');
                const pwaMsg=pushTxt('push.becameAdmin',{fio:currUser.fio,name:resSendObj.groupInfo.name});
                const pwaTitle8=pushTxt((resSendObj.groupInfo.type===2)?'push.newUserInGroup':'push.newUserInChannel');
                const pwaMsg8=pushTxt('push.userJoined',{fio:currUser.fio,name:resSendObj.groupInfo.name});
                let pwaActions=[{
                  action: 'mark-read',
                  title: 'push.actRead',
                    //icon: '/check-icon.png' // опционально
                },
                {
                    action: 'open-chat',
                    title: 'push.actOpen'
                }];
                for (const el of resSendObj.msgGA.users) {
                  const isWsSend=((el.rn===1) && (keysSockets.hasOwnProperty(el.key_socket))/*((el.last_menu==='chat') || el.last_menu==='videochatgen')*/);
                  const isPwaPush=((el.subscription!==null)/*((!el.vis_contacts) || (el.group_id!==data.params.groupId))*/);
                  if (isWsSend) {
                      getMethodFront(
                        'chatBroadcastMsg',
                        { 
                          groupId:data.params.chatGroupsId, 
                          txt:auth.id,
                          edit:0,
                          type:10,                       
                          msgId:resSendObj.msgGA.msgId,
                          autorId:auth.id,
                          msgDate,
                          contact:{                        
                            id:auth.id,
                            fio:currUser.fio,
                            login:currUser.login,
                            email:(resSendObj.groupInfo.type===2)?currUser.email:null,
                            phone:(resSendObj.groupInfo.type===2)?currUser.phone:null,
                            photo:currUser.photo
                          },
                          pwaTitle,
                          pwaMsg,
                          pwaActions                      
                        },
                        true,
                        keysSockets[el.key_socket]
                      );
                      if (resSendObj.hasOwnProperty('msgGM')) {
                        getMethodFront(
                          'chatBroadcastMsg',
                          { 
                            groupId:data.params.chatGroupsId, 
                            txt:auth.id,
                            edit:0,
                            type:8,                       
                            msgId:resSendObj.msgGM.msgId,
                            autorId:auth.id,
                            msgDate,
                            contact:{                        
                              id:auth.id,
                              fio:currUser.fio,
                              login:currUser.login,
                              email:(resSendObj.groupInfo.type===2)?currUser.email:null,
                              phone:(resSendObj.groupInfo.type===2)?currUser.phone:null,
                              photo:currUser.photo
                            },
                            pwaTitle8,
                            pwaMsg8,
                            pwaActions                      
                          },
                          true,
                          keysSockets[el.key_socket]
                        );
                      }
                  }
                  else if (isPwaPush) {
                    sendPushNotification(
                      el.subscription,
                      pwaTitle,
                      pwaMsg,
                      pwaActions,
                      {
                        type:'chatBroadcastMsg',
                        groupId:data.params.chatGroupsId,
                        msgId:resSendObj.msgGA.msgId,
                        userHash:el.user_hash
                      }
                    );
                    if (resSendObj.hasOwnProperty('msgGM')) {
                      sendPushNotification(
                        el.subscription,
                        pwaTitle8,
                        pwaMsg8,
                        pwaActions,
                        {
                          type:'chatBroadcastMsg',
                          groupId:data.params.chatGroupsId,
                          msgId:resSendObj.msgGM.msgId,
                          userHash:el.user_hash
                        }
                      );
                    }  
                  }
                  if (!keysSockets.hasOwnProperty(el.key_socket)) {
                    usersOff[el.key_socket]=el.user_id;
                  }  
                }
                offAuthUsers(usersOff);
              }
              //самому себе тоже отправляем сообщение чтобы сразу видеть в чате это  
              return {
                groupId:data.params.chatGroupsId, 
                txt:auth.id,
                edit:0,
                type:10,                       
                msgId:resSendObj.msgGA.msgId,
                autorId:auth.id,
                msgDate
              }
            }
            else if (resSendObj?.ok!==true) {
              return {err:'srv.addUserMsgFailed'}
            }
            else {
              //пользователь или просто отказал или заблокировал добавляющего/группу
              return resSendObj; 
            }  
          }
          case 'chatContactDel': {
            const resSend=await api.chat.contactDel(data.params,request.keySocket),
                  resSendObj=decode(resSend).data;
            if ((resSendObj?.ok===true) && (Array.isArray(resSendObj?.users))) {
              const currUser=JSON.parse(await redis.client.get('usr_'+request.keySocket));
              const usersOff={};
              const pwaTitle=pushTxt('push.contactsEvent');
              let pwaActions=[{action: 'close',title: 'push.actClose'}];
              const pwaUser={fio:currUser.fio,login:currUser.login,name:resSendObj.groupInfo.name};
              let pwaMsg=pushTxt('push.userDeletedYou',pwaUser);
              if (resSendObj.groupInfo.type===1) {
                if (resSendObj.groupInfo.status!==1) {
                  pwaMsg=pushTxt('push.userCanceledRequest',pwaUser);
                }
              }
              else if (resSendObj.groupInfo.type===2) {
                pwaMsg=pushTxt('push.userDeletedGroup',pwaUser);
              }
              else if (resSendObj.groupInfo.type===3 ) {
                pwaMsg=pushTxt('push.userDeletedChannel',pwaUser);
              }
              for (const el of resSendObj.users) {
                const isWsSend=((el.rn===1) && (keysSockets.hasOwnProperty(el.key_socket))/*((el.last_menu==='chat') || el.last_menu==='videochatgen')*/);
                const isPwaPush=((el.subscription!==null)/*((!el.vis_contacts) || (el.group_id!==data.params.groupId))*/);
                if (isWsSend) {
                  getMethodFront(
                    'chatBroadcastContactDel',
                    {
                      userId:currUser.id,
                      userFio:currUser.fio,
                      userLogin:currUser.login,
                      chatGroupsId:data.params.chatGroupsId,
                      chatGroupsType:data.params.chatGroupsType,
                      pwaTitle,
                      pwaMsg,
                      pwaActions
                    },
                    true,
                    keysSockets[el.key_socket]
                  );
                }
                else if (isPwaPush) {
                  sendPushNotification(
                    el.subscription,
                    pwaTitle,
                    pwaMsg,
                    pwaActions,
                    {
                      type:'chatBroadcastContactDel',
                      groupId:data.params.chatGroupsId,
                      userHash:el.user_hash
                    }
                  );
                }
                if (!keysSockets.hasOwnProperty(el.key_socket)) {
                  usersOff[el.key_socket]=el.user_id;
                }                      
              }
              offAuthUsers(usersOff);
            }
            return resSendObj;
          }
          case 'chatGroupMembersDel': {
            const resSend=await api.chat.groupMemberDel(data.params,request.keySocket),
                  resSendObj=decode(resSend).data;
            if (resSendObj.hasOwnProperty('msgId')) {      
              const msgDate=new Date(),
                    result={ok:true};
              if ((resSendObj.users!==null) || (resSendObj.usersDel!==null)) {      
                const usersOff={};                              
                if (Array.isArray(resSendObj.users)) {
                  const pwaTitle=pushTxt((resSendObj.groupInfo.type===2)?'push.eventInGroup':'push.eventInChannel',{name:resSendObj.groupInfo.name});
                  const usersDel=resSendObj.usersDelInfo;
                  let fios='';
                  if (usersDel[0].user_id!==auth.id) {                    
                    for (const el of usersDel) {
                      fios+=el.fio+', ';  
                    }
                    fios=fios.slice(0, -2);
                  }
                  const pwaMsg=(usersDel[0].user_id===auth.id)?
                    pushTxt((resSendObj.groupInfo.type===2)?'push.userLeftGroup':'push.userLeftChannel',{fio:usersDel[0].fio})
                    :pushTxt((resSendObj.groupInfo.type===2)?'push.membersRemovedGroup':'push.membersRemovedChannel',{n:usersDel.length,fios});                                 
                  const pwaActions=[                      // 👈 Кнопки
                    {action: 'mark-read',title: 'push.actRead'},
                    {action: 'open-chat',title: 'push.actOpen'}
                  ];
                                    
                  for (const el of resSendObj.users) {
                    const isWsSend=((el.rn===1) && (keysSockets.hasOwnProperty(el.key_socket))/*((el.last_menu==='chat') || el.last_menu==='videochatgen')*/);
                    const isPwaPush=((pwaMsg!==null) && (pwaMsg!=='') && (el.subscription!==null)/*((!el.vis_contacts) || (el.group_id!==data.params.groupId))*/);
                    if (isWsSend) {
                        getMethodFront(
                          'chatBroadcastMsg',
                          { 
                            groupId:data.params.chatGroupsId, 
                            txt:resSendObj.txt,
                            edit:0,
                            type:9,                       
                            msgId:resSendObj.msgId,
                            autorId:auth.id,
                            msgDate,
                            pwaTitle,
                            pwaMsg,
                            pwaActions                      
                          },
                          true,
                          keysSockets[el.key_socket]
                        ); 
                    }
                    else if (isPwaPush) {
                      sendPushNotification(
                        el.subscription,
                        pwaTitle,
                        pwaMsg,
                        pwaActions,
                        {
                          type:'chatBroadcastMsg',
                          groupId:data.params.chatGroupsId,
                          msgId:resSendObj.msgId,
                          userHash:el.user_hash
                        }
                      );
                    }                    
                    if (!keysSockets.hasOwnProperty(el.key_socket)) {
                      usersOff[el.key_socket]=el.user_id;
                    }  
                  }
                }
                if ((Array.isArray(resSendObj.usersDel))
                    && (!((resSendObj.usersDel.length===1) && (resSendObj.usersDel[0]===auth.id)))
                    //если пользователь удаляет сам себя, то не надо дополнительно информировать самого себя
                   ) 
                {  
                  //у активных пользователей сразу удаляем группу/канал из контактов
                  const pwaTitle=pushTxt('push.messengerEvent');
                  let pwaActions=[{action: 'close',title: 'push.actClose'}];
                  const isGroupPwa=(resSendObj.groupInfo.type===2),
                        pwaGroup={name:resSendObj.groupInfo.name};
                  //создаем маппинг для получения доп.инфы по пользователю
                  const usersDelInfoMap={};
                  for (const el of resSendObj.usersDelInfo) {
                    usersDelInfoMap[el.user_id]=el.status;  
                  }                                     
                  for (const el of resSendObj.usersDel) {
                    const pwaMsg=(usersDelInfoMap[el.user_id]===2)?
                      pushTxt((isGroupPwa)?'push.memberInviteRevokedGroup':'push.memberInviteRevokedChannel',pwaGroup)
                      :pushTxt((isGroupPwa)?'push.removedYouGroup':'push.removedYouChannel',pwaGroup);
                    const isWsSend=((el.rn===1) && (keysSockets.hasOwnProperty(el.key_socket))/*((el.last_menu==='chat') || el.last_menu==='videochatgen')*/);
                    const isPwaPush=(el.subscription!==null);
                    if (isWsSend) {
                      getMethodFront(
                        'chatBroadcastGroupMemberDel',
                        { 
                          chatGroupsId:data.params.chatGroupsId,
                          typeDel:resSendObj.typeDel,
                          pwaTitle,
                          pwaMsg,
                          pwaActions                     
                        },
                        true,
                        keysSockets[el.key_socket]
                      ); 
                    }
                    else if (isPwaPush) {
                      sendPushNotification(
                        el.subscription,
                        pwaTitle,
                        pwaMsg,
                        pwaActions,
                        {
                          type:'chatBroadcastGroupMemberDel',
                          groupId:data.params.chatGroupsId,
                          userHash:el.user_hash
                        }
                      );
                    }
                    if (!keysSockets.hasOwnProperty(el.key_socket)) {
                      usersOff[el.key_socket]=el.user_id;
                    }  
                  }
                }  
                offAuthUsers(usersOff);
                if ((resSendObj.msgId===null) || ((Array.isArray(resSendObj.usersDel)) && (resSendObj.usersDel.length===1) && (resSendObj.usersDel[0]===auth.id))) {
                  //если пользователь удалил сам себя, то ему не надо слать сообщение об удалении самого себя, т.к. он уже не член группы
                  // или админ удалял не действующего пользователя
                  return result;
                }
              }
              if (resSendObj.msgId===null) {
                //удалили только не действующих участников без активных сессий и подписок: сообщения в чате нет
                return result;
              }
              //самому себе тоже отправляем сообщение, если админ удаляет других пользователей
              return {
                groupId:data.params.chatGroupsId, 
                txt:resSendObj.txt,
                edit:0,
                type:9,                       
                msgId:resSendObj.msgId,
                autorId:auth.id,
                msgDate                      
              };
            }
            else {
              //l2 возвращает причину отказа (создатель, админ в списке и т.п.)
              return {err:resSendObj?.err || 'srv.delUserFailed'};
            }
          }
          case 'chatGroupAdminsDel': {
            const resSend=await api.chat.groupAdminDel(data.params,request.keySocket),
                  resSendObj=decode(resSend).data;
            if (resSendObj.hasOwnProperty('msgId')) {
              for (const removed of resSendObj.usersDelInfo || []) {
                if (removed.status===1) {
                  sendFrontToUser(removed.user_id,'chatBroadcastGroupRole',{groupId:data.params.chatGroupsId,isAdmin:false});
                }
              }
              const msgDate=new Date();
              if ((resSendObj.users!==null) || (resSendObj.usersDel!==null)) {
                const usersOff={};              
                if (Array.isArray(resSendObj.users)) {
                  const pwaTitle=pushTxt((resSendObj.groupInfo.type===2)?'push.eventInGroup':'push.eventInChannel',{name:resSendObj.groupInfo.name});
                  const usersDel=resSendObj.usersDelInfo;
                  let fios='';
                  if (usersDel[0].user_id!==auth.id) {                    
                    for (const el of usersDel) {
                      fios+=el.fio+', ';  
                    }
                    fios=fios.slice(0, -2);
                  }
                  const pwaMsg=(usersDel[0].user_id===auth.id)?
                    pushTxt((resSendObj.groupInfo.type===2)?'push.adminLeftGroup':'push.adminLeftChannel',{fio:usersDel[0].fio})
                    :pushTxt((resSendObj.groupInfo.type===2)?'push.adminsRemovedGroup':'push.adminsRemovedChannel',{n:usersDel.length,fios});                                 
                  const pwaActions=[                      // 👈 Кнопки
                    {action: 'mark-read',title: 'push.actRead'},
                    {action: 'open-chat',title: 'push.actOpen'}
                  ];      
                  for (const el of resSendObj.users) {
                    const isWsSend=((el.rn===1) && (keysSockets.hasOwnProperty(el.key_socket))/*((el.last_menu==='chat') || el.last_menu==='videochatgen')*/);
                    const isPwaPush=((pwaMsg!==null) && (pwaMsg!=='') && (el.subscription!==null)/*((!el.vis_contacts) || (el.group_id!==data.params.groupId))*/);
                    if (isWsSend) {
                      getMethodFront(
                        'chatBroadcastMsg',
                        { 
                          groupId:data.params.chatGroupsId, 
                          txt:resSendObj.txt,
                          edit:0,
                          type:11,                       
                          msgId:resSendObj.msgId,
                          autorId:auth.id,
                          msgDate,
                          pwaTitle,
                          pwaMsg,
                          pwaActions                       
                        },
                        true,
                        keysSockets[el.key_socket]
                      );
                    }
                    else if (isPwaPush) {
                      sendPushNotification(
                        el.subscription,
                        pwaTitle,
                        pwaMsg,
                        pwaActions,
                        {
                          type:'chatBroadcastMsg',
                          groupId:data.params.chatGroupsId,
                          msgId:resSendObj.msgId,
                          userHash:el.user_hash
                        }
                      );
                    }                    
                    if (!keysSockets.hasOwnProperty(el.key_socket)) {
                      usersOff[el.key_socket]=el.user_id;
                    }
                  }
                }  
                if (Array.isArray(resSendObj.usersDel)) {
                  //в usersDel попадают только участники со статусом 5/6 (не подтвердили приглашение стать админом):
                  //у активных пользователей сразу удаляем группу/канал из контактов или меняем статус на 1
                  const pwaTitle=pushTxt('push.messengerEvent');
                  const pwaActions=[{action: 'close',title: 'push.actClose'}];
                  const pwaMsg=pushTxt((resSendObj.groupInfo.type===2)?'push.adminInviteRevokedGroup':'push.adminInviteRevokedChannel',{name:resSendObj.groupInfo.name});
                  for (const el of resSendObj.usersDel) {
                    const isWsSend=((el.rn===1) && (keysSockets.hasOwnProperty(el.key_socket))/*((el.last_menu==='chat') || el.last_menu==='videochatgen')*/);
                    const isPwaPush=(el.subscription!==null);
                    if (isWsSend) {
                      getMethodFront(
                        'chatBroadcastGroupMemberDel',
                        {
                          chatGroupsId:data.params.chatGroupsId,
                          chatGroupsType:resSendObj.groupInfo.type,
                          typeDel:3,
                          pwaTitle,
                          pwaMsg,
                          pwaActions                     
                        },
                        true,
                        keysSockets[el.key_socket]
                      ); 
                    }
                    else if (isPwaPush) {
                      sendPushNotification(
                        el.subscription,
                        pwaTitle,
                        pwaMsg,
                        pwaActions,
                        {
                          type:'chatBroadcastGroupMemberDel',
                          groupId:data.params.chatGroupsId,
                          userHash:el.user_hash
                        }
                      );
                    }
                    if (!keysSockets.hasOwnProperty(el.key_socket)) {
                      usersOff[el.key_socket]=el.user_id;
                    }  
                  }
                }
                offAuthUsers(usersOff);
              }
              if (resSendObj.msgId===null) {
                //возможно удалили только недействующих админов, поэтому сообщения нет
                return {ok:true};
              }
              //самому себе тоже отправляем сообщение чтобы видеть сразу, если удалили действующих админов                
              return { 
                groupId:data.params.chatGroupsId, 
                txt:resSendObj.txt,
                edit:0,
                type:11,                       
                msgId:resSendObj.msgId,
                autorId:auth.id,
                msgDate                      
              };
            }
            else {
              return {err:resSendObj?.err || 'srv.delFailed'};
            }
          }                                              
          default:
            const msg='No valid type message:';
            console.error('No valid type message:', data.type);
            return { type: 'error', data: msg }; 
        }
      } catch (err) {
        console.log(err);        
      }  
    }
  }  

  wsf.on('message', async (data,isBinary)=> {
    //console.log(`Received message ${data} from user ${client}`);    
    try {      
      var eventData,resDecodeMP;
      if (isBinary) {
        resDecodeMP=unpackMessageMP(data);
        eventData=resDecodeMP.header;
      }
      else {
        eventData=String(data);
      }
        var tekIndexZ=eventData.indexOf(',');
        const type=eventData.substring(0,tekIndexZ);
        eventData=eventData.substring(tekIndexZ+1);
        if (isGateway) {
          wsf.typeWs='gateway';
          auth=true;
          if (type==='authClientMicro') {                
            tekIndexZ=eventData.indexOf(',');
            keyFowGW=eventData.substring(0,tekIndexZ);
            eventData=eventData.substring(tekIndexZ+1);
            tekIndexZ=eventData.indexOf(',');
            wsfModuleName=eventData.substring(0,tekIndexZ);
            eventData=eventData.substring(tekIndexZ+1);
            loadApi(wsf,JSON.parse(eventData)).then((res)=>{
                //console.log();
                if (prNewModule) {
                    console.log(`For microserver ${wsfModuleName} (${keyFowGW}) start import api`,apiStrKeys[wsfModuleName]);
                }
                else {
                    console.log(`For microserver ${wsfModuleName} (${keyFowGW}) start (double api)`);
                }
            });
          }
          else if (type==='apiUpdate') {
            loadApi(wsf,JSON.parse(eventData).methods); 
            console.log(`For microserver ${wsfModuleName} (${keyFowGW}) update api`,apiStrKeys[wsfModuleName]);
          }
          else if (type==='methodRes') {
            //console.log('Received: ' + dataP);
            const id=eventData;
            if (!!resolveObj[id]) {
              resolveObj[id].resolve(resDecodeMP.dataMP);
              delete resolveObj[id];
            }
          }
          else if (type==='methodImport') {
            const nameGW='methodImportRes';
            let method,id;
            try {
              tekIndexZ=eventData.indexOf(',');
              method=eventData.substring(0,tekIndexZ);
              eventData=eventData.substring(tekIndexZ+1);
              tekIndexZ=eventData.indexOf(',');
              id=eventData.substring(0,tekIndexZ);
              eventData=eventData.substring(tekIndexZ+1);
              const args=JSON.parse(eventData);
              apiStr[method](...args).then((resApi)=>{
                if (wsf.readyState!==WebSocket.OPEN) {
                  return;
                }
                if (typeof resApi==='undefined') {
                  wsf.send(packMessageMP(`${nameGW},${id}`,encode({data:'No result'})), { binary: true });
                }
                else if (isBinBuf(resApi)) {
                  wsf.send(packMessageMP(`${nameGW},${id}`,resApi), { binary: true });                  
                }
                else {
                  wsf.send(packMessageMP(`${nameGW},${id}`,encode({error:'srv.methodError'})), { binary: true });
                }
              }).catch((err)=>{
                console.error('Ошибка methodImport '+method,err);
                if (wsf.readyState===WebSocket.OPEN) {
                  wsf.send(packMessageMP(`${nameGW},${id}`,encode({error:'srv.methodError'})), { binary: true });
                }
              });
            } catch (err) {
              console.error('Ошибка вызова methodImportRes '+((typeof method!=='undefined')?method:String(data)),err);
              if (typeof id!=='undefined') {
                wsf.send(`${nameGW},${id},error`);
              }
            }
          }
          else if (type==='getQueueLengthRes') {
            tekIndexZ=eventData.indexOf(',');
            const id=eventData.substring(0,tekIndexZ);
            const queueLengthOne=+eventData.substring(tekIndexZ+1);
            if (!!resolveBalanceObj[id]) {
              if (queueLengthOne===0) {
                resolveBalanceObj[id].resolve({connect:wsf,id:keyFowGW});
                delete resolveBalanceObj[id];
              }
              else {
                if (queueLengthOne<resolveBalanceObj[id].res) {
                  resolveBalanceObj[id].res=queueLengthOne;
                  resolveBalanceObj[id].con=wsf;
                  resolveBalanceObj[id].idGW=keyFowGW;
                }
                if (++resolveBalanceObj[id].tekCount>=resolveBalanceObj[id].countAll) {
                  resolveBalanceObj[id].resolve({connect:resolveBalanceObj[id].con,id:resolveBalanceObj[id].idGW});
                  delete resolveBalanceObj[id];
                }
              }
            }
          }
          else if (type==='methodClient') {
            tekIndexZ=eventData.indexOf(',');
            const keysocket=eventData.substring(0,tekIndexZ);
            eventData=eventData.substring(tekIndexZ+1);
            tekIndexZ=eventData.indexOf(',');
            const method=eventData.substring(0,tekIndexZ);
            eventData=eventData.substring(tekIndexZ+1);
            tekIndexZ=eventData.indexOf(',');
            const id=eventData.substring(0,tekIndexZ);
            eventData=eventData.substring(tekIndexZ+1);
            const idTrue=performance.now()+randomBytes(lengthDopKey).toString('hex');
            if (!!keysSockets) {
              if (keysSockets.hasOwnProperty(keysocket)) {
                resolveClientObj[idTrue]={
                  wsf,
                  id,
                  time:performance.now()
                };
                keysSockets[keysocket].send(`methodClient,${idTrue},${method},${eventData}`);
              }
            }
          }
          else if (type==='addKeysIdsForEsp32SensorWSout') {
            tekIndexZ=eventData.indexOf(',');
            const idSensor=eventData.substring(0,tekIndexZ);
            const esp32Id=eventData.substring(tekIndexZ+1);
            if (keysIdsForEsp32SensorWSout.hasOwnProperty(idSensor)) {
              if (keysIdsForEsp32SensorWSout[idSensor].indexOf(esp32Id)<0)
                keysIdsForEsp32SensorWSout[idSensor].push(esp32Id); 
            }
            else {
              keysIdsForEsp32SensorWSout[idSensor]=[esp32Id];
            }
          }
          else if (type==='kickUser') {
            //принудительное закрытие активных сокетов пользователя при блокировке/удалении/смене пароля в l2
            try {
              const p=JSON.parse(eventData),
                    uid=+p?.userId,
                    exceptKey=((typeof p?.exceptKey==='string') && (p.exceptKey.length>0))?p.exceptKey:null;
              if ((Number.isInteger(uid)) && ((uid>0) || ((uid===0) && (Array.isArray(p.keys))))) {
                const revoked=(Array.isArray(p.keys))?new Set(p.keys):null;
                const keys=new Set((uid>0)?(socketKeyByUserId[uid] || []):[]);
                if (Array.isArray(p.keys)) {
                  for (const k of p.keys) {
                    if ((typeof k==='string') && (k.length>0)) {
                      keys.add(k);
                    }
                  }
                }
                if (uid>0) {
                  for (const s of socketsBySid.values()) {
                    if ((s._uid===uid) && (typeof s._keySocket==='string')) {
                      keys.add(s._keySocket);
                    }
                  }
                }
                for (const key of keys) {
                  if ((exceptKey!==null) && (key===exceptKey)) {
                    if (typeof p.hash==='string') {
                      for (const s of socketsOfKey(key)) {
                        if (s._uid===uid) {
                          sendFrontNoResolve(s,'sessionHash',{hash:p.hash});
                        }
                      }
                    }
                    continue;
                  }
                  if ((revoked) && (!revoked.has(key))) {
                    continue;
                  }
                  for (const s of [...socketsOfKey(key)]) {
                    if (((uid===0) || (s._uid===uid)) && (typeof s._kick==='function')) {
                      s._kick('Auth revoked');
                    }
                  }
                }
              }
            } catch (err) {
              console.error('Ошибка обработки kickUser',err);
            }
          }  
        }
        else {
          if ((auth===false) && (!authInProgress)) {
            if (type==='authChallenge') {
              //одноразовый случайный запрос для криптографического восстановления сессии (привязан к сессии и соединению)
              const dataP=JSON.parse(eventData);
              if ((typeof dataP!=='object') || (dataP===null) || (typeof dataP.keyAuth!=='string')
                  || (dataP.keyAuth.length===0) || (dataP.keyAuth.length>200) || (challengeCount>=authChallengeMaxPerSocket)) {
                socDestroy();
                return;
              }
              ++challengeCount;
              const ts=Date.now(),
                    exp=ts+authChallengeTtlMs;
              pendingChallenge={
                nonce:randomBytes(32).toString('base64url'),
                connId,
                keyAuth:dataP.keyAuth,
                ts,
                exp
              };
              wsf.send(`authChallenge,${JSON.stringify(pendingChallenge)}`);
              return;
            }
            if ((type==='auth') || (type==='authClient')) {
              authInProgress=true;
              wsf.typeWs=type;
              const dataP=JSON.parse(eventData),
                    isEsp32=((type==='authClient') && (dataP?.login==='esp32'));
              if (isEsp32) {
                wsf.typeWs='esp32';
              }
              //второй шаг входа (двухфакторная аутентификация): код из email + token, выданный при проверке пароля
              const isCode2fa=(type==='auth') && (typeof dataP==='object') && (dataP!==null) && (Object.hasOwn(dataP,'code2fa'));
              const isRestore=(type==='auth') && (!isCode2fa) && (dataP?.pwd===true);
              //одноразовый запрос сразу расходуется на первую попытку восстановления (защита от повтора)
              const restoreChallenge=(isRestore)?pendingChallenge:null;
              pendingChallenge=null;
              const setAuth=async ()=>{
                const result={
                          auth:auth.res
                      };
                if (auth.res) {
                  if (!isEsp32) {
                    auth.id=auth.user.id;
                    result.message='Welcome';

                    if (isRestore) {
                      //переопределяем доступ к сокету по ключу на существующий
                      //(тот же ключ может быть и у других открытых вкладок - они остаются в socketsByKey)
                      if (keysSockets[request.keySocket]===wsf) {
                        delete keysSockets[request.keySocket];
                      }
                      request.keySocket=dataP.login;
                    }
                    addKeySocket(request.keySocket,wsf);
                    wsf._uid=auth.id;
                    wsf._authId=+auth.user?.authId || 0;
                    wsf._keySocket=request.keySocket;
                    wsf._kick=(reason)=>{
                      socDestroy(true,false,reason).catch((err)=>console.log('kick socDestroy err',err));
                    };

                    if (type==='authClient') {
                      result.methods=Object.keys(apiStrClient);
                    }
                    else {
                      result.methods=[...Object.keys(apiStrServer).filter(isBrowserMethod),...Object.keys(camMethods)];
                      const firstSocket=(!socketKeyByUserId.hasOwnProperty(auth.id));
                      if (firstSocket) {
                        socketKeyByUserId[auth.id]=[];
                      }
                      socketKeyByUserId[auth.id].push(request.keySocket);
                      if (firstSocket) {
                        //первое подключение пользователя - контакты видят его онлайн
                        //(уже онлайн в другой сессии/вкладке - контактам ничего не рассылаем)
                        syncContactPresence(auth.id);
                      }
                    }
                    const {pubKey:_omitPubKey,...safeUser}=auth.user;
                    result.user=safeUser;
                    result.filesKey=common.issueFilesKey(request.keySocket);
                    result.rtcH264Off=(configs.rtc?.h264Off===true);
                  }
                  else {
                    result.id=auth.id;
                    result.timestamp=auth.timestamp;
                  }               
                  result.key=request.keySocket;
                  if ((!!ipInfo) && (!isRestore)) {
                    redis.client.del('ipinfo_'+ip);
                  }
                }
                else if (auth.twoFactorStep===true) {
                  //двухфакторная аутентификация: пароль верен и код отправлен на email (twoFactor.token),
                  //неверный код (twoFactor остаётся) или код недействителен (twoFactorExpired)
                  result.twoFactorStep=true;
                  result.message=auth.message;
                  if ((typeof auth.twoFactor==='object') && (auth.twoFactor!==null)) {
                    result.twoFactor=auth.twoFactor;
                  }
                  if (auth.twoFactorExpired===true) {
                    result.twoFactorExpired=true;
                  }
                  if ((isCode2fa) && (auth.message!==authUnavailableTxt)) {
                    //неверный/недействительный код - ошибка входа (защита от перебора, как и для пароля)
                    if (await common.checkErr(ipInfo,ip,'ip-'+ip+'; 2fa code error')) {
                      result.message=blockTxt;
                      delete result.twoFactor;
                      delete result.twoFactorExpired;
                    }
                  }
                }
                else {
                  //пароль в журнал не пишем (опечатка в нём - почти верный пароль, а журналы читают не только владельцы)
                  const text='ip-'+ip+'; login-'+((isRestore)?'(восстановление сессии)':String(dataP.login).substring(0,100));
                  if ((authServiceErr) || (auth.authMessage===authUnavailableTxt)) {
                    //l2 не ответил на вход - сбой сервиса, а не ошибка ввода: в счётчик неудачных попыток не идёт
                    result.message=authUnavailableTxt;
                  }
                  else if (isRestore) {
                    //отозванный/истёкший ключ сессии или неверная подпись при переподключении - не перебор пароля:
                    //общий IP не блокируем, а клиент сразу очистит недействительный keyAuth
                    result.message=(typeof auth?.authMessage==='string')?auth.authMessage.substring(0,300):'srv.wrongLoginPwd';
                  }
                  else if (await common.checkErr(ipInfo,ip,text)) {
                    result.message=blockTxt;
                  }
                  else {
                    //вход по корпоративной учетной записи (l2 forApi/authLdap.js): причина отказа домена (учетная запись
                    //отключена/заблокирована, истёк пароль, сервер каталога недоступен); неверные логин и пароль не различаются
                    result.message=(typeof auth?.authMessage==='string')?auth.authMessage.substring(0,300):'srv.wrongLoginPwd';
                  }
                  //console.log(text);
                }
                //wsf.send(JSON.stringify({type:'authRes',data:result}));
                if (isEsp32) {
                  wsf.send(`authRes,${JSON.stringify({data:result})}`);
                }
                else {
                  wsf.send(packMessageMP(`authRes`,encode({data:result})), { binary: true });
                }
                if ((!auth.res) && (result.twoFactorStep===true)) {
                  //token/результат ввода кода нужен клиенту целиком, а закрытие сокета может опередить разбор authRes:
                  //сокет закрывает сам клиент (иначе - таймер неавторизованного сокета), он остаётся неавторизованным
                  auth=false;
                }
                else if (!auth.res) {
                  //сначала на клиенте закроется соединение, а потом дойдет сообщение
                  //поэтому в закрытие сокета явно передаем причину
                  socDestroy(true,false,result.message);
                }
                else if (isEsp32) {
                  keysSocketsEsp32[result.id]=request.keySocket;
                  wsf.esp32Id=result.id;                
                  esp32Obj[result.id]={
                    place:dataP.place,
                    addr:dataP.addr,
                    ip,
                    keySocket:request.keySocket
                  }  
                }
              }

              const hasFields=(...fields)=>(dataP!==null) && fields.every(field=>Object.hasOwn(dataP,field));
              let prErrParams=(dataP?.pwd===true) && (!isRestore);
              if (isCode2fa) {
                prErrParams||=(typeof dataP.token2fa!=='string') || (typeof dataP.code2fa!=='string')
                  || (typeof dataP.pubKey!=='string') || (dataP.pubKey.length<80) || (dataP.pubKey.length>256)
                  || (!hasFields('visContacts','pwaEndpoint'));
              }
              else if (isRestore) {
                prErrParams||=(!hasFields('login','pwd','visContacts','pwaEndpoint','signature'))
                  || (typeof dataP.login!=='string') || (dataP.login.length===0) || (dataP.login.length>200)
                  || (typeof dataP.signature!=='string') || (dataP.signature.length<64) || (dataP.signature.length>200);
              }
              else if (type==='auth') {
                prErrParams||=(!hasFields('login','pwd','visContacts','pwaEndpoint'));
              }
              else {
                prErrParams||=!hasFields('webServerLogin','webServerPwd','login');
              }
              if (prErrParams) {
                authInProgress=false;
                console.log('Ошибка набора параметров '+ip);
                socDestroy();
                return;
              }
              //отказ до проверки пароля (вход заблокирован, сервис недоступен): причина - в authRes. Причина только в close()
              //до клиента не доходит - socDestroy сразу обрывает соединение (1006 без причины, форма входа без сообщения)
              const sendAuthFail=(message)=>{
                const data={auth:false,message};
                if (isCode2fa) {
                  data.twoFactorStep=true;
                }
                if (isEsp32) {
                  wsf.send(`authRes,${JSON.stringify({data})}`);
                }
                else {
                  wsf.send(packMessageMP(`authRes`,encode({data})), { binary: true });
                }
                socDestroy(true,false,message);
              }
              if (isRestore) {
                if ((!restoreChallenge) || (restoreChallenge.keyAuth!==dataP.login)) {
                  authInProgress=false;
                  sendAuthFail('srv.wrongLoginPwd');
                  return;
                }
                if (Date.now()>=restoreChallenge.exp) {
                  authInProgress=false;
                  sendAuthFail('srv.authChallengeExpired');
                  return;
                }
                if ((!api.hasOwnProperty('auth')) || (!api.auth.hasOwnProperty('restoreB1'))) {
                  authInProgress=false;
                  console.log('Отсутствует метод восстановления сессии api.auth.restoreB1');
                  sendAuthFail(authUnavailableTxt);
                  return;
                }
              }
              else if ((!api.hasOwnProperty('auth')) || (!api.auth.hasOwnProperty('set'))) {
                authInProgress=false;
                console.log('Отсутствует метод для авторизации api.auth.set');
                sendAuthFail(authUnavailableTxt);
                return;
              }
              let ipInfo,
                  authServiceErr=false;//l2 не ответил на вход (см. decodeAuthRes) - читает setAuth
              //блокируем одновременную отправку с одного ip множественных попыток авторизации
              const blockPrKey='ipinfo_bk_'+ip,
                    blockPrV=await setBlockPr(blockPrKey,500,300,wsf);
              if (blockPrV===false) {
                authInProgress=false;
                console.log(`Error set  blockPrV for auth`);
                socDestroy();
                return;
              }
              //читает и setAuth
              const blockTxt=srvMsg('srv.loginBlocked',{n:configs.auth.countSecondBlock});
              //ключ снимается при любом исходе: оставшись после исключения (EX 90), он задерживал бы все входы с этого ip
              try {
                if ((!isRestore) && (await redis.client.exists('ipinfo_'+ip))) {
                  ipInfo=await redis.client.get('ipinfo_'+ip);
                }
                if (!!ipInfo) {
                  if (ipInfo[0]==='2') {
                    console.log('Заблокированный пользователь '+ip+' пытается войти');
                    sendAuthFail(blockTxt);
                    return;
                  }
                }
                if (isRestore) {
                  //проверка подписи одноразового запроса в l2 (привязка к открытому ключу браузера, без привязки к IP)
                  // За время ожидания блокировки IP одноразовый запрос мог истечь.
                  if (Date.now()>=restoreChallenge.exp) {
                    sendAuthFail('srv.authChallengeExpired');
                    return;
                  }
                  if ((socCleaned) || (wsf.readyState!==WebSocket.OPEN)) {
                    return;
                  }
                  const res=await withTimeout(api.auth.restoreB1(
                    dataP.login,
                    buildRestoreChallengePayload(restoreChallenge),
                    dataP.signature,
                    dataP.visContacts,
                    dataP.pwaEndpoint,
                    common.normLang(dataP.lang),
                    ip,
                    userAgent,
                    redis.getB1Key()
                  ),authTimeout,false);
                  auth=decodeAuthRes(res);
                  if (auth===null) {
                    console.log('Нет ответа l2 на восстановление сессии (auth.restoreB1)',ip);
                    authServiceErr=true;
                    auth={res:false};
                  }
                }
                else if (isCode2fa) {
                  //проверка кода из email - привилегированный метод l2 (b1Key), сессия создаётся только при верном коде
                  if (api.auth.hasOwnProperty('set2faB1')) {
                    const res=await withTimeout(api.auth.set2faB1(
                      dataP.token2fa,
                      dataP.code2fa,
                      dataP.visContacts,
                      dataP.pwaEndpoint,
                      common.normLang(dataP.lang),
                      ip,
                      request.keySocket,
                      dataP.pubKey,
                      userAgent,
                      redis.getB1Key()
                    ),authTimeout,false);
                    auth=decodeAuthRes(res);
                    if (auth===null) {
                      console.log('Нет ответа l2 на проверку кода входа (auth.set2faB1)',ip);
                      auth={res:false,twoFactorStep:true,message:authUnavailableTxt};
                    }
                  }
                  else {
                    console.log('Отсутствует метод проверки кода входа api.auth.set2faB1');
                    auth={res:false,twoFactorStep:true,message:authUnavailableTxt};
                  }
                }
                else if (type==='auth') {
                  const res=await withTimeout(api.auth.set(
                    dataP.login,
                    dataP.pwd,
                    dataP.visContacts,
                    dataP.pwaEndpoint,
                    common.normLang(dataP.lang),
                    ip,
                    request.keySocket,
                    (typeof dataP.pubKey==='string')?dataP.pubKey:null,
                    userAgent
                  ),authTimeout,false);
                  auth=decodeAuthRes(res);
                  if (auth===null) {
                    //l2 недоступен, не ответил за authTimeout или ответил ошибкой выполнения метода
                    console.log('Нет ответа l2 на вход (auth.set)',ip);
                    authServiceErr=true;
                    auth={res:false};
                  }
                }
                else if (type==='authClient') {
                  const res=await api.auth.setClient({
                    webServerLogin:dataP.webServerLogin,
                    webServerPwd:dataP.webServerPwd,
                    login:dataP.login,
                    place:dataP.place,
                    addr:dataP.addr,
                    ip,
                    keySocket:request.keySocket
                  });
                  auth=JSON.parse(res).data;
                }
                //Ответ L2 может прийти уже после close и очистки сокета.
                if ((socCleaned) || (wsf.readyState!==WebSocket.OPEN)) {
                  const key=(isRestore)?dataP.login:request.keySocket;
                  if ((isAuthed()) && (auth.user?.authId) && (!keyHasOtherOpenSocket(key,wsf)) && (typeof api.auth.stateChangeB1==='function')) {
                    await api.auth.stateChangeB1(false,+auth.user.authId,redis.getB1Key());
                  }
                  auth=false;
                  return;
                }
                await setAuth();
              } finally {
                authInProgress=false;
                await redis.client.del(blockPrKey).catch((err)=>console.log('Ошибка снятия блокировки входа',blockPrKey,err));
              }
            }
            else {
              socDestroy();
            }
          }
          else if (authInProgress) {
            return;
          }
          else if (type==='method') {
            //console.log('Received: ' + dataP);
            //только после завершённого входа: пока идёт проверка пароля/кода, auth - уже объект (ответ l2), но res=false
            if (isAuthed()) {
              const nameGW='methodRes';
              let method,id;
              try {
                tekIndexZ=eventData.indexOf(',');
                method=eventData.substring(0,tekIndexZ);
                eventData=eventData.substring(tekIndexZ+1);
                if ((!camMethods.hasOwnProperty(method)) && ((!apiStr.hasOwnProperty(method)) || (!isBrowserMethod(method)))) {
                  console.log('Попытка вызова несуществующего метода '+method);
                  socDestroy(true,true);
                  return;
                }              
                tekIndexZ=eventData.indexOf(',');
                id=eventData.substring(0,tekIndexZ);
                eventData=eventData.substring(tekIndexZ+1);              
                const args=JSON.parse(eventData);
                if (!Array.isArray(args)) {
                  throw new Error('Параметры метода - не массив');
                }
                if (camMethods.hasOwnProperty(method)) {
                  camMethods[method](args).then((resApi)=>{
                    if (wsf.readyState===WebSocket.OPEN) {
                      wsf.send(packMessageMP(`${nameGW},${id}`,encode({data:resApi})), { binary: true });
                    }
                  }).catch((err)=>{
                    console.error('Ошибка camMethods '+method,err);
                    if (wsf.readyState===WebSocket.OPEN) {
                      wsf.send(packMessageMP(`${nameGW},${id}`,encode({error:'srv.methodError'})), { binary: true });
                    }
                  });                  
                }
                else {
                  args.push(request.keySocket);
                  apiStr[method](...args).then((resApi)=>{
                    if (wsf.readyState!==WebSocket.OPEN) {
                      return;
                    }
                    if (typeof resApi==='undefined') {
                      wsf.send(packMessageMP(`${nameGW},${id}`,encode({data:'No result'})), { binary: true });
                    }
                    else if (isBinBuf(resApi)) {
                      wsf.send(packMessageMP(`${nameGW},${id}`,resApi), { binary: true });                  
                    }
                    else {
                      wsf.send(packMessageMP(`${nameGW},${id}`,encode({error:'srv.methodError'})), { binary: true });
                    }
                  }).catch((err)=>{
                    console.error('Ошибка apiStr '+method,err);
                    if (wsf.readyState===WebSocket.OPEN) {
                      wsf.send(packMessageMP(`${nameGW},${id}`,encode({error:'srv.methodError'})), { binary: true });
                    }
                  });
                }
              } catch (err) {
                console.error('Ошибка вызова method '+((typeof method!=='undefined')?method:String(data)),err);
                if (typeof id!=='undefined') {
                  wsf.send(`${nameGW},${id},error`);
                }
              }
            }                    
            else {
              console.log('Неавторизованный пользователь пытается выполнить метод');
              socDestroy(true,true);
            }
          }
          else if (type==='methodUnidirectional') {
            //console.log('Received: ' + dataP);
            if (isAuthed()) {
              let method;
              try {
                tekIndexZ=eventData.indexOf(',');
                method=eventData.substring(0,tekIndexZ);
                eventData=eventData.substring(tekIndexZ+1);
                if ((!apiStr.hasOwnProperty(method)) || (!isBrowserMethod(method))) {
                  console.log('Попытка вызова несуществующего метода '+method);
                  socDestroy(true,true);
                  return;
                }              
                const args=JSON.parse(eventData);
                if (!Array.isArray(args)) {
                  throw new Error('Параметры метода - не массив');
                }
                args.push(request.keySocket);
                await apiStr[method](...args);
                if ((method==='esp32.sensorsValues.add') && (typeof args[0]==='object') 
                    && (typeof args[0]['id']==='number') && (typeof args[0]['params']==='object')) {
                  //записываем в состояние есп32 время последнего получения показаний от датчиков                              
                  esp32Obj[wsf.esp32Id].lastSensorsValuesAdd=performance.now();    
                  //отпрвляем всем есп32-слушателям значения показаний
                  if (keysIdsForEsp32SensorWSout.hasOwnProperty(args[0]['id'])) {              
                    for (const oneEsp32Id of keysIdsForEsp32SensorWSout[args[0]['id']]) {
                      if ((keysSocketsEsp32.hasOwnProperty(oneEsp32Id)) && (keysSockets.hasOwnProperty(keysSocketsEsp32[oneEsp32Id]))) {
                        keysSockets[keysSocketsEsp32[oneEsp32Id]].send(`updWsOut,${args[0]['id']},${JSON.stringify({vals:args[0]['params']})}`);  
                      }
                    }
                  }
                }
              } catch (err) {
                console.error('Ошибка вызова methodUnidirectional '+((typeof method!=='undefined')?method:String(data)),err);
              }
            }
            else {
              console.log('Неавторизованный пользователь пытается выполнить метод');
              socDestroy();
            }
          }
          else if (type==='methodClientRes') {
            if (isAuthed()) {
              try {
                  //console.log('dataP.data',dataP.data);
                  tekIndexZ=eventData.indexOf(',');
                  const id=eventData.substring(0,tekIndexZ);
                  eventData=eventData.substring(tekIndexZ+1);
                  if (resolveClientObj.hasOwnProperty(id)) {
                    //c id все правильно
                    resolveClientObj[id].wsf.send(`methodClientRes,${resolveClientObj[id].id},${eventData}`);
                    delete resolveClientObj[id];
                  }
              } catch (err) {
                console.log('Ошибка передачи ответа от клинта серверу');
                console.error(err);
              }
            }
            else {
              console.log('Неавторизованный пользователь пытается передать результат выполнения метода');
              socDestroy();
            }
          }
          else if (type==='methodFrontRes') {
            //console.log('Received: ' + dataP);
            tekIndexZ=eventData.indexOf(',');
            const id=eventData.substring(0,tekIndexZ);
            eventData=eventData.substring(tekIndexZ+1);
            if (!!resolveObj[id]) {
              resolveObj[id].resolve(eventData);
              delete resolveObj[id];
            }
          }          
          else if (type==='ping') {
            //активная проверка соединения клиентом (после возвращения в приложение / восстановления сети)
            if ((isAuthed()) && (wsf.readyState===WebSocket.OPEN)) {
              wsf.isAlive=true;
              wsf.send(`pong,${String(eventData || '').substring(0,32)}`);
            }
          }
          else if (type==='clientBeforeUnload') {
            wsf.beforeUnload=true;
            //clearRoomMember(true);
          }
        }
    } catch (err) {
      if (!!wsfModuleName) {
        console.log('Error for microserver'+(!!wsfModuleName)?wsfModuleName:data,err);
      }
      else {
        console.log('Error for auth/authClient',err);
      }
      //socket - TCP-сокет соединения (handleUpgrade): close() у него нет, а исключение здесь (обработчик async,
      //вне try) было необработанным отказом - он завершал весь процесс main со всеми соединениями и звонками
      try {
        socket.destroy();
      } catch (errDestroy) {
        //уже закрыт
      }
    }
  });
  wsf.on('close', async ()=> {
    socketsBySid.delete(wsf.sid);
    socDestroy(false);
    //media узнаёт о закрытии и тогда, когда socDestroy не дошёл до очистки (привязка ключа уже снята)
    if ((typeof mediaRid==='string') && (!mediaSocketClosed)) {
      mediaSocketClosed=true;
      mediaPeer.notify('socketClosed',[wsf.sid]);
    }
  });
  wsf.on('error', function(error) {
    console.error('Ошибка соединения:', error);
  });
};
wss.on('connection', onWsConnection);
wssGateway.on('connection', onWsConnection);

//очистка подвисших сокетов, продление ключа 
const interval = setInterval(async ()=> {
  for (const key in keysSockets) {
    //все вкладки с этим ключом (socketsByKey), а не только закреплённая - иначе зависшие старые вкладки не закрывались бы
    for (const ws of socketsOfKey(key)) {
      try {
        if ((ws.hasOwnProperty('typeWs')) && (ws.typeWs!=='gateway')) {
          if (!ws.isAlive) {
            //clearRoomMember(true);
            ws.isClearAuto=true;
            ws.close();
            continue;
          }
          ws.isAlive = false;
          ws.ping();
        }
      } catch (err) {
        console.log(`Error processing socket ${key}:`, err);
      }
    }
  }
},
120000//120с
);

setInterval(async () => {
  const extendedAuthIds=[];
  for (const key of Object.keys(keysSockets)) {
    const ws = keysSockets[key];
    try {
      if ((ws.hasOwnProperty('typeWs')) && (ws.typeWs!=='gateway') && (ws.isAlive)) {           
        // Продлеваем индекс вместе с действующей сессией. EXPIRE не создаёт ключ.
        const extended=await redis.client.expire('usr_'+key,configs.redis.ex);
        if (extended) {
          if ((Number.isInteger(ws._uid)) && (ws._uid>0)) {
            await redis.client.expire('sessions:'+ws._uid,configs.redis.ex);
          }
          if ((Number.isInteger(ws._authId)) && (ws._authId>0)) {
            extendedAuthIds.push(ws._authId);
          }
        }
        else if (ws._authId>0) {
          for (const socket of socketsOfKey(key)) {
            socket._kick?.('Auth revoked');
          }
        }
      }  
    } catch (err) {
      console.log(err);
    }
  }
  if ((extendedAuthIds.length>0) && (typeof api.auth?.touchSessionsB1==='function')) {
    try {
      for (let i=0;i<extendedAuthIds.length;i+=5000) {
        await api.auth.touchSessionsB1(extendedAuthIds.slice(i,i+5000),redis.getB1Key());
      }
    } catch (err) {
      console.log('touchSessionsB1 err',err);
    }
  }
}, 1800000); // 30 минут

//проверяем что на есп32 приходят показания от датчиков
const timeWarningEsp32=180;//секунд
const intervalEsp32 = setInterval(function ping() {
  if ((api.hasOwnProperty('esp32')) && (api.esp32.hasOwnProperty('sensorsValues')) && (api.esp32.sensorsValues.hasOwnProperty('sendEmailEsp32State'))) {    
    const tekTime=performance.now();
    for (const key in esp32Obj) {
      const delta=(tekTime-esp32Obj[key].lastSensorsValuesAdd)/1000;
      if (delta>timeWarningEsp32) {
        api.esp32.sensorsValues.sendEmailEsp32State(
          {
            subject:'отсутствие переданных показаний',
            place:esp32Obj[key].place,
            addr:esp32Obj[key].addr,
            msg:`Переданные показания отсутствуют более ${delta} секунд`
          },
          esp32Obj[key].keyAuth
        )
      }
    }
  }
}, timeWarningEsp32*1000);

//периодическая чистка "подвисших промисов"
const timeoutFp=timeForRecover*1.1*1000;
const myIntAutoClear= setInterval(()=>{
  const tekTime=performance.now();
  const oneResolveClear=(resolveIn,txtIn,resolveFuncIn)=>{
    let countDelPr=0;
    for (var key in resolveIn) {
      try {
        const keyTime=resolveIn[key].time,
              delta=(tekTime-keyTime)/1000;
        if (delta>timeForRecover) {
            ++countDelPr;
            resolveFuncIn(resolveIn[key]);
            console.log(`Промис ${txtIn} ${key} очищен по истечении ${common.secondstotime(delta)}`);
            delete resolveIn[key];
        }
      } catch (err) {
        console.log(`Ошибка автоматической очистки промисов для ${txtIn} для ${key}`);
        console.error(err);
      }
    }
    console.log(`Автоматически очищено ${countDelPr} промисов для ${txtIn}`);
  }

  oneResolveClear(resolveObj,'методов',(resOne)=>resOne.resolve(false));
  oneResolveClear(resolveBalanceObj,'балансировки',(resOne)=>resOne.resolve(false));
  oneResolveClear(resolveClientObj,'методов д.клиентов',(resOne)=>resOne.wsf.send(`methodClientRes,${resOne.id},${JSON.stringify({data:false})}`));
},timeoutFp);

wss.on('close', function close() {
  clearInterval(interval);
  clearInterval(intervalEsp32);
  clearInterval(myIntAutoClear);
});

//'k_blok_'+req.headers['key']
const setBlockPr=(keyIn,delayIn,maxCountI,wsfIn)=>new Promise(async (resolve) => {
  //механизм блокировки одновременного изменения ключей
  try {
    if (typeof delayIn!=='number') {
        delayIn=50;
    }
    if (typeof maxCountI!=='number') {
        maxCountI=1000;
    }
    let tekCountI=0;
    let blockPr=await redis.client.sendCommand(['SET', keyIn, 'v', 'NX','EX', '90']);
    const setBlockPrR=()=>{
      setTimeout(async () => {
        try {
          if ((wsfIn) && (wsfIn.readyState!==WebSocket.OPEN)) {
            resolve(false);
            return;
          }
          blockPr=await redis.client.sendCommand(['SET', keyIn, 'v', 'NX','EX', '90']);
          if (blockPr==='OK') {
              //console.log(tekCountI);
              resolve(blockPr);
          }
          else {
            ++tekCountI;
            if (tekCountI>maxCountI) {
              console.log('Превышено максимальное кол-во циклов ожидания блокировки ключа для '+keyIn);
              resolve(false);
            }
            else {
              setBlockPrR();  
            }
          }
        } catch (err) {
          console.log(`Ошибка блокировки ключа ${keyIn}`);
          console.error(err);
          resolve(false);
        }  
      }, delayIn);
    }
    if (blockPr!=='OK') {
      setBlockPrR();    
    }
    else {
      resolve(blockPr);
    }
  } catch (err) {
    console.log(`Ошибка блокировки ключа ${keyIn}`);
    console.error(err);
    resolve(false);
  }
});

module.exports={
  server:wss,
  serverGateway:wssGateway,
  keysSockets,
  api,
  callL2,
  relayApi
};
