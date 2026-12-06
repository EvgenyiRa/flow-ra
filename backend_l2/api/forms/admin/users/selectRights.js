'use strict';
const query = require('../../../../db_apis/query.js'),
      db = require('../../../../services/database.js'),
      common = require('../../../../services/common.js');

module.exports=async (params,authKey)=> {
    /*console.log('params',params);
    console.log('authKey',authKey);*/
    let result=[];
    if ((typeof params==='object') & (typeof authKey==='string')) {
      try {
        const user=await common.getUserRedis(authKey);
        if (user!==false) {
          const userInfo=JSON.parse(user.json);
          if (!common.getCheckRight('Admin',userInfo.rights)) {
            return result;
          }
          const context = {
            sql:`select T.RIGHTS_ID ${db.getQuotes('value')},
                        T.NAME ${db.getQuotes('label')}
                   from REP_RIGHTS t`
          };
          //console.log('context',context);
          //common.setParamsForSQL(params,context);
          result = await query.find2(context);
        }
      } catch (err) {
        console.log('err forms.admin.selectRights',err);
      }
    }
    return result;
}
