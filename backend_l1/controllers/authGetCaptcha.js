const common = require('../services/common'),
      svgCaptcha = require('svg-captcha'),
      randomBytes=require('crypto').randomBytes,
      redis = require('../services/redis'),
      { performance } = require('perf_hooks'),
      { encode } = require('msgpackr'),
      captchaLife=1200,//время жизни капчи в секундах
      captchaBlockTime=3;//максимальная частота генерации с одного IP (1 раз в captchaBlockTime секунд);

module.exports.post=async (req, res)=> {
  const result={err:'srv.captchaFailed'};  
  try {
    const params=await common.getParamsHttp(req,res);
    let keyOldCaptcha=null,ip=req.ip;
    if (params!==false) {
      if (params.hasOwnProperty('key')) {
        keyOldCaptcha=params.key;  
      }
    }
    const keyBlock='captcha_b_'+ip,
          blockPr=await redis.client.sendCommand(['SET', keyBlock, 'v', 'NX','EX', String(captchaBlockTime)]);
    if (blockPr==='OK') {
      if (typeof keyOldCaptcha==='string') {
        const captchaKeyR='captcha_'+keyOldCaptcha,
              keyEx=await redis.client.exists(captchaKeyR);
        if (keyEx) {
          redis.client.del(captchaKeyR);
          //console.log('captchaDel');
        }
      }          
      //генерируем случайное число для выбора реализации капчи (строка или сумма чисел)
      const type=common.getRandomInRange(1,2),
            cOptions={
              size: common.getRandomInRange(4,6), // size of random string
              ignoreChars: '0oO1iIl', // filter out some characters like 0o1i
              noise: 9, // number of noise lines
              color: false,
              //background: '#eeeeee'
            };
      let captchaObj;
      if (type===1) {
        captchaObj=svgCaptcha.create(cOptions);
      }
      else {
        cOptions.mathMin=1; // the minimum value the math expression can be
        cOptions.mathMax=21; // the maximum value the math expression can be
        cOptions.mathOperator='+-';
        captchaObj=svgCaptcha.createMathExpr(cOptions);
      }
      const res={
        type,
        ip,
        time:performance.now(),
        text:captchaObj.text.toUpperCase()
      }
      const key=randomBytes(32).toString('hex');
      await redis.client.set('captcha_'+key, JSON.stringify(res),{EX : captchaLife});
      result.key=key;
      result.data=captchaObj.data;
      result.type=type;
      delete result.err;
    }
    else {
      result.err=common.msg('srv.captchaRate',{n:captchaBlockTime});  
    }
    res.writeHead(200, {
      'Content-Type': 'application/octet-stream',
    }).end(encode(result));  
  } catch (err) {
    console.error('Err getCaptcha',err);
    res.statusCode = 404;
    res.end();
  }
}