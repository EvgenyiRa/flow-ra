import {init,api,wsClose,beginLogout,markOfflineBoot} from './ws.js';
import {decode} from 'msgpackr';
import usePwaInstallButton from './store/pwaInstallButton';
import useConnectionStore from './store/connection';
import {hasSessionPrivateKey,clearSessionKeys} from './sessionKey.js';
import {langStorageKey,tx} from './i18n.js';

const dataServer=window.location.protocol+'//'+window.location.host;
const cachedUserKey='cachedUser';
let userInfo,
    tagExit=false,
    prErrorData=false,
    authorization=undefined;

//срок авторизации увеличен с 8 часов до 30 дней (720 часов)
const houreLifeCookies = 24*30;
export { houreLifeCookies };

//кэш базовых данных профиля для офлайн-загрузки оболочки PWA (без чувствительных токенов и сообщений)
const saveCachedUser=(user)=>{
  if ((!user) || (typeof user!=='object') || (!user.id)) {
    return;
  }
  try {
    localStorage.setItem(cachedUserKey,JSON.stringify({
      id:user.id,
      fio:user.fio || '',
      login:user.login || '',
      rights:user.rights || false,
      last_menu:user.last_menu || ''
    }));
  } catch (err) {}
};

const loadCachedUser=()=>{
  try {
    const raw=localStorage.getItem(cachedUserKey);
    if (!raw) {
      return null;
    }
    const parsed=JSON.parse(raw);
    return ((parsed) && (typeof parsed==='object') && (parsed.id))?parsed:null;
  } catch (err) {
    return null;
  }
};

export function syncAuthUser(user) {
  if ((user) && (typeof user==='object') && (user.id)) {
    userInfo=user;
    saveCachedUser(user);
  }
}

export function getDataServer() {
  return dataServer;
}

//скачивание файла по ссылке сервера (имя - из Content-Disposition ответа): браузер сохраняет поток сразу на диск,
//без накопления в памяти страницы (большие выгрузки)
export function downloadByUrl(url) {
  const link=document.createElement('a');
  link.href=url;
  link.setAttribute('download','');
  link.rel='noopener';
  link.style.display='none';
  document.body.appendChild(link);
  link.click();
  link.remove();
}

export function getTagExit() {
  return tagExit;
}

export function get_cookie(cookie_name)
{
  const escName=String(cookie_name).replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
  var results = document.cookie.match ( '(^|;) ?' + escName + '=([^;]*)(;|$)' );
  if ( results )
    return ( unescape ( results[2] ) );
  else
    return null;
}

function set_cookie( name, value, houreLife, path, domain, secure)
{
  var cookie_string = name + "=" + escape ( value );
  if ( !!houreLife )
  {
    var expires = new Date();
    expires.setMilliseconds(houreLife * 60 * 60 * 1000);
    cookie_string += "; expires=" + expires.toGMTString();
  }
  if ( path )
        cookie_string += "; path=" + escape ( path );
  if ( domain )
        cookie_string += "; domain=" + escape ( domain );
  if ( secure )
        cookie_string += "; secure";
  document.cookie = cookie_string;
}

//результат входа: {authorization 0|1, message, twoFactor, twoFactorExpired}.
//twoFactor - пароль верен (или введён неверный код), код подтверждения отправлен на email: {token,email,ttl,codeLength,triesLeft}
const applyAuthRes=async (resWsCon)=>{
  authorization=0;
  if (resWsCon.auth) {
    localStorage.setItem('keyAuth',resWsCon.keyAuth);
    syncAuthUser(resWsCon.user);
    authorization=1;
    if ((userInfo.existPP===false) && (usePwaInstallButton.getState().subscription!==null)) {
      //не сохранили полную инфу о подписке, сохраняем (ошибка не должна мешать входу)
      try {
        await api.chat.setPwaSubscriptionUser(usePwaInstallButton.getState().subscription);
      } catch (err) {
        console.log('setPwaSubscriptionUser err',err);
      }
    }
  }
  return {
    authorization,
    message:resWsCon.message,
    twoFactor:resWsCon.twoFactor,
    twoFactorExpired:(resWsCon.twoFactorExpired===true)
  };
}

//вход по логину/паролю: при верном пароле вход не выполняется - сервер отправляет код на email (результат twoFactor)
export function setAuth(login,pwd) {
  return init(login,pwd).then(applyAuthRes);
}

//второй шаг входа: код из email по token из результата setAuth
export function setAuth2fa(token,code) {
  return init(undefined,undefined,{token2fa:token,code2fa:code}).then(applyAuthRes);
}

//ключ сессии для скачивания файлов. Для кода он берётся из localStorage (keyAuth), а запросы <img>/<video>/<a download>
//к /files заголовков не передают - туда ключ уходит в cookie, а не в адресе: в адресе он попадал в журналы сервера,
//историю и в пересланные ссылки (по ним получатель скачивал вложения из всех чатов отправителя).
//Path=/files - только для скачивания файлов, SameSite=Strict - чужие сайты не получат файлы с этой cookie,
//без срока - до закрытия браузера (ставится заново при каждом успешном входе, ws.js authRes).
//Имя - как в backend_l1 (services/common.js filesKeyCookie) и nginx ($cookie_fkey)
const filesKeyCookie='fkey';

const filesKeyCookieAttrs=()=>`; Path=/files; SameSite=Strict${(window.location.protocol==='https:')?'; Secure':''}`;

export function setFilesKeyCookie(key) {
  document.cookie=`${filesKeyCookie}=${encodeURIComponent(key)}${filesKeyCookieAttrs()}`;
}

export function delFilesKeyCookie() {
  document.cookie=`${filesKeyCookie}=; Max-Age=0${filesKeyCookieAttrs()}`;
}

//очистка localStorage с сохранением настроек устройства (список камер/микрофонов и выбранные источники аудио/видео, язык интерфейса),
//cookie ключа для файлов и неэкспортируемого закрытого ключа сессии из IndexedDB (выход, недействительный ключ)
const clearLocalStorageKeepMedia=()=>{
  const keep={};
  for (const key of ['userMediaDevices','mediaSettings',langStorageKey]) {
    keep[key]=localStorage.getItem(key);
  }
  localStorage.clear();
  for (const key in keep) {
    if (keep[key]!==null) {
      localStorage.setItem(key,keep[key]);
    }
  }
  delFilesKeyCookie();
  clearSessionKeys().catch(()=>{});
}

export function getAuthorization() {
  return new Promise(async (resolve) => {
    if (typeof authorization!=='number') {
       authorization=0;
       const keyAuth=localStorage.getItem('keyAuth');
       if (keyAuth!==null) {
         const hasKey=await hasSessionPrivateKey(keyAuth);
         if (!hasKey) {
           if (localStorage.getItem('keyAuth')===keyAuth) {
             clearLocalStorageKeepMedia();
           }
           resolve(0);
           return;
         }
         const cached=loadCachedUser();
         //при офлайн-открытии PWA с сохранённой сессией и ключом открываем оболочку приложения с индикатором «Нет соединения»
         if ((typeof navigator!=='undefined') && (navigator.onLine===false) && (cached)) {
           authorization=1;
           userInfo=cached;
           markOfflineBoot();
           useConnectionStore.getState().setStatus('offline');
           resolve(1);
           return;
         }
         init(keyAuth,true).then((resWsCon) => {
            if ((resWsCon.auth) && (localStorage.getItem('keyAuth')===keyAuth)) {
                authorization=1;
                syncAuthUser(resWsCon.user);
            }
            else if ((resWsCon.invalidSession) && (localStorage.getItem('keyAuth')===keyAuth)) {
                authorization=0;
                clearLocalStorageKeepMedia();
            }
            else if ((cached) && (localStorage.getItem('keyAuth')===keyAuth)) {
                //сеть/сервер временно недоступны (сессия не отозвана) - загружаем интерфейс PWA в офлайн-режиме
                authorization=1;
                userInfo=cached;
                markOfflineBoot();
                useConnectionStore.getState().setStatus('offline');
            }
            else {
                authorization=0;
            }
            resolve(authorization);
         });
       }
       else {
          resolve(authorization);
       }
    }
    else {
        resolve(authorization);
    }
  });
}

export function delAuth() {
  const connected=beginLogout();
  //сразу синхронно очищаем локальный ключ сессии и cookie fkey (даже при обрыве сети или закрытии вкладки сессия в браузере уже сброшена)
  clearLocalStorageKeepMedia();
  authorization=0;
  userInfo=undefined;
  const finishExit=()=>{
    wsClose();
    window.location.reload();
  };
  const waitTasks=[
    Promise.race([
      clearSessionKeys().catch(()=>{}),
      new Promise((resolve)=>setTimeout(resolve,500))
    ])
  ];
  if ((connected) && (typeof api?.auth?.del==='function')) {
    try {
      waitTasks.push(Promise.race([
        Promise.resolve(api.auth.del()),
        new Promise((resolve)=>setTimeout(resolve,2500))
      ]).catch((err)=>{
        console.log('api.auth.del err',err);
      }));
    } catch (err) {
      console.log('api.auth.del err', err);
    }
  }
  Promise.all(waitTasks).finally(finishExit);
}

function delete_cookie( cookie_name ) {
  var cookie_date = new Date ( );  // Текущая дата и время
  cookie_date.setTime ( cookie_date.getTime() - 1 );
  document.cookie = cookie_name += "=; expires=" + cookie_date.toGMTString();
}

export function getParamForAPI(t_props) {
  const paramGroup=t_props.paramGroup,
        parParentID=t_props.parParentID,
        params={};
  if ((!!paramGroup) & (!!parParentID)) {
    parParentID.forEach(function(item) {
      params[item]=paramGroup[item];
    });
  }
  return params;
}

/*export function getParamForSQL(paramGroup,parParentID,data) {
      if ((!!paramGroup) & (!!parParentID)) {
        if (['mysql','pg'].indexOf(dbtype)===-1) {
          parParentID.forEach(function(item) {
            if (!Array.isArray(paramGroup[item])) {
              data.params[item]=paramGroup[item];
            }
            else {
                if (paramGroup[item].length>0) {
                  let parSimv;
                  if (dbtype==='ora') {
                      parSimv=':';
                  }
                  else if (dbtype==='mssql') {
                      parSimv='@';
                  }
                  let str_for_sql_params=parSimv+item+'_0';
                  data.params[item+'_0']=paramGroup[item][0];
                  for (var i = 1; i < paramGroup[item].length; i++) {
                    data.params[item+'_'+i]=paramGroup[item][i];
                    str_for_sql_params+=','+parSimv+item+'_'+i;
                  }
                  data.sql=data.sql.split(parSimv+item).join(str_for_sql_params);
                }
                else {
                    if (dbtype==='ora') {
                        data.params[item]='';
                    }
                    else if (dbtype==='mssql') {
                        data.params[item]=null;
                    }
                }
            }
          });
        }
        else {
          //для mysql параметры для запроса передаются знаком "?",
          //нет четкой привязки параметру, поэтому необходимо повторяющиеся параметры передать столько раз,
          //сколько они повторяются строго в последовательности, которой встречаются
          function pos_sl_simv(sql_true_v,pos_v) {
              var mass_simv=['+',' ',',',')','(',';','&','%','\'','=','|','\n','\r'];
              var pos_simv=77777;
              mass_simv.forEach(function(element) {
                  var pos_pr_v=sql_true_v.indexOf(element,(pos_v+1));
                  if ((pos_pr_v<pos_simv) & (pos_pr_v!=-1)) {
                      pos_simv=pos_pr_v;
                  }
              });
              return pos_simv;
          }

          let simvUpd,
              countParam=0;
          if (dbtype==='mysql') {
              simvUpd='?';
          }
          else {
              simvUpd='$';
          }

          const calc_one_param=()=> {
            if (pos>-1) {
                let pos_pr=pos_sl_simv(data.sql,pos),
                    tek_param;
                if (pos_pr===77777) {
                    tek_param=data.sql.substring((pos+1));
                }
                else {
                    tek_param=data.sql.substring((pos+1),(pos_pr));
                }

                if (tek_param in paramGroup) {
                    let p_one_str_for_sql=simvUpd+((dbtype==='mysql')?'':String(++countParam));
                    if (Array.isArray(paramGroup[tek_param])) {
                        if (paramGroup[tek_param].length>0) {
                          data.params.push(paramGroup[tek_param][0]);
                          for (var i = 1; i < paramGroup[tek_param].length; i++) {
                            data.params.push(paramGroup[tek_param][i]);
                            p_one_str_for_sql+=','+simvUpd+((dbtype==='mysql')?'':String(++countParam));
                          }
                        }
                        else {
                          data.params.push(null);
                        }
                    }
                    else {
                        data.params.push(paramGroup[tek_param]);
                    }
                    data.sql=data.sql.substring(0,pos)+p_one_str_for_sql+data.sql.substring(pos+tek_param.length+1);
                    pos+=p_one_str_for_sql.length;
                }
                else {
                  alert(tx('sys.paramNotFound'));
                }
            }
          }

          let pos = data.sql.indexOf(":"); // находим первое совпадение
          //console.log(pos);
          calc_one_param();
          while ( pos != -1 ) { // до тех пор, пока не перестанут попадаться совпадения (т.е. indexOf не вернёт -1)
             pos = data.sql.indexOf(":",pos+1); // находим следующее значение нужного слова (indexOf ищет начиная с позиции, переданной вторым аргументом)
             calc_one_param();
          }

        }
      }
}*/

export function getDiffArray(a,b) {
  var result=false;
  if (a.length!==b.length) {
      result=true;
  }
  else {
    for (var i = 0; i < a.length; i++) {
        var resultOne=false;
        for (var z = 0; z < b.length; z++) {
            if (a[i] === b[z]) {
                resultOne=true;
                break;
            }
        }
        if (!resultOne) {
            result=true;
            break;
        }
    }
  }
  return result;
}

export function getParamDiff(t_props,p_props) {
    const t_paramGroup=t_props.paramGroup,
          p_paramGroup=p_props.paramGroup,
          parParentID=t_props.parParentID;
    var result=false;
    if ((!!t_paramGroup) & (!!p_paramGroup) & (!!parParentID)) {
      for (var j = 0; j < parParentID.length; j++) {
          if (!Array.isArray(t_paramGroup[parParentID[j]])) {
            if (t_paramGroup[parParentID[j]]!==p_paramGroup[parParentID[j]]) {
                result=true;
                break;
            }
          }
          else {
            if (getDiffArray(t_paramGroup[parParentID[j]],p_paramGroup[parParentID[j]])) {
                result=true;
                break;
            }
          }
      }
    }
    else if ((!!t_paramGroup) & (!!!p_paramGroup)) {
        result=true;
    }

    return result;
}

export function getAuth() {
  return userInfo;
}

export function getExistRight(rigth) {
  let res=false;
  if (Array.isArray(rigth)) {
    for (let r in rigth) {
      if (getCheckRight(rigth[r])) {
        return true;
      }
    }
  }
  else if (Array.isArray(userInfo?.rights)) {
    for (var i = 0; i < userInfo.rights.length; i++) {
      if (userInfo.rights[i].RIGHT_SYSNAME===rigth) {
          res=true;
          break;
      }
    }
  }  
  return res;    
}

export function getCheckRight(rigth) {
  var res=false;
  if (!Array.isArray(userInfo?.rights)) {
    return false;
  }
  if (Array.isArray(rigth)) {
    for (let r in rigth) {
      if (getCheckRight(rigth[r])) {
        return true;
      }
    }
  }
  for (var i = 0; i < userInfo.rights.length; i++) {
    if (userInfo.rights[i].RIGHT_SYSNAME===rigth) {
      return true;
    }
  }
  return res;
}

export function secondstotime(time01,time00,noMikro,noMilli)
{
    if (typeof noMikro!=='boolean') {
        noMikro=false;
    }
    if (typeof noMilli!=='boolean') {
        noMilli=false;
    }
    var secs=(time01-time00)/1000,
        t = new Date(1970,0,1);
    t.setSeconds(secs);
    var s = t.toTimeString().substr(0,8);
    if(secs > 86399)
        s = Math.floor((t - Date.parse("1/1/70")) / 3600000) + s.substr(2);
    if (!noMilli) {
      s+=':'+String((time01-time00) % 1000);
      if (noMikro) {
          s=s.split('.')[0];
      }
    }
    return s;
}

export function getCursorPosition(e) {
  let posx = 0,
      posy = 0;

  if (!e) e = window.event;

  if (e.pageX || e.pageY) {
    posx = e.pageX;
    posy = e.pageY;
  }
  else if (e.clientX || e.clientY) {
    posx = e.clientX + document.body.scrollLeft + document.documentElement.scrollLeft;
    posy = e.clientY + document.body.scrollTop + document.documentElement.scrollTop;
  }
  return {x:posx,y:posy};
}

export function checkEmail(value) {
  let prOk=false;
  if (typeof value==='string') {
    value=value.trim();          
    const re = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9]){0,61}\.?[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$/;
    prOk=re.test(value);
  }
  return prOk;
}

export function genRandomString(length) {
  const charset = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  const array = new Uint32Array(length);
  window.crypto.getRandomValues(array);
  let result = '';
  for (let i = 0; i < length; i++) {
      result += charset[array[i] % charset.length];
  }
  return result;
}

export async function unpack(blob) {
  var arrayBuffer = await blob.arrayBuffer();
  var view = new DataView(arrayBuffer);  
  // Чтение длины заголовка
  var headerLength = view.getUint32(0);  
  // Чтение заголовка
  var headerStr = '';
  for (var i = 4; i < 4 + headerLength; i++) {
    headerStr += String.fromCharCode(view.getUint8(i));
  }  
  // Извлечение бинарных данных
  var binaryStart = 4 + headerLength;
  var binaryData = new Uint8Array(
    arrayBuffer,
    binaryStart,
    view.byteLength - binaryStart
  );  
  return {
    header: headerStr,
    data: decode(binaryData)
  };
}

export function getPatternForLKK() {
  return {
    pattern:`^(?=.*[A-Z])(?=.*\\\d)(?=.*[!\\\)\\\(@#$%^\\\-*_+=.,:;?])[A-Za-z\\\d!\\\)\\\(@#$%^\\\-*_+=.,:;?]{8,32}$`,
    patternTxt: tx('sys.pwdPattern',{chars:'!@)#$%^-_*+=.,('})
  }
}

export function genPwd(length = 8) {
  const charsetS='!@)#$%^-_*+=.,(',
        charsetA="ABCDEFGHIJKLMNPQRSTUVWXYZ",
        charsetN="123456789",
        charset = `${charsetA}abcdefghijklmnpqrstuvwxyz${charsetN}`;
  let password = "",genBlock;

  // Проверяем, поддерживает ли браузер window.crypto
  if (window.crypto && window.crypto.getRandomValues) {
    genBlock=(lengthBlock,charsetIn)=>{
      const bytes = new Uint8Array(lengthBlock);
      window.crypto.getRandomValues(bytes);
      for (let i = 0; i < bytes.length; i++) {
        password += charsetIn[bytes[i] % charsetIn.length];
      }  
    }
  } else {
    genBlock=(lengthBlock,charsetIn)=>{      
      // Используем Math.random в качестве альтернативы
      for (let i = 0; i < lengthBlock; i++) {
        password += charsetIn[Math.floor(Math.random() * charsetIn.length)];
      }  
    }
  }
  genBlock(1,charsetA);
  genBlock(1,charsetN);
  genBlock(length-3,charset);
  genBlock(1,charsetS);
  return password;
}

export function setAuthGen(resWsCon) {  
  authorization=0;
  if (resWsCon.auth) {
    userInfo=resWsCon.user;
    authorization=1;           
    //appEnv=resWsCon.appEnv;
  }
  return {authorization,message:resWsCon.message}
}

export function checkEmailSys(val) {
  const re = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@([a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.){1,3}(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$/;
  return re.test(val.trim());
} 
