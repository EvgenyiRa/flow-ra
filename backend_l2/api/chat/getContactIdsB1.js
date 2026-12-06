'use strict';
const query = require('../../db_apis/query.js'),
      redis = require('../../services/redis.js');

//подтверждённые личные контакты пользователя userId (только для backend_l1, проверка по b1Key):
//кому рассылать смену его доступности (онлайн/офлайн) - те же, у кого chat.getContacts отдаёт его is_online
//возвращает {ok:true,userIds:[...]} или {err}
module.exports=async (userId,b1Key)=> {
    let result={err:'srv.unexpected'};
    if ((typeof userId==='number') && (typeof b1Key==='string') && (b1Key.length>0)) {
      try {
        //ключ, который backend_l1 сохраняет в redis при запуске
        if ((await redis.client.get('b1Key'))===b1Key) {
          const resDB=await query.find0({
            params:[userId],
            sql:`select distinct gm2.user_id
                   from chat_groups g
                   join chat_groups_members gm
                     on gm.chat_groups_id=g.id
                    and gm.user_id=$1
                   join chat_groups_members gm2
                     on gm2.chat_groups_id=g.id
                    and gm2.user_id!=$1
                   join rep_users r
                     on r.user_id=gm2.user_id
                    and r.status=4
                  where g.type=1 /*личный контакт*/
                    and g.status=1 /*подтверждён (до согласия присутствие не раскрываем)*/`
          });
          result={ok:true,userIds:resDB.map(el=>+el.user_id)};
        }
        else {
          result={err:'srv.noAccess'};
        }
      } catch (err) {
        console.log('err chat.getContactIdsB1',err);
      }
    }
    return result;
}
