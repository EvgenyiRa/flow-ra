'use strict';
const query = require('../../db_apis/query.js'),
      common = require('../../services/common.js');

module.exports=async (groupId,lastMenu,authKey)=> {
    /*console.log('params',params);
    console.log('authKey',authKey);*/
    var result={err:'srv.unexpected'};
    if (((typeof groupId==='number') || (groupId===null)) 
        && ((typeof lastMenu==='string') || (lastMenu===null)) && (typeof authKey==='string')) {
      try {
        const user=await common.getUserRedis(authKey);
        if (user!==false) {
          const userObj=JSON.parse(user.json);
          const context = {
            params:[groupId,lastMenu],
            sql:`Update rep_users_auth
                    Set group_id=$1,
                        last_menu=$2
                  Where id=${userObj.authId}`
          };
          //console.log('context.SQL',context.sql);
          //common.setParamsForSQL(params,context);
          var resultDB = await query.find0(context);
          result={ok:true};
        }
      } catch (err) {
        console.log('err chat.setCurrGroupId',err);
      }
    }
    return result;
}
