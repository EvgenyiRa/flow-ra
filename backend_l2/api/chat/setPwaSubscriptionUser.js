'use strict';
const query = require('../../db_apis/query.js'),
      common = require('../../services/common.js'),
      configs = require('../../configs/configs.js');

//подписка браузера (PushSubscription.toJSON) -> только нужные web-push поля или null.
//На endpoint backend_l1 сам отправляет запросы (web-push), поэтому это должен быть адрес push-сервиса:
//произвольный адрес (http://files:3778/..., адреса внутренней сети) превращал бы сервер в прокси (SSRF).
//Только https; http - лишь при APPLICATION_ENV=dev (mock push server в e2e-тестах)
const getSubscription=(s)=>{
  if ((typeof s!=='object') || (s===null) || (typeof s.endpoint!=='string') || (s.endpoint.length>2048)
      || (typeof s.keys!=='object') || (s.keys===null)
      || (typeof s.keys.p256dh!=='string') || (s.keys.p256dh.length>200)
      || (typeof s.keys.auth!=='string') || (s.keys.auth.length>100)) {
    return null;
  }
  let url;
  try {
    url=new URL(s.endpoint);
  } catch (err) {
    return null;
  }
  if ((url.protocol!=='https:') && (!((url.protocol==='http:') && (configs.app_env==='dev')))) {
    return null;
  }
  return {
    endpoint:s.endpoint,
    expirationTime:(typeof s.expirationTime==='number')?s.expirationTime:null,
    keys:{
      p256dh:s.keys.p256dh,
      auth:s.keys.auth
    }
  };
}

module.exports=async (subscriptionsIn,authKey)=> {
    /*console.log('params',params);
    console.log('authKey',authKey);*/
    var result={err:'srv.unexpected'};
    const subscriptions=getSubscription(subscriptionsIn);
    if (subscriptions===null) {
      return {err:'srv.badPushSubscription'};
    }
    if (typeof authKey==='string') {
      try {
        const user=await common.getUserRedis(authKey);
        if (user!==false) {
          const userObj=JSON.parse(user.json);
          const context = {
            params:[subscriptions.endpoint,subscriptions],
            sql:`INSERT INTO rep_users_pwa_subscriptions (endpoint, user_id, subscription)
                 VALUES ($1, ${userObj.id}, $2)
                     ON CONFLICT (endpoint)
                     DO UPDATE SET subscription = $2, user_id=${userObj.id}, updated_at = CURRENT_TIMESTAMP`
          };
          //console.log('context.SQL',context.sql);
          //common.setParamsForSQL(params,context);
          var resultDB = await query.find0(context);
          result={ok:true};
        }
      } catch (err) {
        console.log('err chat.setPwaSubscriptionUser',err);
      }
    }
    return result;
}
