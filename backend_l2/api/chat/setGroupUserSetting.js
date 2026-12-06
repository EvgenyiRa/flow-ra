'use strict';
const query = require('../../db_apis/query.js'),
      common = require('../../services/common.js');

module.exports=async (groupId,key,val,authKey)=> {
    /*console.log('params',params);
    console.log('authKey',authKey);*/
    var result={err:'srv.unexpected'};
    var validKeys=new Set(['pwa_push']);
    if ((typeof groupId==='number') && (validKeys.has(key)) && (typeof val!=='undefined') && (typeof authKey==='string')) {
      try {
        const user=await common.getUserRedis(authKey);
        if (user!==false) {
          const userObj=JSON.parse(user.json);
          const context = {
            params:[groupId,val],
            sql:`INSERT INTO chat_groups_user_settings
                    (chat_groups_id, user_id, ${key})
                      Select m.chat_groups_id,
                             m.user_id,
                             $2
                        From chat_groups_members m
	                     Where m.chat_groups_id=$1
	                       and m.user_id=${userObj.id}
                     ON CONFLICT (chat_groups_id, user_id) 
                     DO UPDATE SET ${key} = EXCLUDED.${key}`
          };
          //console.log('context.SQL',context.sql);
          //common.setParamsForSQL(params,context);
          var resultDB = await query.find0(context);
          result={ok:true};
        }
      } catch (err) {
        console.log('err chat.setGroupUserSetting',err);
      }
    }
    return result;
}
