import React,{ useState,useRef,useEffect,useMemo } from 'react';
import { useIntl } from 'react-intl';
import Loading from '../components/Loading';
import AlertPlus from '../components/AlertPlus';
import VideoChat from '../components/VideoChat';
import Container from 'react-bootstrap/Container';
import Row from 'react-bootstrap/Row';
import Col from 'react-bootstrap/Col';
import { FaPhoneAlt, FaPhoneSlash, FaVideo, FaWindowMinimize, FaExpand } from 'react-icons/fa';

import {api,setCallbackWs,delCallbackWs,sendPwaPush,getScreenStream,isScreenShareSupported,applyCallControl} from '../ws.js';
import {getAuth} from '../system.js';
import useStoreVideoCall from '../store/videoCall';
import {getUserMediaSettings,trackAudioOutput} from '../store/mediaSettings';
import {selectContactByGroupId} from '../Aside';
import {tx,txs} from '../i18n.js';

//---------- звонки из чата ----------

//причины videoCallStop - ключи messages.js vc.stop.<причина>
const stopReasons=['ended','rejected','busy','noAnswer','answeredElsewhere','rejectedElsewhere','kicked','joinRejected','joinTimeout','joinCanceled','mediaError','callsDisabled'];

//блокировка входа после исключения (дополнение к сообщению kicked, которое заканчивается без точки)
const kickBans=['hour','call','forever'];

//текст уведомления о завершении звонка (videoCallStop)
const stopNoticeText=(params)=>tx(`vc.stop.${(stopReasons.includes(params.reason))?params.reason:'ended'}`)
  +(((params.reason==='kicked') && (kickBans.includes(params.ban)))?tx(`vc.kickBan.${params.ban}`):'');

//videoCallStop, пришедшие, пока звонок ещё не получил callId: текстовое уведомление сервера обрабатывается сразу,
//а ответ на callStart/roomJoin (msgpack) декодируется асинхронно и может прийти позже
//(например, занятый абонент отклоняет вызов автоматически) - иначе остановка терялась бы
let pendingCallStops=[];

//звонок callId уже завершён сервером (остановка пришла до получения callId) - закрыть его с уведомлением;
//reasons - причины, возможные для только что начатого звонка (ключ комнаты переиспользуется, и запоздалая
//остановка прошлого звонка с тем же callId, например 'ended', не должна закрыть новый)
const takePendingCallStop=(callId,reasons)=>{
  const stops=pendingCallStops;
  pendingCallStops=[];
  const stop=stops.find(el=>((el.callId===callId) && (reasons.includes(el.reason))));
  if (stop) {
    stopCallScreenStream();
    useStoreVideoCall.getState().clearCall();
    callNotice(stopNoticeText(stop));
    return true;
  }
  return false;
}

//сообщения о приглашённом во время звонка, который не подключился (звонок при этом продолжается)
//состояния - ключи messages.js vc.invite.<состояние>
const inviteStates=['rejected','noAnswer','busy','kicked'];

//id текущего пользователя (числом - как в сообщениях сервера)
const getSelfId=()=>+getAuth()?.id;

//ссылка на личную комнату по её ключу (идентификатору звонка); null - звонок не в личной комнате
export const roomLinkFor=(roomKey)=>(((typeof roomKey==='string') && (/^[A-Za-z0-9_-]{22}$/.test(roomKey)))
  ?`${window.location.origin}/#/room/${roomKey}`
  :null);

//показ сообщения в окне звонка (регистрирует VideoCallWindow)
let callNoticeFn=null;
//text - текст или ключ сервера (srv.*, ответы звонка msg)
const callNotice=(text)=>{
  if (typeof callNoticeFn==='function') {
    callNoticeFn(text);
  }
  else {
    alert(txs(text));
  }
}

//сигналы videoCallState, пришедшие до получения callId (собеседник ответил очень быстро)
let pendingCallStates=[];

const applyCallState=(params)=>{
  const st=useStoreVideoCall.getState();
  if (st.call===null) {
    return;
  }
  if (st.call.callId===null) {
    pendingCallStates.push(params);
    return;
  }
  if (st.call.callId!==params.callId) {
    return;
  }
  //разговор идёт, а кто-то из позванных (в т.ч. приглашённых кнопкой "+") не подключился - сообщаем, звонок продолжается
  if ((st.call.status==='active') && (inviteStates.includes(params.state))) {
    const fio=params.user?.fio || st.call.participants?.[params.userId]?.fio || tx('vc.participant');
    callNotice(tx(`vc.invite.${params.state}`,{fio}));
  }
  const participants={...st.call.participants};
  participants[params.userId]={
    ...(participants[params.userId] || {id:params.userId}),
    ...(params.user || {}),
    state:params.state
  };
  const patch={participants};
  if ((params.state==='accepted') && (st.call.status==='outgoing')) {
    patch.status='active';
    patch.begTime=Date.now();
  }
  st.patchCall(patch);
}

//собеседники из списка участников комнаты (без себя) в формате call.participants
const participantsFromRoom=(room)=>{
  const selfId=getSelfId(),
        participants={};
  for (const p of (room?.participants || [])) {
    if (+p.id!==selfId) {
      participants[p.id]={...p};
    }
  }
  return participants;
}

//снимки комнаты (videoCallRoom), пришедшие до получения callId
let pendingRoomStates=[];

//список участников комнаты, организатор и ожидающие одобрения (сервер присылает при каждом изменении)
const applyRoomState=(params)=>{
  const st=useStoreVideoCall.getState();
  if (st.call===null) {
    return;
  }
  if (st.call.callId===null) {
    pendingRoomStates.push(params);
    return;
  }
  if ((st.call.callId!==params.callId) || (st.call.status==='joining') || (st.call.status==='incoming')) {
    return;
  }
  const prevOrganizerId=st.call.room?.organizerId,
        selfId=getSelfId();
  st.patchCall({room:params,participants:participantsFromRoom(params)});
  if ((prevOrganizerId!==undefined) && (prevOrganizerId!==params.organizerId)) {
    const fio=(params.participants || []).find(p=>+p.id===+params.organizerId)?.fio;
    callNotice((+params.organizerId===selfId)?tx('vc.youOrganizer'):tx('vc.organizerIs',{fio:fio || tx('vc.participantLc')}));
  }
}

//применить сигналы, пришедшие пока звонок ещё не получил callId
const flushPendingCallSignals=()=>{
  const states=pendingCallStates,
        rooms=pendingRoomStates;
  pendingCallStates=[];
  pendingRoomStates=[];
  for (const params of states) {
    applyCallState(params);
  }
  for (const params of rooms) {
    applyRoomState(params);
  }
}

//потоки, полученные перед звонком с демонстрацией экрана (передаются в компонент VideoChat):
//микрофон и выбранный экран
let callScreenStream=null,
    callMicStream=null;

const stopCallScreenStream=()=>{
  for (const s of [callScreenStream,callMicStream]) {
    if (s) {
      s.getTracks().forEach(t=>t.stop());
    }
  }
  callScreenStream=null;
  callMicStream=null;
}

//начать звонок в чат/группу (вызывается из Chat.jsx/Aside.jsx прямо из обработчика клика)
//groupInfo - текущий чат из useStoreChat, video - видеозвонок (false - аудио)
//opts.screen - звонок с демонстрацией экрана: сначала выбор экрана, камера не используется
//возвращает {ok:true}, {canceled:true} (пользователь не выбрал экран) или {err:'текст ошибки'}
export const startVideoCall=async (groupInfo,video,opts={})=>{
  const st=useStoreVideoCall.getState();
  if (st.call!==null) {
    return {err:tx('vc.alreadyInCall')};
  }
  if (!groupInfo?.chat_groups_id) {
    return {err:tx('vc.noChat')};
  }
  if ((!navigator.mediaDevices) || (!navigator.mediaDevices.getUserMedia)) {
    return {err:tx('vc.noCalls')};
  }
  const isScreen=(opts?.screen===true);
  stopCallScreenStream();
  if (isScreen) {
    if (!isScreenShareSupported()) {
      return {err:tx('vc.noScreenShare')};
    }
    //порядок как при демонстрации из идущего видеозвонка: сначала микрофон, потом выбор экрана.
    //запрос микрофона во время уже запущенного захвата экрана (PipeWire в Linux) приводил к падению Chrome
    try {
      //микрофон - выбранный в настройках (store/mediaSettings)
      callMicStream=await getUserMediaSettings({audio:true});
    } catch (err) {
      //микрофона нет или доступ запрещен - звонок только с демонстрацией экрана
      console.log('микрофон недоступен, звонок только с демонстрацией экрана',err);
      callMicStream=null;
    }
    //выбор экрана/окна/вкладки до начала вызова
    try {
      callScreenStream=await getScreenStream('monitor');
    } catch (err) {
      stopCallScreenStream();
      if ((err?.name==='NotAllowedError') || (err?.name==='AbortError')) {
        return {canceled:true};
      }
      if (err?.name==='InvalidStateError') {
        //браузер не открыл выбор экрана: истекло действие пользователя, пока шел запрос доступа к микрофону
        return {err:tx('vc.micGotPressAgain')};
      }
      console.error('getDisplayMedia err',err);
      return {err:tx('vc.screenFailed',{err:String(err?.message || err)})};
    }
    if (useStoreVideoCall.getState().call!==null) {
      //пока выбирали экран, пришел входящий звонок
      stopCallScreenStream();
      return {err:tx('vc.alreadyInCall')};
    }
  }
  pendingCallStates=[];
  pendingCallStops=[];
  st.setCall({
    callId:null,
    status:'starting',
    video:(isScreen)?true:video,
    screen:isScreen,
    groupId:groupInfo.chat_groups_id,
    groupType:groupInfo.chat_groups_type,
    groupName:'',
    isInitiator:true,
    participants:{}
  });
  let res;
  try {
    res=await api.webRtc({type:'callStart',groupId:groupInfo.chat_groups_id,video:(isScreen) || (video===true),screen:isScreen});
  } catch (err) {
    console.error('callStart err',err);
  }
  if (useStoreVideoCall.getState().call?.status!=='starting') {
    //звонок отменили, пока ждали ответа сервера
    stopCallScreenStream();
    if (res?.type==='callStarted') {
      api.webRtc({type:'callEnd',callId:res.callId});
    }
    return {ok:true};
  }
  if (res?.type!=='callStarted') {
    stopCallScreenStream();
    st.clearCall();
    return {err:txs(res?.msg) || tx('vc.startFailed')};
  }
  //вызов уже завершён сервером, пока ждали ответа (например, занятый абонент отклонил его автоматически)
  if (takePendingCallStop(res.callId,['rejected','busy'])) {
    return {ok:true};
  }
  const participants={};
  for (const user of (res.users || [])) {
    participants[user.id]={...user,state:'ringing'};
  }
  st.setCall({
    callId:res.callId,
    status:'outgoing',
    video:res.video,
    screen:isScreen,
    groupId:res.groupId,
    groupType:res.groupType,
    groupName:res.groupName,
    from:res.from,
    isInitiator:true,
    participants,
    room:res.room || null
  });
  flushPendingCallSignals();
  return {ok:true};
}

//вход в личную комнату по ссылке #/room/<ключ> (маршрут RoomJoin):
//владелец открывает свою комнату, позванные ранее входят сразу, остальные ждут решения организатора
//возвращает {ok:true}, {ok:true,pending:true} или {err:'текст ошибки'} (ошибка показывается в окне звонка)
export const joinRoomByKey=async (roomKey)=>{
  const st=useStoreVideoCall.getState();
  if (st.call!==null) {
    if ((st.call.callId===roomKey) || (st.call.roomKey===roomKey)) {
      //уже в этой комнате (или вход уже идёт)
      return {ok:true};
    }
    const errText=tx('vc.finishToJoin');
    callNotice(errText);
    return {err:errText};
  }
  pendingCallStops=[];
  st.setCall({
    callId:null,
    roomKey,
    status:'starting',
    video:true,
    groupType:0,
    groupName:tx('vc.room'),
    isInitiator:false,
    participants:{}
  });
  let res;
  try {
    res=await api.webRtc({type:'roomJoin',roomKey});
  } catch (err) {
    res={msg:err?.message};
  }
  if (useStoreVideoCall.getState().call?.status!=='starting') {
    //вход отменили, пока ждали ответа сервера
    if (((res?.type==='roomJoined') || (res?.type==='roomJoinPending')) && (res.callId)) {
      api.webRtc({type:'callEnd',callId:res.callId});
    }
    return {ok:true};
  }
  //запрос на вход уже решён/снят сервером, пока ждали ответа
  if (((res?.type==='roomJoined') || (res?.type==='roomJoinPending'))
      && (takePendingCallStop(res.callId,['joinRejected','joinTimeout','joinCanceled','kicked']))) {
    return {ok:true};
  }
  if (res?.type==='roomJoined') {
    st.setCall({
      callId:res.callId,
      status:'active',
      begTime:Date.now(),
      video:res.video,
      screen:false,
      groupId:res.groupId,
      groupType:res.groupType,
      groupName:res.groupName,
      from:res.from,
      isInitiator:(+res.ownerId===getSelfId()),
      participants:participantsFromRoom(res.room),
      room:res.room || null
    });
    flushPendingCallSignals();
    return {ok:true};
  }
  if (res?.type==='roomJoinPending') {
    st.setCall({
      callId:res.callId,
      status:'joining',
      video:res.video,
      screen:false,
      groupId:null,
      groupType:0,
      groupName:res.groupName,
      from:res.owner,
      isInitiator:false,
      participants:{},
      room:null
    });
    return {ok:true,pending:true};
  }
  st.clearCall();
  const errText=txs(res?.msg) || tx('vc.joinFailed');
  callNotice(errText);
  return {err:errText};
}

//действие организатора над участником (панель "Участники", запросы на вход):
//accept | reject | organizer | muteAudio | stopVideo | kick (extra.ban: none | hour | call | forever)
export const callRoomAction=async (action,userId,extra={})=>{
  const call=useStoreVideoCall.getState().call;
  if (!call?.callId) {
    return null;
  }
  let res;
  try {
    res=await api.webRtc({type:'roomAction',callId:call.callId,action,userId,...extra});
  } catch (err) {
    res={msg:err?.message};
  }
  if (res?.type!=='roomActionDone') {
    callNotice(res?.msg || tx('vc.actionFailed'));
  }
  return res;
}

//---------- текстовый чат звонка (сообщения только на время звонка, в call.chat) ----------

//добавить/заменить сообщения (по id), порядок - по id
const mergeCallChat=(list,msgs)=>{
  const byId=new Map((list || []).map(m=>[m.id,m]));
  for (const m of msgs) {
    if (m?.id!==undefined) {
      byId.set(m.id,m);
    }
  }
  return [...byId.values()].sort((a,b)=>(a.id-b.id));
}

//сообщение от сервера: {callId,action:'add'|'edit',msg}
const applyCallChat=(params)=>{
  const st=useStoreVideoCall.getState();
  if ((st.call===null) || (st.call.callId!==params.callId) || (!params.msg)) {
    return;
  }
  st.patchCall({chat:mergeCallChat(st.call.chat,[params.msg])});
}

//история сообщений текущего звонка (при входе в звонок)
const loadCallChatHistory=async (callId)=>{
  let res;
  try {
    res=await api.webRtc({type:'callChatHistory',callId});
  } catch (err) {
    return;
  }
  const st=useStoreVideoCall.getState();
  if ((res?.type==='callChatHistory') && (st.call?.callId===callId) && (Array.isArray(res.messages))) {
    st.patchCall({chat:mergeCallChat(st.call.chat,res.messages)});
  }
}

//отправить сообщение / изменить своё (msgId); возвращает true при успехе
const sendCallChatRequest=async (request)=>{
  const call=useStoreVideoCall.getState().call;
  if (!call?.callId) {
    return false;
  }
  let res;
  try {
    res=await api.webRtc({...request,callId:call.callId});
  } catch (err) {
    res={msg:err?.message};
  }
  if ((res?.type==='callChatSent') || (res?.type==='callChatEdited')) {
    applyCallChat({callId:call.callId,msg:res.msg});
    return true;
  }
  callNotice(res?.msg || tx('vc.sendFailed'));
  return false;
}
export const callChatSend=(text)=>sendCallChatRequest({type:'callChatSend',text});
export const callChatEdit=(msgId,text)=>sendCallChatRequest({type:'callChatEdit',msgId,text});

//можно ли сейчас приглашать в звонок (кнопка "+" у контактов): разговор идёт или мы сами вызываем
export const canInviteToCall=(call)=>((call!==null) && (!!call?.callId) && ((call.status==='active') || (call.status==='outgoing')));

//пригласить в текущий звонок участников чата/группы groupInfo (строка контакта из списка):
//новая комната не создаётся, у приглашённых появляется окно входящего звонка в этот же звонок
//результат показывается в окне звонка; возвращает {ok:true} или {err:'текст ошибки'}
export const inviteToCall=async (groupInfo)=>{
  const call=useStoreVideoCall.getState().call;
  if (!canInviteToCall(call)) {
    return {err:tx('vc.noCall')};
  }
  let res;
  try {
    res=await api.webRtc({type:'callInvite',callId:call.callId,groupId:groupInfo.chat_groups_id});
  } catch (err) {
    res={msg:err?.message};
  }
  if (res?.type!=='callInvited') {
    const errText=txs(res?.msg) || tx('vc.inviteFailed');
    callNotice(errText);
    return {err:errText};
  }
  //в списке участников приглашённые появятся по videoCallState 'ringing' от сервера
  const names=(res.users || []).map(el=>el.fio).join(', ');
  const offline=(res.offline || []).map(el=>el.fio).join(', ');
  callNotice((offline)?tx('vc.invitedOffline',{names,offline}):tx('vc.invited',{names}));
  return {ok:true};
}

//простой сигнал вызова через WebAudio (без файлов)
const startRing=(isIncoming)=>{
  let ctx;
  try {
    ctx=new (window.AudioContext || window.webkitAudioContext)();
  } catch (err) {
    return ()=>{};
  }
  //сигнал - на аудиовыход из настроек (если браузер умеет выбирать выход для AudioContext);
  //при смене выхода в настройках во время сигнала он переключается туда же
  const output=trackAudioOutput(ctx);
  let stopped=false,
      timer=null;
  const beep=()=>{
    try {
      const osc=ctx.createOscillator(),
            gain=ctx.createGain(),
            t=ctx.currentTime;
      osc.frequency.value=(isIncoming)?620:440;
      gain.gain.setValueAtTime(0.0001,t);
      gain.gain.exponentialRampToValueAtTime(0.15,t+0.05);
      gain.gain.exponentialRampToValueAtTime(0.0001,t+0.9);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t+1);
    } catch (err) {}
  }
  //первый гудок - после переключения на выбранный выход (иначе он уходит на системный);
  //если переключение затянулось - не ждём дольше секунды
  Promise.race([
    output.ready.catch(()=>{}),
    new Promise(resolve=>setTimeout(resolve,1000))
  ]).then(()=>{
    if (stopped) {
      return;
    }
    beep();
    timer=setInterval(beep,(isIncoming)?2000:3500);
  });
  return ()=>{
    stopped=true;
    clearInterval(timer);
    output.release();
    ctx.close().catch(()=>{});
  }
}

const CallTimer=({begTime})=>{
  const [now,setNow]=useState(Date.now());
  useEffect(()=>{
    const timer=setInterval(()=>setNow(Date.now()),1000);
    return ()=>clearInterval(timer);
  },[]);
  const sec=Math.max(0,Math.floor((now-begTime)/1000)),
        h=Math.floor(sec/3600),
        m=Math.floor((sec%3600)/60),
        s=sec%60,
        pad=(v)=>String(v).padStart(2,'0');
  return <span>{(h>0)?`${h}:`:''}{pad(m)}:{pad(s)}</span>;
}

const callWindowStyle=`
  .vcw-overlay { position: fixed; inset: 0; z-index: 1060; background: rgba(12,14,20,.96); display: flex; flex-direction: column; color: #fff; }
  .vcw-overlay.vcw-min { inset: auto; right: 16px; bottom: 16px; width: 340px; height: 260px; border-radius: 12px;
    max-width: calc(100vw - 32px); max-height: calc(100dvh - 32px); --vcw-btn: min(38px, 10vw);
    box-shadow: 0 8px 32px rgba(0,0,0,.5); overflow: hidden; }
  .vcw-header { flex: 0 0 auto; display: flex; align-items: center; gap: 12px; padding: 8px 14px; background: rgba(255,255,255,.05); }
  .vcw-title { flex: 1 1 auto; min-width: 0; }
  .vcw-title .vcw-name { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .vcw-title .vcw-status { font-size: .8rem; color: #aab; }
  .vcw-hbtn { background: transparent; border: none; color: #fff; font-size: 1.1rem; padding: 4px 8px; }
  .vcw-body { flex: 1 1 auto; min-height: 0; }
  .vcw-min .rootVC .vc-controls { padding: 6px 8px 10px; gap: 6px; }
  .vcw-min .rootVC .vc-btn { flex: none; width: var(--vcw-btn); height: var(--vcw-btn); padding: 0; font-size: 1.125rem; }
  .vcw-min .rootVC .vc-people { bottom: calc(var(--vcw-btn) + 16px); }
  .vcw-min .vc-tile-local { display: none; }
  .vcw-min .rootVC .vc-grid { grid-template-columns: repeat(auto-fit, minmax(min(120px, 100%), 1fr));
    grid-auto-rows: 100%; gap: 4px; padding: 6px 8px; overflow: auto; }
  .vcw-min .rootVC .vc-tile { min-height: 0; min-width: 0; }
  .vcw-min .rootVC .vc-avatar { width: 64px; height: 64px; font-size: 1.5rem; }
  .vcw-incoming { position: fixed; z-index: 1061; left: 50%; top: 50%; transform: translate(-50%,-50%); width: 340px; max-width: calc(100vw - 32px);
    background: #1f2229; color: #fff; border-radius: 16px; padding: 24px; text-align: center; box-shadow: 0 12px 48px rgba(0,0,0,.6); }
  .vcw-incoming .vcw-avatar { width: 84px; height: 84px; border-radius: 50%; background: #4a5fc1; margin: 0 auto 12px;
    display: flex; align-items: center; justify-content: center; font-size: 2rem; font-weight: 600; animation: vcwPulse 1.5s infinite; }
  @keyframes vcwPulse { 0% { box-shadow: 0 0 0 0 rgba(74,95,193,.7); } 70% { box-shadow: 0 0 0 18px rgba(74,95,193,0); } 100% { box-shadow: 0 0 0 0 rgba(74,95,193,0); } }
  .vcw-incoming .vcw-actions { display: flex; justify-content: center; gap: 18px; margin-top: 20px; }
  .vcw-rbtn { width: 56px; height: 56px; border-radius: 50%; border: none; color: #fff; font-size: 1.3rem; display: inline-flex; align-items: center; justify-content: center; }
  .vcw-accept { background: #2bb24c; }
  .vcw-reject { background: #e0353b; }
  .vcw-notice { position: fixed; z-index: 1062; left: 50%; bottom: 24px; transform: translateX(-50%);
    color: #fff; padding: 8px 16px; border-radius: 8px; background-color: rgba(30,30,30,.9); }
  .vcw-requests { position: fixed; z-index: 1063; left: 50%; top: 16px; transform: translateX(-50%);
    display: flex; flex-direction: column; gap: 8px; width: 380px; max-width: calc(100vw - 32px); }
  .vcw-request { background: #2a2f3a; color: #fff; border-radius: 10px; padding: 10px 12px; box-shadow: 0 6px 20px rgba(0,0,0,.45);
    border-left: 4px solid #2f7de1; }
  .vcw-request-txt { font-size: .9rem; margin-bottom: 8px; word-break: break-word; }
  .vcw-request-btns { display: flex; gap: 8px; justify-content: flex-end; }
  .vcw-req-btn { border: none; border-radius: 6px; padding: 4px 12px; color: #fff; font-size: .85rem; }
  .vcw-req-accept { background: #2bb24c; }
  .vcw-req-reject { background: #e0353b; }
`;

//глобальное окно звонка: входящие/исходящие звонки и сам разговор
//монтируется один раз (в Main.jsx), чтобы звонок не прерывался при переходе между чатами
export function VideoCallWindow() {
  const call=useStoreVideoCall((state)=>state.call);
  const [minimized,setMinimized]=useState(false);
  const [notice,setNotice]=useState(null);
  const refNoticeTimer=useRef(null);
  const refLoading=useRef();

  const showNotice=(txt)=>{
    clearTimeout(refNoticeTimer.current);
    setNotice(txs(txt));
    refNoticeTimer.current=setTimeout(()=>setNotice(null),4000);
  }

  useEffect(()=>{
    callNoticeFn=showNotice;
    setCallbackWs('videoCallIncoming',(params)=>{
      const st=useStoreVideoCall.getState();
      if (st.call!==null) {
        //уже разговариваем - сообщаем, что занят
        if (st.call.callId!==params.callId) {
          api.webRtc({type:'callReject',callId:params.callId,busy:true});
        }
        return;
      }
      setMinimized(false);
      st.setCall({
        ...params,
        status:'incoming',
        isInitiator:false,
        participants:{}
      });
      if (document.visibilityState!=='visible') {
        try {
          sendPwaPush(
            tx((params.invite)?'vc.pushInvite':'vc.pushIncoming',{video:(params.video)?'yes':'no'}),
            (params.groupType===1)?params.from?.fio:`${params.from?.fio} (${txs(params.groupName)})`,
            [],
            {groupId:params.groupId}
          );
        } catch (err) {
          console.log('pwa push err',err);
        }
      }
    });
    setCallbackWs('videoCallState',applyCallState);
    setCallbackWs('videoCallStop',(params)=>{
      const st=useStoreVideoCall.getState();
      if ((st.call!==null) && (st.call.callId===null)) {
        //ответ сервера с callId ещё не пришёл - остановка применится по его приходу (takePendingCallStop)
        pendingCallStops.push(params);
        return;
      }
      if ((st.call===null) || (st.call.callId!==params.callId)) {
        return;
      }
      st.clearCall();
      showNotice(stopNoticeText(params));
    });
    //список участников, организатор, запросы на вход (организатору)
    setCallbackWs('videoCallRoom',applyRoomState);
    //текстовый чат звонка
    setCallbackWs('videoCallChat',applyCallChat);
    //организатор разрешил вход по ссылке
    setCallbackWs('videoCallJoinAnswer',(params)=>{
      const st=useStoreVideoCall.getState();
      if ((st.call===null) || (st.call.callId!==params.callId) || (st.call.status!=='joining') || (params.accepted!==true)) {
        return;
      }
      st.patchCall({
        status:'active',
        begTime:Date.now(),
        video:params.video,
        groupId:params.groupId,
        groupType:params.groupType,
        groupName:params.groupName,
        from:params.from,
        participants:participantsFromRoom(params.room),
        room:params.room || null
      });
      showNotice(tx('vc.admitted'));
    });
    //организатор выключил микрофон или видео участника (включить снова участник может сам)
    setCallbackWs('videoCallControl',async (params)=>{
      const st=useStoreVideoCall.getState();
      if ((st.call===null) || (st.call.callId!==params.callId) || (st.call.status!=='active')) {
        return;
      }
      const res=await applyCallControl(params.action);
      const by=params.by?.fio || tx('vc.organizer');
      const texts={
        muteAudio:'vc.ctl.muteAudio',
        stopVideo:'vc.ctl.stopVideo',
        unmuteAudio:(res)?'vc.ctl.unmuteAudio':'vc.ctl.unmuteAudioFailed',
        resumeVideo:(res==='screen')?'vc.ctl.resumeScreen'
          :(res)?'vc.ctl.resumeVideo'
          :'vc.ctl.resumeVideoFailed'
      };
      showNotice(tx(texts[params.action] || 'vc.ctl.other',{by}));
    });
    //при обрыве WebSocket сервер немедленно выводит участника из звонка (callLeave) - сбрасываем локальный звонок и гудок
    setCallbackWs('videoCallWsClosed',()=>{
      const st=useStoreVideoCall.getState();
      if (st.call!==null) {
        st.clearCall();
        showNotice(tx('vc.callEnded'));
      }
    });
    return ()=>{
      callNoticeFn=null;
      delCallbackWs('videoCallIncoming');
      delCallbackWs('videoCallState');
      delCallbackWs('videoCallStop');
      delCallbackWs('videoCallRoom');
      delCallbackWs('videoCallChat');
      delCallbackWs('videoCallJoinAnswer');
      delCallbackWs('videoCallControl');
      delCallbackWs('videoCallWsClosed');
      clearTimeout(refNoticeTimer.current);
    }
  },[]);

  //звук вызова
  const status=call?.status;
  useEffect(()=>{
    if ((status==='incoming') || (status==='outgoing')) {
      return startRing(status==='incoming');
    }
  },[status]);

  //вошли в звонок - история текстового чата (сообщения, написанные до нашего входа)
  const chatCallId=((status==='active') || (status==='outgoing'))?call?.callId:null;
  useEffect(()=>{
    if (chatCallId) {
      loadCallChatHistory(chatCallId);
    }
  },[chatCallId]);

  const accept=async (withVideo)=>{
    const callId=call.callId,
          groupId=call.groupId;
    const res=await api.webRtc({type:'callAccept',callId});
    const st=useStoreVideoCall.getState();
    if (st.call?.callId!==callId) {
      return;
    }
    if (res?.type!=='callAccepted') {
      st.clearCall();
      showNotice(res?.msg || tx('vc.callEnded'));
      return;
    }
    //все, кто сейчас в звонке (при приглашении во время разговора звонивший мог уже выйти)
    const participants={};
    for (const user of ((Array.isArray(res.participants))?res.participants:[res.from])) {
      if (user?.id!==undefined) {
        participants[user.id]={...user,state:'accepted'};
      }
    }
    st.patchCall({
      status:'active',
      video:withVideo,
      begTime:Date.now(),
      participants:(res.room)?participantsFromRoom(res.room):participants,
      room:res.room || null
    });
    //активным становится контакт (чат/группа) звонящего, если сейчас выбран другой или открыт другой раздел
    selectContactByGroupId(groupId);
  }

  const reject=()=>{
    const callId=call.callId;
    useStoreVideoCall.getState().clearCall();
    api.webRtc({type:'callReject',callId});
  }

  const hangup=async ()=>{
    const {call,generation}=useStoreVideoCall.getState(),
          callId=call?.callId;
    if (callId) {
      //ждем подтверждения сервера не дольше 3 секунд
      await Promise.race([
        api.webRtc({type:'callEnd',callId}),
        new Promise(resolve=>setTimeout(resolve,3000))
      ]);
    }
    if (useStoreVideoCall.getState().generation===generation) {
      useStoreVideoCall.getState().clearCall();
    }
  }

  //параметры компонента VideoChat (стабильны в течение звонка)
  //video - в зависимостях: callId известен уже у входящего звонка, а "Ответить без видео" меняет video при ответе
  //(без этого компонент получал video из входящего вызова и включал камеру)
  const callId=call?.callId,
        callVideo=call?.video;
  const videoChatObj=useMemo(()=>({
    stateLoadObj:refLoading,
    callId,
    video:callVideo,
    //поток экрана, выбранный перед звонком (звонок с демонстрацией экрана без камеры)
    screenStream:(callId)?callScreenStream:null,
    //микрофон, полученный до выбора экрана (повторно во время захвата экрана не запрашиваем)
    micStream:(callId)?callMicStream:null,
    onHangup:hangup,
    onError:(err)=>{
      console.error('call media err',err);
      //звонок уже завершён или сменился, пока шло подключение - техническую ошибку не показываем
      if (useStoreVideoCall.getState().call?.callId!==callId) {
        return;
      }
      showNotice(tx('vc.callError',{err:String(err?.message || err)}));
      hangup();
    },
    //ошибки переключения камера/экран - звонок продолжается
    onNotice:showNotice,
    //действия организатора из панели "Участники"
    onRoomAction:callRoomAction,
    //ссылка на личную комнату (если звонок идёт в ней) - для приглашения по ссылке
    roomLink:roomLinkFor(callId),
    //текстовый чат звонка
    onChatSend:callChatSend,
    onChatEdit:callChatEdit
  }),[callId,callVideo]);

  //звонок завершён - останавливаем поток экрана (если его не успел остановить компонент VideoChat)
  useEffect(()=>{
    if (call===null) {
      stopCallScreenStream();
    }
  },[call]);

  const noticeBlock=(notice)?<div className='vcw-notice'>{notice}</div>:null;
  if (call===null) {
    return (noticeBlock)?<><style>{callWindowStyle}</style>{noticeBlock}</>:null;
  }

  const participantsArr=Object.values(call.participants || {}),
        inCallArr=participantsArr.filter(el=>el.state==='accepted');
  //в личный звонок пригласили ещё участников (кнопка "+") - в заголовке все собеседники
  const title=((call.groupType===1) && (inCallArr.length>1))
    ?inCallArr.map(el=>el.fio || tx('vc.participant')).join(', ')
    :(call.groupType===1 || !call.groupName)
    ?(call.isInitiator?(txs(call.groupName) || tx('vc.call')):(call.from?.fio || tx('vc.call')))
    :txs(call.groupName);

  if (call.status==='incoming') {
    return (
      <>
        <style>{callWindowStyle}</style>
        <div className='vcw-incoming'>
          <div className='vcw-avatar'>{(call.from?.fio || '?').trim().charAt(0).toUpperCase()}</div>
          <div style={{fontSize:'.9rem',color:'#aab'}}>
            {tx((call.invite)?'vc.inviteKind':'vc.incomingKind',{kind:(call.screen)?'screen':(call.video)?'video':'audio'})}
          </div>
          <div style={{fontSize:'1.2rem',fontWeight:600}}>{call.from?.fio}</div>
          {(call.invite)?<div style={{fontSize:'.85rem',color:'#aab'}}>{tx('vc.invitesYou')}</div>:null}
          {(call.groupType>1)?<div style={{fontSize:'.85rem',color:'#aab'}}>{tx('vc.inGroup',{name:call.groupName})}</div>:null}
          <div className='vcw-actions'>
            <button type='button' className='vcw-rbtn vcw-reject' title={tx('vc.reject')} onClick={reject}><FaPhoneSlash/></button>
            <button type='button' className='vcw-rbtn vcw-accept' title={tx('vc.answerNoVideo')} onClick={()=>accept(false)}><FaPhoneAlt/></button>
            {(call.video)?
              <button type='button' className='vcw-rbtn vcw-accept' title={tx('vc.answerVideo')} onClick={()=>accept(true)}><FaVideo/></button>
              :null
            }
          </div>
        </div>
        {noticeBlock}
      </>
    );
  }

  //вход по ссылке - ждём решения организатора
  if (call.status==='joining') {
    return (
      <>
        <style>{callWindowStyle}</style>
        <div className='vcw-incoming'>
          <div className='vcw-avatar'>{(call.from?.fio || '?').trim().charAt(0).toUpperCase()}</div>
          <div style={{fontSize:'1.1rem',fontWeight:600}}>{txs(call.groupName) || tx('vc.room')}</div>
          <div style={{fontSize:'.9rem',color:'#aab',marginTop:'.5rem'}}>{tx('vc.waitAdmit')}</div>
          <div className='vcw-actions'>
            <button type='button' className='vcw-rbtn vcw-reject' title={tx('vc.cancelRequest')} onClick={hangup}><FaPhoneSlash/></button>
          </div>
        </div>
        {noticeBlock}
      </>
    );
  }

  const statusText=(call.status==='starting')?tx('vc.connecting')
    :(call.status==='outgoing')?tx('vc.calling')
    :(call.begTime)?<CallTimer begTime={call.begTime}/>:tx('vc.talk');
  const waitingText=(call.status==='active')
    ?((call.groupType===0)?tx('vc.waitRoom')
      :((call.groupType>1) || (inCallArr.length>1))?tx('vc.inCall',{names:inCallArr.map(el=>el.fio).join(', ') || tx('vc.waitParticipants')})
      :tx('vc.connectingPeer'))
    :tx('vc.callingNames',{names:participantsArr.map(el=>el.fio).join(', ') || title});
  //запросы на вход по ссылке - видит и решает организатор
  const selfId=getSelfId(),
        joinRequests=((call.room) && (+call.room.organizerId===selfId))?(call.room.pending || []):[];

  return (
    <>
      <style>{callWindowStyle}</style>
      <div className={`vcw-overlay${(minimized)?' vcw-min':''}`}>
        <div className='vcw-header'>
          <div className='vcw-title'>
            <div className='vcw-name'>{tx('vc.kindTitle',{kind:(call.screen)?'screen':(call.video)?'video':'audio'})}: {title}</div>
            <div className='vcw-status'>{statusText}</div>
          </div>
          <button type='button' className='vcw-hbtn' title={(minimized)?tx('vc.expand'):tx('vc.minimize')} onClick={()=>setMinimized(!minimized)}>
            {(minimized)?<FaExpand/>:<FaWindowMinimize/>}
          </button>
        </div>
        <div className='vcw-body'>
          <Loading ref={refLoading} />
          {(call.callId)?
            <VideoChat
              key={call.callId}
              obj={{...videoChatObj,waitingText,room:call.room || null,selfId,chatMessages:call.chat || []}}
            />
            :
            <div className='rootVC'>
              <div className='vc-waiting' style={{flex:1,display:'flex',alignItems:'center',justifyContent:'center',color:'#ccc'}}>{statusText}</div>
              <div style={{display:'flex',justifyContent:'center',padding:'10px'}}>
                <button type='button' className='vcw-rbtn vcw-reject' title={tx('common.cancel')} onClick={hangup}><FaPhoneSlash/></button>
              </div>
            </div>
          }
        </div>
      </div>
      {(joinRequests.length>0)?
        <div className='vcw-requests'>
          {joinRequests.map(p=>
            <div className='vcw-request' key={p.id}>
              <div className='vcw-request-txt'>{tx('vc.asksJoin',{fio:<b>{p.fio}</b>})}</div>
              <div className='vcw-request-btns'>
                <button type='button' className='vcw-req-btn vcw-req-accept' onClick={()=>callRoomAction('accept',p.id)}>{tx('vc.accept')}</button>
                <button type='button' className='vcw-req-btn vcw-req-reject' onClick={()=>callRoomAction('reject',p.id)}>{tx('vc.reject')}</button>
              </div>
            </div>
          )}
        </div>
        :null
      }
      {noticeBlock}
    </>
  );
}

//---------- страница общего видеочата (маршрут /videochat) ----------

function VideoChatF() {
  const intl = useIntl();
  //хук-ссылки на элементы для удобной работы с ними
  const refAlertPlus=useRef(),
        refLoading=useRef();

  const videoChatObj={
    stateLoadObj:refLoading,
    onError:(err)=>{
      refAlertPlus.current?.handleShow?.(tx('vc.vcError',{err:String(err?.message || err)}));
    },
    onNotice:(text)=>{
      refAlertPlus.current?.handleShow?.(text);
    }
  }
  return (
    <div className="App">
      <div>
        <header style={{padding: '0 1rem'}}>
          <h1>
            {intl.formatMessage({ id: 'videoChat' })}
          </h1>
        </header>
      </div>
      <Loading ref={refLoading} />
      <AlertPlus ref={refAlertPlus}/>
      <Container fluid>
        <Row>
          <Col>
            <VideoChat obj={videoChatObj}/>
          </Col>
        </Row>
      </Container>
    </div>
  );
}

export default VideoChatF;
