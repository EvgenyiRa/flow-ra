'use strict';
const query = require('../../db_apis/query.js'),
      common = require('../../services/common.js'),
      configs=require('../../configs/configs.js');

module.exports=async (groupId,authKey)=> {
  /*console.log('params',params);
  console.log('authKey',authKey);*/
  var result=null;
  if ((typeof groupId==='number')  && (typeof authKey==='string')) {
    try {
      const user=await common.getUserRedis(authKey);
      if (user!==false) {
        const userObj=JSON.parse(user.json);
        const context = {
          params:[groupId],
          sql:`SELECT g.desc
                 from chat_groups g
                 Left join chat_groups_members gm
                   on g.id=gm.chat_groups_id
                  and gm.user_id=${userObj.id}
                  and gm.status in (1,6)
                where g.id=$1
                  and g.status=1
                  and g.type in (2,3)
                  and (g.is_public=true or gm.user_id is not null)`     
        };
        //console.log('context.SQL',context.sql);
        //common.setParamsForSQL(params,context);
        var resultDB = await query.find0(context);
        if (resultDB.length>0) {
          result=resultDB[0].desc
        }
      }  
    } catch (err) {
      console.log(err);
    }
  }
  return result;
}
