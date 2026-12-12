'use strict';
const query = require('../../db_apis/query.js'),
      common = require('../../services/common.js');

module.exports=async (authKey)=> {
    /*console.log('params',params);
    console.log('authKey',authKey);*/
    var result={};
    if (typeof authKey==='string') {
      try {
        const user=await common.getUserRedis(authKey);
        if (typeof user!=='boolean') {
          const userObj=JSON.parse(user.json);
          const context = {
            params:[],
            sql:`SELECT t.*,
                         CASE 
                            WHEN COUNT(p.id) = 0 THEN NULL
                            ELSE json_agg(p.id ORDER BY COALESCE(p.gen,0) DESC, p.id desc)
                          END as photo
                  FROM (
                    SELECT
                          R2.USER_ID id,
                          R2.FIO fio,
                          r2.login, 
                          CASE WHEN BOOL_OR(g.type=2) THEN r2.email END email, 
                          CASE WHEN BOOL_OR(g.type=2) THEN r2.phone END phone
                      FROM REP_USERS R
                      join chat_groups_members gm
                        on gm.user_id=r.user_id
                       and gm.status=2
                      join chat_groups g
                        on g.id=gm.chat_groups_id
                       and g.type in (2,3)
                       and g.status=1
                      join REP_USERS R2
                        on r2.status=4
                       and r2.user_id=gm.creator_id
                      /*все контакты пользователя, получаем только по тем по которым нет инфы для отображения приглашения*/ 
                      left join (Select gm3.user_id
                                   From chat_groups_members gm2
                                   Join chat_groups g
                                     on g.id=gm2.chat_groups_id
                                    and g.type=1
                                    and g.status in (1,2)
                                   join chat_groups_members gm3
                                     on gm3.chat_groups_id=g.id                                     
                                  Where gm2.user_id=${userObj.id} 
                                 ) ce
                        on ce.user_id=r2.user_id        
                     WHERE r.status=4
                       AND r.user_id=${userObj.id}
                       and ce.user_id is null
                     GROUP BY R2.USER_ID, R2.FIO, r2.login, r2.email, r2.phone
                   ) t
                   left join rep_users_photo p 
                     on p.USER_ID=t.id
                   GROUP BY t.id,
                            t.fio,
                            t.login, 
                            t.email, 
                            t.phone`    
          };
          //console.log('context.SQL',context.sql);
          //common.setParamsForSQL(params,context);
          var resultDB = await query.find0(context);
          for (const el of resultDB) {
            result[el.id]=el;  
          }
        }
      } catch (err) {
        console.log('err chat.getUsersInvitation',err);
      }
    }
    return result;
}
