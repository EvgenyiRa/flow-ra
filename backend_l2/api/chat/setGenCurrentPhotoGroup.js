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
          //проверяем принадлежность фото к группе созданной пользователем и её наличие
          var resCheck=await query.find0({
            params:[photoId],
            sql:`Select count(1) cnt,p.chat_groups_id
                   From chat_groups_photo p
                   Join chat_groups g
                     on g.id=p.chat_groups_id
                    and g.type>1
                    and g.status=1
                    and g.creator_id=${userObj.id}
                  Where p.id=$1
                  Group By p.chat_groups_id`
          });
          if ((resCheck.length>0) && (resCheck[0].cnt>0)) {            
              const context = {
                params:[photoId],
                sql:`With pgn as (
                      Update chat_groups_photo p
                         Set gen=0
                       WHERE p.chat_groups_id=${resCheck[0].chat_groups_id}
                    )
                    Update chat_groups_photo p
                       Set gen=1
                     WHERE p.id=$1`     
              };
              //console.log('context.SQL',context.sql);
              //common.setParamsForSQL(params,context);
              var resDB0 = await query.find0(context);
              //если сделать сразу селект, вернется без изменений
              var resDB = await query.find0({
                sql:`SELECT p.id 
                      FROM chat_groups_photo p
                     WHERE p.chat_groups_id=${resCheck[0].chat_groups_id}
                     ORDER BY COALESCE(p.gen,0) DESC, p.id desc`
              });
              /*userObj.photo=resDB.map(item=>item.id);
              await redis.client.set('usr_'+authKey,JSON.stringify(userObj),{EX : configs.redis.ex});
              result={ok:true,photo:userObj.photo};*/
              result={ok:true,photo:resDB.map(item=>item.id)};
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