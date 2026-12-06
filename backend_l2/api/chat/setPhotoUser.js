'use strict';
const query = require('../../db_apis/query.js'),
      common = require('../../services/common.js'),
      redis=require('../../services/redis.js'),
      configs = require('../../configs/configs.js');

module.exports=async (authKey)=> {
    /*console.log('params',params);
    console.log('authKey',authKey);*/
    var result=false;
    if (typeof authKey==='string') {
      try {
        const user=await common.getUserRedis(authKey);
        if (typeof user!=='boolean') {
          const userObj=JSON.parse(user.json);
          const context = {
            sql:`With cg as (
                  Select count(1) as val
                    From rep_users_photo p
                   Where p.user_id=${userObj.id}
                 )
                 INSERT INTO rep_users_photo(
                    user_id, gen
                 )
                 Select ${userObj.id},
                        (cg.val = 0)::INT
                   From cg
                  Where cg.val<10
                 Returning id`     
          };
          //console.log('context.SQL',context.sql);
          //common.setParamsForSQL(params,context);
          const resDB = await query.find0(context);
          if (resDB.length>0) {
            result=resDB[0].id;
            userObj.photo.push(result);
            await redis.client.set('usr_'+authKey,JSON.stringify(userObj),{EX : configs.redis.ex});
          }  
        }
      } catch (err) {
        console.log(err);
      }
    }
    return result;
}
