'use strict';
const query = require('../../db_apis/query.js'),
      common = require('../../services/common.js');

//владелец личной комнаты аудио/видео звонков по ключу из ссылки (только для авторизованных)
//возвращает {owner:{id,fio}} или 0 (ключ не найден/устарел)
module.exports=async (roomKey,authKey)=> {
    let result=0;
    if ((typeof roomKey==='string') && (/^[A-Za-z0-9_-]{22}$/.test(roomKey)) && (typeof authKey==='string')) {
      try {
        const user=await common.getUserRedis(authKey);
        if (user!==false) {
          const resDB=await query.find0({
            params:[roomKey],
            sql:`select user_id,
                        fio
                   from rep_users
                  where room_key=$1
                    and status=4`
          });
          if (resDB.length>0) {
            result={owner:{id:+resDB[0].user_id,fio:resDB[0].fio}};
          }
        }
      } catch (err) {
        console.log('err chat.getRoomByKey',err);
      }
    }
    return result;
}
