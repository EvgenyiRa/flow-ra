'use strict';
const query = require('../../db_apis/query.js'),
      redis = require('../../services/redis.js');

//постоянная блокировка входа пользователя userId в личную комнату звонков владельца ownerId
//(организатор звонка creatorId исключил участника "навсегда"); только для backend_l1, проверка по b1Key
//возвращает {ok:true} или {err}
module.exports=async (ownerId,userId,creatorId,b1Key)=> {
    let result={err:'srv.unexpected'};
    if ((typeof ownerId==='number') && (typeof userId==='number') && (typeof creatorId==='number')
        && (typeof b1Key==='string') && (b1Key.length>0)) {
      try {
        //ключ, который backend_l1 сохраняет в redis при запуске
        if ((await redis.client.get('b1Key'))===b1Key) {
          await query.find0({
            params:[ownerId,userId,creatorId],
            sql:`insert into chat_room_bans (owner_id, user_id, creator_id)
                      values ($1, $2, $3)
                 on conflict (owner_id, user_id) do update
                         set creator_id=excluded.creator_id,
                             insdate=CURRENT_TIMESTAMP`
          });
          result={ok:true};
        }
        else {
          result={err:'srv.noAccess'};
        }
      } catch (err) {
        console.log('err chat.roomBanSetB1',err);
      }
    }
    return result;
}
