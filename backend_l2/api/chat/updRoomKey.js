'use strict';
const query = require('../../db_apis/query.js'),
      common = require('../../services/common.js');

//новый ключ личной комнаты аудио/видео звонков текущего пользователя (кнопка "Обновить" в настройках):
//старая ссылка на комнату перестаёт работать; уже идущий звонок со старым ключом продолжается до завершения
//возвращает {ok:true,roomKey} или {err}
module.exports=async (authKey)=> {
    let result={err:'srv.roomKeyUpdateFailed'};
    if (typeof authKey==='string') {
      try {
        const user=await common.getUserRedis(authKey);
        if (typeof user!=='boolean') {
          const userObj=JSON.parse(user.json);
          //ключ уникален - при крайне маловероятном совпадении пробуем ещё раз
          for (let i=0; i<3; i++) {
            try {
              const resDB=await query.find0({
                params:[userObj.id],
                sql:`update rep_users
                        set room_key=gen_room_key()
                      where user_id=$1
                        and status=4
                  returning room_key`
              });
              if (resDB.length>0) {
                result={ok:true,roomKey:resDB[0].room_key};
              }
              break;
            } catch (errUpd) {
              if (errUpd?.code!=='23505') {//не нарушение уникальности
                throw errUpd;
              }
            }
          }
        }
      } catch (err) {
        console.log('err chat.updRoomKey',err);
      }
    }
    return result;
}
