'use strict';
const query = require('../../db_apis/query.js'),
      common = require('../../services/common.js'),
      redis = require('../../services/redis.js');

module.exports=async (endpoint,b1Key)=> {
    /*console.log('params',params);
    console.log('authKey',authKey);*/
    var result={err:'srv.unexpected'};
    if ((typeof endpoint==='string') && (typeof b1Key==='string') && (b1Key.length>0)) {
      try {
        //ключ, который backend_l1 сохраняет в redis при запуске (exists(b1Key) проверял лишь наличие ключа redis
        //с таким именем: проходило, например, b1Key='b1Key', а настоящий ключ l1 - нет)
        if ((await redis.client.get('b1Key'))===b1Key) {
          const context = {
            params:[endpoint],
            sql:`DELETE FROM rep_users_pwa_subscriptions WHERE endpoint = $1`    
          };
          //console.log('context.SQL',context.sql);
          //common.setParamsForSQL(params,context);
          var resultDB = await query.find0(context);
          result={ok:true};
        }
      } catch (err) {
        console.log('err chat.delPwaSubscriptionB1',err);
      }
    }
    return result;
}
