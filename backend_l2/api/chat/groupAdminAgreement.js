'use strict';
const query = require('../../db_apis/query.js'),
      common = require('../../services/common.js'),
      setMsgTxt = require('./setMsgTxt.js');

module.exports=async (params,authKey)=> {
    /*console.log('params',params);
    console.log('authKey',authKey);*/
    var result={err:'srv.unexpectedDb'};
    if ((typeof params.chatGroupsId==='number') &&
        (typeof params.agree==='number') && ([1,2,3,4,5].includes(params.agree)) && (typeof authKey==='string')) {
      try {
        const user=await common.getUserRedis(authKey);
        if (typeof user!=='boolean') {
          const userObj=JSON.parse(user.json);
          var context = {
            params:[params.chatGroupsId,params.agree],
            sql:`WITH groupInfo as (
                    /*находим группу, доп.инфа о ней нужна для формирования красивого пуш-уведомления*/
                    Select g.*
                      From chat_groups g                                             
                     where g.id=$1
                       and g.type in (2,3)
                       and g.status=1
                  ),
                  gNew AS (
                    /*Ищем подтверждаемое/отклоняемое приглашение стать админом*/
                    Select Distinct gm.*
                      From chat_groups_admin gm
                      Join groupInfo g
                        on g.id=gm.chat_groups_id                                            
                     where gm.user_id=${userObj.id}
                       and gm.chat_groups_id=$1
                       and gm.status=2                    
                  ),
                  delCGA AS (
                    Delete From chat_groups_admin
                     USING gNew as g
                     WHERE chat_groups_admin.chat_groups_id = g.chat_groups_id
                       AND ($2::int in (2,3,4,5))
                       AND chat_groups_admin.user_id=${userObj.id}
                  ),
                  logsCGA AS (
                    INSERT INTO chat_logs(user_id, action, params_new, params_old, insdate, tab_name, auth_id)                            
                    SELECT Distinct 
                           ${userObj.id},
                            'del',
                            null::jsonb,                             
                            to_jsonb(g),
                            CURRENT_TIMESTAMP,
                            'chat_groups_admin',
                            ${userObj.authId}
                      FROM gNew g
                     Where ($2::int in (2,3,4,5))
                  ),
                  updA as (
                    Update chat_groups_admin
                       Set status=1
                      FROM gNew AS g
                     WHERE chat_groups_admin.chat_groups_id = g.chat_groups_id
                       AND $2::int=1
                       AND chat_groups_admin.user_id=${userObj.id}
                    Returning chat_groups_admin.*                           
                  ),
                  logsCGA2 AS (
                    INSERT INTO chat_logs(user_id, action, params_new, params_old, insdate, tab_name, auth_id)                            
                    SELECT Distinct 
                            ${userObj.id},
                            'upd',
                            to_jsonb(g),                            
                            to_jsonb(u),                             
                            CURRENT_TIMESTAMP,
                            'chat_groups_admin',
                            ${userObj.authId}
                      FROM gNew g
                      Join updA u on true
                      Where $2::int=1
                  ),
                  gNewGM AS (
                    /*Ищем подтверждаемую/отклоняемую связь с группой*/
                    Select gm.*
                      From gNew ga
                      Join chat_groups_members gm
                        on gm.user_id=ga.user_id
                       And gm.chat_groups_id=ga.chat_groups_id
                       And gm.status in (5,6) 
                  ),
                  delCGM AS (
                    Delete From chat_groups_members
                     USING gNewGM as g
                     WHERE chat_groups_members.chat_groups_id = g.chat_groups_id
                       AND ($2::int in (2,3,4,5))
                       AND chat_groups_members.user_id=${userObj.id}
                       AND g.status=5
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
                      FROM gNewGM g
                     Where ($2::int in (2,3,4,5))
                       and g.status=5
                  ),
                  updM as (
                    Update chat_groups_members
                       Set status=1
                      FROM gNewGM AS g
                     WHERE chat_groups_members.chat_groups_id = g.chat_groups_id
                       AND ($2::int=1 OR g.status=6)
                       AND chat_groups_members.user_id=${userObj.id}
                    Returning chat_groups_members.*                           
                  ),
                  logsCGM2 AS (
                    INSERT INTO chat_logs(user_id, action, params_new, params_old, insdate, tab_name, auth_id)                            
                    SELECT Distinct 
                            ${userObj.id},
                            'upd',
                            to_jsonb(g),                            
                            to_jsonb(u),                             
                            CURRENT_TIMESTAMP,
                            'chat_groups_members',
                            ${userObj.authId}
                      FROM gNewGM g
                      Join updM u on true
                      Where $2::int=1 OR g.status=6
                  )
                  Select ga.*,
                         gm.status gm_status,
                         g.type group_type,
                         g.name group_name
                    From gNew ga
                    Join groupInfo g
                      on g.id=ga.chat_groups_id
                    Left join gNewGM gm
                      on gm.user_id=ga.user_id
                     And gm.chat_groups_id=ga.chat_groups_id
                    /*необходимо чтобы убедиться ниже что можем блокировать не просто так ниже*/`
          };
          var resDB=await query.find0(context);
          if (resDB.length>0) {
            /*Добавляем в заблокированные в зависимости от выбранного варианта блокировки*/
            /*<Dropdown.Item eventKey="3" onClick={()=>{setAgrCallback(row.chat_groups_id,3)}}>Пользователя и группу</Dropdown.Item>
            <Dropdown.Item eventKey="4" onClick={()=>{setAgrCallback(row.chat_groups_id,4)}}>Пользователя</Dropdown.Item>
            <Dropdown.Item eventKey="5" onClick={()=>{setAgrCallback(row.chat_groups_id,5)}}>Группу</Dropdown.Item>*/
            if ((params.agree===3) || (params.agree===4)) {
              await query.find0({
                sql:`WITH icub as (
                      INSERT INTO chat_users_block (creator_id, user_id, insdate)
                      VALUES (${userObj.id}, ${resDB[0].creator_id}, CURRENT_TIMESTAMP)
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
            if ((params.agree===3) || (params.agree===5)) {
              await query.find0({
                sql:`WITH icub as (
                      INSERT INTO chat_groups_block (creator_id, group_id, insdate)
                      VALUES (${userObj.id}, ${resDB[0].chat_groups_id}, CURRENT_TIMESTAMP)
                          ON CONFLICT ON CONSTRAINT chat_groups_block_pkey DO NOTHING
                      RETURNING *
                    )
                    INSERT INTO chat_logs(user_id, action, params_new, params_old, insdate, tab_name, auth_id)                            
                    SELECT ${userObj.id},
                            'add',
                            to_jsonb(icub),
                            null::jsonb,                          
                            CURRENT_TIMESTAMP,
                            'chat_groups_block',
                            ${userObj.authId}
                      FROM icub`
              })
            }
            if (params.agree===1) {
              var result={
                ok:true,
                groupInfo:{
                  type:resDB[0].group_type,
                  name:resDB[0].group_name
                }
              };
              //создаем сообщение в группе о добавлении нового админа
              var resSMA=await setMsgTxt(
                {
                  groupId:params.chatGroupsId, 
                  txt:String(userObj.id),
                  edit:0,
                  type:10
                },
                authKey,
                true
              )
              result.msgGA=resSMA;
              if (resDB[0].gm_status===5) {
                //создаем сообщение в группе о добавлении нового пользователя
                var resSMT=await setMsgTxt(
                  {
                    groupId:params.chatGroupsId, 
                    txt:String(userObj.id),
                    edit:0,
                    type:8
                  },
                  authKey,
                  true
                )
                result.msgGM=resSMT;
              }  
              return result;
            }
            else {
              return {ok:true};
            }              
          }
          else {                        
            return {err:'srv.groupLinkNotFound'};
          }  
        }
      } catch (err) {
        console.log(err);
      }
    }
    return result;
}
