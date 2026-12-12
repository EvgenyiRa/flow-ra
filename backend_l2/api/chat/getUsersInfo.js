'use strict';
const query = require('../../db_apis/query.js'),
      common = require('../../services/common.js'),
      configs=require('../../configs/configs.js');

module.exports=async (params,authKey)=> {
    /*console.log('params',params);
    console.log('authKey',authKey);*/
    var result={};
    if ((typeof params==='object') && (params!==null) && (typeof params['groupId']==='number')
        && (Array.isArray(params['allUsers'])) && (params['allUsers'].length>0) && (params['allUsers'].length<=200)
        && (typeof authKey==='string')) {
      try {
        var user=await common.getUserRedis(authKey);
        if (typeof user!=='boolean') {
          var userObj=JSON.parse(user.json);          
          var context = {
            params:[params.groupId,params['allUsers']],
            sql: `SELECT r.fio,
                         r.user_id 
                    from chat_groups g
                    join chat_groups_members gm
                      on g.id=gm.chat_groups_id
                     and gm.user_id=${userObj.id}
                     and (g.type=1 or gm.status in (1,6))
                    join chat_groups_members gm2
                      on gm2.chat_groups_id=g.id
                     and gm2.user_id=ANY($2::integer[])
                     and (g.type=1 or gm2.status in (1,6))                                        
                    join REP_USERS R
                      on gm2.user_id=r.user_id
                   where g.id=$1
                     and g.status=1
                   order by r.fio`     
          };
          //console.log('context.SQL',context.sql);
          //common.setParamsForSQL(params,context);
          var rowsDB=await query.find0(context);
          for (var row of rowsDB) {
            result[row.user_id]={
              fio:row.fio  
            }  
          }
        }
      } catch (err) {
        console.log(err);
      }
    }
    return result;
}
