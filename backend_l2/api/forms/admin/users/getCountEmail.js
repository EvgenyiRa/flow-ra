'use strict';
const query = require('../../../../db_apis/query.js'),
      database= require('../../../../services/database.js'),
      common = require('../../../../services/common.js');

module.exports=async (type,email,user_id,authKey)=> {
    /*console.log('params',params);
    console.log('authKey',authKey);*/
    let result=[];
    if ((typeof type==='string') & (typeof email==='string')  & (typeof authKey==='string')) {
      try {
        const user=await common.getUserRedis(authKey);
        if (typeof user!=='boolean') {
          const userInfo=JSON.parse(user.json);
          if (!common.getCheckRight('Admin',userInfo.rights)) {
            return result;
          }
          if ((type==='edit') && ((!Number.isInteger(user_id)) || (user_id<=0))) {
            return result;
          }
          const data1 = {
            sql:`SELECT COUNT(1) ${database.getQuotes('COUNT')}
                   FROM REP_USERS
                  WHERE lower(email)=lower(:email)
                    AND STATUS=4`,
            params:{email}          
          };
          if (type==='edit') {
            data1.params.user_id=user_id;
            data1.sql+=` AND USER_ID!=:user_id`;
          }
          result = await query.find4(data1);
        }
      } catch (err) {
        console.log(err);
      }
    }
    return result;
}
