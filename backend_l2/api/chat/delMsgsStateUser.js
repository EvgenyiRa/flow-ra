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
            sql:`With msgs_sa as (
                    SELECT s.msg_id,
                           s.user_id
                      from chat_msgs m
                      join chat_msgs_state s
                        on s.msg_id=m.id
                       and s.user_id=${userObj.id}                       
                     Where m.chat_groups_id=$1
                       /*and m.stage!=2*/                       
                 ),
                 del as (
                  Delete From chat_msgs_state s
                    USING msgs_sa s2
                    WHERE s.user_id=s2.user_id
                      and s.msg_id=s2.msg_id
                      ${(msgIds.length>0)?'and s.msg_id=ANY($2::int[])':''}
                  Returning s.msg_id
                 )
                 SELECT ${(msgIds.length>0)?'(SELECT count(*) FROM msgs_sa) - count(*)':'0'} cnt_m,
                        count(*) cnt_read,
                        max(msg_id) last_read_id
                   FROM del`
          };
          //console.log('context.SQL',context.sql);
          //common.setParamsForSQL(params,context);
          const [counts]=await query.find0(context);
          result={ok:true,cntMsg:counts.cnt_m,cntRead:counts.cnt_read,lastReadId:counts.last_read_id};
        }
      } catch (err) {
        console.log('err chat.delMsgsStateUser',err);
      }
    }
    return result;
}
