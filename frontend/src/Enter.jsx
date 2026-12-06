import { Fragment, useState,  useRef, createRef,useEffect } from 'react';
import {createPortal} from 'react-dom';
import './styles/App.scss';
import './styles/enter.css';
import EnterLogin from './img/enter_login.png';
import EnterPassword from './img/enter_password.png';
import WinModal from './components/WinModal';
import AlertPlus from './components/AlertPlus';
import ConfirmPlus from './components/ConfirmPlus';
import Loading from './components/Loading';
import BootstrapInput from './components/BootstrapInput';
import Captcha from './components/Captcha';
import CustomWaitWindow from './components/CustomWaitWindow';
import Auth2faModal from './components/Auth2faModal';
import Container from 'react-bootstrap/Container';
import Row from 'react-bootstrap/Row';
import Button from 'react-bootstrap/Button';
import Email from './img/email.png';

import {setAuth,setAuth2fa,getDataServer,getPatternForLKK,genPwd} from './system.js';
import {userCard,getModalActivationConfirm} from './forms/admin/Users';
import $ from 'jquery';
import {decode} from 'msgpackr';

import PWAInstallButton from './PWAInstallButton';
import usePwaInstallButton from './store/pwaInstallButton';
import LangSelect from './components/LangSelect';
import {tx,txs,useLang,setLang,getLang} from './i18n.js';

function getAuthGen(params) {
  return new Promise((resolve) => {
    var url=`${getDataServer()}/auth/gen`;
    $.ajax({
      type: "POST",
      url,
      //lang - язык письма с кодом (регистрация, восстановление доступа)
      data: JSON.stringify({...params,lang:getLang()}),
      dataType: "binary",
      processData: false,
      xhrFields: { responseType: "arraybuffer" }, // Ждём бинарный ответ
      success: function(data) {
        if (typeof data==='object') {
          try {
            var resObj=decode(new Uint8Array(data));
            resolve(resObj);
          } catch (e) {
            console.log(e);
            resolve(false);
          }
        }
        else {
          resolve(false);   
        }
      },
      error: function(xhr, status, error) {
        console.log('Err getCaptcha',xhr, status, error)
        resolve(false);
      }
    });  
  })
}

//ссылки под формой входа - по центру (ширина текста зависит от языка)
const linkCenter={
  position:'absolute',
  left:'50%',
  transform:'translateX(-50%)',
  whiteSpace:'nowrap'
};

const enterContacts=import.meta.env.VITE_CONTACT_LINKS;

//максимальное ожидание готовности Service Worker, мс
const swReadyTimeout=3000;

//публичные настройки сервера для страницы входа (backend_l1 /auth/getconfig); null - не получены
const getEnterConfig=async ()=>{
  try {
    const res=await fetch('/auth/getconfig',{method:'GET',cache:'no-store'});
    return (res.ok)?(await res.json()):null;
  } catch (e) {
    console.log('Err getEnterConfig',e);
    return null;
  }
}

const urlBase64ToUint8Array = (base64String) => {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
      outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
};

function Enter({setIsAuth}) {
  const refWinModal=useRef(),
        refAlertPlus=useRef(),
        refLoading=useRef(),
        refCustomWaitWindow=useRef(),
        refConfirmPlus=useRef();
  //перерисовка формы на выбранном языке
  useLang((state)=>state.lang);
  const [resultAuth,setResultAuth]=useState(null);
  const [typeEnter,setTypeEnter]=useState(1);
  //двухфакторная аутентификация: состояние окна ввода кода (null - закрыто), см. Auth2faModal;
  //логин/пароль (для повторной отправки кода) и token - в ref, без перерисовки формы входа
  const [twoFa,setTwoFa]=useState(null),
        refTwoFa=useRef(null);
  //ссылка «Регистрация»: скрыта до ответа сервера (без мелькания при REGISTRATION_OFF=1);
  //настройки не получены (например, старый backend_l1) - показываем, отказ всё равно проверяет сервер
  const [regOn,setRegOn]=useState(null);

  useEffect(()=>{
    let active=true;
    getEnterConfig().then((cfg)=>{
      if (active) {
        setRegOn(cfg?.registrationOff!==true);
      }
    });
    return ()=>{
      active=false;
    };
  },[]);

  var permission = usePwaInstallButton((state) => state.permission);
  var setPermission = usePwaInstallButton((state) => state.setPermission);
  var subscription = usePwaInstallButton((state) => state.subscription);
  var setSubscription = usePwaInstallButton((state) => state.setSubscription);
  var isLoading = usePwaInstallButton((state) => state.isLoading);
  var setIsLoading = usePwaInstallButton((state) => state.setIsLoading);
  //ошибка сети или изменение isLoading не должны перезапускать запрос разрешения и подписку бесконечно
  const refPushPermissionRequest=useRef(false),
        refPushSubscriptionAttempt=useRef(false);

  useEffect(() => {
    const setSubscriptionThis=async()=>{
      //Service Worker/Push недоступны (http по ip, самоподписанный сертификат, старый браузер) - подписку не создаем
      if ((!('serviceWorker' in navigator)) || (!('PushManager' in window))) {
        setIsLoading(false);
        return;
      }
      setIsLoading(true);
      try {
        //получаем публичный ключ с сервера
        const resSM = await fetch(
          `/auth/getpwapubkey`,
          {
            method: 'GET'
          }
        );
        if (resSM.ok) { // если HTTP-статус в диапазоне 200-299
          const vapidPublicKey = await resSM.text();
          if (!vapidPublicKey) {
              console.error('VAPID public key not set');
              return;
          }
          //navigator.serviceWorker.ready никогда не завершается, если Service Worker не зарегистрировался
          //(например, при доступе по ip с самоподписанным сертификатом) - ограничиваем ожидание
          const registration = await Promise.race([
            navigator.serviceWorker.ready,
            new Promise((resolve)=>setTimeout(()=>resolve(null),swReadyTimeout))
          ]);
          if (registration===null) {
            console.warn('Service Worker не готов, push-подписка не создана');
            return;
          }
          let subscriptionThis = await registration.pushManager.getSubscription();
          if (!subscriptionThis) {
            subscriptionThis = await registration.pushManager.subscribe({
                userVisibleOnly: true,
                applicationServerKey: urlBase64ToUint8Array(vapidPublicKey),
            });
          }
          setSubscription(subscriptionThis);
          // Отправляем подписку на сервер после авторизации
          //await api.str('subscribePush', subscription);
        }
      } catch (err) {
        console.error('Ошибка создания push-подписки',err);
      } finally {
        //без этого при любой ошибке авторизация по websocket ждет бесконечно (см. sendAuthTimeout в ws.js)
        setIsLoading(false);
      }
    }
    const requestPermissionAndSubscribe = async (permission) => {
      // Запрашиваем разрешение, только если пользователь еще не отвечал на вопрос о согласии
      if ((permission==='default') && (!refPushPermissionRequest.current)) {
        refPushPermissionRequest.current=true;
        setIsLoading(true);
        refAlertPlus.current.handleShow(
          tx('enter.pushPermission'),
          async ()=>{
            try {
              const perm = await Notification.requestPermission();
              setPermission(perm);
              setIsLoading(false);
              if ((perm==='granted') && (!refPushSubscriptionAttempt.current)) {
                refPushSubscriptionAttempt.current=true;
                setSubscriptionThis();
              }
            } catch (err) {
              console.log('Ошибка создания подписки');
              setIsLoading(false);
            }
          }
        )
      }
      else if ((permission==='granted') && (!isLoading) && (subscription===null) && (!refPushSubscriptionAttempt.current)) {
        refPushSubscriptionAttempt.current=true;
        setSubscriptionThis();
      }
    };
    requestPermissionAndSubscribe(permission,subscription,isLoading);
  }, [permission,subscription,isLoading]);

  //результат входа по паролю: пароль верен - сервер отправил код на email, открываем окно ввода кода
  const applyLoginRes=(resAuth,login,pwd)=>{
    if (!!resAuth.twoFactor) {
      refTwoFa.current={login,pwd,token:resAuth.twoFactor.token};
      setTwoFa({
        email:resAuth.twoFactor.email,
        ttl:resAuth.twoFactor.ttl,
        codeLength:resAuth.twoFactor.codeLength,
        sentAt:Date.now(),
        error:'',
        expired:false,
        busy:false
      });
      return;
    }
    if (resAuth.authorization===0) {
      setResultAuth(resAuth.message);
    }
    setIsAuth(resAuth.authorization);
  }

  const closeTwoFa=()=>{
    refTwoFa.current=null;
    setTwoFa(null);
  }

  //изменение открытого окна ввода кода (закрытое не открываем)
  const patchTwoFa=(patch)=>{
    setTwoFa((s)=>(s===null)?null:{...s,...patch});
  }

  //ввод кода из email
  const handleTwoFaSubmit=async (code)=>{
    if (refTwoFa.current===null) {
      return;
    }
    patchTwoFa({busy:true,error:''});
    const resAuth=await setAuth2fa(refTwoFa.current.token,code);
    if (resAuth.authorization===1) {
      closeTwoFa();
      setIsAuth(1);
    }
    else if (!!resAuth.twoFactor) {
      //неверный код - код ещё действует, окно остаётся открытым
      patchTwoFa({busy:false,error:resAuth.message});
    }
    else if (resAuth.twoFactorExpired) {
      //код истёк/исчерпаны попытки - доступна повторная отправка
      patchTwoFa({busy:false,expired:true,error:resAuth.message});
    }
    else {
      //вход заблокирован или ошибка сервера - к форме входа
      closeTwoFa();
      setResultAuth(resAuth.message || tx('enter.loginFailed'));
    }
  }

  //новый код: повторная проверка пароля (сохранён до закрытия окна)
  const handleTwoFaResend=async ()=>{
    if (refTwoFa.current===null) {
      return;
    }
    const {login,pwd}=refTwoFa.current;
    patchTwoFa({busy:true,error:''});
    const resAuth=await setAuth(login,pwd);
    if (!resAuth.twoFactor) {
      closeTwoFa();
    }
    applyLoginRes(resAuth,login,pwd);
  }

  const butEnterClick=async ()=>{
    let userL=document.getElementById('user').value.trim(),
        passwordL=document.getElementById('password').value.trim();
    if ((userL.length>0) & (passwordL.length>0)) {
      refCustomWaitWindow.current.handleShow();
      setAuth(userL,passwordL).then((resAuth)=>{
        refCustomWaitWindow.current.handleHide();
        applyLoginRes(resAuth,userL,passwordL);
      })
    }
    else {
      setResultAuth(tx('enter.fillLoginPwd'));
    }
  }

  const setModalActivationConfirmRes=async (params)=>{
    const login=params?.login || params?.email,
          resAuth=await setAuth(login,params.password);
    applyLoginRes(resAuth,login,params.password);
  }

  const handleRemember=async ()=>{
    const refInputEmail=createRef(),
          refInputPassword=createRef(),
          refCaptchaReg=createRef();
    const ButtonGenPwd=()=>{
      return <Button
                  style={{
                    margin: '0 0.7rem',
                    height: 'auto',
                    lineHeight: 'normal',
                    padding: '0 0.3rem'
                  }} 
                  onClick={()=>{
                    refInputPassword.current.setState(
                      {value:genPwd(),isInvalid:false,invalidText:''}
                    )  
                  }}
              >
                {tx('common.genPwd')}
              </Button>
    }

    refWinModal.current.setState({
      modalShow:true,
      size:'sm',
      header:tx('enter.restoreAccess'),
      nextButtonLabel:tx('common.next'),
      bodyStyle:{padding:'0 1em'},
      handleButtonNext:async(thisVm)=>{
        //проверка капчи асинхронная (запрос к серверу): без await Promise всегда истинен и форма уходила с неверной капчей
        if ((refInputEmail.current.checkValue()) && (refInputPassword.current.checkValue()) && (await refCaptchaReg.current.checkValue())) {
          const email=refInputEmail.current.state.value,
                password=refInputPassword.current.state.value;
          getAuthGen({
            funcName:'regenAuthCode',
            email,
            password,
            captcha:refCaptchaReg.current.state.value,
            captchaKey:refCaptchaReg.current.state.key
          }).then((response3)=>{
            let errTxt=tx('enter.resendCodeFailed'),
                prOk=false;
            if ((typeof response3?.data==='object') && (response3.data.hasOwnProperty('err'))) {
              if (response3.data.err===0) {
                prOk=true;
                refWinModal.current.setState(
                  refWinModal.current.defState,
                  ()=>{                            
                    getModalActivationConfirm(
                      refWinModal,
                      {
                        email,
                        password,
                        activateCodeConfirmType:'rememberPwd'
                      },
                      response3.data,
                      getAuthGen,
                      setModalActivationConfirmRes
                    );
                  }
                );
              }
              else if (response3.data.hasOwnProperty('txt')) {
                errTxt=txs(response3.data.txt);  
              }
            }
            if (!prOk) {
              refInputEmail.current.setState({isInvalid:true,invalidText:errTxt});  
            }
          });
        }
      },
      body:<Container fluid>
              <Row>
                <BootstrapInput
                  ref={refInputEmail}
                  obj={{
                    label:'Email',
                    id:"inputPhone",
                    type:'email',
                    style:{width:'15rem'},
                    required:true,
                    checkText:true,
                    /*placeholderDef:'8(xxx)xxx-xx-xx',
                    beforeCheckValue:(value,flBlur,thisIBC)=>{
                      if ((typeof value==='string') && (value.length>1)) {
                        const sF=value.substring(0,2);
                        if (sF==='+7') {
                          value='8'+value.substring(2);
                          thisIBC.setState({value});   
                        }
                      }
                      return value;
                    }*/
                  }}
                />                                              
              </Row>
              <Row>
                <BootstrapInput
                  ref={refInputPassword}
                  obj={{
                    label:tx('common.newPwd'),
                    id:"inputPassword",
                    style:{width:'15rem'},
                    type:"string",
                    checkText:true,                      
                    required:true,
                    minlength:8,
                    maxlength:32,
                    patternCustom:new RegExp(getPatternForLKK().pattern),
                    patternTxt:getPatternForLKK().patternTxt,
                    styleDivForIBCDef:{marginBottom:0}                      
                  }}
                />
                <ButtonGenPwd/>
              </Row>
              <Row>
                <Captcha 
                  ref={refCaptchaReg}
                  obj={{
                    inputStyle:{width:'15rem'},
                    componentDidMount:(resHG,thisVC)=>{
                      if (!resHG) {
                        refWinModal.current.setState(
                          {...refWinModal.current.defState},
                          ()=>{
                            refWinModal.current.setState({
                              modalShow:true,
                              nextButtonDisplay:'none',
                              size:'sm', 
                              header:tx('common.message'),
                              body:tx('common.captchaRate')                               
                            })
                          }
                        )                        
                      }  
                    }
                  }}
                />
              </Row>
            </Container>
    });  
  }

  const handleEnter=()=>{
    setResultAuth('');
    setTypeEnter(1);
  } 
  
  const WinGen=()=>{
    if (typeEnter===1) {
      const loginTitle=tx('enter.loginTitle');
      return <div id="login" className="login">
              <h2>{tx('enter.authTitle')}</h2>
              <div className="divUsrPwd">
                <img htmlFor="user" className="icon-user" src={EnterLogin} title={loginTitle} alt={tx('enter.loginPlaceholder')} />
                <input className="user" id="user" title={loginTitle} placeholder={tx('enter.loginPlaceholder')}/>
                <img htmlFor="password" className="icon-user" src={EnterPassword} title={tx('common.password')} alt={tx('common.password')}/>
                <input type="password" className="password" id="password" placeholder={tx('common.password')}/>
                <input type="submit" value={tx('enter.signIn')} className="but_enter" onClick={()=>butEnterClick()}/>
                <a 
                  onClick={()=>handleRemember()}
                  style={{...linkCenter,top:'8.7rem'}}
                  title={tx('enter.toRestore')}
                  className='link-animation'
                >{tx('enter.forgotPwd')}</a>
                {(regOn) && <a
                  onClick={()=>{
                    userCard(
                      refWinModal,
                      refAlertPlus,
                      undefined,
                      'add',
                      (params)=>{
                        params.funcName='setUser';
                        getAuthGen(params).then((response)=>{
                          const errTxtDef=tx('enter.regError');
                          let errTxt='';
                          if (typeof response?.data==='object') {
                            if (response.data?.user_id===-7) {
                              refWinModal.current.setState(
                                refWinModal.current.defState,
                                ()=>{
                                  params.activateCodeConfirmType='registration'; 
                                  getModalActivationConfirm(
                                    refWinModal,
                                    params,
                                    response.data,
                                    getAuthGen,
                                    setModalActivationConfirmRes
                                  ); 
                                }
                              );                                   
                            }
                            else if (typeof response.data?.err==='string') {
                              errTxt=txs(response.data.err);
                            }
                            else {
                              errTxt=errTxtDef; 
                            }
                          }
                          else {
                            errTxt=errTxtDef;              
                          }
                          if (errTxt!=='')
                            refAlertPlus.current.handleShow(errTxt);
                        });
                      },
                      true
                    )
                  }}
                  style={{...linkCenter,top:'9.8rem'}}
                  title={tx('enter.toRegister')}
                  className='link-animation'
                >{tx('enter.register')}</a>}
                <label style={{position:'absolute',top: '7.5rem',color:'white',left:'7%',fontSize:'14px',textShadow: '0 1px red'}}>{txs(resultAuth)}</label>
              </div>
          </div>
    }
    else if (typeEnter===2) {
      const emailTitle=tx('enter.emailTitle');
      return <div id="login" className="login">
              <h2 style={{margin: '1rem 0',fontSize: '1.5rem'}}>{tx('enter.pwdRestore')}</h2>
              <div className="divUsrPwd">
                <img htmlFor="email" className="icon-user" src={Email} title={emailTitle} alt="Email" style={{height: '2rem',marginTop: '0.4rem'}}/>
                <input 
                  className="user" 
                  id="email" 
                  type="email" 
                  style={{paddingLeft: '4rem'}} 
                  placeholder="Email" 
                  title={emailTitle}
                />
                {/*<img htmlFor="captcha" className="icon-user" src={EnterPassword} title={tx('common.password')} alt={tx('common.password')}/>*/}
                {/*CaptchaSvg(captcha,captchaRefresh,typeEnter)
                <input type="string" className="password" id="captcha" placeholder={(captcha.type===1)?"Код":'Решение'} title="Введите код на картинке" style={{paddingLeft:'9.1rem',fontSize:'0.9rem'}}/>
                <input type="submit" style={{fontSize:'12px'}} value="Отправить" className="but_enter" title="Отправить на указанный Email новый временный пароль" onClick={()=>handleRememberSend()}/>
                */}                
                <a 
                  onClick={()=>handleEnter()}
                  style={{...linkCenter,top:'8.7rem'}}
                  title={tx('enter.toLogin')}
                  className='link-animation'
                >{tx('enter.login')}</a>
                {(regOn) && <a
                  onClick={()=>{/*handleRegistration(1)*/}}
                  style={{...linkCenter,top:'9.8rem'}}
                  title={tx('enter.toRegister')}
                  className='link-animation'
                >{tx('enter.register')}</a>}
                <label style={{position:'absolute',top: '7.5rem',color:'white',left:'7%',fontSize:'14px',textShadow: '0 1px red'}}>{txs(resultAuth)}</label>
              </div>
          </div>
    }
    else {
      return null;
    }
  }

  const langSelectTarget=document.getElementById('public-lang-select'),
        langSelect=<LangSelect
          className='lang-select-enter'
          title={tx('common.lang')}
          onSelect={(lang)=>setLang(lang)}
        />;
  return(
    <div className="backgroundContainer">
      <Loading ref={refLoading}/>
      <AlertPlus ref={refAlertPlus}/>
      <ConfirmPlus ref={refConfirmPlus}/>
      <WinModal ref={refWinModal}/>
      <CustomWaitWindow ref={refCustomWaitWindow}/>
      <Auth2faModal
        data={twoFa}
        onSubmit={handleTwoFaSubmit}
        onResend={handleTwoFaResend}
        onCancel={closeTwoFa}
      />
      <div className="loginContainer">
        <div className="enterContent">
          <h1 className="enterTitle">{tx('description')}</h1>
          {WinGen()}
          {((import.meta.env.VITE_PERSONAL_USE_NOTICE==='1') && (regOn===false) && (typeEnter===1)) && (
            <div className="enterPersonalUse">
              {tx('enter.personalUseNotice')}
              <small>
                <a href="https://www.consultant.ru/document/cons_doc_LAW_61798/9ab7abe2b9fe407f507610f7e6e14a951d575585/" target="_blank" rel="noopener noreferrer">{tx('enter.personalUseLaw')}</a>
                {' · '}
                <a href="https://www.consultant.ru/document/cons_doc_LAW_166887/01145a52348f9b8a2e4a8492d2d6aa5e20be5c01/" target="_blank" rel="noopener noreferrer">{tx('enter.personalUseDecree')}</a>
              </small>
              <p>{tx('enter.selfHost', {
                project:<a href="https://github.com/EvgenyiRa/flow-ra" target="_blank" rel="noopener noreferrer">{tx('enter.selfHostProject')}</a>,
                guide:<a href="#documentation">{tx('enter.selfHostGuide')}</a>
              })}</p>
            </div>
          )}
          {(enterContacts.length>0) && <div className="enterContacts">
            <span>{tx('enter.contactPrompt')}</span>
            <span className="enterContactsLinks">
              {enterContacts.map(({label,href},index)=>(
                <Fragment key={label}>
                  {(index>0) && <span aria-hidden="true">/</span>}
                  <a href={href} target={(href.startsWith('mailto:'))?undefined:'_blank'} rel="noopener noreferrer">{label}</a>
                </Fragment>
              ))}
            </span>
          </div>}
        </div>
      </div>
      {(langSelectTarget)?createPortal(langSelect,langSelectTarget):langSelect}
      <PWAInstallButton/>
    </div>
  );
}

export default Enter;
