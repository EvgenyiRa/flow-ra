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
                  where gm.chat_groups_id=$1
                    and gm.user_id=${userObj.id}`     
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
