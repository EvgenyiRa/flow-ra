'use strict';
const query = require('../../db_apis/query.js'),
      common = require('../../services/common.js'),
      configs = require('../../configs/configs.js');

module.exports=async (params,authKey)=> {
    /*console.log('params',params);
    console.log('authKey',authKey);*/
    var result=[];
    if (typeof authKey==='string') {
      try {
        const user=await common.getUserRedis(authKey);
        if (typeof user!=='boolean') {
          const userObj=JSON.parse(user.json);
          const context = {
            params:[],
            sql:`with gen as (
                  SELECT t.*,
                         true is_chat_groups_admin, 
                         CASE 
                            WHEN COUNT(p.id) = 0 THEN NULL
                            ELSE json_agg(p.id ORDER BY COALESCE(p.gen,0) DESC, p.id desc)
                          END as photo
                  FROM (
                    SELECT DISTINCT
                          R.USER_ID id,
                          R.FIO fio,
                          r.login, 
                          r.email, 
                          r.phone,
                          gm.chat_groups_id,
                          g.insdate group_insdate,
                          1 chat_groups_type,
                          g.status chat_groups_status,
                          g.creator_id chat_groups_creator_id
                      FROM REP_USERS R
                      join chat_groups_members gm
                        on gm.user_id=r.user_id
                      join (select distinct g.id,
                                  g.insdate,
                                  g.status,
                                  g.creator_id 
                              from chat_groups g
                              join chat_groups_members gm
                                on g.id=gm.chat_groups_id
                              and gm.user_id=${userObj.id}
                            where g.type=1 /*два пользователя*/ 
                              and g.status in (1,2) /*1-активна, 2-ожидает подтверждения пользователя для 1 типа*/
                            ) g
                        on g.id=gm.chat_groups_id                  
                    WHERE r.status=4
                      AND r.user_id!=${userObj.id}
                   ) t
                   left join rep_users_photo p 
                     on p.USER_ID=t.id
                    and ((t.chat_groups_status=1) 
                         or (t.chat_groups_status=2 and (t.chat_groups_creator_id!=${userObj.id} or COALESCE(p.gen,0)=1))
                        )
                   GROUP BY t.id,
                            t.fio,
                            t.login, 
                            t.email, 
                            t.phone,
                            t.chat_groups_id,
                            t.group_insdate,
                            t.chat_groups_type,
                            t.chat_groups_status,
                            t.chat_groups_creator_id
                   union all
                   Select t.*,
                          CASE 
                            WHEN COUNT(p.id) = 0 THEN NULL
                            ELSE json_agg(p.id ORDER BY COALESCE(p.gen,0) DESC, p.id desc)
                          END as photo
                     From (     
                      SELECT DISTINCT
                              g.id id,
                              g.name fio,
                              case when (g.is_public=true or gm.status in (1,6)) then g.sysname else null end login, 
                              gm.creator_id::text email,/*используем для передачи id пользователя пригласившего в группу*/ 
                              case when g.is_public=true then '1' else '0' end phone,
                              g.id chat_groups_id,
                              g.insdate group_insdate,
                              g.type chat_groups_type,
                              gm.status chat_groups_status,
                              g.creator_id chat_groups_creator_id,
                              case when Coalesce(ga.status,0)=1 then true
                                else false
                              end is_chat_groups_admin
                        FROM chat_groups g
                        join chat_groups_members gm
                          on g.id=gm.chat_groups_id
                         and gm.user_id=${userObj.id}
                         and gm.status in (1,2,3,5,6)
                        left join chat_groups_admin ga
                          on ga.chat_groups_id=g.id
                         and ga.user_id=${userObj.id}/*проверка принадлежности к админам*/
                         and ga.status=1
                        join rep_users r
                          on r.user_id=gm.creator_id
                         and (gm.status=1 or r.status=4)/*проверка что приглашение не от заблокированного пользователя*/ 
                       WHERE g.type in (2,3) /*2 - группа, 3 - канал*/ 
                         and g.status=1
                    ) t
                   left join chat_groups_photo p 
                     on p.chat_groups_id=t.id
                    and (t.phone='1' or t.chat_groups_status in (1,6) or p.id=(
                      select id from chat_groups_photo where chat_groups_id=t.id
                       order by coalesce(gen,0) desc,id desc limit 1))
                  GROUP BY t.id,
                            t.fio,
                            t.login, 
                            t.email, 
                            t.phone,
                            t.chat_groups_id,
                            t.group_insdate,
                            t.chat_groups_type,
                            t.chat_groups_status,
                            t.chat_groups_creator_id,
                            t.is_chat_groups_admin              
                ),
                sort_m as (
                  SELECT DISTINCT ON (m.chat_groups_id) m.chat_groups_id, m.insdate
                    FROM chat_msgs m
                    join gen g
                      on g.chat_groups_id=m.chat_groups_id
                     and (g.chat_groups_type=1 or g.chat_groups_status in (1,6))                 
                   ORDER BY m.chat_groups_id, m.insdate DESC
                )
                Select g.id,
                       g.fio,
                       g.login, 
                       g.email, 
                       g.phone,
                       g.chat_groups_id,
                       g.chat_groups_type,
                       g.chat_groups_status,
                       g.chat_groups_creator_id,
                       g.group_insdate,
                       g.is_chat_groups_admin,
                       g.photo,
                       m.msgs_count,
                       /*99999 msgs_count*/
                       Coalesce(cs.pwa_push,true) pwa_push,
                       /*доступность пользователя (онлайн - есть хотя бы одна сессия с активным веб-сокетом, rep_users_auth.state=true);
                         только для подтверждённых личных контактов - до согласия присутствие не раскрываем, у групп/каналов null*/
                       case when ((g.chat_groups_type=1) and (g.chat_groups_status=1))
                              then exists(Select 1
                                            From rep_users_auth rua
                                           Where rua.user_id=g.id
                                             and rua.state=true and rua.key_socket is not null
                                             and rua.expires_at>CURRENT_TIMESTAMP)
                            else null
                       end is_online
                  From gen g
                  Left Join sort_m s
                    on s.chat_groups_id=g.chat_groups_id
                  LEFT JOIN LATERAL (
                    SELECT COUNT(1) msgs_count
                      FROM chat_msgs m
                      JOIN chat_msgs_state s
                        on s.msg_id = m.id
                       AND s.user_id = ${userObj.id}
                     WHERE m.chat_groups_id = g.chat_groups_id                        
                  ) m ON TRUE
                  Left Join chat_groups_user_settings cs
                    on cs.chat_groups_id=g.chat_groups_id
                   and cs.user_id = ${userObj.id}
                 order by case when ((g.chat_groups_status=2) and (g.chat_groups_type=1)) then 1
                            else 2
                          end,  
                          coalesce(s.insdate,to_date('01.01.2000','DD.MM.YYYY')) desc,
                          g.group_insdate desc`    
          };
          //console.log('context.SQL',context.sql);
          //common.setParamsForSQL(params,context);
          result = await query.find0(context);
        }
      } catch (err) {
        console.log('err chat.getContacts',err);
        return false;
      }
    }
    return result;
}
