'use strict';
const query = require('../../db_apis/query.js'),
      common = require('../../services/common.js'),
      {syncUserSessionsRedis} = require('../../forApi/userSessions.js');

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
            const rowsP=await query.find0({
              sql:`SELECT p.id FROM rep_users_photo p WHERE user_id=${userObj.id} ORDER BY COALESCE(p.gen,0) DESC, p.id desc`
            });
            userObj.photo=rowsP.map(item=>item.id);
            await syncUserSessionsRedis(userObj.id,{photo:userObj.photo},authKey);
          }  
        }
      } catch (err) {
        console.log(err);
      }
    }
    return result;
}
