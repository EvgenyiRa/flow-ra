'use strict';
const query = require('../../db_apis/query.js'),
      common = require('../../services/common.js');

module.exports=async (userId,authKey)=> {
    /*console.log('params',params);
    console.log('authKey',authKey);*/
    let result={err:'srv.unexpectedDb'};
    if ((typeof userId==='number') && (typeof authKey==='string')) {
      try {
        const user=await common.getUserRedis(authKey);
        if (typeof user!=='boolean') {
          const userObj=JSON.parse(user.json);
          await query.find0({
            params:[userId],
            sql:`WITH cub as (
                  Select u.*
                    From chat_users_block u
                   Where u.creator_id=${userObj.id}
                     AND user_id=$1
                ),
                del as (
                  Delete From chat_users_block u
                   Where u.creator_id=${userObj.id}
                     AND user_id=$1 
                )
                INSERT INTO chat_logs(user_id, action, params_new, params_old, insdate, tab_name, auth_id)                            
                SELECT ${userObj.id},
                        'del',
                        null::jsonb,
                        to_jsonb(cub),                                                
                        CURRENT_TIMESTAMP,
                        'chat_users_block',
                        ${userObj.authId}
                  FROM cub`
          })
          return {ok:true};
        }
      } catch (err) {
        console.log(err);
      }
    }
    return result;
}
