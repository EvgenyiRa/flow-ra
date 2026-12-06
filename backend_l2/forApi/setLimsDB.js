const execquery = require('../db_apis/execquery.js'),
      redis=require('../services/redis.js'),
      configs = require('../configs/configs.js');

module.exports=async (lims,userCntlID,userAuth,keyAuth)=> {
  try {
    if (!!userAuth) {
      userAuth.clientData.lims={
        sys:{'TIME_ALL':lims.sys["TIME_ALL"]}
      };
    }
    let context={};
    const contextE={execsql:[]};
    context.params=[lims.sys["TIME_ALL"]];
    context.sql=`INSERT INTO rep_usr_cntrl_sys_lim (rep_users_control_id,TIME_ALL)
                      VALUES (`+userCntlID+`,?)
                 ON DUPLICATE KEY UPDATE TIME_ALL=VALUES(TIME_ALL);`;
    contextE.execsql.push(context);
    if (lims.hasOwnProperty('proc')) {
      if (Array.isArray(lims.proc)) {
        if (lims.proc.length>0) {
          let prSaveProc=false;
          if (!!!userAuth) {
            prSaveProc=true;
          }
          else if (!userAuth.clientData.lims.hasOwnProperty('proc')) {
            userAuth.clientData.lims.proc=[];
            prSaveProc=true;
          }
          if (prSaveProc) {
            lims.proc.forEach((item) => {
              if (!!userAuth) {
                userAuth.clientData.lims.proc.push({
                  'PRC_NAME':item["PRC_NAME"],
                  'LIM':item["LIM"]
                })
              }
              context={};
              context.params=[item["PRC_NAME"],item["LIM"]];
              context.sql=`INSERT INTO rep_usr_cntrl_prc_lim (rep_usr_cntrl_id,PRC_NAME,LIM)
                                VALUES (`+userCntlID+`,?,?)
                           ON DUPLICATE KEY UPDATE LIM=VALUES(LIM);`;
              contextE.execsql.push(context);
            });
          }
        }
      }
    }
    await execquery.find(contextE);
    if ((!!userAuth) & (!!keyAuth)) {
      await redis.client.set('usr_'+keyAuth, JSON.stringify(userAuth),{EX : configs.redis.ex});
    }
  } catch (err) {
    console.log('forApi.setLimsDB err',err);
    return false;
  }
  return true;
}
