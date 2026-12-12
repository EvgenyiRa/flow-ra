'use strict';
const query = require('../../db_apis/query.js'),
      common = require('../../services/common.js'),
      redis = require('../../services/redis.js'),
      workParams = require('../../forApi/workParams.js'),
      {getLangRules} = require('../../forApi/langRules.js');

module.exports=async (groupId,login,fio,email,usersExist,authKey)=> {
    /*console.log('params',params);
    console.log('authKey',authKey);*/
    let result=[];
    if ((typeof groupId==='number') && ((login?.length>0) || (fio?.length>0) || (email?.length>0)) && (Array.isArray(usersExist)) && (typeof authKey==='string')) {
      try {        
        const user=await common.getUserRedis(authKey);
        if (user!==false) {
          //анализ частоты запросов
          const userObj=JSON.parse(user.json);
          var keyR='searchContacts'+userObj.id;
          if (await redis.client.exists(keyR)) {
            return {err:'srv.searchContactsRate'};
          }
          else {
            var blockPr=await redis.client.sendCommand(['SET', keyR, 'v', 'NX','EX', '3']);
            if (blockPr==='OK') {
              var validParamsKeys=['login','fio','email'];
              //символы части ФИО - по языку интерфейса (forApi/langRules.js fioSearch)
              var validParams=workParams.getParamsCheck(validParamsKeys,userObj.lang);
              validParams.fio.patternMismatch=getLangRules(userObj.lang).fioSearch.pattern;
              delete validParams.login.valueMissing;
              delete validParams.fio.valueMissing;
              delete validParams.email.valueMissing;
              var resCheckParams=workParams.check({login,fio,email},validParams);
              if (!resCheckParams.prOk) {
                //console.log(resCheckParams);                
                return [];
              }
              const escLike=(s)=>s.replace(/[\\%_]/g,'\\$&');
              usersExist=[...usersExist,userObj.id];
              const context = {            
                params:[
                  login?.toLowerCase().trim() || '',
                  escLike(fio?.toLowerCase().trim() || ''),
                  email?.toLowerCase().trim() || '',
                  usersExist,
                  groupId
                ],
                sql:`with settings as (
                      SELECT s.id, 
                             (s.valide_val ->> 'def')::int defval
                        FROM rep_settings s
                       Where s.sysname='addGroupsChannels'
                     ),
                     check_admin as (
                      SELECT g.id
                        FROM chat_groups g
                        JOIN chat_groups_admin ga
                          on ga.chat_groups_id=g.id
                         and ga.user_id=${userObj.id}
                         and ga.status=1
                       WHERE g.id=$5
                         and g.type in (2,3)
                         and g.status=1
                     ),
                     chat_groups_s as (
                        /*контакты пользователя*/
                        Select gm2.user_id 
                          From chat_groups_members gm
                          Join chat_groups g
                            on g.id=gm.chat_groups_id
                           and g.type=1
                           and g.status=1
                          Join chat_groups_members gm2
                            on gm2.chat_groups_id=g.id 
                         Where gm.user_id=${userObj.id} 
                     ),
                     chat_groups_e as (
                        /*уже добавленные участники группы/канала*/
                        Select gm.user_id,
                               gm.status 
                          From chat_groups_members gm
                          Join check_admin ca
                            on ca.id=gm.chat_groups_id
                         Where gm.status is null or gm.status!=4
                     )
                      SELECT R.USER_ID id,
                            R.FIO fio,
                            r.login, 
                            r.email,
                            (ge.user_id is null) is_new,
                            ge.status chat_groups_status,
                            CASE 
                              WHEN COUNT(p.id) = 0 THEN NULL
                              ELSE json_agg(p.id ORDER BY COALESCE(p.gen,0) DESC, p.id desc)
                            END as photo
                        FROM REP_USERS R
                        join check_admin ca
                          on true
                        Left join chat_groups_s gu
                          on gu.user_id=r.user_id
                        Left join chat_groups_e ge
                          on ge.user_id=r.user_id  
                        join settings s
                          on true
                        left join rep_users_settings sv
                          on sv.setting_id=s.id               
                         and sv.user_id=r.user_id
                        left join rep_users_photo p 
                          on p.USER_ID=r.user_id
                         and COALESCE(p.gen,0)=1
                        left join chat_users_block ub
                          on ub.creator_id=r.user_id
                         and ub.user_id=${userObj.id}
                        left join chat_groups_block cb
                          on cb.creator_id=r.user_id
                         and cb.group_id=$5  
                       Where r.status=4
                         and gu.user_id is null /*не в контактах, добавление таких на другой вкладке*/
                         and ub.user_id is null /*не в заблокированных пользователях*/
                         and cb.group_id is null /*не в заблокированных группах*/
                         and (not r.user_id=ANY($4::int[])) /*исключаем уже добавленные*/
                         and (($1!='' and LOWER(r.login)=$1) or ($2!='' and LOWER(r.fio) LIKE $2 ESCAPE '\\') or ($3!='' and LOWER(r.email)=$3))
                         and (Coalesce(sv.val,s.defval)=1)
                        group by  R.USER_ID,
                                  R.FIO,
                                  r.login, 
                                  r.email,
                                  (ge.user_id is null),
                                  ge.status         
                        Order by r.login`    
              };
              //console.log('context.SQL',context.sql);
              //common.setParamsForSQL(params,context);
              result = await query.find0(context);         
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
