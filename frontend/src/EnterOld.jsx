import { useState,useRef,useEffect } from 'react';
import './styles/App.scss';
import './styles/enter.css';
import EnterLogin from './img/enter_login.png';
import EnterPassword from './img/enter_password.png';
import Email from './img/email.png';
import { BiRefresh } from 'react-icons/bi';
import AlertPlus from './components/AlertPlus';
import WinModal from './components/WinModal';
import Container from 'react-bootstrap/Container';
import Row from 'react-bootstrap/Row';
import {setAuth,getCaptcha,getDataServer} from './system.js';

import $ from 'jquery';

function Enter({setIsAuth}) {
  const refAlertPlus=useRef(),
        refWinModal=useRef();
  const [resultAuth,setResultAuth]=useState('');
  const [typeEnter,setTypeEnter]=useState(1);
  const [captcha,setCaptcha]=useState(undefined);
  const [emailTxt,setEmailTxt]=useState('');
  const [loginTxt,setLoginTxt]=useState('');
  const [pwdTxt,setPwdTxt]=useState('');
  const butEnterClick=async ()=>{
    let userL=document.getElementById('user').value.trim(),
        passwordL=document.getElementById('password').value.trim();
    if ((userL.length>0) & (passwordL.length>0)) {
      const resAuth=await setAuth(userL,passwordL);
      if (resAuth.authorization!==1) {
        setResultAuth(resAuth.message);
      }
      setIsAuth(resAuth.authorization);
    }
    else {
      setResultAuth('Заполните поля "Логин" и "Пароль"');
    }
  }

  useEffect(() => {
    const emailIn=$('#email'),
          loginIn=$('#user'),
          pwdIn=$('#password');
    if (emailIn.length>0) {
      $(emailIn).val(emailTxt);
    }
    if (loginIn.length>0) {
      $(loginIn).val(loginTxt);
    }
    if (pwdIn.length>0) {
      $(pwdIn).val(pwdTxt);
    }
  },[emailTxt,captcha,resultAuth,loginTxt,pwdTxt]);

  const setCaptchaState=async (typeEnterIn,typeGet,emailIn,loginIn,pwdIn,errTxtIn)=>{
    let errTxt='',
        captchaKey=null;
    if (typeof errTxtIn==='string') {
      errTxt=errTxtIn;  
    }        
    if (typeGet===2) {
      if (!!captcha) {
        if (captcha.hasOwnProperty('key')) {
          captchaKey=captcha.key; 
        } 
      }
      if (!!emailIn) {
        setEmailTxt(emailIn);
      }
      if (!!loginIn) {
        setLoginTxt(loginIn);
      }
      if (!!pwdIn) {
        setPwdTxt(pwdIn);
      }
    }
    else {
      setResultAuth('');
      setEmailTxt('');    
    }    
    const captchaRes=await getCaptcha(captchaKey);
    if (captchaRes!==false) {
      if (captchaRes.hasOwnProperty('err')) {
        errTxt+=((errTxt!=='')?'; ':'')+captchaRes.err;
      }
      else {     
        setCaptcha(captchaRes);            
      }
      if (typeGet===1) {     
        setTypeEnter(typeEnterIn);
      }
    }
    else {
      errTxt+=((errTxt!=='')?'; ':'')+'Не удалось получить капчу';
    }
    if ((errTxt!=='') & (typeGet===1)) {
      refAlertPlus.current.handleShow(errTxt);
      setTypeEnter(1);
    }
    else if (typeGet===2) {
      setResultAuth(errTxt);
    }  
  }

  const handleRemember=async (typeGet)=>{
    setCaptchaState(2,typeGet);  
  }

  const checkEmail=(emailIn)=>{
    const re = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9]){0,61}\.?[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$/;
    return re.test(emailIn); 
  }

  const handleRememberSend=async ()=>{
    const email=document.getElementById('email').value.trim(),
          captchaTxt=document.getElementById('captcha').value.trim().toUpperCase();
    setEmailTxt(email); 
    if ((email.length>0) & (captchaTxt.length>0)) {
      if (checkEmail(email)) {
        let errTxt='Произошла неизвестная ошибка',
            validAction=false;          
        $.ajax({
          type: "POST",
          url: `${window.location.protocol}//${getDataServer()}/auth/rem_pwd`,
          dataType:'json',
          data: JSON.stringify({email,captchaKey:captcha.key,captchaTxt}),
          success: function(data) {
            let prErr=false;
            if (data.hasOwnProperty('data')) {
              if (data.data.hasOwnProperty('res')) {
                if (!data.data.res) {
                  if (data.data.hasOwnProperty('txt')) {
                    prErr=true;
                    errTxt=data.data.txt; 
                  }
                  if (data.data.hasOwnProperty('validAction')) {
                    validAction=data.data.validAction; 
                  }  
                }
                else {
                  refAlertPlus.current.handleShow(`На email ${email} отправлен новый пароль`)
                  setTypeEnter(1);
                  setResultAuth('');
                  return true; 
                }
              }
            }
            if (prErr) {
              captchaRefresh(errTxt);
            }
            else {
              captchaRefresh(errTxt);  
            }
          },
          error: function(xhr, status, error) {
            console.log('Err rem_pwd',xhr, status, error);
            setResultAuth(errTxt);
          }
        });
      }
      else {
        setResultAuth('Email не соответствует формату');  
      }
    }
    else {
      setResultAuth('Заполните поля "Email" и "Капча"');
    }    
  }

  const handleRegistration=(typeGet)=>{
    setCaptchaState(3,typeGet);
  }

  const handleEnter=()=>{
    setResultAuth('');
    setTypeEnter(1);
  }

  const captchaRefresh=(txtIn)=>{
    setCaptchaState(
      typeEnter,
      2,
      document.getElementById('email').value.trim(),
      (typeEnter===3)?document.getElementById('user').value.trim():undefined,
      (typeEnter===3)?document.getElementById('password').value.trim():undefined,
      txtIn,
    );
  }

  const CaptchaSvg=()=>{
    try {
      if (!!captcha) {
        if (!!captcha.data) {
          return <div className="captcha-block">
                  <div 
                    htmlFor="captcha" 
                    className="icon-user captcha" 
                    dangerouslySetInnerHTML={{ __html: captcha.data }}
                    title="Введите код на картинке"
                    style={(typeEnter===3)?{top:'12rem'}:{}}
                  />
                  <BiRefresh 
                    className='captcha-upd' 
                    title="Обновить капчу"
                    onClick={()=>captchaRefresh()}
                    style={(typeEnter===3)?{top:'12rem'}:{}}
                  />
                </div>
        }
      }
    } catch (err) {
      console.error('Err getCaptcha',err);      
    }    
    return null;
  }

  const handleRegistrationRun=()=>{
    const login=document.getElementById('user').value.trim(),
          email=document.getElementById('email').value.trim(),
          pwd=document.getElementById('password').value.trim(),
          captchaTxt=document.getElementById('captcha').value.trim().toUpperCase();
    setEmailTxt(email); 
    setLoginTxt(login);
    setPwdTxt(pwd);
    if ((login.length>0) & (email.length>0) & (pwd.length>0) & (captchaTxt.length>0)) {
      const resCheckEmail=checkEmail(email),
            loginRe = /[^a-z0-9_\-]/gi,
            pwdRe = /[^a-z0-9_\-]/gi,
            resCheckLogin=(!loginRe.test(login)) && (login.length<61) && (login.length>2),
            resCheckPwd=(!pwdRe.test(pwd)) && (pwd.length<61) && (pwd.length>5);
      if ((resCheckEmail) && (resCheckLogin) && (resCheckPwd)) {
        let errTxt='Произошла неизвестная ошибка',
            validAction=false;          
        $.ajax({
          type: "POST",
          url: `${window.location.protocol}//${getDataServer()}/auth/reg_run`,
          dataType:'json',
          data: JSON.stringify({login,email,pwd,captchaKey:captcha.key,captchaTxt}),
          success: function(data) {
            let prErr=false;            
            if (data.hasOwnProperty('data')) {
              if (data.data.hasOwnProperty('res')) {
                if (!data.data.res) {
                  if (data.data.hasOwnProperty('txt')) {
                    prErr=true;
                    errTxt=data.data.txt; 
                  }
                  if (data.data.hasOwnProperty('validAction')) {
                    validAction=data.data.validAction; 
                  }  
                }
                else {
                  refAlertPlus.current.handleShow(`На email ${email} отправлена ссылка для подтверждения регистрации`)
                  setTypeEnter(1);
                  setResultAuth('');
                  return true; 
                }
              }
            }
            if (prErr) {
              //setResultAuth(errTxt);
              captchaRefresh(errTxt);
            }
            else {
              captchaRefresh(errTxt);  
            }
          },
          error: function(xhr, status, error) {
            console.log('Err rem_pwd',xhr, status, error);
            setResultAuth(errTxt);
          }
        });
      }
      else {
        let begMsg='';
        if (!resCheckLogin) {
          begMsg='Логин';  
        }        
        if (!resCheckPwd) {
          begMsg+=((begMsg!=='')?', ':'')+'Пароль';  
        }
        if (begMsg!=='') {
          begMsg+=` не соответствует формату (только символы латинского алфавита, цифры, "_","-", от 3 для логина, от 6 для пароля до 60 штук)`;
        }
        if (!resCheckEmail) {
          begMsg+=((begMsg!=='')?'; ':'')+'Email не соответствует принятому формату';  
        }
        setResultAuth(begMsg);  
      }
    }
    else {
      setResultAuth('Заполните все поля');
    }  
  }

  const WinGen=()=>{
    if (typeEnter===1) {
      const loginTitle="Логин/email";
      return <div id="login" className="login">
              <h2>Авторизация</h2>
              <div className="divUsrPwd">
                <img htmlFor="user" className="icon-user" src={EnterLogin} title={loginTitle} alt="Логин" />
                <input className="user" id="user" title={loginTitle} placeholder="Логин/Email"/>
                <img htmlFor="password" className="icon-user" src={EnterPassword} title="Пароль" alt="Пароль"/>
                <input type="password" className="password" id="password" placeholder="Пароль"/>
                <input type="submit" value="Войти" className="but_enter" onClick={()=>butEnterClick()}/>
                <a 
                  onClick={()=>handleRemember(1)}
                  style={{
                    top: '8.7rem',
                    position: 'absolute',                  
                    left: '4.5rem'
                  }}
                  title="Перейти к восстановлению пароля"
                  className='link-animation'
                >Забыли пароль?</a>
                <a 
                  onClick={()=>handleRegistration(1)}
                  style={{
                    top: '9.8rem',
                    position: 'absolute',
                    left: '5.7rem'
                  }}
                  title="Перейти к регистрации"
                  className='link-animation'
                >Регистрация</a>
                <label style={{position:'absolute',top: '7.5rem',color:'white',left:'7%',fontSize:'14px',textShadow: '0 1px red'}}>{resultAuth}</label>
              </div>
          </div>
    }
    else if (typeEnter===2) {
      const emailTitle="Email, указанный при регистрации";
      return <div id="login" className="login">
              <h2 style={{margin: '1rem 0',fontSize: '1.5rem'}}>Восстановление пароля</h2>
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
                {/*<img htmlFor="captcha" className="icon-user" src={EnterPassword} title="Пароль" alt="Пароль"/>*/}
                <CaptchaSvg/>
                <input type="string" className="password" id="captcha" placeholder={(captcha.type===1)?"Код":'Решение'} title="Введите код на картинке" style={{paddingLeft:'9.1rem',fontSize:'0.9rem'}}/>
                <input type="submit" style={{fontSize:'12px'}} value="Отправить" className="but_enter" title="Отправить на указанный Email новый временный пароль" onClick={()=>handleRememberSend()}/>
                <a 
                  onClick={()=>handleEnter()}
                  style={{
                    top: '8.7rem',
                    position: 'absolute',                  
                    left: '7.5rem'
                  }}
                  title="Перейти на страницу входа"
                  className='link-animation'
                >Вход</a>
                <a 
                  onClick={()=>handleRegistration(1)}
                  style={{
                    top: '9.8rem',
                    position: 'absolute',
                    left: '5.7rem'
                  }}
                  title="Перейти к регистрации"
                  className='link-animation'
                >Регистрация</a>
                <label style={{position:'absolute',top: '7.5rem',color:'white',left:'7%',fontSize:'14px',textShadow: '0 1px red'}}>{resultAuth}</label>
              </div>
          </div>
    }
    else if (typeEnter===3) {
      const emailTitle="Email, на который придет ссылка для подтверждения аккаунта",
            loginTitle="Логин/email";
      const getAgreementModal=()=>{
        console.log('location',window.location);
        refWinModal.current.setState({
          modalShow:true,
          header:'Пользовательское соглашение',
          nextButtonDisplay:'none',
          body:<Container fluid>
                  <Row>1. Основные понятия и определения</Row>
                  <Row style={{paddingLeft:'1rem'}}>1.1. Сайт – программный комплекс в сети Интернет.</Row>
                  <Row style={{paddingLeft:'1rem'}}>1.2. Пользователь Сайта (Пользователь) – любое лицо, осуществляющее доступ к Сайту посредством сети Интернет.</Row>
                  <Row style={{paddingLeft:'1rem'}}>1.3. Владелец Сайта – Физическое лицо являющееся владельцем доменного имени "{window.location.hostname}".</Row>
                  <Row style={{paddingLeft:'1rem'}}>1.4. Владелец Сайта и Пользователь Сайта в дальнейшем совместно именуются "стороны", а по отдельности – "сторона".</Row>
                  <Row style={{paddingLeft:'1rem'}}>1.5. Администрация Сайта (Администрация Системы) – лица, уполномоченные Владельцем Сайта на осуществление управления Сайтом и иные действия, связанные с его использованием. Администрация Сайта действует от имени Владельца Сайта, если иное не будет указано отдельно.</Row>
                  <Row style={{paddingLeft:'1rem'}}>1.6. Веб-приложение – раздел Сайта, доступный Пользователю после регистрации,
                  посредством которого Пользователь осуществляет управление своей учетной записью (аккаунтом), мониторинг и контроль пользователей, 
                  у которых установлено дополнительное программное обеспечение (ПО), находящееся на странице https://github.com/EvgenyiRa/f-control-client (далее "Контролируемые пользователи").</Row>
                  <Row>2. Настоящее Пользовательское Соглашение (ПС) является основным документом, регламентирующим использование Пользователем услуг (сервисов) и контента Веб-приложения. ПС является юридически обязывающим договором между Пользователем и Владельцем Сайта.</Row>
                  <Row>3. "{window.location.hostname}" предлагает Пользователям свои услуги на условиях, являющихся предметом настоящего ПС. ПС может быть изменено администрацией "{window.location.hostname}" без какого-либо специального уведомления, новая редакция ПС вступает в силу по истечении 3 (трех) дней с момента ее размещения, если иное не предусмотрено новой редакцией ПС. Действующая редакция ПС всегда находится на странице по адресу {window.location.origin}</Row>
                  <Row>4. Информация о Контролируемых пользователях получается по специальным алгоритмам, не гарантирующим 100% достоверность (возможно наличие ошибок при подсчетах). Сайт носит исключительно информационно-справочный характер и ни при каких условиях не является публичной офертой, определяемой положениями Статьи 437. Гражданского кодекса Российской Федерации.</Row>
                  <Row>5. Пользователем Системы является любое лицо, загрузившее на свой компьютер любую страницу сайта {window.location.hostname} , а также страницу любого его поддомена.</Row>
                  <Row>6. Зарегистрированным пользователем является Пользователь, получивший персональные Логин и Пароль для доступа к специальным сервисам сайта, регистрация которого подтверждена администрацией Системы(выполняется автоматически в разделе Регистрация). Администрация Системы оставляет за собой право не подтверждать регистрацию Пользователя в Системе без объяснения причин.</Row>
                  <Row style={{paddingLeft:'1rem'}}>6.1. Зарегистрированному пользователю Системы доступны следующие функции:</Row>
                  <Row style={{paddingLeft:'3rem'}}>6.1.1. Просмотр данных, указанных при регистрации, смена пароля.</Row>
                  <Row style={{paddingLeft:'3rem'}}>6.1.2. Мониторинг и управление Контролируемыми пользователями по параметрам:</Row>
                  <Row style={{paddingLeft:'5rem'}}>6.1.2.1. Общее время активности.</Row>
                  <Row style={{paddingLeft:'5rem'}}>6.1.2.2. Время активных окон в привязке к процессам, создающим эти окна.</Row>
                  <Row style={{paddingLeft:'5rem'}}>6.1.2.3. Посещенные страницы интернета посредством браузера Google Chrome с указанием времени просмотра посещенной страницы (только мониторинг, без ограничения).</Row>
                  <Row style={{paddingLeft:'3rem'}}>6.1.3. Получить скриншот экрана Контролируемого пользователя (с маскимальной частотой ограниченной Администрацией по своему усмотрению)</Row>                  
                  <Row style={{paddingLeft:'1rem'}}>6.3. Зарегистрированному пользователю Системы запрещено:</Row>
                  <Row style={{paddingLeft:'3rem'}}>6.3.1. Передавать полученную информацию о Контролируемых пользователях (включая  антропометрические параметры) третьим лицам</Row>
                  <Row style={{paddingLeft:'3rem'}}>6.3.2. Создавать копии (электромагнитные,оптические,бумажные) информации о Контролируемых пользователях</Row>
                  <Row style={{paddingLeft:'3rem'}}>6.3.3. Размещать информацию о Контролируемых пользователях в сети интернет и любых публичных источниках информации</Row>
                  <Row>7. Загрузка любой страницы сайта, а также регистрация на сайте, является выражением согласия с данным Пользовательским соглашением.</Row>
                  <Row>8. Пользователь согласен с тем, что "{window.location.hostname}" не несет ответственности за возможные задержки в поступлении информации, сбои в работе сайта, удаление или несохранность какой-либо пользовательской персональной информации.</Row>
                  <Row>9. Для того чтобы воспользоваться услугами (сервисами) "{window.location.hostname}", необходимо иметь компьютер и доступ в Интернет. Все вопросы приобретения прав доступа в Интернет, покупки и наладки для этого соответствующего оборудования и программных продуктов решаются Пользователем самостоятельно и не подпадают под действие ПС.</Row>
                  <Row>10. Все материалы, представленные на сайте (если нет указания на авторство другого лица), являются интеллектуальной собственностью владельца сайта и охраняются нормативными актами российского и международного права в области защиты авторских прав.</Row>
                  <Row>11. Любое нарушение посетителями правил использования материалов сайта влечет для нарушителей гражданскую, административную и/или уголовную ответственность в порядке, установленном действующим законодательством Российской Федерации.</Row>
                  <Row>12. В случае передачи полученной информации о Контролируемых пользователях третьим лицам или её (полученной информации) публикации в сети интернет 
                    или иных публичных источниках информации Пользователь обязуется выплатить штраф администрации "{window.location.hostname}" в размере 1000 МРОТ 
                    (минимальный размер оплаты труда) и компенсировать любые денежные расходы (как администрации сайта так и Контролируемых пользователей) 
                    на компенсацию ущерба от описанных действий Пользователя в этом пункте.</Row>
                  <Row>13. Администрация сайта не несет никаких обязательств по обеспечению конфиденциальности в отношении информации, размещенной на сайте, если не имеется договоренности об обратном или соответствующих требований действующего законодательства.</Row>
                  <Row>14. Ни при каких обстоятельствах администрация сайта {window.location.hostname} не несет ответственности за ущерб, убытки или расходы, возникшие в связи с настоящим сайтом, его использованием или невозможностью использования, а также с использованием информации, размещенной на сайте.</Row>
                  <Row>15. Администрация сайта {window.location.hostname} оставляет за собой право на изменение информации на данном сайте без предупреждения.</Row>
                  <Row>16. Пользователь признает и соглашается с тем, что информационная система {window.location.hostname} и все необходимые программы, базы данных защищены авторскими правами, торговыми марками, патентами, законами об интеллектуальной собственности и прочими соответствующими российскими и международными законами.</Row>
                  <Row>17. В соответствии с условиями настоящего Соглашения Вы имеете право:</Row>
                  <Row style={{paddingLeft:'1rem'}}>17.1. Осуществлять мониторинг и управление Контролируемыми пользователями без возможности дальнейшей передачи полученных данных третьим лицам их (полученных данных) публикации в сети интернет или иных публичных истониках информации.</Row>
                  <Row>18. В соответствии с условиями настоящего Соглашения Вы не имеете права:</Row>
                  <Row style={{paddingLeft:'1rem'}}>18.1. Использовать полученную информацию о Контролируемых пользователях в аналогичных информационных ресурсах, как в сети Интернете, так и в любых других источниках информации.</Row>
                  <Row style={{paddingLeft:'1rem'}}>18.2. Использовать любую информацию полученную из закрытых разделов сайта, в аналогичных информационных ресурсах, как в сети Интернете, так и в любых других источниках информации.</Row>
                  <Row style={{paddingLeft:'1rem'}}>18.3. Передавать полученную информацию о Контролируемых пользователях третьим лицам.</Row>
                  <Row style={{paddingLeft:'1rem'}}>18.4. Передавать Логин (или E-Mail) и Пароль, выданные Пользователю для доступа к Личному кабинету(аккаунту), другим лицам, если это не оговорено дополнительно.</Row>
                  <Row>19. В случае если мониторинг у управление Контролируемыми пользователями были реализованы за материальное вознаграждение без согласия Администрации 
                    сайта {window.location.hostname} Пользователь обязуется выплатить штраф администрации "{window.location.hostname}" в размере 1000 МРОТ (минимальный размер оплаты труда)</Row>
                  <Row>20. В случае, обнаружения фактов передачи Пользователем(ями) Логина(ов) и Пароля(ей), любой информации, полученной из разделов сайта доступных после Регистрации, третьим лицам – доступ к разделу сайта Веб-приложение  Пользователю(ям) будет немедленно прекращен, без предварительного уведомления.</Row>
                  <Row>21. Администрация "{window.location.hostname}" может посылать своим Пользователям информационные сообщения.</Row>
                  <Row>22. Администрация "{window.location.hostname}" оставляет за собой право удалить Пользователей, которые не использовали свой доступ в течение долгого времени (любой период на усмотрение Администрации сайта).</Row>
                  <Row>23. Администрация "{window.location.hostname}" оставляет за собой право прекратить действие Логина и Пароля Пользователя на любой из служб и удалить любой контент по любой причине, в том числе при неиспользовании доступа или при нарушении ПС.</Row>
                  <Row>24. На "{window.location.hostname}" могут содержаться ссылки на другие ресурсы. Пользователь признает и соглашается с тем, что "{window.location.hostname}" не несет никакой ответственности за доступность и содержание этих ресурсов, а также за любые последствия, связанные с использованием контента этих ресурсов.</Row>
                  <Row>25. Признание судом какого-либо положения ПС недействительным или не подлежащим принудительному исполнению не влечет недействительности или неисполнимости иных положений Пользовательского Соглашения.</Row>
                  <Row>26. Пользователь признает, что все виды ответсвенности за использование данного Веб-приложения с целью мониторинга и управления Контролируемыми пользователями лежат на нем (Пользователе).</Row>
                  <Row><b>Условия на обработку персональных данных.</b></Row>
                  <Row>1. Принимая условия настоящего Соглашения, пользователь даёт своё согласие физическому лицу Рассадников Евгений Алексеевич (дата рождения 7.02.1987г., ИНН: 362084496520) на сбор, хранение и обработку своих персональных данных, указанных путём заполнения веб-форм на сайте {window.location.hostname} и его поддоменов *.{window.location.hostname} (далее — Сайт). Под персональными данными понимается любая информация, относящаяся к прямо или косвенно определённому или определяемому физическому лицу (гражданину).</Row>
                  <Row>2. Пользователь также даёт своё согласие на обработку и трансграничную передачу персональных данных подрядной организации Компании для отправки маркетинговых и информационных рассылок.</Row>
                  <Row>3. Основанием для обработки персональных данных являются: статья 24 Конституции РФ и статья 6 Федерального закона № 152-ФЗ «О персональных данных» с дополнениями и изменениями.</Row>
                  <Row>4. В ходе обработки с персональными данными будут совершены следующие операции: сбор, хранение, уточнение, передача, блокирование, удаление, уничтожение — все упомянутые действия только в целях, указанных в п. 2 настоящего Соглашения.</Row>
                  <Row>5. Компания обязуется не передавать полученную от Пользователя информацию третьим лицам. Не считается нарушением предоставление персональных данных третьим лицам, действующим на основании договора с Компанией, для исполнения обязательств перед Пользователем и только в рамках настоящего Соглашения.</Row>
                  <Row>6. Персональные данные хранятся и обрабатываются до завершения всех необходимых процедур либо до ликвидации Компании.</Row>
                  <Row>7. Согласие может быть отозвано Пользователем или его представителем путём направления письменного заявления в Компанию по электронному адресу support@{window.location.hostname}. Пользователь также может отказаться от получения электронных сообщений, используя ссылку «Отписаться», расположенную в конце каждого письма.</Row>
                  <Row>8. Пользователь принимает политику использования файлов cookies, используемую на Сайте, и даёт согласие на получение информации об IP-адресе и иных сведений о его активности на Сайте. Данная информация не используется для установления личности Пользователя.</Row>
                  <Row>9. Компания при обработке персональных данных принимает необходимые и достаточные организационные и технические меры для защиты персональных данных от неправомерного доступа к ним, а также от иных неправомерных действий в отношении персональных данных.</Row>                  
                </Container>   
        });
      };
      const errSize=0.8;
      let shift=Math.floor(resultAuth.length/41);
      shift=(shift>0)?(shift*errSize)+errSize:0;
      return <div id="login" className="login" style={{height:`${25+shift}rem`,marginTop:'-12.5em'}}>
              <WinModal ref={refWinModal}/>
              <h2 style={{margin: '1rem 0',fontSize: '1.5rem'}}>Регистрация</h2>
              <div className="divUsrPwd">
                <img htmlFor="user" className="icon-user" src={EnterLogin} title={loginTitle} alt="Логин" />
                <input className="user" id="user" title={loginTitle} placeholder="Логин"/>
                <img htmlFor="email" className="icon-user" src={Email} title={emailTitle} alt="Email" style={{height: '2rem',marginTop: '0.4rem',top:'4rem'}}/>
                <input 
                  className="user" 
                  id="email" 
                  type="email" 
                  style={{paddingLeft: '4rem',top:'4rem'}} 
                  placeholder="Email" 
                  title={emailTitle}
                />
                <img htmlFor="password" className="icon-user" src={EnterPassword} title="Пароль" alt="Пароль" style={{top:'8rem'}}/>
                <input type="password" className="password" id="password" placeholder="Пароль" style={{top:'8rem'}}/>
                <CaptchaSvg/>
                <input type="string" className="password" id="captcha" placeholder={(captcha.type===1)?"Код":'Решение'} title="Введите код на картинке" style={{paddingLeft:'9.1rem',fontSize:'0.9rem',top:'12rem'}}/>
                <input type="submit" style={{fontSize:'12px',top:'12rem'}} value="Далее" className="but_enter" title="Отправить на указанный Email ссылку на активацию аккаунта" onClick={()=>handleRegistrationRun()}/>
                <div className='agreement' style={{top: `${17+shift}rem`}}>Нажимая "Далее", вы принимаете&nbsp;
                  <a 
                    onClick={()=>getAgreementModal()}
                    style={{                      
                      /*position: 'absolute',                  
                      left: '4.5rem'*/
                    }}
                    title="Перейти к прочтению пользовательского соглашения"
                    className='link-animation'
                  >пользовательское соглашение</a>
                </div>
                <a 
                  onClick={()=>handleRemember(1)}
                  style={{
                    top: `${18.9+shift}rem`,
                    position: 'absolute',                  
                    left: '4.5rem'
                  }}
                  title="Перейти к восстановлению пароля"
                  className='link-animation'
                >Забыли пароль?</a>
                <a 
                  onClick={()=>handleEnter()}
                  style={{
                    top: `${20+shift}rem`,
                    position: 'absolute',                  
                    left: '7.5rem'
                  }}
                  title="Перейти на страницу входа"
                  className='link-animation'
                >Вход</a>
                <label style={{position:'absolute',top: '15.5rem',color:'white',left:'7%',fontSize:`${errSize}rem`,textShadow: '0 1px red'}}>{resultAuth}</label>
              </div>
          </div>
    }
    else {
      return null;
    }
  }

  return(
    <div className="backgroundContainer">
      <AlertPlus ref={refAlertPlus}/>
      <div className="loginContainer">        
        <WinGen/>
      </div>
    </div>
  );
}

export default Enter;
