import { useState,useRef,useEffect,createRef } from 'react';
import { useIntl } from 'react-intl';
import Loading from '../components/Loading';
import CustomWaitWindow from '../components/CustomWaitWindow';
import BootstrapInput from '../components/BootstrapInput';
import AlertPlus from '../components/AlertPlus';
import ConfirmPlus from '../components/ConfirmPlus';
import WinModal from '../components/WinModal';
import MultiselectBoot from '../components/MultiselectBoot';
import Photo from '../components/Photo';
import Carousel from '../components/Carousel';
import Container from 'react-bootstrap/Container';
import Row from 'react-bootstrap/Row';
import Col from 'react-bootstrap/Col';
import Button from 'react-bootstrap/Button';
import FormControl from 'react-bootstrap/FormControl';
import {QRCodeSVG} from 'qrcode.react';
import { BsQrCode } from "react-icons/bs";
import { FaCopy } from "react-icons/fa";
import {getAuth,delAuth} from '../system.js';

import { MdAddAPhoto } from "react-icons/md";
import { AiOutlineFullscreen } from "react-icons/ai";
import { AiOutlineFullscreenExit } from "react-icons/ai";
import { RiDeleteBin2Line } from "react-icons/ri";
import { ImUserCheck } from "react-icons/im";

import {userInputs,userInputsBuild,getModalActivationConfirm} from './admin/Users';
import {getTableContactsRef} from '../Aside';

import {api} from '../ws.js';
import useConnectionStore from '../store/connection';
import {tx,txs,setLang,getLangTag} from '../i18n.js';
import LangSelect from '../components/LangSelect';


const maxSizeUserPhoto=10;

export function getFI(userIn) {
  var currUser=(userIn!==undefined)?userIn:getAuth();
  var fi=String(currUser?.fio || '').trim().split(/\s+/).filter(Boolean);
  if (fi.length===0) {
    return '?';
  }
  return fi[0][0].toUpperCase()+((fi.length>1)?fi[1][0].toUpperCase():'');
}

//ссылки на фото - без ключа сессии: он уходит в cookie fkey (system.js setFilesKeyCookie),
//в адресе он попадал в журналы сервера и в пересланные ссылки
export function getPhotoUserSrc(photoId,isM) {
  return `/files/getphotouser?id=${photoId}${(isM===true)?'&m=1':''}`;
}

export function getItemsCarouselPhoto(photo) {
  return photo.map((el,ind)=>{
    return {
      id:el,
      src:getPhotoUserSrc(el),
      alt: tx('photo.userAlt',{n:ind})
    }
  })
}

export function getPhotoGroupSrc(groupId,photoId,isM) {
  return `/files/getphotogroup?groupid=${groupId}&id=${photoId}${(isM===true)?'&m=1':''}`;
}

export function getItemsCarouselPhotoGroup(currUser,currObj) {
  return currObj.photo.map((el,ind)=>{
    return {
      id:el,
      src:getPhotoGroupSrc(currObj.id,el),
      alt: tx('photo.groupAlt',{name:currUser.fio,n:ind})
    }
  })
}

export function getFullScreen(e) {
    var aFS=e.target.closest('a'),
        parDiv=aFS.closest('div.userPhotoCarousel');
    //refStyleOldCarousel.current=parDiv.style;
    parDiv.classList.add('fullScreen'); 
    aFS.style.display='none';
    var fsExit=parDiv.querySelector('#fullScreenExit');
    fsExit.style.display='inline-block';
    if (!document.fullscreenElement) {
      if (parDiv.requestFullscreen) {
        parDiv.requestFullscreen().catch(err => {
          console.log('Fullscreen error:', err);
        });
      }
    } else {
      if (document.exitFullscreen) {
        document.exitFullscreen();
      }
    }
}
export function getFullScreenExit(e) {
  var aFS=e.target.closest('a'),
        parDiv=aFS.closest('div.userPhotoCarousel');
  parDiv.classList.remove('fullScreen');
  aFS.style.display='none';
  const fsRun=parDiv.querySelector('#fullScreenRun');
  fsRun.style.display='inline-block';
  if (!document.fullscreenElement) {
    if (parDiv.requestFullscreen) {
      parDiv.requestFullscreen().catch(err => {
        console.log('Fullscreen error:', err);
      });
    }
  } else {
    if (document.exitFullscreen) {
      document.exitFullscreen();
    }
  }
}

export function BlockPhotoEdit({
  currObj,
  refLoading,   
  refAlertPlus,
  refConfirmPlus,
  refPhoto,
  getItemsCarousel,
  setCurrentChat
}) {
  const isGroup=((currObj?.chat_groups_type || 1)>1);            
  var [visCarousel, setVisCarousel] = useState((Array.isArray(currObj?.photo) && (currObj?.photo.length>0)));
  var refCarousel=createRef();
  var setGroupPhotoNew=()=>{
    if (isGroup) {
      var cntRef=getTableContactsRef();
      var tabViewContactsType=+cntRef.current?.state?.tabViewContactsType || 0;                    
      let indexS=cntRef.current.state.rowsTrue.findIndex((el)=>{
        return (el.chat_groups_id===currObj.chat_groups_id);  
      })
      if (indexS>-1) {
        cntRef.current.state.rowsTrue.splice(indexS,1,{...currObj});
        //cntRef.current.state.rowsTrue[indexS].photo=null;
        if ((tabViewContactsType===0) || (tabViewContactsType===currObj.chat_groups_type)) {
          const rowsNew=(tabViewContactsType===0)?([...cntRef.current.state.rowsTrue]):cntRef.current.state.rowsTrue.filter(el=>{return el.chat_groups_type===tabViewContactsType});
          if (tabViewContactsType!==0) {
            indexS=rowsNew.findIndex((el)=>{
              return (el.chat_groups_id===currObj.chat_groups_id);  
            })  
          }
          rowsNew[indexS].photo=null;//иначе нет реакции
          cntRef.current.setState(
            {rows:rowsNew},
            ()=>{
              rowsNew[indexS]={...rowsNew[indexS]};
              rowsNew[indexS].photo=currObj.photo;
              cntRef.current.setState(
                {rows:rowsNew}
              );
              setCurrentChat(rowsNew[indexS]);
              //localStorage.setItem('lastChatGroup',JSON.stringify(rowsNew[indexS]));
            }
          );
        }  
      }
    }
  }
  var getButPhoto=()=>{
    if ((isGroup) && (currObj.chat_groups_creator_id!==(getAuth()).id)) {
      return null;
    }  
    return <div
        className='butPhoto' 
        style={{
          position: 'absolute',
          cursor: 'pointer',
          bottom: (visCarousel)?'3rem':0, /* Прижимаем к нижнему краю */
          left: (visCarousel)?'3rem':'7rem',
          width: '6rem',
          height: '4.5rem',
          backgroundColor: 'rgba(255, 255, 255, 0.7)',
          borderRadius: '50%', // Делаем овал (круг)
          alignItems: 'center',
          justifyContent: 'center',
          padding: '8px', // Отступ от краев
          boxSizing: 'border-box',
          zIndex: 4            
        }}
        title={tx('photo.upload')}
        onClick={()=>{
          var maxCountPhoto=10;
          if (currObj?.photo?.length>=maxCountPhoto) {
            refAlertPlus.current.handleShow(
              tx('photo.maxCount',{n:maxCountPhoto})
            );
            return false;
          }
          refPhoto.current.state.promiseSave=async (blob)=>{
            blob=await refPhoto.current.сonverter(blob);
            blob=new File([blob], 'origin', {
                type: blob.type,
                lastModified: new Date().getTime()
            });
            var blobMini=await refPhoto.current.сonverter(
              blob,
              {
                isMaxSizePx:true,
                maxWidth:256,
                maxHeight:256,
                quality:0.75
              }
            );
            blobMini=new File([blobMini], 'mini', {
              type: blob.type,
              lastModified: new Date().getTime()
            });
            var formData = new FormData();
            formData.append('origin', blob);
            formData.append('mini', blobMini);
            const keyAuth=localStorage.getItem('keyAuth');
            if (!keyAuth) {
              throw new Error('Нет сессии');
            }
            const headersF={
              token: keyAuth
            }
            if (isGroup) {
              headersF.groupid=currObj.id;
            }
            const resSM = await fetch(
              (isGroup)?`/files/setphotogroup`:`/files/setphotouser`, 
              {
                method: 'POST',
                body: formData,
                headers: headersF
              }
            );
            if (resSM.ok) { // если HTTP-статус в диапазоне 200-299
              if (!Array.isArray(currObj.photo)) {
                currObj.photo=[];  
              }
              currObj.photo.push(+(await resSM.text()));
              if (visCarousel) {
                var itemsNew=getItemsCarousel();
                refCarousel.current.setState({
                  items:getItemsCarousel()
                },
                ()=>{
                  refCarousel.current.setState({
                    activeIndex:itemsNew.length-1
                  })
                });
              }
              else {
                setVisCarousel(true);
              }
              setGroupPhotoNew();                           
            } else {
              console.error(resSM);
              var errTxt=tx('photo.saveFailed');
              if (resSM.status===413) {
                errTxt=tx('photo.tooBig',{n:maxSizeUserPhoto});
              }
              refAlertPlus.current.handleShow(errTxt);
            }
            return resSM.ok;
          }
          refPhoto.current.runCameraStream();
        }}
      >
        <MdAddAPhoto 
          size={64}
          style={{                          
          }}
        />
      </div>;  
  }
  if (visCarousel) {      
    var delCurrentPhoto=(e)=>{
      refConfirmPlus.current.handleShow(
        tx('photo.delConfirm'),
        (res0)=>{
          if (res0) {
            refLoading.current.handleShow();
            api.chat[`delPhoto${(isGroup)?'Group':'User'}`](
              refCarousel.current.state.items[refCarousel.current.state.activeIndex].id
            ).then((res)=>{
              refLoading.current.handleHide();
              if (Array.isArray(res?.photo)) {
                currObj.photo=res.photo;
                if (currObj.photo.length===0) {
                  setVisCarousel(false);
                }
                else {
                  refCarousel.current.setState({
                    items:getItemsCarousel(),
                    activeIndex:0
                  });
                }
                setGroupPhotoNew();  
              }
              else {
                refAlertPlus.current.handleShow(
                  res?.err || tx('photo.delFailed')
                );
              }
            })
          }
        }
      )        
    }
    var setGenCurrentPhoto=(e)=>{
      refConfirmPlus.current.handleShow(
        tx('photo.genConfirm'),
        (res0)=>{
          if (res0) {
            refLoading.current.handleShow();
            api.chat[`setGenCurrentPhoto${(isGroup)?'Group':'User'}`](
              refCarousel.current.state.items[refCarousel.current.state.activeIndex].id
            ).then((res)=>{
              refLoading.current.handleHide();
              if (Array.isArray(res?.photo)) {
                currObj.photo=res.photo;
                refCarousel.current.setState({
                  items:getItemsCarousel()
                },
                ()=>{
                  refCarousel.current.setState({
                    activeIndex:0
                  })  
                });
                setGroupPhotoNew();
              }
              else {
                refAlertPlus.current.handleShow(
                  res?.err || tx('photo.genFailed')
                );
              }
            })
          }
        }
      );     
    }
    return <div className='userPhotoCarousel' style={{marginBottom:'1rem'}}>
      <div className='carouselRoot'>        
        <div className='actions'>
          <a className='imgBlockAction' id="fullScreenRun" title={tx('photo.enlarge')} onClick={(e)=>getFullScreen(e)}>
            <AiOutlineFullscreen size={26}/>
          </a>
          <a className='imgBlockAction' id="fullScreenExit" title={tx('photo.reduce')} onClick={(e)=>getFullScreenExit(e)} style={{display:'none'}}>
            <AiOutlineFullscreenExit size={26}/>
          </a>
          {((!isGroup) || (currObj.chat_groups_creator_id===(getAuth()).id))?
          <>
            <a className='imgBlockAction' id="delete" title={tx('photo.delCurrent')} onClick={(e)=>delCurrentPhoto(e)} style={{marginLeft:'0.3rem'}}>
              <RiDeleteBin2Line size={26}/>
            </a>
            <a className='imgBlockAction' id="setGen" title={tx('photo.makeMain')} onClick={(e)=>setGenCurrentPhoto(e)} style={{marginLeft:'0.3rem'}}>
              <ImUserCheck size={22}/>
            </a>
          </>
          :null}                        
        </div>
        <Carousel
          style={{marginTop:'1rem'}}
          ref={refCarousel}
          obj={{
            items:getItemsCarousel(),
            prevLabel:tx('photo.next'),
            nextLabel:tx('photo.prev')
          }}
        />
        {getButPhoto()}
      </div>
    </div>;
  }
  else {
    return <div className='userPhoto'>{getFI()}
      {getButPhoto()}  
    </div>;
  }          
}

//личная комната аудио/видео звонков: ссылка (только просмотр), копирование, QR-код, вход и смена ключа.
//по ссылке входят авторизованные пользователи; кто не был позван в звонок - ждёт разрешения организатора
function PersonalRoomBlock({refAlertPlus,refConfirmPlus,refWinModal}) {
  const [roomKey,setRoomKey]=useState(null);
  const [busy,setBusy]=useState(false);
  useEffect(()=>{
    let canceled=false;
    if (typeof api.chat?.getRoomKey==='function') {
      api.chat.getRoomKey().then((res)=>{
        if ((!canceled) && (res?.roomKey)) {
          setRoomKey(res.roomKey);
        }
      });
    }
    return ()=>{
      canceled=true;
    }
  },[]);
  const link=(roomKey)?`${window.location.origin}/#/room/${roomKey}`:'';
  const copy=()=>{
    if (!link) {
      return;
    }
    navigator.clipboard.writeText(link)
      .then(()=>refAlertPlus.current.handleShow(tx('room.linkCopied')))
      .catch(()=>refAlertPlus.current.handleShow(tx('room.copyFailed')));
  }
  const showQR=()=>{
    if (!link) {
      return;
    }
    refWinModal.current.setState({
      modalShow:true,
      size:'sm',
      header:tx('room.qrTitle'),
      bodyStyle:{padding:0},
      footerStyle:{display:'none'},
      body:<Container fluid>
          <Row style={{margin:'0.3rem 0'}}>
            <Col style={{textAlign:'center'}}>
              <QRCodeSVG level='H' size={256} value={link}/>
            </Col>
          </Row>
        </Container>
    });
  }
  const regen=()=>{
    refConfirmPlus.current.handleShow(
      tx('room.regenConfirm'),
      async (res)=>{
        if (!res) {
          return;
        }
        setBusy(true);
        let resUpd;
        try {
          resUpd=await api.chat.updRoomKey();
        } catch (err) {
          resUpd={err:err?.message};
        }
        setBusy(false);
        if ((resUpd?.ok===true) && (resUpd.roomKey)) {
          setRoomKey(resUpd.roomKey);
          refAlertPlus.current.handleShow(tx('room.linkUpdated'));
        }
        else {
          refAlertPlus.current.handleShow(resUpd?.err || tx('room.updateFailed'));
        }
      }
    );
  }
  return (
    <>
      <Row style={{padding:'0 1rem',marginTop:'1rem',fontWeight:600}}>
        {tx('room.title')}
      </Row>
      <Row style={{padding:'0 1rem',fontSize:'.85rem',color:'#555'}}>
        {tx('room.desc')}
      </Row>
      <Row style={{padding:'0 1rem',alignItems:'center',marginTop:'.3rem'}}>
        <Col xs={12} md={7}>
          <FormControl
            readOnly
            autoComplete='off'
            value={link || tx('common.loading')}
            title={tx('room.linkTitle')}
            style={{cursor:(link)?'pointer':'default'}}
            onClick={(e)=>{
              e.target.select();
              copy();
            }}
          />
        </Col>
        <Col xs={12} md={5} style={{display:'flex',gap:'.5rem',flexWrap:'wrap',alignItems:'center',marginTop:'.3rem'}}>
          <Button size='sm' disabled={!link} onClick={copy} title={tx('room.copyTitle')}><FaCopy/> {tx('common.copy')}</Button>
          <BsQrCode
            size={28}
            title={tx('room.showQr')}
            style={{cursor:(link)?'pointer':'default',opacity:(link)?1:.5}}
            onClick={showQR}
          />
          <Button size='sm' variant='success' disabled={!link} onClick={()=>{window.location.hash=`room/${roomKey}`;}} title={tx('room.enterTitle')}>
            {tx('room.enter')}
          </Button>
          <Button size='sm' variant='warning' disabled={(!link) || (busy)} onClick={regen} title={tx('room.regenTitle')}>
            {tx('common.refresh')}
          </Button>
        </Col>
      </Row>
    </>
  );
}

//Краткое описание устройства и браузера из User-Agent (безопасно, без HTML)
const formatSessionDevice=(ua)=>{
  if ((typeof ua!=='string') || (ua.trim()==='')) {
    return tx('sessions.deviceUnknown');
  }
  let browser='';
  if (/Edg\//i.test(ua)) browser='Edge';
  else if (/OPR\/|Opera/i.test(ua)) browser='Opera';
  else if (/YaBrowser/i.test(ua)) browser='Yandex Browser';
  else if (/Firefox\//i.test(ua)) browser='Firefox';
  else if (/Chrome\/|CriOS\//i.test(ua)) browser='Chrome';
  else if (/Safari\//i.test(ua)) browser='Safari';

  let os='';
  if (/iPhone/i.test(ua)) os='iPhone';
  else if (/iPad/i.test(ua)) os='iPad';
  else if (/Android/i.test(ua)) os='Android';
  else if (/Windows/i.test(ua)) os='Windows';
  else if (/Mac OS X|Macintosh/i.test(ua)) os='macOS';
  else if (/Linux/i.test(ua)) os='Linux';

  if ((browser) && (os)) {
    return `${browser} / ${os}`;
  }
  return browser || os || ua.slice(0,80);
};

const formatSessionDate=(val)=>{
  if (!val) {
    return '—';
  }
  const d=new Date(val);
  return (isNaN(d.getTime()))?'—':d.toLocaleString(getLangTag(),{dateStyle:'short',timeStyle:'short'});
};

//Активные сессии пользователя (30 дней с продлением, криптографическая привязка к браузеру, отзыв сессий)
function ActiveSessionsBlock({refAlertPlus,refConfirmPlus}) {
  const [sessions,setSessions]=useState([]);
  const [loading,setLoading]=useState(false);
  const [busyId,setBusyId]=useState(null);
  const reconnectSeq=useConnectionStore((state)=>state.reconnectSeq);

  const loadSessions=async ()=>{
    if (typeof api.auth?.getSessions!=='function') {
      return;
    }
    setLoading(true);
    try {
      const res=await api.auth.getSessions();
      if ((res?.ok===true) && (Array.isArray(res.sessions))) {
        setSessions(res.sessions);
      }
      else {
        refAlertPlus.current?.handleShow?.(tx('sessions.loadFailed'));
      }
    } catch (err) {
      console.error('Ошибка загрузки сессий',err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(()=>{
    loadSessions();
  },[reconnectSeq]);

  const handleRevoke=(session)=>{
    refConfirmPlus.current.handleShow(
      tx('sessions.revokeConfirm'),
      async (ok)=>{
        if (!ok) {
          return;
        }
        setBusyId(session.id);
        try {
          const res=await api.auth.revokeSession(session.id);
          if (res?.ok===true) {
            setSessions((prev)=>prev.filter((el)=>el.id!==session.id));
            refAlertPlus.current.handleShow(tx('sessions.revoked'));
          }
          else {
            refAlertPlus.current.handleShow(res?.err || tx('srv.sessionRevokeError'));
          }
        } catch (err) {
          refAlertPlus.current.handleShow(tx('srv.sessionRevokeError'));
        } finally {
          setBusyId(null);
        }
      }
    );
  };

  const handleRevokeOthers=()=>{
    refConfirmPlus.current.handleShow(
      tx('sessions.revokeOthersConfirm'),
      async (ok)=>{
        if (!ok) {
          return;
        }
        setBusyId('others');
        try {
          const res=await api.auth.revokeOtherSessions();
          if (res?.ok===true) {
            setSessions((prev)=>prev.filter((el)=>el.current));
            refAlertPlus.current.handleShow(tx('sessions.revokedOthers',{n:+res.count || 0}));
          }
          else {
            refAlertPlus.current.handleShow(res?.err || tx('srv.sessionRevokeError'));
          }
        } catch (err) {
          refAlertPlus.current.handleShow(tx('srv.sessionRevokeError'));
        } finally {
          setBusyId(null);
        }
      }
    );
  };

  const hasOthers=sessions.some((s)=>!s.current);

  return (
    <div className="sessions-block" data-testid="active-sessions-block">
      <Row style={{padding:'0 1rem',marginTop:'1rem',fontWeight:600,alignItems:'center',justifyContent:'space-between',gap:'.5rem'}}>
        <span>{tx('sessions.title')}</span>
        <div style={{display:'flex',gap:'.5rem',flexWrap:'wrap'}}>
          <Button size='sm' variant='outline-secondary' disabled={loading} onClick={loadSessions}>
            {tx('common.refresh')}
          </Button>
          {(hasOthers) && (
            <Button size='sm' variant='danger' disabled={busyId!==null} onClick={handleRevokeOthers}>
              {tx('sessions.revokeOthers')}
            </Button>
          )}
        </div>
      </Row>
      <Row style={{padding:'0 1rem',fontSize:'.85rem',color:'#555',marginBottom:'.5rem'}}>
        {tx('sessions.desc')}
      </Row>
      <div className="sessions-list">
        {(loading && sessions.length===0)?(
          <div className="sessions-empty">{tx('common.loading')}</div>
        ):((sessions.length===0)?(
          <div className="sessions-empty">{tx('sessions.empty')}</div>
        ):(
          sessions.map((s)=>(
            <div key={s.id} className={`session-item${(s.current)?' session-item--current':''}`} data-session-id={s.id}>
              <div className="session-item__info">
                <div className="session-item__header">
                  <span className="session-item__device">{formatSessionDevice(s.userAgent)}</span>
                  {(s.current) && <span className="session-badge session-badge--current">{tx('sessions.current')}</span>}
                  <span className={`session-badge session-badge--${(s.online)?'online':'offline'}`}>
                    {tx((s.online)?'aside.online':'aside.offline')}
                  </span>
                </div>
                <div className="session-item__meta">
                  {(s.ip) && <span>{tx('sessions.ip',{ip:s.ip})}</span>}
                  <span>{tx('sessions.created',{date:formatSessionDate(s.createdAt)})}</span>
                  <span>{tx('sessions.lastActive',{date:formatSessionDate(s.lastActive)})}</span>
                  {(s.expiresAt) && <span>{tx('sessions.expires',{date:formatSessionDate(s.expiresAt)})}</span>}
                </div>
              </div>
              {(!s.current) && (
                <div className="session-item__actions">
                  <Button size='sm' variant='outline-danger' disabled={busyId!==null} onClick={()=>handleRevoke(s)}>
                    {tx('sessions.revoke')}
                  </Button>
                </div>
              )}
            </div>
          ))
        ))}
      </div>
    </div>
  );
}

function Settings() {
  const intl = useIntl();

  var refLoading=useRef(),
      refCustomWaitWindow=useRef(),
      refAlertPlus=useRef(),
      refConfirmPlus=useRef(),
      refWinModal=useRef(),
      refPhoto=useRef();
  
  var currUser=getAuth();    

  var [loadBlocks, setLoadBlocks] = useState(null);  
    
  useEffect(() => {
    if (typeof api.forms?.settings?.gen!=='function') {
      return;
    }
    //получаем данные для динамических блоков
    const resBlock=[];
    api.forms.settings.gen().then((res)=>{
      if ((Array.isArray(res)) && (res.length>0)) {
        var blockGroup=[];
        var thisGroup=res[0].group;
        for (const oneRow of res) {
          if (thisGroup!==oneRow.group) {
            resBlock.push(
              <Container fluid className='bb' style={{marginTop:'1rem'}}>
                <Row style={{fontSize:'16px',fontWeight:800,padding:'0 1rem'}}>
                  {txs(thisGroup)}
                </Row>
                <Row>{[...blockGroup]}</Row>
              </Container>  
            );
            thisGroup=oneRow.group;
            blockGroup=[];  
          }          
          var thisRow;
          if (oneRow.type===1) {
            thisRow=<MultiselectBoot
                        obj={{
                          label:txs(oneRow.name),
                          id:oneRow.sysname,
                          dbId:oneRow.id,
                          //подписи из БД - ключи messages.js (db.settingVal.*)
                          options:oneRow.valide_val.val.map((el)=>({...el,label:txs(el.label)})),
                          defSelect:(oneRow.val!==null)?oneRow.val:oneRow.valide_val.def,
                          handleChange:(option, checked, thisV, checkedOptionsOld)=>{
                            api.forms.settings.set(
                              thisV.props.obj.dbId,
                              thisV.state.checkedOptions
                            ).then((res)=>{
                              if (res?.ok!==true) {
                                const optionsNew=[...thisV.state.options];
                                for (const element of optionsNew) {
                                  if (element.value!==checkedOptionsOld) {
                                    delete element.selected;
                                  }
                                  else {
                                    element.selected=true;
                                  } 
                                }
                                thisV.setState({
                                  checkedOptions:checkedOptionsOld,
                                  options:optionsNew
                                });
                                refAlertPlus.current.handleShow(tx('settings.saveFailed',{name:txs(oneRow.name)}));
                              }
                            })  
                          } 
                        }}
                    />  
          }
          blockGroup.push(<Col>
            {thisRow}  
          </Col>)
        }
        if (blockGroup.length>0) {
          resBlock.push(
            <Container fluid className='bb' style={{marginTop:'1rem'}}>
              <Row style={{fontSize:'16px',fontWeight:800,padding:'0 1rem'}}>
                {txs(thisGroup)}
              </Row>
              <Row>{[...blockGroup]}</Row>
            </Container>  
          );  
        }
        if (resBlock.length>0) {
          setLoadBlocks(resBlock);
        }
      }
    }); 
  }, []);

  //console.log('getAuth',getAuth()); 
  //Инициализация формы
	const keysInputGen=['fio','login','email','phone','sex','birthday'],
        keysInput=[...keysInputGen,...['password','password2']];  
  const rowUsr={
    user_id:currUser.id,
    login:currUser.login,
    fio:currUser.fio,
    email:(currUser.email!=='null')?currUser.email:'',
    phone:(currUser.phone!=='null')?currUser.phone:'',
    sex:currUser.sex,
    birthday:currUser.birthday
  }
  const inputsAll=userInputs('edit',rowUsr,keysInput);  

  const pwdPropsTrue={...inputsAll.password};
  inputsAll.password.label=tx('common.newPwd');
  inputsAll.password.type='password';
  inputsAll.password.required=false;
  inputsAll.password.offSave=true;
  inputsAll.password.bootstrapInputContainerStyle={
    display:'flex',
    flexWrap: 'wrap'
  };
  inputsAll.password2.label=tx('settings.oldPwd');
  inputsAll.password2.type='password';
  inputsAll.password2.required=false;
  inputsAll.password2.offSave=true;
  inputsAll.password2.bootstrapInputContainerStyle=inputsAll.password.bootstrapInputContainerStyle;
  //явная разметка для менеджера паролей браузера (вместе с формой и скрытым полем логина ниже):
  //без неё браузер искал поле логина во всей странице и вписывал логин в поиск по контактам в боковом меню -
  //контакты "пропадали" (оставались скрытыми фильтром)
  inputsAll.password2.name='current-password';
  inputsAll.password2.autoComplete='current-password';
  inputsAll.password.name='new-password';
  inputsAll.password.autoComplete='new-password';

  inputsAll.email.beforePromiseSave=(params,thisV)=>{
    return new Promise((resolve) => {
      const refInputPwd=createRef();
      var pwdPropsNew={...pwdPropsTrue};
      pwdPropsNew.type='password';
      pwdPropsNew.label=tx('settings.currentPwd');
      pwdPropsNew.style={width:'11em'};
      pwdPropsNew.name='current-password';
      pwdPropsNew.autoComplete='current-password';
      refWinModal.current.setState({
        modalShow:true,
        size:'sm',
        header:tx('settings.pwdConfirm'),
        nextButtonLabel:tx('common.next'),
        handleButtonNext:(thisWM)=>{
          if (refInputPwd.current.checkValue()) {
            params.value={email:params.value,pwd:refInputPwd.current.state.value.trim()};
            resolve(true);          
            thisWM.setDefState();
          }
        },
        handleButtonCancel:(thisWM)=>{
          resolve(false);
          thisWM.setDefState();
        },
        body:<Container fluid>
            {/*отдельная форма со скрытым логином - чтобы браузер не вписывал логин в другие поля страницы*/}
            <form onSubmit={(e)=>e.preventDefault()}>
              <input type='text' name='username' autoComplete='username' value={currUser.login || ''} readOnly hidden/>
              <Row>
                <BootstrapInput
                  ref={refInputPwd}
                  obj={pwdPropsNew}
                />
              </Row>
            </form>
          </Container>
      });
    })  
  }

  inputsAll.email.afterSuccessSave=(response,thisV)=>{
		getModalActivationConfirm(
			refWinModal,
			{
				email:refBuild.current.i.email.r.current.state.value,
				activateCodeConfirmType:'userChangeEmail'
			},
			response,
			api.auth.userChangeEmail,
			(res)=>{
				currUser.email=res.email;
			}
		);
	}
  inputsAll.email.afterErrSave=(res,thisV,errTxt)=>{
    if (res?.authOff===true) {
      delAuth();  
    }
    else {
      thisV.setState({isInvalid:true,invalidText:errTxt});
    }
  }

  const refBuild=useRef({});
	const inputsAllBuild=userInputsBuild(
		inputsAll,
		{
			typeBuild:2,
			promiseGenSave:api.auth.saveUserAttr,
      refAlertPlus:refAlertPlus
		}
  );
	refBuild.current=inputsAllBuild;

  const blockGen=()=>{
		const res=[];
		for (const key of keysInputGen) {
			res.push(<Col>{inputsAllBuild.i[key].v}</Col>)	
		}
		return res;
	}

  //var refStyleOldCarousel=useRef();  

  return (
    <div className="App">
      <div>
        <header style={{padding: '0 1rem'}}>
          <h1>
            {intl.formatMessage({ id: 'settings' })}
          </h1>

        </header>
      </div>
      <Loading ref={refLoading} />
      <CustomWaitWindow ref={refCustomWaitWindow} />
      <AlertPlus ref={refAlertPlus}/>
      <ConfirmPlus ref={refConfirmPlus}/>
      <WinModal ref={refWinModal}/>
      <Photo 
        ref={refPhoto}
        obj={{
          stateLoadObj:refCustomWaitWindow
        }}
      />
      <Container fluid>
        <Row>
          {/*язык интерфейса: localStorage и сессия (rep_users_auth.lang), затем перезагрузка - тексты таблиц и окон собираются при открытии*/}
          <Container fluid className='bb'>
            <Row style={{fontSize:'16px',fontWeight:800,padding:'0 1rem'}}>
              {tx('common.lang')}
            </Row>
            <Row style={{padding:'0.5rem 1rem'}}>
              <LangSelect
                className='light'
                title={tx('common.lang')}
                onSelect={async (lang)=>{
                  if (!setLang(lang)) {
                    return;
                  }
                  refLoading.current?.handleShow();
                  try {
                    if (typeof api.auth?.setLang==='function') {
                      await api.auth.setLang(lang);
                    }
                  } catch (err) {
                    console.log('api.auth.setLang err',err);
                  }
                  window.location.reload();
                }}
              />
            </Row>
          </Container>
        </Row>
        <Row>
          <Container fluid className='bb'>
            <Row style={{fontSize:'16px',fontWeight:800,padding:'0 1rem'}}>
              {tx('settings.security')}
            </Row>
            <Row style={{padding:'0 1rem',fontWeight:600}}>
              {tx('settings.changePwd')}
            </Row>
            {/*поля смены пароля - в отдельной форме со скрытым полем логина: менеджер паролей браузера берёт логин
                 отсюда, а не из ближайшего текстового поля на странице (раньше это был поиск по контактам в боковом меню);
                 отправку формы (Enter в поле) отменяем - пароль меняется кнопкой*/}
            <form onSubmit={(e)=>e.preventDefault()}>
            <input type='text' name='username' autoComplete='username' value={currUser.login || ''} readOnly hidden/>
            <Row>
              <Col>{inputsAllBuild.i.password2.v}</Col>
              <Col>{inputsAllBuild.i.password.v}{inputsAllBuild.buttonGenPwd}</Col>
              <Col>
              <Button style={{width:"11rem",marginTop: '1rem'}}
                onClick={()=>{
                  if ((inputsAllBuild.i.password.r.current.checkValue()) && inputsAllBuild.i.password.r.current.checkRequired() &&
                      inputsAllBuild.i.password2.r.current.checkValue()  && inputsAllBuild.i.password2.r.current.checkRequired()
                     )
                  {
                    if (inputsAllBuild.i.password.r.current.state.value===inputsAllBuild.i.password2.r.current.state.value) {
                      inputsAllBuild.i.password.r.current.setState({invalidText:tx('settings.pwdMustDiffer')});
                      return;
                    }
                    refLoading.current.handleShow();
                    api.auth.updPwd(
                      inputsAllBuild.i.password2.r.current.state.value,
                      inputsAllBuild.i.password.r.current.state.value	
                    ).then((res)=>{
                      refLoading.current.handleHide();
                      inputsAllBuild.i.password2.r.current.setState({value:''});
                      var errTxt=tx('settings.pwdChangeFailed'),
                        isErr=true;
                      if (typeof res==='object') { 
                        if ((res.hasOwnProperty('r')) && (res.r===1)) {
                          isErr=false;
                        }
                        else if (res.hasOwnProperty('err')) {
                          errTxt=res.err;
                        } 
                      }
                      if (!isErr) {
                        inputsAllBuild.i.password.r.current.setState({value:''});
                        refAlertPlus.current.handleShow(tx('settings.pwdChanged'));
                      }
                      else {
                        if (res.authOff===true) {
                          delAuth();  
                        }
                        else {
                          refAlertPlus.current.handleShow(errTxt);
                        }
                      }
                    })
                  }
                }}
              >
                {tx('settings.doChangePwd')}
              </Button>
              </Col>
            </Row>
            </form>
            <PersonalRoomBlock
              refAlertPlus={refAlertPlus}
              refConfirmPlus={refConfirmPlus}
              refWinModal={refWinModal}
            />
            <ActiveSessionsBlock
              refAlertPlus={refAlertPlus}
              refConfirmPlus={refConfirmPlus}
            />
          </Container>

          <Container fluid className='bb' style={{marginTop: '1rem'}}>
            <Row style={{fontSize:'16px',fontWeight:800,padding:'0 1rem'}}>
              {tx('settings.personal')}
            </Row>
            <Row>
              <Col>
                <BlockPhotoEdit
                  currObj={currUser}
                  refLoading={refLoading}   
                  refAlertPlus={refAlertPlus}
                  refConfirmPlus={refConfirmPlus}                  
                  refPhoto={refPhoto}
                  getItemsCarousel={()=>{
                    return getItemsCarouselPhoto(currUser.photo);
                  }}
                />
              </Col>
              <Col>
                <Container fluid className='bb'><Row>{blockGen()}</Row></Container>
              </Col>
            </Row>                              
          </Container>
          {loadBlocks}
        </Row>
      </Container>
    </div>
  );
}

export default Settings;
