'use strict';
const query = require('../../db_apis/query.js'),
      common = require('../../services/common.js');

//участники чата для аудио/видео звонка
//возвращает {groupType,groupName,users:[{id,fio}]} (без текущего пользователя) или 0, если пользователь не участник чата
module.exports=async (groupId,authKey)=> {
    let result=0;
    if ((typeof groupId==='number') && (typeof authKey==='string')) {
      try {
        const user=await common.getUserRedis(authKey);
        if (typeof user!=='boolean') {
          const userObj=JSON.parse(user.json);
          const context = {
            params:[groupId],
            sql:`select r.user_id id,
                        r.fio,
                        g.type group_type,
                        g.name group_name
                   from chat_groups g
                   join chat_groups_members gm
                     on gm.chat_groups_id=g.id
                    and gm.user_id=${userObj.id}/*проверка принадлежности пользователя чату*/
                    and (g.type=1 or gm.status=1)
                   join chat_groups_members gm2
                     on gm2.chat_groups_id=g.id
                    and gm2.user_id!=${userObj.id}
                    and (g.type=1 or gm2.status=1)
                   join rep_users r
                     on r.user_id=gm2.user_id
                    and r.status=4
                  where g.id=$1
                    and g.status=1`
          };
          const resDB = await query.find0(context);
          if (resDB.length>0) {
            result={
              groupType:+resDB[0].group_type,
              groupName:resDB[0].group_name,
              users:resDB.map(el=>({id:+el.id,fio:el.fio}))
            };
          }
        }
      } catch (err) {
        console.log('err chat.getGroupMembersCall',err);
      }
    }
    return result;
}
