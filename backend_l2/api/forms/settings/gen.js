'use strict';
const query = require('../../../db_apis/query.js'),
      common = require('../../../services/common.js');

module.exports=async (authKey)=> {
    /*console.log('params',params);
    console.log('authKey',authKey);*/
    let result=[];
    if (typeof authKey==='string') {
      try {
        const user=await common.getUserRedis(authKey);
        if (typeof user!=='boolean') {
          const userData=JSON.parse(user.json)
          const context = {
            sql:`Select s.*,
                        sv.val	
                   from rep_settings s
                   left join rep_users_settings sv
                     on sv.setting_id=s.id and sv.user_id=${userData.id}
                  order by "group",name`
          };
          //console.log('context',context);
          //common.setParamsForSQL(params,context);
          result = await query.find0(context);
        }
      } catch (err) {
        console.log(err);
      }
    }
    return result;
}
