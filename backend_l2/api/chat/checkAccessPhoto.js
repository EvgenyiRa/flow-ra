'use strict';
const query = require('../../db_apis/query.js'),
      common = require('../../services/common.js'),
      configs=require('../../configs/configs.js');

module.exports=async (photoId,authKey)=> {
    /*console.log('params',params);
    console.log('authKey',authKey);*/
    var result=false;
    if ((typeof photoId==='number') && (typeof authKey==='string')) {
      try {
        const user=await common.getUserRedis(authKey);
        if (user!==false) {
          const userObj=JSON.parse(user.json);
          const context = {
            params:[photoId],
            sql:`With rup as (
                  SELECT p.user_id,Coalesce(p.gen,0) gen
                    FROM rep_users_photo p
                    Where p.id=$1
                 ),
                 cgm as (
                  select gm.chat_groups_id
                    from chat_groups_members gm
                    join chat_groups g
                      on g.id=gm.chat_groups_id
                     and g.status=1
                    join rup
                      on rup.user_id=gm.user_id
                   where g.type=1 or gm.status in (1,6)
                 )
                 Select p.user_id
                   From rup p
                  Where (p.user_id=${userObj.id}) OR p.gen=1 OR
                         (exists(select 1
                                   from chat_groups_members gm
                                   join chat_groups g
                                     on g.id=gm.chat_groups_id
                                    and g.status=1
                                   join cgm c
                                     on c.chat_groups_id=gm.chat_groups_id
                                  where gm.user_id=${userObj.id}
                                    and (g.type=1 or gm.status in (1,6))
                                  Limit 1                                 
                                )
                         )`     
          };
          //console.log('context.SQL',context.sql);
          //common.setParamsForSQL(params,context);
          const resDB = await query.find0(context);
          if (resDB.length>0) {
            result=resDB[0];  
          };
        }
      } catch (err) {
        console.log(err);
      }
    }
    return result;
}
