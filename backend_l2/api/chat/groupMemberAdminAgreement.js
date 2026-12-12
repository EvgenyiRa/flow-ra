'use strict';
const query = require('../../db_apis/query.js'),
      common = require('../../services/common.js'),
      setMsgTxt = require('./setMsgTxt.js'),
      getSqlUserBroadcast = require('../../forApi/getSqlUserBroadcast.js');

module.exports=async (params,authKey)=> {
    /*console.log('params',params);
    console.log('authKey',authKey);*/
    let result={err:'srv.unexpectedDb'};
    if ((typeof params.chatGroupsId==='number') && (typeof params.msgId==='number') &&
        (typeof params.agree==='number') && ([3,4,5].includes(params.agree)) && (typeof authKey==='string')) {
      try {
        const user=await common.getUserRedis(authKey);
        if (user!==false) {
          const userObj=JSON.parse(user.json);
          var context = {
            params:[params.chatGroupsId,params.agree,params.msgId],
            sql:`WITH msgS AS (
                    /*Ищем сообщение для админов с заявкой*/
                    Select m.id,
                           m.stage,
                           m.txt::integer user_id
                      From chat_msgs m
                      Join chat_groups_admin ga
                        on ga.chat_groups_id=m.chat_groups_id
                       and ga.user_id=${userObj.id}
                       and ga.status=1
                     Where m.id=$3
                       and m.type=12
                       and m.chat_groups_id=$1
                  ),
                  gNew AS (
                    /*Ищем подтверждаемую/отклоняемую связь с группой*/
                    Select Distinct gm.*,g.name group_name,g.type group_type
                      From msgS m
                      Join chat_groups_members gm
                        on gm.user_id=m.user_id
                       and gm.chat_groups_id=$1
                       and gm.status=3
                       and gm.creator_id=m.user_id 
                      Join chat_groups g
                        on g.id=gm.chat_groups_id
                       and g.type in (2,3)
                       and g.status=1
                     where m.stage=1                                                                 
                  ),
                  usrNew as (
                    Select u.user_id id,
                            u2.fio,
                            u2.login, 
                            u2.email, 
                            u2.phone,
                            CASE 
                              WHEN COUNT(p.id) = 0 THEN NULL
                              ELSE json_agg(p.id ORDER BY COALESCE(p.gen,0) DESC, p.id desc)
                            END as photo
                      From gNew u
                      Join rep_users u2
                        On u.user_id=u2.user_id
                       and u2.status=4
                      left join rep_users_photo p 
                        on p.USER_ID=u.user_id
                     GROUP BY u.user_id,
                              u2.fio,
                              u2.login, 
                              u2.email, 
                              u2.phone
                  ),
                  delCGM AS (
                    Delete From chat_groups_members
                     USING gNew as g
                     WHERE chat_groups_members.chat_groups_id = g.chat_groups_id
                       AND $2=4 /*администратор отклонил заявку на вступление в группу*/
                       AND chat_groups_members.user_id=g.user_id
                    Returning chat_groups_members.*  
                  ),
                  updCGM AS (
                    Update chat_groups_members
                       Set status=case when $2=3 then 1 else 8 end
                      From gNew as g
                     WHERE chat_groups_members.chat_groups_id = g.chat_groups_id
                       AND $2 in (3,5) /*администратор одобрил заявку на вступление в группу; администратор отклонил заявку на вступление в группу с блокировкой пользователя*/
                       AND chat_groups_members.user_id=g.user_id
                     Returning chat_groups_members.*  
                  ),
                  logsCGM AS (
                    INSERT INTO chat_logs(user_id, action, params_new, params_old, insdate, tab_name, auth_id)                            
                    SELECT Distinct 
                           ${userObj.id},
                            'del',
                            null::jsonb,                             
                            to_jsonb(g),
                            CURRENT_TIMESTAMP,
                            'chat_groups_members',
                            ${userObj.authId}
                      FROM delCGM g
                    Union all
                    SELECT Distinct 
                           ${userObj.id},
                            'upd',
                            to_jsonb(u),                             
                            to_jsonb(g),
                            CURRENT_TIMESTAMP,
                            'chat_groups_members',
                            ${userObj.authId}
                      FROM gNew g
                      Join updCGM u
                        on u.chat_groups_id=g.chat_groups_id
                       and u.user_id=g.user_id 
                  ),
                  updMsg as (
                    Update chat_msgs
                       Set stage=$2
                      From msgS as m
                     WHERE chat_msgs.id = m.id  
                       and chat_msgs.stage=1
                    Returning chat_msgs.*
                  )
                  Select jsonb_build_object(
                            'user',(Select jsonb_agg(i)
                                        From (${getSqlUserBroadcast(`(
                                          Select m.user_id,$1 chat_groups_id 
                                            From msgS m
                                           Where m.stage=1)`)}
                                        ) i
                                      ),
                            'agree',(Select Coalesce(u.stage,m.stage) /*передаем текущее реальное состоянеe*/ 
                                       From msgS m
                                       Left join updMsg u
                                         on u.id=m.id
                                     ),
                            'admins',(Select jsonb_agg(i)
                                        From (${getSqlUserBroadcast(`(
                                          Select ga.user_id,ga.chat_groups_id
                                            From gNew i
                                            join chat_groups_admin ga
                                              on ga.chat_groups_id=i.chat_groups_id
                                             and ga.status=1 
                                             and ga.user_id<>${userObj.id})`)}
                                             ) i
                                      ),
                            'groupInfo',(Select jsonb_build_object(
                                                  'name', g.group_name,
                                                  'type', g.group_type
                                                )
                                           From gNew g
                                          Limit 1 
                                        ),
                            'usrNew',(Select to_jsonb(u)
                                        From usrNew u
                                       Limit 1 
                                     )
                         ) val`
          };
          var resDB=await query.find0(context);
          if ((resDB.length>0) && (typeof resDB[0].val?.agree==='number')) {            
            result={
              ok:true,
              agree:resDB[0].val.agree,              
            };
            if (typeof resDB[0].val?.groupInfo?.type==='number') {
              //если не повторный ошибочный ответ
              result.admins=resDB[0].val.admins,
              result.user=resDB[0].val.user,
              result.groupInfo=resDB[0].val.groupInfo;
              //если админ принял, то надо создать сообщение с инфой о новом члене
              if ((params.agree===3) && (resDB[0].val.usrNew?.id>0)) {
                result.usrNew=resDB[0].val.usrNew;
                var resSMT=await setMsgTxt(
                  {
                    groupId:params.chatGroupsId, 
                    txt:String(result.usrNew.id),
                    edit:0,
                    type:8
                  },
                  authKey,
                  true
                )
                result.msgGM=resSMT;
              }
            }  
            return result;             
          }
          else {                        
            return {err:'srv.msgToUpdateNotFound'};
          }  
        }
      } catch (err) {
        console.log(err);
      }
    }
    return result;
}
