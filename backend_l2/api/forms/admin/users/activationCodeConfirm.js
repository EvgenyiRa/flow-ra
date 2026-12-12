'use strict';
const workParams=require('../../../../forApi/workParams.js'),
      getHashPwd=require('../../../../forApi/getHashPwd.js'),
      authLdap=require('../../../../forApi/authLdap.js'),
      confirmEmailCode=require('../../../../forApi/confirmEmailCode.js'),
      {revokeInTransaction,finishRevocation}=require('../../../../forApi/userSessions.js');

module.exports=async (params,authKey)=>{
  if (authLdap.isOn()) {
    return {err:1,txt:authLdap.offMessage};
  }
  const invalid={err:1,txt:'srv.paramsCheckError'};
  try {
    const reset=Object.hasOwn(params,'password'),
          rules=workParams.getParamsCheck(['email','code','password']);
    rules.password.valueMissing=reset;
    const {prOk,val}=workParams.check(params,rules);
    if ((!prOk) || ((reset) && (val.password!==params.password))) {
      return invalid;
    }
    const email=val.email.toLowerCase(),
          purpose=(reset)?'reset':'register';
    let revoked;
    const result=await confirmEmailCode({purpose,email,code:val.code},async (conn,uid)=>{
      const status=(reset)?4:1;
      const {rows}=await conn.query(`SELECT status,login,email FROM rep_users
        WHERE user_id=$1 AND status=$2 AND lower(email)=$3 FOR UPDATE`,[uid,status,email]);
      if (!rows.length) {
        return invalid;
      }
      const pwd=(reset)?getHashPwd(val.password).hash:null;
      await conn.query(`UPDATE rep_users SET status=4,password=COALESCE($2,password)
        WHERE user_id=$1 AND status=$3`,[uid,pwd,status]);
      await conn.query(`INSERT INTO rep_users_logs
        (user_id,action,params_new,params_old,user_id_changer,insdate,tab_name,ip)
        VALUES ($1,'upd',jsonb_build_object('status',4,'passwordChanged',$4::boolean),
          jsonb_build_object('status',$2::numeric),$1,CURRENT_TIMESTAMP,'rep_users',$3)`,
      [uid,status,params.ip,reset]);
      if (reset) {
        revoked=await revokeInTransaction(conn,uid);
      }
      return {err:0};
    });
    if (revoked) {
      await finishRevocation(revoked);
    }
    return result;
  } catch (err) {
    if (err.code==='23505') {
      return {err:1,txt:(err.constraint==='ui_rep_users_active_email')?'srv.emailRegistered':'srv.loginRegistered'};
    }
    console.error('Ошибка подтверждения email',err.message);
    return invalid;
  }
};
