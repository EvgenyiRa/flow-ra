'use strict';
const query = require('../../db_apis/query.js'),
      common = require('../../services/common.js'),
      getSqlUserBroadcast = require('../../forApi/getSqlUserBroadcast.js');

module.exports=async (params,authKey)=> {
    /*console.log('params',params);
    console.log('authKey',authKey);*/
    let result={err:'srv.unexpectedDb'};
    if ((typeof params.userId==='number') && (typeof params.chatGroupsId==='number') &&
        (typeof params.agree==='number') && ([1,2,3].includes(params.agree)) && (typeof authKey==='string')) {
      try {
        const user=await common.getUserRedis(authKey);
        if (typeof user!=='boolean') {
          const userObj=JSON.parse(user.json);
          var context = {
            params:[params.userId,params.chatGroupsId,params.agree],
            sql:`WITH gNew AS (
                    /*Ищем подтверждаемую/отклоняемую группу*/
                    Select Distinct gm.chat_groups_id
                      From chat_groups_members gm
                      Join chat_groups g
                        on g.id=gm.chat_groups_id
                       and g.type=1
                       and g.status=2
                       and g.creator_id!=${userObj.id}/*запрещаем подтверждать группы созданные текущим пользователем*/
                       and gm.chat_groups_id=$2
                      join chat_groups_members gm2
                        on gm2.chat_groups_id=gm.chat_groups_id
                       and gm2.user_id=$1
                     where gm.user_id=${userObj.id}
                  ),
                  delCGM AS (
                    Delete From chat_groups_members
                     USING gNew as g
                     WHERE chat_groups_members.chat_groups_id = g.chat_groups_id
                       AND ($3::int in (2,3))
                  ),
                  logsCGM AS (
                    INSERT INTO chat_logs(user_id, action, params_new, params_old, insdate, tab_name, auth_id)                            
                    SELECT Distinct 
                           ${userObj.id},
                            'del',
                            null::jsonb,                             
                            jsonb_build_object(
                              'chat_groups_id', g.chat_groups_id,
                              'user_id', $1
                            ),
                            CURRENT_TIMESTAMP,
                            'chat_groups_members',
                            ${userObj.authId}
                      FROM gNew g
                     Where ($3::int in (2,3))
                  ),
                  delCG AS (
                    Delete From chat_groups
                     USING gNew as g
                     WHERE chat_groups.id = g.chat_groups_id
                       AND ($3::int in (2,3))
                  ),
                  logsCG AS (
                    INSERT INTO chat_logs(user_id, action, params_new, params_old, insdate, tab_name, auth_id)                            
                    SELECT Distinct 
                           ${userObj.id},
                            'del',
                            null::jsonb,                             
                            to_jsonb(g1),
                            CURRENT_TIMESTAMP,
                            'chat_groups',
                            ${userObj.authId}
                      FROM gNew g
                      Join chat_groups g1
                        on g1.id=g.chat_groups_id
                     Where ($3::int in (2,3))
                  ),
                  upd as (
                    Update chat_groups
                       Set status=1
                      FROM gNew AS g
                     WHERE chat_groups.id = g.chat_groups_id
                       AND $3::int=1
                  ),
                  logsCG2 AS (
                    INSERT INTO chat_logs(user_id, action, params_new, params_old, insdate, tab_name, auth_id)                            
                    SELECT Distinct 
                            ${userObj.id},
                            'upd',
                            jsonb_build_object(
                              'id', g1.id,
                              'status',1 
                            ),                            
                            to_jsonb(g1),                             
                            CURRENT_TIMESTAMP,
                            'chat_groups',
                            ${userObj.authId}
                      FROM gNew g
                      Join chat_groups g1
                        on g1.id=g.chat_groups_id
                      Where $3::int=1
                  )
                  Select jsonb_build_object(
                            'user',(Select jsonb_agg(i)
                                      From (${getSqlUserBroadcast(`(
                                                Select $1 as user_id,i.chat_groups_id
                                                  From gNew i
                                              )`)}
                                            ) i
                                    ),
                            'group_id',(Select chat_groups_id From gNew)/*необходимо чтобы убедиться ниже что можем блокировать не просто так ниже*/
                          ) val`
          };
          var resDB=(await query.find0(context))[0].val;
          if ((params.agree === 3) && (typeof resDB.group_id==='number')) {
            /*Добавляем в заблокированные*/
            await query.find0({
              params:[params.userId],
              sql:`WITH icub as (
                    INSERT INTO chat_users_block (creator_id, user_id, insdate)
                    VALUES (${userObj.id}, $1, CURRENT_TIMESTAMP)
                        ON CONFLICT ON CONSTRAINT chat_users_block_pkey DO NOTHING
                    RETURNING *
                  )
                  INSERT INTO chat_logs(user_id, action, params_new, params_old, insdate, tab_name, auth_id)                            
                  SELECT ${userObj.id},
                          'add',
                          to_jsonb(icub),
                          null::jsonb,                          
                          CURRENT_TIMESTAMP,
                          'chat_users_block',
                          ${userObj.authId}
                    FROM icub`
            })
          }  
          return {ok:true,user:resDB.user};
        }
      } catch (err) {
        console.log(err);
      }
    }
    return result;
}
