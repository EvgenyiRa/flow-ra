'use strict';
const query = require('../../db_apis/query.js'),
      common = require('../../services/common.js'),
      getSqlUserBroadcast = require('../../forApi/getSqlUserBroadcast.js'),
      checkMsgIds = require('../../forApi/checkMsgIds.js');

//пересылка (переотправка) сообщений в тот же чат одним запросом (l1 chatForwardMsgs; Chat.jsx - "Переслать").
//Копии берутся из БД, не от клиента: у видео/аудио/файлов копируется ключ файла (файл в папке этого же чата),
//поэтому пересылаются и медиа. Писать - как в chat.setMsgTxt: личный чат, подтверждённый участник группы, админ канала.
//params: {groupId, msgIds:[...] (не больше checkMsgIds.maxMsgIds), txt - необязательный комментарий (до 4000 символов),
//вставляется первым}. Ничего не переслано (сообщения удалены/чужого чата) - комментарий тоже не сохраняется.
//Результат: {ok, msgs:[{id,txt,type,parentId,parentType,parentStage,parentAutorId,parentFio}] по порядку (комментарий -
//parentId null; txt видео/аудио - пустой, как в chat.getMsgs), groupType, groupName, users - получатели рассылки}.
//Только для l1 (browserDeniedMethods): в результате ключи сокетов и подписки других пользователей
module.exports=async (params,authKey,...others)=> {
  let result={};
  const msgIds=checkMsgIds(params?.msgIds);
  let txt=null;
  if ((typeof params?.txt==='string') && (params.txt.trim().length>0)) {
    txt=params.txt;
  }
  if ((typeof params==='object') && (params!==null) && (Number.isSafeInteger(params.groupId)) && (params.groupId>0)
      && (msgIds!==false) && (typeof authKey==='string') && (others.length===0)
      && ((params.txt===undefined) || (params.txt===null) || ((typeof params.txt==='string') && (params.txt.length<=4000)))
     )
  {
    try {
      const user=await common.getUserRedis(authKey);
      if (user!==false) {
        const userObj=JSON.parse(user.json);
        const context = {
          params:[params.groupId,msgIds,userObj.id,txt],
          sql:`WITH group_info as (
                  Select g.id chat_groups_id,
                         g.type chat_groups_type,
                         g.name chat_groups_name
                    from chat_groups_members gm
                    join chat_groups g
                      on g.id=gm.chat_groups_id
                     and g.status=1/*только в активные группы можно слать сообщения*/
                    left join chat_groups_admin ga
                      on ga.chat_groups_id=g.id
                     and ga.user_id=$3::numeric
                     and ga.status=1
                   where gm.user_id=$3::numeric
                     and gm.chat_groups_id=$1::numeric
                     and (g.type=1 or (gm.status in (1,6) and g.type=2) or (g.type=3 and ga.id is not null))/*в каналы - только админы*/
                ),
                /*пересылаемые: только из этого же чата, не удалённые и не системные*/
                src as (
                  Select m.id,
                         m.txt,
                         m.type,
                         m.stage,
                         m.autor_id,
                         r.fio
                    from chat_msgs m
                    join group_info gi
                      on gi.chat_groups_id=m.chat_groups_id
                    left join rep_users r
                      on r.user_id=m.autor_id
                   where m.id=ANY($2::numeric[])
                     and m.stage=1
                     and m.type in (1,2,3,4,6,7)
                ),
                /*одна вставка: комментарий, затем копии по порядку сообщений в чате (id выдаются в этом порядке)*/
                ins_msg as (
                  INSERT INTO chat_msgs(chat_groups_id, autor_id, insdate, txt, stage, type, parent_id, parent_type)
                  Select gi.chat_groups_id,
                         $3::numeric,
                         CURRENT_TIMESTAMP,
                         x.txt,
                         1,
                         x.type,
                         x.parent_id,
                         x.parent_type
                    from group_info gi
                   cross join (
                           Select 0 ord,
                                  0::numeric src_id,
                                  $4::varchar txt,
                                  1::numeric type,
                                  null::numeric parent_id,
                                  null::numeric parent_type
                            Where $4::varchar is not null
                           union all
                           Select 1,
                                  s.id,
                                  s.txt,
                                  s.type,
                                  s.id,
                                  2
                             from src s
                         ) x
                   where EXISTS (SELECT 1 FROM src)
                   Order By x.ord,
                            x.src_id
                  RETURNING id,txt,type,parent_id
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
                     AND EXISTS (SELECT 1 FROM ins_msg)
                ),
                ins_states AS (
                  INSERT INTO chat_msgs_state (msg_id, user_id, state)
                  SELECT i.id, u.user_id, 1
                    FROM ins_msg i
                   CROSS JOIN usersBroadcastAll u
                  ON CONFLICT ON CONSTRAINT chat_msgs_state_pkey
                  DO UPDATE SET
                      state=1
                ),
                usersBroadcast as (
                  ${getSqlUserBroadcast('usersBroadcastAll')}
                )
                Select jsonb_build_object(
                         'ok', true,
                         'msgs', Coalesce((Select jsonb_agg(jsonb_build_object(
                                                     'id', i.id,
                                                     /*у видео/аудио txt - ключ файла: клиенту не нужен (файл - по id сообщения)*/
                                                     'txt', case when i.type in (1,4,6,7) then i.txt else '' end,
                                                     'type', i.type,
                                                     'parentId', i.parent_id,
                                                     'parentType', s.type,
                                                     'parentStage', s.stage,
                                                     'parentAutorId', s.autor_id,
                                                     'parentFio', s.fio
                                                   ) Order By i.id)
                                             From ins_msg i
                                             left join src s
                                               on s.id=i.parent_id),'[]'::jsonb),
                         'groupType', (Select chat_groups_type From group_info),
                         'groupName', (Select chat_groups_name From group_info),
                         'users', Coalesce((Select jsonb_agg(ub) From usersBroadcast ub),'[]'::jsonb)
                       ) as val`
        };
        const resDB=await query.find0(context);
        if (resDB.length>0) {
          result=resDB[0].val;
        }
      }
    } catch (err) {
      console.log('err chat.forwardMsgs',err);
    }
  }
  return result;
}
