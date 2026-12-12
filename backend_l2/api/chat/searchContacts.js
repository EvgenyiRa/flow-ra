'use strict';
const query = require('../../db_apis/query.js'),
      common = require('../../services/common.js'),
      redis = require('../../services/redis.js'),
      workParams = require('../../forApi/workParams.js'),
      {getLangRules} = require('../../forApi/langRules.js');

module.exports=async (login,fio,email,usersExist,authKey)=> {
    /*console.log('params',params);
    console.log('authKey',authKey);*/
    let result=[];
    if (((login?.length>0) || (fio?.length>0) || (email?.length>0)) && (Array.isArray(usersExist)) && (typeof authKey==='string')) {
      try {
        const user=await common.getUserRedis(authKey);
        if (typeof user!=='boolean') {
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
                  usersExist],
                sql:`with settings as (
                      SELECT s.id, 
                             (s.valide_val ->> 'def')::int defval
                        FROM rep_settings s
                       Where s.sysname='addContantactsUsers'
                     ),
                     chat_groups_user as (
                        /*все группы пользователя текущего*/
                        Select gm.chat_groups_id,
                               g.type,
                               g.status
                          From chat_groups_members gm
                          Join chat_groups g
                            on g.id=gm.chat_groups_id
                           and ((g.type=1 and g.status in (1,2)) or (g.type in (2,3) and g.status=1 and gm.status in (1,6)))
                         where gm.user_id=${userObj.id}
                     ),
                     chat_groups_s as (
                        /*уже добавленные контакты*/
                        Select gm.chat_groups_id,
                               gm.user_id,
                               g.status 
                          From chat_groups_members gm
                          Join chat_groups_user g
                            on g.chat_groups_id=gm.chat_groups_id
                           and g.type=1
                           and g.status in (1,2)
                     )
                      SELECT R.USER_ID id,
                            R.FIO fio,
                            r.login, 
                            r.email,
                            (gu.user_id is null) is_new,
                            gu.status chat_groups_status,
                            CASE 
                              WHEN COUNT(p.id) = 0 THEN NULL
                              ELSE json_agg(p.id ORDER BY COALESCE(p.gen,0) DESC, p.id desc)
                            END as photo
                        FROM REP_USERS R
                        Left join chat_groups_s gu
                          on gu.user_id=r.user_id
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
                       Where r.status=4
                         and ub.user_id is null /*не в заблокированных*/
                         and (not r.user_id=ANY($4::int[])) /*исключаем уже добавленные*/
                         and (($1!='' and LOWER(r.login)=$1) or ($2!='' and LOWER(r.fio) LIKE $2 ESCAPE '\\') or ($3!='' and LOWER(r.email)=$3))
                         and ((Coalesce(sv.val,s.defval)=1)
                              or ((Coalesce(sv.val,s.defval)=2) 
                                  and (exists (Select 1
                                                 From chat_groups_members gm                                             
                                                 Join chat_groups_user gm2 
                                                   on gm.chat_groups_id = gm2.chat_groups_id
                                                  and gm2.type in (2,3) 
                                                  and gm2.status=1
                                                where gm.user_id=r.user_id
                                                  and gm.status in (1,6)                                              
                                               )
                                      )
                                 )
                             )
                        group by  R.USER_ID,
                                  R.FIO,
                                  r.login, 
                                  r.email,
                                  (gu.user_id is null),
                                  gu.status         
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
