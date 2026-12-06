'use strict';
const redis=require('../../services/redis.js'),
      query = require('../../db_apis/query.js');

//состояние веб-сокета сессии (rep_users_auth.state) - только для backend_l1 (проверка по b1Key).
//Сессию ищем по её id (authId), а не по данным пользователя в redis: при выходе auth.del удаляет их раньше,
//чем закрывается сокет, - и state оставался бы true (пользователь "онлайн" после выхода)
module.exports=async (newVal,authId,b1Key)=> {
  let result=false;
  if ((typeof newVal==='boolean') && (Number.isInteger(authId)) && (authId>0) && (typeof b1Key==='string') && (b1Key.length>0)) {
    try {
      //ключ, который backend_l1 сохраняет в redis при запуске
      if ((await redis.client.get('b1Key'))===b1Key) {
        await query.find0({
          params:[authId,newVal],
          sql:`UPDATE rep_users_auth
                  SET state=$2,
                      updstate=CURRENT_TIMESTAMP
                WHERE id=$1
                  and state<>$2`
        });
        result=true;
      }
    } catch (err) {
      console.log('err auth.stateChangeB1',err);
    }
  }
  return result;
}
