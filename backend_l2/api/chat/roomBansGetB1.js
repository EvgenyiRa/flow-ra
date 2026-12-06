'use strict';
const query = require('../../db_apis/query.js'),
      redis = require('../../services/redis.js');

//постоянные блокировки входа в личную комнату звонков владельца ownerId (только для backend_l1, проверка по b1Key)
//возвращает {ok:true,userIds:[...]} или {err}
module.exports=async (ownerId,b1Key)=> {
    let result={err:'srv.unexpected'};
    if ((typeof ownerId==='number') && (typeof b1Key==='string') && (b1Key.length>0)) {
      try {
        //ключ, который backend_l1 сохраняет в redis при запуске
        if ((await redis.client.get('b1Key'))===b1Key) {
          const resDB=await query.find0({
            params:[ownerId],
            sql:`select user_id
                   from chat_room_bans
                  where owner_id=$1`
          });
          result={ok:true,userIds:resDB.map(el=>+el.user_id)};
        }
        else {
          result={err:'srv.noAccess'};
        }
      } catch (err) {
        console.log('err chat.roomBansGetB1',err);
      }
    }
    return result;
}
