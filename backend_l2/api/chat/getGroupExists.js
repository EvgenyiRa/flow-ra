'use strict';
const query = require('../../db_apis/query.js'),
      common = require('../../services/common.js'),
      configs=require('../../configs/configs.js');

module.exports=async (groupId,authKey)=> {
  /*console.log('params',params);
  console.log('authKey',authKey);*/
  var result={ex:false};
  if ((typeof groupId==='number')  && (typeof authKey==='string')) {
    try {
      const user=await common.getUserRedis(authKey);
      if (user!==false) {
        const context = {
          params:[groupId],
          sql:`SELECT 1
                from chat_groups g                                                           
                where g.id=$1
                  and g.status=1
                  and g.type in (2,3)`     
        };
        //console.log('context.SQL',context.sql);
        //common.setParamsForSQL(params,context);
        var resultDB = await query.find0(context);
        if (resultDB.length>0) {
          result.ex=true;
        }
      }  
    } catch (err) {
      console.log(err);
    }
  }
  return result;
}
