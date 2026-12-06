'use strict';
const query = require('../../db_apis/query.js'),
      common = require('../../services/common.js'),
      configs=require('../../configs/configs.js');

module.exports=async (sysname,authKey)=> {
  /*console.log('params',params);
  console.log('authKey',authKey);*/
  var result=[];
  if ((typeof sysname==='string')  && (typeof authKey==='string')) {
    try {
      const user=await common.getUserRedis(authKey);
      //const userObj=JSON.parse(user.json);
      if (user!==false) {
        const context = {
          params:[sysname],
          sql:`SELECT g.id,
                      g.type
                 from chat_groups g
                where g.sysname=$1
                  and g.status=1
                  and g.type in (2,3)`     
        };
        //console.log('context.SQL',context.sql);
        //common.setParamsForSQL(params,context);
        result = await query.find0(context);
      }  
    } catch (err) {
      console.log(err);
    }
  }
  return result;
}
