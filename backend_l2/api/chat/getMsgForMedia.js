'use strict';
const query = require('../../db_apis/query.js'),
      common = require('../../services/common.js'),
      configs=require('../../configs/configs.js');

module.exports=async (idMsg,authKey)=> {
    /*console.log('params',params);
    console.log('authKey',authKey);*/
    let result={};
    if ((typeof idMsg==='number') && (typeof authKey==='string')) {
      try {
        const user=await common.getUserRedis(authKey);
        if (typeof user!=='boolean') {
          const userObj=JSON.parse(user.json);
          const context = {
            params:[idMsg],
            sql:`SELECT m.chat_groups_id,
                        m.type,
                        m.txt 
                   from chat_msgs m                                           
                  where m.id=$1
                    and m.stage=1
                    and m.type in (2,3,6)
                    and exists(Select 1
                                  from chat_groups_members gm
                                  join chat_groups g
                                    on g.id=gm.chat_groups_id
                                where gm.user_id=${userObj.id}
                                  and gm.chat_groups_id=m.chat_groups_id
                                  /*как в chat.getMsgs: удалённые (4), заблокированные (8) и ожидающие вступления
                                    участники групп/каналов файлы сообщений не получают*/
                                  and (g.type=1 or gm.status in (1,6))
                              )`
          };
          //console.log('context.SQL',context.sql);
          //common.setParamsForSQL(params,context);
          const resDb = await query.find0(context);
          if (resDb.length>0) {
            result=resDb[0];  
          }
        }
      } catch (err) {
        console.log('err chat.getMsgs',err);
      }
    }
    return result;
}
