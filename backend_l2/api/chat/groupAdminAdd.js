'use strict';
const query = require('../../db_apis/query.js'),
      common = require('../../services/common.js'),
      getSqlUserBroadcast = require('../../forApi/getSqlUserBroadcast.js');

module.exports=async (params,authKey)=> {
    /*console.log('params',params);
    console.log('authKey',authKey);*/
    var result={err:'srv.unexpectedDb'};
    if ((Array.isArray(params.usersIds)) && (params.usersIds.length>0)  
        && (params.usersIds.filter(el=>(typeof el==='number')).length>0)
        && (typeof params.chatGroupsId==='number') && (typeof authKey==='string')) {
      try {
        const user=await common.getUserRedis(authKey);
        if (typeof user!=='boolean') {
          const userObj=JSON.parse(user.json);
          var context = {
            params:[params.usersIds,params.chatGroupsId],
            sql:`WITH checkAdmin as (
                    /*могут админом сделать только админы*/
                    Select g.id,
                           case when ga.id is not null then 2
                                else 0
                           end chat_groups_type      
                      From chat_groups g                                              
                      Left join chat_groups_admin ga
                        on ga.chat_groups_id=g.id
                       and ga.user_id=${userObj.id}
                       and ga.status=1
                     WHERE g.id=$2
                       and g.type in (2,3) /*2 - группа, 3 - канал*/ 
                       and g.status=1
                  ),
                  userG AS (
                    Select Distinct r.user_id                         
                      From rep_users r
                      Join checkAdmin ca
                        on ca.chat_groups_type=2                              
                      join (select gm0.user_id,/*смотрим пользователь из контактов или нет*/                    
                                   gm0.chat_groups_id 
                              from chat_groups_members gm0
                              join chat_groups g
                                on g.type=1 /*два пользователя*/ 
                               and g.status=1
                               and gm0.chat_groups_id=g.id
                              join chat_groups_members gm
                                on g.id=gm.chat_groups_id
                               and gm.user_id=${userObj.id}
                             where gm0.user_id = ANY($1::int[])
                           ) gm
                        on gm.user_id=r.user_id
                      left join chat_users_block ub
                        on ub.creator_id=r.user_id
                       and ub.user_id=${userObj.id}
                      left join chat_groups_block cb
                        on cb.creator_id=r.user_id
                       and cb.group_id=$2
                      left join chat_groups_admin ga2
                        on ga2.chat_groups_id=$2 and ga2.user_id=r.user_id                               
                      WHERE r.status=4
                        AND r.user_id!=${userObj.id}
                        AND ga2.id is null /*смотрим что уже не добавили в админы*/
                        AND r.user_id = ANY($1::int[])
                        and ub.user_id is null /*не в заблокированных пользователях*/
                        and cb.group_id is null /*не в заблокированных группах*/
                  ),
                  /*проверяем что кол-во отфильтрованных большк нуля*/
                  checkIds as (
                    Select case when (Select count(1) 
                                        From userG
                                     )>0 then 1 
                            else 0 
                           end is_ok  
                  ),
                  insGA as (
                    Insert Into chat_groups_admin (user_id, chat_groups_id,insdate,status,creator_id)
                    Select t.user_id,
                           $2,
                           CURRENT_TIMESTAMP,
                           ca.chat_groups_type,
                           ${userObj.id}                          
                      From userG t
                      join checkAdmin ca
                        on ca.chat_groups_type=2                      
                      join checkIds c
                        on c.is_ok=1
                     Returning *
                  ),
                  insGAL as (
                    INSERT INTO chat_logs(user_id, action, params_new, params_old, insdate, tab_name, auth_id)                            
                    SELECT ${userObj.id},
                            'add',
                            to_jsonb(insGA),
                            null::jsonb,                                                                            
                            CURRENT_TIMESTAMP,
                            'chat_groups_admin',
                            ${userObj.authId}
                      From insGA
                  ),
                  insGM as (
                    /*добавляем еще в члены группы если не добавлен*/
                    Insert Into chat_groups_members (user_id, chat_groups_id,insdate,status,creator_id)
                    Select t.user_id,
                           $2,
                           CURRENT_TIMESTAMP,
                           5,
                           ${userObj.id}                          
                      From userG t
                      join checkAdmin ca
                        on ca.chat_groups_type=2
                      Left join chat_groups_members gm
                        on gm.user_id=t.user_id
                       and gm.chat_groups_id=$2
                      join checkIds c
                        on c.is_ok=1
                     Where gm.user_id is null
                     Returning *
                  ),
                  selGM as (
                    /*Получаем пользователей, которые уже состоят в группе, чтобы 
                    обновить их состояние для дальнейших действий (правильной обработки ответа пользователей)*/
                    Select gmu.*
                      From chat_groups_members gmu
                      Join userG t
                        on gmu.user_id=t.user_id
                      join checkAdmin ca
                        on ca.chat_groups_type=2                  
                      join checkIds c
                        on c.is_ok=1
                     Where gmu.chat_groups_id=$2   
                  ),
                  updGM as (
                    /*обновляем состояние для дальнейших действий (правильной обработки ответа пользователя)*/
                    Update chat_groups_members gmu
                       Set Status=6
                      From selGM s
                     Where gmu.user_id=s.user_id
                       and gmu.chat_groups_id=s.chat_groups_id
                     Returning gmu.*
                  ),
                  insGML as (
                    INSERT INTO chat_logs(user_id, action, params_new, params_old, insdate, tab_name, auth_id)                            
                    SELECT ${userObj.id},
                            'add',
                            to_jsonb(insGM),
                            null::jsonb,                                                                            
                            CURRENT_TIMESTAMP,
                            'chat_groups_members',
                            ${userObj.authId}
                      From insGM
                     Union all
                    SELECT ${userObj.id},
                            'upd',
                            to_jsonb(n),
                            to_jsonb(o),                                                                            
                            CURRENT_TIMESTAMP,
                            'chat_groups_members',
                            ${userObj.authId}
                      From updGM n
                      Join selGM o
                        on o.user_id=n.user_id
                       and o.chat_groups_id=n.chat_groups_id   
                  )
                  Select jsonb_build_object(
                            'users2',(Select jsonb_agg(i)
                                        From (${getSqlUserBroadcast(`(
                                                  Select i.user_id,i.chat_groups_id
                                                    From insGA i
                                                   Where i.status=2
                                                )`)}
                                              ) i
                                      ),
                            'is_ok',(Select c.is_ok From checkIds c)
                         ) val`
          };
          var resDB=(await query.find0(context))[0].val;          
          if (resDB.is_ok!==1) {
            console.log('No valid usersIds for groupAdminAdd',params,userObj);
            result={err:'srv.paramsTransferError'};            
          }
          else {
            result={
              ok:true
            }            
            if ((Array.isArray(resDB.users2)) && (resDB.users2.length>0)) {              
              //инфа о группе для вывода модального окна с предложением вступить в группу
              var groupDB=(await query.find0({
                params:[params.chatGroupsId],
                sql:`Select t.*,
                            CASE 
                              WHEN COUNT(p.id) = 0 THEN NULL
                              ELSE json_agg(p.id ORDER BY COALESCE(p.gen,0) DESC, p.id desc)
                            END as photo
                      From (     
                        SELECT DISTINCT
                                g.id id,
                                g.name fio,
                                g.sysname login, 
                                null email, 
                                null phone,
                                g.id chat_groups_id,
                                g.insdate group_insdate,
                                g.type chat_groups_type,
                                5 chat_groups_status,
                                g.creator_id chat_groups_creator_id,
                                true is_chat_groups_admin
                          FROM chat_groups g
                          join chat_groups_members gm
                            on g.id=gm.chat_groups_id
                          and gm.user_id=${userObj.id}
                          and gm.status=1                        
                        WHERE g.type in (2,3) /*2 - группа, 3 - канал*/ 
                          and g.status=1
                          and g.id=$1
                      ) t
                    left join chat_groups_photo p 
                      on p.chat_groups_id=t.id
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
                              t.is_chat_groups_admin`
              })).pop();
              if (typeof groupDB?.chat_groups_id==='number') {  
                result.users2=resDB.users2;
                result.group=groupDB;
              }
            }
          }
        }
      } catch (err) {
        console.log(err);
      }
    }
    else {
      result={
        err:'srv.paramsTransferError'
      }
    }
    return result;
}
