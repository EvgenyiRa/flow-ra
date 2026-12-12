'use strict';
const query = require('../../db_apis/query.js'),
      common = require('../../services/common.js'),
      getMsgs= require('./getMsgs.js');

module.exports=async (groupId,lastId,authKey)=> {
    /*console.log('params',params);
    console.log('authKey',authKey);*/
    var result={rows:[],prev:0};
    if ((Number.isSafeInteger(groupId)) && (Number.isSafeInteger(lastId)) && (typeof authKey==='string')) {
      try {
        var user=await common.getUserRedis(authKey);
        if (typeof user!=='boolean') {
          var userObj=JSON.parse(user.json);          
          var context = {
            params:[groupId,lastId,userObj.id],
            sql:`SELECT m.id
                   from chat_msgs m                          
                   join chat_msgs_state s
                     on s.msg_id=m.id
                    and s.user_id=$3
                   join chat_groups g on g.id=m.chat_groups_id
                   join chat_groups_members gm on gm.chat_groups_id=g.id AND gm.user_id=$3
                    and (g.type=1 OR gm.status IN (1,6))
                  where m.chat_groups_id=$1
                    and m.id<$2
                    and (m.type<>12 OR EXISTS (
                      SELECT 1 FROM chat_groups_admin WHERE chat_groups_id=g.id AND user_id=$3 AND status=1
                    ))
                  Order by m.id
                  Limit 1`     
          };
          var rowsDB=await query.find0(context);
          if (rowsDB.length>0) {
            result=await getMsgs({
              groupId,
              lastId,
              targetId:rowsDB[0].id
            },authKey);
            if (result.rows[0]?.id===rowsDB[0].id) {
              result.firstId=rowsDB[0].id;
            }
            else {
              result.err=true;
            }
          }
        }
      } catch (err) {
        result.err=true;
        console.log('err chat.getFirstNoReadMsg',err);
      }
    }
    return result;
}
