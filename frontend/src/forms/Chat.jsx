import { Component,useState,useRef,useEffect,createRef,useCallback,useMemo } from 'react';
import { useIntl } from 'react-intl';
import Loading from '../components/Loading';
import CustomWaitWindow from '../components/CustomWaitWindow';
import AlertPlus from '../components/AlertPlus';
import ConfirmPlus from '../components/ConfirmPlus';
import TableAPI from '../components/TableAPI';
import FormControl from 'react-bootstrap/FormControl';
import WinModal from '../components/WinModal';
import WinModalArr from '../components/WinModalArr';
import BootstrapInput from '../components/BootstrapInput';
import MultiselectBoot from '../components/MultiselectBoot';
import ImgsByBlobs from '../components/ImgsByBlobs';
import EmojiPicker from '../components/EmojiPicker';
import YandexMapEmbed from '../components/YandexMapEmbed';
import Photo from '../components/Photo';
import MediaSettings from '../components/MediaSettings';
//import filterFactory, { textFilter } from 'react-bootstrap-table2-filter';
import ButtonGroup from 'react-bootstrap/ButtonGroup';
import Button from 'react-bootstrap/Button';
import Container from 'react-bootstrap/Container';
import Row from 'react-bootstrap/Row';
import Col from 'react-bootstrap/Col';

import { IoIosSend } from "react-icons/io";
import { FaVideo } from "react-icons/fa";
import { FaMicrophone } from "react-icons/fa";
import { FaPaperclip } from "react-icons/fa";
import { FaCloudDownloadAlt } from "react-icons/fa";
import { AiOutlineFullscreen } from "react-icons/ai";
import { AiOutlineFullscreenExit } from "react-icons/ai";
import { HiOutlineEmojiHappy } from "react-icons/hi";
import { VscGithubAction } from "react-icons/vsc";
import { FaReply } from "react-icons/fa";
import { FaShare } from "react-icons/fa";
import { MdContentCopy,MdDeleteOutline } from "react-icons/md";
import { CgCloseR } from 'react-icons/cg';
import imgPhoto from '../img/camera.webp';

import {getAuth,secondstotime} from '../system.js';
import {getContactBlock,getGroupBlock,getTableContactsRef,blockPhotoUser,ContactsView} from '../Aside'
import {api,isRtcH264Off,setComponentThis,clearComponentThis,isActiveChatTable,mergeChatRows,setСhatBroadcastGroupMemberAdminAgreement} from '../ws.js';

import useStoreChat from '../store/chat';
import useStoreVideoCall from '../store/videoCall';
import useStoreMediaSettings,{getUserMediaSettings} from '../store/mediaSettings';
import usePwaInstallButton from '../store/pwaInstallButton';
import useConnectionStore from '../store/connection';
import {tx,txs,getLangTag} from '../i18n.js';

let refTabMsgsGlob=null;

const safeJsonObj=(raw)=>{
  if (typeof raw!=='string') {
    return null;
  }
  try {
    const parsed=JSON.parse(raw);
    return ((typeof parsed==='object') && (parsed!==null))?parsed:null;
  } catch (err) {
    return null;
  }
};

//изолирует ошибку рендера одного повреждённого сообщения, чтобы не размонтировать весь чат и приложение
class MsgRowErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state={hasError:false};
  }
  static getDerivedStateFromError() {
    return {hasError:true};
  }
  componentDidCatch(err) {
    console.error('MsgRowErrorBoundary:',err);
  }
  componentDidUpdate(prevProps) {
    if ((this.state.hasError) && (prevProps.msgKey!==this.props.msgKey)) {
      this.setState({hasError:false});
    }
  }
  render() {
    if (this.state.hasError) {
      return <div className='chat-message other-message'>
        <p style={{fontStyle:'italic'}}>{tx('chat.sendError')}</p>
      </div>;
    }
    return this.props.children;
  }
}
const setRefTabMsgsGlob=(refTabMsgsGlobIn)=>{
  refTabMsgsGlob=refTabMsgsGlobIn;  
}
export const getRefTabMsgsGlob=()=>{
  return refTabMsgsGlob;  
}

// Одна цепочка на чат, включая «Прочитать всё». Следующий запрос отправляется
// после применения предыдущего ответа, даже если Chat успели закрыть и открыть.
const readRequests=new Map();
export const markChatRead=async (gid,msgIds,contacts=getTableContactsRef()?.current)=>{
  const previous=readRequests.get(gid) || Promise.resolve();
  const request=previous.then(async ()=>{
    // При выходе из аккаунта старая очередь не должна работать с новой сессией.
    if ((!contacts) || (getTableContactsRef()?.current!==contacts)) {
      return false;
    }
    const table=refTabMsgsGlob?.current;
    const countBefore=contacts.state.rowsTrue?.find(row=>row.chat_groups_id===gid)?.msgs_count;
    const lastId=(isActiveChatTable(table,gid))?table.state.rows.at(-1)?.id:undefined;
    const res=await api.chat.delMsgsStateUser(gid,msgIds);
    if ((res?.ok!==true) || (getTableContactsRef()?.current!==contacts)) {
      return false;
    }
    if (isActiveChatTable(table,gid)) {
      // При «Прочитать всё» новые сообщения за границей подтверждения остаются непрочитанными.
      const through=res.lastReadId??lastId;
      const ids=(msgIds.length>0)?msgIds:table.state.rows
        .filter(row=>(row.id>0) && (row.id<=through) && (row.state!==-1)).map(row=>row.id);
      table.props.obj.applyReadReceipts(table,new Set(ids));
    }
    // За время запроса могли прийти новые сообщения. Учитываем реально снятые отметки.
    const unread=(count)=>((count>countBefore) && (typeof res.cntRead==='number'))?
      Math.max(res.cntMsg,count-res.cntRead):res.cntMsg;
    contacts.setState(prev=>{
      const index=prev.rowsTrue?.findIndex(row=>row.chat_groups_id===gid)??-1;
      if (index<0) {
        return null;
      }
      const rowsTrue=[...prev.rowsTrue];
      rowsTrue[index]={...rowsTrue[index],msgs_count:unread(rowsTrue[index].msgs_count)};
      const type=+prev.tabViewContactsType || 0;
      return {rowsTrue,rows:(type===0)?[...rowsTrue]:rowsTrue.filter(el=>el.chat_groups_type===type)};
    });
    const store=useStoreChat.getState();
    if (store.currentChat?.chat_groups_id===gid) {
      store.setCurrentChat({...store.currentChat,msgs_count:unread(store.currentChat.msgs_count)});
    }
    return true;
  }).catch(err=>{
    console.error('Ошибка отметки прочтения:',err);
    return false;
  });
  readRequests.set(gid,request);
  try {
    return await request;
  } finally {
    if (readRequests.get(gid)===request) {
      readRequests.delete(gid);
    }
  }
};

// Прокрутка к сообщению с определённым ID, чтобы оно оказалось внизу видимой области
export const scrollToMessage = (msgId,block) => {
  if (block===undefined) {
    block='end';
  }  
  const table = document.getElementById('chatMessages');
  if (!table) return;
  
  const container = table.closest('div');
  if (!container) return;
  
  // Находим элемент сообщения
  const msgElement = table.querySelector(`.chat-message[data-msgid="${msgId}"]`);
  if (!msgElement) return;
  
  msgElement.scrollIntoView({ behavior: 'smooth', block });
};

//переход к сообщению из поиска по сообщениям (forms/SearchMsgs): цель {groupId,msgId,time} ждёт,
//пока в Chat загрузятся сообщения чата groupId (сам чат открывает вызывающий - selectContactByGroupId)
let targetMsgGlob=null;
//переход смонтированного Chat (null - Chat не открыт, перейдём после его первой загрузки)
let goToTargetMsgGlob=null;
//цель старше - забываем (первая загрузка чата ждёт картинки), иначе сработала бы при открытии этого чата позже
const targetMsgTtl=90000;
export const showChatMsg=(groupId,msgId)=>{
  targetMsgGlob={groupId:+groupId,msgId:+msgId,time:Date.now()};
  if (typeof goToTargetMsgGlob==='function') {
    goToTargetMsgGlob();
  }
};

const maxTime={ 
  video:60000,
  audio:600000
};
const mediaRecorderDefState={
  val:undefined,
  time:undefined,
  chunk:[]
};
//Видеосообщения записываются локально, вне WebRTC. Для видео всегда задаём кодек явно:
//при пустом mimeType браузер мог выбрать H.264 даже с RTC_H264_OFF=1.
const startMessageRecorder=(stream,video)=>{
  const types=(video)?[
    ...((isRtcH264Off())?[]:[
      'video/mp4;codecs=avc1.42E01F,mp4a.40.2',
      'video/mp4;codecs=avc1.42E01F,opus'
    ]),
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus'
  ]:['audio/webm;codecs=opus',''];
  if (typeof MediaRecorder==='undefined') {
    return null;
  }
  for (const mimeType of types) {
    if ((mimeType) && (!MediaRecorder.isTypeSupported(mimeType))) {
      continue;
    }
    try {
      const options={mimeType,audioBitsPerSecond:32000};
      if (video) {
        options.videoBitsPerSecond=700000;
      }
      const recorder=new MediaRecorder(stream,options);
      recorder.start(1000);
      return recorder;
    } catch (err) {
      //Поддержку формата браузер мог объявить, но не суметь запустить кодер для этого потока.
      console.warn('Не удалось начать запись',mimeType,err);
    }
  }
  return null;
}

const mediaTypeMap={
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
}
const mediaTypeMapReverse={};
for (const key in mediaTypeMap) {
  mediaTypeMapReverse[mediaTypeMap[key]]=key;
}

let user,scrollableLastEvents;

const defChatState={val:'',row:1,visSend:false,edit:0};
//поля ответа на сообщение в состоянии поля ввода (переотправка - отдельно, массив fwdRows)
const parentKeys=['parentId','parentTypeSend','parentTxt','parentType','parentAutorId','parentFio','parentStage'];

//групповое выделение сообщений: долгое нажатие на сообщение / кнопка в шапке чата / "Выбрать" в действиях сообщения
const defSelState={on:false,ids:[],anchor:null};
const maxSelMsgs=100,
      longPressMs=500,
      longPressMoveTolerance=10;
//удержание на этих элементах выделение не включает (у них свои действия)
const longPressExclude='video,audio,button,input,textarea,div.yandexMapRoot,div.userIco,div.prevMsg,svg.msgAddReact,div.oneEmojiBlock,div.actions';
//выделить можно обычное (не системное) и не удалённое сообщение
const isSelectableMsg=(row)=>((typeof row?.id==='number') && (row.id>0) && (row.type<8) && (row.stage===1));


function Chat(props) {
  var currUser=getAuth();
  var refLoading=useRef(),
      refCustomWaitWindow=useRef(),
        refAlertPlus=useRef(),
        refWinModal=useRef(),
        refWinModalArr=useRef(),
        refConfirmPlus=useRef(),
        refTabMsgs=useRef(),
        refPrevMsgsTable=useRef(null),
        refChatArea=useRef(),
        refRecBlock=useRef(),
        refTextGroup=useRef(),
        refTabFiles=useRef(),
        refEmojiPicker=useRef(),
        refMsgCurrent=useRef(),
        refPhoto=useRef(),
        observerRef = useRef(null),
        mutationObserver = useRef(null),
        handleScroll = useRef(null),
        //контейнер, на который повешен handleScroll (к моменту размонтирования таблицы её уже не найти)
        refScrollContainer = useRef(null),
        //компонент смонтирован: отложенные действия (таймеры, ответы сервера, запись) после ухода из чата не выполняются
        refMounted = useRef(true),
        pendingReads=useRef(new Map()),
        pendingObserverInit = useRef(false),
        scrollTableKeyRef = useRef(null),
        //id чата, сообщения которого загружены в таблицу (undefined - идёт загрузка)
        refLoadedGroupId = useRef(undefined),
        //актуальная функция перехода к сообщению из поиска (goToTargetMsg текущего рендера)
        refGoToTargetMsg = useRef(null),
        //идёт отправка (в т.ч. переотправка нескольких сообщений) - повторный Enter не дублирует
        refSending = useRef(false);
  
  //var setGroupId = useStoreChat((state) => state.setGroupId);
  var groupInfo = useStoreChat((state) => state.currentChat);
  // Форматтеры TableAPI замыкают кэш первого рендера. При смене роли в канале
  // заново запрашиваем разрешённую историю и не используем прежние карточки.
  const channelAdmin=(groupInfo?.chat_groups_type===3) && (groupInfo?.is_chat_groups_admin===true);
  const chatTableKey=String(groupInfo?.chat_groups_id)+'-'+channelAdmin;
  const cacheUsers=useMemo(()=>{
    const users=(currUser)?{[currUser.id]:currUser}:{};
    if (groupInfo?.chat_groups_type===1) {
      users[groupInfo.id]={...groupInfo};
    }
    return users;
  },[currUser?.id,chatTableKey]);
  var groupId = usePwaInstallButton((state) => state.groupId);
  var setCurrentChat = useStoreChat((state) => state.setCurrentChat);
  var isCallActive = useStoreVideoCall((state) => state.call!==null);
  
  const frameRate=24;
  const constraintsAll={
    '480p':{
      portrait:{
        width: 480,
        height: 640,
        frameRate
      },
      landscape:{
        width: 640,
        height: 480,
        frameRate
      }  
    },        
    '720p':{
      portrait:{
        width: 720,
        height: 1280,
        frameRate
      },
      landscape:{
        width: 1280,
        height: 720,
        frameRate
      }  
    },
    '1080p':{
      portrait:{
        width: 1080,
        height: 1920,
        frameRate
      },
      landscape:{
        width: 1920,
        height: 1080,
        frameRate
      }  
    }
  }  
  //настройки камеры/микрофона/ориентации/вспышки - в store/mediaSettings (кнопка и окно - components/MediaSettings)
  var mediaRecorder= useRef({...mediaRecorderDefState});

  const maxCountFile=13,
        maxSizeFileMB= 10,
        maxNameFile=100,
        maxSizeFile = maxSizeFileMB * 1024 * 1024; // 10 МБ в байтах;

  var handlePaste = (event) => {
    try {
      const items = event.clipboardData.items,
            clipboardFiles=[],
            mimeMap = {
              'image/jpeg': 'jpg',
              'image/png': 'png',
              'image/gif': 'gif',
              'image/bmp': 'bmp',
              'image/webp': 'webp',
              'image/svg+xml': 'svg',
              'image/tiff': 'tiff',
              'image/vnd.microsoft.icon': 'ico'
            };
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (item.kind==='file') {
          const file=item.getAsFile();     
          if ((item.type.startsWith('image/')) && ((file.name==='image.png') || (file.name===''))) {
            //файл из буфера обмена в виде двоичных данных (принтскрин)
            if (mimeMap.hasOwnProperty(item.type)) {          
              // Генерируем уникальное имя файла с правильным расширением
              const timestamp = new Date().getTime();
              const fileName = `img_${timestamp}.${mimeMap[item.type]}`;
              // Создаём новый файл с корректным именем
              const renamedFile = new File([file], fileName, { type: item.type });
              clipboardFiles.push(renamedFile);
            }
            else {
              refAlertPlus.current.handleShow(tx('chat.badImageType',{type:item.type}));              
            }  
          }
          else {
            clipboardFiles.push(file);  
          }
        }
        if ((clipboardFiles.length)>=maxCountFile) {
          break;
        }
      }
      if (clipboardFiles.length>0) {
        getModalAddDocs(checkFiles(clipboardFiles));
      }
    } catch (err) {
      console.log(err);
      
    }  
  };

  var getSubstFileName=(nameFile)=>{
    try {
      if (nameFile.length>maxNameFile) {
        const point=nameFile.lastIndexOf('.');
        let ext='';
        if (point>-1) {
          ext=nameFile.substring(point);
          nameFile=nameFile.substring(0,point-(nameFile.length-maxNameFile))+ext;
        }
        else {
          nameFile=nameFile.substring(0,maxNameFile);  
        }
        return [nameFile,tx('chat.nameCut',{n:maxNameFile})+'\n'];          
      }
      else {
        return false;
      }
    } catch (err) {
      console.log(err);      
      return false;  
    } 
  }

  var checkFiles=(filesIn)=>{
    let thisLength=0,
        files;
    if ((typeof refTabFiles['current']==='object') && (refTabFiles.current!==null)) {
      thisLength=refTabFiles.current.state.rows.length;
    }
    const fileON={};
    if (!Array.isArray(filesIn)) {
      files=refTabFiles.current.state.rows.map(el=>el.file);  
    }
    else {
      files=filesIn;
      if (thisLength>0) {
        let i=0;
        for (const el of refTabFiles.current.state.rows) {
          fileON[el.originName]=++i;   
        }
      }
    }
    const noValidFiles={
            'application/x-msdownload':true,
            'application/x-msdos-program':true,
            'application/x-dosexec':true,
            'application/x-executable':true,
            'application/x-elf':true,
            'application/x-mach-binary':true,
            'application/x-pe':true,
            'application/java-archive':true,
            'application/x-python-code':true,
            'application/x-sh':true,
            'text/x-shellscript':true,
            'application/x-bat':true,
            'application/x-ms-shortcut':true,
            'application/x-ms-installer':true,
            'application/vnd.apple.installer+xml':true,
            'application/x-ms-dos-executable':true,
          }
    let msgAlert='';
    const filesOk=[],
          txtMax=tx('chat.maxFiles',{n:maxCountFile})+'\n';
    if (thisLength<maxCountFile) {
      let i=0;
      for (const file of files) {
        let isOk=true;              
        if (file.size > maxSizeFile) {
          msgAlert+=tx('chat.fileTooBig',{name:file.name,n:maxSizeFileMB})+'\n';
          isOk=false;
        }
        if (noValidFiles.hasOwnProperty(file.type)) {
          msgAlert+=tx('chat.fileTypeDenied',{type:file.type})+'\n';
          isOk=false;
        }
        const sFileN=getSubstFileName(file.name);
        if (sFileN!==false) {
          file.name=sFileN[0];
          msgAlert+=sFileN[1];
        }
        if (noValidFiles.hasOwnProperty(file.type)) {
          msgAlert+=tx('chat.fileTypeDenied',{type:file.type})+'\n';
          isOk=false;
        }
        if ((thisLength>0) && (Array.isArray(filesIn))) {
          if (fileON.hasOwnProperty(file.name)) {
            isOk=false;
            msgAlert+=tx('chat.fileExists',{name:file.name,n:fileON[file.name]})+'\n';
          }
        }
        if (isOk) {
          if (Array.isArray(filesIn)) {
            filesOk.push(file);
          }
          else {
            filesOk.push(refTabFiles.current.state.rows[i]);  
          }
          if ((filesOk.length+thisLength) >= maxCountFile) {
            msgAlert+=txtMax;
            break;
          }
        }
        ++i;
      }      
    }
    else {
      msgAlert+=txtMax;
    }
    if (msgAlert!=='') {
      refAlertPlus.current.handleShow(msgAlert);
    }
    return filesOk;
  }
  
  //isGoToTarget - переход к сообщению из поиска: прокрутка afterLoadRows сразу к targetId (картинки
  //подгруженных сообщений не ждём) и ответ - после неё, иначе она перебила бы прокрутку к найденному сообщению
  const getPrevMsgs=async (targetId,isGoToTarget,history)=>{
    const table=refTabMsgs.current;
    if ((!table) || (refPrevMsgsTable.current===table)) {
      return false;
    }
    const rows=table.state.rows,
          marker=rows[0],
          targeted=(typeof targetId==='number'),
          index=(targeted)?rows.findIndex(r=>r.id>targetId):1,
          first=rows[index],
          lower=rows[index-1],
          inside=(lower?.id>0);
    if ((!first) || (!lower) || ((inside) && ((!targeted) || (!first.gapBefore)))) {
      return false;
    }
    const params={groupId:table.props.obj.paramGroup.groupId,lastId:first.id};
    if (targeted) {
      params.targetId=targetId;
    }
    refPrevMsgsTable.current=table;
    try {
      // При переходе к первому непрочитанному сервер уже вернул нужную часть истории.
      let res=history;
      if (!res) {
        refLoading.current.handleShow();
        try {
          res=await api.chat.getMsgs(params);
        } finally {
          refLoading.current?.handleHide();
        }
      }
      if ((refTabMsgs.current!==table) || (res?.err) || (!Array.isArray(res?.rows))) {
        return false;
      }
      if ((targeted) && (!res.rows.length) && (!inside)) {
        return false;
      }
      const older=await table.props.obj.beforeSetRes((inside)?{...res,prev:0}:res,table,true);
      if ((inside) && (older.length) && (targetId>lower.id+1)) {
        older[0]={...older[0],gapBefore:true};
      }
      if ((refTabMsgs.current!==table) || (table.state.rows[0]!==marker)) {
        return false;
      }
      const anchor=((isGoToTarget) && (targeted))?(older.find(r=>r.id>0)?.id ?? first.id):first.id;
      return await new Promise(resolve=>{
        // Сохраняем сообщения, пришедшие по WebSocket во время загрузки.
        table.setState(prev=>{
          const kept=(inside)?prev.rows:prev.rows.slice(1);
          return {rows:mergeChatRows(older,kept.map(r=>(r.id===first.id)?{...r,gapBefore:(res.next===1)}:r))};
        },()=>{
          table.props.obj.afterLoadRows(undefined,undefined,anchor,resolve);
        });
      });
    } catch (err) {
      console.error('Ошибка подгрузки истории чата:',err);
      return false;
    } finally {
      if (refPrevMsgsTable.current===table) {
        refPrevMsgsTable.current=null;
      }
    }
  };
  //переход к сообщению из поиска (showChatMsg), когда в таблице сообщения нужного чата
  var goToTargetMsg=async ()=>{
    const target=targetMsgGlob;
    if ((target===null) || (!refMounted.current) || (!refTabMsgs.current)) {
      return;
    }
    if ((Date.now()-target.time)>targetMsgTtl) {
      targetMsgGlob=null;
      return;
    }
    //открыт другой чат или сообщения ещё грузятся - перейдём после загрузки (afterLoadRows)
    if ((refLoadedGroupId.current!==target.groupId) || (refTabMsgs.current.props.obj.paramGroup?.groupId!==target.groupId)) {
      return;
    }
    targetMsgGlob=null;
    const table=document.getElementById('chatMessages');
    if (!table) {
      return;
    }
    const rowSelector=`div.chat-message[data-msgid="${target.msgId}"]`;
    let rowS=table.querySelector(rowSelector);
    if (rowS===null) {
      //сообщение старше загруженных - подгружаем сообщения до него (как при переходе к цитате)
      try {
        if (await getPrevMsgs(target.msgId,true)) {
          rowS=table.querySelector(rowSelector);
        }
      } catch (err) {
        console.error('Ошибка перехода к сообщению из поиска:',err);
      }
    }
    if ((!refMounted.current) || (refTabMsgs.current?.props.obj.paramGroup?.groupId!==target.groupId)) {
      return;
    }
    if (rowS===null) {
      refAlertPlus.current?.handleShow?.(tx('chat.msgNotFound'));
      return;
    }
    rowS.scrollIntoView({behavior:'smooth',block:'center'});
    //выделяем как текущее (как setMsgCurrent)
    if (refMsgCurrent.current) {
      refMsgCurrent.current.classList.remove('current');
    }
    rowS.classList.add('current');
    refMsgCurrent.current=rowS;
  }
  refGoToTargetMsg.current=goToTargetMsg;

  useEffect(() => {
    goToTargetMsgGlob=()=>refGoToTargetMsg.current?.();
    setRefTabMsgsGlob(refTabMsgs);
    // Асинхронная функция внутри useEffect
    //список устройств и проверка сохранённых настроек;
    //доступ к камере и микрофону запрашивается, только если его ещё ни разу не получали (как раньше)
    const initMediaDevices = async () => {
      const res=await useStoreMediaSettings.getState().refreshDevices({askPermission:'once'});
      if (res?.error) {
        console.error('Не удалось получить доступ к медиаустройствам:', res.error);
        refAlertPlus.current?.handleShow?.(
          tx('chat.noMediaAccess')
        );
      }
    };
    // Запускаем асинхронную инициализацию
    initMediaDevices();

    // Добавление слушателя изменений ориентации
    window.addEventListener('resize', updateOrientation);
    window.addEventListener('orientationchange', updateOrientation);

    const handleDragover=(event)=>{
      event.preventDefault();  
    }
    const handleDrop=(event)=>{
      event.preventDefault();
      getModalAddDocs(checkFiles([...event.dataTransfer.files],0));      
    }
    window.addEventListener('paste', handlePaste);
    window.addEventListener('dragover', handleDragover);
    window.addEventListener('drop', handleDrop);    

    // Очистка слушателей при размонтировании компонента
    return () => {
      goToTargetMsgGlob=null;
      setRefTabMsgsGlob(undefined);
      window.removeEventListener('resize', updateOrientation);
      window.removeEventListener('orientationchange', updateOrientation);
      window.removeEventListener('paste', handlePaste);
      window.removeEventListener('dragover', handleDragover);
      window.removeEventListener('drop', handleDrop);
      refMounted.current=false;

      //запись медиасообщения при уходе из чата отменяется (без отправки), микрофон/камера освобождаются
      const rec=mediaRecorder.current;
      if (typeof rec?.time==='number') {
        rec.stop=true;
        if ((typeof rec.val==='object') && (rec.val!==null) && (rec.val.state!=='inactive')) {
          try {
            rec.val.stop();
          } catch (err) {}
        }
        if (rec.stream) {
          rec.stream.getTracks().forEach(track => track.stop());
        }
      }

      //наблюдение за сообщениями
      if (handleScroll.current) {
        if (refScrollContainer.current) {
          refScrollContainer.current.removeEventListener('scroll', handleScroll.current);
        }
        handleScroll.current=null;
        refScrollContainer.current=null;
      }
      //подгрузка предыдущих сообщений: обработчики держали бы отсоединённую таблицу до следующего открытия чата
      if (scrollableLastEvents!==undefined) {
        const {scrollable,wheelHandler,touchstartHandler,touchmoveHandler}=scrollableLastEvents;
        scrollable.removeEventListener('wheel', wheelHandler);
        scrollable.removeEventListener('touchstart', touchstartHandler);
        scrollable.removeEventListener('touchmove', touchmoveHandler);
        scrollableLastEvents=undefined;
      }
      if (observerRef.current) {
        observerRef.current.disconnect();
        observerRef.current=null;
      };
      if (mutationObserver.current) {
        mutationObserver.current.disconnect();
        mutationObserver.current=null;
      }
    };
  }, []);

  useEffect(() => {
    // Получение списка устройств при монтировании компонента
    user=getAuth();
  }, [api]);
  
  useEffect(() => {
    const groupIdParam = 
      !isNaN(+props?.match?.params?.group_id)
        ? +props.match.params.group_id
        : undefined;
    if (groupIdParam===undefined) {
      window.location.hash=`videochatgen`;
    }
    else {
      //setGroupId(groupIdParam); устанавливается в Aside
      /*if (groupInfo===null) {
        window.location.hash=`videochatgen`;
      }
      else {*/
      if (groupInfo!==null) {
        if (groupInfo.chat_groups_id!==groupIdParam) {
          //возможный переход по ссылке специальной вида https://localhost/#/c/tch
          return;  
        }
        // Переподключаем обработчики прокрутки при смене таблицы.
        if (scrollTableKeyRef.current!==chatTableKey) {
          scrollTableKeyRef.current=chatTableKey;
          const scrollable = document.getElementById(refTabMsgs.current.props.obj.tab_id).closest('div.react-bootstrap-table');
          // 1) Для ПК используем событие wheel
          if (scrollableLastEvents!==undefined) {
            //обработчики предыдущего чата снимаем с того элемента, на который они повешены
            scrollableLastEvents.scrollable.removeEventListener('wheel', scrollableLastEvents.wheelHandler);
            scrollableLastEvents.scrollable.removeEventListener('touchstart', scrollableLastEvents.touchstartHandler);
            scrollableLastEvents.scrollable.removeEventListener('touchmove', scrollableLastEvents.touchmoveHandler);
          }
          const wheelHandler=(e) => {
            // Если уже на самом верху (scrollTop===0) и крутят колесо дальше вверх (deltaY<0)
            if (scrollable.scrollTop === 0 && e.deltaY < 0) {
              //console.log('Пользователь пытается прокрутить выше верха контейнера (ПК)');
              getPrevMsgs();
              // Здесь можно запустить вашу логику (например, подгрузить что-то и т.п.)
            }
          }       
          scrollable.addEventListener('wheel', wheelHandler);
          // 2) Для смартфонов используем touch-события:
          let startY = 0;
          // Запоминаем координату Y при начале касания
          const touchstartHandler=(e) => {
            startY = e.touches[0].clientY;
          }
          scrollable.addEventListener('touchstart', touchstartHandler, { passive: true });
          // Отслеживаем движение пальцем
          const touchmoveHandler=(e) => {
            const currentY = e.touches[0].clientY;
            // Если вверху (scrollTop===0) и палец смещается вниз (currentY>startY) — значит пытаются «прокрутить выше»
            if (scrollable.scrollTop === 0 && currentY > startY) {
              //console.log('Пользователь пытается прокрутить выше верха контейнера (смартфон)');
              getPrevMsgs();
            }
          }
          scrollable.addEventListener('touchmove', touchmoveHandler, { passive: true });
          scrollableLastEvents={
            scrollable,
            wheelHandler,
            touchstartHandler,
            touchmoveHandler
          };        
        }  
      }
    }  
  }, [props.match?.params?.group_id,chatTableKey,groupId]);

  const markMessageAsRead=useCallback((msgIdsIn)=>{
    const gid=groupInfo?.chat_groups_id;
    if ((!gid) || (refLoadedGroupId.current!==gid) || (!Array.isArray(msgIdsIn)) || (msgIdsIn.length===0)) {
      return;
    }
    // Объединяем видимые сообщения в один запрос для каждого чата.
    const queue=pendingReads.current.get(gid) || {ids:new Set(),timer:null};
    pendingReads.current.set(gid,queue);
    for (const id of msgIdsIn) {
      queue.ids.add(id);
    }
    clearTimeout(queue.timer);
    const contacts=getTableContactsRef()?.current??null;
    queue.timer=setTimeout(()=>{
      pendingReads.current.delete(gid);
      markChatRead(gid,[...queue.ids],contacts);
    },1000);
  },[groupInfo?.chat_groups_id]);
    
  // Функция для отметки всех видимых сообщений при загрузке новых сообщений
  const markVisibleMessages = useCallback(async () => {    
    if ((!refTabMsgs.current) || (refLoadedGroupId.current!==groupInfo?.chat_groups_id)) return;
    const table = document.querySelector(`table#${refTabMsgs.current?.props?.obj?.tab_id}`);
    if (!table) return;    
    const msgElements = table.querySelectorAll('.chat-message[data-msgid]:not([data-msgstate="-1"])');
    const newMsgIds = [];
    for (const el of msgElements) {            
      const rect = el.getBoundingClientRect();
      const viewportHeight = window.innerHeight;
      const elementTop = rect.top;
      const elementBottom = rect.bottom;      
      // Проверяем, виден ли элемент (хотя бы частично)
      const isVisible = elementTop < viewportHeight && elementBottom > 0;      
      if (isVisible) {
        const msgId = parseInt(el.getAttribute('data-msgid'));
        if (msgId>0) {
          newMsgIds.push(msgId);
        }
      }
    };
    if (newMsgIds.length>0) {
      await markMessageAsRead(newMsgIds);  
    }
          
    // Для сообщений, которые оказались вне области видимости создаем "наблюдатель"
    if (observerRef.current) {
      observerRef.current.disconnect();
      observerRef.current=null;
    };
    if (mutationObserver.current) {
      mutationObserver.current.disconnect();
      mutationObserver.current=null;
    }
    const container = table.closest('.react-bootstrap-table');    
    if (handleScroll.current) {
      if (refScrollContainer.current) {
        refScrollContainer.current.removeEventListener('scroll', handleScroll.current);
      }
      handleScroll.current=null;
      refScrollContainer.current=null;
    }

    const observer = new IntersectionObserver(
        (entries) => {
          const newMsgIds = [];
          if (document.visibilityState !== 'visible') {
            console.log('IntersectionObserver noFocus');            
            pendingObserverInit.current = true;
            return;
          }
          for (const entry of entries) {            
            if (entry.isIntersecting) {
              // Находим сообщение в DOM
              const msgElement = entry.target;
              const msgIdAttr = parseInt(msgElement.getAttribute('data-msgid'));
              const msgStateAttr = parseInt(msgElement.getAttribute('data-msgstate'));
              if (msgIdAttr>0) {
                if (msgStateAttr!==-1) {
                  newMsgIds.push(msgIdAttr);
                }
                else {
                  observerRef.current.unobserve(msgElement);  
                }
              }
              else {
                observerRef.current.unobserve(msgElement);  
              }
            }
          };
          if (newMsgIds.length>0) {
            markMessageAsRead(newMsgIds);  
          }
        },
        {
            root: container, // viewport
            threshold: 0.5, // считаем прочитанным когда 50% сообщения видно
            rootMargin: '0px 0px 0px 0px' // небольшой отступ снизу
        }
    );
    
    observerRef.current = observer;
    
    // Функция для наблюдения за сообщениями в таблице
    const observeMessages = () => {
      const table = document.getElementById('chatMessages');
      if (!table) return;          
      // Находим все элементы .chat-message с data-msgid
      const msgElements = table.querySelectorAll('.chat-message[data-msgid]:not([data-msgstate="-1"])');
      msgElements.forEach(el => {
          const msgId = el.getAttribute('data-msgid');
          // Не наблюдаем за заглушкой (id = -1)
          if (msgId !== '-1') {
            observerRef.current.observe(el);
          }
      });
    };
    
    // Наблюдаем за изменениями в таблице (добавление новых сообщений)
    mutationObserver.current = new MutationObserver((mutations) => {
      mutations.forEach((mutation) => {
        if (mutation.type === 'childList' && mutation.addedNodes.length > 0) {
          // Проверяем, были ли добавлены новые сообщения
          const addedMessage = mutation.addedNodes[0]?.querySelector?.('.chat-message[data-msgid]:not([data-msgstate="-1"])');
          if (addedMessage) {
            const msgId = addedMessage.getAttribute('data-msgid');
            if (msgId !== '-1') {
              observerRef.current.observe(addedMessage);
            }
          }
        }
      });
    });
    
    // Настраиваем наблюдение за изменениями в таблице
    const tableBody = document.querySelector(`table#${refTabMsgs.current.props.obj.tab_id} tbody`);
    if (tableBody) {
      mutationObserver.current.observe(tableBody, {
        childList: true,
        subtree: true
      });
    }

    // При прокрутке контейнера обновляем observer для новых элементов
    handleScroll.current = () => {      
      // для более точного определения видимости после прокрутки
      const entries = observerRef.current.takeRecords();
      const newMsgIds = [];
      for (const entry of entries) {            
        if (entry.isIntersecting) {
          // Находим сообщение в DOM
          const msgElement = entry.target;
          const msgIdAttr = parseInt(msgElement.getAttribute('data-msgid'));
          const msgStateAttr = parseInt(msgElement.getAttribute('data-msgstate'));
          if (msgIdAttr>0) {
            if (msgStateAttr!==-1) {
              newMsgIds.push(msgIdAttr);
            }
            else {
              observerRef.current.unobserve(msgElement);  
            }
          }
          else {
            observerRef.current.unobserve(msgElement);  
          }
        }
      };
      if (newMsgIds.length>0) {
        markMessageAsRead(newMsgIds);  
      }
    }
    if (container) {
      container.addEventListener('scroll', handleScroll.current);
      refScrollContainer.current=container;
    }
    else {
      handleScroll.current = null;
    }

    // Наблюдаем за существующими сообщениями
    setTimeout(observeMessages, 0);
  }, [markMessageAsRead]);

  const reconnectSeq=useConnectionStore((state)=>state.reconnectSeq);
  const refSyncMsgs=useRef(null),
        syncedSeq=useRef(reconnectSeq);

  // Эффект для отслеживания активации вкладки
  useEffect(() => {
      const handleVisibilityChange = () => {
        if (document.visibilityState === 'visible' && pendingObserverInit.current) {
          pendingObserverInit.current = false;
          // Вызываем markVisibleMessages для инициализации наблюдателей
          markVisibleMessages();
        }
      };
      document.addEventListener('visibilitychange', handleVisibilityChange);
      return () => {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      }  
  }, [markVisibleMessages]); // markVisibleMessages должен быть стабильным (useCallback)*/

  //Автоматическая синхронизация сообщений открытого чата после переподключения WebSocket
  useEffect(()=>{
    if (syncedSeq.current!==reconnectSeq) {
      syncedSeq.current=reconnectSeq;
      refSyncMsgs.current?.();
    }
  },[reconnectSeq]);    

  // Функция для обновления ориентации
  var updateOrientation = () => {
    useStoreMediaSettings.getState().setOrientation(
      (window.innerWidth > window.innerHeight)?'landscape':'portrait'
    );
  };

  //var intl = useIntl();
      
  var [chatMsgState, setChatMsgState] = useState({...defChatState});

  //групповое выделение сообщений: selState - для отрисовки, refSel - всегда актуальное (обработчики document)
  var [selState, setSelState] = useState(defSelState);
  var refSel=useRef(defSelState),
      //функции выделения текущего рендера (для обработчиков document)
      refSelApi=useRef(null),
      refLongPress=useRef({timer:null,firedAt:0,x:0,y:0,msgId:null,pointerType:''});

  //смена чата - выделение снимаем
  useEffect(() => {
    if (refSel.current.on) {
      refSel.current=defSelState;
      setSelState(defSelState);
    }
  }, [props.match?.params?.group_id]);

  //долгое нажатие (мышь/палец) на сообщение включает выделение; в режиме выделения клик по сообщению - галочка
  //(перехват в фазе захвата: ссылки, картинки, цитаты и действия сообщения не срабатывают), Shift+клик - диапазон, Esc - выход
  useEffect(() => {
    const lp=refLongPress.current;
    const clearTimer=()=>{
      if (lp.timer!==null) {
        clearTimeout(lp.timer);
        lp.timer=null;
      }
    };
    const isInTable=(target)=>((target instanceof Element) && (target.closest('table#chatMessages')!==null));
    //строка сообщения, которое можно выделить, по элементу события
    const getSelectableRow=(target)=>{
      const tr=(target instanceof Element)?target.closest('table#chatMessages > tbody > tr'):null;
      const msgEl=tr?.querySelector('div.chat-message[data-msgid]');
      if (!msgEl) {
        return null;
      }
      const msgId=+msgEl.getAttribute('data-msgid');
      const row=refTabMsgs.current?.state?.rows?.find((el)=>(el.id===msgId));
      return (isSelectableMsg(row))?row:null;
    };
    const fire=(msgId)=>{
      clearTimer();
      lp.firedAt=Date.now();
      try {
        window.getSelection()?.removeAllRanges();
      } catch (err) {}
      try {
        navigator.vibrate?.(25);
      } catch (err) {}
      refSelApi.current?.enter(msgId);
    };
    const onPointerDown=(e)=>{
      //новое нажатие: клик после прошлого долгого нажатия уже не ждём
      lp.firedAt=0;
      lp.pointerType=e.pointerType;
      clearTimer();
      if ((refSel.current.on) || (!e.isPrimary) || ((e.pointerType==='mouse') && (e.button!==0))) {
        return;
      }
      if ((!isInTable(e.target)) || (e.target.closest(longPressExclude)!==null)) {
        return;
      }
      const row=getSelectableRow(e.target);
      if (row===null) {
        return;
      }
      lp.x=e.clientX;
      lp.y=e.clientY;
      lp.msgId=row.id;
      lp.timer=setTimeout(()=>fire(row.id),longPressMs);
    };
    const onPointerMove=(e)=>{
      //сдвиг (прокрутка, выделение текста) - не долгое нажатие
      if ((lp.timer!==null) && ((Math.abs(e.clientX-lp.x)>longPressMoveTolerance) || (Math.abs(e.clientY-lp.y)>longPressMoveTolerance))) {
        clearTimer();
      }
    };
    const onPointerEnd=()=>{
      clearTimer();
    };
    const onContextMenu=(e)=>{
      if ((lp.pointerType==='mouse') || (!isInTable(e.target))) {
        return;
      }
      //долгое нажатие пальцем: системное меню (копировать, сохранить картинку) не показываем
      if (lp.timer!==null) {
        e.preventDefault();
        fire(lp.msgId);
      }
      else if ((lp.firedAt>0) || ((refSel.current.on) && (getSelectableRow(e.target)!==null))) {
        e.preventDefault();
      }
    };
    const onClickCapture=(e)=>{
      if (!isInTable(e.target)) {
        return;
      }
      if (lp.firedAt>0) {
        //клик, завершающий долгое нажатие, не снимает только что поставленную галочку и не открывает действия
        lp.firedAt=0;
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      if (!refSel.current.on) {
        return;
      }
      const row=getSelectableRow(e.target);
      if (row===null) {
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      refSelApi.current?.toggle(row.id,e.shiftKey);
    };
    const onKeyDown=(e)=>{
      if ((e.key==='Escape') && (refSel.current.on) && (document.querySelector('.modal.show')===null)) {
        refSelApi.current?.exit();
      }
    };
    document.addEventListener('pointerdown', onPointerDown, {capture:true,passive:true});
    document.addEventListener('pointermove', onPointerMove, {capture:true,passive:true});
    document.addEventListener('pointerup', onPointerEnd, true);
    document.addEventListener('pointercancel', onPointerEnd, true);
    document.addEventListener('contextmenu', onContextMenu, true);
    document.addEventListener('click', onClickCapture, true);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      clearTimer();
      document.removeEventListener('pointerdown', onPointerDown, {capture:true});
      document.removeEventListener('pointermove', onPointerMove, {capture:true});
      document.removeEventListener('pointerup', onPointerEnd, true);
      document.removeEventListener('pointercancel', onPointerEnd, true);
      document.removeEventListener('contextmenu', onContextMenu, true);
      document.removeEventListener('click', onClickCapture, true);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  if (!((typeof props==='object') && (typeof props['match']==='object') && (typeof props.match['params']==='object') && (typeof props.match.params['group_id']==='string') && (!isNaN(+props.match.params.group_id)))) {
    return null;
  }    

  var setEndChat=()=>{
    const tab = document.getElementById('chatMessages'),
          div=tab.closest('div'),
          html=document.querySelector('html');
    //html.style.height=`${window.screen.availHeight}px`;
    div.scrollTop = div.scrollHeight;
    html.scrollTop = html.scrollHeight;
  }

  //---групповое выделение сообщений---
  var setSel=(newSel)=>{
    refSel.current=newSel;
    setSelState(newSel);
  }
  var exitSelectMsgs=()=>{
    if (refSel.current.on) {
      setSel(defSelState);
    }
  }
  //msgId - сразу отмеченное сообщение (долгое нажатие, "Выбрать"), без него - режим без отметок (кнопка в шапке)
  var enterSelectMsgs=(msgId)=>{
    const isMsg=(typeof msgId==='number');
    //поле ввода закрыто панелью выделения - набор текста в него не уходит
    if ((refChatArea.current) && (document.activeElement===refChatArea.current)) {
      refChatArea.current.blur();
    }
    setSel({on:true,ids:(isMsg)?[msgId]:[],anchor:(isMsg)?msgId:null});
  }
  //isRange (Shift+клик) - отмечаются все сообщения от предыдущего отмеченного до текущего
  var toggleSelectMsg=(msgId,isRange)=>{
    const prev=refSel.current;
    if (!prev.on) {
      return;
    }
    const ids=new Set(prev.ids),
          rows=refTabMsgs.current?.state?.rows || [];
    if ((isRange===true) && (typeof prev.anchor==='number') && (prev.anchor!==msgId)) {
      const idx1=rows.findIndex((el)=>(el.id===prev.anchor)),
            idx2=rows.findIndex((el)=>(el.id===msgId));
      if ((idx1>-1) && (idx2>-1)) {
        for (let i=Math.min(idx1,idx2); i<=Math.max(idx1,idx2); i++) {
          if (isSelectableMsg(rows[i])) {
            ids.add(rows[i].id);
          }
        }
      }
      else {
        ids.add(msgId);
      }
    }
    else if (ids.has(msgId)) {
      ids.delete(msgId);
      //сняли последнюю галочку - выходим из режима выделения (как в мессенджерах)
      setSel((ids.size===0)?defSelState:{...prev,ids:[...ids],anchor:msgId});
      return;
    }
    else {
      ids.add(msgId);
    }
    if (ids.size>maxSelMsgs) {
      refAlertPlus.current?.handleShow?.(tx('chat.maxSel',{n:maxSelMsgs}));
      return;
    }
    setSel({...prev,ids:[...ids],anchor:msgId});
  }
  refSelApi.current={enter:enterSelectMsgs,exit:exitSelectMsgs,toggle:toggleSelectMsg};
  //выделенные сообщения в порядке следования в чате (удалённые после выделения - отбрасываются)
  var getSelRows=()=>{
    if (!refSel.current.on) {
      return [];
    }
    const ids=new Set(refSel.current.ids);
    return (refTabMsgs.current?.state?.rows || []).filter((el)=>((ids.has(el.id)) && (isSelectableMsg(el))));
  }
  var isOwnMsg=(row)=>(+row?.autor_id===+currUser?.id);
  //ФИО автора (в строках сообщений его нет - берём из кэша пользователей чата)
  var getMsgAutorFio=(row)=>{
    if (isOwnMsg(row)) {
      return currUser?.fio || '';
    }
    return cacheUsers?.[row.autor_id]?.fio || '';
  }
  //текст сообщения для копирования ('' - текста нет: аудио, видео, файлы без подписи)
  var getMsgCopyTxt=(row)=>{
    if (row?.stage!==1) {
      return '';
    }
    try {
      if ((row.type===1) || (row.type===4)) {
        return (row.txt || '').trim();
      }
      if (row.type===6) {
        return (JSON.parse(row.txt)?.txt || '').trim();
      }
      if (row.type===7) {
        const msgObj=JSON.parse(row.txt),
              place=(Array.isArray(msgObj?.p))?tx('chat.mapMarkAt',{lat:msgObj.p[0],lon:msgObj.p[1]}):'';
        return [(msgObj?.t || '').trim(),place].filter((el)=>(el!=='')).join('\n');
      }
    } catch (err) {
      console.error('Ошибка разбора сообщения:',err);
    }
    return '';
  }
  //ответ на сообщение (переотправка при этом отменяется)
  var startReply=(row)=>{
    setChatMsgState((prev)=>{
      const msgNewState={...prev};
      delete msgNewState.fwdRows;
      msgNewState.parentId=row.id;
      msgNewState.parentTypeSend=1;
      msgNewState.parentTxt=row.txt;
      msgNewState.parentType=row.type;
      msgNewState.parentAutorId=row.autor_id;
      msgNewState.parentFio=getMsgAutorFio(row);
      msgNewState.parentStage=row.stage;
      return msgNewState;
    });
  }
  //переотправка одного или нескольких сообщений: блок над полем ввода, можно добавить текст;
  //отправляются по кнопке/Enter в порядке следования в чате (ответ и редактирование отменяются)
  var startForward=(rows)=>{
    const fwdRows=[...rows].sort((a,b)=>(a.id-b.id)).map((el)=>({
      id:el.id,
      txt:el.txt,
      type:el.type,
      autor_id:el.autor_id,
      fio:getMsgAutorFio(el),
      stage:el.stage
    }));
    setChatMsgState((prev)=>{
      if (prev.edit>0) {
        //в поле - текст редактируемого сообщения
        return {...defChatState,fwdRows};
      }
      const msgNewState={...prev,fwdRows};
      for (const key of parentKeys) {
        delete msgNewState[key];
      }
      return msgNewState;
    });
    //на ПК - сразу в поле ввода (Enter отправит), на смартфоне клавиатуру не открываем
    if ((typeof window.matchMedia==='function') && (window.matchMedia('(hover: hover) and (pointer: fine)').matches)) {
      setTimeout(()=>refChatArea.current?.focus(),0);
    }
  }
  //отмена ответа/переотправки (набранный текст остаётся)
  var cancelReplyFwd=()=>{
    setChatMsgState((prev)=>{
      const msgNewState={...prev};
      for (const key of parentKeys) {
        delete msgNewState[key];
      }
      delete msgNewState.fwdRows;
      return msgNewState;
    });
  }
  //удалены сообщения ids: редактирование/ответ/переотправка в поле ввода, ссылающиеся на них, сбрасываются
  var dropComposeRefs=(ids)=>{
    setChatMsgState((prev)=>{
      if ((prev.edit>0) && (ids.has(prev.edit))) {
        return {...defChatState};
      }
      let msgNewState=prev;
      if ((typeof prev.parentId==='number') && (ids.has(prev.parentId))) {
        msgNewState={...prev};
        for (const key of parentKeys) {
          delete msgNewState[key];
        }
      }
      if ((Array.isArray(prev.fwdRows)) && (prev.fwdRows.some((el)=>ids.has(el.id)))) {
        msgNewState={...msgNewState,fwdRows:prev.fwdRows.filter((el)=>(!ids.has(el.id)))};
        if (msgNewState.fwdRows.length===0) {
          delete msgNewState.fwdRows;
        }
      }
      return msgNewState;
    });
  }
  var copySelMsgs=async ()=>{
    const rows=getSelRows();
    let txt='',
        cnt=0;
    if (rows.length===1) {
      txt=getMsgCopyTxt(rows[0]);
      cnt=(txt!=='')?1:0;
    }
    else {
      //несколько сообщений: с автором и временем, как в мессенджерах
      const parts=[];
      for (const row of rows) {
        const msgTxt=getMsgCopyTxt(row);
        if (msgTxt!=='') {
          const msgDate=new Date(row.insdate).toLocaleString(getLangTag(),{dateStyle:'short',timeStyle:'short'});
          parts.push(`${getMsgAutorFio(row)}, [${msgDate}]\n${msgTxt}`);
        }
      }
      txt=parts.join('\n\n');
      cnt=parts.length;
    }
    if (txt==='') {
      refAlertPlus.current?.handleShow?.(tx('chat.noTextToCopy'));
      return;
    }
    try {
      await navigator.clipboard.writeText(txt);
      exitSelectMsgs();
      refAlertPlus.current?.handleShow?.(
        (rows.length===1)?tx('chat.copied'):tx('chat.copiedN',{n:cnt})
      );
    } catch (err) {
      console.error('Ошибка копирования в буфер обмена:',err);
      refAlertPlus.current?.handleShow?.(tx('chat.copyFailed'));
    }
  }
  var forwardSelMsgs=()=>{
    const rows=getSelRows();
    if (rows.length===0) {
      return;
    }
    startForward(rows);
    exitSelectMsgs();
  }
  //удаление сообщений одним запросом (l1 chatDelMsgs - и для одного, и для выделенных):
  //Set удалённых id или false (ошибка); получатели - одно событие chatBroadcastMsgsDel, без push
  var delMsgsRequest=async (gid,ids)=>{
    let res=null;
    try {
      res=await api.webRtc({
        type: 'chatDelMsgs',
        params: {
          groupId:gid,
          msgIds:ids
        }
      });
    } catch (err) {
      console.error('Ошибка удаления сообщений:',err);
    }
    if (!Array.isArray(res?.ids)) {
      console.log(res);
      return false;
    }
    return new Set(res.ids);
  }
  //удалённые - "Сообщение удалено" в таблице (если чат ещё открыт), ссылки на них в поле ввода сбрасываются
  var applyMsgsDeleted=(gid,okIds)=>{
    if ((okIds.size===0) || (!refMounted.current) || (refTabMsgs.current?.props?.obj?.paramGroup?.groupId!==gid)) {
      return;
    }
    const rowsNew=refTabMsgs.current.state.rows.map((el)=>((okIds.has(el.id))?{...el,txt:'',stage:2}:el));
    refTabMsgs.current.setState(
      {rows:rowsNew},
      ()=>{
        refTabMsgs.current?.props?.obj?.afterLoadRows();
      }
    );
    dropComposeRefs(okIds);
  }
  //удаляются только свои сообщения (как и для одного сообщения)
  var deleteSelMsgs=()=>{
    const rows=getSelRows(),
          ownRows=rows.filter(isOwnMsg),
          othersCount=rows.length-ownRows.length;
    if (ownRows.length===0) {
      refAlertPlus.current?.handleShow?.(tx('chat.noOwnSelected'));
      return;
    }
    const gid=groupId;
    refConfirmPlus.current.handleShow(
      <>
        <div>{tx('chat.delSelConfirm',{n:ownRows.length})}</div>
        {(othersCount>0)?
          <div style={{marginTop:'0.5rem',fontSize:'0.9rem',color:'#6c757d'}}>
            {tx('chat.othersNotDeleted',{n:othersCount})}
          </div>
          :null
        }
      </>,
      async (res)=>{
        if (!res) {
          return;
        }
        refLoading.current?.handleShow();
        const okIds=await delMsgsRequest(gid,ownRows.map((el)=>el.id));
        if (!refMounted.current) {
          return;
        }
        refLoading.current?.handleHide();
        if (okIds===false) {
          refAlertPlus.current?.handleShow?.(tx('chat.delMsgsError'));
          return;
        }
        //пока удаляли, могли перейти в другой чат - его строки не трогаем
        applyMsgsDeleted(gid,okIds);
        exitSelectMsgs();
        if (okIds.size<ownRows.length) {
          refAlertPlus.current?.handleShow?.(tx('chat.delPartFailed',{n:ownRows.length-okIds.size,total:ownRows.length}));
        }
      }
    );
  }
  //---конец группового выделения---

  var getModalActionForMsg=(row)=>{
    let differenceInHours;
    if (row.autor_id===user.id) {
      const date=new Date(row.insdate);        
      const timestamp1 = date.getTime();
      const timestamp2 = (new Date()).getTime();
      differenceInHours = (timestamp2 - timestamp1)/3600000;
    }
    const msgTxt=row.txt.trim(),
          is46=(row.type===6); 
    let msgObj;
    if (is46) {
      msgObj=safeJsonObj(msgTxt) || {};
    }                                                     
    refWinModal.current.setState({
      modalShow:true,
      size:'sm',
      header:tx('chat.msgActions'),
      nextButtonDisplay:'none',
      bodyStyle:{padding:'0.3rem 0'},
      body:<div style={{position: 'relative',width: 'fit-content',margin: 'auto'}}>
              <ButtonGroup vertical className="chat-msg-actions">
                {((row.autor_id===user.id) && (differenceInHours<1) && ((row.type===1) || (row.type===4) || (row.type===6)))?
                <Button 
                  variant="outline-primary"
                  onClick={()=>{
                    if (is46) {
                      const caption=(typeof msgObj?.txt==='string')?msgObj.txt:'';
                      setChatMsgState({
                        val:caption,
                        files:(Array.isArray(msgObj?.files))?msgObj.files:[],
                        row:caption.split('\n').length,
                        visSend:true,
                        edit:row.id
                      });
                    }
                    else {
                      const plain=(typeof msgTxt==='string')?msgTxt:'';
                      setChatMsgState({
                        val:plain,
                        files:undefined,
                        row:plain.split('\n').length,
                        visSend:true,
                        edit:row.id
                      });
                    }                          
                    refChatArea.current.style.height = '0';                            
                    // обновляем высоту
                    setTimeout(() => {
                      refChatArea.current.style.height = `${refChatArea.current.scrollHeight}px`;                
                      setEndChat();
                    }, 0);
                    refWinModal.current.setDefState();
                  }}
                >
                  {tx('common.edit')}
                </Button>
                :null
                }
                {(row.autor_id===user.id)?
                <Button 
                  variant="outline-primary"
                  onClick={()=>{
                    refConfirmPlus.current.handleShow(
                      tx('chat.delMsgConfirm'),
                      async (res)=>{
                        if (res) {
                          const gid=groupId,
                                okIds=await delMsgsRequest(gid,[row.id]);
                          if (!refMounted.current) {
                            return;
                          }
                          if ((okIds!==false) && (okIds.has(row.id))) {
                            //поле ввода сбрасывается, только если редактировали/отвечали/переотправляли это сообщение
                            applyMsgsDeleted(gid,okIds);
                            if (refChatArea.current) {
                              refChatArea.current.style.height = '0';
                            }
                            // обновляем высоту
                            setTimeout(() => {
                              if (!refChatArea.current) {
                                return;
                              }
                              refChatArea.current.style.height = `${refChatArea.current.scrollHeight}px`;
                              setEndChat();
                            }, 0);
                            refWinModal.current.setDefState();
                          }
                          else {
                            refAlertPlus.current.handleShow(tx('chat.delMsgError'));
                          }
                        }
                      }
                    )                        
                  }}
                >
                  {tx('common.delete')}
                </Button>
                :null
                }
                {(row.autor_id!==user.id)?
                <Button 
                  variant="outline-primary"
                  onClick={()=>{
                    startReply(row);
                    refWinModal.current.setDefState();
                  }}
                >
                  {tx('chat.reply')}
                </Button>
                :null
                }
                <Button
                  variant="outline-primary"
                  onClick={()=>{
                    startForward([row]);
                    refWinModal.current.setDefState();
                  }}
                >
                  {tx('chat.forward')}
                </Button>
                {((row.type===1) || ((is46) && (typeof msgObj?.txt==='string') && (msgObj.txt.length>0)))?
                <Button 
                  variant="outline-primary"
                  onClick={()=>{
                    /*await */navigator.clipboard?.writeText?.((is46)?(msgObj?.txt || ''):(msgTxt || ''));
                    refWinModal.current.setDefState();
                    refAlertPlus.current.handleShow(tx('chat.copied'));
                  }}
                >
                  {tx('common.copy')}
                </Button>
                :null
                }
                <Button
                  variant="outline-primary"
                  title={tx('chat.selectMany')}
                  onClick={()=>{
                    refWinModal.current.setDefState();
                    enterSelectMsgs(row.id);
                  }}
                >
                  {tx('chat.select')}
                </Button>
              </ButtonGroup>
            </div>
    })
  }

  var checkEmojiAdd=(rowIndex)=>{
    var rowsNew=refTabMsgs.current.state.rows,//!!!!
        date=new Date(rowsNew[rowIndex].insdate),
        timestamp1 = date.getTime(),
        timestamp2 = (new Date()).getTime(),
        differenceInHours = (timestamp2 - timestamp1)/3600000,
        maxDifferenceInHours=72;
    if (differenceInHours>maxDifferenceInHours) {
      refAlertPlus.current.handleShow(tx('chat.emojiLimit',{n:maxDifferenceInHours}));
      return false;      
    }
    else {
      return true;
    }
  }  

  var handleEmojiAdd=async (params,rowIndex)=>{
    const table=refTabMsgs.current;
    if ((!isActiveChatTable(table,params.groupId)) || (table.state.rows[rowIndex]?.id!==params.edit) || (!checkEmojiAdd(rowIndex))) {
      return false;
    }
    //если автор сообщения не текущий пользователь то по клику наращиваем кол-во эмоджи этого,
    //передаем инфу об этом в БД
    var res=await api.webRtc({
      type: 'chatSendMsgReact',
      params
    });
    if ((res?.res===1) && (isActiveChatTable(table,params.groupId))) {
      // Подгрузка истории за время запроса могла сдвинуть индекс сообщения.
      const rowsNew=[...table.state.rows];
      const index=rowsNew.findIndex(row=>row.id===params.edit);
      if (index===-1) {
        return;
      }
      const elNew={...rowsNew[index],reacts:{...rowsNew[index].reacts}};
      elNew.reacts[params.react]=[...(elNew.reacts[params.react] || [])];
      var indE=elNew.reacts[params.react].indexOf(user.id);
      if (indE>-1) {
        elNew.reacts[params.react].splice(indE,1);
        if (elNew.reacts[params.react].length===0) {
          delete elNew.reacts[params.react];
        }
        if (Object.keys(elNew.reacts).length===0) {
          elNew.reacts=null;  
        }
      }
      else {
        elNew.reacts[params.react].push(user.id);
      }
      if (elNew.reacts!==null) {
        //не обновляется без этого/костыль (так устроен компонент, но при этом это наиболее производительный вариант),
        //т.к. другие варианты предполагают полное пересоздание строки
        elNew._timestamp= Date.now();  
      }
      rowsNew[index]=elNew;
      table.setState({rows:rowsNew});
    }
  }

  var setMsgCurrent=(eTarget)=>{
    if (refMsgCurrent.current!==undefined) {
      refMsgCurrent.current.classList.remove('current');  
    }
    var curMsg=eTarget.closest('td').querySelector('div.chat-message');
    curMsg.classList.add('current');
    refMsgCurrent.current=curMsg;
  }

  var getTxtParent=(rowIn)=>{
    var txtPB=null;
    var getTxt=(txtIn)=>{
      const s=String(txtIn ?? '');
      return (s.length>maxTxtLengthForPrnt)?(s.substring(0,maxTxtLengthForPrnt)+'...'):s;
    }
    if (rowIn?.stage===1) {
      var msgType=mediaTypeMapReverse[rowIn.type];
      const rawTxt=String(rowIn.txt ?? '');
      if (msgType==='t') {
        txtPB=getTxt(rawTxt);               
      }
      else if (msgType==='a') {
        txtPB=tx('push.audioMsg');               
      }
      else if (msgType==='v') {
        txtPB=tx('push.videoMsg');               
      }
      else if (msgType==='m') {
        const msgObj=safeJsonObj(rawTxt);
        if ((typeof msgObj?.t==='string') && (msgObj.t.trim().length>0)) {
          txtPB=getTxt(msgObj.t.trim());
        }
        else {
          txtPB=<span style={{fontStyle: 'italic'}}>{tx('sm.mapMark')}</span>;  
        }
      }
      else if (msgType==='o') {
        const msgObj=safeJsonObj(rawTxt);
        if ((typeof msgObj?.txt==='string') && (msgObj.txt.trim().length>0)) {
          txtPB=getTxt(msgObj.txt.trim());
        }
        else {
          const filesCnt=(Array.isArray(msgObj?.files))?msgObj.files.length:0;
          txtPB=<span style={{fontStyle: 'italic'}}>{tx('chat.files',{n:filesCnt})}</span>;
        }
      }
      else {
        txtPB=getTxt(rawTxt);
      }
    }
    else if (rowIn?.stage===2) {
      txtPB=<span style={{fontStyle: 'italic'}}>{tx('chat.deletedMsg')}</span>;  
    }
    return txtPB;
  }

  // И история, и события WebSocket могут упоминать участников, которых уже нет в группе.
  const loadMessageMembers=(rows)=>{
    if (!(groupInfo?.chat_groups_type>1)) {
      return;
    }
    // Общее событие канала скрывает контакты. Администратору нужна полная карточка из истории.
    for (const row of rows) {
      if ((!channelAdmin) && (row.contact) && (!cacheUsers[row.contact.id]?.fio)) {
        cacheUsers[row.contact.id]={...row.contact};
      }
    }
    const msgIds=new Set(),requestedUsers=new Set();
    for (const row of rows) {
      if (!(row?.id>0)) {
        continue;
      }
      const ids=[row.autor_id];
      if ((row.type>=8) && (row.type<=12) && (row.txt)) {
        ids.push(...String(row.txt).split(',').map(Number));
      }
      for (const id of ids) {
        if ((id>0) && (!cacheUsers[id]?.fio) && (!requestedUsers.has(id))) {
          msgIds.add(row.id);
          requestedUsers.add(id);
        }
      }
    }
    if (msgIds.size>0) {
      const list=[...msgIds],reqs=[];
      for (let i=0;i<list.length;i+=200) {
        reqs.push(api.chat.getGroupMembersByMsgs(groupInfo.chat_groups_id,list.slice(i,i+200)));
      }
      return Promise.all(reqs).then(batches=>{
        for (const members of batches) {
          if (Array.isArray(members)) {
            for (const member of members) {
              cacheUsers[member.id]=member;
            }
          }
        }
      }).catch(err=>console.error('Ошибка загрузки участников чата:',err));
    }
  };

  //Синхронизация сообщений активного чата после переподключения: подгружает новые сообщения,
  //обновляет редактирования/удаления/реакции и статусы без потери черновика и прокрутки
  refSyncMsgs.current=async ()=>{
    const table=refTabMsgs.current,
          gid=groupInfo?.chat_groups_id;
    if ((!refMounted.current) || (!isActiveChatTable(table,gid)) || (typeof api.chat?.getMsgs!=='function')) {
      return;
    }
    const domTable=document.getElementById('chatMessages'),
          scrollBox=domTable?.closest('div');
    const wasAtBottom=(!scrollBox) || ((scrollBox.scrollHeight-scrollBox.scrollTop-scrollBox.clientHeight)<=40);
    const prevRows=Array.isArray(table.state?.rows)?table.state.rows:[];
    const before=new Map(prevRows.filter(r=>r.id>0).map(r=>[r.id,r]));
    const active=()=>((refMounted.current) && (isActiveChatTable(table,gid))
      && (useConnectionStore.getState().reconnectSeq===reconnectSeq));
    const fetchedRows=[];
    let hasPrev=false;
    try {
      const tail=await api.chat.getMsgs({groupId:gid});
      if ((!active()) || (tail?.err) || (!Array.isArray(tail?.rows))) {
        return;
      }
      hasPrev=(tail.prev===1);
      // Обновляем также старые правки, удаления, ответы и реакции. Пропуски между
      // результатами поиска не загружаем целиком. Последний диапазон доводим до хвоста,
      // только если перед хвостом не было намеренного разрыва (gapBefore).
      const ranges=[];
      const end=tail.rows[0]?.id;
      let gapBeforeTail=false;
      for (const row of before.values()) {
        if (!end) {
          break;
        }
        if (row.id>=end) {
          gapBeforeTail=(ranges.length>0) && (row.gapBefore===true);
          break;
        }
        if ((!ranges.length) || (row.gapBefore)) {
          ranges.push({start:row.id,end:row.id+1});
        }
        else {
          ranges[ranges.length-1].end=row.id+1;
        }
      }
      if ((ranges.length) && (!gapBeforeTail)) {
        ranges[ranges.length-1].end=end;
      }
      // Ограничиваем число страниц на диапазон, чтобы многодневный перерыв не подвесил вкладку;
      // остаток помечаем разрывом gapBefore для подгрузки по клику.
      const maxSyncPages=15;
      let pendingGap=false;
      for (const range of ranges) {
        let cursor=range.start,
            pages=0,
            rangeStart=(fetchedRows.length>0);
        while ((cursor<range.end) && (pages<maxSyncPages)) {
          const page=await api.chat.getMsgs({groupId:gid,lastId:range.end,targetId:cursor});
          if ((!active()) || (page?.err) || (!Array.isArray(page?.rows))) {
            return;
          }
          ++pages;
          if (!page.rows.length) {
            break;
          }
          if (!fetchedRows.length) {
            hasPrev=(page.prev===1);
          }
          else if ((rangeStart) || (pendingGap)) {
            page.rows[0]={...page.rows[0],gapBefore:true};
          }
          rangeStart=false;
          pendingGap=false;
          fetchedRows.push(...page.rows);
          const last=page.rows[page.rows.length-1].id;
          if ((page.next!==1) || (last<cursor)) {
            break;
          }
          cursor=last+1;
          if (pages>=maxSyncPages) {
            pendingGap=true;
          }
        }
      }
      if (tail.rows.length) {
        if ((fetchedRows.length>0) && ((gapBeforeTail) || (pendingGap))) {
          fetchedRows.push({...tail.rows[0],gapBefore:true},...tail.rows.slice(1));
        }
        else {
          fetchedRows.push(...tail.rows);
        }
      }
    } catch (err) {
      console.error('Ошибка синхронизации сообщений чата',err);
      return;
    }
    const members=loadMessageMembers(fetchedRows);
    if (members) {
      await members;
      if (!active()) {
        return;
      }
    }
    const undelivered=fetchedRows.filter((r)=>((r?.id>0) && (r.state===1))).map((r)=>r.id);
    if ((undelivered.length>0) && (typeof api.chat?.setMsgsStateUser==='function')) {
      api.chat.setMsgsStateUser(gid,undelivered).catch((err)=>console.error('Ошибка подтверждения доставки при синхронизации:',err));
    }
    const firstFetchedId=fetchedRows[0]?.id;
    table.setState((prev)=>{
      if (!active()) {
        return null;
      }
      const now=Date.now();
      const rows=new Map(fetchedRows.map(row=>[row.id,{...row,_timestamp:now}]));
      let prependedOlder=false;
      // События WebSocket, отметки прочтения и прокрутка истории могли изменить таблицу за время запроса.
      for (const row of prev.rows) {
        if (row.id<=0) {
          continue;
        }
        const prevRow=before.get(row.id);
        if (prevRow===row) {
          continue;
        }
        if ((firstFetchedId!==undefined) && (row.id<firstFetchedId)) {
          prependedOlder=true;
        }
        const fresh=rows.get(row.id);
        // Если за время синхронизации изменились только отметка прочтения (applyReadReceipts)
        // или флаг разрыва (getPrevMsgs), не откатываем свежие правки, удаления и реакции с сервера.
        if ((fresh) && (prevRow)
            && (row.txt===prevRow.txt) && (row.stage===prevRow.stage)
            && (row.reacts===prevRow.reacts) && (row.insdate===prevRow.insdate)) {
          const merged={...fresh};
          if (row.state===-1) {
            merged.state=-1;
          }
          if (row.gapBefore!==prevRow.gapBefore) {
            merged.gapBefore=row.gapBefore;
          }
          rows.set(row.id,merged);
          continue;
        }
        rows.set(row.id,row);
      }
      const next=[...rows.values()].sort((a,b)=>a.id-b.id);
      const showPrev=(prependedOlder)?(prev.rows[0]?.id===-1):hasPrev;
      if ((showPrev) && (next.length)) {
        next.unshift({id:-1,txt:'',type:-1});
      }
      return {rows:next};
    },()=>{
      if (!active()) {
        return;
      }
      refLoadedGroupId.current=gid;
      setTimeout(()=>markVisibleMessages(),0);
      if ((wasAtBottom) || (before.size===0)) {
        setEndChat();
      }
    });
  };

  //объект для таблицы с данными из БД
  var tableAPIObj={
    stateLoadObj:refLoading,
    tab_id:"chatMessages",
    bodyClasses:'body_row_dblclick',
    getRowsForComponentDidMount:true,
    apiMethod:'chat.getMsgs',
    paramGroup:{groupId},
    groupInfo,
    getPrevMsgs,
    loadMessageMembers,
    applyReadReceipts:(table,ids)=>{
      const unread=document.getElementById('chatMessages')?.querySelectorAll('.chat-message[data-msgid]:not([data-msgstate="-1"])');
      for (const el of unread || []) {
        if (ids.has(+el.dataset.msgid)) {
          el.setAttribute('data-msgstate','-1');
          observerRef.current?.unobserve(el);
        }
      }
      table.setState(prev=>({
        rows:prev.rows.map(row=>(ids.has(row.id))?{...row,state:-1}:row)
      }));
    },
    parParentID:['groupId'], 
    setComponentThis,
    beforeGetAPI:(thisV,parForAPI,prevProps)=>{
      if ((parForAPI.groupId===undefined) || (thisV.props.obj.groupInfo?.chat_groups_id!==parForAPI.groupId)) {
        return false;
      }
      //загружаются сообщения другого чата - переход к сообщению из поиска ждёт afterLoadRows
      refLoadedGroupId.current=undefined;
      return true;
    },       
    keyField:'id',
    //режим выделения: галочки рисует CSS (td::before), класс строки меняется без перерисовки содержимого
    //(TableAPI берёт rowClasses из актуальных props, formatter колонок - из первого рендера)
    rowClasses:(row)=>{
      if ((!selState.on) || (!isSelectableMsg(row))) {
        return undefined;
      }
      return (selState.ids.includes(row.id))?'msg-selectable msg-selected':'msg-selectable';
    },
    columns:[
      {dataField:'txt',text:tx('chat.content'),headerAttrs: (column, colIndex) => ({ display: `none` }),
        /*filter: textFilter({
          delay: 1000,
          placeholder: '...',
        }),*/
        formatter:(cell, row, rowIndex)=> {
          var date=new Date(row.insdate);
          //формат даты - по языку интерфейса
          var formattedDateTime = date.toLocaleString(getLangTag(), {
            dateStyle: "short",  // формат даты
            timeStyle: "medium"   // формат времени
          });
          var autorChange=(rowIndex===0) || (refTabMsgs.current.state.rows[rowIndex-1].autor_id!==row.autor_id);
          var thisUser=cacheUsers[row.autor_id];
          const memberName=(id)=>cacheUsers[id]?.fio || tx('sm.unknown');
          var Msg=()=>{
            //console.log('cacheUsers',cacheUsers);
            if (row.stage===1) {
              //ссылки на файлы - без ключа сессии: он уходит в cookie fkey (system.js setFilesKeyCookie),
              //иначе пересланная ссылка давала получателю доступ ко всем вложениям отправителя
              var msgType=mediaTypeMapReverse[row.type];
              if (msgType==='v') {
                return <video 
                          src={`/files/get?id=${row.id}`} 
                          controls 
                          style={{width:'100%',height:'100%'}} 
                          preload="none"
                          onLoadedMetadata={()=>{
                            //setEndChat();  
                          }}
                      />;
              }
              else if (msgType==='a') {
                return <audio
                          src={`/files/get?id=${row.id}`} 
                          controls
                          preload="none"
                          onLoadedMetadata={()=>{
                            setEndChat();  
                          }}
                      />;
              }
              else if (msgType==='o') {
                var getFullScreen=(e)=>{
                  var aFS=e.target.closest('a'),
                        parDiv=aFS.closest('div.imgBlock');
                  row.imgBlockOldStyle=parDiv.style;
                  Object.assign(parDiv.style, {
                    position: 'fixed',
                    top: '0',
                    left: '0',
                    width: '100vw',
                    height: '100vh',
                    zIndex: 1010,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    overflow: 'hidden',
                    background: 'rgba(0, 0, 0, 0.8)' /* Фон для лучшего отображения */
                  });
                  aFS.style.display='none';
                  var fsExit=parDiv.querySelector('#fullScreenExit');
                  fsExit.style.display='inline-block';
                }
                var getFullScreenExit=(e)=>{
                  var aFS=e.target.closest('a'),
                        parDiv=aFS.closest('div.imgBlock');
                  parDiv.style=row.imgBlockOldStyle;
                  delete row.imgBlockOldStyle;
                  aFS.style.display='none';
                  const fsRun=parDiv.querySelector('#fullScreenRun');
                  fsRun.style.display='inline-block';
                }
                var msgObj=safeJsonObj(cell) || {};
                const msgFiles=(Array.isArray(msgObj.files))?msgObj.files:[];
                var Files=()=>{
                  var result=[];
                  for (var oneFile of msgFiles) {
                    if ((!oneFile) || (typeof oneFile!=='object')) {
                      continue;
                    }
                    if ((typeof oneFile.m==='string') && (oneFile.m.startsWith('image/'))) {                      
                      result.push(
                        <div className='imgBlock'>
                          <div className='img'>
                            <div className='actions'>
                              <a className='imgBlockAction' id="fullScreenRun" title={tx('photo.enlarge')} onClick={(e)=>getFullScreen(e)}>
                                <AiOutlineFullscreen size={26}/>
                              </a>
                              <a className='imgBlockAction' id="fullScreenExit" title={tx('photo.reduce')} onClick={(e)=>getFullScreenExit(e)} style={{display:'none'}}>
                                <AiOutlineFullscreenExit size={26}/>
                              </a>
                              <a href={`/files/get?id=${row.id}&kfile=${oneFile.k}`} download={oneFile.n} className='imgBlockAction' title={tx('chat.downloadImage')} style={{marginLeft:'0.3rem'}}>
                                <FaCloudDownloadAlt size={26}/>
                              </a>
                            </div>                              
                            <img
                              src={`/files/get?id=${row.id}&kfile=${oneFile.k}`}
                              loading="lazy"
                              alert={oneFile.n}
                              onError={(e)=>{
                                //alert('error')
                                e.target.closest('div.img').querySelector('div.actions').style.display='none';
                                //имя файла задаёт отправитель: только как текст (через innerHTML "<img onerror=...>" в имени
                                //выполнился бы у всех получателей - кража ключа сессии)
                                const pName=e.target.nextElementSibling;
                                if ((pName) && (!pName.querySelector('span.fileDeleted'))) {
                                  const spanDel=document.createElement('span');
                                  spanDel.className='fileDeleted';
                                  spanDel.style.fontStyle='italic';
                                  spanDel.textContent=tx('chat.deletedSuffix');
                                  pName.appendChild(spanDel);
                                }
                              }}
                            />
                            <p>{oneFile.n}</p>                            
                          </div>
                        </div>  
                      )  
                    }
                    else {
                      result.push(
                        <a href={`/files/get?id=${row.id}&kfile=${oneFile.k}`} download={oneFile.n} className='downFileO imgBlockAction' title={tx('chat.downloadFile')}>
                          <FaCloudDownloadAlt size={26}/>
                          <p>{oneFile.n}</p>
                        </a>
                      );  
                    }  
                  }
                  return result;
                }
                return <div className='msgGroupOthers'>
                          <Files/>
                          {(typeof msgObj.txt==='string')?<p>{msgObj.txt}</p>:null}
                      </div> ;
              }
              else if (msgType==='m') {
                var msgObj=safeJsonObj(cell) || {};
                const coords=(Array.isArray(msgObj.p))?msgObj.p:[],
                      lat=+coords[0],
                      lon=+coords[1];
                return <div className='msgGroupOthers'>
                          {((Number.isFinite(lat)) && (Number.isFinite(lon)))?<YandexMapEmbed obj={{lat,lon}}/>:null}
                          {(typeof msgObj.t==='string')?<p>{msgObj.t}</p>:null}
                      </div>                
              }
              else if (msgType==='s') {
                return <p style={{fontStyle: 'italic'}}>{tx('chat.sysNewUser',{fio:memberName(row.txt)})}</p>
              }
              else if (msgType==='sa') {
                return <p style={{fontStyle: 'italic'}}>{tx('chat.sysNewAdmin',{fio:memberName(row.txt)})}</p>
              }
              else if ((msgType==='sd') || (msgType==='sda')) {
                var usersDel=String(row.txt || '').split(',').filter(Boolean);
                const fios=usersDel.map(memberName).join(', ');
                if (msgType==='sd') {
                  return <p style={{fontStyle: 'italic'}}>{
                    (+usersDel[0]===row.autor_id)?
                    tx('chat.sysUserLeft',{fio:memberName(row.autor_id),kind:(groupInfo.chat_groups_type===2)?'group':'channel'})
                    :tx('chat.sysUsersRemoved',{n:usersDel.length,kind:(groupInfo.chat_groups_type===2)?'group':'channel',fios})
                  }</p>
                }
                else {
                  return <p style={{fontStyle: 'italic'}}>{
                    (+usersDel[0]===row.autor_id)?
                    tx('chat.sysAdminLeft',{fio:memberName(row.autor_id),kind:(groupInfo.chat_groups_type===2)?'group':'channel'})
                    :tx('chat.sysAdminsRemoved',{n:usersDel.length,fios})
                  }</p>  
                }  
              }
              else if (msgType==='s3') {
                var setAdminAgrCallback=(itemIn,agree)=>{
                  const msgId=row.id,table=refTabMsgs.current,gid=groupInfo.chat_groups_id;
                  refLoading.current?.handleShow();
                  api.webRtc({
                    type: 'chatGroupMemberAdminAgreement',
                    params:{
                      msgId,
                      chatGroupsId:gid,
                      agree
                    } 
                  }).then((res)=>{
                    if ((res?.ok===true) && (isActiveChatTable(table,gid))) {
                      res.msgId=msgId;
                      setСhatBroadcastGroupMemberAdminAgreement(res,table);
                    }
                  }).finally(()=>{
                    refLoading.current?.handleHide();
                  });    
                }
                return <>
                  <div>{tx('chat.joinRequestFrom')}</div>
                  <ContactsView
                    obj={{
                      currUser,
                      items:[cacheUsers[row.txt] || {id:+row.txt,fio:memberName(row.txt)}],
                      actions:[
                        {
                          label:tx('common.add'),
                          style:{marginLeft:'0.3rem'},
                          func:(item)=>{
                            setAdminAgrCallback(item,3);
                          }
                        },
                        {
                          label:tx('chat.refuse'),
                          func:(item)=>{
                            setAdminAgrCallback(item,4);
                          }
                        },
                        {
                          label:tx('chat.block'),
                          func:(item)=>{
                            setAdminAgrCallback(item,5);
                          }
                        }
                      ]
                    }}
                  />
                </>  
              }    
              else {
                return <p>{cell}</p>
              }
            }
            else if (row.stage===2) {
              return <p style={{fontStyle: 'italic'}}>{tx('push.msgDeleted')}</p>  
            }
            else if (row.stage===3) {
              //console.log('row',row);              
              return <p style={{fontStyle: 'italic'}}>{tx('chat.sysJoinApproved',{fio:memberName(row.txt)})}</p>
            }
            else if (row.stage===4) {
              return <p style={{fontStyle: 'italic'}}>{tx('chat.sysJoinRejected',{fio:memberName(row.txt)})}</p>
            }
            else if (row.stage===5) {
              return <p style={{fontStyle: 'italic'}}>{tx('chat.sysJoinRejectedBlocked',{fio:memberName(row.txt)})}</p>
            }
            return null;
          }
          var ReactsE=()=>{
            var res=[];
            if (row.autor_id!==user.id) {
              res.push(<HiOutlineEmojiHappy
                size={26} 
                className='msgAddReact'
                title={tx('chat.addEmoji')}
                onClick={(e)=>{
                  e.preventDefault();
                  if (checkEmojiAdd(rowIndex)) {                    
                    refEmojiPicker.current.handleShow(async (params,thisV)=>{
                      //alert(params.val);
                      handleEmojiAdd(
                        {
                          react:params.val,
                          groupId:refTabMsgs.current.props.obj.paramGroup.groupId,                               
                          edit:row.id
                        },
                        rowIndex
                      );  
                    });
                  }
                }}
              />);
            }
            if (row.reacts!==null) {                    
              for (var key in row.reacts) {
                if ((Array.isArray(row.reacts[key])) && (row.reacts[key].length>0)) {
                  res.push(<div className='oneEmojiBlock'>
                    {(row.autor_id===user.id)?                    
                      <a 
                        className='maEmojiVal'
                        style={{cursor:'default'}}
                      >
                        {key}
                      </a>
                      :<a 
                        className='maEmojiVal'
                        onClick={()=>{                          
                          handleEmojiAdd(
                            {
                              react:key,
                              groupId:refTabMsgs.current.props.obj.paramGroup.groupId,                               
                              edit:row.id
                            },
                            rowIndex
                          );
                        }}
                      >
                        {key}
                      </a>
                    }
                    <a 
                      className='maEmojiLength'
                      onClick={async ()=>{
                        const getUserInfo=async ()=>{
                          var allUsers=[];
                          for (var key in row.reacts) {
                            if ((Array.isArray(row.reacts[key])) && (row.reacts[key].length>0)) {
                              allUsers.push(...row.reacts[key]);
                            }
                          }
                          if (allUsers.length>0) {
                            const ids=[...new Set(allUsers)],
                                  groupId=refTabMsgs.current.props.obj.paramGroup.groupId,
                                  result={};
                            for (let i=0;i<ids.length;i+=200) {
                              Object.assign(result,await api.chat.getUsersInfo({groupId,allUsers:ids.slice(i,i+200)}));
                            }
                            return result;
                          }
                          return false;
                        }
                        const allUserInfo=await getUserInfo();
                        if ((typeof allUserInfo==='object') && (Object.keys(allUserInfo).length>0)) {
                          const StateRender=()=>{
                            var rows=[];                            
                            for (var key in row.reacts) {
                              if ((Array.isArray(row.reacts[key])) && (row.reacts[key].length>0)) {
                                rows.push(<Row>
                                  <Col 
                                    style={{ 
                                      flex: `0 0 3ch`,
                                    }}
                                  >{key}</Col>
                                  <Col>
                                    {row.reacts[key].map(el=>{
                                      return <div>{(el!==user.id)?(allUserInfo[el]?.fio || tx('sm.unknown')):tx('sm.you')}</div>
                                    })}
                                  </Col>    
                                </Row>)
                              }
                            }    
                            return <Container fluid>
                              {rows}
                            </Container>;
                          }
                          //отображаем модальное окно с пользователями которые отреагировали
                          refAlertPlus.current.handleShow(
                            <StateRender/>,
                            undefined,
                            'lg',
                            tx('chat.stats')
                          );
                        }
                      }}
                    >
                      {row.reacts[key].length}
                    </a>
                  </div>)
                }  
              }
            }
            if (res.length>0) {
              return res;
            }
            else {
              return null;
            }
          }
          var ParentBlock=()=>{
            if (typeof row['parent_id']==='number') {
              if (row.parent_type===1) {              
                return <div 
                  title={tx('chat.goToMsg')}
                  className='chat-send-group-parent'
                  onClick={async (e)=>{
                    if ((row.parent_type===1) && (row.stage_p===1)) {
                      var table=e.target.closest('table'),
                          container=table.closest('div.react-bootstrap-table'),
                          rowSelector=`div.chat-message[data-msgid="${row['parent_id']}"]`;
                      if (!container || !table) return;
                      var rowS = table.querySelector(rowSelector);
                      //если не находим, то надо искать в БД и вставлять строки найденные 
                      //от текущей верхней, до той которую ищем
                      if (rowS===null) {
                        var resPM=await getPrevMsgs(row['parent_id']);
                        if (resPM) {
                          rowS = table.querySelector(rowSelector);  
                        }
                      }
                      if (rowS===null) return;                    
                      // Получаем позиции элементов
                      var rowRect = rowS.getBoundingClientRect();
                      var containerRect = container.getBoundingClientRect();                    
                      // Вычисляем необходимую прокрутку
                      var scrollDelta = rowRect.bottom - containerRect.bottom;
                      container.scrollTop += scrollDelta+7;//plus border (top/bottom)
                      setMsgCurrent(rowS);                    
                      // Для плавной прокрутки используйте:
                      // container.scrollBy({ top: scrollDelta, behavior: 'smooth' });
                    }
                    else {
                      return false;
                    }
                  }}
                >
                  <div className='csgp-header'>
                    <span className='autor'>{(row.autor_id_p!==user.id)?row.fio_p:tx('sm.you')}</span>
                  </div>
                  <div className='csgp-txt'>
                    {getTxtParent({
                      stage:row.stage_p,
                      type:row.type_p,
                      txt:row.txt_p
                    })}
                  </div>
                </div>
              }
              else if (row.parent_type===2) {
                return <div 
                  className='chat-send-group-parent'                  
                >
                  <div className='csgp-header2'>
                    <span className='autor'>{tx('chat.forwardedFrom',{fio:row.fio_p})}</span>
                  </div>
                </div>  
              }
              else {
                return null;
              }
            }
            else {
              return null;
            }
          }
          
          var blockGen=()=>{                        
            return (row.id!==-1)?<>
              {(row.gapBefore)?<div className="prevMsg">
                <Button onClick={()=>{
                  const rows=refTabMsgs.current.state.rows,
                        idx=rows.findIndex(r=>r.id===row.id);
                  if (rows[idx-1]?.id>0) {
                    getPrevMsgs(rows[idx-1].id+1,true);
                  }
                }}>{tx('olap.loadMore')}</Button>
              </div>:null}
              <div className={`chat-msg-group${(row.autor_id===user.id)?' chat-msg-group-user':''}`}>
              {(autorChange)?
                <>
                  <div className={`autor-${(row.autor_id===user.id)?'user':'other'}`}>
                    {(row.autor_id!==user.id)?
                      //(row.type!==8)?thisUser.fio:row.txt
                      thisUser?.fio || tx('sm.unknown')
                      :tx('sm.you')
                    }
                  </div>
                  {(thisUser)?blockPhotoUser(currUser,thisUser,`chatPhoto${(row.autor_id===user.id)?'User':'Other'}`,true,refWinModal,true):null}
                </>  
                :null
              }                                                      
              <div 
                className={`chat-message ${(row.autor_id===user.id)?'user-message':'other-message'}${(autorChange)?' isAutorChange':''}`}
                data-msgid={row.id}
                data-msgstate={row.state}
              >
                <ParentBlock/>
                <Msg/>
                <div className='footerMsg'>
                  {((row.type<8) && (row.stage!==2))?
                  <>                
                    <VscGithubAction
                      size={24}
                      title={tx('chat.actions')}
                    />
                    <ReactsE/>
                  </>
                  :null
                  }
                  <span class="time">{formattedDateTime}</span>                  
                </div>
                
              </div>
            </div></>
            :<div className='prevMsg'>
              <Button
                onClick={(e)=>{
                  getPrevMsgs();  
                }}
              >...</Button>
            </div>
          }
          
          return <MsgRowErrorBoundary msgKey={`${row.id}_${row.stage}_${row.insdate}`}>
            {blockGen()}
          </MsgRowErrorBoundary>;
        }
      }
    ],
    beforeSetRes:async (res,thisV,older)=>{
      if (Array.isArray(res?.rows)) {
        await loadMessageMembers(res.rows);
        if (res.prev===1) {
          res['rows'].unshift({
            id:-1,
            txt:'',
            type:-1
          })
        }
        // При первом открытии чата событие WebSocket может опередить ответ с историей.
        if ((!older) && (thisV.state.rows.length>0)) {
          return mergeChatRows(res.rows,thisV.state.rows);
        }
        return res.rows;
      }
      return thisV.state.rows;
    },
    componentDidMount:(thisT)=>{
      thisT.props.obj.setComponentThis(thisT);
    },
    //таблица размонтирована (уход из чата) - события чата в ws.js больше не должны в неё попадать
    componentWillUnmount:(thisT)=>{
      clearComponentThis(thisT);
    },
    /*componentDidUpdate:(thisV,prevProps, prevState)=>{      
    },*/
    afterLoadRows:(thisT,res,lastId,resolveIn)=>{
      //чат, сообщения которого загружены (запоминаем сразу: к концу ожидания картинок мог открыться другой)
      const loadedTable=thisT??refTabMsgs.current;
      const loadedGroupId=thisT?.props?.obj?.paramGroup?.groupId;
      //помечаем сообщения как полученные
      if (typeof thisT?.props?.obj?.paramGroup?.groupId==='number')
        api.chat.setMsgsStateUser(thisT.props.obj.paramGroup.groupId,[]);

      if (thisT!==undefined) {
        //загружены сообщения (другого) чата: поле ввода, ответ/переотправка и выделение сбрасываются;
        //новые входящие и подгрузка предыдущих набранный текст не трогают (после отправки сброс - в handleSendMsg)
        setChatMsgState({...defChatState});
        setSel(defSelState);
      }
      if (typeof refChatArea?.current?.style==='object')
        refChatArea.current.style.height = '0';
      let imgs=[],thisCountTO=0;
      const maxCountTO=210;
      const table = document.getElementById('chatMessages');      
      //может быть вызвано из 3 мест: 
      // 1) при первой загрузке сообщений
      // 2) при любом добавлении нового сообщения
      // 3) при подгрузке предыдущих сообщений
      //получаем все рисунки таблицы, ждем пока загрузятся
      if (thisT!==undefined) {
        imgs=Array.from(table.querySelectorAll(`tbody td div.imgBlock img,tbody td div.yandexMapRoot img`));
      }
      else if  (lastId!==undefined) {
        var msgAll=table.querySelectorAll(`tbody td .chat-message[data-msgid]`);
        msgAll=[...msgAll].filter(el => +el.dataset.msgid < lastId);
        for (const el of msgAll) {
          const oneEl=el.querySelector('div.imgBlock img, div.yandexMapRoot img');
          if ((oneEl) && (!oneEl.complete))
            imgs.push(oneEl);        
        }
      }  
      else if (thisT===undefined) {
        //берем только новые и не загруженные
        var imgsCheck=table.querySelectorAll(`tbody td .chat-message[data-msgid]:not([data-msgstate="-1"]) div.imgBlock img,tbody td .chat-message[data-msgid]:not([data-msgstate="-1"]) div.yandexMapRoot img`);
        for (const oneEl of imgsCheck) {
          if (!oneEl.complete)
            imgs.push(oneEl);
        }    
      }  
      var markVisibleMessagesTimeOut=()=>{
        setTimeout(() => {
            markVisibleMessages();
        }, 0);
      }
      
      var checkLastMsgBottom=()=>{
        if (!table) return false;
        var container = table.closest('div');
        if (!container) return false;
        var lastId;
        if ((Array.isArray(refTabMsgs.current?.state?.rows)) && (refTabMsgs.current.state.rows.length>2)) {
          //всегда рассчитано на одно пришедшее новое сообщение, 
          //если будет больше (но такого пока нет но под это код есть), то будет косяк а может фича))
          lastId=refTabMsgs.current.state.rows[refTabMsgs.current.state.rows.length-2].id;
        }
        else {
          return true;
        }
        var msgElement = table.querySelector(`.chat-message[data-msgid="${lastId}"]`);
        if (!msgElement) return false;
        const rect = msgElement.getBoundingClientRect();        
        // если контейнер со своим скроллом
        const containerRect = container.getBoundingClientRect();
        const visibleBottom = containerRect.top + container.clientHeight;
        const threshold = 10; // пикселя
        return Math.abs(rect.bottom - visibleBottom) <= threshold;
      }
      
      var runActions=()=>{
        if ((!refMounted.current) || (!loadedTable) || (loadedTable!==refTabMsgs.current)) {
          //ушли из чата, пока грузились картинки - прокручивать уже нечего
          if (resolveIn!==undefined) {
            resolveIn(false);
          }
          return;
        }
        if (refChatArea.current) {
          refChatArea.current.style.height=`${refChatArea.current.scrollHeight}px`;
        }
        if (lastId!==undefined) {
          scrollToMessage(lastId);
        }
        else if (thisT!==undefined) {
          setEndChat();
          refLoadedGroupId.current=loadedGroupId;
          markVisibleMessagesTimeOut();
          setTimeout(()=>refGoToTargetMsg.current?.(),0);
        }
        else if ((refPrevMsgsTable.current!==loadedTable) && (checkLastMsgBottom())) {
          setEndChat();
        }
        resolveIn?.(true);
      }

      // обновляем высоту
      var setEndChatTO=()=>{
        ++thisCountTO;
        setTimeout(() => {
          // Новые сообщения и подгрузка истории могут ждать одни и те же картинки.
          if ((!refMounted.current) || (loadedTable!==refTabMsgs.current) || (thisCountTO>maxCountTO) || (imgs.every(img=>img.complete))) {
            runActions();
          }
          else {
            setEndChatTO();
          }      
        }, 250);
      }                          
      
      if (imgs.length===0) {
        setTimeout(() => {
          runActions();       
        }, 0);
      }
      else {
        setEndChatTO();
      } 
    },    
    rowEvents:{
      onClick:(e, row, rowIndex,thisV)=>{
        //console.log(e.target);
        if (refSel.current.on) {
          //режим выделения: клики по сообщениям обрабатывает перехват на document
          return;
        }
        if ((row.type<8) && (row.stage!==2) && (e.target.closest('div.chat-send-group-parent')===null) && (e.target.closest('div.userIco')===null)) {
          setMsgCurrent(e.target);
          if (e.target.closest('a.imgBlockAction,div.yandexMapRoot,div.prevMsg,svg.msgAddReact,div.oneEmojiBlock')===null) {        
            getModalActionForMsg(row);  
          }
        }
      }
    }/*,
    filterFactory*/
  };

  const handleSendMsg=async (groupIdIn,valMsgIn,editIn,typeIn)=>{
    let result=false,editDate;
    const table=refTabMsgs.current,added=[];
    const isCurrent=()=>isActiveChatTable(table,groupIdIn);
    //переотправляемые сообщения (одно или несколько выделенных)
    const fwdRows=(Array.isArray(chatMsgState.fwdRows))?chatMsgState.fwdRows:[],
          hasTxt=((typeof valMsgIn==='string') && (valMsgIn.trim().length>0));
    let fwdFail=0;
    try {
      //переотправка одним запросом (l1 chatForwardMsgs): копии сервер берёт из БД (пересылаются и файлы/аудио/видео),
      //comment - текст перед ними; получателям - одно событие и один push на всё
      var forwardBatch=async (comment)=>{
        let res=null;
        try {
          res=await api.webRtc({
            type: 'chatForwardMsgs',
            params:{
              groupId:groupIdIn,
              msgIds:fwdRows.map((el)=>el.id),
              txt:comment
            }
          });
        } catch (err) {
          console.error('Ошибка переотправки сообщений:',err);
        }
        if ((!Array.isArray(res?.msgs)) || (res.msgs.length===0)) {
          console.log(res);
          fwdFail=fwdRows.length;
          return false;
        }
        let fwdCount=0;
        for (const el of res.msgs) {
          const isFwd=(el.parentId!==null);
          if (isFwd) {
            ++fwdCount;
          }
          added.push({
            id:el.id,
            autor_id:user.id,
            insdate:res.date,
            txt:el.txt,
            type:el.type,
            stage:1,
            parent_id:(isFwd)?el.parentId:null,
            parent_type:(isFwd)?2:null,
            stage_p:(isFwd)?el.parentStage:null,
            txt_p:null,
            type_p:(isFwd)?el.parentType:null,
            autor_id_p:(isFwd)?el.parentAutorId:null,
            fio_p:(isFwd)?el.parentFio:null
          });
        }
        //не пересланы - удалённые за это время
        fwdFail=fwdRows.length-fwdCount;
        return true;
      }

      if ((fwdRows.length>0) && (editIn===0) && (typeIn===1)) {
        //текст из поля ввода - комментарий к пересылке, в том же запросе
        result=await forwardBatch((hasTxt)?valMsgIn:null);
      }
      else if (hasTxt) {
        var objSend={
          groupId:groupIdIn, 
          txt:valMsgIn,
          edit:editIn,
          type:typeIn
        };
        if ((chatMsgState.hasOwnProperty('parentId')) && (chatMsgState.parentTypeSend===1)) {      
          objSend.parentId=chatMsgState.parentId;
          objSend.parentTypeSend=chatMsgState.parentTypeSend;
          objSend.parentTxt=chatMsgState['parentTxt'];
          objSend.parentType=chatMsgState['parentType'];
          objSend.parentAutorId=chatMsgState.parentAutorId;
          objSend.parentFio=chatMsgState['parentFio'];  
          objSend.parentStage=chatMsgState['parentStage'];
        }
        const res=await api.webRtc({
          type: 'chatSendMsgTxt',
          params:objSend 
        });
        if (typeof res?.id==='number') {
          if (editIn===0) {
            var msgObjP={
              id:res.id,
              autor_id:user.id,
              insdate:res.date,
              txt:((typeIn===1) || (typeIn===7))?valMsgIn:res.txt,
              type:typeIn,
              stage:1,
              parent_id:null,
              parent_type:null,
              stage_p:null,
              txt_p:null,
              type_p:null,
              autor_id_p:null,
              fio_p:null
            }
            if ((chatMsgState.hasOwnProperty('parentId')) && (chatMsgState.parentTypeSend===1)) {            
              msgObjP.parent_id=chatMsgState['parentId'];
              msgObjP.parent_type=chatMsgState.parentTypeSend;
              msgObjP.txt_p=chatMsgState['parentTxt'];
              msgObjP.type_p=chatMsgState['parentType'];
              msgObjP.autor_id_p=chatMsgState.parentAutorId;
              msgObjP.fio_p=chatMsgState['parentFio'];
              msgObjP.stage_p=chatMsgState['parentStage'];
            }  
            added.push(msgObjP);
            if (fwdRows.length>0) {
              //медиа/файлы при ожидающей переотправке: переотправка - следом
              await forwardBatch(null);
            }
          }
          else {
            editDate=res.date;
          }
          result=true;
        }
      }
    } catch (err) {
      console.error(err);
    }
    //не ушло ничего - текст и переотправка остаются в поле ввода (можно повторить или отменить)
    if ((result) && (refMounted.current) && (isCurrent())) {
      table.setState(prev=>({
        rows:(editIn===0)?mergeChatRows(prev.rows,added):
          prev.rows.map(row=>(row.id===editIn)?{...row,txt:valMsgIn,insdate:editDate}:row)
      }),()=>{
        if (isCurrent()) {
          table.props.obj.afterLoadRows();
        }
      });
      //отправлено: поле ввода, ответ и переотправка сбрасываются
      setChatMsgState({...defChatState});
      if (fwdFail>0) {
        refAlertPlus.current?.handleShow?.(tx('chat.fwdPartFailed',{n:fwdFail,total:fwdRows.length}));
      }
    }
    return result;
  }

  const sendMsg=async ()=>{
    let valMsg=chatMsgState.val.trim();
    const hasFwd=((Array.isArray(chatMsgState.fwdRows)) && (chatMsgState.fwdRows.length>0)),
          isFileEdit=((chatMsgState.edit>0) && (typeof chatMsgState['files']==='object') && (chatMsgState['files']!==null));
    if (((valMsg.length>0) || (hasFwd) || (isFileEdit)) && (!refSending.current)) {
      if (isFileEdit) {
        valMsg=JSON.stringify({files:chatMsgState['files'],txt:valMsg});
      }
      refSending.current=true;
      let resSend=false;
      try {
        resSend=await handleSendMsg(groupId,valMsg,chatMsgState.edit,1);
      } finally {
        refSending.current=false;
      }
      if ((!resSend) && (refMounted.current)) {
        refAlertPlus.current.handleShow(tx('chat.sendError'));
      }
    }
  }

  const sendMedia = async (typeIn) => {
    let isOk=false,
        msgErr=tx('chat.fileSendError');
    const stopType=typeof mediaRecorder.current['stop'];
    try {
      if ((mediaRecorder.current.chunk.length>0) && (stopType==='undefined')) {
        const {chunk,mimeType}=mediaRecorder.current,
              type=(chunk[0].type || mimeType).split(';')[0].trim().toLowerCase(),
              ext=({'video/mp4':'mp4','audio/mp4':'m4a','audio/ogg':'ogg'})[type] || 'webm',
              formData=new FormData();
        formData.append('file',new Blob(chunk,{type}),'f.'+ext);
        const token=localStorage.getItem('keyAuth');
        if (!token) {
          throw new Error('Нет сессии');
        }
        const resSM = await fetch(
          `/files/set`, 
          {
            method: 'POST',
            body: formData,
            headers: {
              token,
              groupId,
              type: typeIn
            }
          }
        );
        if (resSM.ok) { // если HTTP-статус в диапазоне 200-299
          // получаем тело ответа (см. про этот метод ниже)
          const resp = await resSM.json();
          console.log(resp);
          if ((resp.hasOwnProperty('res')) && (resp.res==='ok') && (resp.hasOwnProperty('redisKey'))) {
            isOk=true;
            //отправляем сообщение для трансляции всем остальным
            const resSend=await handleSendMsg(groupId,resp.redisKey,0,mediaTypeMap[typeIn]);
            if (!resSend) {
              refAlertPlus.current.handleShow(tx('chat.broadcastFailed'));  
            }
          }       
        } else {
          console.error(msgErr, resSM);
        }
      }
      else if (stopType==='undefined') {
        msgErr=tx('chat.mediaSaveFailed');
      }
    } catch (err) {
      console.error(msgErr, err);  
    }
    if ((!isOk) && (stopType==='undefined')) {
      refAlertPlus.current.handleShow(msgErr);
    }      
  };

  const runRecord=async (typeIn,e)=>{
    if (typeof mediaRecorder.current.time!=='undefined') {
      return refAlertPlus.current.handleShow(tx('chat.recordBusy'));
    }
    const mediaSendGroup=e.target.closest('.mediaSendGroup');
    mediaSendGroup.setAttribute('data-display', mediaSendGroup.style.display);
    mediaSendGroup.style.display='none';
    mediaRecorder.current={
      time:performance.now(),
      val:undefined,
      chunk:[]
    };
    //устройства (камера/микрофон) и вспышка подставляются из настроек (store/mediaSettings)
    const constraints = {
      audio: {
        sampleRate: 24000, // частота дискретизации
        channelCount: 1,    // Моно для голосовых сообщений
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: false
      },
      video: false
    };
    const constraintsV=constraintsAll['720p'][useStoreMediaSettings.getState().orientation];
    if (typeIn==='v') {
      constraints.video= {
        width: { ideal: constraintsV.width },
        height: { ideal: constraintsV.height },
        frameRate: { ideal: constraintsV.frameRate }
      };
    }
    let stream=null;
    //запись не началась (ошибка доступа/кодека): освобождаем устройство и возвращаем кнопки записи,
    //иначе запись блокировалась бы ("предыдущий процесс не завершен") до перезагрузки страницы
    const resetRecord=()=>{
      if (stream) {
        stream.getTracks().forEach(track => track.stop());
      }
      mediaRecorder.current={...mediaRecorderDefState};
      if (refRecBlock.current) {
        refRecBlock.current.style.display='none';
        const rbVideo=refRecBlock.current.querySelector('video');
        if (rbVideo) {
          rbVideo.srcObject=null;
          rbVideo.style.display='none';
        }
      }
      if (mediaSendGroup.hasAttribute('data-display')) {
        mediaSendGroup.style.display=mediaSendGroup.getAttribute('data-display');
        mediaSendGroup.removeAttribute('data-display');
      }
    }
    try {
      stream = await getUserMediaSettings(constraints);
      if (!refMounted.current) {
        //ушли из чата, пока запрашивался доступ к устройству
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      //поток - для остановки при размонтировании чата во время записи
      mediaRecorder.current.stream=stream;
      refRecBlock.current.style.display='block';
      if (typeIn === 'v') {
        const rbVideo=refRecBlock.current.querySelector('video');
        rbVideo.style.display='block';
        rbVideo.srcObject = stream;
      }
      const recorder=startMessageRecorder(stream,typeIn==='v');
      if (!recorder) {
        resetRecord();
        refAlertPlus.current.handleShow(tx((typeIn==='v')?'chat.noVideoRecorder':'chat.mediaSaveFailed'));
        return;
      }
      mediaRecorder.current.val=recorder;
      mediaRecorder.current.mimeType=recorder.mimeType;
      recorder.onerror=()=>{
        //После ошибки браузер ещё может прислать dataavailable и stop с неполной записью.
        recorder.ondataavailable=null;
        recorder.onstop=null;
        resetRecord();
        if (refMounted.current) {
          refAlertPlus.current.handleShow(tx('chat.mediaSaveFailed'));
        }
      };
      recorder.ondataavailable = event => {
        if ((!refMounted.current) || (!refRecBlock.current)) {
          //чат закрыт - запись отменена при размонтировании
          return;
        }
        if (!mediaRecorder.current.hasOwnProperty('stopBefore')) {
          if (event.data.size > 0) {
            mediaRecorder.current.chunk.push(event.data);
          }
          const timeNew=performance.now(),
                maxTimeT=(typeIn==='a')?maxTime.audio:maxTime.video,
                deltaTime=secondstotime(timeNew,mediaRecorder.current.time,true,true),
                deltaTime2=secondstotime(maxTimeT,(timeNew-mediaRecorder.current.time),true,true),
                rbTime=refRecBlock.current.querySelector('.rec-time');
          rbTime.innerHTML = `${deltaTime} - ${deltaTime2}`;
          if ((timeNew-mediaRecorder.current.time)>maxTimeT) {
            mediaRecorder.current.stopBefore=true;
            refConfirmPlus.current.handleShow(
              tx('chat.recordTooLong',{n:(maxTimeT/1000)}),
              (res)=>{
                if (!res) {
                  mediaRecorder.current.stop=true;
                }
                //if ((mediaRecorder.current.hasOwnProperty('val')) && (mediaRecorder.current.val.hasOwnProperty('stop')))
                mediaRecorder.current.val.stop();
              }
            );
          }
        }
      };        
      recorder.onstop =async () => {
        await sendMedia(typeIn);
        // Останавливаем все дорожки потока
        stream.getTracks().forEach(track => track.stop());
        if (!refRecBlock.current) {
          //чат уже закрыт
          return;
        }
        refRecBlock.current.style.display='none';
        const deltaTime=secondstotime(0,0,true,true),
              rbTime=refRecBlock.current.querySelector('.rec-time');
        rbTime.innerHTML = deltaTime        
        if (typeIn === 'v') {
          const rbVideo=refRecBlock.current.querySelector('video');          
          rbVideo.srcObject = null;
          rbVideo.style.display='none';
        }
        mediaRecorder.current={...mediaRecorderDefState};
      };        
    } catch (error) {
      console.error('Ошибка доступа к медиапотоку:', error);
      resetRecord();
      if (refMounted.current) {
        refAlertPlus.current.handleShow(tx('chat.noCamMic'));
      }
    }
  }

  const stopRecord=(e)=>{
    const mediaSendGroup=e.target.closest('.chat-send-group').querySelector('.mediaSendGroup');
    mediaSendGroup.style.display=mediaSendGroup.getAttribute('data-display');
    mediaSendGroup.removeAttribute('data-display');
    //console.log(mediaRecorder.current);    
    if (typeof mediaRecorder.current.val==='object') {
      const timeNew=performance.now();
      if ((timeNew-mediaRecorder.current.time)<1000) {
        //если очень быстро отпустили, то распознаем как отмену
        mediaRecorder.current.stop=true;  
      }
      mediaRecorder.current.val.stop();
    }
    else if ((typeof mediaRecorder.current.time==='number') && (!mediaRecorder.current.hasOwnProperty('stop'))) {
      //быстрое нажатие кнопки записи (клик)
      //const timeNew=performance.now();
      //ждем когда появится что-то в mediaRecorder.current.val чтобы остановить
      const awaitMR=()=>{
        setTimeout(()=>{
          if (typeof mediaRecorder.current.val==='object') {
            mediaRecorder.current.stop=true;
            mediaRecorder.current.val.stop();
          }
          else if ((typeof mediaRecorder.current.time==='number') && (refMounted.current)) {
            //запись ещё запускается - ждём; если она сброшена или чат закрыт - ждать нечего
            awaitMR();
          }
        },1000)
      }      
      awaitMR();        
    }
  }

  const dopStyleTA={display:'inline-block'};
  if (chatMsgState.visSend) {
    dopStyleTA.width='calc(100% - 33px)';  
  }
  else if (typeof mediaRecorder.current.time==='number') {
    dopStyleTA.display='none';  
  }

  const getModalAddDocs=(clipboardFiles)=>{
    const rowsForTab=[],
          blobsForImgs=[];
    const clbFlToTab=(typeAddIn)=>{
      if ((Array.isArray(clipboardFiles)) && (clipboardFiles.length>0)) {
        if (typeAddIn!==true) {
          let i=0;
          for (const file of clipboardFiles) {
            rowsForTab.push({
              num:++i,
              file,
              name:file.name,
              originName:file.name
            });
            if (file.type.startsWith('image/')) {
              blobsForImgs.push(file);
            } 
          }
        }
        else {
          const newRows=refTabFiles.current.state.rows;
          for (const file of clipboardFiles) {
            newRows.push({
              num:newRows.length+1,
              file,
              name:file.name,
              originName:file.name
            }); 
          }
          refTabFiles.current.setState(
            {rows:newRows},
            ()=>{
              refTabFiles.current.props.obj.filterBlobsImgs();
            } 
          );   
        }
      }
    }
    if ((typeof refTabFiles['current']==='object') && (refTabFiles.current!==null)) {
      clbFlToTab(true);  
    }
    else {  
      const refGenBlock=createRef(),
            refSelType=createRef(),
            refInputFiles=createRef(),
            refImgs=createRef(),
            refInPS=createRef(),
            refCameraVideo=createRef(),
            refYandexMap=createRef(),
            optionsTypes=[
              {label:tx('export.msgType.6'),value:'files',selected:true},
              {label:tx('chat.location'),value:'place'}
            ],
            classRoot='modalFilesAddGroup';
      const selectTypes={
        //divID:'divTypeGrafVis',
        label:tx('chat.contentType'),
        id:"type",
        //options:refVideoSettings.current.devices.filter(device => device.kind === 'videoinput')
        options:optionsTypes,
        handleChange:(option, checked, thisV)=>{
          const divGA=refGenBlock.current.querySelectorAll(`[class^="${classRoot}_"]`);
          for (const el of divGA) {
            if (el.classList.contains(`${classRoot}_${option[0].value}`)) {
              el.style.display='block';
            }
            else {
              el.style.display='none';
            }  
          }
          if (option[0].value==='place') {
            refYandexMap.current.setCurrentPosition();
          }              
        }   
      };
      const isContacts=('contacts' in navigator && 'select' in navigator.contacts);
      if (isContacts) {
        selectTypes.options.push({
          label:tx('contacts'),value:'contacts'
        });  
      }    
      
      clbFlToTab();
      const filterBlobsImgs=()=>{
        const newBlobsImgs=[];
        for (const row of refTabFiles.current.state.rows) {
          if (row.file.type.startsWith('image/')) {
            newBlobsImgs.push(row.file);
          }   
        }
        refImgs.current.setState({blobs:newBlobsImgs});
      }
      const handleFileChange = (event) => {
        const filesCheck=checkFiles([...event.target.files]);
        if (filesCheck.length>0) {
          const newRows=refTabFiles.current.state.rows;
          for (const file of filesCheck) {
            newRows.push({
              num:newRows.length+1,
              file,
              name:file.name,
              originName:file.name
            })
          }                     
          refTabFiles.current.setState(
            {rows:newRows},
            ()=>{
              filterBlobsImgs();  
            }
          );
        }
        event.target.value='';      
      };
      const tabFilesObj={
        tab_id:"tabFiles",
        bodyClasses:'body_row_dblclick',
        keyField:'num',
        filterBlobsImgs,
        rows:rowsForTab,
        columns:[
          {dataField:'num',text:'№',headerAttrs: (column, colIndex) => ({ 'width': `10px` })},
          {dataField:'name',text:tx('chat.fileName'),headerAttrs: (column, colIndex) => ({ 'width': `300px` })}
        ],
        addRow:(thisV) => {
          refInputFiles.current.click();
        },
        deleteRow:(thisV) => {
          if (typeof thisV.state.selectRow!=='number') {
            refAlertPlus.current.setState({show:true,text:tx('chat.selectFileRow')});
          }
          else {
            thisV.state.rows.splice(thisV.state.selectRow,1);
            //делаем перенумерацию
            for (let index = thisV.state.selectRow; index < thisV.state.rows.length; index++) {
              const element=thisV.state.rows[index];
              element.num=(index+1);
            }
            thisV.setState(
              {rows:thisV.state.rows,selectRow:undefined},
              ()=>{
                filterBlobsImgs();  
              }
            );          
          }
        },
        editRow:(thisV)=>{
          if (typeof thisV.state.selectRow!=='number') {
            refAlertPlus.current.setState({show:true,text:tx('chat.selectFileRow')});
          }
          else {
            const td=document.querySelector("#tabFiles tr.checked td:nth-child(2)");
            // Создаём элемент инпута
            const input = document.createElement('input');
            // Настраиваем атрибуты
            input.type = 'text';
            input.name = 'myInput';
            input.placeholder = tx('chat.enterFileName');
            const point=td.textContent.lastIndexOf('.');
            let ext='';
            if (point>-1) {
              input.value=td.textContent.substring(0,point);
              ext=td.textContent.substring(point);
            }
            else {
              input.value=td.textContent;  
            }  
            input.style.height=`${td.clientHeight}px`;
            input.style.width='100%';
            const paddingBefore=td.style.padding;
            let isSetEnter=false,
                msg='';
            const setVal=(event)=>{
              if (!isSetEnter) {
                //при обработке нажатия энтера срабатывает блюр, поэтому доп. проверка 
                const sFileN=getSubstFileName(event.target.value);
                if (sFileN!==false) {
                  event.target.value=sFileN[0];
                  msg+=sFileN[1];
                }
                let i=0;
                const nameLC=event.target.value.toLowerCase();
                for (const row of thisV.state.rows) {
                  if ((i!==thisV.state.selectRow) && (nameLC===row.name.toLowerCase())) {
                    msg+=tx('chat.fileNameExists',{n:i+1})
                    break;
                  }
                  ++i;  
                }
                const newVal=event.target.value+ext;
                thisV.state.rows[thisV.state.selectRow].name=newVal;
                //filterBlobsImgs();не имеет смысла, т.к. смотрим на имя в самом блобе
                td.style.padding=paddingBefore;
                td.textContent=newVal;
                if (msg!=='') {
                  refAlertPlus.current.handleShow(msg);
                }
              }
              else {
                isSetEnter=false;                            
              }
            }
            input.onblur = function(event) {
              setVal(event);   
            };
            input.addEventListener('keydown', function(event) {
              if (event.key === 'Enter') {              
                setVal(event);
                isSetEnter=true;
              }
            });
            td.style.padding='0';
            td.replaceChildren(input);
            //console.log(td);          
          }    
        },
        dopActionLine:[
          {
            id:'photo',
            title:tx('photo.take'),
            img:{src:imgPhoto,style:'height:2em;width:auto;margin-left:0.1rem;'},
            click:async (thisV)=>{
              refPhoto.current.state.promiseSave=async (blob)=>{
                if (blob) {
                  //alert('good!')
                  blob=await refPhoto.current.сonverter(blob);
                  const newRows=refTabFiles.current.state.rows;
                  const timestamp = new Date().getTime();
                  const fileName = `img_${timestamp}.webp`;
                  // Создаём новый файл с корректным именем
                  const renamedFile = new File([blob], fileName, { type: blob.type });
                  newRows.push({
                    num:newRows.length+1,
                    file:renamedFile,
                    name:renamedFile.name,
                    originName:renamedFile.name
                  }) 
                  refTabFiles.current.setState(
                    {rows:newRows},
                    ()=>{
                      filterBlobsImgs();                                    
                    }
                  );
                }                
                return true;
              }
              refPhoto.current.runCameraStream();              
            }
          }  
        ],
        selectRowProp:{
          mode: 'radio',
          clickToSelect: true,
          hideSelectColumn: true,
          //clickToEdit:true,
          classes: 'checked'
        }/*,
        componentDidMount:(thisV)=>{
          refImgs.current=Imgs();
        }*/
      };
      refWinModal.current.setState({
        modalShow:true,
        size:'xl',
        header:tx('chat.addContent'),
        nextButtonLabel:tx('vcc.send'),
        handleButtonNext:async (thisV)=>{
          if (refSelType.current.state.checkedOptions==='files') {
            let isOk=false,
                msgErr=tx('chat.fileSendError');
            try {
              const newRows=checkFiles();
              refTabFiles.current.setState({rows:newRows});              
              if (newRows.length>0) {
                const formData = new FormData();
                for (const row of newRows) {
                  formData.append(encodeURIComponent(row.name), row.file);
                }
                const typeOut='o';
                const token=localStorage.getItem('keyAuth');
                if (!token) {
                  throw new Error('Нет сессии');
                }
                const resSM = await fetch(
                  `/files/set`, 
                  {
                    method: 'POST',
                    body: formData,
                    headers: {
                      token,
                      groupId,
                      type: typeOut
                    }
                  }
                );
                if (resSM.ok) { // если HTTP-статус в диапазоне 200-299
                  // получаем тело ответа (см. про этот метод ниже)
                  const resp = await resSM.json();
                  console.log(resp);
                  if ((resp.hasOwnProperty('res')) && (resp.res==='ok') && (resp.hasOwnProperty('redisKey'))) {
                    //отправляем сообщение для трансляции всем остальным, получаем модифицированный текст сообщения (с ключами файлов)
                    const msgTxt={redisKey:resp.redisKey};
                    let psVal=refInPS.current.state.value;
                    if (typeof psVal==='string') {
                      psVal=psVal.trim();
                      if (psVal.length>0) {
                        msgTxt.txt=psVal;
                      }
                      else {
                        msgTxt.txt='';  
                      }
                    }   
                    isOk=await handleSendMsg(groupId,JSON.stringify(msgTxt),0,mediaTypeMap[typeOut]); 
                  }       
                } else {
                  console.error(msgErr, resSM);
                }
              }
              else {
                msgErr=tx('chat.noFiles');  
              }
            } catch (err) {
              isOk=false;
              console.error(msgErr, err);  
            }
            if (!isOk) {
              refAlertPlus.current.handleShow(msgErr);
            }
            else {
              thisV.setDefState();            
            }  
          }
          else if (refSelType.current.state.checkedOptions==='contacts') {
            let valMsg=refInPS.current.state.value.trim();
            if (valMsg.length>0) {
              const resSend=await handleSendMsg(groupId,valMsg,0,1);
              if (!resSend) {
                refAlertPlus.current.handleShow(tx('chat.sendError'));
              }
              else {
                thisV.setDefState();
              } 
            }
          }
          else if ((refSelType.current.state.checkedOptions==='place') && (refYandexMap.current.checkPosition())) {
            const msgObj={
              p:[refYandexMap.current.state.lat,refYandexMap.current.state.lon]
            }
            const valMsg=refInPS.current.state.value.trim();
            if (valMsg.length>0) {
              msgObj.t=valMsg;              
            }
            const resSend=await handleSendMsg(groupId,JSON.stringify(msgObj),0,7);
            if (!resSend) {
              refAlertPlus.current.handleShow(tx('chat.sendError'));
            }
            else {
              thisV.setDefState();
            } 
          }
        },
        bodyStyle:{padding:'0.3rem',width: '100%'},
        body:<div className={classRoot} style={{position: 'relative'}} ref={refGenBlock}>
                <MultiselectBoot
                    ref={refSelType}                    
                    obj={selectTypes}
                />
                <BootstrapInput
                  ref={refInPS}
                  obj={{
                    as:"textarea",
                    label:tx('chat.caption'),
                    id:"ps",
                    required:false,                      
                    checkText:true,
                    maxlength:4000,
                    defaultValue:null
                  }}
                />
                <div className={`${classRoot}_files`}>
                  <input 
                    type="file"
                    ref={refInputFiles}
                    style={{ display: 'none',margin:'0.3rem 0 0 0' }}
                    onChange={handleFileChange}
                    multiple
                  />                  
                  <TableAPI ref={refTabFiles} obj={tabFilesObj}/>
                  <div>{tx('chat.dropHint')}</div>                
                  <ImgsByBlobs ref={refImgs} obj={{blobs:blobsForImgs}}/>
                </div>
                <div className={`${classRoot}_contacts`}>
                  <Button
                    onClick={async ()=>{
                      try {
                        const props = ['name', 'tel', 'email']; // какие поля хотите запросить
                        const opts = { multiple: true };       // можно true для выбора нескольких                    
                        const contacts = await navigator.contacts.select(props, opts);
                        if ((Array.isArray(contacts)) && (contacts.length>0)) {
                          let txt=tx('chat.contactsMsg')+'\n',i=0;                          
                          for (const cnt of contacts) {                            
                            txt+=`${++i}) ${tx('chat.contactName',{name:cnt.name.join(', ')})}\n`;
                            const tel=new Set();
                            if (cnt.tel.length>0) {
                              for (const tOne of cnt.tel) {
                                tel.add(tOne.split('-').join('').split(' ').join(''));    
                              }
                              txt+=`   ${tx('chat.contactPhones',{tel:[...tel].join(', ')})}\n`;
                            }
                            const email=new Set((Array.isArray(cnt.email))?cnt.email:[]);  
                            if (email.size>0) {
                              txt+=`   E-mails: ${[...email].join(', ')}\n`;  
                            }  
                          }
                          refInPS.current.setState({value:txt})
                        }
                        //console.log('Выбранные контакты:', contacts);
                      } catch (err) {
                        refAlertPlus.current.handleShow(tx('chat.contactFailed'));
                        console.error('Ошибка при выборе контакта:', err);
                      }
                    }}
                  >
                    {tx('common.add')}
                  </Button>
                </div>
                <div className={`${classRoot}_place`}>                  
                  <YandexMapEmbed ref={refYandexMap} obj={{isSetCurrentPosition:false,inputsPosVis:true}}/>
                </div>  
              </div>
      })
    }
  }

  const inputChange=(inDom)=>{
    const newVal=inDom.value;
    if (newVal!==chatMsgState.val) {
      const newRow=newVal.split('\n').length,
            isNewHeight=newRow!==chatMsgState.row;
      const isFileEdit=((chatMsgState.edit>0) && (typeof chatMsgState['files']==='object') && (chatMsgState['files']!==null));
      let newVisSend=false;
      if ((newVal.trim()!=='') || (isFileEdit)) {
        newVisSend=true;
      }
      //редактирование, файлы, ответ и переотправка сохраняются
      const msgNewState={
        ...chatMsgState,
        val:newVal,
        row:newRow,
        visSend:newVisSend
      };
      setChatMsgState(msgNewState);
      if (isNewHeight) {
        inDom.style.height = '0';                            
        // обновляем высоту
        setTimeout(() => {
          refChatArea.current.style.height = `${refChatArea.current.scrollHeight}px`;                
          setEndChat();
        }, 0);
      }
    }
  }

  var maxTxtLengthForPrnt=44;  

  if (groupInfo===null) {
    return null;
  }

  //в канал пишут только админы - у остальных нет поля ввода (и переотправки/ответа)
  const canWriteMsgs=!((groupInfo?.chat_groups_type===3) && (groupInfo?.is_chat_groups_admin!==true));
  const isReplyState=(typeof chatMsgState.parentId==='number'),
        fwdRowsState=(Array.isArray(chatMsgState.fwdRows))?chatMsgState.fwdRows:[],
        //кнопка отправки видна и без текста, если есть что переотправить
        visSendAll=((chatMsgState.visSend) || (fwdRowsState.length>0));
  //кнопка группового выделения в шапке чата (getContactBlock/getGroupBlock)
  const selectMsgsHeader={
    active:selState.on,
    toggle:()=>{
      if (refSel.current.on) {
        exitSelectMsgs();
      }
      else {
        enterSelectMsgs();
      }
    }
  };
  //панель действий над выделенными сообщениями - поверх поля ввода (оно скрыто, но сохраняет размеры)
  let selectBar=null;
  if (selState.on) {
    const selRows=getSelRows(),
          selCount=selRows.length,
          selOwnCount=selRows.filter(isOwnMsg).length,
          canReply=((canWriteMsgs) && (selCount===1) && (!isOwnMsg(selRows[0]))),
          hasCopyTxt=selRows.some((el)=>(getMsgCopyTxt(el)!==''));
    selectBar=<div className={`chat-select-bar${(canWriteMsgs)?'':' standalone'}`}>
      <button type="button" className='csb-btn csb-close' title={tx('chat.cancelSel')} onClick={()=>exitSelectMsgs()}>
        <CgCloseR/>
      </button>
      <div className='csb-count'>
        {(selCount>0)?tx('chat.selected',{n:selCount}):tx('chat.markMsgs')}
      </div>
      <div className='csb-actions'>
        {(canReply)?
          <button type="button" className='csb-btn' title={tx('chat.replyToMsg')}
            onClick={()=>{
              startReply(selRows[0]);
              exitSelectMsgs();
            }}
          >
            <FaReply/><span>{tx('chat.reply')}</span>
          </button>
          :null
        }
        <button type="button" className={`csb-btn${(hasCopyTxt)?'':' muted'}`} disabled={selCount===0}
          title={(hasCopyTxt)?tx('chat.copySelText'):tx('chat.noSelText')}
          onClick={()=>copySelMsgs()}
        >
          <MdContentCopy/><span>{tx('common.copy')}</span>
        </button>
        {(canWriteMsgs)?
          <button type="button" className='csb-btn' disabled={selCount===0} title={tx('chat.fwdSel')}
            onClick={()=>forwardSelMsgs()}
          >
            <FaShare/><span>{tx('chat.forward')}</span>
          </button>
          :null
        }
        <button type="button" className={`csb-btn danger${(selOwnCount>0)?'':' muted'}`} disabled={selCount===0}
          title={(selOwnCount>0)?tx('chat.delSelOwn'):tx('chat.delOwnOnly')}
          onClick={()=>deleteSelMsgs()}
        >
          <MdDeleteOutline/><span>{((selOwnCount>0) && (selOwnCount<selCount))?tx('chat.deleteN',{n:selOwnCount}):tx('common.delete')}</span>
        </button>
      </div>
    </div>;
  }
  return (
    <div className={`App chat-app${(selState.on)?' chat-select-mode':''}`} style={{height: '100%',display: 'grid',position: 'relative'}}>
      <style>{`
        .app main header {
          border-bottom: 1px solid rgba(148,166,193,.22);
          padding: 0 1rem;
          margin-bottom: 1rem;
          display: flex;
          align-items: center;
          gap: 1rem;
        }
        .app main header .chat-call-btns {
          margin-left: auto;
          display: flex;
          align-items: center;
          gap: 1.2rem;
          padding-right: .5rem;
        }
        .app main header .chat-call-btn {
          cursor: pointer;
          color: inherit;
        }
        .app main header .chat-call-btn:hover {
          filter: brightness(1.3);
        }
        .app main header .chat-call-btn.disabled {
          opacity: .4;
          cursor: default;
        }
        @media (max-width: 768px) {
          .app main header {
            padding: 0;
          }
          .app main header .chat-call-btns {
            padding-right: 3rem;
          }
          .app .btn-toggle {
            top: 77px;
            right: 4px;
          }
        }
        /*боковое меню скрыто крестиком - кнопка .btn-toggle видна и на десктопе: как на смартфоне*/
        .app.sidebar-hidden main header .chat-call-btns {
          padding-right: 3rem;
        }
        .app.sidebar-hidden .btn-toggle {
          top: 77px;
          right: 4px;
        }
      `}</style>
      <div>
        <header>
          {/*<h1>
            {intl.formatMessage({ id: 'msg' })}
          </h1>*/}
          {(groupInfo?.chat_groups_type===1)?getContactBlock(
            currUser,
            groupInfo,
            refWinModal,
            undefined,
            undefined,
            true,
            selectMsgsHeader
          )
          :(groupInfo?.chat_groups_type>1)?getGroupBlock(
            currUser,
            groupInfo,
            refWinModal,
            false,
            undefined,
            refWinModalArr,
            refLoading,
            refCustomWaitWindow,
            refAlertPlus,
            refConfirmPlus,
            getTableContactsRef(),
            setCurrentChat,
            true,
            selectMsgsHeader
          ):null}
        </header>
      </div>
      <Loading ref={refLoading} />
      <CustomWaitWindow ref={refCustomWaitWindow}/>
      <AlertPlus ref={refAlertPlus}/>
      <ConfirmPlus ref={refConfirmPlus}/>
      <WinModal key={'contact-'+chatTableKey} ref={refWinModal}/>
      <WinModalArr key={'members-'+chatTableKey} ref={refWinModalArr}/>
      <EmojiPicker ref={refEmojiPicker}/>
      <Photo 
        ref={refPhoto}
        obj={{
          stateLoadObj:refLoading
        }}
      />
      <TableAPI key={chatTableKey} ref={refTabMsgs} obj={tableAPIObj}/>
      {(!canWriteMsgs)?selectBar:
      <div className={`chat-send-group${((isReplyState) || (fwdRowsState.length>0))?' isReply':''}${(selState.on)?' select-mode':''}`}>
        {selectBar}
        {(isReplyState)?
          <div className='chat-send-group-parent'>
            <div className='csgp-header'>
              <FaReply/>{tx('chat.replyFor',{fio:<span className='autor'>{chatMsgState.parentFio}</span>})}
            </div>
            <div className='csgp-txt'>
              {getTxtParent({
                stage:chatMsgState.parentStage,
                type:chatMsgState.parentType,
                txt:chatMsgState.parentTxt
              })}
            </div>
            <CgCloseR className='close'
              title={tx('chat.cancelReply')}
              onClick={()=>cancelReplyFwd()}
            />
          </div>
          :(fwdRowsState.length>0)?
          <div className='chat-send-group-parent'>
            <div className='csgp-header'>
              <FaShare/>
              {(fwdRowsState.length===1)?
                <>{tx('chat.fwdFrom',{fio:<span className='autor'>{fwdRowsState[0].fio}</span>})}</>
                :<>{tx('chat.fwdCount',{n:<span className='autor'>{fwdRowsState.length}</span>})}</>
              }
            </div>
            <div className='csgp-txt'>
              {(fwdRowsState.length===1)?
                getTxtParent(fwdRowsState[0])
                //несколько: авторы переотправляемых сообщений
                :[...new Set(fwdRowsState.map((el)=>el.fio).filter((el)=>(el!=='')))].join(', ')
              }
            </div>
            <CgCloseR className='close'
              title={tx('chat.cancelFwd')}
              onClick={()=>cancelReplyFwd()}
            />
          </div>
          :null
        }
        <div className='textGroup' ref={refTextGroup} style={(visSendAll)?{width:'95%'}:{}}>
          <FaPaperclip
            size={26} 
            title={tx('chat.addDoc')} 
            className='send'
            onClick={()=>{
              getModalAddDocs();             
            }}
          />
          <HiOutlineEmojiHappy
            size={32} 
            title={tx('chat.addEmoji')} 
            className='send'
            style={{marginRight:'3px',marginTop: '-17px'}}
            onClick={()=>{
              var sStart=refChatArea.current.selectionStart;
              //alert(sStart);
              refEmojiPicker.current.handleShow((params,thisV)=>{
                var str=refChatArea.current.value;
                refChatArea.current.value=str.substring(0, sStart) + params.val + str.substring(sStart);
                inputChange(refChatArea.current);
              });
            }}
          />
          <FormControl
            ref={refChatArea}
            placeholder={tx('chat.writeMsg')}
            aria-describedby="basic-addon2"
            id="chat-input"
            as="textarea"
            rows={chatMsgState.row}
            style={(visSendAll)?{width:'calc(100% - 105px)'}:{}}
            value={chatMsgState.val}
            maxlength="4000"
            minlength="1"
            onChange={(event) => {
              inputChange(event.target);  
            }}
            onBlur={(event) => {            
            }}
            onKeyDown={async (e) => {
              if (e.shiftKey && e.key === 'Enter') {
                const { selectionStart, selectionEnd } = e.target;              
                const newValue=chatMsgState.val.substring(0, selectionStart)+'\n'+chatMsgState.val.substring(selectionEnd);        
                e.preventDefault();
                e.target.style.height = '0';              
                //редактирование, ответ и переотправка не теряются
                setChatMsgState({
                  ...chatMsgState,
                  val:newValue,
                  row:chatMsgState.row+1
                });
                // Устанавливаем позицию курсора после переноса строки
                setTimeout(() => {
                  refChatArea.current.selectionEnd = selectionStart + 1;
                  refChatArea.current.selectionStart = refChatArea.current.selectionEnd;
                  refChatArea.current.style.height = `${refChatArea.current.scrollHeight}px`;                
                  setEndChat();
                }, 0);              
              }
              else if (e.key === 'Enter') {
                e.preventDefault();
                sendMsg();
              }              
            }}
          />        
          <IoIosSend 
            size={28} 
            title={tx('chat.sendMsg')} 
            className='send'
            style={{display:(visSendAll)?'inline-block':'none'}}
            onClick={()=>{
              sendMsg();              
            }}
          />
        </div>
        <div className="recordBlock" ref={refRecBlock}>
          <div className="rec-indicator-block">
            <div className="rec-indicator"></div>
            <div className="rec-time"></div>
            <div className='rec-controls'>
              <IoIosSend 
                size={26} 
                title={tx('vcc.send')} 
                className='sendRecord'
                style={{display:'inline-block'}}
                onClick={(e)=>{
                  refTextGroup.current.style.display='inline-block';
                  e.preventDefault();
                  stopRecord(e);              
                }}
              />
              <CgCloseR
                size={26} 
                title={tx('common.cancel')} 
                className='closeRecord'
                style={{display:'inline-block'}}
                onClick={(e)=>{
                  mediaRecorder.current.stop=true;
                  refTextGroup.current.style.display='inline-block';
                  e.preventDefault();
                  stopRecord(e);  
                }}
              />
            </div>
          </div>  
          <video autoPlay={true} muted/>
        </div>  
        <div className='mediaSendGroup'>          
          <FaVideo
            size={26} 
            title={tx('chat.recVideo')}
            className='send'
            style={{display:(!visSendAll)?'inline-block':'none'}}
            onClick={(e) => {
              runRecord('v',e);
            }}
          />
          <MediaSettings
            size={25}
            title={tx('ms2.title')}
            className='send'
            style={{display:(!visSendAll)?'inline-block':'none'}}
          />
          <FaMicrophone
            size={25} 
            title={tx('chat.recAudio')}
            className='send'
            style={{display:(!visSendAll)?'inline-block':'none'}}
            onClick={(e) => {
              runRecord('a',e);
            }}
          />            
        </div>
      </div>
      }     
    </div>
  );  
}

export default Chat;
