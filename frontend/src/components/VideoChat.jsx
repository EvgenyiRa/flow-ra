import React from 'react';
import MultiselectAPI from './MultiselectAPI';
import MediaSettings from './MediaSettings';
import Dropdown from 'react-bootstrap/Dropdown';
import { FaMicrophone, FaMicrophoneSlash, FaVideo, FaVideoSlash, FaPhoneSlash, FaUsers, FaCrown, FaEllipsisV, FaTimes, FaLink,
  FaCommentDots, FaPen, FaPaperPlane, FaCheck } from 'react-icons/fa';
import { MdScreenShare, MdStopScreenShare, MdFullscreen, MdFullscreenExit } from 'react-icons/md';
import {setCam,leaveCam,startScreenShare,stopScreenShare,startCamera,stopCamera,setMicEnabled,isScreenShareSupported,applyMediaSettings} from '../ws.js';
import {tx,txs,getLangTag} from '../i18n.js';

const getInitials=(fio)=>{
  if (typeof fio!=='string' || fio.trim()==='') return '?';
  return fio.trim().split(/\s+/).slice(0,2).map(s=>s[0].toUpperCase()).join('');
}

//отказ пользователя в диалоге браузера (выбор экрана, доступ к камере) - не ошибка
const isUserCancel=(err)=>((err?.name==='NotAllowedError') || (err?.name==='AbortError'));

//obj:
//  stateLoadObj - ссылка на Loading
//  callId - ид звонка (если не задан - общая комната видеочата, как раньше)
//  video - видеозвонок (false - только аудио)
//  screenStream - заранее выбранный поток экрана (звонок с демонстрацией экрана без камеры)
//  onHangup() - нажата кнопка "Завершить"
//  onError(err) - ошибка подключения к звонку (звонок завершается)
//  onNotice(text) - сообщение пользователю без завершения звонка (например, камера недоступна)
class VideoChat extends React.Component {
  constructor(props) {
    super(props);
    const obj=this.props.obj || {};
    this.state = {
      camId:-888,
      remoteStreams:{},
      consumers:{},
      mediaReady:false,
      hasVideo:false,
      hasAudio:false,
      micOn:true,
      camOn:false,
      screenShare:false,
      //источник исходящего видео: 'camera' | 'screen' | 'none' (камера и экран не транслируются одновременно)
      videoSource:'none',
      //идёт переключение камера/экран
      switching:false,
      //у кого из участников выключен микрофон: {userId: true|false} (заполняется в ws.js по уведомлениям сервера)
      remoteMuted:{},
      //развернутое на весь экран видео: 'local' | id участника | null
      fullKey:null,
      //полноэкранный режим браузера недоступен - плитка растянута на всё окно средствами CSS
      fullFallback:false,
      //открыта панель "Участники"
      showPeople:false,
      //текстовый чат звонка: открыт, последнее просмотренное сообщение, поле ввода, редактируемое сообщение
      showChat:false,
      chatSeenId:0,
      chatText:'',
      chatEditId:null,
      chatSending:false
    };
    if (obj.callId) {
      //параметры для setCam - вход в комнату конкретного звонка
      this.callParams={
        callId:obj.callId,
        video:(obj.video!==false),
        //поток экрана, выбранный до звонка: камера не запрашивается, видео - только экран
        screenStream:obj.screenStream || null,
        //микрофон, полученный до выбора экрана
        micStream:obj.micStream || null
      };
    }
    this.multiselectCams={
      stateLoadObj:obj.stateLoadObj,
      label:tx('vcc.camera'),
      apiMethod:'getCamOut',
      id:"selectCam",
      multiple:false,
      handleChange:async (option, checked, thisV)=>{
        this.state.camId=thisV.state.checkedOptions;
      }
    };
    this.refLocalVС = React.createRef();
    //текстовый чат: список сообщений (прокрутка) и поле ввода
    this.refChatList=React.createRef();
    this.refChatInput=React.createRef();
    this.chatNearBottom=true;
    this.chatScrollToBottom=false;
    this.className='VideoChat';
    //вызывается из setCam при ошибке
    this.onMediaError=(err)=>{
      if (typeof obj.onError==='function') {
        obj.onError(err);
      }
    };
    this.notice=(text)=>{
      if (typeof obj.onNotice==='function') {
        obj.onNotice(text);
      }
      else {
        alert(txs(text));
      }
    };
  }

  componentWillUnmount() {
    document.removeEventListener('fullscreenchange',this.onFullscreenChange);
    document.removeEventListener('webkitfullscreenchange',this.onFullscreenChange);
    document.removeEventListener('keydown',this.onFullKeyDown);
    if (this.getFullscreenElement()?.closest?.('.rootVC')) {
      this.exitNativeFullscreen();
    }
    leaveCam(this);
  }

  componentDidMount() {
    document.addEventListener('fullscreenchange',this.onFullscreenChange);
    document.addEventListener('webkitfullscreenchange',this.onFullscreenChange);
    document.addEventListener('keydown',this.onFullKeyDown);
    setCam(this);
  }

  componentDidUpdate(prevProps,prevState) {
    //участник, чьё видео развернуто, вышел из звонка - сворачиваем
    const key=this.state.fullKey;
    if ((key!==null) && (key!=='local') && (!this.state.remoteStreams[key])) {
      if (!this.state.fullFallback) {
        this.exitNativeFullscreen();
      }
      this.setState({fullKey:null,fullFallback:false});
    }
    //текстовый чат открыт: всё прочитано; при открытии и новых сообщениях (если читатель внизу) - прокрутка вниз
    if (this.state.showChat) {
      const messages=(this.props.obj || {}).chatMessages || [],
            prevMessages=(prevProps.obj || {}).chatMessages || [],
            lastId=(messages.length>0)?messages[messages.length-1].id:0,
            prevLastId=(prevMessages.length>0)?prevMessages[prevMessages.length-1].id:0;
      if (lastId>this.state.chatSeenId) {
        this.setState({chatSeenId:lastId});
      }
      const list=this.refChatList.current;
      if ((list) && ((!prevState.showChat) || (this.chatScrollToBottom) || ((lastId!==prevLastId) && (this.chatNearBottom)))) {
        list.scrollTop=list.scrollHeight;
        this.chatScrollToBottom=false;
        this.chatNearBottom=true;
      }
    }
  }

  //---------- развернуть видео участника на весь экран ----------
  //используется полноэкранный режим браузера; где он недоступен (iPhone) - плитка растягивается на всё окно (fullFallback)

  getFullscreenElement=()=>(document.fullscreenElement || document.webkitFullscreenElement || null);

  exitNativeFullscreen=()=>{
    if (!this.getFullscreenElement()) {
      return Promise.resolve();
    }
    try {
      const res=(document.exitFullscreen)?document.exitFullscreen():document.webkitExitFullscreen?.();
      return Promise.resolve(res).catch(()=>{});
    } catch (err) {
      return Promise.resolve();
    }
  }

  //выход из полноэкранного режима кнопкой браузера/Esc
  onFullscreenChange=()=>{
    if ((this.state.fullKey!==null) && (!this.state.fullFallback) && (!this.getFullscreenElement())) {
      this.setState({fullKey:null});
    }
  }

  //Esc для растянутой плитки (в полноэкранном режиме браузер обрабатывает Esc сам)
  onFullKeyDown=(e)=>{
    if ((e.key==='Escape') && (this.state.fullKey!==null) && (this.state.fullFallback)) {
      this.setState({fullKey:null,fullFallback:false});
    }
  }

  //развернуть/свернуть плитку key ('local' - своё видео, иначе id участника)
  toggleFullscreen=async (key,e)=>{
    if (e) {
      e.stopPropagation();
    }
    const tile=e?.currentTarget?.closest?.('.vc-tile');
    if (this.state.fullKey===key) {
      if (!this.state.fullFallback) {
        await this.exitNativeFullscreen();
      }
      this.setState({fullKey:null,fullFallback:false});
      return;
    }
    //развернуто другое видео - сначала сворачиваем его
    if ((this.state.fullKey!==null) && (!this.state.fullFallback)) {
      await this.exitNativeFullscreen();
    }
    const request=(tile)?(tile.requestFullscreen || tile.webkitRequestFullscreen):null;
    if (request) {
      try {
        await Promise.resolve(request.call(tile));
        this.setState({fullKey:key,fullFallback:false});
        return;
      } catch (err) {
        console.log('[webrtc] полноэкранный режим недоступен, видео растягивается на всё окно',err);
      }
    }
    this.setState({fullKey:key,fullFallback:true});
  }

  //микрофон вкл/выкл: остальные участники получают уведомление и видят/перестают видеть значок выключенного микрофона
  toggleMic=()=>{
    const res=setMicEnabled(this,!this.state.micOn);
    if (res!==null) {
      this.setState({micOn:res});
    }
  }

  //выполнить переключение источника видео с блокировкой кнопок
  runSwitch=async (fn,errText)=>{
    this.setState({switching:true});
    try {
      await fn();
    } catch (err) {
      //звонок уже завершён (компонент закрыт во время переключения) - сообщать не о чем
      if ((!isUserCancel(err)) && (!this._closed)) {
        console.error(errText,err);
        this.notice(`${errText}: ${err?.message || err}`);
      }
    } finally {
      if (!this._closed) {
        this.setState({switching:false});
      }
    }
  }

  //камера: включена - выключить; выключена или идёт демонстрация экрана - включить камеру (экран останавливается)
  toggleCam=()=>{
    if (this.state.videoSource==='camera') {
      this.runSwitch(()=>stopCamera(this),tx('vcc.camOffFailed'));
    }
    else {
      this.runSwitch(()=>startCamera(this),tx('vcc.camOnFailed'));
    }
  }

  //демонстрация экрана (камера выключается); при отмене выбора экрана текущее видео остаётся
  //surface 'monitor' - в диалоге браузера сразу открыт "Весь экран", окно/вкладку выбрать тоже можно
  shareScreen=(surface)=>{
    this.runSwitch(()=>startScreenShare(this,surface),tx('vcc.screenOnFailed'));
  }

  stopShare=()=>{
    this.runSwitch(()=>stopScreenShare(this),tx('vcc.screenOffFailed'));
  }

  //экран: идёт демонстрация - остановить (видео может не остаться совсем, только звук); нет - начать
  toggleScreen=()=>{
    if (this.state.videoSource==='screen') {
      this.stopShare();
    }
    else {
      this.shareScreen('monitor');
    }
  }

  //в настройках сменили микрофон/камеру/вспышку - применяем сразу, без переподключения к звонку
  onMediaSettingsSave=(changed)=>{
    if ((changed.audio) || (changed.video) || (changed.flash)) {
      this.runSwitch(()=>applyMediaSettings(this,changed),tx('vcc.devicesFailed'));
    }
  }

  //---------- панель "Участники" (звонок из чата/личная комната) ----------

  //действие организатора (выполняется на сервере); confirmText - спросить подтверждение
  roomAction=(action,userId,extra,confirmText)=>{
    const obj=this.props.obj || {};
    if ((confirmText) && (!window.confirm(confirmText))) {
      return;
    }
    if (typeof obj.onRoomAction==='function') {
      obj.onRoomAction(action,userId,extra || {});
    }
  }

  kick=(p,ban)=>{
    this.roomAction('kick',p.id,{ban},tx('vcc.kickConfirm',{fio:p.fio || tx('vc.participantLc'),ban:(['hour','call','forever'].includes(ban))?ban:'none'}));
  }

  copyRoomLink=()=>{
    const link=(this.props.obj || {}).roomLink;
    if (!link) {
      return;
    }
    const done=(ok)=>this.notice((ok)?tx('vcc.linkCopied'):tx('vcc.linkCopyFailed',{link}));
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(link).then(()=>done(true)).catch(()=>done(false));
    }
    else {
      done(false);
    }
  }

  //состояние потоков участника: есть ли микрофон, включён ли он, идёт ли видео
  getPersonMedia(p,isSelf) {
    if (isSelf) {
      return {
        hasMic:this.state.hasAudio,
        micOn:(this.state.hasAudio) && (this.state.micOn),
        videoOn:(this.state.videoSource!=='none')
      };
    }
    const stream=this.state.remoteStreams[p.id]?.stream,
          hasMic=(!!stream) && (stream.getAudioTracks().length>0);
    return {
      hasMic,
      micOn:(hasMic) && (this.state.remoteMuted?.[p.id]!==true),
      videoOn:(!!stream) && (stream.getVideoTracks().length>0)
    };
  }

  //значки состояния участника в списке: микрофон и видео
  renderPersonState(p,isSelf) {
    const media=this.getPersonMedia(p,isSelf),
          micOff=(!media.micOn),
          videoOn=media.videoOn;
    return (
      <span className='vc-pp-state'>
        {(micOff)?<FaMicrophoneSlash title={tx('vcc.micIsOff')} className='vc-pp-off'/>:<FaMicrophone title={tx('vcc.micIsOn')}/>}
        {(videoOn)?<FaVideo title={tx('vcc.videoIsOn')}/>:<FaVideoSlash title={tx('vcc.videoIsOff')} className='vc-pp-off'/>}
      </span>
    );
  }

  //---------- текстовый чат звонка (сообщения только на время звонка) ----------

  toggleChat=()=>{
    this.setState({showChat:!this.state.showChat,showPeople:false},()=>{
      if ((this.state.showChat) && (this.refChatInput.current)) {
        this.refChatInput.current.focus();
      }
    });
  }

  //отправить новое сообщение или сохранить изменение своего
  submitChat=async ()=>{
    const obj=this.props.obj || {},
          text=this.state.chatText.trim(),
          editId=this.state.chatEditId;
    if ((text==='') || (this.state.chatSending)) {
      return;
    }
    this.setState({chatSending:true});
    let ok=false;
    if ((editId!==null) && (typeof obj.onChatEdit==='function')) {
      ok=await obj.onChatEdit(editId,text);
    }
    else if (typeof obj.onChatSend==='function') {
      ok=await obj.onChatSend(text);
      this.chatScrollToBottom=ok;
    }
    if (this._closed) {
      return;
    }
    this.setState((ok)?{chatSending:false,chatText:'',chatEditId:null}:{chatSending:false});
  }

  startChatEdit=(m)=>{
    this.setState({chatEditId:m.id,chatText:m.text},()=>{
      if (this.refChatInput.current) {
        this.refChatInput.current.focus();
      }
    });
  }

  cancelChatEdit=()=>{
    this.setState({chatEditId:null,chatText:''});
  }

  //Enter - отправить, Shift+Enter - новая строка, Esc - отменить редактирование
  onChatKeyDown=(e)=>{
    if ((e.key==='Enter') && (!e.shiftKey) && (!e.nativeEvent?.isComposing)) {
      e.preventDefault();
      this.submitChat();
    }
    else if ((e.key==='Escape') && (this.state.chatEditId!==null)) {
      e.preventDefault();
      e.stopPropagation();
      this.cancelChatEdit();
    }
  }

  renderChatPanel() {
    const obj=this.props.obj || {},
          selfId=+obj.selfId,
          messages=obj.chatMessages || [],
          editing=(this.state.chatEditId!==null);
    const timeStr=(t)=>{
      try {
        return new Date(t).toLocaleTimeString(getLangTag(),{hour:'2-digit',minute:'2-digit'});
      } catch (err) {
        return '';
      }
    }
    return (
      <div className='vc-people vc-chat'>
        <div className='vc-pp-head'>
          <span>{tx('vcc.chat')}</span>
          <button type='button' className='vc-pp-btn' title={tx('common.close')} onClick={()=>this.setState({showChat:false})}><FaTimes/></button>
        </div>
        <div className='vc-chat-hint'>{tx('vcc.chatHint')}</div>
        <div
          className='vc-chat-list'
          ref={this.refChatList}
          onScroll={(e)=>{
            const el=e.currentTarget;
            this.chatNearBottom=((el.scrollHeight-el.scrollTop-el.clientHeight)<60);
          }}
        >
          {(messages.length===0)?
            <div className='vc-chat-empty'>{tx('vcc.noMsgs')}</div>
            :messages.map((m)=>{
              const own=(+m.userId===selfId);
              return (
                <div className={`vc-chat-msg${(own)?' vc-chat-own':''}${(this.state.chatEditId===m.id)?' vc-chat-editing':''}`} key={m.id}>
                  <div className='vc-chat-meta'>
                    <b>{(own)?tx('sm.you'):(m.fio || tx('vc.participant'))}</b>
                    <span>{timeStr(m.time)}</span>
                    {(m.edited)?<span className='vc-chat-edited'>{tx('vcc.edited')}</span>:null}
                    {(own)?
                      <button type='button' className='vc-pp-btn vc-chat-editbtn' title={tx('vcc.editMsg')} onClick={()=>this.startChatEdit(m)}><FaPen/></button>
                      :null
                    }
                  </div>
                  <div className='vc-chat-text'>{m.text}</div>
                </div>
              );
            })
          }
        </div>
        {(editing)?
          <div className='vc-chat-editbar'>
            <span><FaPen/> {tx('vcc.editing')}</span>
            <button type='button' className='vc-pp-btn' title={tx('vcc.cancelEdit')} onClick={this.cancelChatEdit}><FaTimes/></button>
          </div>
          :null
        }
        <div className='vc-chat-input'>
          <textarea
            ref={this.refChatInput}
            rows={2}
            maxLength={2000}
            autoComplete='off'
            placeholder={tx('vcc.msgPlaceholder')}
            value={this.state.chatText}
            onChange={(e)=>this.setState({chatText:e.target.value})}
            onKeyDown={this.onChatKeyDown}
          />
          <button
            type='button'
            className='vc-chat-send'
            title={(editing)?tx('vcc.saveEdit'):tx('vcc.send')}
            disabled={(this.state.chatText.trim()==='') || (this.state.chatSending)}
            onClick={this.submitChat}
          >
            {(editing)?<FaCheck/>:<FaPaperPlane/>}
          </button>
        </div>
      </div>
    );
  }

  //пункты меню организатора для потоков участника - только подходящие по смыслу:
  //поток идёт - "Выключить"; выключен организатором - "Включить"; выключен самим участником - подсказка (включить может только он)
  renderMediaMenuItems(p) {
    const media=this.getPersonMedia(p,false),
          forced=p.forcedOff || {};
    let mic,video;
    if (media.micOn) {
      mic=<Dropdown.Item onClick={()=>this.roomAction('muteAudio',p.id)}>{tx('vcc.micOff')}</Dropdown.Item>;
    }
    else if (forced.audio) {
      mic=<Dropdown.Item onClick={()=>this.roomAction('unmuteAudio',p.id)}>{tx('vcc.micOn')}</Dropdown.Item>;
    }
    else {
      mic=<Dropdown.Item disabled>{(media.hasMic)?tx('vcc.micOffByUser'):tx('vcc.noMic')}</Dropdown.Item>;
    }
    if (media.videoOn) {
      video=<Dropdown.Item onClick={()=>this.roomAction('stopVideo',p.id)}>{tx('vcc.videoOff')}</Dropdown.Item>;
    }
    else if (forced.video) {
      video=<Dropdown.Item onClick={()=>this.roomAction('resumeVideo',p.id)}>{tx('vcc.videoOn')}</Dropdown.Item>;
    }
    else {
      video=<Dropdown.Item disabled>{tx('vcc.videoOffByUser')}</Dropdown.Item>;
    }
    return <>{mic}{video}</>;
  }

  renderPeoplePanel() {
    const obj=this.props.obj || {},
          room=obj.room,
          selfId=+obj.selfId;
    if (!room) {
      return null;
    }
    const isOrganizer=(+room.organizerId===selfId),
          pending=(isOrganizer)?(room.pending || []):[],
          inCall=(room.participants || []).filter(p=>p.state==='accepted'),
          ringing=(room.participants || []).filter(p=>p.state==='ringing');
    const nameBlock=(p,isSelf)=>(
      <span className='vc-pp-name'>
        {(+p.id===+room.organizerId)?<FaCrown className='vc-pp-crown' title={tx('vcc.organizerTitle')}/>:null}
        {p.fio || tx('vc.participant')}
        {(isSelf)?<span className='vc-pp-tag'>{tx('vcc.tagYou')}</span>:null}
        {(+p.id===+room.organizerId)?<span className='vc-pp-tag'>{tx('vcc.tagOrganizer')}</span>
          :(+p.id===+room.ownerId)?<span className='vc-pp-tag'>{tx('vcc.tagOwner')}</span>:null}
      </span>
    );
    return (
      <div className='vc-people'>
        <div className='vc-pp-head'>
          <span>{tx('vcc.participantsN',{n:inCall.length})}</span>
          <button type='button' className='vc-pp-btn' title={tx('common.close')} onClick={()=>this.setState({showPeople:false})}><FaTimes/></button>
        </div>
        {(obj.roomLink)?
          <button type='button' className='vc-pp-link' title={obj.roomLink} onClick={this.copyRoomLink}>
            <FaLink/> {tx('vcc.copyLink')}
          </button>
          :null
        }
        {(pending.length>0)?
          <>
            <div className='vc-pp-section'>{tx('vcc.askJoin')}</div>
            {pending.map(p=>
              <div className='vc-pp-row' key={`p${p.id}`}>
                {nameBlock(p,false)}
                <span className='vc-pp-actions'>
                  <button type='button' className='vc-pp-act vc-pp-accept' onClick={()=>this.roomAction('accept',p.id)}>{tx('vc.accept')}</button>
                  <button type='button' className='vc-pp-act vc-pp-reject' onClick={()=>this.roomAction('reject',p.id)}>{tx('vc.reject')}</button>
                </span>
              </div>
            )}
          </>
          :null
        }
        <div className='vc-pp-section'>{tx('vcc.inCall')}</div>
        {inCall.map((p)=>{
          const isSelf=(+p.id===selfId);
          return (
            <div className='vc-pp-row' key={`a${p.id}`}>
              {nameBlock(p,isSelf)}
              {this.renderPersonState(p,isSelf)}
              {((isOrganizer) && (!isSelf))?
                <Dropdown className='vc-pp-menu'>
                  <Dropdown.Toggle as='button' type='button' className='vc-pp-btn' title={tx('vcc.orgActions')}>
                    <FaEllipsisV/>
                  </Dropdown.Toggle>
                  <Dropdown.Menu align='right' popperConfig={{strategy:'fixed'}}>
                    <Dropdown.Item onClick={()=>this.roomAction('organizer',p.id,undefined,tx('vcc.makeOrgConfirm',{fio:p.fio || tx('vc.participantLc')}))}>
                      {tx('vcc.makeOrg')}
                    </Dropdown.Item>
                    {this.renderMediaMenuItems(p)}
                    {(+p.id!==+room.ownerId)?
                      <>
                        <Dropdown.Divider/>
                        <Dropdown.Header>{tx('vcc.kick')}</Dropdown.Header>
                        <Dropdown.Item onClick={()=>this.kick(p,'none')}>{tx('vcc.kickNone')}</Dropdown.Item>
                        <Dropdown.Item onClick={()=>this.kick(p,'hour')}>{tx('vcc.kickHour')}</Dropdown.Item>
                        <Dropdown.Item onClick={()=>this.kick(p,'call')}>{tx('vcc.kickCall')}</Dropdown.Item>
                        <Dropdown.Item onClick={()=>this.kick(p,'forever')}>{tx('vcc.kickForever')}</Dropdown.Item>
                      </>
                      :null
                    }
                  </Dropdown.Menu>
                </Dropdown>
                :null
              }
            </div>
          );
        })}
        {(ringing.length>0)?
          <>
            <div className='vc-pp-section'>{tx('vcc.ringing')}</div>
            {ringing.map(p=>
              <div className='vc-pp-row' key={`r${p.id}`}>
                {nameBlock(p,false)}
                <span className='vc-pp-ringing'>{tx('vcc.ringingOne')}</span>
                {(isOrganizer)?
                  <button type='button' className='vc-pp-act vc-pp-reject' title={tx('vcc.cancelRing')} onClick={()=>this.roomAction('kick',p.id,{ban:'none'})}>
                    {tx('common.cancel')}
                  </button>
                  :null
                }
              </div>
            )}
          </>
          :null
        }
      </div>
    );
  }

  renderTile(key,stream,fio,isLocal) {
    const hasVideo=(isLocal)
      ?(this.state.videoSource!=='none')
      :((!!stream) && (stream.getVideoTracks().length>0));
    //свой микрофон - по кнопке, микрофон участника - по уведомлению сервера (key - id участника)
    const micMuted=(isLocal)
      ?((this.state.hasAudio) && (!this.state.micOn))
      :(this.state.remoteMuted?.[key]===true);
    const isFull=(this.state.fullKey===key),
          fullClass=(isFull)?((this.state.fullFallback)?' vc-tile-full':' vc-tile-native-full'):'';
    return (
      <div
        className={`vc-tile${(isLocal)?' vc-tile-local':''}${fullClass}`}
        key={key}
        onDoubleClick={((hasVideo) || (isFull))?(e)=>this.toggleFullscreen(key,e):undefined}
      >
        {(isLocal)?
          <video
            ref={this.refLocalVС}
            autoPlay={true}
            muted
            playsInline
            className={(this.state.videoSource==='camera')?'vc-mirror':''}
            style={{visibility:(hasVideo)?'visible':'hidden'}}
          />
          :
          <video
            ref={(video) => {
              if ((video!==null) && (video.srcObject!==stream)) {
                video.srcObject = stream;
                //autoPlay может быть заблокирован браузером (особенно на мобильных) - запускаем явно
                const playRes=video.play();
                if (playRes && playRes.catch) {
                  playRes.catch((err)=>{
                    //AbortError - поток заменили новым (пришла ещё одна дорожка), это не блокировка
                    if (err?.name==='NotAllowedError') {
                      console.warn('[webrtc] воспроизведение удаленного видео заблокировано браузером',err?.message);
                      this.setState({playBlocked:true});
                    }
                  });
                }
              }
            }}
            autoPlay={true}
            playsInline
            style={{visibility:(hasVideo)?'visible':'hidden'}}
          />
        }
        {(!hasVideo)?
          <div className='vc-avatar'>{getInitials(fio)}</div>
          :null
        }
        {(micMuted)?
          <div className='vc-muted' title={(isLocal)?tx('vcc.yourMicOff'):tx('vcc.peerMicOff')}>
            <FaMicrophoneSlash/>
          </div>
          :null
        }
        {/*развернуть/свернуть видео (также двойным щелчком по видео); без видео кнопка только для того, чтобы свернуть*/}
        {((hasVideo) || (isFull))?
          <button
            type='button'
            className='vc-full-btn'
            title={(isFull)?tx('vc.minimize'):tx('vcc.fullscreen')}
            onClick={(e)=>this.toggleFullscreen(key,e)}
            onDoubleClick={(e)=>e.stopPropagation()}
          >
            {(isFull)?<MdFullscreenExit/>:<MdFullscreen/>}
          </button>
          :null
        }
        <div className='vc-name'>
          {fio}
          {((isLocal) && (this.state.videoSource==='screen'))?tx('vcc.screenSuffix'):''}
        </div>
      </div>
    );
  }

  renderControls() {
    const obj=this.props.obj || {};
    const canShare=isScreenShareSupported(),
          canCam=!!((navigator.mediaDevices) && (navigator.mediaDevices.getUserMedia)),
          source=this.state.videoSource,
          //до готовности соединения и во время переключения кнопки камеры/экрана недоступны
          busy=((!this.state.mediaReady) || (this.state.switching));
    //непрочитанные сообщения текстового чата (чужие, пришедшие после последнего просмотра)
    const chatUnread=(this.state.showChat)?0
      :(obj.chatMessages || []).filter(m=>((m.id>this.state.chatSeenId) && (+m.userId!==+obj.selfId))).length;
    const camTitle=(source==='camera')?tx('vcc.camOff')
      :(source==='screen')?tx('vcc.camOnStopScreen')
      :tx('vcc.camOn');
    const screenTitle=(source==='screen')?tx('vcc.screenOff')
      :(source==='camera')?tx('vcc.screenOnStopCam')
      :tx('vcc.screenOn');
    return (
      <div className='vc-controls'>
        <button
          type='button'
          className={`vc-btn${(!this.state.micOn)?' vc-btn-off':''}`}
          title={(this.state.micOn)?tx('vcc.micOff'):tx('vcc.micOn')}
          disabled={!this.state.hasAudio}
          onClick={this.toggleMic}
        >
          {(this.state.micOn)?<FaMicrophone/>:<FaMicrophoneSlash/>}
        </button>
        {/*иконка показывает действие по клику:
             камера транслируется - перечеркнутая камера (выключить), не транслируется - обычная (включить)*/}
        {(canCam)?
          <button
            type='button'
            className={`vc-btn${(source==='camera')?' vc-btn-active':''}`}
            title={camTitle}
            disabled={busy}
            onClick={this.toggleCam}
          >
            {(source==='camera')?<FaVideoSlash/>:<FaVideo/>}
          </button>
          :null
        }
        {/*то же для экрана: идёт демонстрация - перечеркнутый экран (остановить), нет - обычный (начать, выбор в диалоге браузера)*/}
        {(canShare)?
          <button
            type='button'
            className={`vc-btn${(source==='screen')?' vc-btn-active':''}`}
            title={screenTitle}
            disabled={busy}
            onClick={this.toggleScreen}
          >
            {(source==='screen')?<MdStopScreenShare/>:<MdScreenShare/>}
          </button>
          :null
        }
        {/*выбор микрофона/камеры/вспышки - общие настройки с чатом (store/mediaSettings);
             во время демонстрации экрана доступ к устройствам не запрашиваем (в Linux/PipeWire это роняло Chrome)*/}
        <MediaSettings
          variant='button'
          className='vc-btn'
          title={tx('vcc.devSettings')}
          hideOrientation={true}
          noPermissionRequest={source==='screen'}
          disabled={busy}
          onSave={this.onMediaSettingsSave}
        />
        {/*список участников; у организатора - запросы на вход и управление участниками*/}
        {(obj.room)?
          <button
            type='button'
            className={`vc-btn vc-btn-people${(this.state.showPeople)?' vc-btn-active':''}`}
            title={tx('vcc.participants')}
            onClick={()=>this.setState({showPeople:!this.state.showPeople,showChat:false})}
          >
            <FaUsers/>
            {((+obj.room.organizerId===+obj.selfId) && ((obj.room.pending || []).length>0))?
              <span className='vc-badge'>{obj.room.pending.length}</span>
              :null
            }
          </button>
          :null
        }
        {/*текстовый чат звонка; на значке - непрочитанные сообщения других участников*/}
        {(typeof obj.onChatSend==='function')?
          <button
            type='button'
            className={`vc-btn vc-btn-people${(this.state.showChat)?' vc-btn-active':''}`}
            title={tx('vcc.textChat')}
            onClick={this.toggleChat}
          >
            <FaCommentDots/>
            {(chatUnread>0)?<span className='vc-badge'>{(chatUnread>99)?'99+':chatUnread}</span>:null}
          </button>
          :null
        }
        {(typeof obj.onHangup==='function')?
          <button
            type='button'
            className='vc-btn vc-btn-hangup'
            title={tx('vcc.hangup')}
            onClick={()=>obj.onHangup()}
          >
            <FaPhoneSlash/>
          </button>
          :null
        }
      </div>
    );
  }

  render() {
    const obj=this.props.obj || {};
    const isCall=!!this.callParams;
    const remoteKeys=Object.keys(this.state.remoteStreams);
    const remoteTiles=remoteKeys.map((key)=>{
      const rsOne=this.state.remoteStreams[key];
      return this.renderTile(key,rsOne.stream,rsOne.user?.fio || rsOne.user?.name || tx('vc.participant'),false);
    });
    return (
      <div className={`rootVC${(isCall)?' rootVC-call':''}`}>
        <style>{`
          .rootVC { position: relative; display: flex; flex-direction: column; height: 100%; min-height: 0; }
          .rootVC .vc-grid { flex: 1 1 auto; min-height: 0; display: grid; gap: 8px; padding: 8px;
            grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); grid-auto-rows: minmax(160px, 1fr); }
          .rootVC .vc-tile { position: relative; background: #1f2229; border-radius: 10px; overflow: hidden; min-height: 160px; }
          .rootVC .vc-tile video { width: 100%; height: 100%; object-fit: contain; background: #000; display: block; }
          .rootVC .vc-tile video.vc-mirror { transform: scaleX(-1); }
          .rootVC .vc-avatar { position: absolute; inset: 0; margin: auto; width: 84px; height: 84px; border-radius: 50%;
            background: #4a5fc1; color: #fff; display: flex; align-items: center; justify-content: center; font-size: 2rem; font-weight: 600; }
          .rootVC .vc-name { position: absolute; left: 8px; bottom: 8px; color: #fff; background: rgba(0,0,0,.55);
            padding: 2px 8px; border-radius: 6px; font-size: .85rem; max-width: calc(100% - 16px); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
          .rootVC-call .vc-tile-local { position: absolute; right: 16px; bottom: 84px; width: 26%; min-width: 140px; max-width: 280px;
            aspect-ratio: 4 / 3; min-height: 0; z-index: 2; box-shadow: 0 4px 16px rgba(0,0,0,.5); border: 2px solid rgba(255,255,255,.25); }
          .rootVC-call .vc-tile-local .vc-avatar { width: 48px; height: 48px; font-size: 1.1rem; }
          .rootVC .vc-muted { position: absolute; top: 8px; right: 8px; z-index: 1; width: 32px; height: 32px; border-radius: 50%;
            background: rgba(224,53,59,.92); color: #fff; display: flex; align-items: center; justify-content: center;
            font-size: .95rem; box-shadow: 0 1px 4px rgba(0,0,0,.45); }
          .rootVC-call .vc-tile-local .vc-muted { top: 6px; right: 6px; width: 24px; height: 24px; font-size: .75rem; }
          .rootVC .vc-full-btn { position: absolute; top: 8px; left: 8px; z-index: 2; width: 32px; height: 32px; padding: 0; border: none; border-radius: 50%;
            background: rgba(0,0,0,.55); color: #fff; display: flex; align-items: center; justify-content: center; font-size: 1.25rem; cursor: pointer; opacity: .85; }
          .rootVC .vc-full-btn:hover { opacity: 1; background: rgba(0,0,0,.75); }
          .rootVC-call .vc-tile-local .vc-full-btn { top: 6px; left: 6px; width: 24px; height: 24px; font-size: .95rem; }
          /* развернутое видео: полноэкранный режим браузера или (где его нет) растягивание на всё окно */
          .rootVC .vc-tile:fullscreen { border-radius: 0; border: none; box-shadow: none; background: #000; }
          .rootVC .vc-tile:-webkit-full-screen { width: 100%; height: 100%; border-radius: 0; border: none; box-shadow: none; background: #000; }
          .rootVC .vc-tile.vc-tile-full { position: fixed !important; inset: 0 !important; width: 100% !important; height: 100% !important;
            min-width: 0 !important; max-width: none !important; aspect-ratio: auto !important; margin: 0 !important; display: block !important;
            border-radius: 0; border: none; box-shadow: none; z-index: 1068; background: #000; }
          .rootVC .vc-tile.vc-tile-native-full .vc-full-btn, .rootVC .vc-tile.vc-tile-full .vc-full-btn { top: 14px; left: 14px; width: 44px; height: 44px; font-size: 1.6rem; }
          .rootVC .vc-tile.vc-tile-native-full .vc-muted, .rootVC .vc-tile.vc-tile-full .vc-muted { top: 14px; right: 14px; width: 40px; height: 40px; font-size: 1.1rem; }
          .rootVC .vc-tile.vc-tile-native-full .vc-avatar, .rootVC .vc-tile.vc-tile-full .vc-avatar { width: 140px; height: 140px; font-size: 3rem; }
          .rootVC .vc-tile.vc-tile-native-full .vc-name, .rootVC .vc-tile.vc-tile-full .vc-name { left: 14px; bottom: 14px; font-size: 1rem; }
          .rootVC .vc-waiting { color: #ccc; display: flex; align-items: center; justify-content: center; text-align: center; padding: 1rem; }
          .rootVC .vc-controls { flex: 0 0 auto; display: flex; justify-content: center; gap: 12px; padding: 10px; }
          .rootVC .vc-btn { width: 52px; height: 52px; border-radius: 50%; border: none; background: #3a3f4b; color: #fff;
            font-size: 1.3rem; display: inline-flex; align-items: center; justify-content: center; }
          .rootVC .vc-btn::after { display: none; }
          .rootVC .vc-btn:hover:not(:disabled) { filter: brightness(1.2); }
          .rootVC .vc-btn:disabled { opacity: .5; }
          .rootVC .vc-btn-off { background: #fff; color: #222; }
          .rootVC .vc-btn-active { background: #2f7de1; }
          .rootVC .vc-btn-hangup { background: #e0353b; }
          .rootVC .vc-btn-people { position: relative; }
          .rootVC .vc-badge { position: absolute; top: -2px; right: -2px; min-width: 20px; height: 20px; padding: 0 5px; border-radius: 10px;
            background: #e0353b; color: #fff; font-size: .75rem; line-height: 20px; text-align: center; }
          .rootVC .vc-people { position: absolute; top: 0; right: 0; bottom: 72px; width: 340px; max-width: 100%; z-index: 4;
            background: #20242c; color: #fff; overflow-y: auto; padding: 8px 10px; box-shadow: -4px 0 16px rgba(0,0,0,.4); }
          .rootVC .vc-pp-head { display: flex; align-items: center; justify-content: space-between; font-weight: 600; margin-bottom: 6px; }
          .rootVC .vc-pp-btn { background: transparent; border: none; color: #ccd; padding: 4px 6px; border-radius: 4px; }
          .rootVC .vc-pp-btn:hover { background: rgba(255,255,255,.1); }
          .rootVC .vc-pp-btn::after { display: none; }
          .rootVC .vc-pp-link { width: 100%; border: 1px dashed #4a5fc1; background: transparent; color: #9fb0ff; border-radius: 6px;
            padding: 6px; margin-bottom: 6px; font-size: .85rem; }
          .rootVC .vc-pp-section { color: #99a; font-size: .75rem; text-transform: uppercase; letter-spacing: .5px; margin: 10px 0 4px; }
          .rootVC .vc-pp-row { display: flex; align-items: center; gap: 6px; padding: 5px 4px; border-radius: 6px; }
          .rootVC .vc-pp-row:hover { background: rgba(255,255,255,.05); }
          .rootVC .vc-pp-name { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: .9rem; }
          .rootVC .vc-pp-tag { margin-left: 6px; font-size: .7rem; color: #aab; border: 1px solid #555; border-radius: 4px; padding: 0 4px; }
          .rootVC .vc-pp-crown { color: #f2c94c; margin-right: 4px; }
          .rootVC .vc-pp-state { display: inline-flex; gap: 6px; color: #9d9; font-size: .85rem; }
          .rootVC .vc-pp-state .vc-pp-off { color: #e0606a; }
          .rootVC .vc-pp-ringing { color: #aab; font-size: .8rem; }
          .rootVC .vc-pp-actions { display: inline-flex; gap: 4px; }
          .rootVC .vc-pp-act { border: none; border-radius: 4px; padding: 2px 8px; color: #fff; font-size: .78rem; }
          .rootVC .vc-pp-accept { background: #2bb24c; }
          .rootVC .vc-pp-reject { background: #e0353b; }
          .rootVC .vc-chat { display: flex; flex-direction: column; overflow: hidden; }
          .rootVC .vc-chat-hint { color: #99a; font-size: .72rem; margin-bottom: 6px; }
          .rootVC .vc-chat-list { flex: 1 1 auto; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 6px; padding-right: 2px; }
          .rootVC .vc-chat-empty { color: #889; font-size: .85rem; text-align: center; margin-top: 1rem; }
          .rootVC .vc-chat-msg { background: #2a2f3a; border-radius: 8px; padding: 5px 8px; max-width: 92%; align-self: flex-start; }
          .rootVC .vc-chat-own { background: #2f4f86; align-self: flex-end; }
          .rootVC .vc-chat-editing { outline: 2px solid #f2c94c; }
          .rootVC .vc-chat-meta { display: flex; align-items: center; gap: 6px; font-size: .72rem; color: #aab; }
          .rootVC .vc-chat-meta b { color: #dde; }
          .rootVC .vc-chat-edited { font-style: italic; }
          .rootVC .vc-chat-editbtn { padding: 0 4px; font-size: .7rem; margin-left: auto; }
          .rootVC .vc-chat-text { font-size: .88rem; white-space: pre-wrap; word-break: break-word; }
          .rootVC .vc-chat-editbar { display: flex; align-items: center; justify-content: space-between; font-size: .78rem; color: #f2c94c; margin-top: 6px; }
          .rootVC .vc-chat-input { display: flex; gap: 6px; align-items: flex-end; margin-top: 6px; }
          .rootVC .vc-chat-input textarea { flex: 1 1 auto; resize: none; border-radius: 8px; border: 1px solid #444b5a; background: #151820;
            color: #fff; padding: 6px 8px; font-size: .88rem; max-height: 120px; }
          .rootVC .vc-chat-send { width: 38px; height: 38px; border-radius: 50%; border: none; background: #2f7de1; color: #fff;
            display: inline-flex; align-items: center; justify-content: center; flex: 0 0 auto; }
          .rootVC .vc-chat-send:disabled { opacity: .5; }
          .rootVC .vc-net-warn { margin: 8px 8px 0; padding: 6px 12px; border-radius: 8px; background: #8a2a2d; color: #fff; font-size: .85rem; text-align: center; border: none; }
          .rootVC .vc-play-btn { background: #2f7de1; cursor: pointer; }
          @media (max-width: 768px) {
            .rootVC-call .vc-tile-local { width: 34%; bottom: 80px; right: 8px; }
          }
        `}</style>
        {(!isCall)?
          <MultiselectAPI
            obj={this.multiselectCams}
          />
          :null
        }
        {(Object.values(this.state.netState || {}).some(s=>(s==='failed') || (s==='disconnected')))?
          <div className='vc-net-warn'>
            {tx('vcc.noMedia',{state:Object.entries(this.state.netState).map(([k,v])=>`${(k==='recv')?tx('vcc.recv'):tx('vcc.send2')}: ${v}`).join(', ')})}
          </div>
          :null
        }
        {(this.state.playBlocked)?
          <button
            type='button'
            className='vc-net-warn vc-play-btn'
            onClick={()=>{
              this.setState({playBlocked:false});
              document.querySelectorAll('.rootVC .vc-tile:not(.vc-tile-local) video').forEach((v)=>{
                v.play().catch(()=>this.setState({playBlocked:true}));
              });
            }}
          >
            {tx('vcc.clickToPlay')}
          </button>
          :null
        }
        <div className='vc-grid'>
          {(isCall)?null:this.renderTile('local',null,tx('sm.you'),true)}
          {(remoteTiles.length>0)?remoteTiles
            :(isCall)?<div className='vc-tile vc-waiting'>{obj.waitingText || tx('vcc.waitingPeer')}</div>
            :null
          }
        </div>
        {(isCall)?this.renderTile('local',null,tx('sm.you'),true):null}
        {((this.state.showPeople) && (obj.room))?this.renderPeoplePanel():null}
        {((this.state.showChat) && (typeof obj.onChatSend==='function'))?this.renderChatPanel():null}
        {this.renderControls()}
      </div>
    );
  }
}

export default VideoChat;
