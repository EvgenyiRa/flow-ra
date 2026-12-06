'use strict';
const query = require('../../db_apis/query.js'),
      common = require('../../services/common.js'),
      getSqlUserBroadcast = require('../../forApi/getSqlUserBroadcast.js'),
      checkGroupUsersIds = require('../../forApi/checkGroupUsersIds.js'),
      {msg} = require('../../forApi/i18n.js');

//понятная причина, если никто не снят с админов (запрос отклонён проверками check_d или снимать некого);
//ключ messages.js фронтенда, kind - group|channel
const getErr=(info)=>{
  if (info===null) {
    return 'srv.groupNotFoundShort';
  }
  const kind=(info.type===2)?'group':'channel';
  if (!info.is_member) {
    return msg('srv.notMember',{kind});
  }
  if (info.is_creator) {
    return msg('srv.cantUnadminCreator',{kind});
  }
  if (!info.is_admin) {
    return msg('srv.onlyAdminUnadmins',{kind});
  }
  return msg('srv.notFoundAmongAdmins',{kind});
};

module.exports=async (params,authKey)=> {
    /*console.log('params',params);
    console.log('authKey',authKey);*/
    let result={err:'srv.unexpectedDb'};
    if ((typeof params?.chatGroupsId==='number') 
        && (!(params.hasOwnProperty('usersIds')) || (Array.isArray(params.usersIds))) 
        && (typeof authKey==='string')) 
    {
      try {
        const user=await common.getUserRedis(authKey);
        if (typeof user!=='boolean') {
          const userObj=JSON.parse(user.json),
                selfId=+userObj.id;
          const usersIds=checkGroupUsersIds(params.usersIds,selfId);
          if (usersIds===false) {
            return {err:'srv.badUserList'};
          }
          if (usersIds.length>0) {
            var context = {
              params:[params.chatGroupsId,usersIds],
              sql:`WITH check_d as (
                      /*только админ может удалять (включая себя),
                      владелец группы не может удалить себя из админов*/
                      Select g.id,
                             case when ga.id is not null and array_length($2::int[], 1)>0 then 3
                                 else 0
                             end type_del,
                             g.name,
                             g.type      
                        From chat_groups g                                              
                        Left join chat_groups_admin ga
                          on ga.chat_groups_id=g.id
                         and ga.user_id=${userObj.id}
                         and ga.status=1
                        join chat_groups_members gm
                          on gm.chat_groups_id=g.id
                         and gm.user_id=${userObj.id}
                       WHERE g.id=$1
                         and g.type in (2,3) /*2 - группа, 3 - канал*/ 
                         and g.status=1
                         and not g.creator_id=ANY($2::int[])
                    ),
                    info as (
                      /*причина отказа для понятной ошибки (если check_d пустой или снимать некого)*/
                      Select g.type,
                             g.creator_id=ANY($2::int[]) is_creator,
                             (gm.user_id is not null) is_member,
                             (ga.user_id is not null) is_admin
                        From chat_groups g
                        Left join chat_groups_members gm
                          on gm.chat_groups_id=g.id
                         and gm.user_id=${selfId}
                        Left join chat_groups_admin ga
                          on ga.chat_groups_id=g.id
                         and ga.user_id=${selfId}
                         and ga.status=1
                       WHERE g.id=$1
                         and g.type in (2,3)
                         and g.status=1
                       Limit 1
                    ),
                    itemsDelCGM AS (
                      Select gm.*
                        From check_d as с
                        join chat_groups_admin gm
                          on gm.chat_groups_id = с.id
                         AND gm.user_id=ANY($2::int[])                        
                        WHERE с.type_del=3 
                    ),
                    delCGM AS (
                      Delete From chat_groups_admin
                      USING itemsDelCGM d                          
                      WHERE chat_groups_admin.chat_groups_id = d.chat_groups_id
                        AND chat_groups_admin.user_id=d.user_id
                      Returning chat_groups_admin.* /*иначе возвращает все поля включая itemsDelCGM*/
                    ),
                    logsCGM AS (
                      INSERT INTO chat_logs(user_id, action, params_new, params_old, insdate, tab_name, auth_id) 
                      SELECT ${userObj.id},
                              'del',
                              null::jsonb,                             
                              jsonb_build_object(
                                'chat_groups_id', d.chat_groups_id,
                                'users', jsonb_agg(d.user_id)
                              ),
                              CURRENT_TIMESTAMP,
                              'chat_groups_admin',
                              ${userObj.authId}
                        FROM delCGM d
                       GROUP BY d.chat_groups_id
                    ),
                    selUpdCGM2 AS (
                      /*получаем членов если это не действующий админ*/
                      Select gm.*
                        From chat_groups_members gm
                        join itemsDelCGM d                          
                          on gm.chat_groups_id = d.chat_groups_id
                         AND gm.user_id=d.user_id
                       Where gm.status in (5,6)
                    ),
                    delCGM2 AS (
                      /*удаляем из членов если это не действующий админ и до приглашения он не был членом группы*/
                      Delete From chat_groups_members
                      USING selUpdCGM2 d                          
                      WHERE chat_groups_members.chat_groups_id = d.chat_groups_id
                        AND chat_groups_members.user_id=d.user_id
                        AND chat_groups_members.status=5
                      Returning chat_groups_members.* /*иначе возвращает все поля включая itemsDelCGM*/
                    ),
                    logsCGM2 AS (
                      INSERT INTO chat_logs(user_id, action, params_new, params_old, insdate, tab_name, auth_id) 
                      SELECT ${userObj.id},
                              'del',
                              null::jsonb,                             
                              jsonb_build_object(
                                'chat_groups_id', d.chat_groups_id,
                                'users', jsonb_agg(d.user_id)
                              ),
                              CURRENT_TIMESTAMP,
                              'chat_groups_members',
                              ${userObj.authId}
                        FROM delCGM2 d
                       GROUP BY d.chat_groups_id
                    ),                    
                    updCGM2 AS (
                      /*обновляем статус членов если это не действующий админ и до приглашения он был членом группы*/
                      Update chat_groups_members
                         Set status=1
                        From selUpdCGM2 d                          
                       WHERE chat_groups_members.chat_groups_id = d.chat_groups_id
                         AND chat_groups_members.user_id=d.user_id
                         AND chat_groups_members.status=6
                      Returning chat_groups_members.* /*иначе возвращает все поля включая itemsDelCGM*/
                    ),
                    logsUCGM2 AS (
                      INSERT INTO chat_logs(user_id, action, params_new, params_old, insdate, tab_name, auth_id) 
                      SELECT ${userObj.id},
                              'upd',
                              to_jsonb(d),
                              to_jsonb(gm),                                                           
                              CURRENT_TIMESTAMP,
                              'chat_groups_members',
                              ${userObj.authId}
                        FROM updCGM2 d
                        Join selUpdCGM2 gm                          
                          on gm.chat_groups_id = d.chat_groups_id
                         AND gm.user_id=d.user_id 
                    ),
                    insMsgs as (
                      /*создаем сообщение об удалении админов,
                      но только для действующих
                      */
                      INSERT INTO chat_msgs(chat_groups_id, autor_id, insdate, txt, stage,type) 
                      Select gm.chat_groups_id,
                              ${userObj.id},
                              CURRENT_TIMESTAMP,
                              string_agg(gm.user_id::text, ','),
                              1,
                              11
                        from itemsDelCGM gm
                       Where gm.status=1
                       GROUP BY gm.chat_groups_id
                      RETURNING id,txt
                    ),
                    thisGM as (${getSqlUserBroadcast(`(
                      /*получаем всех членов группы/каналла, которым надо отправить сообщение об удалении админов,
                      если отправили сообщение (удалили действующих админов)*/
                      Select gm.*
                        From check_d c
                        Join insMsgs ms
                          on ms.id is not null
                        Join chat_groups_members gm
                          on gm.chat_groups_id=c.id
                         and gm.status=1
                         and gm.user_id!=${userObj.id} 
                       Where c.type_del>0)`)}
                    )                      
                    Select jsonb_build_object(
                              'msgId', (Select m.id From insMsgs m),
                              'txt', (Select m.txt From insMsgs m),
                              'users', (Select jsonb_agg(i) From thisGM i),
                              'usersDel',(Select jsonb_agg(i)
                                            From (${getSqlUserBroadcast(`(
                                                  /*у активных пользователей, которые не успели подтвердить свое согласие стать админом:
                                                  сразу удаляем группу/канал из контактов или меняем статус на единицу 
                                                  (в зависимости от того были ли они членами группы до приглашения)*/
                                                  Select gm.*
                                                    From selUpdCGM2 gm)`)}
                                                  ) i
                                          ),
                              'usersDelInfo',(Select jsonb_agg(i)
                                                /*информация об удаляемых пользователях-администраторах, чтобы сделать красивое пуш-сообщение*/
                                                From (Select gm.user_id,r.fio,gm.status
                                                        From delCGM gm
                                                        Join REP_USERS R
                                                          on gm.user_id=r.user_id
                                                     ) i
                                              ),
                              'groupInfo',(Select jsonb_build_object(
                                                    'name', g.name,
                                                    'type', g.type
                                                  )                                                  
                                             From check_d g
                                            Limit 1
                                          ),
                              'info',(Select to_jsonb(i) From info i)
                            ) val`
            };
            var resDB=await query.find0(context);
            if (resDB.length>0) {
              const val=resDB[0].val,
                    info=val.info;
              delete val.info;
              //никто не снят - запрос отклонён: возвращаем причину
              return (Array.isArray(val.usersDelInfo))?val:{err:getErr(info)};
            }
          }
        }
      } catch (err) {
        console.log(err);
      }
    }
    return result;
}