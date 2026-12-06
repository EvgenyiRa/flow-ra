'use strict';
const query = require('../../db_apis/query.js'),
      common = require('../../services/common.js'),
      getMsgs= require('./getMsgs.js');

module.exports=async (groupId,lastId,authKey)=> {
    /*console.log('params',params);
    console.log('authKey',authKey);*/
    var result={rows:[],prev:0};
    if ((typeof groupId==='number') && (typeof lastId==='number') && (typeof authKey==='string')) {
      try {
        var user=await common.getUserRedis(authKey);
        if (typeof user!=='boolean') {
          var userObj=JSON.parse(user.json);          
          var context = {
            params:[groupId,lastId],
            sql:`SELECT m.id
                   from chat_msgs m                          
                   join chat_msgs_state s
                     on s.msg_id=m.id
                    and s.user_id=${userObj.id}                                                                            
                  where m.chat_groups_id=$1
                    and m.id<$2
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
            result.firstId=rowsDB[0].id;
          }
        }
      } catch (err) {
        console.log('err chat.getFirstNoReadMsg',err);
      }
    }
    return result;
}
