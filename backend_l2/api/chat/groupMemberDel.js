'use strict';
const query = require('../../db_apis/query.js'),
      common = require('../../services/common.js'),
      getSqlUserBroadcast = require('../../forApi/getSqlUserBroadcast.js'),
      checkGroupUsersIds = require('../../forApi/checkGroupUsersIds.js'),
      {msg} = require('../../forApi/i18n.js');

//понятная причина, если никто не удалён (запрос отклонён проверками check_d или удалять некого);
//ключ messages.js фронтенда, kind - group|channel (склонение "группа/канал" - в переводе)
const getErr=(info,isSelf)=>{
  if (info===null) {
    return 'srv.groupNotFoundShort';
  }
  const kind=(info.type===2)?'group':'channel';
  if (!info.is_member) {
    return msg('srv.notMember',{kind});
  }
  if (info.is_creator) {
    return (isSelf)?msg('srv.creatorCantLeave',{kind}):msg('srv.cantRemoveCreator',{kind});
  }
  if (isSelf) {
    return msg('srv.leaveFailed',{kind});
  }
  if (!info.is_admin) {
    return msg('srv.onlyAdminRemoves',{kind});
  }
  if (Array.isArray(info.admins)) {
    return msg('srv.membersAreAdmins',{kind,n:info.admins.length,names:info.admins.map(el=>`"${el}"`).join(', ')});
  }
  return msg('srv.notFoundAmongMembers',{kind});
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
          //свой id есть в списке только когда пользователь покидает группу/канал сам (без usersIds)
          const usersIds=checkGroupUsersIds(params.usersIds,selfId);
          if (usersIds===false) {
            return {err:'srv.badUserList'};
          }
          const isSelf=((usersIds.length===1) && (usersIds[0]===selfId));
          if (usersIds.length>0) {            
            var context = {
              params:[params.chatGroupsId,usersIds],
              sql:`WITH check_d as (
                      /*если админ удаляет сам себя (покидает канал/группу) то надо удалить еще из админов,
                      если не админ то может удалить только сам себя,
                      владелец группы не может удалить себя из членов, а другие - его,
                      других админов (в т.ч. приглашенных) из членов не удаляем: сначала из админов (запрос отклоняется целиком)*/
                      Select g.id,
                            case when ga.id is null and array_length($2::int[], 1)=1 and ${userObj.id}=ANY($2::int[]) then 1
                                  when ga.id is not null and array_length($2::int[], 1)=1 and ${userObj.id}=ANY($2::int[]) then 2
                                  when ga.id is not null and array_length($2::int[], 1)>0 then 3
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
                        and not exists(Select 1
                                         From chat_groups_admin ca
                                        Where ca.chat_groups_id=g.id
                                          and ca.user_id=ANY($2::int[])
                                          and ca.user_id!=${selfId})
                    ),
                    info as (
                      /*причина отказа для понятной ошибки (если check_d пустой или удалять некого)*/
                      Select g.type,
                             g.creator_id=ANY($2::int[]) is_creator,
                             (gm.user_id is not null) is_member,
                             (ga.user_id is not null) is_admin,
                             (Select jsonb_agg(r.fio order by r.fio)
                                From chat_groups_admin ca
                                Join rep_users r
                                  on r.user_id=ca.user_id
                               Where ca.chat_groups_id=g.id
                                 and ca.user_id=ANY($2::int[])
                                 and ca.user_id!=${selfId}
                             ) admins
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
                      /*Удаляем из членов, но только не админов, если только админ не удаляет сам себя*/                      
                      Select gm.*
                        From check_d as с
                        join chat_groups_members gm
                          on gm.chat_groups_id = с.id
                         AND gm.user_id=ANY($2::int[])
                        LEFT JOIN chat_groups_admin AS ca 
                          ON ca.chat_groups_id = с.id
                         AND ca.user_id=gm.user_id
                        WHERE с.type_del>0
                          AND (ca.id is null OR gm.user_id=${userObj.id})
                          and (gm.status=1 OR с.type_del=3)/*админ может удалить другого в любом статусе*/  
                    ),
                    delCGM AS (
                      Delete From chat_groups_members
                      USING itemsDelCGM d                          
                      WHERE chat_groups_members.chat_groups_id = d.chat_groups_id
                        AND chat_groups_members.user_id=d.user_id
                      Returning chat_groups_members.* /*иначе возвращает все поля включая itemsDelCGM*/
                      /*UPDATE chat_groups_members
                         SET status = 4
                        FROM itemsDelCGM d
                       WHERE chat_groups_members.chat_groups_id = d.chat_groups_id
                         AND chat_groups_members.user_id = d.user_id
                      RETURNING chat_groups_members.* */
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
                              'chat_groups_members',
                              ${userObj.authId}
                        FROM delCGM d
                       GROUP BY d.chat_groups_id
                      /*SELECT ${userObj.id},
                              'upd',
                              to_jsonb(d),                             
                              to_jsonb(o),
                              CURRENT_TIMESTAMP,
                              'chat_groups_members',
                              ${userObj.authId}
                        FROM delCGM d
                        JOIN itemsDelCGM o
                          on o.user_id=d.user_id*/
                    ),
                    delCGA as (
                      Delete From chat_groups_admin
                      USING check_d as с
                      WHERE chat_groups_admin.chat_groups_id = с.id
                        AND chat_groups_admin.user_id=${userObj.id}
                        AND с.type_del=2
                        /*из админов - только вместе с выходом из членов*/
                        AND exists(Select 1 From itemsDelCGM d Where d.user_id=${selfId})
                      RETURNING chat_groups_admin.*
                    ),
                    logsCGA AS (
                      INSERT INTO chat_logs(user_id, action, params_new, params_old, insdate, tab_name, auth_id)                            
                      SELECT Distinct 
                            ${userObj.id},
                              'del',
                              null::jsonb,                             
                              to_jsonb(d),
                              CURRENT_TIMESTAMP,
                              'chat_groups_admin',
                              ${userObj.authId}
                        FROM delCGA d
                    ),
                    insMsgs as (
                      /*создаем сообщение об удалении пользователей,
                      но только если пользователь действующий
                      */
                      INSERT INTO chat_msgs(chat_groups_id, autor_id, insdate, txt, stage,type) 
                      Select gm.chat_groups_id,
                              ${userObj.id},
                              CURRENT_TIMESTAMP,
                              string_agg(gm.user_id::text, ','),
                              1,
                              9
                        from itemsDelCGM gm
                       Where gm.status=1
                       GROUP BY gm.chat_groups_id
                      RETURNING id,txt
                    ),
                    thisGM as (${getSqlUserBroadcast(`(
                      /*получаем всех членов группы/каналла, которым надо отправить сообщение об удалении пользователей, 
                      за исключением удаляемых пользователей и возможного админа который это делает (возможно пользователь удаляем сам себя)
                      при наличии отправленного сообщения (может не быть если удаляли не действующих членов)*/
                      Select gm.*
                        From check_d c
                        Join insMsgs ms
                          on ms.id is not null 
                        Join chat_groups_members gm
                          on gm.chat_groups_id=c.id
                          and NOT gm.user_id=ANY($2::int[])
                          and gm.status=1
                          and gm.user_id!=${userObj.id}
                        Where c.type_del>0)`)}
                    )                      
                    Select jsonb_build_object(
                              'msgId', (Select m.id From insMsgs m),
                              'txt', (Select m.txt From insMsgs m),
                              'users', (Select jsonb_agg(i) From thisGM i),
                              'typeDel', (Select c.type_del From check_d c),
                              'usersDel',(Select jsonb_agg(i)
                                            From (${getSqlUserBroadcast(`(
                                                  /*у активных пользователей сразу удаляем группу/канал из контактов: для них не будет сообщения*/
                                                  Select gm.*
                                                    From delCGM gm)`)}
                                                 ) i
                                         ),
                              'usersDelInfo',(Select jsonb_agg(i)
                                                /*информация об удаляемых пользователях, чтобы сделать красивое пуш-сообщение*/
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
              //никто не удалён - запрос отклонён: возвращаем причину
              return (Array.isArray(val.usersDelInfo))?val:{err:getErr(info,isSelf)};
            }
          }
          else {
            return {err:'srv.noUsersToDelete'};
          }
        }
      } catch (err) {
        console.log(err);
      }
    }
    return result;
}