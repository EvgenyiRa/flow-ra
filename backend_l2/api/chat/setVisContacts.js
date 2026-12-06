'use strict';
const query = require('../../db_apis/query.js'),
      common = require('../../services/common.js');

module.exports=async (val,groupId,lastMenu,authKey)=> {
    /*console.log('params',params);
    console.log('authKey',authKey);*/
    var result={err:'srv.unexpected'};
    if ((typeof val==='boolean') && ((typeof groupId==='number') || (groupId===null)) 
        && ((typeof lastMenu==='string') || (lastMenu===null)) && (typeof authKey==='string')) {
      try {
        const user=await common.getUserRedis(authKey);
        if (user!==false) {
          const userObj=JSON.parse(user.json);
          const context = {
            params:[val,groupId,lastMenu],
            sql:`Update rep_users_auth
                    Set vis_contacts=$1,
                        group_id=$2,
                        last_menu=$3
                  Where id=${userObj.authId}`
          };
          //console.log('context.SQL',context.sql);
          //common.setParamsForSQL(params,context);
          var resultDB = await query.find0(context);
          result={ok:true};
        }
      } catch (err) {
        console.log('err chat.setVisContacts',err);
      }
    }
    return result;
}
