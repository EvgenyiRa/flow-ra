const redis=require('../services/redis.js'),      
      { performance } = require('perf_hooks'),
      countMsNorm=3000; //нормальное минимальное время распознавания капчи в миллисекундах;

module.exports=async (captchaKey,captchaTxt,result)=> {
  let res=false;
  result.validAction=false;
  try {
    //получаем капчу
    const captchaKeyR='captcha_'+captchaKey,
          keyEx=await redis.client.exists(captchaKeyR);
    if (keyEx) {
    const captchaObj=await redis.client.get(captchaKeyR),
          captchaData=JSON.parse(captchaObj),
          timeNew=performance.now();
    //анализируем скорость распознавания
    if ((timeNew-captchaData.time)<countMsNorm) {
      result.txt='srv.suspicious';
    }
    else {
      redis.client.del(captchaKeyR);          
      result.validAction=true;
      if (captchaData.text!==captchaTxt) {
        result.txt='srv.captchaWrong';
      }
      else {  
        res=true;  
      }
    }
    }
    else {
      result.txt='srv.captchaNotFound';
    }
  } catch (err) {
    console.log('forApi.setLimsDB err',err);
  }
  return res;
}
