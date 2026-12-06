'use strict';
const query = require('../../db_apis/query.js'),
      common = require('../../services/common.js'),
      redis = require('../../services/redis.js'),
      configs=require('../../configs/configs.js');

module.exports=async (photoId,authKey)=> {
    /*console.log('params',params);
    console.log('authKey',authKey);*/
    var result=false;
    if ((typeof photoId==='number') && (typeof authKey==='string')) {
      try {
        const user=await common.getUserRedis(authKey);
        if (typeof user!=='boolean') {
          const userObj=JSON.parse(user.json);
          //проверяем принадлежность фото к пользователю и её наличие
          var resCheck=await query.find0({
            params:[photoId],
            sql:`Select count(1) cnt
                    From rep_users_photo p
                  Where p.user_id=${userObj.id}
                    and p.id=$1`
          });
          if (resCheck[0].cnt>0) {            
              const context = {
                params:[photoId],
                sql:`With pgn as (
                      Update rep_users_photo
                         Set gen=0
                       Where user_id=${userObj.id}
                    )
                    Update rep_users_photo
                       Set gen=1
                     Where user_id=${userObj.id}
                       and id=$1`     
              };
              //console.log('context.SQL',context.sql);
              //common.setParamsForSQL(params,context);
              var resDB0 = await query.find0(context);
              //если сделать сразу селект, вернется без изменений
              var resDB = await query.find0({
                sql:`SELECT p.id 
                      FROM rep_users_photo p
                     WHERE USER_ID=${userObj.id}
                     ORDER BY COALESCE(p.gen,0) DESC, p.id desc`
              });
              userObj.photo=resDB.map(item=>item.id);
              await redis.client.set('usr_'+authKey,JSON.stringify(userObj),{EX : configs.redis.ex});
              result={ok:true,photo:userObj.photo};
          }
          else {
            result={
              err:'srv.photoNotOwned'
            };
          }
        }
      } catch (err) {
        console.log(err);
      }
    }
    return result;
}