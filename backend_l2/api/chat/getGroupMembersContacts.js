'use strict';
const query = require('../../db_apis/query.js'),
      common = require('../../services/common.js');

module.exports=async (groupId,authKey)=> {
    /*console.log('params',params);
    console.log('authKey',authKey);*/
    var result={};
    if ((typeof groupId==='number') && (typeof authKey==='string')) {
      try {
        const user=await common.getUserRedis(authKey);
        if (typeof user!=='boolean') {
          const userObj=JSON.parse(user.json);
          /*1 - пользователь подтвердил согласие на вступление
          2 - ожидает подтверждения согласия пользователя, когда приглашает админ
          3 - ожидает подтверждения админа, когда пользователь добавляет сам себя*/
          const context = {
            params:[groupId],
            sql:`SELECT DISTINCT
                        R.USER_ID id,                        
                        case when Coalesce(gm2.status,0)=1 then 5
                             when Coalesce(gm2.status,0)=2 then 6
                             when Coalesce(gm2.status,0)=3 then 7 
                             when not (Coalesce(sv.val,s.defval) in (1,2)) then 2
                             when ub.creator_id is not null then 3
                             when cb.creator_id is not null then 4
                             else 1
                         end type_add                        
                   FROM REP_USERS R
                   join chat_groups_members gm
                     on gm.user_id=r.user_id
                   join chat_groups_admin ga
                     on ga.chat_groups_id=$1
                    and ga.user_id=${userObj.id}/*проверка принадлежности к админам текущего пользователя, только админы могут приглашать стать админом*/
                    and ga.status=1  
                   join (select distinct g.id,
                                g.insdate,
                                g.status,
                                g.creator_id 
                            from chat_groups g
                            join chat_groups_members gm
                              on g.id=gm.chat_groups_id
                            and gm.user_id=${userObj.id}
                          where g.type=1 /*два пользователя*/ 
                            and g.status=1
                          ) g
                     on g.id=gm.chat_groups_id
                   join (SELECT s.id, 
                                (s.valide_val ->> 'def')::int defval
                           FROM rep_settings s
                          Where s.sysname='addGroupsChannels'
                        ) s
                     on true
                   left join rep_users_settings sv
                     on sv.setting_id=s.id               
                    and sv.user_id=r.user_id
                   left join chat_users_block ub
                     on ub.creator_id=r.user_id
                    and ub.user_id=${userObj.id}
                   left join chat_groups_block cb
                     on cb.creator_id=r.user_id
                    and cb.group_id=$1
                   left join chat_groups_members gm2
                     on gm2.user_id=r.user_id
                    and gm2.chat_groups_id=$1                            
                  WHERE r.status=4
                    AND r.user_id!=${userObj.id}`    
          };
          //console.log('context.SQL',context.sql);
          //common.setParamsForSQL(params,context);
          var resultDB = await query.find0(context);
          for (const el of resultDB) {
            result[el.id]=el.type_add; 
          }          
        }
      } catch (err) {
        console.log('err chat.getContacts',err);
      }
    }
    return result;
}
