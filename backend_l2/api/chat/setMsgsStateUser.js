'use strict';
const query = require('../../db_apis/query.js'),
      common = require('../../services/common.js');

module.exports=async (groupId,msgIds,authKey)=> {
    /*console.log('params',params);
    console.log('authKey',authKey);*/
    var result={err:'srv.unexpected'};
    if ((typeof groupId==='number') && (Array.isArray(msgIds)) && (typeof authKey==='string')) {
      try {
        const user=await common.getUserRedis(authKey);
        if (user!==false) {
          const userObj=JSON.parse(user.json);
          var paramsDB=[groupId];
          if (msgIds.length>0) {
            paramsDB.push(msgIds); 
          }
          const context = {
            params:paramsDB,
            sql:`With msgs_s as (
                    SELECT s.msg_id,
                           s.user_id
                      from chat_msgs m
                      join chat_msgs_state s
                        on s.msg_id=m.id
                       and s.user_id=${userObj.id}
                       and s.state=1
                     Where m.chat_groups_id=$1
                       /*and m.stage!=2*/
                       ${(msgIds.length>0)?'and m.id=ANY($2::int[])':''}
                 )
                 Update chat_msgs_state s
                    Set state=2
                   From msgs_s s2
                  Where s.user_id=s2.user_id
                    and s.msg_id=s2.msg_id`    
          };
          //console.log('context.SQL',context.sql);
          //common.setParamsForSQL(params,context);
          var resultDB = await query.find0(context);
          result={ok:true};
        }
      } catch (err) {
        console.log('err chat.setMsgsStateUser',err);
      }
    }
    return result;
}
