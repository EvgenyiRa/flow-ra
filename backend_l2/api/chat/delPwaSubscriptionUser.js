'use strict';
const query = require('../../db_apis/query.js'),
      common = require('../../services/common.js');

module.exports=async (endpoint,authKey)=> {
    /*console.log('params',params);
    console.log('authKey',authKey);*/
    var result={err:'srv.unexpected'};
    if ((typeof endpoint==='string') && (typeof authKey==='string')) {
      try {
        const user=await common.getUserRedis(authKey);
        if (user!==false) {
          const userObj=JSON.parse(user.json);
          const context = {
            params:[endpoint],
            sql:`DELETE FROM rep_users_pwa_subscriptions 
                  WHERE endpoint = $1
                    and user_id=${userObj.id}`
          };
          //console.log('context.SQL',context.sql);
          //common.setParamsForSQL(params,context);
          var resultDB = await query.find0(context);
          result={ok:true};
        }
      } catch (err) {
        console.log('err chat.delPwaSubscriptionUser',err);
      }
    }
    return result;
}
