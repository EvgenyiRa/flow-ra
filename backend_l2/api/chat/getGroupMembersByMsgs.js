'use strict';
const query = require('../../db_apis/query.js'),
      common = require('../../services/common.js');

module.exports=async (groupId,msgs,authKey)=> {
  /*console.log('params',params);
  console.log('authKey',authKey);*/
  var result={};
  if ((Number.isSafeInteger(groupId)) && (Array.isArray(msgs)) && (msgs.length>0) && (msgs.length<=200)
      && (msgs.every(Number.isSafeInteger)) && (typeof authKey==='string')) {
    try {
      const user=await common.getUserRedis(authKey);
      if (typeof user!=='boolean') {
          const userObj=JSON.parse(user.json);
          const context = {
            params:[groupId,msgs,userObj.id],
            sql:`WITH viewer AS (
                      SELECT g.type=2 OR ga.id IS NOT NULL AS full_access,ga.id IS NOT NULL AS admin
                        FROM chat_groups g
                        LEFT JOIN chat_groups_admin ga ON ga.chat_groups_id=g.id AND ga.user_id=$3 AND ga.status=1
                       WHERE g.id=$1 AND g.status=1
                    )
                    SELECT t.id,
                          t.fio,
                          t.login, 
                          CASE WHEN (SELECT full_access FROM viewer) OR t.id=$3 THEN t.email END email,
                          CASE WHEN (SELECT full_access FROM viewer) OR t.id=$3 THEN t.phone END phone,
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
                          From (SELECT R3.USER_ID id,
                                       R3.fio, R3.login, R3.email, R3.phone
                                  from chat_groups g
                                  join chat_groups_members gm
                                    on g.id=gm.chat_groups_id
                                  and gm.user_id=${userObj.id}
                                  and gm.status in (1,6)
                                  join chat_msgs m
                                    on m.chat_groups_id=g.id
                                  and m.id=ANY($2::numeric[])
                                  and (m.type<>12 or (select admin from viewer))
                                  and m.type in (8,9,10,11,12)
                                  join REP_USERS R3
                                    on r3.user_id=ANY(string_to_array(
                                      case when m.type in (8,9,10,11,12) and m.txt ~ '^[0-9]+(,[0-9]+)*$' then m.txt end, ','
                                    )::int[])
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
                                  and gm.status in (1,6)
                                  join chat_msgs m
                                    on m.chat_groups_id=g.id
                                  and m.id=ANY($2::numeric[])
                                  and (m.type<>12 or (select admin from viewer))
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
