'use strict';
const {logout}=require('../../forApi/userSessions.js');

module.exports=async (keyAuth)=>{
  if ((typeof keyAuth==='string') && (keyAuth.length>0)) {
    try {
      await logout(keyAuth);
      return {res:true};
    } catch (err) {
      console.error('Ошибка выхода',err.message);
    }
  }
  return {res:false};
}
