'use strict';
const query = require('../../db_apis/query.js'),
      common = require('../../services/common.js'),
      redis=require('../../services/redis.js'),
      configs = require('../../configs/configs.js');

module.exports=async (groupId,authKey)=> {
    /*console.log('params',params);
    console.log('authKey',authKey);*/
    var result=false;
    if ((typeof groupId==='number') && (typeof authKey==='string')) {
      try {
        const user=await common.getUserRedis(authKey);
        if (typeof user!=='boolean') {
          const userObj=JSON.parse(user.json);
          const context = {
            params:[groupId],
            sql:`With cg as (
                  Select count(1) as val
                    From chat_groups_photo p
                   Where p.chat_groups_id=$1
                 ),
                 /*только владелец группы может добавлять фото*/
                 ca as (
                  Select g.id
                    From chat_groups g
                   Where g.id=$1
                     and g.type>1
                     and g.status=1
                     and g.creator_id=${userObj.id}
                 )
                 INSERT INTO chat_groups_photo(
                    chat_groups_id, gen
                 )
                 Select $1,
                        (cg.val = 0)::INT
                   From cg
                   join ca on ca.id is not null
                  Where cg.val<10
                 Returning id`     
          };
          //console.log('context.SQL',context.sql);
          //common.setParamsForSQL(params,context);
          const resDB = await query.find0(context);
          if (resDB.length>0) {
            result=resDB[0].id;
            /*userObj.photo.push(result);
            await redis.client.set('usr_'+authKey,JSON.stringify(userObj),{EX : configs.redis.ex});*/
          }  
        }
      } catch (err) {
        console.log(err);
      }
    }
    return result;
}
