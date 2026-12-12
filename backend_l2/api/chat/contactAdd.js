'use strict';
const query = require('../../db_apis/query.js'),
      common = require('../../services/common.js'),
      getSqlUserBroadcast = require('../../forApi/getSqlUserBroadcast.js');

module.exports=async (params,authKey)=> {
    /*console.log('params',params);
    console.log('authKey',authKey);*/
    let result={err:'srv.unexpectedDb'};
    if ((Array.isArray(params?.usersIds)) && (params.usersIds.length>0) && (params.usersIds.length<=100) && (typeof authKey==='string')) {
      try {
        const user=await common.getUserRedis(authKey);
        if (typeof user!=='boolean') {
          const userObj=JSON.parse(user.json);
          var context = {
            params:[params.usersIds],
            sql:`WITH settings as (
                    SELECT s.id, 
                            (s.valide_val ->> 'def')::int defval
                      FROM rep_settings s
                     Where s.sysname='addContantactsUsers'
                  ),
                  userG AS (
                    /*Все контакты пользователя текущего, группы и канналы
                    чтобы проверить пересечение по таким каналам для настройки "Добавление в контакты другими пользователями"
                    со значением "Члены групп в которых состоите"
                    и проверить существование контакта*/
                    Select gm.chat_groups_id,
                           g.type chat_groups_type
                      From chat_groups_members gm
                      Join chat_groups g
                        on g.id=gm.chat_groups_id
                       and ((g.type=1 and g.status in (1,2)) or (g.type in (2,3) and g.status=1 and gm.status in (1,6)))
                     where gm.user_id=${userObj.id}
                  ),
                  contactsExist as (
                    Select distinct gm.user_id
                      From chat_groups_members gm                      
                      join userG ug
                        on ug.chat_groups_id=gm.chat_groups_id
                       and ug.chat_groups_type=1  
                     where gm.user_id=ANY($1::int[])
                  )
                  SELECT (ce.user_id is null) is_new,
                         r.user_id,
                         r.fio,
                         r.login,
                         r.email,
                         r.phone
                    FROM rep_users r
                    join settings s
                      on true
                    left join rep_users_settings sv
                      on sv.setting_id=s.id               
                     and sv.user_id=r.user_id                      
                    Left join contactsExist ce
                      on ce.user_id=r.user_id
                    left join chat_users_block ub
                      on ub.creator_id=r.user_id
                     and ub.user_id=${userObj.id}                                                                                     
                   Where r.user_id=ANY($1::int[])
                     and r.user_id!=${userObj.id}
                     and r.status=4
                     and ub.user_id is null
                     and ((Coalesce(sv.val,s.defval)=1)
                           or ((Coalesce(sv.val,s.defval)=2) 
                               and (exists (Select 1
                                              From chat_groups_members gm                                             
                                              Join userG gm2 
                                                on gm.chat_groups_id = gm2.chat_groups_id
                                               and gm2.chat_groups_type in (2,3)
                                             where gm.user_id=r.user_id
                                               and gm.status in (1,6)                                              
                                           )
                                    )
                              )
                          )
                   Group by ce.user_id,
                            r.user_id,
                            r.fio,
                            r.login,
                            r.email,
                            r.phone`
          };
          var checkExistDB = await query.find0(context);
          for (const item of checkExistDB) {
            if (item.is_new) {               
              const nameNew=(userObj.id>item.user_id)?`${userObj.id}_${item.user_id}`:`${item.user_id}_${userObj.id}`;
              const contextIns={
                sql:`With ins_cg AS (
                          INSERT INTO chat_groups (name, insdate, type, status, creator_id)
                          VALUES ('${nameNew}',CURRENT_TIMESTAMP,1, 2, ${userObj.id})
                          ON CONFLICT (name) DO NOTHING
                          RETURNING *
                      ),
                      logsCG AS (
                        INSERT INTO chat_logs (user_id, action, params_new, params_old, insdate, tab_name, auth_id)                            
                        SELECT ${userObj.id},
                                'add', 
                                to_jsonb(i),
                                null,
                                CURRENT_TIMESTAMP,
                                'chat_groups',
                                ${userObj.authId}
                          FROM ins_cg i
                      ),
                      ins_cgm AS (
                          INSERT INTO chat_groups_members (user_id,chat_groups_id)                          
                          Select ${userObj.id}, 
                                 id 
                            FROM ins_cg
                           Union ALL                          
                          Select ${item.user_id}, 
                                 id 
                            FROM ins_cg  
                      ),
                      logsCGM AS (
                        INSERT INTO chat_logs(user_id, action, params_new, params_old, insdate, tab_name, auth_id)                            
                        SELECT ${userObj.id},
                                'add', 
                                jsonb_build_object(
                                  'chat_groups_id', i.id,
                                  'user_id', ${item.user_id}
                                ),
                                null,
                                CURRENT_TIMESTAMP,
                                'chat_groups_members',
                                ${userObj.authId}
                          FROM ins_cg i       
                      ),
                      userBroadcast as (
                        ${getSqlUserBroadcast(`(
                          Select ${item.user_id} user_id, 
                                 ig.id chat_groups_id
                            FROM ins_cg ig
                        )`)}
                      )  
                      SELECT jsonb_build_object(
                                'chatGroup', (SELECT to_jsonb(ig)
                                                FROM ins_cg ig
                                               ),
                                'broadcast', (SELECT jsonb_agg(to_jsonb(ub))
                                                 FROM userBroadcast ub
                                               )
                              ) val`
              };
              const resIns=await query.find0(contextIns);
              if ((resIns.length>0) && (resIns[0].val.chatGroup!==null)) {
                if (result?.ok!==true) {
                  result.users=[];
                  result.ok=true;
                }
                result.users.push({
                  id:item.user_id,
                  fio:item.fio,
                  login:item.login,
                  email:item.email,
                  phone:item.phone,
                  broadcast:resIns[0].val.broadcast,
                  contact:{
                    chat_groups_id:resIns[0].val.chatGroup.id,
                    chat_groups_type:1,
                    chat_groups_status:2,
                    chat_groups_creator_id:userObj.id,
                    group_insdate:resIns[0].val.chatGroup.insdate
                  }
                }); 
              }
              else {
                result.err='srv.contactsAddFailed';
              }
            }  
            else {
              if (!Array.isArray(result.exists)) {
                result.exists=[];
              }
              result.exists.push({
                id:item.user_id,
                fio:item.fio,
                login:item.login,
                email:item.email
              });
            }  
          }
        }
      } catch (err) {
        console.log(err);
      }
    }
    return result;
}
