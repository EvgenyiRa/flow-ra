'use strict';
const query = require('../../db_apis/query.js'),
      common = require('../../services/common.js');

//ключ личной комнаты аудио/видео звонков текущего пользователя
//(форма "Настройки" и backend_l1 при создании комнаты звонка - ключ используется как идентификатор комнаты)
//возвращает {roomKey} или 0
module.exports=async (authKey)=> {
    let result=0;
    if (typeof authKey==='string') {
      try {
        const user=await common.getUserRedis(authKey);
        if (typeof user!=='boolean') {
          const userObj=JSON.parse(user.json);
          const resDB=await query.find0({
            params:[userObj.id],
            sql:`select room_key
                   from rep_users
                  where user_id=$1
                    and status=4`
          });
          if ((resDB.length>0) && (resDB[0].room_key)) {
            result={roomKey:resDB[0].room_key};
          }
        }
      } catch (err) {
        console.log('err chat.getRoomKey',err);
      }
    }
    return result;
}
