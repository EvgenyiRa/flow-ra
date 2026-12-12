'use strict';
const database=require('../services/database.js'),
      {maxSecEmailConfirm}=require('./commonWorkUsers.js'),
      {msg}=require('./i18n.js');

//Последняя выдача остаётся в журнале и после использования. Нельзя вернуться к предыдущему коду.
//Блокировка строки удерживается до завершения изменения учётной записи.
module.exports=async ({purpose,email,code,userId=null,authId=null},apply)=>{
  return database.transaction(async (conn)=>{
    const {rows}=await conn.query(`SELECT user_id,insdate::text issued,code,used_at,
           COALESCE(err_count,0) attempts,
           insdate > clock_timestamp()-$5*interval '1 second' valid
      FROM rep_users_email
     WHERE lower(email)=$1 AND purpose=$2
       AND ($3::numeric IS NULL OR user_id=$3)
       AND auth_id IS NOT DISTINCT FROM $4::numeric
     ORDER BY insdate DESC,user_id DESC LIMIT 1 FOR UPDATE`,
    [email,purpose,userId,authId,maxSecEmailConfirm]);
    const row=rows[0];
    if ((!row) || (row.used_at) || (!row.valid)) {
      return {err:1,txt:msg('srv.activationExpired',{n:maxSecEmailConfirm/60})};
    }
    const max=7;
    if (+row.attempts>=max) {
      return {err:1,txt:msg('srv.codeErrLimit',{n:max})};
    }
    const key=[row.user_id,email,row.issued];
    if (row.code!==code.toLowerCase()) {
      await conn.query(`UPDATE rep_users_email SET err_count=coalesce(err_count,0)+1
        WHERE user_id=$1 AND email=$2 AND insdate=$3`,key);
      return {err:1,txt:'srv.wrongCode'};
    }
    const result=await apply(conn,row.user_id);
    if (result.err===0) {
      const used=await conn.query(`UPDATE rep_users_email SET used_at=clock_timestamp(),code=''
        WHERE user_id=$1 AND email=$2 AND insdate=$3 AND used_at IS NULL`,key);
      if (used.rowCount!==1) {
        throw new Error('Не удалось погасить код');
      }
    }
    return result;
  });
};
