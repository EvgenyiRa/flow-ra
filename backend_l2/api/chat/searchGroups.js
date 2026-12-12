'use strict';
const query = require('../../db_apis/query.js'),
      common = require('../../services/common.js'),
      redis = require('../../services/redis.js'),
      workParams = require('../../forApi/workParams.js');

module.exports=async (groupSysname,groupName,groupsExist,groupType,authKey)=> {
    /*console.log('params',params);
    console.log('authKey',authKey);*/
    let result=[];
    groupSysname=groupSysname?.toLowerCase().trim() || '';
    groupName=groupName?.toLowerCase().trim() || '';
    if (((groupSysname?.length>0) || (groupName?.length>0)) && (Array.isArray(groupsExist))
        && ([2,3].includes(groupType)) && (typeof authKey==='string')) {
      try {
        const user=await common.getUserRedis(authKey);
        if (typeof user!=='boolean') {
          //анализ частоты запросов
          const userObj=JSON.parse(user.json);
          var keyR='searchContacts'+userObj.id;
          if (await redis.client.exists(keyR)) {
            return {err:'srv.searchGroupsRate'};
          }
          else {
            var blockPr=await redis.client.sendCommand(['SET', keyR, 'v', 'NX','EX', '3']);
            if (blockPr==='OK') {
              var validParamsKeys=['groupSysname','groupName'];
              //символы части названия - по языку интерфейса (forApi/langRules.js)
              var validParams=workParams.getParamsCheck(validParamsKeys,userObj.lang);
              delete validParams.groupSysname.valueMissing;
              delete validParams.groupName.valueMissing;
              var resCheckParams=workParams.check({groupSysname,groupName},validParams);
              if (!resCheckParams.prOk) {
                //console.log(resCheckParams);                
                return [];
              }
              const escLike=(s)=>s.replace(/[\\%_]/g,'\\$&');
              const paramsDb=[
                groupSysname,
                escLike(groupName), 
                groupsExist,
                groupType
              ];
              const context = {            
                params:paramsDb,
                sql:`with chat_groups_s as (
                        /*уже добавленные группы*/
                        Select gm.chat_groups_id,
                               g.type,
                               g.status,
                               gm.status member_status
                          From chat_groups_members gm
                          Join chat_groups g
                            on g.id=gm.chat_groups_id
                           and g.type=$4
                         where gm.user_id=${userObj.id}
                           and (gm.status is null or gm.status!=4)
                     )
                     Select t.*,
                          CASE 
                            WHEN COUNT(p.id) = 0 THEN NULL
                            ELSE json_agg(p.id ORDER BY COALESCE(p.gen,0) DESC, p.id desc)
                          END as photo
                     From (     
                      SELECT DISTINCT
                              g.id id,
                              g.name fio,
                              g.sysname login, 
                              null email,/*используем для передачи id пользователя пригласившего в группу*/ 
                              case when g.is_public=true then '1' else '0' end phone,
                              g.id chat_groups_id,
                              g.insdate group_insdate,
                              g.type chat_groups_type,
                              gs.member_status chat_groups_status,
                              g.creator_id chat_groups_creator_id,
                              false is_chat_groups_admin,
                              gs.status exists_status
                        FROM chat_groups g
                        left join chat_groups_s gs
                          on gs.chat_groups_id=g.id 
                       WHERE g.type=$4 
                         and g.status=1
                         and (g.is_public=true or ($1!='' and $2=''))
                         and (not g.id=ANY($3::int[])) /*исключаем уже добавленные*/
                         and ${((groupSysname.length>0) && (groupName?.length>0))?
                         `(lower(g.sysname)=$1 or lower(g.name) like $2 escape '\\')`
                         :(groupSysname.length>0)?'lower(g.sysname)=$1'
                         :`lower(g.name) like $2 escape '\\'`} 
                    ) t
                   left join chat_groups_photo p 
                     on p.chat_groups_id=t.id
                    and (t.phone='1' or t.chat_groups_status in (1,6) or p.id=(
                      select id from chat_groups_photo where chat_groups_id=t.id
                       order by coalesce(gen,0) desc,id desc limit 1))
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
                            t.is_chat_groups_admin,
                            t.exists_status
                  Order by t.fio`    
              };
              //console.log('context.SQL',context.sql);
              //common.setParamsForSQL(params,context);
              const resultDB = await query.find0(context);
              for (const el of resultDB) {
                if (el.exists_status===null) {
                  if (el.phone==='0') {
                    await redis.client.set(`photoGrpAccess_${userObj.id}_${el.id}`,'1',{EX:600});
                  }
                  result.push(el);  
                }
                else {
                  const err=(el.chat_groups_status===2)?'srv.alreadyRequested'
                        :((el.chat_groups_status===3)?'srv.requestPendingAdmin'
                        :'srv.alreadyAdded');
                  return {err};
                }  
              }         
            }
            else {
              return {err:'srv.searchQueryFailed'};  
            }
          }                                
        }
      } catch (err) {
        console.log(err);
      }
    }
    return result;
}
