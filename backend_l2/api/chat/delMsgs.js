'use strict';
const query = require('../../db_apis/query.js'),
      common = require('../../services/common.js'),
      getSqlUserBroadcast = require('../../forApi/getSqlUserBroadcast.js'),
      checkMsgIds = require('../../forApi/checkMsgIds.js');

//групповое удаление сообщений чата одним запросом (l1 chatDelMsgs; Chat.jsx - выделение сообщений и удаление одного).
//Права - как при удалении через chat.setMsgTxt (isDel): в личном чате - любые сообщения, в группе/канале - свои,
//админу - любые. Системные (type>=8) и уже удалённые не трогаются.
//params: {groupId, msgIds:[...] (не больше checkMsgIds.maxMsgIds)}
//Результат: {ok, ids - удалённые, groupType, groupName, users - получатели рассылки (getSqlUserBroadcast),
//unread - {user_id: сколько удалённых он ещё не прочитал}}.
//Только для l1 (browserDeniedMethods): в результате ключи сокетов и подписки других пользователей
module.exports=async (params,authKey,...others)=> {
  let result={};
  const msgIds=checkMsgIds(params?.msgIds);
  if ((typeof params==='object') && (params!==null) && (Number.isSafeInteger(params.groupId)) && (params.groupId>0)
      && (msgIds!==false) && (typeof authKey==='string') && (others.length===0)
     )
  {
    try {
      const user=await common.getUserRedis(authKey);
      if (user!==false) {
        const userObj=JSON.parse(user.json);
        const context = {
          params:[params.groupId,msgIds,userObj.id],
          sql:`WITH group_info as (
                  Select g.id chat_groups_id,
                         g.type chat_groups_type,
                         g.name chat_groups_name,
                         (ga.id is not null) is_admin
                    from chat_groups_members gm
                    join chat_groups g
                      on g.id=gm.chat_groups_id
                     and g.status=1/*только в активных группах*/
                    left join chat_groups_admin ga
                      on ga.chat_groups_id=g.id
                     and ga.user_id=$3::numeric
                     and ga.status=1
                   where gm.user_id=$3::numeric
                     and gm.chat_groups_id=$1::numeric
                     and (g.type=1 or gm.status in (1,6))/*как в chat.getMsgs: участник видит сообщения*/
                ),
                del_msgs as (
                  Update chat_msgs m
                     set stage=2,
                         upddate=CURRENT_TIMESTAMP
                    from group_info gi
                   where m.chat_groups_id=gi.chat_groups_id
                     and m.id=ANY($2::numeric[])
                     and m.stage=1
                     and m.type<8
                     and (gi.chat_groups_type=1 or m.autor_id=$3::numeric or gi.is_admin)
                  RETURNING m.id
                ),
                /*удалённое сообщение больше не числится непрочитанным*/
                del_cms as (
                  Delete From chat_msgs_state s
                   USING del_msgs d
                   WHERE s.msg_id=d.id
                  RETURNING s.user_id
                ),
                usersBroadcastAll as (
                  Select gm.user_id,
                         gm.chat_groups_id
                    from chat_groups_members gm
                    join group_info gi
                      on gi.chat_groups_id=gm.chat_groups_id
                   where gm.user_id!=$3::numeric
                     and gm.chat_groups_id=$1::numeric
                     and (gi.chat_groups_type=1 or gm.status in (1,6))
                     AND EXISTS (SELECT 1 FROM del_msgs)
                ),
                usersBroadcast as (
                  ${getSqlUserBroadcast('usersBroadcastAll')}
                )
                Select jsonb_build_object(
                         'ok', true,
                         'ids', Coalesce((Select jsonb_agg(d.id Order By d.id) From del_msgs d),'[]'::jsonb),
                         'groupType', (Select chat_groups_type From group_info),
                         'groupName', (Select chat_groups_name From group_info),
                         'users', Coalesce((Select jsonb_agg(ub) From usersBroadcast ub),'[]'::jsonb),
                         'unread', Coalesce((Select jsonb_object_agg(t.user_id,t.cnt)
                                               From (Select user_id,
                                                            count(*) cnt
                                                       From del_cms
                                                      Group By user_id) t),'{}'::jsonb)
                       ) as val`
        };
        const resDB=await query.find0(context);
        if (resDB.length>0) {
          result=resDB[0].val;
        }
      }
    } catch (err) {
      console.log('err chat.delMsgs',err);
    }
  }
  return result;
}
