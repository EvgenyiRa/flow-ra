'use strict';
const query = require('../../db_apis/query.js'),
      common = require('../../services/common.js'),
      configs=require('../../configs/configs.js');

module.exports=async (groupId,msgs,authKey)=> {
  /*console.log('params',params);
  console.log('authKey',authKey);*/
  var result={};
  if ((typeof groupId==='number') && (Array.isArray(msgs)) && (msgs.length>0) && (typeof authKey==='string')) 
  {
    try {
      const user=await common.getUserRedis(authKey);
      if (typeof user!=='boolean') {
          const userObj=JSON.parse(user.json);
          const context = {
            params:[groupId,msgs],
            sql:`SELECT t.id,
                          t.fio,
                          t.login, 
                          t.email, 
                          t.phone,
                          t.group_insdate,
                          t.chat_groups_status,
                          t.is_chat_groups_admin,
                         CASE 
                            WHEN COUNT(p.id) = 0 THEN NULL
                            ELSE json_agg(p.id ORDER BY COALESCE(p.gen,0) DESC, p.id desc)
                          END as photo
                  FROM (Select Distinct t.*,
                               gm2.insdate group_insdate,
                               gm2.status chat_groups_status,
                               case when ga2.id is not null then true
                                  else false
                               end is_chat_groups_admin
                          From (SELECT COALESCE(R3.USER_ID,R4.USER_ID) id,
                                        COALESCE(R3.FIO,r4.fio) fio,
                                        COALESCE(R3.login,r4.login) login, 
                                        COALESCE(R3.email,r4.email) email, 
                                        COALESCE(R3.phone,r4.phone) phone                            
                                  from chat_groups g
                                  join chat_groups_members gm
                                    on g.id=gm.chat_groups_id
                                  and gm.user_id=${userObj.id}
                                  and gm.status=1
                                  join chat_msgs m
                                    on m.chat_groups_id=g.id
                                  and m.id=ANY($2::int[])
                                  and m.type in (8,9,12)                          
                                  left join REP_USERS R3
                                    on m.type in (8,12)
                                  and m.txt::int=r3.user_id
                                  left join REP_USERS R4
                                    on m.type=9
                                  and r4.user_id=ANY(string_to_array(m.txt, ',')::int[])                          
                                where g.id=$1
                                Union all 
                                SELECT R3.USER_ID id,
                                      R3.FIO,
                                      R3.login, 
                                      R3.email, 
                                      R3.phone                           
                                  from chat_groups g
                                  join chat_groups_members gm
                                    on g.id=gm.chat_groups_id
                                  and gm.user_id=${userObj.id}
                                  and gm.status=1
                                  join chat_msgs m
                                    on m.chat_groups_id=g.id
                                  and m.id=ANY($2::int[])
                                  /*and m.type<8*/
                                  join REP_USERS R3
                                    on r3.user_id=m.autor_id                                                   
                                where g.id=$1
                                ) t 
                          Left join chat_groups_members gm2
                            on gm2.chat_groups_id=$1
                           and gm2.user_id=t.id
                          left join chat_groups_admin ga2
                            on ga2.chat_groups_id=$1
                           and ga2.user_id=t.id
                           and ga2.status=1                             
                        ) t
                  left join rep_users_photo p 
                    on p.USER_ID=t.id
                   and ((t.chat_groups_status=1) 
                         or (t.chat_groups_status=2 and COALESCE(p.gen,0)=1)
                       )
                 GROUP BY t.id,
                          t.fio,
                          t.login, 
                          t.email, 
                          t.phone,
                          t.group_insdate,
                          t.chat_groups_status,
                          t.is_chat_groups_admin`     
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
