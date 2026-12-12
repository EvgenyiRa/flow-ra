'use strict';
const query = require('../../db_apis/query.js'),
      common = require('../../services/common.js'),
      setMsgTxt = require('./setMsgTxt'),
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
          const sysname=(typeof params.sysname==='string')?params.sysname.trim():'';
          var context = {
            params:[params.usersIds,params.chatGroupsId,sysname],
            sql:`WITH checkAdmin as (
                    /*могут в группы/каналы добавлять админы,
                    или сам себя (в приватную группу/канал - только по секретному sysname),
                    если сам себя в публичный канал, то сразу активен*/
                    Select g.id,
                           case when g.type=3 and g.is_public=true and array_length($1::int[], 1)=1 and ${userObj.id}=ANY($1::int[]) then 1
                                when array_length($1::int[], 1)=1 and ${userObj.id}=ANY($1::int[]) and (g.is_public=true or ($3::text!='' and lower(g.sysname)=lower($3::text))) then 3
                                when ga.id is not null then 2
                                else 0
                           end chat_groups_type,
                           g.name groupName,
                           g.type groupType      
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
                    /*смотрим пользователь из контактов или нет, и настройку для обоих вариантов*/
                    Select Distinct 
                           t.user_id
                      From (Select r.user_id,
                                   Coalesce(sv.val,s.defval) s_val,
                                   gm.chat_groups_id                          
                              From rep_users r
                              Join checkAdmin ca
                                on ca.chat_groups_type!=0
                              join (SELECT s.id, 
                                          (s.valide_val ->> 'def')::int defval
                                      FROM rep_settings s
                                    Where s.sysname='addGroupsChannels'
                                  ) s
                                on true    
                              left join rep_users_settings sv
                                on sv.setting_id=s.id               
                               and sv.user_id=r.user_id
                              left join (select gm0.user_id,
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
                             WHERE r.status=4
                               AND (r.user_id!=${userObj.id} or (array_length($1::int[], 1)=1 and ${userObj.id}=ANY($1::int[])))
                               AND r.user_id = ANY($1::int[])
                               and ub.user_id is null /*не в заблокированных пользователях*/
                               and cb.group_id is null /*не в заблокированных группах*/
                            ) t
                      Where t.s_val=1 or (t.s_val=2 and t.chat_groups_id is not null)
                  ),
                  /*проверяем что кол-во отфильтрованных больше нуля
                  (раньше была идея проверять соответствие кол-ва переданных айди и отфильтрованных, 
                  если не совпадает ничего не делаем, скорей всего косячит пользователь или несоответсвие данных выбранных пользователем
                  и реально которых можно добавить, отдельно это контроллим чтобы забанить если что)*/
                  checkIds as (
                    Select case when (Select count(1) 
                                        From userG
                                      )>0 then 1 
                            else 0 
                           end is_ok  
                  ),
                  insGM as (
                    Insert Into chat_groups_members (user_id, chat_groups_id,insdate,status,creator_id)
                    Select t.user_id,
                           $2,
                           CURRENT_TIMESTAMP,
                           ca.chat_groups_type,
                           ${userObj.id}                          
                      From userG t
                      join checkAdmin ca
                        on true
                      Left join chat_groups_members gm
                        on gm.user_id=t.user_id
                       and gm.chat_groups_id=$2
                      join checkIds c
                        on c.is_ok=1
                     Where gm.user_id is null
                     Returning *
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
                  )
                  Select jsonb_build_object(
                            'groupName',(Select max(ca.groupName) From checkAdmin ca),
                            'groupType',(Select max(ca.groupType) From checkAdmin ca),
                            'user1Id',(Select i.user_id
                                        From insGM i
                                       Where i.status=1
                                     ),/*пользователь, который сам себя добавил в публичный канал может быть только один*/
                            'users2',(Select jsonb_agg(i)
                                        From (${getSqlUserBroadcast(`(
                                                  Select i.user_id,i.chat_groups_id
                                                    From insGM i
                                                  Where i.status=2
                                                )`)}
                                             ) i
                                     ),
                            'user3Id',(Select i.user_id
                                          From insGM i
                                         Where i.status=3
                                       ),/*пользователь, который сам себя добавил в группу или приватный канал может быть только один*/ 
                            'admins3',(Select jsonb_agg(i)
                                         From (${getSqlUserBroadcast(`(
                                                  Select ga.user_id,i.chat_groups_id
                                                    From insGM i
                                                    join chat_groups_admin ga
                                                      on ga.chat_groups_id=i.chat_groups_id
                                                     and ga.status=1
                                                  Where i.status=3
                                                )`)}
                                             ) i
                                      ),
                            'is_ok',(Select c.is_ok user_id From checkIds c)
                         ) val`
          };
          var resDB=(await query.find0(context))[0].val;          
          if (resDB.is_ok!==1) {
            console.log('No valid usersIds for groupMemberAdd',params,userObj);
            result={err:'srv.paramsTransferError'};            
          }
          else {
            result={
              ok:true,
              groupName:resDB.groupName,
              groupType:resDB.groupType
            }
            if (typeof resDB.user1Id==='number') {
              var resSMT=await setMsgTxt(
                {
                  groupId:params.chatGroupsId, 
                  txt:String(userObj.id),
                  edit:0,
                  type:8
                },
                authKey,
                true
              );
              result.user1Msg=resSMT;  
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
                                g.status chat_groups_status,
                                g.creator_id chat_groups_creator_id,
                                false is_chat_groups_admin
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
            if (typeof resDB.user3Id==='number') {
              var resSMT3=await setMsgTxt(
                {
                  groupId:params.chatGroupsId, 
                  txt:String(userObj.id),
                  edit:0,
                  type:12
                },
                authKey,
                true
              );
              result.user3Msg=resSMT3;
              result.admins3=resDB.admins3;  
            }
          }
        }
      } catch (err) {
        if (result?.ok===true) {
          delete result.ok;
        }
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
