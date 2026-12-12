const {api,callL2}=require('../services/webSocket.js'),
      common = require('../services/common'),
      configs=require('../configs/configs'),
      {encode}=require('msgpackr'),
      redis = require('../services/redis'),
      formTimeout=45000,//оставляем время на ответ через nginx
      captchaLife=1200,//время жизни капчи, секунд (authGetCaptcha.js)
      captchaMaxErr=3,//неверных ответов на одну капчу - затем она удаляется (ответ - часто число от -20 до 42, перебирается за секунды)
      captchaMaxUse=3;//отправок формы (регистрация, восстановление доступа) по одной решённой капче

//счётчик по капче (живёт не дольше неё самой)
const captchaCount=async (prefix,key)=>{
  const res=await redis.client.multi()
    .incr(prefix+key)
    .expire(prefix+key,captchaLife)
    .exec();
  return +res[0];
}

const captchaDel=async (key)=>{
  await redis.client.del(['captcha_'+key,'captcha_e_'+key,'captcha_u_'+key]);
}

module.exports.post=async (req, res)=> {
  try {
    const params=await common.getParamsHttp(req,res),
          validFuncs={
            'setUser':true,
            'checkCaptcha':true,
            'regenAuthCode':true,
            'activationCodeConfirm':true
          };
    var resApi;
    if ((typeof params==='object') && (params.hasOwnProperty('funcName')) && (validFuncs.hasOwnProperty(params.funcName))) {
      //регистрация выключена (REGISTRATION_OFF): отказ до проверки капчи - капча не тратится;
      //ответ в формате l2 ({data:{err}}), страница входа покажет текст (открыта до смены настройки)
      if ((params.funcName==='setUser') && (configs.registrationOff)) {
        return res.writeHead(200, {
          'Content-Type': 'application/octet-stream',
        }).end(encode({data:{err:'srv.regDisabled'}}));
      }
      params.ip=req.ip;
      if ((params.funcName==='checkCaptcha') || (params.funcName==='setUser')          
          || ((params.funcName==='regenAuthCode') && (params.hasOwnProperty('password')))
         ) 
      {
        //ключ капчи - как его выдаёт authGetCaptcha (randomBytes(32), hex)
        if ((typeof params['captchaKey']!=='string') || (!/^[0-9a-f]{64}$/.test(params.captchaKey)) || (typeof params['captcha']!=='string') || (!await redis.client.exists('captcha_'+params.captchaKey))) {
          res.statusCode = 404;
          res.end();
          return;
        }
        var captchaStr=await redis.client.get('captcha_'+params.captchaKey),
            captchaObj=JSON.parse(captchaStr);
        if (captchaObj.text!==params.captcha.toUpperCase()) {
          //неверный ответ: без ограничения checkCaptcha - готовый оракул для перебора
          if ((await captchaCount('captcha_e_',params.captchaKey))>=captchaMaxErr) {
            await captchaDel(params.captchaKey);
          }
          if ((params.funcName==='setUser') || (params.funcName==='regenAuthCode')) {
            res.statusCode = 404;
            res.end();
            return;
          }
          else {
            return res.writeHead(200, {
              'Content-Type': 'application/octet-stream',
            }).end(encode({captchaRes:0}));
          }
        }
        else if (params.funcName==='checkCaptcha') {
          return res.writeHead(200, {
            'Content-Type': 'application/octet-stream',
          }).end(encode({captchaRes:1})); 
        }
        else if ((params.funcName==='setUser') || (params.funcName==='regenAuthCode')) {
          if (typeof api?.forms?.admin?.users?.[params.funcName]!=='function') {
            return res.writeHead(200, {
              'Content-Type': 'application/octet-stream',
            }).end(encode({data:{err:'srv.authUnavailable'}}));
          }
          //решённая капча годится лишь на несколько отправок (каждая - письмо на email), а не на все 20 минут
          if ((await captchaCount('captcha_u_',params.captchaKey))>=captchaMaxUse) {
            await captchaDel(params.captchaKey);
          }
          delete params.captchaKey;
          delete params.captcha;
        }
      }   
    }     
    else {
      res.statusCode = 404;
      res.end();
      return;  
    }
    if (params.funcName!=='checkCaptcha') {
      const funcName=params.funcName;
      if (typeof api?.forms?.admin?.users?.[funcName]!=='function') {
        return res.writeHead(200, {
          'Content-Type': 'application/octet-stream',
        }).end(encode({data:{err:'srv.authUnavailable'}}));
      }
      delete params.funcName;
      if (res.destroyed) {
        return;
      }
      const controller=new AbortController();
      const cancel=()=>controller.abort();
      const timer=setTimeout(cancel,formTimeout);
      res.once('close',cancel);
      try {
        resApi=await callL2(`forms.admin.users.${funcName}`,[params,'ip'],controller.signal);
      } finally {
        clearTimeout(timer);
        res.off('close',cancel);
      }
      if (res.destroyed) {
        return;
      }
      if ((!Buffer.isBuffer(resApi)) && (!(resApi instanceof Uint8Array))) {
        return res.writeHead(200, {
          'Content-Type': 'application/octet-stream',
        }).end(encode({data:{err:'srv.authUnavailable'}}));
      }
    }  
    //console.log('captchaObj',captchaObj);
    res.writeHead(200, {
      'Content-Type': 'application/octet-stream',
    }).end(resApi);  
  } catch (err) {
    console.error('Err getCaptcha',err);
    res.statusCode = 404;
    res.end();
  }
}
