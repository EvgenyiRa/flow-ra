'use strict';
const query = require('../../db_apis/query.js'),
      common = require('../../services/common.js'),
      configs=require('../../configs/configs.js');

module.exports=async (params,page,sizePerPage,filterObj,authKey)=> {
  /*console.log('params',params);
  console.log('authKey',authKey);*/
  var result={rows:[],totalSize:0};
  var filterObjType=typeof filterObj;
  if ((typeof params?.groupId==='number') && (Number.isInteger(page)) && (page>=1)
      && (Number.isInteger(sizePerPage)) && (sizePerPage>=1) && (sizePerPage<=100)
      && (filterObjType==='object') && (typeof authKey==='string')
      ) 
  {
    try {
      var filterCols=new Set([
        'login', 
        'fio',
        'email'
      ]);
      const escLike=(s)=>String(s).replace(/[\\%_]/g,'\\$&');
      var whereStr='',
          paramsDb=[params.groupId,page,sizePerPage];      
      if ((filterObj!==null) && (Object.keys(filterObj).length>0)) {
        for (const key in filterObj) {
          if ((!filterObj[key].hasOwnProperty('filterVal')) || (typeof filterObj[key].filterVal!=='string') || (!filterCols.has(key))) {
            return result;  
          }
          else {
            paramsDb.push(escLike(filterObj[key].filterVal.toUpperCase()));
            whereStr+=` and Upper(${(key==='email')?`(case when (g.type=2 or ga.id is not null) then r.email else '' end)`:`r.${key}`}::text) like '%'||$${paramsDb.length}||'%' escape '\\'`;
          }
        }  
      }
      const user=await common.getUserRedis(authKey);
      if (typeof user!=='boolean') {
          const userObj=JSON.parse(user.json);
          const context = {
            params:paramsDb,
            sql:`With gen as (
                  SELECT t.id,
                          t.fio,
                          t.login, 
                          t.email, 
                          t.phone,
                          t.group_insdate,
                          t.chat_groups_status,
                          t.is_chat_groups_admin,
                         CASE 
                            WHEN COUNT(p.id) = 0 THEN NULL
                            ELSE json_agg(p.id ORDER BY COALESCE(p.gen,0) DESC, p.id desc)
                          END as photo
                  FROM (
                    SELECT Distinct 
                            R.USER_ID id,
                            R.FIO fio,
                            r.login, 
                            case when (g.type=2 or ga.id is not null or r.user_id=${userObj.id}) then r.email else null end email, 
                            case when (g.type=2 or ga.id is not null or r.user_id=${userObj.id}) then r.phone else null end phone,
                            gm.chat_groups_id,
                            gm2.insdate group_insdate,
                            gm2.status chat_groups_status,
                            case when ga2.id is not null then true
                              else false
                            end is_chat_groups_admin
                        from chat_groups g
                        join chat_groups_members gm
                          on g.id=gm.chat_groups_id
                         and gm.status in (1,2,6) /*даём возможность и приглашенному пользователю смотреть участников, но исключаем кто добавил сам себя для группы или приватного каннала*/
                         and gm.user_id=${userObj.id}/*проверка принадлежности пользователя группе*/
                        left join chat_groups_admin ga
                          on ga.chat_groups_id=g.id
                         and ga.user_id=${userObj.id}/*проверка принадлежности к админам текущего пользователя*/
                         and ga.status=1
                        join chat_groups_members gm2
                          on g.id=gm2.chat_groups_id
                        and (gm2.status=1 or ga.id is not null)
                        /*and gm2.user_id!=${userObj.id}*/
                        left join chat_groups_admin ga2
                          on ga2.chat_groups_id=g.id
                        and ga2.user_id=gm2.user_id/*проверка принадлежности к админам пользователей группы*/
                        join REP_USERS R
                          on r.status=4 and gm2.user_id=r.user_id                                        
                      where g.id=$1
                        and g.status=1
                        and g.type in (2,3)
                        ${whereStr}
                     Order by gm2.status Desc,R.FIO
                  ) t
                  left join rep_users_photo p 
                    on p.USER_ID=t.id
                   and ((t.chat_groups_status=1) 
                         or (t.chat_groups_status=2 and COALESCE(p.gen,0)=1)
                       )
                 GROUP BY t.id,
                          t.fio,
                          t.login, 
                          t.email, 
                          t.phone,
                          t.chat_groups_id,
                          t.group_insdate,
                          t.chat_groups_status,
                          t.is_chat_groups_admin
                )
                Select count(1) id,
                       '' fio,
                       '' login, 
                       '' email, 
                       '' phone,
                       null group_insdate,
                       null chat_groups_status,
                       null is_chat_groups_admin,
                       null photo 
                   from gen
                 union all
                 Select *
                   From (   
                    Select *
                      From gen g                   
                     ORDER BY id
                     LIMIT $3
                    OFFSET ($2 - 1) * $3
                 ) t`     
          };
          //console.log('context.SQL',context.sql);
          //common.setParamsForSQL(params,context);
          var resultDB = await query.find0(context);
          result.totalSize=resultDB[0].id;
          resultDB.shift();
          result.rows=resultDB;
      }
    } catch (err) {
      console.log(err);
    }
  }
  return result;
}
