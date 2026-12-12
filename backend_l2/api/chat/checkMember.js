'use strict';
const query = require('../../db_apis/query.js'),
      common = require('../../services/common.js');

module.exports=async (groupId,authKey)=> {
    /*console.log('params',params);
    console.log('authKey',authKey);*/
    let result=0;
    if ((typeof groupId==='number') && (typeof authKey==='string')) {
      try {
        const user=await common.getUserRedis(authKey);
        if (typeof user!=='boolean') {
          const userObj=JSON.parse(user.json);
          const context = {
            params:[groupId],
            sql:`select 1
                   from chat_groups_members gm
                   join chat_groups g
                     on g.id=gm.chat_groups_id
                    and g.status=1
                   left join chat_groups_admin ga
                     on ga.chat_groups_id=g.id
                    and ga.user_id=${userObj.id}
                    and ga.status=1
                  where gm.chat_groups_id=$1
                    and gm.user_id=${userObj.id}
                    and (g.type=1 or (g.type=2 and gm.status in (1,6)) or (g.type=3 and ga.id is not null))`     
          };
          //console.log('context.SQL',context.sql);
          //common.setParamsForSQL(params,context);
          const resDB = await query.find0(context);
          if (resDB.length>0) {
            result=1;  
          }
        }
      } catch (err) {
        console.log('err chat.getMsgs',err);
      }
    }
    return result;
}
