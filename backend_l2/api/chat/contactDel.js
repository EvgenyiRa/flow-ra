'use strict';
const query = require('../../db_apis/query.js'),
      common = require('../../services/common.js'),
      getSqlUserBroadcast = require('../../forApi/getSqlUserBroadcast.js');

module.exports=async (params,authKey)=> {
    /*console.log('params',params);
    console.log('authKey',authKey);*/
    let result={err:'srv.unexpectedDb'};
    if ((typeof params.chatGroupsId==='number') && (typeof params.chatGroupsType==='number') && (typeof authKey==='string')) {
      try {
        const user=await common.getUserRedis(authKey);
        if (typeof user!=='boolean') {
          const userObj=JSON.parse(user.json);
          var context = {
            params:[params.chatGroupsId,params.chatGroupsType],
            sql:`WITH gDel AS (
                    /*Ищем удаляемую группу*/
                    Select Distinct g.*
                      From chat_groups g                                               
                      left join chat_groups_members gm2
                        on gm2.chat_groups_id=g.id
                       and gm2.user_id=${userObj.id}
                       and g.type=1
                     where g.id=$1
                       and g.type=$2
                       and ((g.type=1 and (gm2.chat_groups_id is not null) and ((g.status=2 and g.creator_id=${userObj.id}) or (g.status=1)))
                            or (g.type in (2,3) and g.status=1 and g.creator_id=${userObj.id})
                           )/*удалить можно или активный контакт 
                            или контакт на подтверждении автор которого текущий пользователь
                            или группу/канал автор которой текущий пользователь*/
                  ),
                  delCGM AS (
                    Delete From chat_groups_members
                     USING gDel as g
                     WHERE chat_groups_members.chat_groups_id = g.id
                  ),
                  logsCGM AS (
                    INSERT INTO chat_logs(user_id, action, params_new, params_old, insdate, tab_name, auth_id)
                      SELECT ${userObj.id},
                            'del',
                            NULL::jsonb,
                            jsonb_agg(to_jsonb(gm)),
                            CURRENT_TIMESTAMP,
                            'chat_groups_members',
                            ${userObj.authId}
                      FROM gDel g
                      JOIN chat_groups_members gm 
                        ON gm.chat_groups_id = g.id
                       AND gm.user_id != ${userObj.id}
                     GROUP BY g.id
                  ),
                  delCG AS (
                    Delete From chat_groups
                     USING gDel as g
                     WHERE chat_groups.id = g.id
                  ),
                  logsCG AS (
                    INSERT INTO chat_logs(user_id, action, params_new, params_old, insdate, tab_name, auth_id)                            
                    SELECT Distinct 
                           ${userObj.id},
                            'del',
                            null::jsonb,                             
                            to_jsonb(g),
                            CURRENT_TIMESTAMP,
                            'chat_groups',
                            ${userObj.authId}
                      FROM gDel g
                  ),
                  /*удаляем админов для групп/каналлов и пишем логи об этом*/
                  delGA AS (
                    Delete From chat_groups_admin
                     USING gDel as g
                     WHERE chat_groups_admin.chat_groups_id = g.id
                       and g.type in (2,3)
                  ),
                  logsDGA AS (
                    INSERT INTO chat_logs(user_id, action, params_new, params_old, insdate, tab_name, auth_id)
                    SELECT ${userObj.id},
                            'del',
                            NULL::jsonb,
                            jsonb_build_object(
                              'chat_groups_id', g.id,
                              'users', jsonb_agg(gm.user_id),
                              'ids', jsonb_agg(gm.id)
                            ),
                            CURRENT_TIMESTAMP,
                            'chat_groups_admin',
                            ${userObj.authId}
                      FROM gDel g
                      JOIN chat_groups_admin gm 
                        ON gm.chat_groups_id = g.id
                       AND gm.user_id != ${userObj.id}
                     Where g.type in (2,3)
                     GROUP BY g.id
                  )
                  Select jsonb_build_object(
                          'users',(Select jsonb_agg(i)
                                     From (${getSqlUserBroadcast(`(
                                          /*отдаем всех активных членов группы, чтобы сообщить об удалении*/
                                          Select gm.user_id,gm.chat_groups_id
                                            From gDel g
                                            Join chat_groups_members gm
                                              on gm.chat_groups_id = g.id
                                             and gm.user_id != ${userObj.id})`)}
                                          ) i
                                  ),
                          'groupInfo',(Select jsonb_build_object(
                                                'name', g.name,
                                                'type', g.type,
                                                'status',g.status 
                                              )
                                         From gDel g
                                        Limit 1 
                                      )
                        ) val`
          };
          var resDB=await query.find0(context); 
          return {
            ok:true,
            users:resDB[0].val.users,
            groupInfo:resDB[0].val.groupInfo
          };
        }
      } catch (err) {
        console.log(err);
      }
    }
    return result;
}
