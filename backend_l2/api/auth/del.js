'use strict';
const redis=require('../../services/redis.js'),
      query=require('../../db_apis/query.js');

module.exports=async (keyAuth)=>{
  if ((typeof keyAuth==='string') && (keyAuth.length>0)) {
    try {
      await query.find0({
        params:[keyAuth],
        sql:`WITH closed AS (
          UPDATE rep_users_auth SET state=false,updstate=CURRENT_TIMESTAMP,key_socket=NULL
           WHERE key_socket=$1 RETURNING user_id,pwa_endpoint
        )
        DELETE FROM rep_users_pwa_subscriptions p USING closed c
         WHERE p.user_id=c.user_id AND p.endpoint=c.pwa_endpoint`
      });
      await redis.client.del(['usr_'+keyAuth,'usrk_'+keyAuth]);
      return {res:true};
    } catch (err) {
      console.error('Ошибка выхода',err.message);
    }
  }
  return {res:false};
}
