const query = require('../../../../db_apis/query.js'),
      workParams = require('../../../../forApi/workParams.js'),
      getHashPwd = require('../../../../forApi/getHashPwd.js'),
      commonWorkUsers = require('../../../../forApi/commonWorkUsers.js'),
      authLdap = require('../../../../forApi/authLdap.js'),
      {msg} = require('../../../../forApi/i18n.js'),
      maxSecEmailConfirm=commonWorkUsers.maxSecEmailConfirm;

module.exports=async (params,authKey)=> {
  var res={err:1};
  try {
    //вход через домен: регистрация и восстановление пароля в приложении выключены (выданные ранее коды не действуют)
    if (authLdap.isOn()) {
      res.txt=authLdap.offMessage;
      return res;
    }
    var validParams=workParams.getParamsCheck(['email','code','password']);
    var resCheckParams=workParams.check(params,validParams);
    if (!resCheckParams.prOk) {
      console.log(resCheckParams);                
      res.txt='srv.paramsCheckError';
      return res;
    }
    resCheckParams.val.email=resCheckParams.val.email.toLowerCase();
    var context = {
      params:[resCheckParams.val.email],
      sql:`select u.user_id,
                  u.status,
                  CURRENT_TIMESTAMP ctime,
                  s.insdate,
                  EXTRACT(EPOCH FROM (CURRENT_TIMESTAMP - s.insdate)) diff_seconds,
                  s.code,
                  coalesce(s.err_count,0) err_count
             from rep_users_email s 
             join rep_users u
               on u.user_id=s.user_id
            where s.email=$1
            order by s.insdate DESC`
    };
    var resDB = await query.find0(context);
    if (resDB.length>0) {
      const maxCountErr=7;                  
      if ((resDB[0].code===resCheckParams.val.code.toLowerCase()) && (resDB[0].err_count<=maxCountErr)) {
        const resPwd=((typeof resCheckParams.val['password']==='string') && (resCheckParams.val['password'].length>0))?getHashPwd(resCheckParams.val['password']):undefined;                                         
        if ((resDB[0].status===1) || ((resDB[0].status===4) && (resPwd!==undefined))) {
          //const diffInSeconds = (resDB[0].ctime.getTime() - resDB[0].insdate.getTime()) / 1000;//3 минуты на активацию
          if (+resDB[0].diff_seconds<maxSecEmailConfirm) {
            await query.find0({
                sql:`WITH ruOld AS (
                     SELECT status${(resPwd!==undefined)?`,password`:''}
                       FROM REP_USERS
                      WHERE USER_ID=${resDB[0].user_id}
                    ),
                    ruUpd AS (
                      update rep_users
                         set status=4
                             ${(resPwd!==undefined)?`,password='${resPwd.hash}'`:''}
                       where user_id=${resDB[0].user_id}    
                   RETURNING status${(resPwd!==undefined)?`,password`:''}
                    )
                    INSERT INTO rep_users_logs(user_id, action, params_new, params_old, user_id_changer, insdate, tab_name,ip)                            
                        SELECT ${resDB[0].user_id},
                                'upd', 
                                to_jsonb(n),
                                to_jsonb(o),
                                ${resDB[0].user_id},
                                CURRENT_TIMESTAMP,
                                'rep_users',
                                $1
                        FROM ruUpd n
                        JOIN ruOld o ON 1=1`,
                params:[params.ip]
            });
            res={err:0};
          }
          else {
            res.txt=msg('srv.activationExpired',{n:maxSecEmailConfirm/60});  
          }  
        }
        else if ((resDB[0].status===4) && (resPwd===undefined)) {
          res.txt='srv.alreadyActivated';
        }
      }
      else {
        if (resDB[0].err_count<=maxCountErr) {
          res.txt='srv.wrongCode';
          await query.find0({
            params:[resCheckParams.val.email,resDB[0].insdate],
            sql:`update rep_users_email 
                    set err_count=${++resDB[0].err_count}                           
                  where email=$1
                    and date_trunc('second', insdate)=date_trunc('second', $2::timestamp)`
          });  
        }
        else {
          res.txt=msg('srv.codeErrLimit',{n:maxCountErr});  
        }
      }
    }
  } catch (err) {
    console.log(err);    
  }  
  return res;
}