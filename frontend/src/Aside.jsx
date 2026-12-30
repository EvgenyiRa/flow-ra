import { useState,useRef,useEffect,createRef,Component } from 'react';
import {Link} from 'react-router-dom';
import { useIntl } from 'react-intl';
import {
  ProSidebar,
  Menu,
  MenuItem,
  /*SubMenu,*/
  SidebarHeader,
  SidebarFooter,
  SidebarContent,
} from 'react-pro-sidebar';
import { FcHome } from 'react-icons/fc';
import { CgCloseR } from 'react-icons/cg';
import { GiExitDoor } from 'react-icons/gi';
import { TiContacts } from "react-icons/ti";
import { FaVideo } from "react-icons/fa";
import { FaMicrophone } from "react-icons/fa";
import { FaPhoneAlt } from "react-icons/fa";
import { FaPlus } from "react-icons/fa";
import { MdScreenShare,MdChecklist } from "react-icons/md";
import { FiSettings } from "react-icons/fi";
import { AiOutlineFullscreen } from "react-icons/ai";
import { AiOutlineFullscreenExit } from "react-icons/ai";
import { SiAdblock } from "react-icons/si";
import { BsQrCode } from "react-icons/bs";

import sidebarBg from './img/logo.png';
import searchMsgsImg from './img/search_msgs.svg';

import Loading from './components/Loading';
import CustomWaitWindow from './components/CustomWaitWindow';
import TableAPI from './components/TableAPI';
import filterFactory, { textFilter,selectFilter } from 'react-bootstrap-table2-filter';
import paginationFactory from 'react-bootstrap-table2-paginator';
import BootstrapInput from './components/BootstrapInput';
import AlertPlus from './components/AlertPlus';
import ConfirmPlus from './components/ConfirmPlus';
import WinModal from './components/WinModal';
import WinModalArr from './components/WinModalArr';
import Carousel from './components/Carousel';
import Photo from './components/Photo';
import CheckboxC from './components/CheckboxC';
import Button from 'react-bootstrap/Button';
import ButtonGroup from 'react-bootstrap/ButtonGroup';
import DropdownButton from 'react-bootstrap/DropdownButton';
import Dropdown from 'react-bootstrap/Dropdown';
import Container from 'react-bootstrap/Container';
import Row from 'react-bootstrap/Row';
import Col from 'react-bootstrap/Col';
import Tabs from 'react-bootstrap/Tabs';
import Tab from 'react-bootstrap/Tab';
import {QRCodeSVG} from 'qrcode.react';
import PWAInstallButton from './PWAInstallButton';

import {userInputs,userInputsBuild} from './forms/admin/Users';
import {
  getItemsCarouselPhoto,
  getItemsCarouselPhotoGroup,
  getFullScreen,
  getFullScreenExit,
  getFI,
  getPhotoUserSrc,
  BlockPhotoEdit,
  getPhotoGroupSrc
} from './forms/Settings';
import {getRefTabMsgsGlob,markChatRead,scrollToMessage,showChatMsg} from './forms/Chat';
import {beginChatLoad} from './forms/chatSync.js';
import SearchMsgs,{searchMsgsInputId} from './forms/SearchMsgs';
import {startVideoCall,inviteToCall,canInviteToCall} from './forms/VideoChat';

import {delAuth,getExistRight,getAuth} from './system.js';
import {api,apiStr,setCallbackWs,delCallbackWs,setChatBroadcastMsg,setNewMsgContacts,sendPwaPush,isScreenShareSupported,isActiveChatTable} from './ws.js';

import useStoreChat from './store/chat';
import usePwaInstallButton from './store/pwaInstallButton';
import useStoreVideoCall from './store/videoCall';
import useConnectionStore from './store/connection';
import {tx,txs,hasKey,getLangTag,getLang} from './i18n.js';
import {getLangRules} from './langRules.js';

let refTableContactsGlob=null;
export function getTableContactsRef() {
  return refTableContactsGlob;
}

function setTableContactsRef(refIn) {
  refTableContactsGlob=refIn;
}

//доступность контактов из событий chatBroadcastContactPresence (userId -> онлайн), пришедших во время загрузки списка:
//ответ chat.getContacts мог быть сформирован раньше события - перекрываем им загруженные строки (beforeSetRes)
const contactsPresenceDuringLoad=new Map();

// У групп, заявок и контактов без данных о доступности статус не показываем.
const hasContactPresence=(row)=>(row.chat_groups_type===1) && (row.chat_groups_status===1) && (typeof row.is_online==='boolean');

//новая доступность личного контакта userId: обновить его строку в списке контактов
function applyContactPresence(userId,online) {
  contactsPresenceDuringLoad.set(userId,online);
  const thisT=refTableContactsGlob?.current;
  const rowsTrue=thisT?.state?.rowsTrue;
  if (!Array.isArray(rowsTrue)) {
    return;
  }
  let changed=false;
  const rowsNew=rowsTrue.map((el)=>{
    if ((el.chat_groups_type===1) && (el.chat_groups_status===1) && (el.id===userId) && (el.is_online!==online)) {
      changed=true;
      return {...el,is_online:online};
    }
    return el;
  });
  if (!changed) {
    return;
  }
  const tabViewContactsType=+thisT.state.tabViewContactsType || 0;
  thisT.setState({
    rowsTrue:rowsNew,
    rows:(tabViewContactsType!==0)?rowsNew.filter(el=>{return el.chat_groups_type===tabViewContactsType}):[...rowsNew]
  });
}

//выбор контакта в списке по id чата/группы (функцию регистрирует компонент Aside)
let selectContactGlob=null;

//сделать активным контакт/группу groupId так же, как кликом в списке контактов (например, при принятии звонка)
//возвращает true - контакт выбран (или уже был активным)
export function selectContactByGroupId(groupId) {
  groupId=+groupId;
  if (Number.isNaN(groupId)) {
    return false;
  }
  if (typeof selectContactGlob==='function') {
    return selectContactGlob(groupId);
  }
  //список контактов ещё не создан - контакт выберется по адресу после загрузки списка (afterLoadRows)
  window.location.hash=`chat/${groupId}`;
  return false;
}

const IconAdmin=()=>{
  return <svg stroke="currentColor" fill="currentColor" stroke-width="0" viewBox="0 0 24 24" height="1em" width="1em" xmlns="http://www.w3.org/2000/svg"><path fill="none" stroke="" stroke-width="2" d="M8,11 C10.7614237,11 13,8.76142375 13,6 C13,3.23857625 10.7614237,1 8,1 C5.23857625,1 3,3.23857625 3,6 C3,8.76142375 5.23857625,11 8,11 Z M13.0233822,13.0234994 C11.7718684,11.7594056 10.0125018,11 8,11 C4,11 1,14 1,18 L1,23 L8,23 M10,19.5 C10,20.88 11.12,22 12.5,22 C13.881,22 15,20.88 15,19.5 C15,18.119 13.881,17 12.5,17 C11.12,17 10,18.119 10,19.5 L10,19.5 Z M23,15 L20,12 L14,18 M17.5,14.5 L20.5,17.5 L17.5,14.5 Z"></path></svg>
}

export function GroupUserSettings(props) {
  const item=props.item;
  const setVal=async (keyDB,val)=>{
    var resSet=await api.chat.setGroupUserSetting(item.chat_groups_id,keyDB,val);
    if (resSet?.ok===true) {
      var refTableContacts=getTableContactsRef();
      var contactsNew=refTableContacts.current.state.rowsTrue;
      var findIndex=contactsNew.findIndex(el=>el.chat_groups_id===item.chat_groups_id);
      if (findIndex>-1) {
        const newEl={...contactsNew[findIndex]};
        newEl.pwa_push=val;
        contactsNew.splice(findIndex, 1, newEl);
        var tabViewContactsType=+refTableContacts.current.state?.tabViewContactsType || 0;                                    
        refTableContacts.current.setState({
          rowsTrue:contactsNew,
          rows:(tabViewContactsType!==0)?contactsNew.filter(el=>{return el.chat_groups_type===tabViewContactsType}):[...contactsNew]
        });
        //открытый чат: шапка (окна информации о контакте/группе) должна видеть новое значение
        if (useStoreChat.getState().currentChat?.chat_groups_id===item.chat_groups_id) {
          useStoreChat.getState().setCurrentChat(newEl);
        }
      }
      return true;  
    }  
    else {
      const errTxt=tx('aside.settingSaveFailed');
      if (props.refAlertPlus?.current?.handleShow)
        props.refAlertPlus.current.handleShow(errTxt);
      else
        alert(errTxt);
      return false;
    }  
  }
  //от кого уведомления: user | group | channel (склонение - в переводе)
  const groupKind=(item?.chat_groups_type===2)?'group':((item?.chat_groups_type===3)?'channel':'user');
  const kit={
    pwa_push:
      <CheckboxC obj={{
        //divID:'divTypeGrafVis',
        title:tx('aside.pushToggle',{kind:groupKind}),
        id:"flash",
        //styleDivRoot:{marginLeft:'1rem'},
        defaultChecked:(typeof item?.pwa_push==='boolean')?item?.pwa_push:true,
        onChange:async (event,thisV)=>{
          const val=event.target.checked;
          const resSV=await setVal('pwa_push',val);
          if (resSV)
            thisV.setState({checked:val});      
        }  
      }}/>
  }
  if (kit.hasOwnProperty(props.keyDB)) {
    return kit[props.keyDB];
  }
  else {
    return null;
  }
}  

class ContactsView extends Component {
  constructor(props) {
    super(props);
    this.getItemsByAPI = this.getItemsByAPI.bind(this);
    this.state = {
      items:this.props.obj.items || [],
      actions:this.props.obj.actions ||[]
    };
    this.refCustomWaitWindow=createRef();
    this.refAlertPlus=createRef();
  }

  getItemsByAPI() {
    if (!!this.props?.obj?.stateLoadObj?.current) {
      this.props.obj.stateLoadObj.current.handleShow();
    }
    apiStr[this.props.obj.itemsMethod]().then((res)=>{
      this.setState({items:res});
      if (!!this.props?.obj?.stateLoadObj?.current) {
        this.props.obj.stateLoadObj.current.handleHide();
      }
    })
  }

  componentDidMount() {
    if (typeof this.props?.obj?.itemsMethod==='string') {
      this.getItemsByAPI();  
    }
    if (!!this.props.obj.componentDidMount) {
        this.props.obj.componentDidMount(this);
    }
  }

  componentDidUpdate(prevProps, prevState, snapshot) {
    // Популярный пример (не забудьте сравнить пропсы):
    //console.log(val.props);
    if (!!this.props.obj.componentDidUpdate) {
      this.props.obj.componentDidUpdate(this,prevProps, prevState, snapshot);
    }
  }

  componentWillUnmount() {
    if (!!this.props.obj.componentWillUnmount) {
      this.props.obj.componentWillUnmount(this);
    }
  }

  render() {
    return <>
      <CustomWaitWindow ref={this.refCustomWaitWindow}/>
      <AlertPlus ref={this.refAlertPlus}/>
      <Container fluid style={{marginBottom:'0.3rem'}}>
      {(this.state.items.length>0)?
        this.state.items.map((item,idx)=>{
          return <>
            <Row>
              {(item.photo?.length>0)?
                <div className='userPhotoCarousel' style={{marginBottom:'1rem'}}>
                  <div className='carouselRoot'>
                    <div className='actions'>
                      <a className='imgBlockAction' id="fullScreenRun" title={tx('photo.enlarge')} onClick={(e)=>getFullScreen(e)}>
                        <AiOutlineFullscreen size={26}/>
                      </a>
                      <a className='imgBlockAction' id="fullScreenExit" title={tx('photo.reduce')} onClick={(e)=>getFullScreenExit(e)} style={{display:'none'}}>
                        <AiOutlineFullscreenExit size={26}/>
                      </a>
                    </div>  
                    <Carousel
                      style={{marginTop:'1rem'}}
                      obj={{
                        items:(this.props.obj?.isGroup!==true)?
                          getItemsCarouselPhoto(item.photo)
                          :getItemsCarouselPhotoGroup(this.props.obj.currUser,item),
                        prevLabel:tx('photo.next'),
                        nextLabel:tx('photo.prev')
                      }}
                    />
                  </div>
                </div>
                :null
              }
              <Col>
                <Container fluid>
                  <Row>
                    <Col style={{maxWidth: `${(this.props.obj?.isGroup!==true)?7:13}rem`,fontWeight:800}}>{(this.props.obj?.isGroup!==true)?tx('olap.colFio'):tx('group.name')}:</Col><Col>{item.fio}</Col>
                  </Row>  
                  <Row>  
                    <Col style={{maxWidth: `${(this.props.obj?.isGroup!==true)?7:13}rem`,fontWeight:800}}>{(this.props.obj?.isGroup!==true)?tx('olap.colLogin'):tx('group.sysname')}:</Col><Col>{item.login}</Col>
                  </Row>                  
                  {(this.props.obj?.isGroup!==true)?
                    <>
                    <Row>  
                      <Col style={{maxWidth: '7rem',fontWeight:800}}>E-mail:</Col><Col>{item.email}</Col>
                    </Row>
                    {(this.props.obj?.isMsgsCount===true)?
                    <Row>  
                      <Col style={{maxWidth: `21rem`,fontWeight:800}}>{tx('aside.getNotifications')}:</Col>
                      <Col>
                        <GroupUserSettings 
                          keyDB="pwa_push"
                          item={item}
                        />
                      </Col>
                    </Row>
                    :null}
                    {(this.props.obj?.visInsDate===true)?
                      <Row>
                        <Col style={{maxWidth: '7rem',fontWeight:800}}>{tx('aside.addedDate')}:</Col>
                        <Col>
                          {(item.group_insdate)?(new Date(item.group_insdate)).toLocaleString(
                            getLangTag(), 
                            {
                              dateStyle: "short",  // формат даты
                              timeStyle: "medium"   // формат времени
                            }
                          ):''}
                        </Col>
                      </Row>
                      :null
                    }
                    </>
                    :null
                  }    
                  {((this.props.obj?.isGroup!==true) && (!!item.phone))?
                    <Row>
                      <Col style={{maxWidth: '7rem',fontWeight:800}}>{tx('olap.colPhone')}:</Col>
                      <Col>{item.phone}</Col>
                    </Row>
                    :null
                  }
                  {/*кнопка добавления в контакты в информации о пользователе из чата группы/канала:
                     только для чужого пользователя, которого еще нет в контактах (в т.ч. на подтверждении)*/}
                  {((this.props.obj?.isGroup!==true) && (this.state.items.length===1)
                    && ((!Array.isArray(this.state.actions)) || (this.state.actions.length===0))
                    && ((+item.id)!==(+this.props.obj?.currUser?.id))
                    && ([2,3].includes(useStoreChat.getState()?.currentChat?.chat_groups_type))
                    && (Array.isArray(this.props.obj?.refTableContacts?.current?.state?.rowsTrue)) 
                    && ((this.props.obj.refTableContacts.current.state.rowsTrue.filter(el=>(el.id===item.id) && (el.chat_groups_type===1)).length===0))
                   )?<Row>
                        <Col>
                          <Button
                            onClick={()=>{
                              this.refCustomWaitWindow.current.handleShow();
                              api.webRtc({
                                type: 'chatContactAdd',
                                params:{
                                  usersIds:[item.id]
                                } 
                              }).then((res)=>{
                                this.refCustomWaitWindow.current.handleHide();
                                if ((res?.ok===true) || (Array.isArray(res?.exists))) {
                                  if (res?.ok===true) {
                                    var contactsNew=this.props.obj.refTableContacts.current.state.rowsTrue;
                                    for (const item2 of res.users) {
                                      contactsNew.push({
                                        id:item2.id,
                                        login:item2.login,
                                        fio:item2.fio,
                                        email:item2.email,
                                        phone:item2.phone,
                                        chat_groups_id:item2.contact.chat_groups_id,
                                        chat_groups_type:1,
                                        chat_groups_status:2,
                                        //создатель заявки - текущий пользователь (как в окне поиска контактов),
                                        //иначе своя заявка в боковом меню выглядит как входящее приглашение
                                        chat_groups_creator_id:this.props.obj.currUser.id,
                                        group_insdate:item2.contact.group_insdate,
                                        is_chat_groups_admin:true,
                                        photo:(Array.isArray(item.photo))?item.photo:[],
                                        msgs_count:0,
                                        pwa_push:true
                                      });
                                    }
                                    var tabViewContactsType=+this.props.obj.refTableContacts.current.state?.tabViewContactsType || 0;                                    
                                    this.props.obj.refTableContacts.current.setState({
                                      rowsTrue:contactsNew,
                                      rows:(tabViewContactsType!==0)?contactsNew.filter(el=>{return el.chat_groups_type===tabViewContactsType}):[...contactsNew]
                                    });
                                  }
                                  if (Array.isArray(res?.exists)) {
                                    var msgE=tx('aside.alreadyContacts',{n:res.exists.length})+'\n';
                                    for (const item of res.exists) {
                                      msgE+=tx('aside.userLogin',{fio:item.fio,login:item.login})+'\n';
                                    }
                                    this.refAlertPlus.current.handleShow(msgE);
                                  }
                                  else {
                                    //заставляем принудительно перерисовать чтобы кнопка исчезла
                                    this.setState({items:[{...item}]});
                                  } 
                                }
                                else {
                                  this.refAlertPlus.current.handleShow(res?.err || tx('aside.inviteFailed'));  
                                }
                              });
                            }}
                          >{tx('aside.addToContacts')}</Button>
                        </Col>
                    </Row>
                    :null
                  }                          
                </Container>
              </Col>
            </Row>
            {((Array.isArray(this.state.actions)) && (this.state.actions.length>0))?                
              <Row>
                {this.state.actions.map((action)=>{                
                    return <Col style={{padding:0}}>
                      <Button 
                        style={{...{padding: '0.1rem'},...(action?.style||{})}}
                        onClick={() => {
                          action.func(item,idx,this);
                        }}
                      >{action.label}
                      </Button>
                    </Col>;                    
                })}              
              </Row>
              :null
            }
          </>;  
        })
        :((this.props?.obj?.offLabelNoData!==true)?<Row style={{fontSize:'1.3rem'}}>{tx('aside.noData')}</Row>:null)
      }
    </Container>
    </>
  }
};
export { ContactsView };

var getDataContact=(currUser,row,refWinModal,handleButtonCancelIn,isMsgsCount)=>{
    refWinModal.current.setState({
      modalShow:true,
      //size:'sm',
      header:tx('aside.contactInfo'),
      bodyStyle:{padding:0},
      body:<ContactsView
        obj={{
          currUser,
          items:[row],
          refTableContacts:getTableContactsRef(),
          isMsgsCount
        }}
      />,
      footerStyle:{display:'none'},
      handleButtonCancel:handleButtonCancelIn          
    });       
}

export function blockPhotoUser(currUser,row,dopClass,isClickGetInfo,refWinModal,isMsgsCount) {
  if (row?.photo?.length>0) {
    return <div className={`userIco ${dopClass}`}
      onClick={(e)=>{
        if (isClickGetInfo && !e.target.closest('span.unread-badge')) {
          getDataContact(currUser,row,refWinModal,undefined,isMsgsCount);
        }
      }}
    >
      <img loading="lazy" src={getPhotoUserSrc(row.photo[0],true)} alt={tx('aside.userPhoto')}/>
    </div>;
  }
  else {
    return <div className={`userPhoto userIco ${dopClass}`}
      onClick={(e)=>{
        if (isClickGetInfo && !e.target.closest('span.unread-badge')) {
          getDataContact(currUser,row,refWinModal,undefined,isMsgsCount);
        }
      }}
    >
      {getFI(row)}
    </div>;
  }
}

let refWinModalGlob=null;
const setRefWinModalGlob=(refWinModalGlobIn)=>{
  refWinModalGlob=refWinModalGlobIn;  
}
const getRefWinModalGlob=()=>{
  return refWinModalGlob;  
}

const getMsgsCountBlock=(row)=>{
  if (isNaN(row?.msgs_count)) {
    row.msgs_count=0; 
  }
  let countMsgs=row.msgs_count.toString(),
      countMsgsLength=row.msgs_count.toString().length;
  if (row.msgs_count>9999) {
    countMsgs='9999+';
    countMsgsLength=5;  
  }
  return (row.msgs_count>0)?
    <span
      className="unread-badge"
      data-digits={countMsgsLength}
      title={tx('aside.unreadCount')}
      onClick={(e) => {
        const refWinModal=getRefWinModalGlob();
        if (!refWinModal) {
          return;
        }
        const groupName = row.fio;
        const winModalOptions = {
            modalShow: true,
            header: tx('aside.unreadIn',{name:groupName}),
            size: 'sm',
            nextButtonDisplay: 'none',
            body: (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                    <Button
                        variant="primary"
                        onClick={async () => {
                          if (await markChatRead(row.chat_groups_id,[])) {
                            refWinModal.current?.setDefState();
                          }
                          else {
                            alert(tx('aside.markReadError'));
                          }
                        }}
                    >
                        {tx('aside.markAllRead')}
                    </Button>
                    <Button
                        variant="secondary"
                        onClick={async () => {
                          const table=getRefTabMsgsGlob()?.current;
                          const isCurrent=()=>isActiveChatTable(table,row.chat_groups_id);
                          if (!isCurrent()) {
                            return;
                          }
                          const first=table.state.rows.find(item=>item.id>0);
                          if (!first) {
                            return;
                          }
                          const hasGaps=table.state.rows.some(r=>r.gapBefore),
                                lastId=(hasGaps)?table.state.rows.at(-1).id+1:first.id;
                          const load=(hasGaps)?null:beginChatLoad(table);
                          let res;
                          try {
                            res=await api.chat.getFirstNoReadMsg(row.chat_groups_id,lastId);
                            if ((!isCurrent()) || (res?.err) || (!Array.isArray(res?.rows)) ||
                                (table.state.rows.find(item=>item.id>0)?.id!==first.id)) {
                              return;
                            }
                            if ((res.rows.length>0) && (!table.state.rows.some(r=>r.id===res.firstId))) {
                              const loaded=await table.props.obj.getPrevMsgs(res.firstId,true,{history:(hasGaps)?undefined:res,load});
                              if ((!loaded) || (!isCurrent())) {
                                return;
                              }
                            }
                          } finally {
                            load?.finish();
                          }
                          // Начинаем с границы, подтверждённой сервером. Само сообщение
                          // за время запроса могли прочитать или удалить.
                          const start=res.firstId??lastId;
                          const unread=table.state.rows.find(item=>(item.id>=start) && (item.stage!==2) && (item.state>0));
                          if (unread) {
                            scrollToMessage(unread.id,'start');
                          }
                          refWinModal.current?.setDefState();
                        }}
                    >
                        {tx('aside.goFirstUnread')}
                    </Button>
                </div>
            ),
            footerStyle: { display: 'none' }
        };
        refWinModal.current?.setState(winModalOptions);
      }}
    >
        {countMsgs}
    </span>
    :null;
}

function getButtonsVideoChat(row,is64) {
  return <ButtonsVideoChat row={row} is64={is64}/>;
}

//кнопки звонка справа от контакта/группы (не для каналов)
//во время своего звонка вместо них - одна кнопка "+": пригласить в текущий звонок (новая комната не создаётся)
function ButtonsVideoChat({row,is64}) {
  //подписка на звонок - кнопки перерисовываются при начале/окончании звонка и смене участников
  const call=useStoreVideoCall((state)=>state.call);
  var isCallActive = (call!==null);
  if (canInviteToCall(call)) {
    //собеседник по этому контакту уже в звонке или его уже вызывают - приглашать не нужно
    const pState=(row.chat_groups_type===1)?call.participants?.[row.id]?.state:undefined;
    if ((pState==='accepted') || (pState==='ringing')) {
      return <div className='actions'>
        <span title={(pState==='accepted')?tx('aside.alreadyInCall'):tx('aside.ringing')} style={{color:'#2bb24c',cursor:'default'}}>
          <FaPhoneAlt/>
        </span>
      </div>
    }
    return <div className='actions'>
      <a
        title={(row.chat_groups_type===1)?tx('aside.addToCall'):tx('aside.inviteGroupToCall')}
        onClick={()=>inviteToCall(row)}
      ><FaPlus size={(is64)?30:20}/></a>
    </div>
  }
  //аудио/видео звонок в текущий чат (окно звонка - VideoCallWindow из forms/VideoChat.jsx)
  //screen - звонок с демонстрацией экрана: сначала выбор экрана, камера не включается
  const runCall=async (video,screen)=>{
    //состояние проверяем в момент клика (кнопки могли отрисоваться до начала звонка)
    if (useStoreVideoCall.getState().call!==null) {
      alert(tx('vc.alreadyInCall'));
      return;
    }
    const res=await startVideoCall(row,video,{screen:screen===true});
    if (res?.err) {
      //refAlertPlus.current?.handleShow?.(res.err);
      alert(txs(res.err))
    }
  }
  return <div className='actions'>
    {(isScreenShareSupported())?
      <a
        title={(isCallActive)?tx('vc.alreadyInCall'):tx('aside.screenCall')}
        onClick={()=>runCall(true,true)}
      ><MdScreenShare size={(is64)?35:23}/></a>
      :null
    }
    <a 
      title={(isCallActive)?tx('vc.alreadyInCall'):tx('aside.videoCall')}
      onClick={()=>runCall(true)}
    ><FaVideo size={(is64)?35:23}/></a>
    <a 
      title={(isCallActive)?tx('vc.alreadyInCall'):tx('aside.audioCall')}
      onClick={()=>runCall(false)}
    ><FaPhoneAlt/></a>
  </div>
}

//кнопка группового выделения сообщений - только в шапке открытого чата (forms/Chat.jsx передаёт selectMsgs={active,toggle}),
//в списке контактов бокового меню её нет
function getSelectMsgsButton(selectMsgs,is64) {
  if (typeof selectMsgs?.toggle!=='function') {
    return null;
  }
  return <div className={`chat-select-toggle${(selectMsgs.active===true)?' active':''}`}>
    <a
      title={(selectMsgs.active===true)?tx('aside.cancelSelMsgs'):tx('aside.selMsgs')}
      onClick={()=>selectMsgs.toggle()}
    ><MdChecklist size={(is64)?32:22}/></a>
  </div>;
}

export function getContactBlock(
  currUser,
  row,
  refWinModal,
  noVisActions,
  dopClassIn,
  isMsgsCount,
  selectMsgs
) {
  var is64=refWinModal!==undefined;
  var isClickGetInfo=is64;
  var dopClass='';
  if (typeof dopClassIn!=='string') {
    if (isClickGetInfo) {
      dopClass=' is64';
    }
  }
  else {
    is64=false;
    isClickGetInfo=true;
    dopClass=' '+dopClassIn;  
  }
  noVisActions=(noVisActions===true);
  isMsgsCount=(isMsgsCount===true);                      
  
  if (typeof row?.fio==='string') {    
    return <div className={`chatControls${dopClass}`}>
      {blockPhotoUser(currUser,row,dopClass,isClickGetInfo,refWinModal,isMsgsCount)}
      <div className='name' style={{cursor:'pointer'}} 
        onClick={(e)=>{
          if (isClickGetInfo && !e.target.closest('span.unread-badge')) {
            getDataContact(currUser,row,refWinModal,undefined,isMsgsCount);
          }
        }}>{row.fio}
        {((row.chat_groups_status==2) && (dopClassIn!=='clickInfo'))?tx('aside.pendingSuffix'):''}
        {(isMsgsCount)?getMsgsCountBlock(row):null}
      </div>
      {((!noVisActions) && (row.chat_groups_status===1))?
      getButtonsVideoChat(row,is64)
      :null
      }
      {getSelectMsgsButton(selectMsgs,is64)}
    </div>;
  }
  else {
    return tx('sm.noData');
  }  
}

export function getGroupBlock(
  currUser,
  row,
  refWinModal,
  noVisActions,
  dopClassIn,
  refWinModalArr,
  refLoading,
  refCustomWaitWindow,
  refAlertPlus,
  refConfirmPlus,
  refTableContacts,
  setCurrentChat,
  isMsgsCount,
  selectMsgs
) {
  var is64=refWinModal!==undefined;
  var isClickGetInfo=is64;
  var dopClass='';
  if (typeof dopClassIn!=='string') {
    if (isClickGetInfo) {
      dopClass=' is64';
    }
  }
  else {
    is64=false;
    isClickGetInfo=true;
    dopClass=' '+dopClassIn;  
  }
  noVisActions=(noVisActions===true);
  isMsgsCount=(isMsgsCount===true);

  const chatGroupsKind=(row.chat_groups_type===3)?'channel':'group';
  
  var getModalGroupEditThis=()=> {
    getModalGroupEdit(
      'view',
      (row.chat_groups_type===2)?'group':'channel',
      row,
      currUser,
      refWinModalArr,
      refLoading,
      refCustomWaitWindow,
      refAlertPlus,
      refConfirmPlus,
      refTableContacts,
      setCurrentChat
    );
  }

  function blockPhoto(currUser,row) {
    if (row.photo?.length>0) {
      return <div className={`userIco${dopClass}`}
        onClick={(e)=>{
          if (isClickGetInfo && !e.target.closest('span.unread-badge')) {
            getModalGroupEditThis();
          }
        }}
      >
        <img loading="lazy" src={getPhotoGroupSrc(row.id,row.photo[0],true)} alt={tx('aside.groupPhoto',{kind:chatGroupsKind})}/>
      </div>;
    }
    else {
      return <div className={`userPhoto userIco${dopClass}`}
        onClick={(e)=>{
          if (isClickGetInfo && !e.target.closest('span.unread-badge')) {
            getModalGroupEditThis();
          }
        }}
      >
        {getFI(row)}
      </div>;
    }
  }  
  
  if (typeof row?.fio==='string') {
    return <div className={`chatControls${dopClass}`}>
        {blockPhoto(currUser,row,is64)}
        <div className='name' style={{cursor:'pointer'}} 
          onClick={(e)=>{
            if (isClickGetInfo && !e.target.closest('span.unread-badge')) {
              getModalGroupEditThis();  
            }
          }}>
          {row.fio}
          {((row.chat_groups_status>1) && (row.chat_groups_status!==6) && (dopClassIn!=='clickInfo'))?tx('aside.pendingSuffix'):''}
          {(isMsgsCount)?getMsgsCountBlock(row):null}
        </div>
        {((!noVisActions) && (row.chat_groups_status===1) && (row.chat_groups_type===2))?
        getButtonsVideoChat(row,is64)
        :null
        }
        {getSelectMsgsButton(selectMsgs,is64)}
      </div>;
  }
  else {
    return tx('sm.noData');
  }  
}

export async function getModalGroupEdit(
  typeEdit,
  type,
  currObj,
  currUser,
  refWinModalArr,
  refLoading,
  refCustomWaitWindow,
  refAlertPlus,
  refConfirmPlus,
  refTableContacts,
  setCurrentChat
) {
    //группа/канал - для переводов (склонение - в messages.js через select)
    const kind=(type==='group')?'group':'channel';
    var refPhoto=createRef();
    var headerMode='view';
    if (typeEdit==='add') {
      headerMode='add';
    }
    else if (currUser.id===currObj.chat_groups_creator_id) {
      headerMode='edit';
      typeEdit='edit' 
    }
    const header=tx('aside.groupHeader',{mode:headerMode,kind});
    //Инициализация формы
    var keysInput=['groupName','groupIsPublicPrivate','groupSysname','groupDesc'];  
    var inputsAll=userInputs((typeEdit==='view')?'edit':typeEdit,currObj,keysInput);

    var refBuild=createRef({});    
    var refGroupLink=createRef();
    var refGroupQR=createRef();
    var groupLinkGen=`${window.location.host}/#/${(type==='group')?'g':'c'}/`;
    var getGroupLinkVal=(valIn='')=>{      
      return `${groupLinkGen}${valIn}`;
    }
    inputsAll.groupSysname.readOnly=true;        
    inputsAll.groupSysname.afterCheckValidity=(isOk,thisV,newState)=>{
      if (isOk) {
        refGroupLink.current.style.display = 'flex';
        refGroupQR.current.style.display = 'flex';
        var aDom=refGroupLink.current.querySelector('a');      
        aDom.textContent=getGroupLinkVal(newState.value);
      }
      else {
        refGroupLink.current.style.display = 'none';
        refGroupQR.current.style.display = 'none';  
      }  
    }
    inputsAll.groupSysname.defaultValue=(typeEdit==='add')?(await api.chat.getGroupPrivateHash()):currObj.login;
    inputsAll.groupIsPublicPrivate.afterChange=(thisV)=>{
      var newState={readOnly:(thisV.state.value===0)};
      if (thisV.state.value===0) {
        newState.valPublic=refBuild.current.i.groupSysname.r.current.state.value;
        newState.value=refBuild.current.i.groupSysname.r.current.state.valPrivate;
      }
      else {
        newState.valPrivate=refBuild.current.i.groupSysname.r.current.state.value;
        if (typeof refBuild.current.i.groupSysname.r.current.state?.valPublic==='string') {
          newState.value=refBuild.current.i.groupSysname.r.current.state.valPublic;
        }
        else {
          newState.value='';        
        }  
      }
      refBuild.current.i.groupSysname.r.current.setState(
        newState,
        () => {
          refBuild.current.i.groupSysname.r.current.checkValue(); 
        }
      );
    }
        
    inputsAll.groupDesc.defaultValue=(typeEdit==='add')?'':(await api.chat.getGroupDesc(currObj.id));    

    if ((typeEdit!=='add') && (currUser.id!==currObj?.chat_groups_creator_id)) {
      for (const key in inputsAll) {        
        inputsAll[key].readOnly=true;  
      }
    }
  
    var inputsAllBuild=userInputsBuild(
      inputsAll
    );
    refBuild.current=inputsAllBuild;
    var getGroupLink=(valIn='')=>{      
      var gen=getGroupLinkVal(valIn);
      return <a
        style={{color:'blue',wordBreak: 'break-word'}}
        title={tx('room.copyTitle')} 
        onClick={(e)=>{
          if (e.target.textContent!==groupLinkGen) {
            navigator.clipboard.writeText(`${window.location.protocol}//${e.target.textContent}`)
            .then(() => {
              refAlertPlus.current.handleShow(tx('aside.linkCopied'));
            })
            .catch(err => {
              console.log('Something went wrong', err);
              refAlertPlus.current.handleShow(tx('room.copyFailed'));
            });
          }
        }}
      >{gen}</a>
    }
    var saveGroup=()=>{
      return new Promise((resolve, reject) => {
        var groupTypeNum=(type==='group')?2:3;
        api.chat.setGroup({
          typeAction:typeEdit,
          groupType:groupTypeNum,
          groupId:(typeEdit==='edit')?currObj.chat_groups_id:0,
          groupName:inputsAllBuild.i.groupName.r.current.state.value,
          groupDesc:inputsAllBuild.i.groupDesc.r.current.state.value,
          groupIsPublicPrivate:inputsAllBuild.i.groupIsPublicPrivate.r.current.state.value,
          groupSysname:inputsAllBuild.i.groupSysname.r.current.state.value
        }).then((resAdd)=>{
          if (resAdd?.ok===true) {
            currObj=resAdd.data;
            currObj.group_desc=inputsAllBuild.i.groupDesc.r.current.state.value;//не возвращается в ответе
            var tabViewContactsType=+refTableContacts.current?.state?.tabViewContactsType || 0;              
            if ((typeEdit==='add')) {
              typeEdit='edit';              
              //добавляем в контакты
              refTableContacts.current.state.rowsTrue.unshift({...currObj});
              if ((tabViewContactsType===0) || (tabViewContactsType===groupTypeNum)) {
                var rowsNew=refTableContacts.current.state.rows;
                rowsNew.unshift({...currObj});
                refTableContacts.current.setState({
                  rows:rowsNew
                }); 
              }                                                            
            }
            else {
              const indexS=refTableContacts.current.state.rowsTrue.findIndex((el)=>{
                return (el.chat_groups_id===currObj.chat_groups_id);  
              })
              if (indexS>-1) {
                refTableContacts.current.state.rowsTrue.splice(indexS,1,currObj);
                if ((tabViewContactsType===0) || (tabViewContactsType===groupTypeNum)) {
                  refTableContacts.current.setState((prevState)=>{
                    return {rows:(tabViewContactsType===0)?[...refTableContacts.current.state.rowsTrue]:refTableContacts.current.state.rowsTrue.filter(el=>{return el.chat_groups_type===tabViewContactsType})};
                  }); 
                }
                setCurrentChat(currObj);
              }
            }
            resolve(true);
          }
          else {
            if (typeof resAdd?.err!=='undefined') {
              console.log(resAdd.err);                              
            }
            var errMsg=tx('aside.groupSaveError',{mode:(typeEdit==='edit')?'edit':'add',kind});
            //причина с сервера (например, достигнут лимит групп и каналов)
            refAlertPlus.current.handleShow((typeof resAdd?.err==='string')?`${errMsg}. ${txs(resAdd.err)}`:errMsg);
            resolve(false);
          }
        })
      });  
    }
    const blockGen=()=>{
      const res=[];
      for (const key of keysInput) {
        res.push(<Row><Col>{inputsAllBuild.i[key].v}</Col></Row>)
        if (key==='groupSysname')	{
          res.push(
            <Row ref={refGroupLink} style={{display:'flex'}}>
              <Col>
                {tx('aside.permLink')}: {getGroupLink(inputsAll.groupSysname.defaultValue)} 
              </Col>
            </Row>,
            <Row ref={refGroupQR} style={{display:'flex'}}>
              <Col>
                {tx('aside.qrAdd')}: <BsQrCode
                size={24}
                title={tx('room.showQr')}
                style={{cursor:'pointer'}}
                onClick={()=>{
                  var parModal=document.querySelector('div.fade.groupeEditStage1.modal.show');
                  if (parModal) {
                    parModal.style.visibility='hidden';
                  }
                  refWinModalArr.current.add({
                    size:'sm',
                    modalShow:true,
                    header:tx('aside.qrAddTitle',{kind}),
                    bodyStyle:{padding:0},
                    footerStyle:{display:'none'},
                    handleButtonCancel:(thisWM2)=>{
                      if (parModal) {
                        parModal.style.visibility='visible';
                      }
                      thisWM2.state.delFromMass();
                    },
                    body:
                      <Container fluid>
                        <Row style={{marginBottom:'0.3rem',marginTop:'0.3rem'}}>
                          <Col>
                            <QRCodeSVG 
                              level='H'
                              size={256} 
                              value={`${window.location.protocol}//${getGroupLinkVal(refBuild.current.i.groupSysname.r.current.state.value)}`}                        
                            />
                          </Col>
                        </Row>  
                      </Container>  
                  });    
                }}/>
              </Col>
            </Row>,
          )  
        }
      }
      var getMembersAdmins=(typeMA)=>{
        var typeMAU=typeMA.substring(0, 1).toUpperCase() + typeMA.substring(1);
        //кого добавляем/удаляем: admins | members (для переводов)
        const who=(typeMA==='admins')?'admins':'members';
        var resCheck=inputsAllBuild.check();
        if (!resCheck) {                
          var parModal=document.querySelector('div.fade.groupeEditStage1.modal.show');
          if (parModal) {
            parModal.style.visibility='hidden';
          }
          var getGroupMembers=()=>{
            var refTableAPIusers=createRef();
            var getButUserInfo=(cell,row,refWinModalIn,prevWMnum)=>{
              return <p style={{margin: 0}}>
                {cell}
                <Button 
                  style={{float: 'right',padding: '0 0.3rem'}}
                  onClick={()=>{
                    const parModalIn=document.querySelector(`div.fade.groupeEditStage${prevWMnum}.modal.show`);
                    if (parModalIn) {
                      parModalIn.style.visibility='hidden';
                    }
                    getDataContact(
                      currUser,
                      row,
                      refWinModalIn,
                      (thisWMIn)=>{
                        if (parModalIn) {
                          parModalIn.style.visibility='visible';
                        }
                        thisWMIn.setDefState();
                        //thisWMIn.state.delFromMass();
                      }
                    );
                  }}
                >...</Button>
              </p>
            }
            var getRole=(cell,row)=>{
              if (currObj.chat_groups_creator_id===row.id) {
                return <p style={{color:'green',margin: 0}}>{tx('aside.creator')}</p>
              }
              else if (row.is_chat_groups_admin) {
                return <p style={{color:'orange',margin: 0}}>{tx('aside.admin')}</p>
              }
              return null;
            }
            const refWinModal3=refWinModalArr.current.add({});
            var tableAPIusersObj={
              stateLoadObj:refLoading,
              //tableContainerClass:'allWidth minPadding',
              bodyClasses:'body_row_dblclick',
              tab_id:"ge-tab-users",
              apiMethod:`chat.getGroup${typeMAU}`,
              beforeGetAPI:(thisV,parForAPI,prevProps,page,sizePerPage,filterObj)=>{
                if (typeEdit==='add') {
                  return false;
                }
                parForAPI.groupId=currObj.chat_groups_id;
                return true;
              },
              keyField:'id',
              columns:[
                {dataField:'login',text:tx('olap.colLogin'),headerAttrs: (column, colIndex) => ({ 'width': `150px` }),
                  filter: textFilter({
                    delay: 1000,
                    placeholder: '...',
                  }),
                  formatter:(cell,row)=>{
                    return <>
                      {getButUserInfo(cell,row,refWinModal3,2)}                      
                      {(typeMA==='members')?getRole(cell,row):null}
                    </>
                  }  
                },
                {dataField:'fio',text:tx('olap.colFio'),headerAttrs: (column, colIndex) => ({ 'width': `250px` }),
                  filter: textFilter({
                    delay: 1000,
                    placeholder: '...',
                  }),
                  formatter:(cell,row)=>{
                    return getContactBlock(currUser,row,undefined,true);
                  }                                          
                },
                ...((currObj.is_chat_groups_admin) ? 
                    [{dataField:'group_insdate',text:tx('aside.addedDate'),headerAttrs: (column, colIndex) => ({ 'width': `100px` }),
                      filter: textFilter({
                        delay: 1000,
                        placeholder: '...',
                      }),
                      formatter:(cell,row)=>{
                        return (cell)?(new Date(cell)).toLocaleString(
                          getLangTag(), 
                          {
                            dateStyle: "short",  // формат даты
                            timeStyle: "medium"   // формат времени
                          }
                        ):'';
                      }
                    },
                    {dataField:'chat_groups_status',text:tx('user.status'),headerAttrs: (column, colIndex) => ({ 'width': `200px` }),
                      filter: textFilter({
                        delay: 1000,
                        placeholder: '...',
                      }),
                      formatter:(cell,row)=>{
                        //статусы - ключи aside.adminStatus.N / aside.memberStatus.N
                        const statusKey=`aside.${(typeMA==='admins')?'adminStatus':'memberStatus'}.${cell}`;
                        return (hasKey(statusKey))?tx(statusKey):''
                      }
                    }] 
                    : []
                  )                      
              ],
              addRowTitle:tx('aside.addUser'),
              addRow:(currObj.is_chat_groups_admin)?
                (thisV)=>{
                  var parModal2=document.querySelector('div.fade.groupeEditStage2.modal.show');
                  parModal2.style.visibility='hidden';
                  refLoading.current.handleShow();
                  api.chat[`getGroup${typeMAU}Contacts`](currObj.chat_groups_id).then((resGMC)=>{
                    refLoading.current.handleHide();
                    var rows=[];
                    if ((typeof resGMC==='object') && (Object.keys(resGMC).length>0)) {
                      for (const el of refTableContacts.current.state.rowsTrue) {
                        if  ((el.chat_groups_type===1) && (resGMC.hasOwnProperty(el.id))) {
                          const newRow={...el};
                          newRow.typeAdd=resGMC[el.id];
                          rows.push(newRow);
                        } 
                      }
                    }  
                    /*var rows=[];
                    for (let index = 1; index < 500; index++) {
                      const newRow={...refTableContacts.current.state.rowsTrue[0]};
                      newRow.chat_groups_id=index;
                      newRow.fio+=index;
                      rows.push(newRow);                    
                    }*/
                    const refWinModal4=refWinModalArr.current.add({});
                    var tableAPIusersAddObj={
                      rows,
                      bodyClasses:'body_row_dblclick',
                      tab_id:"ge-tab-users-add",
                      keyField:'chat_groups_id',
                      columns:[
                        {dataField:'login',text:tx('olap.colLogin'),headerAttrs: (column, colIndex) => ({ 'width': `140px` }),
                          filter: textFilter({
                            delay: 1000,
                            placeholder: '...',
                          }),
                          formatter:(cell,row)=>{
                            return getButUserInfo(cell,row,refWinModal4,3)
                          }
                        },
                        {dataField:'fio',text:tx('olap.colFio'),headerAttrs: (column, colIndex) => ({ 'width': `250px` }),
                          filter: textFilter({
                            delay: 1000,
                            placeholder: '...',
                          }),
                          formatter:(cell,row)=>{
                            return getContactBlock(currUser,row,undefined,true);
                          }
                        },
                        {dataField:'typeAdd',text:tx('aside.canAdd'),headerAttrs: (column, colIndex) => ({ 'width': `250px` }),
                          filter: textFilter({
                            delay: 1000,
                            placeholder: '...',
                          }),
                          formatter:(cell,row)=>{
                            if (cell===5) {
                              return tx('aside.add5');
                            }
                            else if (cell===6) {
                              return tx('aside.add6')
                            }
                            else if (cell===7) {
                              return tx('aside.add7')
                            }
                            else if (cell===2) {
                              return tx('aside.add2');
                            }
                            else if (cell===3) {
                              return tx('aside.add3')
                            }
                            else if (cell===4) {
                              return tx('aside.add4',{kind})
                            }
                            else {
                              return tx('aside.yes')
                            }
                          }
                        }
                      ],
                      filterFactory,
                      selectRowProp:{
                        mode: 'checkbox',
                        classes: 'checked',
                        clickToSelect: true,
                        hideSelectColumn: true,
                        clickToEdit:false
                      }
                    };
                    var refTableAPIusersAdd=createRef();

                    var refInputLogin=createRef(),
                        refInputFio=createRef(),
                        refInputEmail=createRef(),
                        refContactsViewAdd=createRef();
                    var userInputsS=userInputs(
                      'add',
                      {},
                      ['login','fio','email']
                    );
                    userInputsS.login.label=userInputsS.login.label.substring(1);
                    userInputsS.login.required=false;
                    userInputsS.fio.label=userInputsS.fio.label.substring(1);
                    userInputsS.fio.required=false;
                    //поиск по части ФИО - символы языка интерфейса (langRules.js fioSearch)
                    userInputsS.fio.patternCustom=getLangRules(getLang()).fioSearch.pattern;
                    userInputsS.fio.patternTxt=tx('user.fioSearchPattern');
                    userInputsS.email.label=userInputsS.email.label.substring(1);
                    userInputsS.email.required=false; 

                    const defActiveKeyAG="contacts";
                    var addUsersHandler=(usersIds,thisWM3)=>{
                      return new Promise((resolve, reject) => {
                        refCustomWaitWindow.current.handleShow();          
                        api.webRtc({
                          type: `chatGroup${typeMAU}Add`,
                          params:{
                            chatGroupsId:currObj.chat_groups_id,
                            usersIds
                          } 
                        }).then((res)=>{
                          refCustomWaitWindow.current.handleHide();
                          if (res?.ok===true) {
                            thisWM3.state.isGetRowsByAPI=true;
                            refAlertPlus.current.handleShow(
                              tx('aside.invitesSent',{n:usersIds.length})
                            );
                            resolve(true);                                                                    
                          }
                          else {
                            console.log(res);                                      
                            refAlertPlus.current.handleShow(
                              tx('aside.addWhoFailed',{who})
                            );
                            resolve(false);
                          }
                        });
                      });  
                    }
                    const refWinModal3=refWinModalArr.current.add({
                      bsPrefix:'groupeEditStage3 modal',
                      modalShow:true,
                      header:tx('aside.addWhoTitle',{who,kind}),
                      nextButtonLabel:tx('common.add'),
                      handleButtonCancel:(thisWM3)=>{
                        if (thisWM3.state?.isGetRowsByAPI===true) {
                          refTableAPIusers.current.getRowsByAPI(
                            undefined,
                            refTableAPIusers.current.state?.paginationOptions?.page,
                            refTableAPIusers.current.state?.paginationOptions?.sizePerPage,
                            refTableAPIusers.current.state?.paginationOptions?.filterObj
                          );
                        }  
                        parModal2.style.visibility='visible';
                        //окно карточки пользователя (refWinModal4) закрывается через setDefState и само из списка окон не удаляется
                        refWinModal4.current?.state?.delFromMass?.();
                        thisWM3.state.delFromMass();
                      },
                      handleButtonNext:(thisWM3)=>{
                        if (thisWM3.state.tabContacts==='contacts') {
                          if ((!Array.isArray(refTableAPIusersAdd.current.state.selectRow)) || (refTableAPIusersAdd.current.state.selectRow.length===0)) {
                            refAlertPlus.current.handleShow(tx('aside.selectContact'));
                          }
                          else {
                            var rowsAdd=refTableAPIusersAdd.current.state.selectRow.map(el=>refTableAPIusersAdd.current.state.rows[el]).filter(el=>el.typeAdd===1);
                            if (rowsAdd.length===0) {
                              return refAlertPlus.current.handleShow(tx('aside.noAddable'));  
                            }
                            var usersIds=rowsAdd.map(el=>el.id);
                            var setResAddUsersHandler=(resAU)=>{
                              //thisWM3.state.handleButtonCancel(thisWM3);
                              if (resAU) {
                                var usersIdsS=new Set(usersIds);
                                var newRows=[];
                                for (const row of refTableAPIusersAdd.current.state.rows) {
                                  var newR=row;
                                  if (usersIdsS.has(newR.id)) {
                                    newR={...newR};
                                    newR.typeAdd=6;  
                                  }
                                  newRows.push(newR);  
                                }
                                refTableAPIusersAdd.current.setState((prevState)=>{
                                  return {
                                    rows:newRows,
                                    selectRow: undefined,
                                    selectRowProp:{...prevState.selectRowProp,...{selected:[]}}  
                                  }
                                })
                              }  
                            }
                            addUsersHandler(usersIds,thisWM3).then(setResAddUsersHandler); 
                          }
                        }
                      },
                      tabContacts:defActiveKeyAG,
                      body:(typeMA==='members')?
                        <Tabs defaultActiveKey={defActiveKeyAG}
                          id="geAddUsers"
                          className="mb-3"
                          onSelect={(k) => {
                            refWinModal3.current.setState({
                              nextButtonDisplay:(k==='contacts')?'block':'none',
                              tabContacts:k,
                              footerStyle:(k==='contacts')?{}:{display:'none'}
                            })
                          }}
                        >
                          <Tab eventKey="contacts" title={tx('contacts')}>
                            <Container fluid>
                              <Row>
                                <Col>
                                  <TableAPI ref={refTableAPIusersAdd} obj={tableAPIusersAddObj}/>
                                </Col>
                              </Row>  
                            </Container>
                          </Tab>
                          <Tab eventKey="other" title={tx('aside.others')}>
                            <Container fluid>
                              <Row>
                                <Col style={{padding:0}}>
                                  <BootstrapInput
                                    ref={refInputLogin}
                                    obj={userInputsS.login}
                                  />
                                </Col>
                                <Col style={{padding:0}}>
                                  <BootstrapInput
                                    ref={refInputFio}
                                    obj={userInputsS.fio}
                                  />
                                </Col>
                                <Col style={{padding:0}}>
                                  <BootstrapInput
                                    ref={refInputEmail}
                                    obj={userInputsS.email}
                                  />
                                </Col>                
                              </Row>
                              <Row style={{marginTop:'0.3rem'}}>
                                <Col>
                                  <Button
                                    onClick={()=>{
                                      if ((refInputLogin.current.checkValue()) && (refInputFio.current.checkValue()) && (refInputEmail.current.checkValue()) 
                                          && ((refInputLogin.current.state.value?.length>0) || (refInputFio.current.state.value?.length>0) || (refInputEmail.current.state.value?.length>0)) 
                                          )
                                      {
                                        refLoading.current.handleShow();
                                        api.chat.searchContactsGroup(
                                          currObj.chat_groups_id,
                                          refInputLogin.current.state.value,
                                          refInputFio.current.state.value, 
                                          refInputEmail.current.state.value,
                                          refContactsViewAdd.current.state?.items.map(el=>el.id) || []//исключаем уже выбранные
                                        ).then((response0)=>{
                                          refLoading.current.handleHide();
                                          if ((Array.isArray(response0)) && (response0.length>0)) {
                                            //если контакт уже существует, то сообщаем
                                            var newRows=[],
                                                info='';                                                  
                                            /*1 - пользователь подтвердил согласие на вступление
                                            2 - ожидает подтверждения согласия пользователя, когда приглашает админ
                                            3 - ожидает подтверждения админа, когда пользователь добавляет сам себя*/
                                            for (const item of response0) {
                                              if (item.is_new) {
                                                newRows.push(item);
                                              }
                                              else {
                                                info+=tx((item.chat_groups_status===2)?'aside.userRequested':((item.chat_groups_status===3)?'aside.userPendingAdmin':'aside.userAdded'),{fio:item.fio,login:item.login})+'\n';
                                              }  
                                            }
                                            if (info!=='') {
                                              refAlertPlus.current.handleShow(info);
                                            }
                                            if (newRows.length>0) {
                                              refContactsViewAdd.current.setState((prevState)=>{
                                                return {items:[...prevState.items,...newRows]}
                                              });
                                            }  
                                          }
                                          else {
                                            refAlertPlus.current.handleShow(
                                              response0?.err || tx('aside.noContactsFound')
                                            );
                                          }
                                        });
                                      }
                                      else if (((refInputLogin.current.state.value?.length || 0)===0) && ((refInputFio.current.state.value?.length || 0)===0) && ((refInputEmail.current.state.value?.length || 0)===0)) {
                                        refAlertPlus.current.handleShow(tx('aside.fillOneField'));
                                      }
                                    }}
                                  >
                                    {tx('sm.find')}
                                  </Button>
                                </Col>
                              </Row>
                              <Row style={{marginTop:'0.3rem'}}>
                                <Col style={{padding:0}}>
                                  <ContactsView ref={refContactsViewAdd}
                                    obj={{
                                      currUser,
                                      offLabelNoData:true,
                                      actions:[
                                        {
                                          label:tx('common.add'),
                                          func:(item,idx,thisCVA)=>{                          
                                            addUsersHandler([item.id],refWinModal3.current).then((resAU)=>{
                                              //thisWM3.state.handleButtonCancel(thisWM3);
                                              if (resAU) {
                                                thisCVA.setState((prevState)=>{
                                                  var newItems=[...prevState.items];
                                                  newItems.splice(idx,1);
                                                  return {items:newItems};
                                                })   
                                              }
                                            });                                           
                                          }
                                        }
                                      ]
                                    }}
                                  />
                                </Col>
                              </Row>                
                            </Container>
                          </Tab>
                        </Tabs>
                        :<Container fluid>
                          <Row>
                            <Col>
                              <TableAPI ref={refTableAPIusersAdd} obj={tableAPIusersAddObj}/>
                            </Col>
                          </Row>  
                        </Container>
                    });
                  });  
                }:undefined,
              deleteRowTitle:tx('aside.delUser'),                
              deleteRow:(currObj.is_chat_groups_admin)?
                (thisV) => {                      
                  if ((!Array.isArray(thisV.state.selectRow)) || (thisV.state.selectRow.length===0)) {
                    refAlertPlus.current.handleShow(tx('aside.selectMember',{kind}));
                  }
                  else {
                    var rowsCheck=thisV.state.selectRow.map(el=>thisV.state.rows[el]);
                    var massErr='';
                    for (const row of rowsCheck) {
                      //проверить что это не организатор/админ
                      if (currObj.chat_groups_creator_id===row.id) {
                        massErr+=tx('aside.cantDelCreator',{kind,fio:row.fio,who})+'\n';                           
                      }
                      else if ((row.is_chat_groups_admin) && (typeMA==='members')) {
                        massErr+=tx('aside.memberIsAdmin',{fio:row.fio})+'\n';
                      }  
                    }
                    if (massErr!=='') {
                      refAlertPlus.current.handleShow(massErr);
                      return false;  
                    }                                                    
                    refLoading.current.handleShow();          
                    api.webRtc({
                      type: `chatGroup${typeMAU}Del`,
                      params:{
                        chatGroupsId:currObj.chat_groups_id,
                        usersIds:rowsCheck.map(el=>el.id)
                      } 
                    }).then((res)=>{
                      refLoading.current.handleHide();
                      if ((typeof res?.msgId==='number') || (res?.ok===true))  {
                        if (typeof res?.msgId==='number') {
                          //могли удалить еще не действующего админа/члена, тогда сообщения нет
                          setChatBroadcastMsg(res);
                        }  
                        thisV.getRowsByAPI(
                          undefined,
                          thisV.state.paginationOptions.page || 1,
                          thisV.state.paginationOptions.sizePerPage,
                          thisV.state.paginationOptions?.filterObj || {}
                        );
                      }
                      else {
                        refAlertPlus.current.handleShow(res?.err || tx('aside.delMemberFailed'));  
                      }
                    });       
                  }
                }:undefined,
              remote:{
                filter: true,
                pagination: true,
                sort: true,
                cellEdit: false
              },
              paginationFactory,
              paginationOptions:{
                paginationSize: 6,
                sizePerPageList: [
                  {text: '10', value: 10},
                  {text: '50', value: 50},
                  {text: '100', value: 100},
                  {text: '250', value: 250},
                  {text: '500', value: 500},
                ]
              },
              filterFactory,
              selectRowProp:{
                mode: 'checkbox',
                classes: 'checked',
                clickToSelect: true,
                hideSelectColumn: true,
                clickToEdit:false
              }
            };
            refWinModalArr.current.add({
              bsPrefix:'groupeEditStage2 modal',
              modalShow:true,
              header:tx('aside.whoOf',{who,kind}),
              handleButtonCancel:(thisWM2)=>{
                if (parModal) {
                  parModal.style.visibility='visible';
                }
                refWinModal3.current.state.delFromMass();
                thisWM2.state.delFromMass();
              },
              nextButtonDisplay:'none',
              bodyStyle:{padding:0},
              body:
                <Container fluid>
                  <Row>
                    <Col>
                      <TableAPI ref={refTableAPIusers} obj={tableAPIusersObj}/>  
                    </Col>
                  </Row>  
                </Container>  
            });
          }
          if (typeEdit==='add') {
            refConfirmPlus.current.handleShow(
              tx('aside.createFirst',{who,kind}),
              (resCP)=>{
                if (resCP) {
                  saveGroup().then((resSG)=>{
                    if (resSG) {
                      getGroupMembers();
                    }
                    else if (parModal) {
                      parModal.style.visibility='visible';
                    }
                  }).catch(()=>{
                    if (parModal) {
                      parModal.style.visibility='visible';
                    }
                  });
                }
                else if (parModal) {
                  parModal.style.visibility='visible';
                }
              }
            );
            return false;  
          }
          else {
            getGroupMembers();
          }                
        }
        else {
          refAlertPlus.current.handleShow(tx('aside.fillFirst',{who}))
        }
      }
      res.push(<Row style={{marginTop: '0.3rem'}}>  
        <Col style={{maxWidth: `21rem`,fontWeight:800}}>{tx('aside.getNotifications')}:</Col>
        <Col>
          <GroupUserSettings 
            keyDB="pwa_push"
            item={currObj}
          />
        </Col>
      </Row>)
      res.push(<Row>
        <Col>
          <Button
            style={{marginTop: '0.3rem'}}
            onClick={()=>{
              getMembersAdmins('admins');
            }}
          >{tx('aside.admins')}</Button>
        </Col>
        <Col>
          <Button
            style={{marginTop: '0.3rem'}}
            onClick={()=>{
              getMembersAdmins('members');    
            }}
          >{tx('vcc.participants')}</Button>
        </Col>
      </Row>)
      return res;
    }
    refWinModalArr.current.add({
        bsPrefix:'groupeEditStage1 modal',
        modalShow:true,
        header,
        bodyStyle:{padding:'0.3rem 0'},
        nextButtonLabel:tx('common.save'),
        handleButtonNext:(thisWM)=>{
          var resCheck=inputsAllBuild.check();
          if (!resCheck) {
            var typeEditBeforeSave=typeEdit;
            saveGroup().then((resSG)=>{
              if (resSG) {
                ///thisWM.state.delFromMass();
                refAlertPlus.current.handleShow((typeEditBeforeSave==='add')?tx('aside.groupCreated',{kind}):tx('aside.changesSaved'));
              }
            })
          }  
        },
        body:
          <Container fluid>
            <Photo 
              ref={refPhoto}
              obj={{
                stateLoadObj:refCustomWaitWindow
              }}
            />            
            <Row>
              <Col>
                <BlockPhotoEdit
                  currObj={currObj}
                  refLoading={refLoading}   
                  refAlertPlus={refAlertPlus}
                  refConfirmPlus={refConfirmPlus}                  
                  refPhoto={refPhoto}
                  getItemsCarousel={()=>{
                    return getItemsCarouselPhotoGroup(currUser,currObj);
                  }}
                  setCurrentChat={setCurrentChat}
                />
              </Col>
              <Col>
                <Container fluid className='bb'>{blockGen()}</Container>
              </Col>
            </Row>                              
          </Container>
    });
              
}

const handleVisibilityChange = async () => {
  var hash=window.location.hash;
  var visContactsThis=(hash.startsWith('#/chat/') || hash==='#/videochatgen') && (document.visibilityState === 'visible');
  var lastMenu=hash.split('/');  
  var groupId=null;
  if (lastMenu.length>1) {
    if (lastMenu[1]==='chat') {
      groupId=+lastMenu[2];  
    }
    lastMenu=lastMenu[1];  
  }
  else {
    lastMenu=null;  
  } 
  if (visContactsThis!==usePwaInstallButton.getState().visContacts) {
    usePwaInstallButton.getState().setVisContactsGroupId(visContactsThis,groupId,lastMenu);
    /*var resSetVis=await api.chat.setVisContacts(visContactsThis,groupId,lastMenu);
    if (resSetVis?.ok===true)
      usePwaInstallButton.getState().setVisContactsGroupId(visContactsThis,groupId,lastMenu);
    else
      console.log('Не выполнен метод api.chat.setVisContacts');*/      
  }
  else if ((groupId!==usePwaInstallButton.getState().groupId) || (lastMenu!==usePwaInstallButton.getState().lastMenu)) {
    usePwaInstallButton.getState().setGroupId(groupId,lastMenu);
    /*var resSetVis=await api.chat.setCurrGroupId(groupId,lastMenu);
    if (resSetVis?.ok===true)
      usePwaInstallButton.getState().setGroupId(groupId,lastMenu);
    else
      console.log('Не выполнен метод api.chat.setCurrGroupId');*/    
  }
};

const Aside = ({ image, sidebarHidden, rtl, toggled, handleToggleSidebar,handleHideSidebar,setIsAuth,userInfo }) => {
  var intl = useIntl();
  var currUser=getAuth();
  //var [menuType, setMenuType] = useState(((currUser?.last_menu==='videochatgen') || (currUser?.last_menu?.startsWith('chat/')))?'videoChat':'home');  
  var [paramGroup, setParamGroup] = useState({contactId:-1});
  var refLoading=useRef(),
      refCustomWaitWindow=useRef(),
      refAlertPlus=useRef(),
      refConfirmPlus=useRef(),
      refWinModal=useRef(),
      refWinModalArr=useRef(),
      refTableContacts=useRef(),
      //окно поиска по сообщениям (ref из WinModalArr.add; null - окно не открыто)
      refSearchMsgsModal=useRef(null),
      //актуальная функция открытия поиска по сообщениям (для обработчика Ctrl+F и кнопки панели контактов)
      refOpenSearchMsgs=useRef(null),
      //синхронизация контактов после переподключения WebSocket
      refSyncContacts=useRef(null);

  const reconnectSeq=useConnectionStore((state)=>state.reconnectSeq);
  const syncedSeq=useRef(reconnectSeq);
      
  var setCurrentChat = useStoreChat((state) => state.setCurrentChat);    
  var clearCurrentChat = useStoreChat((state) => state.clearCurrentChat);
  var menuType = useStoreChat((state) => state.menuType);
  var setMenuType = useStoreChat((state) => state.setMenuType); 

  //Ctrl+F (Cmd+F) в разделе контактов - поиск по сообщениям вместо поиска браузера
  useEffect(() => {
    const onKeyDown=(e)=>{
      if (((!e.ctrlKey) && (!e.metaKey)) || (e.altKey) || (e.shiftKey)) {
        return;
      }
      //e.code не зависит от раскладки, e.key - для клавиатур без code
      if ((e.code!=='KeyF') && (!['f','F','а','А'].includes(e.key))) {
        return;
      }
      if (useStoreChat.getState().menuType!=='videoChat') {
        return;
      }
      if (refOpenSearchMsgs.current?.()===true) {
        e.preventDefault();
      }
    };
    document.addEventListener('keydown',onKeyDown);
    return () => {
      document.removeEventListener('keydown',onKeyDown);
    };
  }, []);

  var refHash=useRef(''); 
  useEffect(() => {
    const newMenuType=((currUser?.last_menu==='videochatgen') || (currUser?.last_menu?.startsWith('chat/')))?'videoChat':'home';
    setMenuType(newMenuType);
    setTableContactsRef(refTableContacts);
    setRefWinModalGlob(refWinModal);
    function handleHashChange() {
      var hash = window.location.hash;
      //почему то срабатывает два раза
      if (refHash.current!==hash) {
        console.log('Текущий хэш:', hash);
        refHash.current=hash;
        var hash2=hash.substring(2);
        currUser.last_menu=hash2;
        if (typeof api.auth?.setLastMenu==='function') {
          api.auth.setLastMenu(hash2);
        }
        const isLink = localStorage.getItem('isLink');
        if (isLink!==null) {
          if (refTableContacts?.current?.props?.obj?.afterLoadRows) {
            localStorage.removeItem('isLink');          
            refTableContacts.current.props.obj.afterLoadRows(refTableContacts.current,refTableContacts.current.state.rowsTrue,isLink);      
          }          
        }        
      }
      handleVisibilityChange();      
    }
    window.addEventListener('hashchange', handleHashChange);
    setCallbackWs('chatBroadcastContactAgreement',(params)=>{                    
      //получаем приглашение от контакта
      if (typeof params?.contact==='object') {
        if (!usePwaInstallButton.getState().visContacts) {
          sendPwaPush(
            params.pwaTitle,
            params.pwaMsg,
            params.pwaActions
          )
        }  
        getContactsAgreement(params.contact);  
      }            
    });    
    setCallbackWs('chatBroadcastGroupMemberAgreement',(params)=>{                    
      //получаем приглашение вступить в группу
      if ((typeof params?.contact==='object') && (typeof params?.group==='object')) {
        //if (!usePwaInstallButton.getState().visContacts) { не подходит, т.к. группы еще не существует
        if ((document.visibilityState !== 'visible') || (useStoreChat.getState().menuType!=='videoChat')) {
          sendPwaPush(
            params.pwaTitle,
            params.pwaMsg,
            params.pwaActions
          )
        }
        getGroupMemberAgreement(params,'member');  
      }            
    });
    setCallbackWs('chatBroadcastGroupAdminAgreement',(params)=>{                    
      //получаем приглашение стать админом группы
      if ((typeof params?.contact==='object') && (typeof params?.group==='object')) {
        if ((!usePwaInstallButton.getState().visContacts) || (usePwaInstallButton.getState().groupId!==params.group?.chat_groups_id)) {
          sendPwaPush(
            params.pwaTitle,
            params.pwaMsg,
            params.pwaActions,
            {groupId:params.group?.chat_groups_id}
          )
        }
        getGroupMemberAgreement(params,'admin');  
      }            
    });
    setCallbackWs('chatBroadcastContactAgreementCallback',(params)=>{
      var tabViewContactsType=+refTableContacts.current?.state?.tabViewContactsType || 0;
      if (typeof params?.userId==='number') {
        //находим и обновляем контакт
        var rowsNew=refTableContacts.current.state.rowsTrue;
        for (const indexS in rowsNew) {
          const index=+indexS;
          const item=rowsNew[index]; 
          if ((item.id===params.userId) && (item.chat_groups_id===params?.chatGroupsId)) {
            if ((item.chat_groups_status===2) && (item.chat_groups_type===1)) {
              var elNew={...item};
              const msgP={fio:item.fio,login:item.login};
              var msg='';
              if (params.agree===1) {
                elNew.chat_groups_status=1;
                elNew.photo=params.photo;
                //приглашение принято только что - пользователь сейчас в сети
                elNew.is_online=true;
                msg=tx('aside.contactAccepted',msgP);
                /*if (elNew.reacts!==null) {
                  //не обновляется без этого/костыль (так устроен компонент, но при этом это наиболее производительный вариант),
                  //т.к. другие варианты предполагают полное пересоздание строки
                  elNew._timestamp=Date.now();  
                }*/
                rowsNew.splice(index,1,elNew);
              }
              else {
                rowsNew.splice(index,1);
                msg=tx((params.agree===3)?'aside.contactRejectedBlocked':'aside.contactRejected',msgP);
              }
              refAlertPlus.current.handleShow(msg);  
              refTableContacts.current.setState({
                rowsTrue:rowsNew,
                rows:(tabViewContactsType!==0)?rowsNew.filter(el=>{return el.chat_groups_type===tabViewContactsType}):[...rowsNew]
              });
              if ((!usePwaInstallButton.getState().visContacts) || (usePwaInstallButton.getState().groupId!==params.chatGroupsId)) {
                sendPwaPush(
                  params.pwaTitle,
                  params.pwaMsg,
                  params.pwaActions,
                  {groupId:params.chatGroupsId}
                )
              }              
            }
            break;  
          }
        }        
      }
    });
    setCallbackWs('chatBroadcastGroupMemberAdminAgreementCallback',(params)=>{
      var tabViewContactsType=+refTableContacts.current?.state?.tabViewContactsType || 0;
      if (typeof params?.groupId==='number') {
        //находим и обновляем группу/канал
        var rowsNew=refTableContacts.current.state.rowsTrue;
        for (const indexS in rowsNew) {
          const index=+indexS;
          const item=rowsNew[index]; 
          if ((item.chat_groups_id===params?.groupId)) {
            if ((item.chat_groups_status===3) && ([2,3].includes(item.chat_groups_type))) {
              var elNew={...item};
              const msgP={kind:(item.chat_groups_type===2)?'group':'channel',name:item.fio};
              var msg='';
              if (params.agree===3) {
                elNew.chat_groups_status=1;
                msg=tx('aside.memberAccepted',msgP);
                rowsNew.splice(index,1,elNew);
              }
              else {
                rowsNew.splice(index,1);
                msg=tx((params.agree===5)?'aside.memberRejectedBlocked':'aside.memberRejected',msgP);
              }
              refAlertPlus.current.handleShow(msg);  
              refTableContacts.current.setState({
                rowsTrue:rowsNew,
                rows:(tabViewContactsType!==0)?rowsNew.filter(el=>{return el.chat_groups_type===tabViewContactsType}):[...rowsNew]
              })              
            }
            break;  
          }
        }        
      }
    });
    const contactDel=(action,params)=>{
      if (typeof params?.chatGroupsId==='number') {
        var tabViewContactsType=+refTableContacts.current?.state?.tabViewContactsType || 0;
        var rowsNew=refTableContacts.current.state.rowsTrue;
        for (const indexS in rowsNew) {
          const index=+indexS;
          const item=rowsNew[index]; 
          if ((item.chat_groups_id===params.chatGroupsId)) {
            var msg='';              
            if (action==='chatBroadcastContactDel') {                        
              const msgP={fio:params.userFio,login:params.userLogin,name:item.fio};
              if (params.chatGroupsType===1) {
                msg=tx((item.chat_groups_status===1)?'push.userDeletedYou':'push.userCanceledRequest',msgP);
              }
              else if (params.chatGroupsType===2) {
                msg=tx('push.userDeletedGroup',msgP);
              }
              else if (params.chatGroupsType===3 ) {
                msg=tx('push.userDeletedChannel',msgP);
              }
            }
            else {
              if (params.typeDel===3) {
                const isGr=(item.chat_groups_type===2),
                      msgP={name:item.fio};
                if ([5,6].includes(item.chat_groups_status)) {
                  msg=tx((isGr)?'push.adminInviteRevokedGroup':'push.adminInviteRevokedChannel',msgP);
                }
                else if (item.chat_groups_status===2) {
                  msg=tx((isGr)?'push.memberInviteRevokedGroup':'push.memberInviteRevokedChannel',msgP);
                }
                else {
                  msg=tx((isGr)?'push.removedYouGroup':'push.removedYouChannel',msgP);
                }  
              }
              else {
                msg=tx('aside.youLeft',{kind:(item.chat_groups_type===2)?'group':'channel'});  
              }
            }
            if ((item.chat_groups_status===6) && (params.chatGroupsType>1)) {
              //если это было приглашение стать админов, когда пользователь уже был членом группы, 
              //то надо просто поменять состояние а не удалять группу
              rowsNew[index]={...rowsNew[index]};
              rowsNew[index].chat_groups_status=1;              
            }
            else { 
              rowsNew.splice(index,1);
            }  
            refAlertPlus.current.handleShow(msg);
            var newState={
              rowsTrue:rowsNew,
              rows:(tabViewContactsType!==0)?rowsNew.filter(el=>{return el.chat_groups_type===tabViewContactsType}):[...rowsNew]
            }
            if ((refTableContacts.current.state.selectRowProp.selected?.length>0) && (refTableContacts.current.state.selectRowProp.selected[0]===item.chat_groups_id)) {
              refTableContacts.current.state.rowsTrue=newState.rowsTrue;
              refTableContacts.current.state.rows=newState.rows;
              setRowTableContacts(undefined,undefined,refTableContacts.current);
            }
            else {  
              refTableContacts.current.setState(newState);
            }                          
            break;  
          }
        }
        if ((params?.pwaTitle) && ((!usePwaInstallButton.getState().visContacts) || (usePwaInstallButton.getState().groupId!==params.chatGroupsId))) {
          sendPwaPush(
            params.pwaTitle,
            params.pwaMsg,
            params.pwaActions,
            {groupId:params.chatGroupsId}
          )
        }
      }
    }      
    setCallbackWs('chatBroadcastContactDel',(params)=>{
      contactDel('chatBroadcastContactDel',params);
    });
    setCallbackWs('chatBroadcastContactPresence',(params)=>{
      //контакт стал онлайн/офлайн (сервер присылает только смену общего состояния по всем его сессиям)
      if ((typeof params?.userId==='number') && (typeof params?.online==='boolean')) {
        applyContactPresence(params.userId,params.online);
      }
    });
    setCallbackWs('chatBroadcastGroupRole',({groupId,isAdmin})=>{
      const store=useStoreChat.getState();
      const updateRole=row=>({...row,is_chat_groups_admin:isAdmin,chat_groups_status:1});
      if (store.currentChat?.chat_groups_id===groupId) {
        store.setCurrentChat(updateRole(store.currentChat));
      }
      refTableContacts.current?.setState(prev=>{
        if (!Array.isArray(prev.rowsTrue)) {
          return null;
        }
        const rowsTrue=prev.rowsTrue.map(row=>(row.chat_groups_id===groupId)?updateRole(row):row);
        const filter=+prev.tabViewContactsType || 0;
        return {rowsTrue,rows:(filter)?rowsTrue.filter(row=>row.chat_groups_type===filter):[...rowsTrue]};
      });
    });
    setCallbackWs('chatBroadcastGroupMemberDel',(params)=>{
      contactDel('chatBroadcastGroupMemberDel',params);  
    });
    setCallbackWs('chatBroadcastMsg',(params)=>{
      setNewMsgContacts(params,refTableContacts);                  
    }) 
        
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      window.removeEventListener('hashchange', handleHashChange);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      //обработчики событий чата держат таблицу контактов - снимаем вместе с глобальными ссылками
      for (const name of [
        'chatBroadcastContactAgreement',
        'chatBroadcastGroupMemberAgreement',
        'chatBroadcastGroupAdminAgreement',
        'chatBroadcastGroupRole',
        'chatBroadcastContactAgreementCallback',
        'chatBroadcastGroupMemberAdminAgreementCallback',
        'chatBroadcastContactDel',
        'chatBroadcastContactPresence',
        'chatBroadcastGroupMemberDel',
        'chatBroadcastMsg'
      ]) {
        delCallbackWs(name);
      }
      if (refTableContactsGlob===refTableContacts) {
        setTableContactsRef(null);
      }
      if (refWinModalGlob===refWinModal) {
        setRefWinModalGlob(null);
      }
      api.chat.setVisContacts(false).then((resSetVis)=>{
        usePwaInstallButton.getState().setVisContacts(false);
      });  
    };
  }, []);

  var exitF=()=>{
      delAuth(false);
      setIsAuth(false);
  }  

  var getContactsAgreement=(contactIn)=>{
    var tabViewContactsType=+refTableContacts.current.state.tabViewContactsType || 0;        
    var contactsNew=[];
    const isContactIn=(typeof contactIn==='object');
    if (isContactIn) {
      contactsNew.push(contactIn);
      refTableContacts.current.setState((prevState)=>{
        return {
          rowsTrue: [contactIn,...prevState.rowsTrue],
          rows: ((tabViewContactsType===0) || (contactIn.chat_groups_type===tabViewContactsType))?[contactIn,...prevState.rows]:[...prevState.rows] // ✅ Иммутабельно
        };
      }); 
    }
    else {
      contactsNew=refTableContacts.current.state?.rowsTrue?.filter((item)=>{
        return ((item.chat_groups_type===1) && (item.chat_groups_status===2) && (item.chat_groups_creator_id!==currUser.id));
      }) || [];  
    }
    if (contactsNew.length>0) {
      var setAgrCallback=(userId,fio,chatGroupsId,agree)=>{
        refLoading.current.handleShow();
        api.webRtc({
          type: 'chatContactAgreement',
          params:{
            userId,
            fio,
            chatGroupsId,
            agree
          } 
        }).then((res)=>{
          refLoading.current.handleHide();
          if (res?.ok===true) {
            var contactsNew2=refTableContacts.current.state.rowsTrue,
                contactIdx=contactsNew2.findIndex(item => 
                  (item.id===userId) && (item.chat_groups_id===chatGroupsId) && (item.chat_groups_status===2) 
                   && (item.chat_groups_type===1) && (item.chat_groups_creator_id!==currUser.id)
                );
            if (contactIdx>-1) {
              if (agree===1) {
                contactsNew2[contactIdx]={...contactsNew2[contactIdx]};
                contactsNew2[contactIdx].chat_groups_status=1;
                //доступность нового контакта (дальше её обновляет chatBroadcastContactPresence)
                if (typeof res?.isOnline==='boolean') {
                  contactsNew2[contactIdx].is_online=res.isOnline;
                }
              }
              else {
                contactsNew2.splice(contactIdx,1);
              }
              refTableContacts.current.setState(
                {
                  rowsTrue:contactsNew2,
                  rows:(tabViewContactsType!==0)?contactsNew2.filter(el=>{return el.chat_groups_type===tabViewContactsType}):[...contactsNew2]
                },
                ()=>{
                  refWinModalCA.current.state.delFromMass();
                  if (!isContactIn) getContactsAgreement();
                }
              );
            }
            else {
              refWinModalCA.current.state.delFromMass();
              if (!isContactIn) getContactsAgreement();
            }                        
          }
          else {
            refAlertPlus.current.handleShow(tx('aside.answerFailed'));
          }
        });
      }

      //выводим окно с подтверждением          
      var refWinModalCA=refWinModalArr.current.add({
        modalShow:true,
        //size:'sm',
        header:tx('aside.confirmAddContacts',{n:contactsNew.length}),
        nextButtonLabel:tx('common.next'),
        bodyStyle:{padding:0},
        body:<ContactsView
          obj={{
            currUser,
            items:contactsNew,
            actions:[
              {
                label:tx('common.add'),
                style:{marginLeft:'0.3rem'},
                func:(item)=>{
                  setAgrCallback(
                    item.id,
                    item.fio,
                    item.chat_groups_id,                  
                    1
                  );
                }
              },
              {
                label:tx('chat.refuse'),
                func:(item)=>{
                  setAgrCallback(
                    item.id,
                    item.fio,
                    item.chat_groups_id,
                    2
                  );
                }
              },
              {
                label:tx('chat.block'),
                func:(item)=>{
                  setAgrCallback(
                    item.id,
                    item.fio,
                    item.chat_groups_id,
                    3
                  );
                }
              }
            ]
          }}
        />,
        footerStyle:{display:'none'}          
      });
    }  
  };

  var getGroupMemberAgreement=async (paramsIn,typeGMA)=>{
    if (typeof typeGMA==='undefined') {
      typeGMA='member';  
    }
    var typeGMAU=typeGMA.substring(0, 1).toUpperCase() + typeGMA.substring(1);
    var tabViewContactsType=+refTableContacts.current.state.tabViewContactsType || 0;
    //во что приглашают (подтверждение вступления): group | groups | channel | channels | groupsChannels
    var  chatGroupsKind='group',
         existG=false,existC=false;
    var contactsNew=[],
        usersDB=false,
        usersMap={};
    var newRowsTrue=refTableContacts.current.state?.rowsTrue;    
    if (typeof paramsIn==='object') {
      const item=paramsIn.group;
      item.invitation=paramsIn.contact;
      contactsNew.push(item);
      let contactIdx;
      if (typeGMA==='admin') {
        //если группа уже существует, и пользователь согласился то надо обновить статус на 6 (ожидание ответа пользователя стать админом)
        contactIdx=refTableContacts.current.state.rowsTrue.findIndex(item => 
          (item.chat_groups_id===paramsIn.group.id) && (item.chat_groups_type>1)
        );
      }
      if ((typeGMA==='member') || (contactIdx===-1)) {
        refTableContacts.current.setState((prevState)=>{
          newRowsTrue=[paramsIn.group,...prevState.rowsTrue];        
          return {
            rowsTrue: newRowsTrue,
            rows: (tabViewContactsType!==0)?newRowsTrue.filter(el=>{return el.chat_groups_type===tabViewContactsType})
              :[...newRowsTrue]
          };
        });
      }
      else if ((typeGMA==='admin') && (contactIdx>-1)) {
        refTableContacts.current.setState((prevState)=>{
          newRowsTrue =[...prevState.rowsTrue];
          newRowsTrue[contactIdx].chat_groups_status=6;
          return {
            rowsTrue: newRowsTrue,
            rows: (tabViewContactsType!==0)?newRowsTrue.filter(el=>{return el.chat_groups_type===tabViewContactsType})
              :[...newRowsTrue]
          };
        });  
      }    
    }
    else {    
      for (const item of (newRowsTrue || [])) {
        if (item.chat_groups_type===1) {
          usersMap[item.id]=item;  
        }
      }      
      for (const item of (newRowsTrue || [])) {
        const fT=(([2,3].includes(item.chat_groups_type)) && ([2,5,6].includes(item.chat_groups_status)));
        if (fT) {
          const itemNew={...item};
          let isAdd=false;
          if (usersMap.hasOwnProperty(itemNew.email)) {
            itemNew.invitation={...usersMap[itemNew.email]};
            isAdd=true;
          }
          else {
            if (usersDB===false) {
              usersDB=await api.chat.getUsersInvitation();
            }
            if (usersDB.hasOwnProperty(itemNew.email)) {
              itemNew.invitation=usersDB[itemNew.email];
              isAdd=true;
            }
          }
          if (isAdd) {
            contactsNew.push(itemNew);
          }
          if ([5,6].includes(item.chat_groups_status)) {
            //предложение стать админом показываем всегда одно
            typeGMA='admin';  
            typeGMAU='Admin';
            break;
          }          
        }  
      }
    }  
        
    if (contactsNew.length>0) {
      for (const item of contactsNew) {
        if (item.chat_groups_type===2) {
          existG=true;
        }
        else if (item.chat_groups_type===3) {
          existC=true;
        }
      }
      if (existG && existC) {
        chatGroupsKind='groupsChannels'
      }
      else if ((existG) && (contactsNew.length>1)) {
        chatGroupsKind='groups'
      }
      else if ((existC) && (contactsNew.length===1)) {
        chatGroupsKind='channel'
      }
      else if ((existC) && (contactsNew.length>1)) {
        chatGroupsKind='channels'
      }      
      var setAgrCallback=(chatGroupsId,agree)=>{
        refLoading.current.handleShow();
        api.webRtc({
          type: `chatGroup${typeGMAU}Agreement`,
          params:{
            chatGroupsId,
            agree
          } 
        }).then((res)=>{
          refLoading.current.handleHide();
          if ((res?.ok===true) || ((typeof res?.msgId==='number') && (typeGMA==='admin'))) {
            var contactsNew2=refTableContacts.current.state.rowsTrue,
                contactIdx=contactsNew2.findIndex(item => 
                  (item.chat_groups_id===chatGroupsId) && 
                  (((item.chat_groups_status===2) && (typeGMA==='member'))
                   || ([5,6].includes(item.chat_groups_status) && (typeGMA==='admin'))
                   /*пользователя приглашают стать админом: 
                   1) был членом группы до приглашения: если согласился, то отображаем сообщение об этом если группа активна или просто уведомляем о новом сообщении и меняем статус на 1
                   2) если не член группы до приглашения стать админом:
                     - если согласился, отображаем сообщение, меняем состояние с на 1
                     - если не согласился, удаляем группу*/
                  )
                   && (item.chat_groups_type>1)
                );
            if (contactIdx>-1) {
              if ((agree===1) || ((typeGMA==='admin') && (contactsNew2[contactIdx].chat_groups_status===6))) {
                contactsNew2[contactIdx]={...contactsNew2[contactIdx]};
                contactsNew2[contactIdx].chat_groups_status=1;
                if (typeGMA==='admin') {
                  contactsNew2[contactIdx].is_chat_groups_admin=(agree===1);
                  if (useStoreChat.getState().currentChat?.chat_groups_id===chatGroupsId) {
                    setCurrentChat(contactsNew2[contactIdx]);
                  }
                }
              }
              else if ((agree!==1) && ((typeGMA==='member') || ((typeGMA==='admin') && (contactsNew2[contactIdx].chat_groups_status===5)))) {
                contactsNew2.splice(contactIdx,1);
              }
              refTableContacts.current.setState(
                {
                  rowsTrue:contactsNew2,
                  rows:(tabViewContactsType!==0)?contactsNew2.filter(el=>{return el.chat_groups_type===tabViewContactsType}):[...contactsNew2]
                },
                ()=>{
                  if ((agree===1) && (typeof res?.msgId==='number') && (typeGMA==='admin')) {
                    setChatBroadcastMsg(res);
                  }
                  refWinModalGMA.current.state.delFromMass();
                  getGroupMemberAgreement();
                }
              );
            }
            else {
              refWinModalGMA.current.state.delFromMass();
              getGroupMemberAgreement();
            }                        
          }
          else {
            console.log(res);            
            refAlertPlus.current.handleShow(tx('aside.answerFailed'));
          }
        });
      }
      
      var tableGMA={
        stateLoadObj:refLoading,
        rows:contactsNew,
        //tableContainerClass:'allWidth minPadding',
        bodyClasses:'body_row_dblclick',
        tab_id:"tab-GroupMemberAgreement",
        keyField:'id',
        columns:[
          {dataField:'invitation',text:'',headerAttrs: (column, colIndex) => ({ 'width': `auto`}),headerStyle:{display: 'none'},
            formatter:(cell,row)=>{
              return <>
                <div style={{marginBottom:'0.3rem',lineHeight: '2.5'}}>{tx('aside.userWord')+' '}
                  {getContactBlock(currUser,row.invitation,refWinModal,true,'clickInfo')}
                  {` ${tx((typeGMA==='member')?'aside.wantsAddYou':'aside.wantsMakeAdmin')} `}
                  {getGroupBlock(
                    currUser,
                    row,
                    refWinModal,
                    true,
                    'clickInfo',
                    refWinModalArr,
                    refLoading,
                    refCustomWaitWindow,
                    refAlertPlus,
                    refConfirmPlus,
                    refTableContacts,
                    setCurrentChat
                  )}
                </div>
                <div style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  gap: '0.5rem',
                  justifyContent: 'center'
                }}>
                  <Button onClick={() => setAgrCallback(row.chat_groups_id, 1)}>{tx('vc.accept')}</Button>
                  <Button onClick={() => setAgrCallback(row.chat_groups_id, 2)}>{tx('chat.refuse')}</Button>
                  <ButtonGroup>
                    <DropdownButton as={ButtonGroup} title={tx('aside.blockBtn')} id="bg-nested-dropdown">
                      <Dropdown.Item eventKey="3" onClick={() => setAgrCallback(row.chat_groups_id, 3)}>{tx('aside.blockUserGroup')}</Dropdown.Item>
                      <Dropdown.Item eventKey="4" onClick={() => setAgrCallback(row.chat_groups_id, 4)}>{tx('aside.blockUser')}</Dropdown.Item>
                      <Dropdown.Item eventKey="5" onClick={() => setAgrCallback(row.chat_groups_id, 5)}>{tx('aside.blockGroup')}</Dropdown.Item>
                    </DropdownButton>
                  </ButtonGroup>
                </div>
              </>
            }  
          }                     
        ]
      };
      //выводим окно с подтверждением      
      var refWinModalGMA=refWinModalArr.current.add({
        modalShow:true,
        //size:'sm',
        header:(typeGMA==='member')?
          tx('aside.joinConfirm',{kind:chatGroupsKind})
          :tx('push.adminConfirm'),
        bodyStyle:{padding:0},
        body:<Container fluid>
          <style>{`
            table#tab-GroupMemberAgreement {
              border: none;
              td {
                padding: 0;
                border: none;               /* убираем все границы */
                border-bottom: 1px solid #dee2e6; /* оставляем только нижнюю */
              }
            }    
          `}</style>
          <Row>
            <Col>
              <TableAPI obj={tableGMA}/>
            </Col>
          </Row>
        </Container>,
        footerStyle:{display:'none'}          
      });
    }  
  };

  var setRowTableContacts=(rowIndex,row,thisV)=>{
    thisV.setState((prevState) => ({
      selectRow: rowIndex,
      selectRowProp:{...prevState.selectRowProp,...{selected:(rowIndex!==undefined)?[row[thisV.props.obj.keyField]]:[]}}
    }));
    //делаем видимыми кнопки удалить/редактировать в зависимости от выбора
    if ((rowIndex!==undefined) && 
        (((row.chat_groups_type===1) && ((row.chat_groups_status===1) || ((row.chat_groups_status===2) && (row.chat_groups_creator_id===currUser.id)))) 
         || ([2,3].includes(row.chat_groups_type))
        )
       )  
    {
      thisV.refActions.current.del.style.display = 'inline-block';
      //подсказка кнопки: удалить контакт/группу/канал или покинуть группу/канал (не создатель)
      const delKind=(row.chat_groups_type===2)?'group':((row.chat_groups_type===3)?'channel':'contact');
      var delTxt=tx('aside.delTitle',{action:((row.chat_groups_type!==1) && (row.chat_groups_creator_id!==currUser.id))?'leave':'delete',kind:delKind});
      thisV.refActions.current.del.querySelector('a').setAttribute('title',delTxt);
      //thisV.refActions.current.del.style.visibility = 'visible';
    }
    else {
      thisV.refActions.current.del.style.display = 'none';
      //thisV.refActions.current.del.style.visibility = 'hidden';
    }
    if ((rowIndex!==undefined) && ([2,3].includes(row.chat_groups_type)) && ((row.chat_groups_creator_id===currUser.id)  || (row.is_chat_groups_admin))) 
    {
      thisV.refActions.current.edit.style.display = 'inline-block';
      //thisV.refActions.current.edit.style.visibility = 'visible';
    }
    else {
      thisV.refActions.current.edit.style.display = 'none';
      //thisV.refActions.current.edit.style.visibility = 'hidden';
    }

    /*if (row.chat_groups_id===null) {
      const res=await api.chat.setGroup({contactId:row.id});
      if (res.length===0) {
        alert('Не удалось получить идентификатор группы');
        return false;
      }
      thisV.state.rows[rowIndex].chat_groups_id=res[0].id;
    } предполагалось что возможно будет корпоративная версия в которой будут сразу все контакты, не вижу смысла*/
    if ((rowIndex!==undefined) && (row.chat_groups_status===1)) {
      setCurrentChat(row);
      window.location.hash=`chat/${row.chat_groups_id}`;
    }
    else if ((rowIndex!==undefined) && (row.chat_groups_status===2) && (row.chat_groups_type===1) && (row.chat_groups_creator_id!==currUser.id)) {
      getContactsAgreement();   
    }
    else /*if (rowIndex===undefined)*/ {
      clearCurrentChat();
      window.location.hash=`videochatgen`;
    }
  }

  //выбор контакта по id чата/группы (см. selectContactByGroupId)
  selectContactGlob=(groupId)=>{
    //открываем раздел с контактами (чаты), если пользователь был в другом разделе меню
    if (useStoreChat.getState().menuType!=='videoChat') {
      setMenuType('videoChat');
    }
    const thisV=refTableContacts.current;
    const rowsTrue=thisV?.state?.rowsTrue;
    if ((!thisV) || (!Array.isArray(rowsTrue)) || (rowsTrue.length===0)) {
      //список контактов ещё не загружен - контакт выберется по адресу после загрузки (afterLoadRows)
      window.location.hash=`chat/${groupId}`;
      return false;
    }
    //уже активен
    if ((useStoreChat.getState().currentChat?.chat_groups_id===groupId) && (window.location.hash===`#/chat/${groupId}`)) {
      return true;
    }
    const rows=thisV.state.rows || [];
    let rowIndex=rows.findIndex(el=>el.chat_groups_id===groupId);
    //контакт может быть скрыт фильтром списка (вкладка/поиск) - берём из полного списка, чат всё равно откроется
    const row=(rowIndex>-1)?rows[rowIndex]:rowsTrue.find(el=>el.chat_groups_id===groupId);
    if ((!row) || (row.chat_groups_status!==1)) {
      return false;
    }
    if (rowIndex===-1) {
      rowIndex=rowsTrue.indexOf(row);
    }
    setRowTableContacts(rowIndex,row,thisV);
    return true;
  };

  //поиск по контактам: пока в поле есть текст, оно остаётся видимым -
  //иначе скрытый фильтр незаметно прячет контакты (так было, когда браузер вписывал в это поле сохранённый логин)
  const showContactsSearchIfFilled=()=>{
    const label=document.querySelector('table#aside-contacts th label.filter-label'),
          input=label?.querySelector('input');
    if ((!label) || (!input) || (input.value.trim()==='') || (label.style.display!=='none')) {
      return;
    }
    label.style.display='';
    const divTable=label.closest('div.react-bootstrap-table'),
          ul=divTable?.querySelector('ul.ul_cons.top-level'),
          button=divTable?.querySelector('.react-bootstrap-table-but-searche');
    if (button) {
      button.hidden=true;
    }
    if (ul) {
      ul.hidden=true;
    }
  }

  //поиск по сообщениям (Ctrl+F в разделе контактов или кнопка на панели контактов)
  //true - окно открыто (или фокус переведён в уже открытое), false - не открываем (остаётся поиск браузера)
  const openSearchMsgs=()=>{
    if (refSearchMsgsModal.current!==null) {
      //окно уже открыто - фокус в поле ввода текста
      const input=document.getElementById(searchMsgsInputId);
      input?.focus();
      input?.select();
      return true;
    }
    //поверх развёрнутого окна звонка и других окон не открываем
    if ((document.querySelector('.vcw-overlay:not(.vcw-min)')) || (document.querySelector('.modal.show'))) {
      return false;
    }
    const thisT=refTableContacts.current,
          rowsTrue=thisT?.state?.rowsTrue;
    if (!Array.isArray(rowsTrue)) {
      refAlertPlus.current.handleShow(tx('aside.contactsNotLoaded'));
      return true;
    }
    //где искать - чаты бокового меню, которые можно открыть (на подтверждении - нет)
    const rows=rowsTrue.filter(el=>(el.chat_groups_status===1));
    if (rows.length===0) {
      refAlertPlus.current.handleShow(tx('aside.noChatsToSearch'));
      return true;
    }
    //по умолчанию ищем в выбранном в боковом меню контакте/группе/канале
    const selected=thisT.state.selectRowProp?.selected;
    let selectedId=((Array.isArray(selected)) && (selected.length>0))?selected[0]:undefined;
    if (selectedId===undefined) {
      //выбор в списке сбрасывается при смене вкладки (Контакты/Группы/Каналы) - берём открытый чат
      const currentChat=useStoreChat.getState().currentChat;
      if ((currentChat) && (window.location.hash===`#/chat/${currentChat.chat_groups_id}`)) {
        selectedId=currentChat.chat_groups_id;
      }
    }
    const defaultGroupId=(rows.some(el=>(el.chat_groups_id===selectedId)))?selectedId:undefined;
    const closeSearchMsgs=()=>{
      const refWM=refSearchMsgsModal.current;
      refSearchMsgsModal.current=null;
      refWM?.current?.state?.delFromMass?.();
    }
    refSearchMsgsModal.current=refWinModalArr.current.add({
      modalShow:true,
      header:tx('aside.searchMsgs'),
      size:'xl',
      //компактные шапка и подвал окна (стили в SearchMsgs)
      className:'search-msgs-modal',
      bodyStyle:{padding:'0.3rem'},
      nextButtonDisplay:'none',
      handleButtonCancel:()=>{
        closeSearchMsgs();
      },
      body:<SearchMsgs obj={{
        rows,
        defaultGroupId,
        refAlertPlus,
        formatterContact:(row)=>{
          return (row.chat_groups_type===1)?
            getContactBlock(currUser,row,undefined,true)
            :getGroupBlock(currUser,row,undefined,true);
        },
        //клик по найденному сообщению - открываем его чат и прокручиваем к нему
        onOpenMsg:(row)=>{
          closeSearchMsgs();
          //на смартфоне боковое меню закрываем, иначе чат не виден
          handleToggleSidebar(false);
          showChatMsg(row.chat_groups_id,row.id);
          if (!selectContactByGroupId(row.chat_groups_id)) {
            refAlertPlus.current.handleShow(tx('aside.chatUnavailable'));
          }
        }
      }}/>
    });
    return true;
  }
  //Автоматическая синхронизация списка контактов, групп, каналов, непрочитанных и статусов после переподключения
  refSyncContacts.current=async ()=>{
    const thisT=refTableContacts.current;
    if ((!thisT) || (thisT._unmounted) || (typeof api.chat?.getContacts!=='function')) {
      return;
    }
    contactsPresenceDuringLoad.clear();
    let res;
    try {
      res=await api.chat.getContacts({});
    } catch (err) {
      console.error('Ошибка синхронизации контактов после переподключения:',err);
      return;
    }
    if ((!Array.isArray(res)) || (refTableContacts.current!==thisT) || (thisT._unmounted)
        || (useConnectionStore.getState().reconnectSeq!==reconnectSeq)) {
      return;
    }
    for (const el of res) {
      if ((el.chat_groups_type===1) && (el.chat_groups_status===1) && (contactsPresenceDuringLoad.has(el.id))) {
        el.is_online=contactsPresenceDuringLoad.get(el.id);
      }
    }
    const curTable=refTableContacts.current;
    const hadRows=(Array.isArray(curTable.state?.rowsTrue)) && (curTable.state.rowsTrue.length>0);
    curTable.setState((prevState)=>{
      const tabViewContactsType=+prevState?.tabViewContactsType || 0;
      const rows=(tabViewContactsType===0)?[...res]:res.filter(el=>(el.chat_groups_type===tabViewContactsType));
      const prevSelected=prevState.selectRowProp?.selected?.[0];
      let selectRow=undefined,
          selected=[];
      if (prevSelected!==undefined) {
        const idx=rows.findIndex(el=>el.chat_groups_id===prevSelected);
        if (idx>-1) {
          selectRow=idx;
          selected=[prevSelected];
        }
      }
      return {
        rowsTrue:[...res],
        rows,
        selectRow,
        selectRowProp:(prevState.selectRowProp)?{...prevState.selectRowProp,selected}:prevState.selectRowProp
      };
    },()=>{
      const curStore=useStoreChat.getState();
      if (curStore.currentChat) {
        const updated=res.find(el=>el.chat_groups_id===curStore.currentChat.chat_groups_id);
        if ([1,6].includes(updated?.chat_groups_status)) {
          curStore.setCurrentChat(updated);
        }
        else {
          clearCurrentChat();
          if (window.location.hash==='#/chat/'+curStore.currentChat.chat_groups_id) {
            setRowTableContacts(undefined,undefined,curTable);
          }
        }
      }
      else if ((!hadRows) && (window.location.hash.startsWith('#/chat/'))) {
        //После офлайн-загрузки PWA выбираем открытый по хэшу чат
        const gid=+window.location.hash.substring('#/chat/'.length);
        if ((!isNaN(gid)) && (gid>0)) {
          const idx=res.findIndex(el=>el.chat_groups_id===gid);
          if (idx>-1) {
            setRowTableContacts(idx,res[idx],curTable);
          }
        }
      }
      getContactsAgreement();
      getGroupMemberAgreement();
    });
  };

  useEffect(()=>{
    if (syncedSeq.current!==reconnectSeq) {
      syncedSeq.current=reconnectSeq;
      refSyncContacts.current?.();
    }
  },[reconnectSeq]);

  refOpenSearchMsgs.current=openSearchMsgs;

  var tableAPIObj={
    stateLoadObj:refLoading,
    tableContainerClass:'allWidth minPadding',
    bodyClasses:'body_row_dblclick',
    tab_id:"aside-contacts",
    apiMethod:'chat.getContacts',
    parChealdID:"contactId",
    paramGroup,    
    keyField:'chat_groups_id',
    columns:[
      {dataField:'fio',text:'',headerAttrs: (column, colIndex) => ({ 'width': `auto`}),headerStyle:{height: '2.6rem'},
        title:(cell,row)=>(hasContactPresence(row))?tx((row.is_online)?'aside.online':'aside.offline'):undefined,
        filter: textFilter({
          delay: 1000,
          placeholder: '...',
          //фильтр применён (в т.ч. текстом, который вписал не пользователь) - показываем поле поиска;
          //возвращаем undefined - фильтрация стандартная
          onFilter:(filterVal)=>{
            if ((typeof filterVal==='string') && (filterVal.trim()!=='')) {
              setTimeout(showContactsSearchIfFilled,0);
            }
          }
        }),
        formatter:(cell, row)=> {
          return (row.chat_groups_type===1)?
            getContactBlock(
              currUser,
              row,
              undefined,
              undefined,
              undefined,
              true
            ):
            getGroupBlock(
              currUser,
              row,
              undefined,
              false,
              undefined,
              refWinModalArr,
              refLoading,
              refCustomWaitWindow,
              refAlertPlus,
              refConfirmPlus,
              refTableContacts,
              setCurrentChat,
              true
            );                 
        }
      }
    ], 
    rowStyle:(row, rowIndex) => {
      const style = {};
      if ((row.chat_groups_type===1) && (row.chat_groups_status===2)) {
        style.backgroundColor = '#00BFFF';
      }
      return style;
    },
    rowClasses:(row)=>(hasContactPresence(row))?((row.is_online)?'contact-online':'contact-offline'):undefined,
    //события доступности учитываем только пришедшие во время загрузки (более ранние уже есть в ответе chat.getContacts)
    beforeGetAPI:()=>{
      contactsPresenceDuringLoad.clear();
      return true;
    },
    beforeSetRes:(res)=>{
      if (Array.isArray(res)) {
        for (const el of res) {
          if ((el.chat_groups_type===1) && (el.chat_groups_status===1) && (contactsPresenceDuringLoad.has(el.id))) {
            el.is_online=contactsPresenceDuringLoad.get(el.id);
          }
        }
      }
      return res;
    },
    //действия панели таблицы
    addRowTitle:tx('aside.addContact'),
    addRow:(thisV) => {
      var refInputLogin=createRef(),
          refInputFio=createRef(),
          refInputEmail=createRef(),
          refContactsViewAdd=createRef();
      var userInputsS=userInputs(
        'add',
        {},
        ['login','fio','email']
      );
      userInputsS.login.label=userInputsS.login.label.substring(1);
      userInputsS.login.required=false;
      userInputsS.fio.label=userInputsS.fio.label.substring(1);
      userInputsS.fio.required=false;
      //поиск по части ФИО - символы языка интерфейса (langRules.js fioSearch)
      userInputsS.fio.patternCustom=getLangRules(getLang()).fioSearch.pattern;
      userInputsS.fio.patternTxt=tx('user.fioSearchPattern');
      userInputsS.email.label=userInputsS.email.label.substring(1);
      userInputsS.email.required=false;

      var refInputGroupName={
        2:createRef(),
        3:createRef()
      };  
      var refInputGroupSysname={
        2:createRef(),
        3:createRef()
      };
      var refContactsViewAddGroup={
        2:createRef(),
        3:createRef()
      };
      var groupInputsS=userInputs(
        'add',
        {},
        ['groupName','groupSysname']
      );
      groupInputsS.groupName.label=groupInputsS.groupName.label.substring(1);
      groupInputsS.groupName.required=false;
      groupInputsS.groupSysname.label=groupInputsS.groupSysname.label.substring(1);
      groupInputsS.groupSysname.required=false;
      var tabViewContactsType=+refTableContacts.current?.state?.tabViewContactsType || 0;
      var getHeader=(tabViewContactsTypeIn)=>{
        return tx('aside.searchHeader',{kind:(tabViewContactsTypeIn===2)?'groups':((tabViewContactsTypeIn===3)?'channels':'contacts')});
      }
      var handleGroupSearch=(typeGroupIn)=>{
        if ((refInputGroupName[typeGroupIn].current.checkValue()) && (refInputGroupSysname[typeGroupIn].current.checkValue()) 
            && ((refInputGroupName[typeGroupIn].current.state.value?.length>0) || (refInputGroupSysname[typeGroupIn].current.state.value?.length>0))
           )
        {
          refLoading.current.handleShow();
          api.chat.searchGroups(
            refInputGroupSysname[typeGroupIn].current.state.value,            
            refInputGroupName[typeGroupIn].current.state.value,
            refContactsViewAddGroup[typeGroupIn].current.state?.items.map(el=>el.id) || [],//исключаем уже выбранные
            typeGroupIn
          ).then((response0)=>{
            refLoading.current.handleHide();
            if ((Array.isArray(response0)) && (response0.length>0)) {              
              refContactsViewAddGroup[typeGroupIn].current.setState((prevState)=>{
                return {items:[...prevState.items,...response0]}
              });
            }
            else {
              refAlertPlus.current.handleShow(
                response0?.err || tx('sm.nothing')
              );
            }
          });                          
        }
        else if (((refInputGroupName[typeGroupIn].current.state.value?.length || 0)===0) && ((refInputGroupSysname[typeGroupIn].current.state.value?.length || 0)===0)) {
          refAlertPlus.current.handleShow(tx('aside.fillOneField'));
        }
      }
      var getContactsViewGroup=(typeGroupIn)=>{
        const groupKind=(typeGroupIn===2)?'group':'channel';
        return <ContactsView ref={refContactsViewAddGroup[typeGroupIn]}
          obj={{
            currUser,
            offLabelNoData:true,
            isGroup:true,
            actions:[
              {
                label:tx('common.add'),
                func:(item,idx,thisCVA)=>{                          
                  refLoading.current.handleShow();
                  api.webRtc({
                    type: 'chatGroupMembersAdd',//`chatGroup${typeMAU}Add`,
                    params:{
                      chatGroupsId:item.id,
                      usersIds:[currUser.id],
                      sysname:item.login
                    } 
                  }).then((res)=>{
                    refLoading.current.handleHide();
                    if (res?.ok===true) {
                      if (res?.ok===true) {
                        var contactsNew=thisV.state.rowsTrue;
                        contactsNew.push({
                          id:item.id,
                          login:item.login,
                          fio:item.fio,
                          email:null,
                          phone:item.phone,
                          chat_groups_id:item.id,
                          chat_groups_type:typeGroupIn,
                          chat_groups_status:((typeGroupIn===3) && (parseInt(item.phone)===1))?1:3,//если публичный канал, то статус сразу 1
                          chat_groups_creator_id:item.chat_groups_creator_id,
                          group_insdate:item.group_insdate,
                          is_chat_groups_admin:false,
                          photo:item.photo
                        });
                        thisCVA.setState((prevState)=>{
                          return {items:prevState.items.filter((itemF,idxF)=>{
                            return (idxF!==idx);
                          })};
                        });
                        var tabViewContactsType=+refTableContacts.current.state?.tabViewContactsType || 0;                                    
                        thisV.setState({
                          rowsTrue:contactsNew,
                          rows:(tabViewContactsType!==0)?contactsNew.filter(el=>{return el.chat_groups_type===tabViewContactsType}):[...contactsNew]
                        });
                      }
                      if (Array.isArray(res?.exists)) {
                        var msgE=tx('aside.groupAlreadyAdded',{kind:groupKind});
                        refAlertPlus.current.handleShow(msgE);
                      }
                      refWinModal.current.setDefState();  
                    }
                    else {
                      refAlertPlus.current.handleShow(res?.err || tx('aside.requestFailed'));  
                    }
                  }).catch(()=>{
                    refLoading.current?.handleHide();
                    refAlertPlus.current?.handleShow(tx('aside.requestFailed'));
                  });                                        
                }
              }
            ]
          }}
        />
      };  
      refWinModal.current.setState({
        modalShow:true,
        //size:'sm',
        header:getHeader(tabViewContactsType),
        nextButtonDisplay:'none',
        //bodyStyle:{paddingLeft: '2rem'},
        footerStyle:{display:'none'},
        body:
          <Tabs defaultActiveKey={(tabViewContactsType<=1)?'1':String(tabViewContactsType)}
                id="ls_tab"
                onSelect={(k) => {
                  var curVal=+k;
                  refWinModal.current.setState({
                    tabContacts:curVal,
                    header:getHeader(curVal)
                  })
                }}
          >
            <Tab eventKey="1" title={tx('contacts')}>
              <Container fluid>
                <Row>
                  <Col style={{padding:0}}>
                    <BootstrapInput
                      ref={refInputLogin}
                      obj={userInputsS.login}
                    />
                  </Col>
                  <Col style={{padding:0}}>
                    <BootstrapInput
                      ref={refInputFio}
                      obj={userInputsS.fio}
                    />
                  </Col>
                  <Col style={{padding:0}}>
                    <BootstrapInput
                      ref={refInputEmail}
                      obj={userInputsS.email}
                    />
                  </Col>                
                </Row>
                <Row style={{marginTop:'0.3rem'}}>
                  <Col>
                    <Button
                      onClick={()=>{
                        if ((refInputLogin.current.checkValue()) && (refInputFio.current.checkValue()) && (refInputEmail.current.checkValue()) 
                            && ((refInputLogin.current.state.value?.length>0) || (refInputFio.current.state.value?.length>0) || (refInputEmail.current.state.value?.length>0)) 
                            )
                        {
                          refLoading.current.handleShow();
                          api.chat.searchContacts(
                            refInputLogin.current.state.value,
                            refInputFio.current.state.value, 
                            refInputEmail.current.state.value,
                            refContactsViewAdd.current.state?.items.map(el=>el.id) || []//исключаем уже выбранные
                          ).then((response0)=>{
                            refLoading.current.handleHide();
                            if ((Array.isArray(response0)) && (response0.length>0)) {
                              //если контакт уже существует, то сообщаем
                              var newRows=[],
                                  info='';
                              for (const item of response0) {
                                if (item.is_new) {
                                  newRows.push(item);
                                }
                                else {
                                  info+=tx((item.chat_groups_status===2)?'aside.userRequested':'aside.userInContacts',{fio:item.fio,login:item.login})+'\n';
                                }  
                              }
                              if (info!=='') {
                                refAlertPlus.current.handleShow(info);
                              }
                              if (newRows.length>0) {
                                refContactsViewAdd.current.setState((prevState)=>{
                                  return {items:[...prevState.items,...newRows]}
                                });
                              }  
                            }
                            else {
                              refAlertPlus.current.handleShow(
                                response0?.err || tx('aside.noContactsFound')
                              );
                            }
                          });
                        }
                        else if (((refInputLogin.current.state.value?.length || 0)===0) && ((refInputFio.current.state.value?.length || 0)===0) && ((refInputEmail.current.state.value?.length || 0)===0)) {
                          refAlertPlus.current.handleShow(tx('aside.fillOneField'));
                        }
                      }}
                    >
                      {tx('sm.find')}
                    </Button>
                  </Col>
                </Row>
                <Row style={{marginTop:'0.3rem'}}>
                  <Col style={{padding:0}}>
                    <ContactsView ref={refContactsViewAdd}
                      obj={{
                        currUser,
                        offLabelNoData:true,
                        actions:[
                          {
                            label:tx('common.add'),
                            func:(item,idx,thisCVA)=>{                          
                              refLoading.current.handleShow();
                              api.webRtc({
                                type: 'chatContactAdd',
                                params:{
                                  usersIds:[item.id]
                                } 
                              }).then((res)=>{
                                refLoading.current.handleHide();
                                if ((res?.ok===true) || (Array.isArray(res?.exists))) {
                                  if (res?.ok===true) {
                                    var contactsNew=thisV.state.rowsTrue;
                                    for (const item of res.users) {
                                      contactsNew.push({
                                        id:item.id,
                                        login:item.login,
                                        fio:item.fio,
                                        email:item.email,
                                        phone:item.phone,
                                        chat_groups_id:item.contact.chat_groups_id,
                                        chat_groups_type:1,
                                        chat_groups_status:2,
                                        chat_groups_creator_id:currUser.id,
                                        group_insdate:item.contact.group_insdate,
                                        is_chat_groups_admin:true,
                                        photo:[],
                                        msgs_count:0,
                                        pwa_push:true
                                      });
                                    }
                                    thisCVA.setState((prevState)=>{
                                      return {items:prevState.items.filter((itemF,idxF)=>{
                                        return (idxF!==idx);
                                      })};
                                    });
                                    var tabViewContactsType=+refTableContacts.current.state?.tabViewContactsType || 0;                                    
                                    thisV.setState({
                                      rowsTrue:contactsNew,
                                      rows:(tabViewContactsType!==0)?contactsNew.filter(el=>{return el.chat_groups_type===tabViewContactsType}):[...contactsNew]
                                    });
                                  }
                                  if (Array.isArray(res?.exists)) {
                                    var msgE=tx('aside.alreadyContacts',{n:res.exists.length})+'\n';
                                    for (const item of res.exists) {
                                      msgE+=tx('aside.userLogin',{fio:item.fio,login:item.login})+'\n';
                                    }
                                    refAlertPlus.current.handleShow(msgE);
                                  }
                                  refWinModal.current.setDefState();  
                                }
                                else {
                                  refAlertPlus.current.handleShow(res?.err || tx('aside.inviteFailed'));  
                                }
                              });                                        
                            }
                          }
                        ]
                      }}
                    />
                  </Col>
                </Row>                
              </Container>
            </Tab>
            <Tab eventKey="2" title={tx('aside.groups')}>
              <Container fluid>
                <Row>
                  <Col style={{padding:0}}>
                    <BootstrapInput
                      ref={refInputGroupName[2]}
                      obj={groupInputsS.groupName}
                    />
                  </Col>
                  <Col style={{padding:0}}>
                    <BootstrapInput
                      ref={refInputGroupSysname[2]}
                      obj={groupInputsS.groupSysname}
                    />
                  </Col>                
                </Row>
                <Row style={{marginTop:'0.3rem'}}>
                  <Col>
                    <Button
                      onClick={()=>{
                        handleGroupSearch(2);  
                      }}
                    >
                      {tx('sm.find')}
                    </Button>
                  </Col>
                  <Col>
                    <Button
                      onClick={()=>{
                        getModalGroupEdit(
                          'add',
                          'group',
                          {},
                          currUser,
                          refWinModalArr,
                          refLoading,
                          refCustomWaitWindow,
                          refAlertPlus,
                          refConfirmPlus,
                          refTableContacts,
                          setCurrentChat
                        )
                      }}
                    >
                      {tx('aside.create')}
                    </Button>
                  </Col>   
                </Row>
                <Row style={{marginTop:'0.3rem'}}>
                  <Col style={{padding:0}}>
                    {getContactsViewGroup(2)}
                  </Col>
                </Row>                
              </Container>
            </Tab>
            <Tab eventKey="3" title={tx('aside.channels')}>
              <Container fluid>
                <Row>
                  <Col style={{padding:0}}>
                    <BootstrapInput
                      ref={refInputGroupName[3]}
                      obj={groupInputsS.groupName}
                    />
                  </Col>
                  <Col style={{padding:0}}>
                    <BootstrapInput
                      ref={refInputGroupSysname[3]}
                      obj={groupInputsS.groupSysname}
                    />
                  </Col>                
                </Row>
                <Row style={{marginTop:'0.3rem'}}>
                  <Col>
                    <Button
                      onClick={()=>{
                        handleGroupSearch(3);
                      }}
                    >
                      {tx('sm.find')}
                    </Button>
                  </Col>
                  <Col>
                    <Button
                      onClick={()=>{
                        getModalGroupEdit(
                          'add','channel',{},
                          currUser,
                          refWinModalArr,
                          refLoading,
                          refCustomWaitWindow,
                          refAlertPlus,
                          refConfirmPlus,
                          refTableContacts,
                          setCurrentChat
                        )
                      }}
                    >
                      {tx('aside.create')}
                    </Button>
                  </Col>   
                </Row>
                <Row style={{marginTop:'0.3rem'}}>
                  <Col style={{padding:0}}>
                    {getContactsViewGroup(3)}
                  </Col>
                </Row>                
              </Container>
            </Tab>
          </Tabs>    
      });
    },
    editRow:(thisV)=>{
      var row=thisV.state.rows[thisV.state.selectRow];
      if ([2,3].includes(row.chat_groups_type)) {
        getModalGroupEdit(
          'edit',
          (row.chat_groups_type===2)?'group':'channel',
          row,
          currUser,
          refWinModalArr,
          refLoading,
          refCustomWaitWindow,
          refAlertPlus,
          refConfirmPlus,
          refTableContacts,
          setCurrentChat
        );
      }  
    },  
    deleteRowTitle:tx('aside.delContactGroup'),
    deleteRow:(thisV) => {
      if (typeof thisV.state.selectRow!=='number') {
        refAlertPlus.current.setState({show:true,text:tx('aside.selectContactGroup')});
      }
      else {
        var row=thisV.state.rows[thisV.state.selectRow]; 
        var actionTxt='delete';
        var typeWR='chatContactDel';
        if (row.chat_groups_type>1) {
          if (row.chat_groups_creator_id!==currUser.id) {
            actionTxt='leave';
            typeWR='chatGroupMembersDel';
          }  
        }
        const delKind=(row.chat_groups_type===2)?'group':((row.chat_groups_type===3)?'channel':'contact');
      
        refConfirmPlus.current.handleShow(tx('aside.delConfirm',{action:actionTxt,kind:delKind,name:row.fio}),async (res)=>{
          if (res) {
            if ((row.chat_groups_type>1) && (row.chat_groups_creator_id===currUser.id)) {
              //если группа/канал, дополнительно выводим модальное окно с подтверждением с отправленным кодом по email
              //возможно в будущем..., пока есть логи из которых если что можно восстановить
            }
            
            refLoading.current.handleShow();          
            api.webRtc({
              type: typeWR,
              params:{
                chatGroupsId:row.chat_groups_id,
                chatGroupsType:row.chat_groups_type                
              } 
            }).then((res)=>{
              refLoading.current.handleHide();
              if (res?.ok===true) {
                thisV.state.rows.splice(thisV.state.selectRow,1);
                //var tabViewContactsType=+refTableContacts.current?.state?.tabViewContactsType || 0;                
                //ищем индекс среди всех строк
                var idxRT=thisV.state.rowsTrue.findIndex(rowRT => rowRT.chat_groups_id===row.chat_groups_id);
                if (idxRT>-1) {
                  thisV.state.rowsTrue.splice(idxRT,1);
                }  
                setRowTableContacts(undefined,undefined,thisV);
              }
              else {
                refAlertPlus.current.handleShow(res?.err || tx('aside.delFailed',{kind:delKind}));  
              }
            });
          }  
        });        
      }
    },
    //поиск по сообщениям: кнопка (для смартфонов, на ПК - ещё и Ctrl+F)
    dopActionLine:[
      {
        id:'aside-search-msgs',
        title:tx('aside.searchMsgsCtrlF'),
        img:{src:searchMsgsImg},
        click:()=>{
          refOpenSearchMsgs.current?.();
        }
      }
    ],
    filterFactory,
    filterFactoryTitle:tx('aside.searchContacts'),
    filterFactoryClick:(e,bt_label,thisV)=>{
      bt_label[0].style.display = bt_label[0].style.display === 'none' ? '' : 'none';
      bt_label[0].querySelector('input').focus();
      var button=e.target.closest('button');
      button.hidden = !button.hidden;
      button.closest('div.react-bootstrap-table').querySelector('ul.ul_cons.top-level').hidden=true;
    },
    filterFactoryBlur:(e,bt_label,thisV)=>{
      //в поиске есть текст - поле не прячем, иначе непонятно, почему часть контактов не видна
      if ((bt_label[0].querySelector('input')?.value || '').trim()!=='') {
        return;
      }
      bt_label[0].style.display = 'none';
      var divTable=e.target.closest('div.react-bootstrap-table');
      var button=divTable.querySelector('.react-bootstrap-table-but-searche');
      button.hidden = false;
      divTable.querySelector('ul.ul_cons.top-level').hidden=false;
    },
    selectRowProp:{
      mode: 'radio',
      clickToSelect: true,
      hideSelectColumn: true,
      clickToEdit:false,
      classes: 'checked',
      onSelect:async (row, isSelect, rowIndex, e, thisV)=>{        
        setRowTableContacts(rowIndex,row,thisV);
      }
    },
    afterLoadRows:(thisV,rows,isLink)=>{
      thisV.state.rowsTrue=[...rows];
      const sHash=`#/chat/`;      
      if (window.location.hash.indexOf(sHash)>-1) {
        const groupId=+window.location.hash.substring(sHash.length);
        if (!isNaN(groupId)) {
          var existsG=false;
          for (const index in rows) {
            const row=rows[index];
            if (row.chat_groups_id===groupId) {
              setRowTableContacts(+index,row,thisV);
              existsG=true; 
              break;
            } 
          }
          if ((!existsG) && (isLink)) {
            const info=JSON.parse(isLink);
            // ── Группа не найдена в контактах → проверяем в БД ──
            api.chat.searchGroups(
              info.sysname,            
              '',
              rows.map(el=>el.chat_groups_id),//исключаем уже выбранные
              info.type
            ).then((response0)=>{
              refLoading.current.handleHide();
              if ((Array.isArray(response0)) && (response0.length===1)) {
                const groupInfo=response0[0];              
                const isPublicChannel =
                  (groupInfo.chat_groups_type===3) &&
                  (parseInt(groupInfo.phone)===1);   // phone=1 → is_public
                const groupKind = (groupInfo.chat_groups_type===2) ? 'group' : 'channel';
                const actionLabel = isPublicChannel
                  ? tx('aside.joinChannel')
                  : tx('aside.sendJoinRequest',{kind:groupKind});

                refWinModal.current.setState({
                  modalShow: true,
                  header: isPublicChannel
                    ? tx('aside.joiningChannel')
                    : tx('aside.joinRequestTitle',{kind:groupKind}),
                  bodyStyle: { padding: 0 },
                  footerStyle: { display: 'none' },
                  handleButtonCancel: (thisWM) => {
                    // при закрытии без вступления — уходим на общий экран
                    window.location.hash = 'videochatgen';
                  },
                  body: <ContactsView
                    obj={{
                      currUser,
                      offLabelNoData: true,
                      isGroup: true,
                      items: [groupInfo],
                      actions: [
                        {
                          label: actionLabel,
                          style: {marginLeft: '1.9rem'},
                          func: (item, idx, thisCVA) => {
                            refLoading.current.handleShow();
                            // ── По аналогии с getContactsViewGroup ──
                            api.webRtc({
                              type: 'chatGroupMembersAdd',
                              params: {
                                chatGroupsId: item.id,
                                usersIds: [currUser.id],
                                sysname: item.login
                              }
                            }).then((res) => {
                              refLoading.current.handleHide();
                              if (res?.ok === true) {
                                // Добавляем в локальный список контактов
                                const contactsNew = thisV.state.rowsTrue;
                                const newContact = {
                                  id:                    item.id,
                                  login:                 item.login,
                                  fio:                   item.fio,
                                  email:                 null,
                                  phone:                 item.phone,
                                  chat_groups_id:        item.id,
                                  chat_groups_type:      groupInfo.chat_groups_type,
                                  // публичный канал → сразу активен (1),
                                  // иначе → ожидает подтверждения админа (3)
                                  chat_groups_status:    isPublicChannel ? 1 : 3,
                                  chat_groups_creator_id:item.chat_groups_creator_id,
                                  group_insdate:         item.group_insdate,
                                  is_chat_groups_admin:  false,
                                  photo:                 item.photo,
                                  msgs_count:            0,
                                  pwa_push:              true
                                };
                                contactsNew.push(newContact);
                                // Убираем элемент из ContactsView
                                thisCVA.setState((prevState) => ({
                                  items: prevState.items.filter((_, i) => i !== idx)
                                }));
                                // Обновляем таблицу контактов
                                const tabViewContactsType =
                                  +refTableContacts.current.state?.tabViewContactsType || 0;
                                thisV.setState({
                                  rowsTrue: contactsNew,
                                  rows: (tabViewContactsType !== 0)
                                    ? contactsNew.filter(el =>
                                        el.chat_groups_type === tabViewContactsType)
                                    : [...contactsNew]
                                });
                                // Закрываем модальное окно
                                refWinModal.current.setDefState();
                                if (isPublicChannel) {
                                  // Публичный канал → сразу открываем чат
                                  const newIdx = contactsNew.length - 1;
                                  setRowTableContacts(newIdx, contactsNew[newIdx], thisV);
                                } else {
                                  // Группа / приватный канал → ждём подтверждения
                                  refAlertPlus.current.handleShow(
                                    tx('aside.joinRequestSent')
                                  );
                                  window.location.hash = 'videochatgen';
                                }
                              } else {
                                refAlertPlus.current.handleShow(
                                  res?.err ||
                                  tx('aside.joinRequestFailed')
                                );
                              }
                            });
                          }
                        }
                      ]
                    }}
                  />
                });
              }
              else {
                if (typeof response0?.err==='string') {
                  refAlertPlus.current.handleShow(response0.err);
                }
                window.location.hash = 'videochatgen';
              }
            }).catch((err) => {
              console.error('getGroupPublicInfo error:', err);
              window.location.hash = 'videochatgen';
            });
          }          
        }
      }
      //смотрим новые контакты, которые надо подтвердить/отвергнуть
      getContactsAgreement();
      //новые группы
      getGroupMemberAgreement();             
    },
    componentDidMount:(thisV)=>{
      thisV.refActions.current.del.style.display = 'none';
      thisV.refActions.current.edit.style.display = 'none';
      //поиск по контактам - не поле логина: запрещаем браузеру и менеджерам паролей заполнять его
      const searchInput=document.querySelector('table#aside-contacts th label.filter-label input');
      if (searchInput) {
        searchInput.setAttribute('autocomplete','off');
        searchInput.setAttribute('name','contacts-search');
        searchInput.setAttribute('data-lpignore','true');//LastPass
        searchInput.setAttribute('data-1p-ignore','true');//1Password
        searchInput.setAttribute('data-form-type','other');//Dashlane
      }
    }
  };

  return (
    <ProSidebar
      image={image ? sidebarBg : false}
      rtl={rtl}
      className={(sidebarHidden)?'sidebar-hidden':''}
      toggled={toggled}
      breakPoint="md"
      onToggle={handleToggleSidebar}
    >
      <Loading ref={refLoading} obj={{style:{position:'fixed'}}}/>
      <CustomWaitWindow ref={refCustomWaitWindow}/>
      <AlertPlus ref={refAlertPlus}/>
      <ConfirmPlus ref={refConfirmPlus}/>
      <WinModal ref={refWinModal}/>
      <WinModalArr ref={refWinModalArr}/>      
      <SidebarHeader>
        <div
          style={{
            padding: '7px',
            textTransform: 'uppercase',
            fontWeight: 'bold',
            fontSize: 14,
            letterSpacing: '1px',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
        >
          <a href="#/" title={tx('aside.goHome')} aria-label={tx('aside.goHome')}
            onClick={(event)=>{
              event.preventDefault();
              window.location.hash='';
              refTableContacts.current.setState((prevState) => ({
                selectRow: undefined,
                selectRowProp:{...prevState.selectRowProp,...{selected:[]}}
              }));
              setMenuType('home');
            }}
          >
            <FcHome/>
          </a>
          {intl.formatMessage({ id: 'sidebarTitle' })}
          <button type="button" className="menu-close" title={tx('aside.hideMenu')} aria-label={tx('aside.hideMenu')} onClick={handleHideSidebar}>
            <CgCloseR aria-hidden="true"/>
          </button>
        </div>
      </SidebarHeader>
      <SidebarContent style={{display:(menuType==='home')?'block':'none'}}>
        <Menu iconShape="circle">
          <MenuItem icon={<TiContacts/>}>
            <span className='menu_item_txt'>{intl.formatMessage({ id: 'contacts' })}</span>
            <a onClick={()=>{
              window.location.hash='videochatgen';
              setMenuType('videoChat');
            }}></a>
          </MenuItem>
          <MenuItem icon={<FiSettings/>}>
            <span className='menu_item_txt'>{intl.formatMessage({ id: 'settings' })}</span>
            <Link to='/settings'/>
          </MenuItem>
          <MenuItem icon={<SiAdblock/>}>
            <span className='menu_item_txt'>{intl.formatMessage({ id: 'blockUsers' })}</span>
            <Link to='/block_users'/>
          </MenuItem>
          {(getExistRight('Admin'))?          
            (<MenuItem icon={<IconAdmin/>}>
              <span className='menu_item_txt'>{intl.formatMessage({ id: 'admin' })}</span>
              <Link to='/admin'/>
            </MenuItem>)
            :<></>
          }
          <MenuItem onClick={()=>exitF()} icon={<GiExitDoor/>}>
            <span className='menu_item_txt'>{intl.formatMessage({ id: 'exit' })}</span>
          </MenuItem>
        </Menu>
      </SidebarContent>
      <SidebarContent style={{display:(menuType==='videoChat')?'block':'none'}}>
        <style>{`
          nav.tabViewContactsType {
            .nav-link {
                display: block;
                padding: .1rem .3rem;
            }
          }
          /*неактивные вкладки: светло-лавандовый вместо ссылочного #007bff (плохо читался на фиолетовом)*/
          nav.tabViewContactsType .nav-link:not(.active) {
            color: #ede4ff;
            text-shadow: 0 1px 2px rgba(0,0,0,.35);
          }
          nav.tabViewContactsType .nav-link:not(.active):hover,
          nav.tabViewContactsType .nav-link:not(.active):focus {
            color: #fff;
            background: rgba(255,255,255,.15);
            border-color: rgba(255,255,255,.35) rgba(255,255,255,.35) transparent;
          }
        `}</style>
        <Tabs defaultActiveKey="0"
          id="tabViewContactsType"
          className="tabViewContactsType"
          onSelect={(k) => {
            var tabViewContactsType=+k;
            refTableContacts.current.setState(
              (prevState)=>{
                var newSelectRowProp={...prevState.selectRowProp};
                var rows=[],
                    selectRow=undefined,
                    selected=[];                
                for (const el of prevState.rowsTrue) {
                  if ((tabViewContactsType===0) || (el.chat_groups_type===tabViewContactsType)) {
                    rows.push(el);
                    if ((Array.isArray(newSelectRowProp.selected)) && (newSelectRowProp.selected.length>0) && (newSelectRowProp.selected[0]===el.chat_groups_id)) {
                      selectRow=rows.length-1;
                      selected=newSelectRowProp.selected;
                    }  
                  }  
                }
                newSelectRowProp.selected=selected;                
                return {
                  tabViewContactsType,
                  rows:(tabViewContactsType!==0)?prevState.rowsTrue.filter(el=>{return el.chat_groups_type===tabViewContactsType}):prevState.rowsTrue,
                  selectRowProp:newSelectRowProp,
                  selectRow
                }
              }      
            )  
          }}
        >
          <Tab eventKey="0" title={tx('sm.all')}></Tab>
          <Tab eventKey="1" title={tx('contacts')}></Tab>
          <Tab eventKey="2" title={tx('aside.groups')}></Tab>
          <Tab eventKey="3" title={tx('aside.channels')}></Tab>
        </Tabs>          
        <TableAPI obj={tableAPIObj} ref={refTableContacts} key="3"/>
      </SidebarContent>
      <SidebarFooter style={{ textAlign: 'center' }}>
        <div
          className="sidebar-btn-wrapper"
        >
          <PWAInstallButton/>
        </div>
      </SidebarFooter>
    </ProSidebar>
  );
};

export default Aside;
