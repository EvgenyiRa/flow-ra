'use strict';
const query = require('../../../../db_apis/query.js'),
      database= require('../../../../services/database.js'),
      common = require('../../../../services/common.js');

module.exports=async (type,sysname,right_id,authKey)=> {
    /*console.log('params',params);
    console.log('authKey',authKey);*/
    let result=[];
    if ((typeof type==='string') & (typeof sysname==='string')  & (typeof authKey==='string')) {
      try {
        const user=await common.getUserRedis(authKey);
        if (user!==false) {
          const userInfo=JSON.parse(user.json);
          if (!common.getCheckRight('Admin',userInfo.rights)) {
            return result;
          }
          const data1 = {
            sql:`SELECT COUNT(1) ${database.getQuotes('COUNT')}
                   FROM REP_RIGHTS
                  WHERE SYSNAME=:sysname`,
            params:{sysname}                
          };
          if (type==='edit') {
            data1.params.right_id=right_id;
            data1.sql+=` AND RIGHTS_ID!=:right_id`;
          }
          result = await query.find4(data1);
        }
      } catch (err) {
        console.log(err);
      }
    }
    return result;
}
